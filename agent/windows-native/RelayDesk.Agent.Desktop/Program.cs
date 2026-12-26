using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (!OperatingSystem.IsWindows()) return 2;
        if (args.FirstOrDefault() == "--uninstall-worker") return RemoteUninstall.RunAsync(args).GetAwaiter().GetResult();
        ApplicationConfiguration.Initialize();
        var serviceChild = args.Contains("--service-child", StringComparer.OrdinalIgnoreCase);

        try
        {
            if (args.Contains("--enroll", StringComparer.OrdinalIgnoreCase)) return EnrollmentForm.RunSetup();
            if (args.Contains("--provision-service", StringComparer.OrdinalIgnoreCase))
            {
                ServiceEnrollment.Provision(SecureConfigStore.LoadAsync().GetAwaiter().GetResult());
                return 0;
            }
            var importIndex = Array.IndexOf(args, "--import-config");
            if (importIndex >= 0)
            {
                if (importIndex + 1 >= args.Length) throw new ArgumentException("--import-config requires a JSON configuration path.");
                SecureConfigStore.ImportAsync(Path.GetFullPath(args[importIndex + 1])).GetAwaiter().GetResult();
                return 0;
            }

            if (args.Contains("--validate-config", StringComparer.OrdinalIgnoreCase))
            {
                _ = SecureConfigStore.LoadAsync().GetAwaiter().GetResult();
                return 0;
            }

            using var mutex = new Mutex(true, "Local\\RelayDesk.Agent.Desktop", out var firstInstance);
            if (!firstInstance)
            {
                if (!serviceChild)
                    MessageBox.Show(
                        "RelayDesk Agent is already running for this Windows account.",
                        "RelayDesk Agent",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information);
                return 0;
            }

            var configPath = ReadOption(args, "--config") ?? SecureConfigStore.DefaultPath;
            if (!File.Exists(configPath))
            {
                if (!serviceChild)
                    MessageBox.Show(
                        "RelayDesk has not been enrolled for this Windows account. Run the approved installer or import a configuration first.",
                        "RelayDesk Agent",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning);
                return 3;
            }

            var config = SecureConfigStore.LoadAsync(configPath).GetAwaiter().GetResult();
            AgentLifecycle.ClearUserExitMarker();
            Application.Run(new TrayApplicationContext(config));
            GC.KeepAlive(mutex);
            return 0;
        }
        catch (Exception error)
        {
            if (!serviceChild)
                MessageBox.Show(
                    error.Message,
                    "RelayDesk Agent could not start",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
            return 1;
        }
    }

    private static string? ReadOption(IReadOnlyList<string> args, string name)
    {
        for (var index = 0; index < args.Count - 1; index++)
            if (string.Equals(args[index], name, StringComparison.OrdinalIgnoreCase)) return Path.GetFullPath(args[index + 1]);
        return null;
    }
}
