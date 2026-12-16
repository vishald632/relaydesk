using System.Net.WebSockets;
using System.Text.Json;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

// Notifications only wake authenticated HTTP state requests; never execute their contents.
internal sealed class LiveSignalClient(Func<AgentConfig> getConfig, Action<string> wake, Action<string> log)
{
    public async Task RunAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            try
            {
                var config = getConfig();
                using var socket = new ClientWebSocket();
                socket.Options.SetRequestHeader("Authorization", "Bearer " + config.Secret);
                socket.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);
                var origin = new Uri(config.ServerUrl);
                var endpoint = new UriBuilder(new Uri(origin, "/api/agent/signal"))
                {
                    Scheme = origin.Scheme == "https" ? "wss" : "ws", Port = origin.IsDefaultPort ? -1 : origin.Port,
                    Query = "agentId=" + Uri.EscapeDataString(config.AgentId)
                };
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                deadline.CancelAfter(TimeSpan.FromSeconds(8));
                await socket.ConnectAsync(endpoint.Uri, deadline.Token);
                log("Live signaling connected; HTTP polling remains available for recovery.");
                wake("connected");
                var buffer = new byte[4096];
                while (socket.State == WebSocketState.Open && !cancellationToken.IsCancellationRequested)
                {
                    var result = await socket.ReceiveAsync(buffer.AsMemory(), cancellationToken);
                    if (result.MessageType == WebSocketMessageType.Close) break;
                    if (!result.EndOfMessage) continue;
                    try
                    {
                        using var message = JsonDocument.Parse(buffer.AsMemory(0, result.Count));
                        if (message.RootElement.ValueKind == JsonValueKind.Object && message.RootElement.TryGetProperty("message", out var payload) &&
                            payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty("type", out var type) && type.ValueKind == JsonValueKind.String)
                        {
                            var value = type.GetString();
                            if (value is "realtime.changed" or "command.available") wake(value);
                        }
                    }
                    catch (JsonException) { }
                }
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { return; }
            catch (Exception error) { log($"Live signaling unavailable; using HTTP polling: {error.GetType().Name}"); }
            finally { wake("disconnected"); }
            try { await Task.Delay(TimeSpan.FromSeconds(5), cancellationToken); }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { return; }
        }
    }
}
