using System.Diagnostics;
using System.Net.Http.Json;
using System.Reflection;
using System.Security.Principal;
using System.Text.Json;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

// Runs from the installed MSI payload. No executable or runtime is downloaded.
internal sealed class EnrollmentForm : Form
{
    private readonly TextBox _code = new() { MaxLength = 8, CharacterCasing = CharacterCasing.Upper, Dock = DockStyle.Top };
    private readonly CheckBox _consent = new() { Text = "I approve persistent remote access to this computer.", AutoSize = true };
    private readonly Button _finish = new() { Text = "Connect this computer", AutoSize = true };
    private readonly Label _status = new() { Text = "Enter the installation code from your company dashboard.", AutoSize = true, MaximumSize = new Size(460, 0) };
    private AgentConfig? _config;

    public static int RunSetup()
    {
        using var identity = WindowsIdentity.GetCurrent();
        if (!new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator))
        {
            Process.Start(new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = true, Verb = "runas", Arguments = "--enroll" });
            return 0;
        }
        Application.Run(new EnrollmentForm());
        return 0;
    }

    private EnrollmentForm()
    {
        Text = "Nexas Remote · Connect this computer"; AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(510, 300); MinimumSize = new Size(490, 330); StartPosition = FormStartPosition.CenterScreen;
        var layout = new FlowLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(24), FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true };
        layout.Controls.Add(new Label { Text = "Nexas Remote is installed", Font = new Font("Segoe UI", 17, FontStyle.Bold), AutoSize = true });
        layout.Controls.Add(_status); _code.Width = 440; layout.Controls.Add(_code); layout.Controls.Add(_consent); layout.Controls.Add(_finish); Controls.Add(layout);
        AcceptButton = _finish;
        if (File.Exists(SecureConfigStore.DefaultPath))
        {
            _config = SecureConfigStore.LoadAsync().GetAwaiter().GetResult();
            _code.Visible = false;
            _finish.Text = "Review existing connection";
            _status.Text = "An enrollment already exists for this Windows account. Confirm to repair the service using this registration. No new device will be created.";
        }
        _finish.Click += async (_, _) => await FinishAsync();
    }

    private static Uri ServerOrigin()
    {
        var value = Assembly.GetExecutingAssembly().GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "RelayDeskServerUrl")?.Value;
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) || uri.Scheme != "https" || uri.AbsolutePath != "/" || uri.Query.Length != 0 || uri.Fragment.Length != 0 || uri.UserInfo.Length != 0)
            throw new InvalidOperationException("The MSI does not contain a valid company server origin.");
        return uri;
    }

    private async Task FinishAsync()
    {
        if (!_consent.Checked) { _status.Text = "Approve persistent access before enrolling this computer."; return; }
        if (_config is null && !System.Text.RegularExpressions.Regex.IsMatch(_code.Text, "^[A-Z0-9]{8}$")) { _status.Text = "Enter the complete eight-character code."; return; }
        _finish.Enabled = false; _code.Enabled = false; _consent.Enabled = false;
        string? temporary = null;
        try
        {
            var script = Path.Combine(AppContext.BaseDirectory, "Install-RelayDeskMsi.ps1");
            if (!File.Exists(script)) throw new InvalidOperationException("The MSI enrollment component is missing. Repair this installation.");
            if (_config is null)
            {
                _status.Text = "Verifying your installation code…";
                var origin = ServerOrigin();
                using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { BaseAddress = origin, Timeout = TimeSpan.FromSeconds(30), MaxResponseContentBufferSize = 65536 };
                using var response = await client.PostAsJsonAsync("/api/install/native/redeem", new { code = _code.Text, consent = new { persistentAccess = true } });
                using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                if (!response.IsSuccessStatusCode) throw new InvalidOperationException("The code could not be verified. Check its expiry in your company dashboard.");
                var config = document.RootElement.GetProperty("config").Deserialize<AgentConfig>(new JsonSerializerOptions(JsonSerializerDefaults.Web)) ?? throw new InvalidDataException("Enrollment is empty.");
                config.Validate();
                if (new Uri(config.ServerUrl).GetLeftPart(UriPartial.Authority) != origin.GetLeftPart(UriPartial.Authority)) throw new InvalidDataException("Enrollment returned a different company server.");
                _config = config;
                await SecureConfigStore.SaveAsync(config);
            }
            _status.Text = "Starting the installed agent and service…";
            temporary = Path.Combine(SecureConfigStore.DefaultDirectory, "enrollment-" + Guid.NewGuid().ToString("N") + ".json");
            await File.WriteAllTextAsync(temporary, JsonSerializer.Serialize(_config, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
            var start = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), @"WindowsPowerShell\v1.0\powershell.exe")) { UseShellExecute = false, CreateNoWindow = true };
            foreach (var argument in new[] { "-NoLogo", "-NoProfile", "-NonInteractive", "-File", script, "-ConfigureOnly", "-ConfigPath", temporary, "-EnrollmentProcessId", Environment.ProcessId.ToString() }) start.ArgumentList.Add(argument);
            using var process = Process.Start(start) ?? throw new InvalidOperationException("Could not start installed enrollment setup.");
            await process.WaitForExitAsync();
            if (process.ExitCode != 0) throw new InvalidOperationException("Service setup stopped. Check the setup logs and ask your administrator to verify script permissions. Retry with this account to use the saved registration.");
            var recovery = RelayDesk.Setup.SecureAttentionRecovery.StatusSummary();
            MessageBox.Show("Enrollment completed. Check the device in your dashboard.\r\n\r\n" + recovery, "Nexas Remote", MessageBoxButtons.OK, MessageBoxIcon.Information); Close();
        }
        catch (Exception error) { _status.Text = error.Message; _finish.Enabled = true; _code.Enabled = _config is null; _consent.Enabled = true; }
        finally { if (temporary is not null) { try { File.Delete(temporary); } catch (IOException) { } } }
    }
}
