using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal static class ServiceIdentityVerifier
{
    public static void Verify(uint pipePid)
    {
        // Query the SCM registration rather than opening a SYSTEM process, which can be denied to normal users.
        // These handles grant no start, stop, configuration, debug or process-injection rights.
        using var manager = OpenSCManager(null, null, 0x0001); // SC_MANAGER_CONNECT
        if (manager.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot query Windows Service Control Manager.");
        using var service = OpenService(manager, "RelayDeskAgent", 0x0001 | 0x0004); // QUERY_CONFIG | QUERY_STATUS
        if (service.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot query the registered RelayDesk service. Check its read-only service permissions.");
        if (!QueryServiceStatusEx(service, 0, out var status, Marshal.SizeOf<ServiceStatusProcess>(), out _))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not report the RelayDesk service PID.");
        _ = QueryServiceConfig(service, IntPtr.Zero, 0, out var needed);
        if (Marshal.GetLastWin32Error() != 122 || needed < Marshal.SizeOf<ServiceConfig>() || needed > 8192)
            throw new InvalidOperationException("Windows returned an invalid service configuration size.");
        var buffer = Marshal.AllocHGlobal(needed);
        try {
            if (!QueryServiceConfig(service, buffer, needed, out _)) throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not read RelayDesk service configuration.");
            var config = Marshal.PtrToStructure<ServiceConfig>(buffer);
            var expected = Path.Combine(AppContext.BaseDirectory, "RelayDesk.Agent.Service.exe");
            if (!ServiceIdentityPolicy.Matches(pipePid, status.ProcessId, status.CurrentState, config.ServiceType,
                Marshal.PtrToStringUni(config.BinaryPath) ?? "", expected, Marshal.PtrToStringUni(config.StartName) ?? ""))
                throw new UnauthorizedAccessException("The pipe server does not match the running, installed LocalSystem RelayDesk service.");
        } finally { Marshal.FreeHGlobal(buffer); }
    }

    [StructLayout(LayoutKind.Sequential)] private struct ServiceStatusProcess
    {
        public uint ServiceType, CurrentState, ControlsAccepted, Win32ExitCode, ServiceSpecificExitCode, CheckPoint, WaitHint, ProcessId, ServiceFlags;
    }
    [StructLayout(LayoutKind.Sequential)] private struct ServiceConfig
    {
        public uint ServiceType, StartType, ErrorControl;
        public IntPtr BinaryPath, LoadOrderGroup;
        public uint TagId;
        public IntPtr Dependencies, StartName, DisplayName;
    }
    private sealed class ScHandle : SafeHandleZeroOrMinusOneIsInvalid
    {
        public ScHandle() : base(true) { }
        protected override bool ReleaseHandle() => CloseServiceHandle(handle);
    }
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern ScHandle OpenSCManager(string? machine, string? database, uint access);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern ScHandle OpenService(ScHandle manager, string name, uint access);
    [DllImport("advapi32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool QueryServiceStatusEx(ScHandle service, int level, out ServiceStatusProcess status, int size, out int needed);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool QueryServiceConfig(ScHandle service, IntPtr buffer, int size, out int needed);
    [DllImport("advapi32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)] private static extern bool CloseServiceHandle(IntPtr handle);
}
