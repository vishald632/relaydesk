using System.Collections.Concurrent;
using System.Text.Json;
using RelayDesk.Agent.Desktop;

namespace RelayDesk.Agent.Desktop
{
    internal interface ILocalAgentUi
    {
        bool RequestApproval(string title, string message, int timeoutSeconds = 45, CancellationToken cancellationToken = default);
        void SetClipboardText(string text);
        string? GetClipboardText();
    }
}

internal static class ClipboardSyncChecks
{
    private sealed class Ui : ILocalAgentUi
    {
        public bool Approve = true;
        public bool Hold;
        public string Text = "initial remote text";
        public int Prompts;
        public bool RequestApproval(string title, string message, int timeoutSeconds = 45, CancellationToken cancellationToken = default)
        {
            Interlocked.Increment(ref Prompts);
            if (Hold) cancellationToken.WaitHandle.WaitOne(TimeSpan.FromSeconds(5));
            return Approve && !cancellationToken.IsCancellationRequested;
        }
        public void SetClipboardText(string text) => Text = text;
        public string? GetClipboardText() => Text;
    }
    private static JsonElement Message(string type, string syncId = "clip_test", string text = "") => JsonSerializer.SerializeToElement(new { type, channelId = "viewer-test", syncId, text, requestId = "write_test" });
    private static async Task Until(Func<bool> condition)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        while (!condition()) await Task.Delay(20, timeout.Token);
    }
    public static async Task RunAsync()
    {
        var ui = new Ui(); var allowed = true; var output = new ConcurrentQueue<string>();
        var sync = new NativeClipboardSync(ui, () => allowed, () => false, data => { output.Enqueue(data); return true; });
        using var lifetime = new CancellationTokenSource();var loop = Task.Run(() => sync.RunAsync(lifetime.Token));
        sync.Enqueue(Message("clipboard.write", text: "must not write"));
        if (ui.Text != "initial remote text") throw new Exception("Clipboard wrote without approval.");
        sync.Enqueue(Message("clipboard.start"));await Until(() => output.Any(s => s.Contains("clipboard.update")));
        if (ui.Prompts != 1) throw new Exception("Clipboard consent was skipped.");
        sync.Enqueue(Message("clipboard.write", text: "local Unicode नमस्ते"));await Until(() => output.Any(s => s.Contains("clipboard.written")));
        if (ui.Text != "local Unicode नमस्ते") throw new Exception("Approved clipboard write failed.");
        var before = output.Count(s => s.Contains("clipboard.update"));await Task.Delay(650);
        if (output.Count(s => s.Contains("clipboard.update")) != before) throw new Exception("Clipboard write echoed back as a remote change.");
        ui.Text = "remote copied path";await Until(() => output.Count(s => s.Contains("clipboard.update")) > before);
        allowed = false;await Until(() => output.Any(s => s.Contains("local policy or pause")));
        ui.Text = "private after policy stop";await Task.Delay(400);
        if (output.Any(s => s.Contains("private after policy stop"))) throw new Exception("Policy stop leaked clipboard text.");
        lifetime.Cancel();try { await loop; } catch (OperationCanceledException) { }
        // Stop must cancel an in-progress local approval and prevent late enabling.
        var waitingUi = new Ui { Hold = true };var waitingOutput = new ConcurrentQueue<string>();
        var waiting = new NativeClipboardSync(waitingUi, () => true, () => false, s => { waitingOutput.Enqueue(s); return true; });
        using var waitingLifetime = new CancellationTokenSource();var waitingLoop = Task.Run(() => waiting.RunAsync(waitingLifetime.Token));
        waiting.Enqueue(Message("clipboard.start"));await Until(() => waitingUi.Prompts == 1);waiting.Stop();await Task.Delay(400);
        if (waitingOutput.Any(s => s.Contains("clipboard.update") || s.Contains("\"enabled\":true"))) throw new Exception("Late approval enabled a stopped clipboard session.");
        waitingLifetime.Cancel();try { await waitingLoop; } catch (OperationCanceledException) { }
        Console.WriteLine("Clipboard policy tests passed: consent, no echo, change detection, policy stop and pending approval cancellation.");
    }
}
