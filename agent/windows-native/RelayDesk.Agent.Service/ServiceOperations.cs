using System.Diagnostics;
using System.Text;

namespace RelayDesk.Agent.Service;

internal static class ServiceOperations
{
    // Requests select a fixed operation; they never supply PowerShell or arguments.
    public static async Task<object> RunAsync(string operation, CancellationToken cancellationToken)
    {
        var script = operation switch
        {
            "flush-dns" => "Clear-DnsClientCache; 'DNS resolver cache cleared.'",
            "repair-relaydesk" => "Set-Service -Name RelayDeskAgent -StartupType Automatic; Get-Service -Name RelayDeskAgent | Select-Object Name,Status,StartType | ConvertTo-Json -Compress",
            _ => throw new UnauthorizedAccessException("This operation is not allowed in the service.")
        };
        using var process = new Process { StartInfo = new ProcessStartInfo
        {
            FileName = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), @"WindowsPowerShell\v1.0\powershell.exe"),
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true
        }};
        script = "$ErrorActionPreference='Stop'; try { " + script + " } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
        foreach (var argument in new[] { "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Convert.ToBase64String(Encoding.Unicode.GetBytes(script)) }) process.StartInfo.ArgumentList.Add(argument);
        if (!process.Start()) throw new InvalidOperationException("Windows could not start the operation.");
        var output = ReadBoundedAsync(process.StandardOutput);
        var error = ReadBoundedAsync(process.StandardError);
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(30));
        try { await process.WaitForExitAsync(deadline.Token); }
        catch (OperationCanceledException)
        {
            try { process.Kill(entireProcessTree: true); } catch (InvalidOperationException) { }
            await Task.WhenAll(output, error);
            if (cancellationToken.IsCancellationRequested) throw;
            throw new TimeoutException("The service repair exceeded 30 seconds and was stopped.");
        }
        var text = await output; var problem = await error;
        if (process.ExitCode != 0) throw new InvalidOperationException(string.IsNullOrWhiteSpace(problem) ? "Windows service operation failed." : problem);
        return new { operation, output = text, truncated = text.Length >= 4000, exitCode = process.ExitCode, executionContext = "Windows service (LocalSystem)" };
    }

    private static async Task<string> ReadBoundedAsync(StreamReader reader)
    {
        var result = new StringBuilder(); var buffer = new char[1024]; int count;
        while ((count = await reader.ReadAsync(buffer.AsMemory())) > 0)
            if (result.Length < 4000) result.Append(buffer, 0, Math.Min(count, 4000 - result.Length));
        return result.ToString();
    }
}
