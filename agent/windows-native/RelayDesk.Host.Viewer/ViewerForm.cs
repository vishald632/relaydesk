using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace RelayDesk.Host.Viewer;

internal sealed class ViewerForm : Form
{
    private readonly LaunchRequest _launch;
    private readonly HttpClient _client = new() { Timeout = TimeSpan.FromSeconds(20) };
    private readonly PictureBox _screen = new() { Dock = DockStyle.Fill, BackColor = Color.FromArgb(7, 16, 25), SizeMode = PictureBoxSizeMode.Zoom, TabStop = true };
    private readonly ToolStripStatusLabel _status = new("Opening secure session…");
    private readonly System.Windows.Forms.Timer _frameTimer = new() { Interval = 250 };
    private string _deviceId = "";
    private bool _frameRequestActive;
    private bool _closeReady;

    public ViewerForm(LaunchRequest launch)
    {
        _launch = launch;
        Text = "Nexas Remote Host Viewer";
        Width = 1440;
        Height = 900;
        MinimumSize = new Size(800, 500);
        KeyPreview = true;
        var toolbar = new ToolStrip { GripStyle = ToolStripGripStyle.Hidden, BackColor = Color.FromArgb(13, 34, 49), ForeColor = Color.White };
        toolbar.Items.Add(new ToolStripLabel("Nexas Remote Host"));
        toolbar.Items.Add(new ToolStripSeparator());
        toolbar.Items.Add(new ToolStripButton("Full screen", null, (_, _) => ToggleFullScreen()));
        toolbar.Items.Add(new ToolStripButton("Refresh", null, (_, _) => _ = RefreshFrameAsync()));
        var statusBar = new StatusStrip();
        statusBar.Items.Add(_status);
        Controls.Add(_screen);
        Controls.Add(toolbar);
        Controls.Add(statusBar);
        toolbar.Dock = DockStyle.Top;
        _screen.MouseDown += ScreenMouseDown;
        KeyDown += ViewerKeyDown;
        Shown += async (_, _) => await OpenAsync();
        FormClosing += ViewerFormClosing;
        _frameTimer.Tick += async (_, _) => await RefreshFrameAsync();
    }

    private async Task OpenAsync()
    {
        var response = await _client.PostAsJsonAsync(new Uri(_launch.Server, "/api/native/launch/redeem"), new { ticket = _launch.Ticket });
        var launch = await response.Content.ReadFromJsonAsync<RedeemedLaunch>() ?? throw new InvalidDataException("The server returned an invalid launch response.");
        if (!response.IsSuccessStatusCode || string.IsNullOrWhiteSpace(launch.SessionToken)) throw new InvalidOperationException(launch.Error ?? "The launch ticket was rejected.");
        _deviceId = launch.DeviceId ?? throw new InvalidDataException("The launch response did not include a device.");
        _client.BaseAddress = _launch.Server;
        _client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("RelayDesk-Launch", launch.SessionToken);
        await SendCommandAsync("stream-config", new { active = true, monitorId = "display-0", maxWidth = 1920, quality = 80, fps = 8 });
        _status.Text = "Connected · native Windows viewer";
        _frameTimer.Start();
        await RefreshFrameAsync();
    }

    private async Task RefreshFrameAsync()
    {
        if (_frameRequestActive || string.IsNullOrWhiteSpace(_deviceId)) return;
        _frameRequestActive = true;
        try
        {
            using var response = await _client.GetAsync($"/api/admin/devices/{Uri.EscapeDataString(_deviceId)}/frame");
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound) return;
            response.EnsureSuccessStatusCode();
            await using var stream = await response.Content.ReadAsStreamAsync();
            using var image = Image.FromStream(stream);
            var replacement = new Bitmap(image);
            var previous = _screen.Image;
            _screen.Image = replacement;
            previous?.Dispose();
        }
        catch (Exception error) { _status.Text = $"Reconnecting · {error.Message}"; }
        finally { _frameRequestActive = false; }
    }

    private async void ScreenMouseDown(object? sender, MouseEventArgs eventArgs)
    {
        if (_screen.Image is null) return;
        var x = Math.Clamp(eventArgs.X / (double)Math.Max(1, _screen.ClientSize.Width), 0, 1);
        var y = Math.Clamp(eventArgs.Y / (double)Math.Max(1, _screen.ClientSize.Height), 0, 1);
        await SendCommandAsync("input", new { action = "click", x, y, button = eventArgs.Button == MouseButtons.Right ? "right" : "left" });
    }

    private async void ViewerKeyDown(object? sender, KeyEventArgs eventArgs)
    {
        var key = eventArgs.KeyCode switch { Keys.Enter => "ENTER", Keys.Escape => "ESC", Keys.Tab => "TAB", Keys.Back => "BACKSPACE", Keys.Delete => "DELETE", _ => null };
        if (key is null) return;
        eventArgs.SuppressKeyPress = true;
        await SendCommandAsync("input", new { action = "key", key });
    }

    private async Task SendCommandAsync(string type, object payload)
    {
        if (string.IsNullOrWhiteSpace(_deviceId)) return;
        using var response = await _client.PostAsJsonAsync($"/api/admin/devices/{Uri.EscapeDataString(_deviceId)}/commands", new { type, payload });
        response.EnsureSuccessStatusCode();
    }

    private async Task StopAsync()
    {
        _frameTimer.Stop();
        try { await SendCommandAsync("privacy-screen", new { enabled = false }); } catch (Exception) { }
        try { await SendCommandAsync("local-input", new { enabled = false }); } catch (Exception) { }
        try { await SendCommandAsync("stream-config", new { active = false }); } catch (Exception) { }
    }

    private async void ViewerFormClosing(object? sender, FormClosingEventArgs eventArgs)
    {
        if (_closeReady) return;
        eventArgs.Cancel = true;
        _status.Text = "Closing · restoring privacy and local input";
        await StopAsync();
        _closeReady = true;
        BeginInvoke(new Action(Close));
    }

    private void ToggleFullScreen()
    {
        var full = FormBorderStyle == FormBorderStyle.None;
        FormBorderStyle = full ? FormBorderStyle.Sizable : FormBorderStyle.None;
        WindowState = full ? FormWindowState.Normal : FormWindowState.Maximized;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { _frameTimer.Dispose(); _screen.Image?.Dispose(); _client.Dispose(); }
        base.Dispose(disposing);
    }

    private sealed record RedeemedLaunch(string? SessionToken, string? DeviceId, long ExpiresAt, string? Error);
}
