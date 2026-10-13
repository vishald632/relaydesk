using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Win32;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal static partial class NativeDeviceReport
{
    public static (AgentDiagnostics Diagnostics, AgentInventory Inventory, AgentHealth Health) Collect(
        NativeMediaPipeline media,
        string controllerLogPath)
    {
        var collectedAt = DateTimeOffset.UtcNow.ToString("O");
        var serviceStatusPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "RelayDesk",
            "service-status.json");
        var installLogPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "RelayDesk",
            "msi-install.log");
        var updateStatusPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "RelayDesk",
            "update-status.json");
        var serviceFresh = File.Exists(serviceStatusPath) &&
            DateTimeOffset.UtcNow - File.GetLastWriteTimeUtc(serviceStatusPath) < TimeSpan.FromMinutes(2);
        var serviceProcess = ProcessRunning("RelayDesk.Agent.Service");

        var diagnostics = new AgentDiagnostics(
            collectedAt,
            new AgentDiagnosticStatus("connected", "Native controller heartbeat is current.", collectedAt, Environment.ProcessId),
            new AgentDiagnosticStatus(
                media.State.ToString().ToLowerInvariant(),
                media.Detail,
                collectedAt,
                Environment.ProcessId),
            ReadJson(updateStatusPath),
            ReadTail(controllerLogPath, 12_000),
            ReadTail(installLogPath, 12_000),
            NativeOperations.Capabilities());

        var memory = ReadMemory();
        var inventory = new AgentInventory(
            ReadCpuName(),
            Environment.ProcessorCount,
            memory.Total,
            memory.Available,
            RuntimeInformation.OSDescription,
            Environment.OSVersion.VersionString,
            RuntimeInformation.OSArchitecture.ToString(),
            Math.Max(0, Environment.TickCount64 / 1_000),
            ReadLocalAddresses(),
            ReadDisks(),
            collectedAt);

        var serviceHealthy = serviceFresh && serviceProcess;
        var health = new AgentHealth(
            serviceHealthy ? "healthy" : "warning",
            [new AgentHealthEntry(
                "RelayDesk Agent Service",
                serviceHealthy ? "Running" : serviceProcess ? "Starting" : "Not detected",
                serviceFresh ? "Service supervision heartbeat is current." : "Service supervision heartbeat is stale or missing.")],
            [
                new AgentHealthEntry("RelayDesk desktop worker", "Running", $"PID {Environment.ProcessId} · {media.State}"),
                new AgentHealthEntry("RelayDesk native media", media.State.ToString(), media.Detail),
            ],
            collectedAt);
        return (diagnostics, inventory, health);
    }

    private static string ReadCpuName()
    {
        try
        {
            return Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0")
                ?.GetValue("ProcessorNameString")?.ToString()?.Trim() ?? "Windows processor";
        }
        catch { return "Windows processor"; }
    }

    private static (long Total, long Available) ReadMemory()
    {
        var status = new MemoryStatus { Length = (uint)Marshal.SizeOf<MemoryStatus>() };
        return GlobalMemoryStatusEx(ref status)
            ? (checked((long)Math.Min(status.TotalPhysical, long.MaxValue)), checked((long)Math.Min(status.AvailablePhysical, long.MaxValue)))
            : (0, 0);
    }

    private static IReadOnlyList<string> ReadLocalAddresses()
    {
        try
        {
            return Dns.GetHostAddresses(Dns.GetHostName())
                .Where(address =>
                    (address.AddressFamily is AddressFamily.InterNetwork or AddressFamily.InterNetworkV6) &&
                    !IPAddress.IsLoopback(address))
                .Select(address => address.ToString())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .Take(16)
                .ToArray();
        }
        catch { return []; }
    }

    private static IReadOnlyList<AgentDisk> ReadDisks()
    {
        var disks = new List<AgentDisk>();
        foreach (var drive in DriveInfo.GetDrives().Where(item => item.DriveType == DriveType.Fixed).Take(16))
        {
            try
            {
                if (drive.IsReady) disks.Add(new AgentDisk(drive.Name, drive.DriveFormat, drive.TotalSize, drive.AvailableFreeSpace));
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        return disks;
    }

    private static bool ProcessRunning(string name)
    {
        var processes = Process.GetProcessesByName(name);
        try { return processes.Length > 0; }
        finally { foreach (var process in processes) process.Dispose(); }
    }

    private static string ReadTail(string path, int maximumCharacters)
    {
        try
        {
            if (!File.Exists(path)) return string.Empty;
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var bytesToRead = Math.Min(stream.Length, maximumCharacters * 4L);
            stream.Seek(-bytesToRead, SeekOrigin.End);
            using var reader = new StreamReader(stream, detectEncodingFromByteOrderMarks: stream.Position == 0);
            var text = reader.ReadToEnd();
            return text.Length <= maximumCharacters ? text : text[^maximumCharacters..];
        }
        catch { return string.Empty; }
    }

    private static object? ReadJson(string path)
    {
        try
        {
            if (!File.Exists(path)) return null;
            using var document = JsonDocument.Parse(File.ReadAllText(path));
            return document.RootElement.Clone();
        }
        catch { return null; }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryStatus
    {
        public uint Length;
        public uint MemoryLoad;
        public ulong TotalPhysical;
        public ulong AvailablePhysical;
        public ulong TotalPageFile;
        public ulong AvailablePageFile;
        public ulong TotalVirtual;
        public ulong AvailableVirtual;
        public ulong AvailableExtendedVirtual;
    }

    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GlobalMemoryStatusEx(ref MemoryStatus status);
}
