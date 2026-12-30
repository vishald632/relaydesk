using System.ComponentModel;
using System.Runtime.InteropServices;

namespace RelayDesk.Agent.Desktop;

internal static class ConsentDialog
{
    private static int _active;
    public static bool Active => Volatile.Read(ref _active) > 0;
    public static bool Ask(string title, string message, int timeoutSeconds = 45, CancellationToken cancellationToken = default)
    {
        if (cancellationToken.IsCancellationRequested) return false;
        var remaining = Math.Clamp(timeoutSeconds, 10, 90);
        using var dialog = new Form
        {
            Text = title,
            Width = 520,
            Height = 285,
            StartPosition = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false,
            MinimizeBox = false,
            ShowInTaskbar = true,
            TopMost = true,
        };
        var body = new Label
        {
            AutoSize = false,
            Left = 24,
            Top = 22,
            Width = 455,
            Height = 145,
            Text = message,
            Font = new Font("Segoe UI", 10),
        };
        var decline = new Button
        {
            Text = "Decline",
            Left = 270,
            Top = 185,
            Width = 100,
            Height = 34,
            DialogResult = DialogResult.No,
        };
        var allow = new Button
        {
            Left = 380,
            Top = 185,
            Width = 100,
            Height = 34,
            DialogResult = DialogResult.Yes,
        };
        dialog.Controls.AddRange([body, decline, allow]);
        dialog.AcceptButton = allow;
        dialog.CancelButton = decline;
        using var timer = new System.Windows.Forms.Timer { Interval = 1_000 };
        void UpdateButton() => allow.Text = $"Allow ({remaining}s)";
        timer.Tick += (_, _) =>
        {
            remaining--;
            UpdateButton();
            if (remaining <= 0 || cancellationToken.IsCancellationRequested)
            {
                timer.Stop();
                dialog.DialogResult = DialogResult.No;
                dialog.Close();
            }
        };
        UpdateButton();
        timer.Start();
        LocalInputFilter.Instance.Ready.GetAwaiter().GetResult();
        NativeDesktop.ReleaseInjectedInput();
        Interlocked.Increment(ref _active);
        try { return dialog.ShowDialog() == DialogResult.Yes && !cancellationToken.IsCancellationRequested; }
        finally { Interlocked.Decrement(ref _active); }
    }
}

internal sealed class PrivacyOverlayController : IDisposable
{
    private readonly List<Form> _forms = [];
    private readonly System.Windows.Forms.Timer _timer = new();

    public bool Active => _forms.Count > 0;

    public void Show(int seconds)
    {
        if (Active) { _timer.Stop(); _timer.Interval = Math.Clamp(seconds, 10, 300) * 1000; _timer.Start(); return; }
        Close();
        LocalInputFilter.Instance.Ready.GetAwaiter().GetResult();
        LocalInputFilter.Instance.WatchPrivacy(true);
        try
        {
            foreach (var screen in Screen.AllScreens)
            {
                var form = new PrivacyOverlayForm
                {
                    FormBorderStyle = FormBorderStyle.None,
                    StartPosition = FormStartPosition.Manual,
                    Bounds = screen.Bounds,
                    TopMost = true,
                    ShowInTaskbar = true,
                    Text = "Nexas Remote Privacy Screen",
                    BackColor = Color.FromArgb(4, 10, 18),
                    KeyPreview = true,
                };
                var label = new Label
                {
                    Dock = DockStyle.Fill,
                    TextAlign = ContentAlignment.MiddleCenter,
                    ForeColor = Color.White,
                    Font = new Font("Segoe UI", 22, FontStyle.Bold),
                    Text = "Nexas Remote privacy screen is active.\r\nAn authorized support technician is working on this computer.\r\n\r\nPress Esc to restore the display.",
                };
                form.Controls.Add(label);
                form.KeyDown += (_, eventArgs) =>
                {
                    if (eventArgs.KeyCode == Keys.Escape) Close();
                };
                _forms.Add(form);
                form.Show();
                if (!SetWindowDisplayAffinity(form.Handle, 0x11))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not exclude the privacy overlay from remote capture.");
            }

        }
        catch { Close(); throw; }

        _timer.Interval = Math.Clamp(seconds, 10, 300) * 1_000;
        _timer.Tick += OnTimer;
        _timer.Start();
    }

    public void Close()
    {
        LocalInputFilter.Instance.WatchPrivacy(false);
        _timer.Stop();
        _timer.Tick -= OnTimer;
        foreach (var form in _forms) form.Close();
        _forms.Clear();
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowDisplayAffinity(IntPtr window, uint affinity);

    private void OnTimer(object? sender, EventArgs eventArgs) => Close();

    public void Dispose()
    {
        Close();
        _timer.Dispose();
    }
}

// Keep focus on the remote application and let injected mouse events reach it.
internal sealed class PrivacyOverlayForm : Form
{
    protected override bool ShowWithoutActivation => true;
    protected override CreateParams CreateParams
    {
        get
        {
            var parameters = base.CreateParams;
            parameters.ExStyle |= 0x08000000 | 0x00080000 | 0x00000020; // NOACTIVATE, LAYERED, TRANSPARENT
            return parameters;
        }
    }
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        if (!SetLayeredWindowAttributes(Handle, 0, 255, 2))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not prepare the privacy overlay.");
    }
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetLayeredWindowAttributes(IntPtr window, uint color, byte alpha, uint flags);
}
