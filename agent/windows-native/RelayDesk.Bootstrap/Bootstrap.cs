// Built with Windows' .NET Framework compiler: no bundled .NET runtime or MSI.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Nexas Remote Setup Launcher")]
[assembly: System.Reflection.AssemblyVersion("2.6.26.0")]
[assembly: System.Reflection.AssemblyFileVersion("2.6.26.0")]

internal static class Bootstrap
{
    internal const string Server = "__SERVER__";
    internal const string SetupHash = "__HASH__";
    internal const string Publisher = "__PUBLISHER__";
    [STAThread] private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new BootstrapForm());
    }
}
internal sealed class BootstrapForm : Form
{
    readonly Label status = new Label { AutoSize = false, Width = 440, Height = 90 };
    readonly ProgressBar bar = new ProgressBar { Width = 440, Height = 24 };
    readonly TextBox input = new TextBox { Width = 240, MaxLength = 8, CharacterCasing = CharacterCasing.Upper };
    readonly Button install = new Button { Text = "Install Nexas Remote", Width = 170, Height = 38 };
    readonly HttpClient client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromMinutes(20) };
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    string code, progressToken;
    bool busy;
    public BootstrapForm()
    {
        Text = "Nexas Remote installation"; ClientSize = new Size(490, 270); StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false;
        var layout = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, Padding = new Padding(20), WrapContents = false };
        status.Text = "Install persistent remote support managed by " + new Uri(Bootstrap.Server).Host + ". Required files will download automatically.";
        layout.Controls.AddRange(new Control[] { status, bar, input, install }); Controls.Add(layout);
        var match = Regex.Match(Path.GetFileNameWithoutExtension(Application.ExecutablePath), @"^RelayDesk-Setup-([A-Z0-9]{8})(?: \(\d+\))?$");
        if (match.Success) { input.Text = match.Groups[1].Value; input.Visible = false; install.Visible = false; }
        install.Click += async delegate { await Install(); };
        Shown += async delegate { if (match.Success) await Install(); };
        FormClosing += delegate(object sender, FormClosingEventArgs args) { if (busy) { args.Cancel = true; status.Text = "Installation is running. Please wait for completion or an error."; } };
    }
    async Task<Dictionary<string, object>> Post(string path, object data)
    {
        using (var response = await client.PostAsync(Bootstrap.Server + path, new StringContent(json.Serialize(data), Encoding.UTF8, "application/json"))) {
            var text = await response.Content.ReadAsStringAsync();
            if (!response.IsSuccessStatusCode) throw new InvalidOperationException("Server returned HTTP " + (int)response.StatusCode + ". Check the connection and request a fresh enrollment code if it expired.");
            return json.Deserialize<Dictionary<string, object>>(text);
        }
    }
    async Task Report(string stage, string message)
    {
        if (progressToken == null) return;
        try { using (var telemetry = new HttpClient { Timeout = TimeSpan.FromSeconds(5) }) {
            using (var result = await telemetry.PostAsync(Bootstrap.Server + "/api/install/native/progress", new StringContent(json.Serialize(new { code = code, token = progressToken, stage = stage, message = message }), Encoding.UTF8, "application/json"))) { }
        } } catch { /* reporting cannot invalidate a successful install */ }
    }
    async Task Install()
    {
        code = input.Text.Trim().ToUpperInvariant();
        if (!Regex.IsMatch(code, "^[A-Z0-9]{8}$")) { status.Text = "Enter the eight-character code from your administrator."; return; }
        busy = true; install.Enabled = false; string directory = null; string failure = null;
        try {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            status.Text = "Preparing persistent remote support for " + new Uri(Bootstrap.Server).Host + "…";
            var manifest = await Post("/api/install/native/bootstrap", new { code = code });
            progressToken = (string)manifest["progressToken"];
            if (!String.Equals((string)manifest["sha256"], Bootstrap.SetupHash, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("This launcher belongs to an older release. Download a fresh installer from your administrator.");
            long expected = Convert.ToInt64(manifest["size"]);
            if (expected < 2 || expected > 536870912) throw new InvalidOperationException("Invalid installer size.");
            var download = new Uri(new Uri(Bootstrap.Server), (string)manifest["downloadUrl"]);
            if (download.Scheme != "https" || download.GetLeftPart(UriPartial.Authority) != Bootstrap.Server) throw new InvalidOperationException("Invalid download address.");
            directory = Path.Combine(Path.GetTempPath(), "RelayDesk-" + Guid.NewGuid().ToString("N"));
            var acl = new DirectorySecurity(); acl.SetAccessRuleProtection(true, false);
            foreach (var sid in new[] { WellKnownSidType.BuiltinAdministratorsSid, WellKnownSidType.LocalSystemSid }) acl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid, null), FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
            Directory.CreateDirectory(directory, acl);
            var file = Path.Combine(directory, "RelayDesk-Setup.exe");
            await Report("downloading", "Downloading verified installation files.");
            using (var response = await client.GetAsync(download, HttpCompletionOption.ResponseHeadersRead)) {
                response.EnsureSuccessStatusCode();
                using (var stream = await response.Content.ReadAsStreamAsync())
                using (var output = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None, 65536, true)) {
                    var buffer = new byte[65536]; long received = 0; int count;
                    while ((count = await stream.ReadAsync(buffer, 0, buffer.Length)) > 0) {
                        received += count; if (received > expected) throw new InvalidOperationException("Installer exceeds expected size.");
                        await output.WriteAsync(buffer, 0, count); bar.Value = (int)(received * 100 / expected);
                        status.Text = "Downloading Nexas Remote: " + bar.Value + "%. Installing persistent remote support…";
                    }
                    if (received != expected) throw new InvalidOperationException("Download was interrupted. Click Install to retry.");
                }
            }
            status.Text = "Verifying installer…"; await Report("verifying", status.Text);
            using (var hash = SHA256.Create()) using (var stream = File.OpenRead(file)) {
                var actual = BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "");
                if (!String.Equals(actual, Bootstrap.SetupHash, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Installer checksum verification failed.");
            }
            using (var signer = new X509Certificate2(X509Certificate.CreateFromSignedFile(file))) {
                if (!String.Equals(signer.Thumbprint, Bootstrap.Publisher, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Installer publisher does not match this launcher.");
            }
            status.Text = "Enrolling and installing the background service…";
            await Report("enrolling", status.Text);
            // The signed interactive setup presents its own local administrator
            // review; the flag is not consent to any policy change.
            status.Text = "Installing RelayDesk. Review the optional Windows recovery setting when prompted.";
            var args = "--automatic-enroll " + code + " --progress-token " + progressToken + " --review-secure-attention";
            using (var process = Process.Start(new ProcessStartInfo(file, args) { UseShellExecute = false, CreateNoWindow = true })) {
                await Task.Run(() => process.WaitForExit());
                if (process.ExitCode != 0) throw new InvalidOperationException("Installation did not complete. Check the dashboard enrollment progress and %LOCALAPPDATA%\\RelayDesk\\setup-automatic.log.");
            }
            await Report("installed", "Installed. Waiting for the agent to report online.");
            status.Text = "Nexas Remote installed successfully. Your administrator can now connect. You may close this window.";
            install.Text = "Installed";
        } catch (Exception error) {
            failure = error.Message;
        } finally { busy = false; if (directory != null) try { Directory.Delete(directory, true); } catch { } }
        if (failure != null) {
            status.Text = failure;
            await Report("failed", "Setup failed. See the setup window on the computer for details.");
            install.Visible = true; install.Enabled = true;
        }
    }
}
