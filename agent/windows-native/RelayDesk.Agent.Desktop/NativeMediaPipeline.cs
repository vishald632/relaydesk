using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal enum NativeMediaPipelineState
{
    Unavailable,
    Ready,
    Prepared,
    Capturing,
    Recovering,
    Stopped,
}

internal sealed class NativeMediaPipeline : IAsyncDisposable
{
    private readonly IAgentTransport _transport;
    private readonly Action<string> _log;
    private CloudflareRealtimePublisher? _publisher;
    private CloudflareRealtimePublisher? _prepared;
    private Task<CloudflareRealtimePublisher?>? _preparing;
    private CancellationTokenSource? _preparationCancellation;
    private DateTimeOffset _nextPreparationAt;
    private readonly SemaphoreSlim _transition = new(1, 1);
    public NativeMediaCapabilities Capabilities { get; } = NativeMediaCapabilityProbe.Detect();
    public NativeMediaPipelineState State { get; private set; }
    public string Detail { get; private set; }

    public NativeMediaPipeline(IAgentTransport transport, Action<string> log)
    {
        _transport = transport;
        _log = log;
        State = Capabilities.Ready ? NativeMediaPipelineState.Ready : NativeMediaPipelineState.Unavailable;
        Detail = ReadinessDetail;
    }

    private string ReadinessDetail => !Capabilities.Ready
        ? Capabilities.CaptureDetail
        : Capabilities.HardwareH264Encoder
            ? "Native capture available; H.264 preferred (encoder negotiation pending)."
            : "Native capture available; hardware H.264 unavailable, using software VP8 WebRTC.";

    public void RequireReady()
    {
        if (!Capabilities.Ready)
            throw new PlatformNotSupportedException(ReadinessDetail);
    }

    public async Task SynchronizeAsync(NativeRealtimeState state, CancellationToken cancellationToken, bool allowPreparation = true)
    {
        await _transition.WaitAsync(cancellationToken);
        try
        {
            if (!state.DesiredActive)
            {
                await StopPublisherAsync();
                State = Capabilities.Ready ? NativeMediaPipelineState.Ready : NativeMediaPipelineState.Unavailable;
                Detail = state.Configured ? ReadinessDetail : "Cloudflare Realtime is not configured";
                if (allowPreparation && state.Configured && Capabilities.Ready)
                    await PrepareIdleAsync(state, cancellationToken);
                else
                    await ClearPreparationAsync();
                return;
            }
            RequireReady();
            if (state.Idle)
            {
                // Standby never creates an unsolicited desktop publication.
                if (_publisher is not null && _publisher.Healthy && _publisher.Generation == state.Generation)
                {
                    var enteringIdle = !_publisher.Idle;
                    _publisher.UpdateSettings(state);
                    if (enteringIdle) await _publisher.ReportCurrentStatusAsync(cancellationToken);
                    State = NativeMediaPipelineState.Ready;
                    Detail = "Warm standby: desktop capture suspended; existing media transport retained.";
                }
                else
                {
                    await StopPublisherAsync();
                    State = NativeMediaPipelineState.Ready;
                    Detail = ReadinessDetail;
                }
                return;
            }
            var replace = _publisher is null ||
                !_publisher.Healthy ||
                _publisher.Generation != state.Generation ||
                NativePublisherPolicy.ShouldRefreshIce(_publisher.IceExpiresAt, state.IceExpiresAt, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            if (replace)
            {
                await StopPublisherAsync();
                State = NativeMediaPipelineState.Recovering;
                Detail = "Preparing native capture and WebRTC transport";
                var publisher = await TakePreparedAsync(state, cancellationToken)
                    ?? new CloudflareRealtimePublisher(_transport, _log, Capabilities.HardwareH264Encoder);
                try
                {
                    await publisher.StartAsync(state, cancellationToken);
                    _publisher = publisher;
                }
                catch
                {
                    await publisher.DisposeAsync();
                    throw;
                }
            }
            else
            {
                // New TURN credentials from another Worker isolate are not a new media session.
                // Monitor and quality changes update the existing source, not the SFU peer.
                var resuming = _publisher!.Idle;
                _publisher.UpdateSettings(state);
                if (resuming) await _publisher.ReportCurrentStatusAsync(cancellationToken);
            }
            if (_publisher is not null) await _publisher.ReportMonitorReadyAsync(cancellationToken);
            State = NativeMediaPipelineState.Capturing;
            Detail = _publisher?.Detail ?? "Native H.264 publisher active";
        }
        catch (Exception error) when (!cancellationToken.IsCancellationRequested)
        {
            State = NativeMediaPipelineState.Recovering;
            Detail = error.Message;
            await StopPublisherAsync();
            throw;
        }
        finally { _transition.Release(); }
    }

    // At most one local peer per agent. Preparation is off the state polling path:
    // the control channel remains responsive if a viewer clicks while it is pending.
    private async Task PrepareIdleAsync(NativeRealtimeState state, CancellationToken token)
    {
        if (_preparing is { IsCompleted: true })
            _prepared = await FinishPreparationAsync(cancel: false);
        if (_prepared is not null && !_prepared.CanReusePreparedTransport(state))
        {
            await _prepared.DisposeAsync();
            _prepared = null;
        }
        if (_prepared is not null)
        {
            State = NativeMediaPipelineState.Prepared;
            Detail = "Local WebRTC engine ready; screen capture and publication are off.";
            return;
        }
        if (_preparing is null && DateTimeOffset.UtcNow >= _nextPreparationAt)
        {
            _nextPreparationAt = DateTimeOffset.UtcNow.AddSeconds(30);
            _preparationCancellation = CancellationTokenSource.CreateLinkedTokenSource(token);
            _preparationCancellation.CancelAfter(TimeSpan.FromSeconds(5));
            var preparationToken = _preparationCancellation.Token;
            _preparing = Task.Run<CloudflareRealtimePublisher?>(async () =>
            {
                var peer = new CloudflareRealtimePublisher(_transport, _log, Capabilities.HardwareH264Encoder);
                try
                {
                    await peer.PrepareTransportAsync(state, preparationToken);
                    _log("Local WebRTC standby initialized; no screen or SFU session started.");
                    return peer;
                }
                catch (Exception error)
                {
                    _log($"Local WebRTC standby unavailable: {error.GetType().Name}. Cold connection is still available.");
                    await peer.DisposeAsync();
                    return null;
                }
            }, CancellationToken.None);
        }
    }

    private async Task<CloudflareRealtimePublisher?> FinishPreparationAsync(bool cancel)
    {
        var task = _preparing;
        if (task is null) return null;
        if (cancel) _preparationCancellation?.Cancel();
        try { return await task; }
        finally
        {
            _preparing = null;
            _preparationCancellation?.Dispose();
            _preparationCancellation = null;
        }
    }

    private async Task<CloudflareRealtimePublisher?> TakePreparedAsync(NativeRealtimeState state, CancellationToken token)
    {
        if (_preparing is not null)
        {
            // Use the in-progress initialization if it finishes; the preparation
            // has its own five-second cancellation deadline and never publishes.
            _prepared = await FinishPreparationAsync(cancel: false);
        }
        token.ThrowIfCancellationRequested();
        var peer = _prepared;
        _prepared = null;
        if (peer is null) return null;
        if (peer.CanReusePreparedTransport(state)) return peer;
        await peer.DisposeAsync();
        return null;
    }

    private async Task ClearPreparationAsync()
    {
        var pending = await FinishPreparationAsync(cancel: true);
        if (pending is not null) await pending.DisposeAsync();
        if (_prepared is not null) await _prepared.DisposeAsync();
        _prepared = null;
    }

    public void MarkRecovering(string detail)
    {
        State = NativeMediaPipelineState.Recovering;
        Detail = detail;
    }

    private async Task StopPublisherAsync()
    {
        if (_publisher is null) return;
        await _publisher.DisposeAsync();
        _publisher = null;
    }

    public async Task StopAsync()
    {
        await _transition.WaitAsync();
        try { await StopPublisherAsync(); await ClearPreparationAsync(); State = NativeMediaPipelineState.Ready; Detail = ReadinessDetail; }
        finally { _transition.Release(); }
    }

    public async ValueTask DisposeAsync()
    {
        await _transition.WaitAsync();
        try { await StopPublisherAsync(); await ClearPreparationAsync(); }
        finally
        {
            State = NativeMediaPipelineState.Stopped;
            Detail = "Native media pipeline stopped";
            _transition.Release();
            _transition.Dispose();
        }
    }
}
