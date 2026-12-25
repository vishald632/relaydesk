using System.IO.Compression;
using System.Diagnostics;
using System.Net.Http.Json;
using System.Reflection;
using System.Text.Json;
using Microsoft.Win32;

namespace RelayDesk.Setup;

internal static class Program
{
    public const string ProductVersion = "2.6.22";

    [STAThread]
    private static int Main(string[] args)
    {
        if (!OperatingSystem.IsWindows()) return 2;
        ApplicationConfiguration.Initialize();
        try
        {
            var automaticIndex = Array.IndexOf(args, "--automatic-enroll");
            if (automaticIndex >= 0) return AutomaticEnrollAsync(args, automaticIndex).GetAwaiter().GetResult();
            if (args.Contains("--uninstall", StringComparer.OrdinalIgnoreCase)) return Installer.Uninstall() ? 0 : 1;
            if (args.Contains("--upgrade", StringComparer.OrdinalIgnoreCase))
            {
                Installer.InstallAsync(null, args.Contains("--service-update", StringComparer.OrdinalIgnoreCase)).GetAwaiter().GetResult();
                return 0;
            }
            Application.Run(new SetupForm());
            return 0;
        }
        catch (Exception error)
        {
            TryDelete(Installer.UpdateLockPath);
            MessageBox.Show(error.Message, "RelayDesk setup could not continue", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static async Task<int> AutomaticEnrollAsync(string[] args, int index)
    {
        var code = index + 1 < args.Length ? args[index + 1] : "";
        var tokenIndex = Array.IndexOf(args, "--progress-token");
        var token = tokenIndex >= 0 && tokenIndex + 1 < args.Length ? args[tokenIndex + 1] : "";
        using var client = new HttpClient { BaseAddress = new Uri(ServerUrl), Timeout = TimeSpan.FromSeconds(30) };
        async Task Report(string stage)
        {
            try { using var result = await client.PostAsJsonAsync("/api/install/native/progress", new { code, token, stage }); } catch { }
        }
        try
        {
            if (!System.Text.RegularExpressions.Regex.IsMatch(code, "^[A-Z0-9]{8}$")) throw new InvalidOperationException("Invalid enrollment code.");
            using var response = await client.PostAsJsonAsync("/api/install/native/redeem", new { code, consent = new { persistentAccess = true } });
            using var document = JsonDocument.Parse(await response.Content.ReadAsStreamAsync());
            if (!response.IsSuccessStatusCode) throw new InvalidOperationException(document.RootElement.TryGetProperty("error", out var error) ? error.GetString() : "Enrollment failed.");
            await Report("installing");
            await Installer.InstallAsync(document.RootElement.GetProperty("config").GetRawText());
            return 0;
        }
        catch (Exception error)
        {
            var directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RelayDesk");
            Directory.CreateDirectory(directory);
            await File.WriteAllTextAsync(Path.Combine(directory, "setup-automatic.log"), DateTimeOffset.UtcNow + " " + error.Message);
            await Report("failed");
            return 1;
        }
    }

    public static string ServerUrl => Assembly.GetExecutingAssembly()
        .GetCustomAttributes<AssemblyMetadataAttribute>()
        .FirstOrDefault(item => item.Key == "RelayDeskServerUrl")?.Value?.TrimEnd('/')
        ?? throw new InvalidOperationException("This RelayDesk installer is missing its server address.");

    internal static void TryDelete(string path)
    {
        try { File.Delete(path); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}

internal sealed class SetupForm : Form
{
    private string? _enrollmentConfig;
    private readonly string? _includedCode = EnrollmentLaunchCode.FromSetupPath(Environment.ProcessPath);
    private bool _busy;
    private readonly TextBox _code = new() { CharacterCasing = CharacterCasing.Upper, MaxLength = 8, Width = 412, Font = new Font("Segoe UI", 16, FontStyle.Bold), TextAlign = HorizontalAlignment.Center };
    private readonly Button _install = new() { Text = "Install and allow support", Width = 412, Height = 44, UseVisualStyleBackColor = true };
    private readonly Label _status = new() { AutoSize = true, MaximumSize = new Size(412, 0), ForeColor = Color.DimGray, Visible = false };
    private readonly ProgressBar _progress = new() { Width = 412, Height = 5, Style = ProgressBarStyle.Marquee, Visible = false };

    public SetupForm()
    {
        Text = "RelayDesk Setup";
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(468, (_includedCode is null ? 338 : 278) + (Installer.IsDevelopmentPackage ? 52 : 0));
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        var title = new Label { Text = "Install RelayDesk", AutoSize = true, Font = new Font("Segoe UI", 22, FontStyle.Bold), Margin = new Padding(0, 0, 0, 10) };
        var provider = new Label { Text = "Support provider: " + new Uri(Program.ServerUrl).Host, AutoSize = true, ForeColor = Color.DimGray, Margin = new Padding(0, 0, 0, 10) };
        var consent = new Label
        {
            Text = "Install to allow persistent remote support on this PC, including authorized screen control and bounded privacy/input controls. Use the visible RelayDesk tray icon to pause or exit.",
            AutoSize = true,
            MaximumSize = new Size(412, 0),
            Margin = new Padding(0, 0, 0, 14),
        };
        var layout = new FlowLayoutPanel
        {
            Dock = DockStyle.Fill,
            FlowDirection = FlowDirection.TopDown,
            WrapContents = false,
            AutoScroll = true,
            Padding = new Padding(24, 22, 24, 18),
        };
        layout.Controls.AddRange([title, provider, consent]);
        if (_includedCode is null)
        {
            layout.Controls.Add(new Label { Text = "Installation code", AutoSize = true, Margin = new Padding(0, 0, 0, 3) });
            _code.AccessibleName = "Eight-character installation code";
            _code.Margin = new Padding(0, 0, 0, 12);
            layout.Controls.Add(_code);
        }
        else
        {
            layout.Controls.Add(new Label { Text = "Installation link ready. No code needed.", AutoSize = true, ForeColor = Color.SeaGreen, Margin = new Padding(0, 0, 0, 12) });
        }
        if (Installer.IsDevelopmentPackage)
        {
            layout.Controls.Add(new Label
            {
                Text = "Controlled test only. Setup trusts its development signing certificate on this PC.",
                AutoSize = true, MaximumSize = new Size(412, 0), ForeColor = Color.SaddleBrown, Margin = new Padding(0, 0, 0, 12),
            });
        }
        _install.Margin = new Padding(0, 0, 0, 8);
        _progress.Margin = new Padding(0, 0, 0, 6);
        layout.Controls.AddRange([_install, _progress, _status]);
        Controls.Add(layout);
        AcceptButton = _install;
        // Opening the file does not enroll a device; the labeled approval action is required.
        _install.Click += async (_, _) => await InstallAsync();
        FormClosing += (_, eventArgs) =>
        {
            if (!_busy) return;
            eventArgs.Cancel = true;
            _status.Text = "Installation is running. Please wait.";
        };
    }

    private async Task InstallAsync()
    {
        if (_busy) return;
        var code = _includedCode ?? EnrollmentLaunchCode.FromManualEntry(_code.Text);
        if (code is null)
        {
            _status.Visible = true;
            _status.Text = "Enter the complete eight-character installation code.";
            _code.Focus();
            return;
        }
        _busy = true;
        _install.Enabled = false;
        _code.Enabled = false;
        _progress.Visible = true;
        _status.Visible = true;
        _status.Text = "Preparing RelayDesk…";
        try
        {
            if (_enrollmentConfig is null)
            {
                using var client = new HttpClient { BaseAddress = new Uri(Program.ServerUrl), Timeout = TimeSpan.FromSeconds(30) };
                using var response = await client.PostAsJsonAsync("/api/install/native/redeem", new { code, consent = new { persistentAccess = true } });
                using var document = JsonDocument.Parse(await response.Content.ReadAsStreamAsync());
                if (!response.IsSuccessStatusCode)
                {
                    var message = document.RootElement.TryGetProperty("error", out var problem) ? problem.GetString() : "The installation code could not be redeemed.";
                    throw new InvalidOperationException(message);
                }
                _enrollmentConfig = document.RootElement.GetProperty("config").GetRawText();
            }
            _status.Text = "Installing RelayDesk…";
            await Installer.InstallAsync(_enrollmentConfig);
            _progress.Visible = false;
            _status.Text = "RelayDesk installed. Use the tray icon for status.";
            // Do not require another click after a healthy installation. Retain restart/error notices.
            if (Installer.RestartRequired)
                MessageBox.Show(this, "RelayDesk is installed. Restart Windows to finish replacing files.", "RelayDesk setup complete", MessageBoxButtons.OK, MessageBoxIcon.Information);
            else
                await Task.Delay(1500);
            _busy = false;
            Close();
        }
        catch (Exception error)
        {
            _busy = false;
            _progress.Visible = false;
            _install.Enabled = true;
            _code.Enabled = _enrollmentConfig is null;
            _status.Text = "Setup could not finish. Please retry or contact support.";
            MessageBox.Show(this, error.Message, "RelayDesk setup could not continue", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}

internal static class Installer
{
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string UninstallKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\RelayDesk";
    private static readonly string InstallDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "RelayDesk");
    private static readonly string DataDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RelayDesk");
    public static string UpdateLockPath => Path.Combine(DataDirectory, "agent-update.lock");

    public static bool RestartRequired { get; private set; }
    public static bool IsServicePackage => Metadata("RelayDeskMsiSetup") == "true";
    public static bool IsDevelopmentPackage => Metadata("RelayDeskSigningProfile") == "development";
    private static string? Metadata(string key) => Assembly.GetExecutingAssembly().GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(item => item.Key == key)?.Value;

    public static async Task InstallAsync(string? enrollmentConfig, bool serviceUpdate = false)
    {
        if (IsServicePackage) { await InstallServiceAsync(enrollmentConfig, serviceUpdate); return; }
        if (enrollmentConfig is null && !File.Exists(Path.Combine(DataDirectory, "config.dpapi")))
            throw new InvalidOperationException("RelayDesk cannot upgrade because its protected enrollment is missing. Run a new installation instead.");
        Directory.CreateDirectory(DataDirectory);
        File.WriteAllText(UpdateLockPath, DateTimeOffset.UtcNow.ToString("O"));
        var staging = InstallDirectory + ".new-" + Guid.NewGuid().ToString("N");
        var backup = InstallDirectory + ".previous";
        var hadExistingInstall = Directory.Exists(InstallDirectory);
        try
        {
            StopProcesses();
            Directory.CreateDirectory(staging);
            await ExtractPayloadAsync(staging);
            File.Copy(Environment.ProcessPath ?? throw new InvalidOperationException("Setup path is unavailable."), Path.Combine(staging, "RelayDesk.Setup.exe"), true);

            if (Directory.Exists(backup)) Directory.Delete(backup, true);
            if (Directory.Exists(InstallDirectory)) Directory.Move(InstallDirectory, backup);
            Directory.Move(staging, InstallDirectory);

            if (enrollmentConfig is not null)
            {
                var configPath = Path.Combine(Path.GetTempPath(), "RelayDesk-enrollment-" + Guid.NewGuid().ToString("N") + ".json");
                await File.WriteAllTextAsync(configPath, enrollmentConfig);
                try
                {
                    using var import = Process.Start(new ProcessStartInfo(Path.Combine(InstallDirectory, "RelayDesk.Agent.Desktop.exe"), $"--import-config \"{configPath}\"")
                    {
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WorkingDirectory = InstallDirectory,
                    }) ?? throw new InvalidOperationException("Windows did not start the enrollment importer.");
                    await import.WaitForExitAsync();
                    if (import.ExitCode != 0) throw new InvalidOperationException("RelayDesk could not protect the enrollment configuration.");
                }
                finally
                {
                    Program.TryDelete(configPath);
                }
            }

            RegisterInstallation();
            Program.TryDelete(Path.Combine(DataDirectory, "agent-exit-requested"));
            Program.TryDelete(UpdateLockPath);
            Process.Start(new ProcessStartInfo(Path.Combine(InstallDirectory, "RelayDesk.Agent.Watchdog.exe"))
            {
                UseShellExecute = true,
                WorkingDirectory = InstallDirectory,
            });
            if (Directory.Exists(backup)) Directory.Delete(backup, true);
        }
        catch
        {
            try
            {
                if (Directory.Exists(staging)) Directory.Delete(staging, true);
                if (Directory.Exists(backup))
                {
                    if (Directory.Exists(InstallDirectory)) Directory.Delete(InstallDirectory, true);
                    Directory.Move(backup, InstallDirectory);
                }
                else if (!hadExistingInstall && Directory.Exists(InstallDirectory)) Directory.Delete(InstallDirectory, true);
            }
            catch (IOException) { }
            Program.TryDelete(UpdateLockPath);
            throw;
        }
    }

    private static async Task InstallServiceAsync(string? enrollmentConfig, bool serviceUpdate)
    {
        var directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RelayDesk", "setup-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        try
        {
            await ExtractPayloadAsync(directory);
            var start = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell", "v1.0", "powershell.exe"))
            {
                UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = directory,
                RedirectStandardOutput = true, RedirectStandardError = true,
            };
            foreach (var value in new[] { "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", Path.Combine(directory, "Install-RelayDeskMsi.ps1"), "-MsiPath", Path.Combine(directory, "RelayDesk.msi") }) start.ArgumentList.Add(value);
            var resultPath = Path.Combine(directory, "setup-result.json");
            start.ArgumentList.Add("-ResultPath"); start.ArgumentList.Add(resultPath);
            if (serviceUpdate) start.ArgumentList.Add("-ServiceUpdate");
            if (enrollmentConfig is not null)
            {
                var configPath = Path.Combine(directory, "enrollment.json");
                await File.WriteAllTextAsync(configPath, enrollmentConfig);
                start.ArgumentList.Add("-ConfigPath"); start.ArgumentList.Add(configPath);
            }
            if (IsDevelopmentPackage)
            {
                start.ArgumentList.Add("-DevelopmentCertificatePath");
                start.ArgumentList.Add(Path.Combine(directory, "RelayDesk-Development-Test.cer"));
            }
            using var process = Process.Start(start) ?? throw new InvalidOperationException("Windows could not start installation.");
            var outputTask = process.StandardOutput.ReadToEndAsync();
            var errorTask = process.StandardError.ReadToEndAsync();
            await process.WaitForExitAsync();
            var output = await outputTask;
            var error = await errorTask;
            var resultJson = File.Exists(resultPath) ? await File.ReadAllTextAsync(resultPath) : null;
            var logPath = Path.Combine(DataDirectory, "setup-last.log");
            try
            {
                Directory.CreateDirectory(DataDirectory);
                await File.WriteAllTextAsync(logPath, $"Setup {Program.ProductVersion} · {DateTimeOffset.UtcNow:O}\nExit: {process.ExitCode}\n{resultJson}\n{output}\n{error}");
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            RestartRequired = SetupResult.Validate(process.ExitCode, resultJson, error, logPath);

        }
        finally
        {
            try { Directory.Delete(directory, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    public static bool Uninstall()
    {
        if (MessageBox.Show("Remove RelayDesk and its protected enrollment from this Windows account?", "Uninstall RelayDesk", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
            return true;
        StopProcesses();
        using (var run = Registry.CurrentUser.OpenSubKey(RunKeyPath, true)) run?.DeleteValue("RelayDesk Agent", false);
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKeyPath, false);
        var command = $"/c ping 127.0.0.1 -n 3 > nul & rmdir /s /q \"{InstallDirectory}\" & rmdir /s /q \"{DataDirectory}\"";
        Process.Start(new ProcessStartInfo("cmd.exe", command) { UseShellExecute = false, CreateNoWindow = true });
        return true;
    }

    private static async Task ExtractPayloadAsync(string destination)
    {
        await using var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("RelayDesk.Setup.payload.zip")
            ?? throw new InvalidOperationException("This installer does not contain the RelayDesk native-agent payload.");
        using var archive = new ZipArchive(payload, ZipArchiveMode.Read);
        foreach (var entry in archive.Entries)
        {
            var target = Path.GetFullPath(Path.Combine(destination, entry.FullName));
            if (!target.StartsWith(Path.GetFullPath(destination) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("The installer payload contains an unsafe path.");
            if (string.IsNullOrEmpty(entry.Name)) { Directory.CreateDirectory(target); continue; }
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            await using var source = entry.Open();
            await using var output = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None);
            await source.CopyToAsync(output);
        }
        if (IsServicePackage)
        {
            if (!File.Exists(Path.Combine(destination, "RelayDesk.msi")) || !File.Exists(Path.Combine(destination, "Install-RelayDeskMsi.ps1")))
                throw new InvalidDataException("The MSI installer payload is incomplete.");
            return;
        }
        if (!File.Exists(Path.Combine(destination, "RelayDesk.Agent.Desktop.exe")) || !File.Exists(Path.Combine(destination, "RelayDesk.Agent.Watchdog.exe")))
            throw new InvalidDataException("The installer payload is incomplete.");
    }

    private static void RegisterInstallation()
    {
        using (var run = Registry.CurrentUser.CreateSubKey(RunKeyPath))
            run.SetValue("RelayDesk Agent", $"\"{Path.Combine(InstallDirectory, "RelayDesk.Agent.Watchdog.exe")}\"");
        using var uninstall = Registry.CurrentUser.CreateSubKey(UninstallKeyPath);
        uninstall.SetValue("DisplayName", "RelayDesk Remote Support");
        uninstall.SetValue("DisplayVersion", Program.ProductVersion);
        uninstall.SetValue("Publisher", "RelayDesk");
        uninstall.SetValue("InstallLocation", InstallDirectory);
        uninstall.SetValue("DisplayIcon", Path.Combine(InstallDirectory, "RelayDesk.Agent.Desktop.exe"));
        uninstall.SetValue("UninstallString", $"\"{Path.Combine(InstallDirectory, "RelayDesk.Setup.exe")}\" --uninstall");
        uninstall.SetValue("NoModify", 1, RegistryValueKind.DWord);
        uninstall.SetValue("NoRepair", 1, RegistryValueKind.DWord);
    }

    private static void StopProcesses()
    {
        foreach (var name in new[] { "RelayDesk.Agent.Watchdog", "RelayDesk.Agent.Desktop" })
            foreach (var process in Process.GetProcessesByName(name))
                try { process.Kill(true); process.WaitForExit(5_000); } catch (Exception) { }
    }
}
