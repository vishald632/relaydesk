using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Principal;
using System.Text;
using System.Text.Json;

namespace RelayDesk.Agent.Desktop;

internal static class NativeOperations
{
    // Only fixed, versioned scripts run here. No script, path, or shell argument comes from a job payload.
    private static readonly Dictionary<string, (string Script, int Seconds, bool Admin)> Operations = new()
    {
        ["inventory-refresh"] = ("Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,LastBootUpTime,TotalVisibleMemorySize,FreePhysicalMemory | ConvertTo-Json -Compress", 30, false),
        ["process-list"] = ("Get-Process | Select-Object -First 40 Id,ProcessName,CPU,WorkingSet64 | ConvertTo-Json -Compress", 30, false),
        ["service-list"] = ("Get-Service | Select-Object -First 40 Name,Status,StartType | ConvertTo-Json -Compress", 30, false),
        ["installed-apps"] = ("Get-ItemProperty 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object DisplayName | Select-Object -First 30 DisplayName,DisplayVersion | ConvertTo-Json -Compress", 60, false),
        ["event-log-summary"] = ("Get-WinEvent -FilterHashtable @{LogName='System';Level=1,2,3} -MaxEvents 10 | Select-Object TimeCreated,Id,ProviderName,@{n='Message';e={$_.Message.Substring(0,[Math]::Min(300,$_.Message.Length))}} | ConvertTo-Json -Compress", 45, false),
        ["windows-update-scan"] = ("$s=New-Object -ComObject Microsoft.Update.Session; $r=$s.CreateUpdateSearcher().Search('IsInstalled=0 and IsHidden=0'); $r.Updates | Select-Object -First 20 Title,IsDownloaded | ConvertTo-Json -Compress", 90, false),
        ["device-manager-warnings"] = ("Get-CimInstance Win32_PnPEntity -Filter 'ConfigManagerErrorCode <> 0' | Select-Object -First 20 Name,ConfigManagerErrorCode | ConvertTo-Json -Compress", 45, false),
        ["network-diagnostics"] = ("Get-NetIPConfiguration | Select-Object InterfaceAlias,IPv4Address,IPv4DefaultGateway,DNSServer | ConvertTo-Json -Depth 3 -Compress", 45, false),
        ["disk-health"] = ("Get-PhysicalDisk | Select-Object FriendlyName,MediaType,HealthStatus,OperationalStatus,Size | ConvertTo-Json -Compress", 45, false),
        ["flush-dns"] = ("Clear-DnsClientCache; 'DNS resolver cache cleared.'", 30, true),
        ["repair-relaydesk"] = ("$s=Get-Service -Name 'RelayDeskAgent'; Set-Service -Name $s.Name -StartupType Automatic; if($s.Status -ne 'Running'){Start-Service -Name $s.Name}; Get-Service -Name $s.Name | Select-Object Name,Status,StartType | ConvertTo-Json -Compress", 120, true),
    };

    private static bool SecureAttentionAllowed { get { using var key = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System"); return key?.GetValue("SoftwareSASGeneration") is int value && (value == 1 || value == 3); } }
    public static bool Elevated { get { using var identity = WindowsIdentity.GetCurrent(); return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator); } }
    public static object Capabilities() => new
    {
        commands = new[] { "input", "shared-browser-input", "stream-config", "screenshot-request", "privacy-screen", "local-input", "clipboard-set", "clipboard-sync", "operation-run", "wake-on-lan", "diagnose-repair", "file-download", "file-upload" }.Concat(ServiceIpcClient.PrivilegedReady ? new[] { "system-restart", "system-shutdown", "agent-uninstall", "rotate-secret" } : Array.Empty<string>()).Concat(ServiceIpcClient.PrivilegedReady && SecureAttentionAllowed ? new[] { "secure-attention" } : Array.Empty<string>()).ToArray(),
        operations = Operations.Where(pair => !pair.Value.Admin || Elevated || ServiceIpcClient.Ready).Select(pair => pair.Key).ToArray(),
        elevated = Elevated,
        serviceReady = ServiceIpcClient.Ready,
        privilegedReady = ServiceIpcClient.PrivilegedReady,
        desktopState = DesktopReadiness.State(),
        networkAdapters = NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
            .SelectMany(n => n.GetIPProperties().UnicastAddresses.Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork)
                .Select(a => new { name = n.Name, macAddress = n.GetPhysicalAddress().ToString(), address = a.Address.ToString(), mask = a.IPv4Mask.ToString(), broadcast = Broadcast(a.Address, a.IPv4Mask).ToString() })).Take(16).ToArray(),
    };

    private static IPAddress Broadcast(IPAddress address, IPAddress mask) => new(address.GetAddressBytes().Zip(mask.GetAddressBytes(), (a, m) => (byte)(a | ~m)).ToArray());

    public static async Task<object> RunAsync(string operation, CancellationToken cancellationToken)
    {
        if (!Operations.TryGetValue(operation, out var spec)) throw new InvalidOperationException("This operation is not supported by this agent.");
        if (spec.Admin && (ServiceIpcClient.Ready || !Elevated)) return await ServiceIpcClient.RequestOperationAsync(operation, cancellationToken);
        var script = "$ErrorActionPreference='Stop'; try { " + spec.Script + " } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
        using var process = new Process { StartInfo = new ProcessStartInfo
        {
            FileName = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), @"WindowsPowerShell\v1.0\powershell.exe"),
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true,
        }};
        foreach (var argument in new[] { "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Convert.ToBase64String(Encoding.Unicode.GetBytes(script)) }) process.StartInfo.ArgumentList.Add(argument);
        if (!process.Start()) throw new InvalidOperationException("Windows could not start the operation.");
        // Drain both streams even after the retained output limit to avoid pipe deadlock.
        var output = ReadBoundedAsync(process.StandardOutput);
        var error = ReadBoundedAsync(process.StandardError);
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(spec.Seconds));
        try { await process.WaitForExitAsync(deadline.Token); }
        catch (OperationCanceledException)
        {
            try { process.Kill(entireProcessTree: true); } catch (InvalidOperationException) { }
            await Task.WhenAll(output, error);
            if (cancellationToken.IsCancellationRequested) throw;
            throw new TimeoutException($"The operation exceeded {spec.Seconds} seconds and was stopped.");
        }
        var text = await output; var problem = await error;
        if (process.ExitCode != 0) throw new InvalidOperationException(string.IsNullOrWhiteSpace(problem) ? $"Windows operation failed with exit code {process.ExitCode}." : problem[..Math.Min(problem.Length, 400)]);
        return new { operation, output = text, truncated = text.Length >= 4000, exitCode = process.ExitCode };
    }

    private static async Task<string> ReadBoundedAsync(StreamReader reader)
    {
        var result = new StringBuilder(); var buffer = new char[1024]; int count;
        while ((count = await reader.ReadAsync(buffer.AsMemory())) > 0)
            if (result.Length < 4000) result.Append(buffer, 0, Math.Min(count, 4000 - result.Length));
        return result.ToString();
    }

    public static async Task<object> WakeAsync(JsonElement payload, CancellationToken cancellationToken)
    {
        var mac = payload.GetProperty("macAddress").GetString() ?? "";
        var compact = mac.Replace(":", "").Replace("-", "");
        if (compact.Length != 12 || !compact.All(Uri.IsHexDigit)) throw new InvalidDataException("A valid six-byte MAC address is required.");
        if (!IPAddress.TryParse(payload.GetProperty("broadcastAddress").GetString(), out var destination) || destination.AddressFamily != AddressFamily.InterNetwork) throw new InvalidDataException("A valid IPv4 subnet broadcast address is required.");
        var addresses = NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
            .SelectMany(n => n.GetIPProperties().UnicastAddresses).Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork && Broadcast(a.Address, a.IPv4Mask).Equals(destination)).ToArray();
        if (addresses.Length == 0) throw new InvalidOperationException("This relay has no active adapter on the requested broadcast network.");
        var bytes = Convert.FromHexString(compact); var packet = Enumerable.Repeat((byte)255, 6).Concat(Enumerable.Range(0, 16).SelectMany(_ => bytes)).ToArray();
        using var udp = new UdpClient(new IPEndPoint(addresses[0].Address, 0)) { EnableBroadcast = true };
        for (var attempt = 0; attempt < 3; attempt++)
        {
            await udp.SendAsync(packet.AsMemory(), new IPEndPoint(destination, 9), cancellationToken);
            if (attempt < 2) await Task.Delay(500, cancellationToken);
        }
        return new { packetsSent = 3, broadcastAddress = destination.ToString(), message = "Wake packets sent; waiting for the target heartbeat to confirm it is online." };
    }
}
