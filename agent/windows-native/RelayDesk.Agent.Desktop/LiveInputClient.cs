using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

// Separate socket/executor from durable commands and HTTP result uploads.
internal sealed class LiveInputClient(Func<AgentConfig> config, Func<JsonElement, string, long, CancellationToken, Task<LiveInputOutcome>> execute, Action<string?> release, Action<string> log, Func<Func<string, bool>, NativeClipboardSync> clipboardFactory)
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
                socket.Options.SetRequestHeader("x-relaydesk-agent-version", AgentRuntime.Version);
                socket.Options.SetRequestHeader("x-relaydesk-shared-input", "1");
                var uri = new UriBuilder(new Uri(new Uri(current.ServerUrl), "/api/agent/input"))
                { Scheme = current.ServerUrl.StartsWith("https:", StringComparison.OrdinalIgnoreCase) ? "wss" : "ws", Query = "agentId=" + Uri.EscapeDataString(current.AgentId) };
                using var connect = CancellationTokenSource.CreateLinkedTokenSource(token);connect.CancelAfter(TimeSpan.FromSeconds(8));
                await socket.ConnectAsync(uri.Uri, connect.Token);
                using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(token);
                var outgoing = Channel.CreateBounded<string>(new BoundedChannelOptions(128) { SingleReader = true, FullMode = BoundedChannelFullMode.Wait });
                var sender = SendAsync(socket, outgoing.Reader, lifetime.Token);
                var heartbeat = HeartbeatAsync(outgoing.Writer, lifetime.Token);
                var clipboard = clipboardFactory(message => outgoing.Writer.TryWrite(message));
                var clipboardLoop = Task.Run(() => clipboard.RunAsync(lifetime.Token));
                var sequences = new Dictionary<string, long>();
                long lastPong = Environment.TickCount64; long serverOffset = 0;
                var buffer = new byte[65536];
                log("Live input connected; ordered events execute independently of HTTP command reporting.");
                try
                {
                    while (socket.State == WebSocketState.Open && !token.IsCancellationRequested)
                    {
                        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);deadline.CancelAfter(TimeSpan.FromSeconds(3));
                        var count = 0; ValueWebSocketReceiveResult received;
                        do
                        {
                            received = await socket.ReceiveAsync(buffer.AsMemory(count), deadline.Token);
                            if (received.MessageType == WebSocketMessageType.Close) break;
                            if (received.MessageType != WebSocketMessageType.Text) throw new InvalidDataException("Invalid live input frame.");
                            count += received.Count;
                            if (!received.EndOfMessage && count >= buffer.Length) throw new InvalidDataException("Live channel message exceeds its bound.");
                        } while (!received.EndOfMessage);
                        if (received.MessageType == WebSocketMessageType.Close) break;
                        using var document = JsonDocument.Parse(buffer.AsMemory(0, count));
                        var message = document.RootElement;var type = message.GetProperty("type").GetString();
                        if (type is "input.ready" or "input.pong") {lastPong = Environment.TickCount64;if(type=="input.ready")serverOffset=message.GetProperty("serverNow").GetInt64()-DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();continue;}
                        if (Environment.TickCount64 - lastPong > 3000) throw new TimeoutException("Live input heartbeat expired.");
                        if (type is "clipboard.start" or "clipboard.stop" or "clipboard.write") { clipboard.Enqueue(message); continue; }
                        if (type == "input.release")
                        {
                            var releasedChannel = message.GetProperty("channelId").GetString();
                            if (!string.IsNullOrEmpty(releasedChannel))
                            {
                                clipboard.Stop(releasedChannel);
                                release(releasedChannel);
                                if (message.TryGetProperty("closed", out var closed) && closed.ValueKind == JsonValueKind.True) sequences.Remove(releasedChannel);
                            }
                            continue;
                        }
                        if (type != "input.batch") throw new InvalidDataException("Unsupported input message.");
                        var channelId = message.GetProperty("channelId").GetString() ?? "";
                        var sequence = message.GetProperty("sequence").GetInt64();
                        if (channelId.Length == 0 || sequence <= sequences.GetValueOrDefault(channelId)) throw new InvalidDataException("Duplicate or invalid live input sequence.");
                        var events = message.GetProperty("events");
                        if (events.ValueKind != JsonValueKind.Array || events.GetArrayLength() is < 1 or > 32) throw new InvalidDataException("Invalid input batch.");
                        // Server grants a one-second delivery lease. Clock skew is avoided using
                        // the server's own timestamps; local execution is bounded as well.
                        if (message.GetProperty("deadline").GetInt64() - message.GetProperty("serverNow").GetInt64() is < 1 or > 1000) throw new InvalidDataException("Invalid input deadline.");
                        var started = Environment.TickCount64;
                        var deliveryRemaining = message.GetProperty("deadline").GetInt64() - DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - serverOffset;
                        var executionDeadline = started + Math.Clamp(deliveryRemaining, 0, 500);
                        var outcome = new LiveInputOutcome(true);
                        foreach (var payload in events.EnumerateArray())
                        {
                            outcome = await execute(payload, channelId, executionDeadline, lifetime.Token);
                            if (!outcome.Applied) {release(channelId);break;}
                        }
                        sequences[channelId] = sequence;
                        if (!outgoing.Writer.TryWrite(JsonSerializer.Serialize(new { type = "input.result", channelId, sequence, ok = outcome.Applied, code = outcome.Code, executionMs = Environment.TickCount64 - started }))) throw new IOException("Input acknowledgement queue full.");
                    }
                }
                finally
                {
                    clipboard.Stop();release(null);lifetime.Cancel();outgoing.Writer.TryComplete();
                    try {await Task.WhenAll(sender, heartbeat, clipboardLoop);} catch (OperationCanceledException) { }
                }
            }
            catch (OperationCanceledException) when (token.IsCancellationRequested) {return;}
            catch (Exception error) {release(null);log("Live input reconnect: " + error.GetType().Name);}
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
