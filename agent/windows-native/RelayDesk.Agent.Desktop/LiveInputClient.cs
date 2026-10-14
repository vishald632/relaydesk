using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

// Separate socket/executor from durable commands and HTTP result uploads.
internal sealed class LiveInputClient(Func<AgentConfig> config, Func<JsonElement, bool> execute, Action release, Action<string> log)
{
    public async Task RunAsync(CancellationToken token)
    {
        while (!token.IsCancellationRequested)
        {
            try
            {
                using var socket = new ClientWebSocket();
                var current = config();
                socket.Options.SetRequestHeader("Authorization", "Bearer " + current.Secret);
                var uri = new UriBuilder(new Uri(new Uri(current.ServerUrl), "/api/agent/input"))
                { Scheme = current.ServerUrl.StartsWith("https:", StringComparison.OrdinalIgnoreCase) ? "wss" : "ws", Query = "agentId=" + Uri.EscapeDataString(current.AgentId) };
                using var connect = CancellationTokenSource.CreateLinkedTokenSource(token);connect.CancelAfter(TimeSpan.FromSeconds(8));
                await socket.ConnectAsync(uri.Uri, connect.Token);
                using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(token);
                var outgoing = Channel.CreateBounded<string>(new BoundedChannelOptions(128) { SingleReader = true, FullMode = BoundedChannelFullMode.Wait });
                var sender = SendAsync(socket, outgoing.Reader, lifetime.Token);
                var heartbeat = HeartbeatAsync(outgoing.Writer, lifetime.Token);
                string channelId = ""; long sequence = 0;
                long lastPong = Environment.TickCount64; long serverOffset = 0;
                var buffer = new byte[16384];
                log("Live input connected; ordered events execute independently of HTTP command reporting.");
                try
                {
                    while (socket.State == WebSocketState.Open && !token.IsCancellationRequested)
                    {
                        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);deadline.CancelAfter(TimeSpan.FromSeconds(3));
                        var received = await socket.ReceiveAsync(buffer.AsMemory(), deadline.Token);
                        if (received.MessageType == WebSocketMessageType.Close) break;
                        if (!received.EndOfMessage || received.MessageType != WebSocketMessageType.Text) throw new InvalidDataException("Invalid live input frame.");
                        using var document = JsonDocument.Parse(buffer.AsMemory(0, received.Count));
                        var message = document.RootElement;var type = message.GetProperty("type").GetString();
                        if (type is "input.ready" or "input.pong") {lastPong = Environment.TickCount64;if(type=="input.ready")serverOffset=message.GetProperty("serverNow").GetInt64()-DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();continue;}
                        if (Environment.TickCount64 - lastPong > 3000) throw new TimeoutException("Live input heartbeat expired.");
                        if (type == "input.release") {if (channelId == message.GetProperty("channelId").GetString()) {release();channelId = "";sequence = 0;}continue;}
                        if (type != "input.batch") throw new InvalidDataException("Unsupported input message.");
                        var nextChannel = message.GetProperty("channelId").GetString() ?? "";
                        var nextSequence = message.GetProperty("sequence").GetInt64();
                        if (nextChannel != channelId) {release();channelId = nextChannel;sequence = 0;}
                        if (nextSequence <= sequence) throw new InvalidDataException("Duplicate live input sequence.");
                        var events = message.GetProperty("events");
                        if (events.ValueKind != JsonValueKind.Array || events.GetArrayLength() is < 1 or > 32) throw new InvalidDataException("Invalid input batch.");
                        // Server grants a one-second delivery lease. Clock skew is avoided using
                        // the server's own timestamps; local execution is bounded as well.
                        if (message.GetProperty("deadline").GetInt64() - message.GetProperty("serverNow").GetInt64() is < 1 or > 1000) throw new InvalidDataException("Invalid input deadline.");
                        if(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+serverOffset>message.GetProperty("deadline").GetInt64())throw new TimeoutException("Stale input delivery.");
                        var started = Environment.TickCount64;var ok = true;
                        foreach (var payload in events.EnumerateArray())
                        {
                            if (Environment.TickCount64 - started > 500 || !execute(payload)) {ok = false;release();break;}
                        }
                        sequence = nextSequence;
                        if (!outgoing.Writer.TryWrite(JsonSerializer.Serialize(new { type = "input.result", channelId, sequence, ok, executionMs = Environment.TickCount64 - started }))) throw new IOException("Input acknowledgement queue full.");
                    }
                }
                finally
                {
                    release();lifetime.Cancel();outgoing.Writer.TryComplete();
                    try {await Task.WhenAll(sender, heartbeat);} catch (OperationCanceledException) { }
                }
            }
            catch (OperationCanceledException) when (token.IsCancellationRequested) {return;}
            catch (Exception error) {release();log("Live input reconnect: " + error.GetType().Name);}
            try {await Task.Delay(3000, token);} catch (OperationCanceledException) {return;}
        }
    }
    private static async Task SendAsync(ClientWebSocket socket, ChannelReader<string> reader, CancellationToken token)
    {
        await foreach (var message in reader.ReadAllAsync(token))
            await socket.SendAsync(Encoding.UTF8.GetBytes(message).AsMemory(), WebSocketMessageType.Text, true, token);
    }
    private static async Task HeartbeatAsync(ChannelWriter<string> writer, CancellationToken token)
    {
        while (!token.IsCancellationRequested) {await writer.WriteAsync("{\"type\":\"input.ping\"}", token);await Task.Delay(1000, token);}
    }
}
