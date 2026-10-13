using System.Diagnostics;

namespace RelayDesk.Agent.Watchdog;

internal static class Program
{
    private static readonly string DataDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RelayDesk");
    private static readonly string UserExitPath = Path.Combine(DataDirectory, "agent-exit-requested");
    private static readonly string UpdateLockPath = Path.Combine(DataDirectory, "agent-update.lock");
    private static readonly string LogPath = Path.Combine(DataDirectory, "watchdog.log");

    private static async Task<int> Main()
    {
        if (!OperatingSystem.IsWindows()) return 2;
        Directory.CreateDirectory(DataDirectory);
        using var mutex = new Mutex(true, "Local\\RelayDesk.Agent.Watchdog", out var firstInstance);
        if (!firstInstance) return 0;

        TryDelete(UserExitPath);
        var agentPath = Path.Combine(AppContext.BaseDirectory, "RelayDesk.Agent.Desktop.exe");
        if (!File.Exists(agentPath))
        {
            Log("The native desktop agent executable is missing.");
            return 3;
        }

        var rapidFailures = 0;
        while (true)
        {
            if (File.Exists(UpdateLockPath) || File.Exists(UserExitPath)) return 0;
            try
            {
                var existing = Process.GetProcessesByName("RelayDesk.Agent.Desktop").FirstOrDefault();
                var process = existing ?? Process.Start(new ProcessStartInfo(agentPath)
                {
                    UseShellExecute = true,
                    WorkingDirectory = AppContext.BaseDirectory,
                });
                if (process is null) throw new InvalidOperationException("Windows did not start the RelayDesk tray agent.");
                var startedAt = DateTimeOffset.UtcNow;
                await process.WaitForExitAsync();
                if (File.Exists(UpdateLockPath) || File.Exists(UserExitPath)) return 0;
                rapidFailures = DateTimeOffset.UtcNow - startedAt < TimeSpan.FromSeconds(30) ? rapidFailures + 1 : 0;
                var delay = TimeSpan.FromSeconds(Math.Min(60, Math.Pow(2, Math.Min(rapidFailures, 5))));
                Log($"Tray agent stopped unexpectedly with exit code {process.ExitCode}; restarting in {delay.TotalSeconds:0} seconds.");
                await Task.Delay(delay);
            }
            catch (Exception error)
            {
                rapidFailures++;
                Log($"Watchdog problem: {error.Message}");
                await Task.Delay(TimeSpan.FromSeconds(Math.Min(60, Math.Pow(2, Math.Min(rapidFailures, 5)))));
            }
        }
    }

    private static void TryDelete(string path)
    {
        try { File.Delete(path); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private static void Log(string message)
    {
        try { File.AppendAllText(LogPath, $"{DateTimeOffset.UtcNow:O} {message}{Environment.NewLine}"); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}
