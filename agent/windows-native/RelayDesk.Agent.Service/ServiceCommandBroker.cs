using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Win32;
using RelayDesk.Agent.Core;
using RelayDesk.Agent.Desktop;
namespace RelayDesk.Agent.Service;

internal static class ServiceCommandBroker
{
    private static readonly SemaphoreSlim Gate = new(1, 1);
    public static async Task<object> ExecuteAsync(string commandId, int clientSession, CancellationToken token)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(commandId, "^cmd_[a-zA-Z0-9_-]{1,100}$")) throw new InvalidDataException("Invalid command ID.");
        await Gate.WaitAsync(token);
        try {
            var authority = ServiceEnrollment.Load();
            var receipt = Path.Combine(ServiceEnrollment.DirectoryPath, commandId + ".json");
            if (File.Exists(receipt)) {
                var cached = JsonSerializer.Deserialize<JsonElement>(await File.ReadAllTextAsync(receipt, token));
                if (cached.TryGetProperty("state", out var state) && state.GetString() == "accepted") throw new InvalidOperationException("This request was already accepted. Its result is uncertain after interruption; check the computer before issuing a new action.");
                return cached;
            }
            using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { BaseAddress = new Uri(authority.Config.ServerUrl), Timeout = TimeSpan.FromSeconds(20) };
            http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", authority.Config.Secret);
            // The desktop supplies only an ID. The server supplies the authorized command and payload.
            using var response = await http.PostAsJsonAsync("/api/agent/service/authorize?agentId=" + Uri.EscapeDataString(authority.Config.AgentId), new { commandId }, token);
            response.EnsureSuccessStatusCode();
            var command = await response.Content.ReadFromJsonAsync<AgentCommand>(ServiceEnrollment.JsonOptions, token) ?? throw new InvalidDataException("Missing service command.");
            // Durable at-most-once marker: a crash requires a fresh technician request, never a blind replay.
            await File.WriteAllTextAsync(receipt, JsonSerializer.Serialize(new { state = "accepted", message = "Previously accepted; check device state before retrying." }), token);
            object result;
            switch (command.Type) {
                case "system-restart": case "system-shutdown":
                    var delay = command.Payload.TryGetProperty("delaySeconds", out var d) ? Math.Clamp(d.GetInt32(), 30, 300) : 60;
                    var info = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "shutdown.exe")) { UseShellExecute = false, CreateNoWindow = true };
                    foreach (var arg in new[] { command.Type == "system-restart" ? "/r" : "/s", "/t", delay.ToString(), "/c", "RelayDesk administrator scheduled this action. Save your work." }) info.ArgumentList.Add(arg);
                    using (var process = Process.Start(info) ?? throw new InvalidOperationException("Windows could not schedule the power action.")) {
                        await process.WaitForExitAsync(token); if (process.ExitCode != 0) throw new InvalidOperationException("Windows rejected the power action: " + process.ExitCode);
                    }
                    result = new { state = "scheduled", delaySeconds = delay, executionContext = "LocalSystem service" }; break;
                case "agent-uninstall":
                    RemoteUninstall.Schedule(authority.Config.ServerUrl, command.Id, command.Payload.GetProperty("receiptToken").GetString()!);
                    result = new { state = "scheduled", message = "Removal scheduled; dashboard awaits MSI confirmation." }; break;
                case "operation-run":
                    result = await ServiceOperations.RunAsync(command.Payload.GetProperty("operationType").GetString()!, token); break;
                case "secure-attention":
                    using (var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System")) {
                        if (key?.GetValue("SoftwareSASGeneration") is not int policy || (policy != 1 && policy != 3)) throw new InvalidOperationException("Windows policy does not allow services to send Ctrl+Alt+Delete. Enable Software Secure Attention Sequence for Services in Windows policy.");
                    }
                    if (clientSession < 1 || clientSession != unchecked((int)WTSGetActiveConsoleSessionId())) throw new InvalidOperationException("Ctrl+Alt+Delete currently supports the active console session only.");
                    SendSAS(false);
                    result = new { state = "requested", message = "Windows secure attention requested. Windows provides no delivery acknowledgement." }; break;
                case "rotate-secret":
                    var secret = command.Payload.GetProperty("secret").GetString()!;
                    (authority with { Config = authority.Config with { Secret = secret } }).Save();
                    result = new { state = "saved", message = "Protected service credential updated." }; break;
                default: throw new UnauthorizedAccessException("This command is not permitted by the service.");
            }
            await File.WriteAllTextAsync(receipt, JsonSerializer.Serialize(result), token);
            foreach (var old in Directory.EnumerateFiles(ServiceEnrollment.DirectoryPath, "cmd_*.json").Where(p => File.GetLastWriteTimeUtc(p) < DateTime.UtcNow.AddDays(-8))) File.Delete(old);
            return result;
        } finally { Gate.Release(); }
    }
    [DllImport("kernel32.dll")] private static extern uint WTSGetActiveConsoleSessionId();
    [DllImport("sas.dll", SetLastError = false)] private static extern void SendSAS([MarshalAs(UnmanagedType.Bool)] bool asUser);
}
