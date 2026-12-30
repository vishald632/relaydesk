using System.Diagnostics;
using System.Net.Http.Json;
using System.Security.AccessControl;
using System.Security.Principal;
using Microsoft.Win32;

namespace RelayDesk.Agent.Desktop;

internal static class RemoteUninstall
{
    [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, SetLastError = true)]
    [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
    private static extern bool MoveFileEx(string existing, string? replacement, int flags);
    private static bool IsElevated { get { using var identity = WindowsIdentity.GetCurrent(); return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator); } }
    private static string TaskName(string id) => "RelayDesk-Removal-" + id;
    public static void Schedule(string server, string id, string token)
    {
        if (!IsElevated) throw new InvalidOperationException("Remote uninstall requires the elevated service-managed agent.");
        if (!System.Text.RegularExpressions.Regex.IsMatch(id, "^[a-zA-Z0-9_-]+$") || !System.Text.RegularExpressions.Regex.IsMatch(token, "^[a-zA-Z0-9_-]+$")) throw new InvalidOperationException("Invalid uninstall request.");
        var origin = new Uri(server);
        if (origin.Scheme != "https" || origin.AbsolutePath != "/" || origin.UserInfo.Length != 0 || origin.Query.Length != 0) throw new InvalidOperationException("Uninstall requires the configured HTTPS origin.");
        var directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "RelayDesk", TaskName(id));
        var security = new DirectorySecurity(); security.SetAccessRuleProtection(true, false);
        foreach (var sid in new[] { WellKnownSidType.BuiltinAdministratorsSid, WellKnownSidType.LocalSystemSid }) security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid, null), FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        FileSystemAclExtensions.Create(new DirectoryInfo(directory), security);
        var helper = Path.Combine(directory, "RelayDesk-Removal.exe");
        foreach (var source in Directory.EnumerateFiles(AppContext.BaseDirectory, "*", SearchOption.AllDirectories)) {
            var target = Path.Combine(directory, Path.GetRelativePath(AppContext.BaseDirectory, source));
            Directory.CreateDirectory(Path.GetDirectoryName(target)!); File.Copy(source, target, true);
        }
        // Keep the original apphost filename so its companion DLL and runtime files resolve.
        helper = Path.Combine(directory, Path.GetFileName(Environment.ProcessPath!));
        // A separate task survives the service stopping its desktop process tree.
        dynamic scheduler = Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service")!)!;
        scheduler.Connect(); dynamic root = scheduler.GetFolder("\\");
        dynamic definition = scheduler.NewTask(0);
        definition.RegistrationInfo.Description = "Administrator-requested RelayDesk removal and confirmation.";
        definition.Principal.UserId = WindowsIdentity.GetCurrent().Name;
        var logonType = WindowsIdentity.GetCurrent().IsSystem ? 5 : 3;
        definition.Principal.LogonType = logonType; definition.Principal.RunLevel = 1;
        definition.Settings.ExecutionTimeLimit = "PT15M";
        definition.Settings.DisallowStartIfOnBatteries = false; definition.Settings.StopIfGoingOnBatteries = false;
        dynamic action = definition.Actions.Create(0); action.Path = helper;
        action.Arguments = "--uninstall-worker " + origin.GetLeftPart(UriPartial.Authority) + " " + id + " " + token;
        dynamic task = root.RegisterTaskDefinition(TaskName(id), definition, 6, WindowsIdentity.GetCurrent().Name, null, logonType, null);
        task.Run(null);
    }
    public static async Task<int> RunAsync(string[] args)
    {
        if (args.Length != 4 || !IsElevated) return 1;
        var server = new Uri(args[1]); var id = args[2]; var token = args[3];
        if (server.Scheme != "https" || server.AbsolutePath != "/") return 1;
        using var mutex = new Mutex(true, "Global\\" + TaskName(id), out var first);
        if (!first) return 0;
        await Task.Delay(5000);
        var success = false; var message = "Uninstall failed.";
        try
        {
            using var hive = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            using var uninstall = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall");
            string? product = null;
            foreach (var name in uninstall?.GetSubKeyNames() ?? []) {
                using var key = uninstall!.OpenSubKey(name);
                if (key is not null && (key.GetValue("DisplayName") as string is "RelayDesk Remote Support" or "Nexas Remote") && key.GetValue("Publisher") as string == "RelayDesk" && Guid.TryParse(name, out _)) { product = name; break; }
            }
            if (product is not null) {
                var start = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "msiexec.exe")) { UseShellExecute = false, CreateNoWindow = true };
                foreach (var value in new[] { "/x", product, "/qn", "/norestart", "/L*v", Path.Combine(Path.GetDirectoryName(Environment.ProcessPath)!, "uninstall.log") }) start.ArgumentList.Add(value);
                using var process = Process.Start(start) ?? throw new InvalidOperationException("Could not launch Windows Installer.");
                using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(10));
                await process.WaitForExitAsync(timeout.Token);
                if (process.ExitCode is not (0 or 1605 or 3010)) throw new InvalidOperationException("Windows Installer returned " + process.ExitCode);
            }
            using var service = hive.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\RelayDeskAgent");
            using var remaining = product is null ? null : uninstall?.OpenSubKey(product);
            success = service is null && remaining is null;
            message = success ? "Windows Installer confirmed removal; service and MSI registration are absent." : "Windows requires a restart or manual check before removal can be confirmed.";
            if (success) {
                var config = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RelayDesk", "config.dpapi");
                if (File.Exists(config)) File.Delete(config);
            }
        } catch (Exception error) { message = error.Message; }
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
        var reported = false;
        for (var attempt = 0; attempt < 10; attempt++) {
            try { using var response = await client.PostAsJsonAsync(new Uri(server, "/api/install/native/uninstall-result"), new { commandId = id, token, success, message }); if (response.IsSuccessStatusCode) { reported = true; break; } } catch { }
            await Task.Delay(10000);
        }
        // Preserve a local result if the network could not acknowledge removal.
        await File.WriteAllTextAsync(Path.Combine(Path.GetDirectoryName(Environment.ProcessPath)!, "result.txt"), message + " Dashboard acknowledged: " + reported);
        try { dynamic scheduler = Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service")!)!; scheduler.Connect(); scheduler.GetFolder("\\").DeleteTask(TaskName(id), 0); } catch { }
        // The running signed helper cannot be deleted immediately; Windows removes it at reboot.
        if (success) _ = MoveFileEx(Environment.ProcessPath!, null, 4);
        return success ? 0 : 1;
    }
}
