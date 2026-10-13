using System.ComponentModel;
using RelayDesk.Agent.Core;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace RelayDesk.Agent.Service;

internal sealed class DesktopSessionSupervisor(ILogger<DesktopSessionSupervisor> logger) : BackgroundService
{
    private readonly Dictionary<uint, DateTimeOffset> _lastLaunchBySession = [];

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("Per-user desktop worker supervision is active.");
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                foreach (var sessionId in ActiveDesktopSessions())
                {
                    try { EnsureActiveSessionWorker(sessionId); }
                    catch (Exception error) { logger.LogWarning(error, "Desktop worker startup failed in session {SessionId}.", sessionId); }
                }
            }
            catch (Exception error)
            {
                logger.LogWarning(error, "The interactive desktop worker could not be supervised.");
            }
            await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
        }
    }

    private void EnsureActiveSessionWorker(uint sessionId)
    {
        var executable = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "RelayDesk.Agent.Desktop.exe"));
        if (!File.Exists(executable)) throw new FileNotFoundException("The signed desktop worker is missing.", executable);
        if (WorkerExistsInSession(sessionId, executable)) return;
        if (_lastLaunchBySession.TryGetValue(sessionId, out var lastLaunch) && DateTimeOffset.UtcNow - lastLaunch < TimeSpan.FromSeconds(20)) return;
        _lastLaunchBySession[sessionId] = DateTimeOffset.UtcNow;
        LaunchInSession(sessionId, executable, "--service-child");
        logger.LogInformation("Started the RelayDesk desktop worker in Windows session {SessionId}.", sessionId);
    }

    internal static bool HasActiveDesktopSession()
    {
        try { return ActiveDesktopSessions().Count > 0; }
        catch { return false; }
    }

    private static IReadOnlyList<uint> ActiveDesktopSessions()
    {
        if (!WTSEnumerateSessions(IntPtr.Zero, 0, 1, out var buffer, out var count))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not enumerate active desktop sessions.");
        try
        {
            var sessions = new List<uint>();
            var size = Marshal.SizeOf<WtsSessionInfo>();
            for (var index = 0; index < count; index++)
            {
                var session = Marshal.PtrToStructure<WtsSessionInfo>(IntPtr.Add(buffer, checked(index * size)));
                if (NativePublisherPolicy.IsActiveDesktopSession(session.SessionId, session.State)) sessions.Add(session.SessionId);
            }
            return sessions;
        }
        finally { WTSFreeMemory(buffer); }
    }

    private bool WorkerExistsInSession(uint sessionId, string expectedExecutable)
    {
        var found = false;
        foreach (var process in Process.GetProcessesByName("RelayDesk.Agent.Desktop"))
        {
            try
            {
                if (process.SessionId != sessionId) continue;
                var path = process.MainModule?.FileName;
                if (string.Equals(Path.GetFullPath(path ?? string.Empty), expectedExecutable, StringComparison.OrdinalIgnoreCase))
                {
                    found = true;
                    continue;
                }
                if (IsLegacyPerUserWorker(path))
                {
                    logger.LogWarning("Stopping legacy per-user RelayDesk worker {Path} before starting the MSI-managed worker.", path);
                    process.Kill(entireProcessTree: true);
                    process.WaitForExit(5_000);
                }
            }
            catch (Exception error) when (error is InvalidOperationException or Win32Exception or ArgumentException)
            {
                logger.LogDebug(error, "Could not inspect a RelayDesk desktop worker during migration.");
            }
            finally { process.Dispose(); }
        }
        return found;
    }

    private static bool IsLegacyPerUserWorker(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return false;
        var normalized = path.Replace('/', '\\');
        return normalized.EndsWith(@"\AppData\Local\Programs\RelayDesk\RelayDesk.Agent.Desktop.exe", StringComparison.OrdinalIgnoreCase);
    }

    private static void LaunchInSession(uint sessionId, string executable, string arguments)
    {
        if (!WTSQueryUserToken(sessionId, out var userToken)) throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows did not provide an interactive user token.");
        IntPtr primaryToken = IntPtr.Zero;
        IntPtr environment = IntPtr.Zero;
        try
        {
            if (!DuplicateTokenEx(userToken, 0x02000000, IntPtr.Zero, 2, 1, out primaryToken))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not create a primary desktop token.");
            if (!CreateEnvironmentBlock(out environment, primaryToken, false))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not create the desktop environment.");

            var startup = new StartupInfo { Size = Marshal.SizeOf<StartupInfo>(), Desktop = @"winsta0\default" };
            var commandLine = $"\"{executable}\" {arguments}";
            if (!CreateProcessAsUser(primaryToken, executable, commandLine, IntPtr.Zero, IntPtr.Zero, false, 0x00000400, environment, Path.GetDirectoryName(executable), ref startup, out var processInfo))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not start the desktop worker.");
            CloseHandle(processInfo.Thread);
            CloseHandle(processInfo.Process);
        }
        finally
        {
            if (environment != IntPtr.Zero) DestroyEnvironmentBlock(environment);
            if (primaryToken != IntPtr.Zero) CloseHandle(primaryToken);
            CloseHandle(userToken);
        }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct StartupInfo
    {
        public int Size;
        public string? Reserved;
        public string? Desktop;
        public string? Title;
        public int X;
        public int Y;
        public int XSize;
        public int YSize;
        public int XCountChars;
        public int YCountChars;
        public int FillAttribute;
        public int Flags;
        public short ShowWindow;
        public short Reserved2;
        public IntPtr Reserved2Pointer;
        public IntPtr StandardInput;
        public IntPtr StandardOutput;
        public IntPtr StandardError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInformation
    {
        public IntPtr Process;
        public IntPtr Thread;
        public int ProcessId;
        public int ThreadId;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WtsSessionInfo
    {
        public uint SessionId;
        public IntPtr StationName;
        public int State;
    }

    [DllImport("wtsapi32.dll", EntryPoint = "WTSEnumerateSessionsW", SetLastError = true)]
    private static extern bool WTSEnumerateSessions(IntPtr server, uint reserved, uint version, out IntPtr sessions, out int count);

    [DllImport("wtsapi32.dll")]
    private static extern void WTSFreeMemory(IntPtr memory);

    [DllImport("wtsapi32.dll", SetLastError = true)]
    private static extern bool WTSQueryUserToken(uint sessionId, out IntPtr token);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool DuplicateTokenEx(IntPtr existingToken, uint desiredAccess, IntPtr attributes, int impersonationLevel, int tokenType, out IntPtr newToken);

    [DllImport("userenv.dll", SetLastError = true)]
    private static extern bool CreateEnvironmentBlock(out IntPtr environment, IntPtr token, bool inherit);

    [DllImport("userenv.dll", SetLastError = true)]
    private static extern bool DestroyEnvironmentBlock(IntPtr environment);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateProcessAsUser(IntPtr token, string applicationName, string commandLine, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, uint creationFlags, IntPtr environment, string? currentDirectory, ref StartupInfo startupInfo, out ProcessInformation processInformation);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
}
