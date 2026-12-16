using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal enum NativeMediaPipelineState
{
    Unavailable,
    Ready,
    Capturing,
    Recovering,
    Stopped,
}

internal sealed class NativeMediaPipeline : IAsyncDisposable
{
    private readonly IAgentTransport _transport;
    private readonly Action<string> _log;
    private CloudflareRealtimePublisher? _publisher;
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

    public async Task SynchronizeAsync(NativeRealtimeState state, CancellationToken cancellationToken)
    {
        await _transition.WaitAsync(cancellationToken);
        try
        {
            if (!state.DesiredActive)
            {
                await StopPublisherAsync();
                State = Capabilities.Ready ? NativeMediaPipelineState.Ready : NativeMediaPipelineState.Unavailable;
                Detail = state.Configured ? ReadinessDetail : "Cloudflare Realtime is not configured";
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
                    Detail = "Warm standby: desktop video muted; transport ready for reconnect.";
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
                var publisher = new CloudflareRealtimePublisher(_transport, _log, Capabilities.HardwareH264Encoder);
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
        try { await StopPublisherAsync(); State = NativeMediaPipelineState.Ready; }
        finally { _transition.Release(); }
    }

    public async ValueTask DisposeAsync()
    {
        await _transition.WaitAsync();
        try { await StopPublisherAsync(); }
        finally
        {
            State = NativeMediaPipelineState.Stopped;
            Detail = "Native media pipeline stopped";
            _transition.Release();
            _transition.Dispose();
        }
    }
}
