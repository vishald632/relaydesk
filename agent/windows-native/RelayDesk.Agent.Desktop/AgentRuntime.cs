using System.Net;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Diagnostics;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal interface ILocalAgentUi
{
    Task<LiveInputOutcome> DispatchLiveInputAsync(Func<LiveInputOutcome> action, CancellationToken cancellationToken);
    bool RequestApproval(string title, string message, int timeoutSeconds = 45, CancellationToken cancellationToken = default);
    void ShowPrivacyScreen(int seconds);
    void ClosePrivacyScreen();
    bool PrivacyScreenActive { get; }
    void SetClipboardText(string text);
    string? GetClipboardText();
    void ReportStatus(string status, bool online);
    void ShowNotice(string title, string message);
    void ReportUpdate(UpdateManifest? update, bool manualCheck);
}

internal sealed class AgentRuntime : IDisposable
{
    public const string Version = "2.6.21";
    private AgentConfig _config;
    private DeviceAccessPolicy _accessPolicy = new();
    private readonly ILocalAgentUi _ui;
    private readonly IAgentTransport _transport;
    private readonly string _logPath;
    private readonly object _logGate = new();
    private readonly StreamSettings _stream = new();
    private readonly ConnectionSupervisor _connection = new();
    private readonly AdaptiveQualityController _quality = new();
    private readonly NativeMediaPipeline _nativeMedia;
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, CommandResultRequest> _completedCommands = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Task> _backgroundJobs = new(StringComparer.Ordinal);
    private DateTimeOffset _pausedUntil = DateTimeOffset.MinValue;
    private DateTimeOffset _nextFrameAt = DateTimeOffset.MinValue;
    private DateTimeOffset _nextUpdateCheckAt = DateTimeOffset.MinValue;
    private DateTimeOffset _nextNativeRealtimeAt = DateTimeOffset.MinValue;
    private int _updateCheckActive;
    private long _inputLeaseUntil;
    private long _lastRemoteStateAt = Environment.TickCount64;
    private readonly SemaphoreSlim _mediaWake = new(0, 1);
    private readonly SemaphoreSlim _commandWake = new(0, 1);
    private int _mediaWakeRequested;
    private int _signalingConnected;
    private IReadOnlyList<MonitorDescriptor> _monitors = [];

    public AgentRuntime(AgentConfig config, ILocalAgentUi ui)
    {
        _config = config;
        _ui = ui;
        _transport = new RelayDeskApiClient(config);
        _nativeMedia = new NativeMediaPipeline(_transport, Log);
        Directory.CreateDirectory(SecureConfigStore.DefaultDirectory);
        _logPath = Path.Combine(SecureConfigStore.DefaultDirectory, "native-agent.log");
    }

    public bool Paused => DateTimeOffset.UtcNow < _pausedUntil;

    public void Pause(TimeSpan duration)
    {
        _pausedUntil = DateTimeOffset.UtcNow.Add(duration);
        _stream.Active = false;
        _ui.ClosePrivacyScreen();
        NativeDesktop.ReleaseInjectedInput();
        NativeDesktop.RestoreLocalInput();
        _ui.ReportStatus($"Access paused until {_pausedUntil.LocalDateTime:t}", false);
        WakeForSignal("realtime.changed");
        Log($"The local user paused remote access for {duration.TotalMinutes:0} minutes.");
    }

    public void Resume()
    {
        _pausedUntil = DateTimeOffset.MinValue;
        _ui.ReportStatus("Reconnecting", false);
        WakeForSignal("realtime.changed");
        Log("The local user resumed remote access.");
    }

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        Log($"RelayDesk native agent {Version} started for {_config.AgentId}. Native media: {_nativeMedia.Detail}");
        _ = ServiceIpcClient.RunAsync(message => Log(message), cancellationToken);
        // ICE gathering/publication can take tens of seconds. It must not block
        // heartbeat, command acknowledgements, or the service's safety controls.
        var mediaLoop = RunNativeMediaLoopAsync(cancellationToken);
        var inputLoop = new LiveInputClient(() => _config, ExecuteLiveInput, NativeDesktop.ReleaseInjectedInput, Log, send => new NativeClipboardSync(_ui, () => !Paused && _nativeMedia.State == NativeMediaPipelineState.Capturing && _accessPolicy.ClipboardMode != "disabled", () => _accessPolicy.ClipboardMode == "unattended" && _config.Safety.PreauthorizedAtInstallation, send)).RunAsync(cancellationToken);
        var signalLoop = new LiveSignalClient(() => _config, WakeForSignal, Log).RunAsync(cancellationToken);
        // Inventory/DNS collection must not delay the live signaling connection.
        var heartbeatLoop = Task.Run(() => RunHeartbeatLoopAsync(cancellationToken), cancellationToken);
        var failures = 0;
        while (!cancellationToken.IsCancellationRequested)
        {
            try
            {
                if (DateTimeOffset.UtcNow >= _nextUpdateCheckAt)
                    await CheckForUpdatesAsync(false, cancellationToken);
                await PollCommandsAsync(cancellationToken);
                if (_stream.Active && !Paused && DateTimeOffset.UtcNow >= _nextFrameAt)
                    await UploadFrameAsync(cancellationToken);
                if (_connection.StreamFrozen(_stream.Active, DateTimeOffset.UtcNow))
                {
                    _stream.Active = false;
                    Log("The fallback screen stream froze and was stopped safely. The technician can reconnect to create a fresh media session.");
                }
                failures = 0;
                // Poll faster only while a screen is active; retain idle/backoff behavior.
                var pollDelay = _stream.Active || _nativeMedia.State == NativeMediaPipelineState.Capturing
                    ? (Volatile.Read(ref _signalingConnected) == 1 ? 350 : 100)
                    : Math.Clamp(_config.PollIntervalMs, 500, 10_000);
                await _commandWake.WaitAsync(TimeSpan.FromMilliseconds(pollDelay), cancellationToken);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                break;
            }
            catch (HttpRequestException error) when (error.StatusCode == HttpStatusCode.Unauthorized)
            {
                _stream.Active = false;
                _ui.ClosePrivacyScreen();
                NativeDesktop.ReleaseInjectedInput();
            NativeDesktop.RestoreLocalInput();
                _ui.ReportStatus("Enrollment revoked or unauthorized", false);
                Log($"Agent authorization failed: {error.Message}");
                await DelayAfterFailureAsync(30_000, cancellationToken);
            }
            catch (Exception error)
            {
                failures++;
                _ui.ReportStatus("Reconnecting", false);
                var delay = (int)_connection.RecordFailure(error.Message).TotalMilliseconds;
                Log($"Connection problem: {error.Message}. Retrying in {delay / 1_000} seconds.");
                await DelayAfterFailureAsync(delay, cancellationToken);
            }
        }

        _stream.Active = false;
        try { await mediaLoop; }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
        try { await heartbeatLoop; }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
        try { await signalLoop; }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
        try { await inputLoop; await Task.WhenAll(_backgroundJobs.Values); }
        catch (Exception error) { Log($"Pending operation stopped: {error.Message}"); }
        await _nativeMedia.DisposeAsync();
        _ui.ClosePrivacyScreen();
        NativeDesktop.ReleaseInjectedInput();
        NativeDesktop.RestoreLocalInput();
        Log("RelayDesk native agent stopped and restored local state.");
    }

    private async Task RunNativeMediaLoopAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            if (Interlocked.Exchange(ref _mediaWakeRequested, 0) != 0) _nextNativeRealtimeAt = DateTimeOffset.MinValue;
            if (DateTimeOffset.UtcNow >= _nextNativeRealtimeAt)
                await SynchronizeNativeRealtimeAsync(cancellationToken);
            if (Environment.TickCount64 - Interlocked.Read(ref _lastRemoteStateAt) > 20_000) NativeDesktop.ReleaseInjectedInput();
            await _mediaWake.WaitAsync(TimeSpan.FromMilliseconds(500), cancellationToken);
        }
    }

    private void WakeForSignal(string type)
    {
        if (type is "connected" or "disconnected")
            Volatile.Write(ref _signalingConnected, type == "connected" ? 1 : 0);
        if (type is "realtime.changed" or "connected" or "disconnected")
        {
            Interlocked.Exchange(ref _mediaWakeRequested, 1);
            try { _mediaWake.Release(); } catch (SemaphoreFullException) { }
        }
        if (type is "command.available" or "connected" or "disconnected")
            try { _commandWake.Release(); } catch (SemaphoreFullException) { }
    }

    private async Task RunHeartbeatLoopAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            var delay = Math.Clamp(_config.HeartbeatIntervalMs, 5_000, 20_000);
            try { await HeartbeatAsync(cancellationToken); }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { throw; }
            catch (Exception error)
            {
                Log($"Controller heartbeat retry: {error.Message}");
                delay = 10_000;
            }
            await Task.Delay(delay, cancellationToken);
        }
    }

    private async Task SynchronizeNativeRealtimeAsync(CancellationToken cancellationToken)
    {
        _nextNativeRealtimeAt = DateTimeOffset.UtcNow.AddSeconds(1);
        try
        {
            if (Paused) await _nativeMedia.StopAsync();
            var state = await _transport.GetNativeRealtimeStateAsync(
                new NativeRealtimeStateRequest(
                    Paused,
                    new NativeRealtimeRuntime(_nativeMedia.State.ToString().ToLowerInvariant(), _nativeMedia.Detail, Version)),
                cancellationToken);
            if (state is null) return;
            Interlocked.Exchange(ref _lastRemoteStateAt, Environment.TickCount64);
            if (!state.DesiredActive && !_stream.Active) NativeDesktop.ReleaseInjectedInput();
            if (Paused) { await _nativeMedia.StopAsync(); return; }
            await _nativeMedia.SynchronizeAsync(state, cancellationToken);
            if (state.DesiredActive) _stream.MonitorId = state.MonitorId;
            if (_nativeMedia.State == NativeMediaPipelineState.Capturing)
                _ui.ReportStatus(_nativeMedia.Detail, true);
        }
        catch (PlatformNotSupportedException error)
        {
            _nextNativeRealtimeAt = DateTimeOffset.UtcNow.AddSeconds(15);
            _nativeMedia.MarkRecovering(error.Message);
            Log($"Native Auto HD is unavailable: {error.Message}. Diagnostic JPEG capture remains available.");
        }
        catch (HttpRequestException error) when (error.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
        {
            await _nativeMedia.StopAsync();
            _nextNativeRealtimeAt = DateTimeOffset.UtcNow.AddSeconds(30);
            _ui.ClosePrivacyScreen();
            NativeDesktop.ReleaseInjectedInput();
            NativeDesktop.RestoreLocalInput();
            Log($"Native media authorization failed: {error.Message}");
        }
        catch (Exception error) when (!cancellationToken.IsCancellationRequested)
        {
            _nextNativeRealtimeAt = DateTimeOffset.UtcNow.AddSeconds(3);
            _nativeMedia.MarkRecovering(error.Message);
            Log($"Native Auto HD is reconnecting: {error.Message}");
        }
    }

    public async Task CheckForUpdatesAsync(bool manualCheck, CancellationToken cancellationToken = default)
    {
        if (Interlocked.Exchange(ref _updateCheckActive, 1) != 0) return;
        UpdateManifest? update = null;
        try
        {
            update = await _transport.GetUpdateManifestAsync(Version, cancellationToken);
            _nextUpdateCheckAt = DateTimeOffset.UtcNow.AddHours(6);
            if (update?.Available == true && update.Automatic && !manualCheck)
            {
                await _transport.ReportUpdateStateAsync(update.AttemptId ?? string.Empty, "downloading", "Elevated service accepted the staged update.", cancellationToken);
                await ServiceIpcClient.RequestUpdateAsync(update, cancellationToken);
                await _transport.ReportUpdateStateAsync(update.AttemptId ?? string.Empty, "installing", "Verified packages are staged; Windows Installer is starting.", cancellationToken);
                Log($"Automatic signed update {update.Version} was handed to the elevated service.");
                return;
            }
            _ui.ReportUpdate(update?.Available == true ? update : null, manualCheck);
            Log(update?.Available == true
                ? $"Signed update {update.Version} is available."
                : "Update check completed; this agent is current.");
        }
        catch (Exception error) when (!cancellationToken.IsCancellationRequested)
        {
            if (update?.Automatic == true && !string.IsNullOrWhiteSpace(update.AttemptId))
            {
                try { await _transport.ReportUpdateStateAsync(update.AttemptId, "failed", error.Message, cancellationToken); } catch { }
            }
            _nextUpdateCheckAt = DateTimeOffset.UtcNow.AddMinutes(30);
            Log($"Update check failed: {error.Message}");
            if (manualCheck) _ui.ShowNotice("RelayDesk update check", "RelayDesk could not check for updates. It will try again automatically.");
        }
        finally
        {
            Interlocked.Exchange(ref _updateCheckActive, 0);
        }
    }

    private async Task HeartbeatAsync(CancellationToken cancellationToken)
    {
        _monitors = NativeDesktop.EnumerateMonitors();
        var report = NativeDeviceReport.Collect(_nativeMedia, _logPath);
        var request = new HeartbeatRequest(
            Environment.MachineName,
            $"{RuntimeInformation.OSDescription} {RuntimeInformation.OSArchitecture}",
            Version,
            _monitors,
            "windows-native",
            report.Diagnostics,
            report.Inventory,
            report.Health);
        var response = await _transport.HeartbeatAsync(request, cancellationToken);
        _accessPolicy = response?.AccessPolicy ?? new DeviceAccessPolicy();
        if (!string.IsNullOrWhiteSpace(response?.SelectedMonitorId) && _monitors.Any(item => item.Id == response.SelectedMonitorId))
            _stream.MonitorId = response.SelectedMonitorId;
        _connection.RecordConnected();
        _ui.ReportStatus(Paused ? $"Access paused until {_pausedUntil.LocalDateTime:t}" : "Online · remote actions are logged", !Paused);
    }

    private async Task PollCommandsAsync(CancellationToken cancellationToken)
    {
        var response = await _transport.GetCommandsAsync(cancellationToken);
        foreach (var finished in _backgroundJobs.Where(pair => pair.Value.IsCompleted).ToArray())
        {
            try { await finished.Value; } catch (Exception error) { Log($"Operation acknowledgement will be retried: {error.Message}"); }
            _backgroundJobs.Remove(finished.Key);
        }
        foreach (var command in response?.Commands ?? [])
        {
            if (_backgroundJobs.ContainsKey(command.Id)) continue;
            if (command.Type is "operation-run" or "wake-on-lan" or "diagnose-repair" or "file-upload" or "file-download" or "system-restart" or "system-shutdown" or "agent-uninstall" or "secure-attention")
            {
                if (_backgroundJobs.Count >= 1) continue;
                _backgroundJobs[command.Id] = Task.Run(() => ExecuteCommandAsync(command, cancellationToken), cancellationToken);
            }
            else await ExecuteCommandAsync(command, cancellationToken);
        }
    }

    private async Task ExecuteCommandAsync(AgentCommand command, CancellationToken cancellationToken)
    {
        if (_completedCommands.TryGetValue(command.Id, out var previousResult))
        {
            await _transport.PostResultAsync(previousResult, cancellationToken);
            return;
        }

        var status = "completed";
        var message = "Command completed.";
        object? resultData = null;
        try
        {
            var safetyRelease = (command.Type == "privacy-screen" || command.Type == "local-input") && !GetBoolean(command.Payload, "enabled");
            if (Paused && !(command.Type == "stream-config" && !GetBoolean(command.Payload, "active")) && !safetyRelease)
                throw new InvalidOperationException("The local user has paused remote access.");

            switch (command.Type)
            {
                case "diagnose-repair":
                    await _nativeMedia.StopAsync();
                    _nextNativeRealtimeAt = DateTimeOffset.MinValue;
                    await HeartbeatAsync(cancellationToken);
                    message = "Native video publisher reset and health report refreshed. Active viewing will reconnect automatically.";
                    break;
                case "agent-uninstall":
                case "system-restart":
                case "system-shutdown":
                case "secure-attention":
                    if (!ServiceIpcClient.PrivilegedReady) throw new InvalidOperationException("Repair the MSI installation to provision administrator service access.");
                    resultData = await ServiceIpcClient.RequestCommandAsync(command.Id, cancellationToken);
                    message = "The installed service accepted the authorized action.";
                    break;
                case "rotate-secret":
                    var newSecret = GetString(command.Payload, "secret") ?? throw new InvalidDataException("Missing replacement credential.");
                    if (newSecret.Length < 24) throw new InvalidDataException("Invalid replacement credential.");
                    if (!ServiceIpcClient.PrivilegedReady) throw new InvalidOperationException("Reconnect the provisioned service before rotating its shared device credential.");
                    await ServiceIpcClient.RequestCommandAsync(command.Id, cancellationToken);
                    var changedConfig = _config with { Secret = newSecret };
                    await SecureConfigStore.SaveAsync(changedConfig, cancellationToken);
                    ((RelayDeskApiClient)_transport).RotateCredential(newSecret);
                    _config = changedConfig;
                    await HeartbeatAsync(cancellationToken);
                    message = "Agent credential rotated and confirmed with the server.";
                    break;
                case "file-download":
                case "file-upload":
                    if (_accessPolicy.FileMode == "disabled") throw new UnauthorizedAccessException("File transfer is disabled by device policy.");
                    var filePreauthorized = _accessPolicy.FileMode == "unattended" && _config.Safety.PreauthorizedAtInstallation;
                    if (!filePreauthorized && !_ui.RequestApproval("RelayDesk file transfer", command.Type == "file-upload" ? "Your technician requests this file: " + GetString(command.Payload, "remotePath") : "Your technician wants to save a file in Downloads/RelayDesk. Allow?")) throw new LocalConsentDeniedException("File transfer was not approved locally.");
                    resultData = await NativeFileTransfer.RunAsync(_config, command, cancellationToken);
                    message = "File transfer completed.";
                    break;
                case "operation-run":
                    var operation = GetString(command.Payload, "operationType") ?? "";
                    resultData = (operation is "flush-dns" or "repair-relaydesk") && ServiceIpcClient.PrivilegedReady
                        ? await ServiceIpcClient.RequestCommandAsync(command.Id, cancellationToken)
                        : await NativeOperations.RunAsync(operation, cancellationToken);
                    message = "Operation completed. See output for results.";
                    if (GetString(command.Payload, "operationType") == "inventory-refresh") await HeartbeatAsync(cancellationToken);
                    break;
                case "wake-on-lan":
                    resultData = await NativeOperations.WakeAsync(command.Payload, cancellationToken);
                    message = "Wake packets sent. Target online status is not yet confirmed.";
                    break;
                case "stream-config":
                    _stream.Active = GetBoolean(command.Payload, "active") && !Paused;
                    _stream.MonitorId = GetString(command.Payload, "monitorId") ?? _stream.MonitorId;
                    _stream.MaxWidth = Math.Clamp(GetInteger(command.Payload, "maxWidth", 1280), 0, 3840);
                    _stream.Quality = Math.Clamp(GetInteger(command.Payload, "quality", 72), 35, 92);
                    _stream.FramesPerSecond = Math.Clamp(GetInteger(command.Payload, "fps", 4), 1, 8);
                    _nextFrameAt = DateTimeOffset.MinValue;
                    message = _stream.Active ? "Native screen viewing started." : "Native screen viewing stopped.";
                    break;
                case "screenshot-request":
                    await UploadFrameAsync(cancellationToken);
                    message = "Screenshot captured by the native agent.";
                    break;
                case "input":
                    message = ExecuteInput(command.Payload);
                    _nextFrameAt = DateTimeOffset.MinValue;
                    break;
                case "privacy-screen":
                    if (GetBoolean(command.Payload, "enabled"))
                    {
                        if (GetBoolean(command.Payload, "renewOnly") && (!_ui.PrivacyScreenActive || DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - command.CreatedAt > 15_000)) throw new InvalidOperationException("Privacy lease expired. Enable it again explicitly.");
                        var seconds = Math.Clamp(GetInteger(command.Payload, "durationSec", 300), 10, Math.Clamp(_config.Safety.PrivacyScreenMaximumSeconds, 10, 300));
                        var preauthorized = _config.Capabilities.UnattendedPrivacyControls && _config.Safety.PreauthorizedAtInstallation && !_config.Safety.LocalApprovalRequired;
                        var approved = GetBoolean(command.Payload, "renewOnly") || preauthorized || _ui.RequestApproval(
                            "RelayDesk privacy request",
                            $"Your support technician requests a privacy screen for up to {Math.Ceiling(seconds / 60d):0} minutes.\r\n\r\nPress Esc at any time to restore it.\r\n\r\nAllow this request?");
                        if (!approved) throw new LocalConsentDeniedException("The local user declined or did not answer the privacy-screen request.");
                        _ui.ShowPrivacyScreen(seconds);
                        status = "completed";
                        message = preauthorized ? "Privacy screen confirmed through one-time administrator authorization." : "The local user approved the privacy screen.";
                    }
                    else
                    {
                        _ui.ClosePrivacyScreen();
                        message = "Privacy screen disabled.";
                    }
                    _nextFrameAt = DateTimeOffset.MinValue;
                    break;
                case "local-input":
                    if (!GetBoolean(command.Payload, "enabled"))
                    {
                        if (LocalInputFilter.Instance.Blocking) NativeDesktop.ReleaseInjectedInput();
                        NativeDesktop.RestoreLocalInput();
                        Interlocked.Exchange(ref _inputLeaseUntil, 0);
                        message = "Local input restored.";
                        break;
                    }
                    if (GetBoolean(command.Payload, "renewOnly") && (!LocalInputFilter.Instance.Blocking || Environment.TickCount64 >= Interlocked.Read(ref _inputLeaseUntil) || DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - command.CreatedAt > 15_000)) throw new InvalidOperationException("Input lease expired. Enable it again explicitly.");
                    var inputSeconds = Math.Clamp(GetInteger(command.Payload, "durationSec", 30), 5, Math.Clamp(_config.Safety.LocalInputPauseMaximumSeconds, 5, 30));
                    var inputPreauthorized = _config.Capabilities.UnattendedPrivacyControls && _config.Safety.PreauthorizedAtInstallation && !_config.Safety.LocalApprovalRequired;
                    var inputApproved = GetBoolean(command.Payload, "renewOnly") || inputPreauthorized || _ui.RequestApproval(
                        "RelayDesk input request",
                        $"Your support technician requests pausing this computer's local mouse and keyboard for {inputSeconds} seconds.\r\n\r\nInput restores automatically. Ctrl+Alt+Delete remains an emergency recovery path.\r\n\r\nAllow this request?");
                    if (!inputApproved) throw new LocalConsentDeniedException("The local user declined or did not answer the local-input request.");
                    await NativeDesktop.PauseLocalInputAsync(inputSeconds, cancellationToken);
                    Interlocked.Exchange(ref _inputLeaseUntil, Environment.TickCount64 + inputSeconds * 1000);
                    status = "completed";
                    message = inputPreauthorized ? "Local input pause confirmed through one-time administrator authorization." : "The local user approved the bounded local-input pause.";
                    break;
                case "clipboard-set":
                    if (_accessPolicy.ClipboardMode == "disabled") throw new UnauthorizedAccessException("Clipboard is disabled by device policy.");
                    var clipboardPreauthorized = _accessPolicy.ClipboardMode == "unattended" && _config.Safety.PreauthorizedAtInstallation;
                    var clipboardApproved = clipboardPreauthorized || _ui.RequestApproval(
                        "RelayDesk clipboard request",
                        "Your support technician wants to place text on this computer's clipboard. Allow this request?");
                    if (!clipboardApproved) throw new LocalConsentDeniedException("The local user declined or did not answer the clipboard request.");
                    _ui.SetClipboardText((GetString(command.Payload, "text") ?? string.Empty)[..Math.Min((GetString(command.Payload, "text") ?? string.Empty).Length, 10_000)]);
                    status = "approved";
                    message = clipboardPreauthorized ? "Clipboard updated under the device unattended policy." : "The local user approved the clipboard update.";
                    break;
                default:
                    throw new InvalidOperationException("The native agent does not support this command type.");
            }


        }
        catch (LocalConsentDeniedException error)
        {
            status = "denied";
            message = error.Message;
        }
        catch (Exception error)
        {
            status = "failed";
            message = error.Message;
        }

        var result = new CommandResultRequest(command.Id, status, message, resultData);
        _completedCommands[command.Id] = result;
        if (_completedCommands.Count > 500) _completedCommands.TryRemove(_completedCommands.Keys.First(), out _);
        await _transport.PostResultAsync(result, cancellationToken);
    }

    private async Task<LiveInputOutcome> ExecuteLiveInput(JsonElement payload, string channel, long deadline, CancellationToken cancellationToken)
    {
        var remaining = deadline - Environment.TickCount64;
        if (remaining <= 0) return new(false, "INPUT_EXECUTION_BUDGET");
        using var dispatch = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        dispatch.CancelAfter(TimeSpan.FromMilliseconds(remaining));
        try
        {
            return await _ui.DispatchLiveInputAsync(() =>
            {
                if (dispatch.IsCancellationRequested || Environment.TickCount64 >= deadline)
                    return new(false, "INPUT_EXECUTION_BUDGET");
                return ApplyLiveInput(payload, channel);
            }, dispatch.Token);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested && dispatch.IsCancellationRequested)
        {
            return new(false, "INPUT_EXECUTION_BUDGET");
        }
    }

    private LiveInputOutcome ApplyLiveInput(JsonElement payload, string channel)
    {
        var outcome = LiveInputExecution.Apply(Paused,
            () => _nativeMedia.State == NativeMediaPipelineState.Capturing && DesktopReadiness.IsReady(),
            ConsentDialog.Active, () => ExecuteInput(payload, channel), () => NativeDesktop.ReleaseInjectedInput(channel));
        if (outcome.Code == "INPUT_OS_BLOCKED")
        {
            var operation = GetString(payload, "action") switch
            {
                "click" when GetString(payload, "button") == "right" => "right click",
                "click" or "double-click" or "move" or "down" or "up" => "pointer",
                "wheel" => "wheel",
                _ => "keyboard",
            };
            Log($"Live {operation} on the active desktop was rejected by Windows (Win32 error {outcome.WindowsError}).");
        }
        return outcome;
    }

    private string ExecuteInput(JsonElement payload, string channel = "")
    {
        if (ConsentDialog.Active) throw new InvalidOperationException("Local approval is pending.");
        var action = GetString(payload, "action") ?? string.Empty;
        switch (action)
        {
            case "click":
            case "double-click":
            case "move":
            case "down":
            case "up":
                var button = GetString(payload, "button") ?? "left";
                NativeDesktop.Pointer(_stream.MonitorId, GetDouble(payload, "x", 0.5), GetDouble(payload, "y", 0.5), button, action, channel);
                return $"Pointer {action} completed.";
            case "wheel":
                NativeDesktop.Wheel(GetInteger(payload, "deltaX", 0), GetInteger(payload, "deltaY", 0), channel);
                return "Pointer wheel completed.";
            case "type":
                var text = GetString(payload, "text") ?? string.Empty;
                NativeDesktop.TypeText(text);
                return $"Typed {text.Length} characters.";
            case "key":
                var key = GetString(payload, "key") ?? string.Empty;
                NativeDesktop.SendKey(key);
                return $"Key {key} sent.";
            case "key-state":
                NativeDesktop.SetKeyState(GetString(payload, "key") ?? string.Empty, GetBoolean(payload, "pressed"), channel);
                return "Key state updated.";
            default:
                throw new InvalidOperationException("The requested input action is not supported.");
        }
    }

    private async Task UploadFrameAsync(CancellationToken cancellationToken)
    {
        var stopwatch = Stopwatch.StartNew();
        var jpeg = NativeDesktop.CaptureJpeg(_stream.MonitorId, _stream.MaxWidth, _stream.Quality);
        await _transport.UploadFrameAsync(jpeg, _stream.MonitorId, cancellationToken);
        stopwatch.Stop();
        _connection.RecordFrame();
        var recommendation = _quality.Observe(new StreamSample(jpeg.Length, stopwatch.Elapsed), _stream);
        _stream.FramesPerSecond = recommendation.FramesPerSecond;
        _stream.MaxWidth = recommendation.MaxWidth;
        _stream.Quality = recommendation.JpegQuality;
        _nextFrameAt = DateTimeOffset.UtcNow.AddMilliseconds(Math.Max(100, 1_000d / Math.Clamp(_stream.FramesPerSecond, 1, 8)));
    }

    private static bool GetBoolean(JsonElement payload, string name, bool fallback = false) =>
        payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty(name, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? value.GetBoolean()
            : fallback;

    private static string? GetString(JsonElement payload, string name) =>
        payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;

    private static int GetInteger(JsonElement payload, string name, int fallback) =>
        payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty(name, out var value) && value.TryGetInt32(out var number)
            ? number
            : fallback;

    private static double GetDouble(JsonElement payload, string name, double fallback) =>
        payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty(name, out var value) && value.TryGetDouble(out var number)
            ? number
            : fallback;

    private static async Task DelayAfterFailureAsync(int milliseconds, CancellationToken cancellationToken)
    {
        try { await Task.Delay(milliseconds, cancellationToken); }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
    }

    private void Log(string message)
    {
        var line = $"{DateTimeOffset.UtcNow:O} {message}{Environment.NewLine}";
        try { lock (_logGate) File.AppendAllText(_logPath, line); }
        catch (IOException) { }
    }

    public void Dispose()
    {
        NativeDesktop.ReleaseInjectedInput();
        NativeDesktop.RestoreLocalInput();
        _transport.Dispose();
    }

    private sealed class LocalConsentDeniedException(string message) : Exception(message);
}
