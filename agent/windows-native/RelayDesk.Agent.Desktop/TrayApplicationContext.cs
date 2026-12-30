using System.Diagnostics;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal sealed class TrayApplicationContext : ApplicationContext, ILocalAgentUi
{
    private readonly NotifyIcon _trayIcon;
    private readonly ToolStripMenuItem _statusItem;
    private readonly Control _dispatcher = new();
    private readonly PrivacyOverlayController _privacyOverlay = new();
    private readonly CancellationTokenSource _shutdown = new();
    private readonly AgentRuntime _runtime;
    private readonly Task _runtimeTask;
    private readonly ToolStripMenuItem _updateItem;
    private UpdateManifest? _pendingUpdate;
    private bool _userRequestedExit;

    public TrayApplicationContext(AgentConfig config)
    {
        _dispatcher.CreateControl();
        LocalInputFilter.Instance.EmergencyRelease += OnEmergencyRelease;
        _statusItem = new ToolStripMenuItem("Starting…") { Enabled = false };
        var pauseItem = new ToolStripMenuItem("Pause remote access for 15 minutes");
        var resumeItem = new ToolStripMenuItem("Resume remote access");
        var checkUpdatesItem = new ToolStripMenuItem("Check for updates");
        _updateItem = new ToolStripMenuItem("Install verified update") { Visible = false };
        var diagnosticsItem = new ToolStripMenuItem("Export diagnostics");
        var recoveryItem = new ToolStripMenuItem("Windows recovery · Ctrl+Alt+Delete");
        var logsItem = new ToolStripMenuItem("Open Nexas Remote folder");
        var exitItem = new ToolStripMenuItem("Exit Nexas Remote Agent");
        var menu = new ContextMenuStrip();
        menu.Items.AddRange([_statusItem, new ToolStripSeparator(), pauseItem, resumeItem, checkUpdatesItem, _updateItem, recoveryItem, diagnosticsItem, logsItem, new ToolStripSeparator(), exitItem]);

        _trayIcon = new NotifyIcon
        {
            Icon = SystemIcons.Shield,
            Text = "Nexas Remote Agent · Starting",
            Visible = true,
            ContextMenuStrip = menu,
        };
        _runtime = new AgentRuntime(config, this);
        _trayIcon.DoubleClick += (_, _) => ShowNotice("Nexas Remote Agent", _statusItem.Text ?? "Starting");
        pauseItem.Click += (_, _) => _runtime.Pause(TimeSpan.FromMinutes(15));
        resumeItem.Click += (_, _) => _runtime.Resume();
        checkUpdatesItem.Click += async (_, _) => await _runtime.CheckForUpdatesAsync(true, _shutdown.Token);
        _updateItem.Click += async (_, _) => await InstallPendingUpdateAsync();
        diagnosticsItem.Click += (_, _) => ExportDiagnostics();
        recoveryItem.Click += (_, _) => RelayDesk.Setup.SecureAttentionRecovery.Review();
        logsItem.Click += (_, _) => Process.Start(new ProcessStartInfo("explorer.exe", SecureConfigStore.DefaultDirectory) { UseShellExecute = true });
        exitItem.Click += (_, _) => ExitWithConfirmation();

        _runtimeTask = Task.Run(() => _runtime.RunAsync(_shutdown.Token));
        _runtimeTask.ContinueWith(
            task => BeginUi(() =>
            {
                if (task.IsFaulted) ShowNotice("Nexas Remote Agent stopped", task.Exception?.GetBaseException().Message ?? "Unexpected error");
                ExitThread();
            }),
            CancellationToken.None,
            TaskContinuationOptions.ExecuteSynchronously,
            TaskScheduler.Default);
    }

    private void OnEmergencyRelease()
    {
        NativeDesktop.RestoreLocalInput();
        BeginUi(() => _privacyOverlay.Close());
    }

    public Task<LiveInputOutcome> DispatchLiveInputAsync(Func<LiveInputOutcome> action, CancellationToken cancellationToken)
        => _dispatcher.InvokeAsync(action, cancellationToken);

    public bool PrivacyScreenActive => InvokeUi(() => _privacyOverlay.Active);

    public bool RequestApproval(string title, string message, int timeoutSeconds = 45, CancellationToken cancellationToken = default) =>
        InvokeUi(() => ConsentDialog.Ask(title, message, timeoutSeconds, cancellationToken));

    public void ShowPrivacyScreen(int seconds) => InvokeUi(() =>
    {
        _privacyOverlay.Show(seconds);
        return true;
    });

    public void ClosePrivacyScreen() => InvokeUi(() =>
    {
        _privacyOverlay.Close();
        return true;
    });

    public void SetClipboardText(string text) => InvokeUi(() =>
    {
        if (text.Length == 0) Clipboard.Clear(); else Clipboard.SetText(text);
        return true;
    });

    public string? GetClipboardText() => InvokeUi(() => Clipboard.ContainsText() ? Clipboard.GetText() : null);

    public void ReportStatus(string status, bool online) => BeginUi(() =>
    {
        _statusItem.Text = status;
        _trayIcon.Text = ($"Nexas Remote Agent · {status}")[..Math.Min(63, $"Nexas Remote Agent · {status}".Length)];
        _trayIcon.Icon = online ? SystemIcons.Information : SystemIcons.Warning;
        DiagnosticsManager.WriteStatus(status, online, AgentRuntime.Version);
    });

    public void ShowNotice(string title, string message) => BeginUi(() =>
        _trayIcon.ShowBalloonTip(5_000, title, message, ToolTipIcon.Info));

    public void ReportUpdate(UpdateManifest? update, bool manualCheck) => BeginUi(() =>
    {
        _pendingUpdate = update;
        _updateItem.Visible = update is not null;
        _updateItem.Text = update is null ? "Install verified update" : $"Install verified update {update.Version}";
        if (update is not null)
            ShowNotice("Nexas Remote update available", $"Verified version {update.Version} is ready. Open the tray menu to install it.");
        else if (manualCheck)
            ShowNotice("Nexas Remote is up to date", $"Version {AgentRuntime.Version} is the latest available version.");
    });

    private async Task InstallPendingUpdateAsync()
    {
        var update = _pendingUpdate;
        if (update is null) return;
        var answer = MessageBox.Show(
            $"Install verified Nexas Remote update {update.Version}? Remote support will restart during the update.",
            "Nexas Remote update",
            MessageBoxButtons.YesNo,
            MessageBoxIcon.Question,
            MessageBoxDefaultButton.Button2);
        if (answer != DialogResult.Yes) return;
        _updateItem.Enabled = false;
        try
        {
            var installerPath = await SecureUpdateInstaller.DownloadAndVerifyAsync(update, _shutdown.Token);
            File.WriteAllText(AgentLifecycle.UpdateLockPath, DateTimeOffset.UtcNow.ToString("O"));
            if (Process.Start(new ProcessStartInfo(installerPath, "--upgrade --source tray") { UseShellExecute = true }) is null)
                throw new InvalidOperationException("Windows did not start the verified Nexas Remote updater.");
            ExitThread();
        }
        catch (Exception error)
        {
            try { File.Delete(AgentLifecycle.UpdateLockPath); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            _updateItem.Enabled = true;
            MessageBox.Show(error.Message, "Nexas Remote update could not be installed", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private void ExportDiagnostics()
    {
        try
        {
            var path = DiagnosticsManager.CreatePackage(AgentRuntime.Version);
            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{path}\"") { UseShellExecute = true });
            ShowNotice("Nexas Remote diagnostics exported", "A privacy-safe diagnostic ZIP was saved to your Desktop.");
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Nexas Remote diagnostics could not be exported", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private T InvokeUi<T>(Func<T> action)
    {
        if (_dispatcher.IsDisposed) throw new ObjectDisposedException(nameof(TrayApplicationContext));
        return _dispatcher.InvokeRequired ? (T)_dispatcher.Invoke(action) : action();
    }

    private void BeginUi(Action action)
    {
        if (_dispatcher.IsDisposed) return;
        if (_dispatcher.InvokeRequired) _dispatcher.BeginInvoke(action);
        else action();
    }

    private void ExitWithConfirmation()
    {
        var response = MessageBox.Show(
            "Exit Nexas Remote Agent? This stops remote support until the agent is started again or you sign in next time.",
            "Exit Nexas Remote Agent",
            MessageBoxButtons.YesNo,
            MessageBoxIcon.Question,
            MessageBoxDefaultButton.Button2);
        if (response == DialogResult.Yes)
        {
            _userRequestedExit = true;
            ExitThread();
        }
    }

    protected override void ExitThreadCore()
    {
        if (_userRequestedExit && !File.Exists(AgentLifecycle.UpdateLockPath))
            File.WriteAllText(AgentLifecycle.UserExitPath, DateTimeOffset.UtcNow.ToString("O"));
        _shutdown.Cancel();
        _privacyOverlay.Close();
        _trayIcon.Visible = false;
        base.ExitThreadCore();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            LocalInputFilter.Instance.EmergencyRelease -= OnEmergencyRelease;
            _shutdown.Cancel();
            try { _runtimeTask.Wait(TimeSpan.FromSeconds(5)); }
            catch (AggregateException) { }
            _runtime.Dispose();
            _shutdown.Dispose();
            _privacyOverlay.Dispose();
            _trayIcon.Dispose();
            _dispatcher.Dispose();
        }
        base.Dispose(disposing);
    }
}
