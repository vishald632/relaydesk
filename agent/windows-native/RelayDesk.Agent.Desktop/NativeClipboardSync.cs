using System.Text.Json;
using System.Threading.Channels;

namespace RelayDesk.Agent.Desktop;

// A separate worker keeps clipboard contention and local approval off the input executor.
internal sealed class NativeClipboardSync(ILocalAgentUi ui, Func<bool> allowed, Func<bool> preauthorized, Func<string, bool> send)
{
    private readonly Channel<(JsonElement Message, long Generation)> _requests = Channel.CreateBounded<(JsonElement, long)>(16);
    private readonly object _gate = new();
    private string _channel = "";
    private string _syncId = "";
    private long _generation;
    private bool _enabled;
    private string? _lastText;
    private CancellationTokenSource? _approval;

    private void Reply(string channel, string syncId, string type, object? detail = null) => send(JsonSerializer.Serialize(new { type, channelId = channel, syncId, detail }));

    public bool Enqueue(JsonElement message)
    {
        var type = message.GetProperty("type").GetString();
        var channel = message.GetProperty("channelId").GetString() ?? "";
        lock (_gate)
        {
            if (type == "clipboard.start") { _approval?.Cancel(); _generation++; _channel = channel; _syncId = message.GetProperty("syncId").GetString() ?? ""; _enabled = false; }
            else if (channel != _channel) return false;
            else if (type == "clipboard.stop") { _approval?.Cancel(); _generation++; _enabled = false; }
            return _requests.Writer.TryWrite((message.Clone(), _generation));
        }
    }

    public void Stop(string? channel = null)
    {
        lock (_gate) { if (channel is not null && channel != _channel) return; _approval?.Cancel(); _generation++; _enabled = false; _channel = ""; }
    }

    private bool Current(string channel, long generation)
    {
        lock (_gate) return _channel == channel && _generation == generation && _enabled;
    }

    public async Task RunAsync(CancellationToken token)
    {
        try
        {
            while (!token.IsCancellationRequested)
            {
                while (_requests.Reader.TryRead(out var request))
                {
                    var message = request.Message;
                    var channel = message.GetProperty("channelId").GetString() ?? "";
                    var type = message.GetProperty("type").GetString();
                    var syncId = message.GetProperty("syncId").GetString() ?? "";
                    if (type == "clipboard.start")
                    {
                        using var approval = CancellationTokenSource.CreateLinkedTokenSource(token);
                        approval.CancelAfter(TimeSpan.FromSeconds(30));
                        lock (_gate) { if (request.Generation != _generation || channel != _channel) continue; _approval = approval; }
                        bool approved;
                        try { approved = allowed() && (preauthorized() || ui.RequestApproval("RelayDesk clipboard sync", "Allow text clipboard sharing in both directions for this control session? Sync stops when control or the connection ends.", 30, approval.Token)); }
                        catch { approved = false; }
                        finally { lock (_gate) { if (ReferenceEquals(_approval, approval)) _approval = null; } }
                        lock (_gate)
                        {
                            if (token.IsCancellationRequested || request.Generation != _generation || channel != _channel) continue;
                            _enabled = approved && allowed(); _lastText = null;
                        }
                        Reply(channel, syncId, "clipboard.state", new { enabled = Current(channel, request.Generation), message = approved ? "Clipboard sync ready." : "Clipboard sync was not approved locally." });
                    }
                    else if (type == "clipboard.stop") { _lastText = null; Reply(channel, syncId, "clipboard.state", new { enabled = false, message = "Clipboard sync stopped." }); }
                    else if (type == "clipboard.write" && Current(channel, request.Generation) && allowed())
                    {
                        var text = message.GetProperty("text").GetString() ?? "";
                        if (text.Length > 10_000) continue;
                        try
                        {
                            ui.SetClipboardText(text); _lastText = text;
                            Reply(channel, syncId, "clipboard.written", new { requestId = message.GetProperty("requestId").GetString() });
                        }
                        catch { Reply(channel, syncId, "clipboard.error", new { message = "The remote clipboard is busy. Try again." }); }
                    }
                }
                string active, activeSync; long generation;
                lock (_gate) { active = _channel; activeSync = _syncId; generation = _generation; }
                if (Current(active, generation))
                {
                    if (!allowed()) { Stop(active); Reply(active, activeSync, "clipboard.state", new { enabled = false, message = "Clipboard sync stopped by local policy or pause." }); }
                    else
                    {
                        try
                        {
                            var text = ui.GetClipboardText();
                            if (text is not null && text.Length <= 10_000 && text != _lastText && Current(active, generation))
                            {
                                var initial = _lastText is null;
                                // Update baseline only when the bounded outgoing channel accepts it.
                                if (send(JsonSerializer.Serialize(new { type = "clipboard.update", channelId = active, syncId = activeSync, detail = new { text, initial } }))) _lastText = text;
                            }
                        }
                        catch { /* Windows clipboard ownership can be transient; retry next tick. */ }
                    }
                }
                await Task.Delay(300, token);
            }
        }
        finally { Stop(); _lastText = null; }
    }
}
