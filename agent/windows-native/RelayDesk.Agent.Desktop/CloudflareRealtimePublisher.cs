using System.Text.RegularExpressions;
using System.Net;
using System.Diagnostics;
using Microsoft.MixedReality.WebRTC;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

/// <summary>
/// Publishes the Windows Graphics Capture source as an H.264 WebRTC track to the
/// Cloudflare Realtime SFU. The RelayDesk Worker remains the only component that
/// holds the SFU application secret; this endpoint receives only short-lived ICE
/// credentials and an authenticated SDP answer.
/// </summary>
internal sealed partial class CloudflareRealtimePublisher : IAsyncDisposable
{
    private readonly IAgentTransport _transport;
    private readonly Action<string> _log;
    private readonly string _preferredCodec;
    private readonly IDesktopCaptureSource _capture;
    private readonly CancellationTokenSource _lifetime = new();
    private PeerConnection? _peer;
    private ExternalVideoTrackSource? _source;
    private LocalVideoTrack? _track;
    private Transceiver? _transceiver;
    private Task? _adaptationTask;
    private string _sessionId = string.Empty;
    private ulong _lastBytesSent;
    private long _lastStatsAt;
    private uint _lastEncodedFrames;
    private long _disconnectedAt;
    private long _lastWarningAt;
    private long _captureStartedAt;
    private long _monitorRevision;
    private long _reportedMonitorRevision;
    private string? _terminalFailure;
    private bool _iceInterrupted;
    private QualityTier? _profile;
    private readonly NativeWarmStandbyState _standby = new();
    private readonly SemaphoreSlim _statusGate = new(1, 1);
    public bool Idle => _standby.Idle;
    public Task ReportCurrentStatusAsync(CancellationToken token) => TryReportStatusAsync(Connected, token);

    public long Generation { get; private set; }
    public string MonitorId { get; private set; } = string.Empty;
    public long? IceExpiresAt { get; private set; }
    public bool Connected => _peer?.IsConnected == true && !Volatile.Read(ref _iceInterrupted);
    public bool Healthy => !_lifetime.IsCancellationRequested && _terminalFailure is null &&
        _capture.FailureDetail is null && _adaptationTask?.IsFaulted != true &&
        NativePublisherPolicy.ConnectionHealthy(Connected, false, Interlocked.Read(ref _disconnectedAt), Environment.TickCount64);
    public string QualityProfile { get; private set; } = "high";
    public string Detail { get; private set; } = "Native WebRTC publisher is idle.";

    public CloudflareRealtimePublisher(IAgentTransport transport, Action<string> log, bool hardwareH264)
    {
        _transport = transport;
        _log = log;
        _preferredCodec = NativePublisherPolicy.PreferredCodec(hardwareH264);
        _capture = new DxgiDesktopCaptureSource(log);
    }

    public async Task StartAsync(NativeRealtimeState state, CancellationToken cancellationToken)
    {
        var startup = Stopwatch.StartNew();
        void Timing(string stage) => _log($"Native startup generation={state.Generation} stage={stage} elapsedMs={startup.ElapsedMilliseconds}");
        Timing("request_observed");
        if (!state.Configured) throw new InvalidOperationException("Cloudflare Realtime is not configured.");
        if (!state.DesiredActive) throw new InvalidOperationException("The native stream is not active.");
        Generation = state.Generation;
        MonitorId = state.MonitorId;
        _monitorRevision = state.MonitorRevision;
        IceExpiresAt = state.IceExpiresAt;
        QualityProfile = ProfileFor(state.TargetFps, state.MaxWidth).Name;
        var initialProfile = ProfileFor(state.TargetFps, state.MaxWidth);
        Detail = "Starting borderless DXGI capture with Windows Graphics Capture fallback…";
        _profile = initialProfile;
        _capture.Start(state.MonitorId, initialProfile.FramesPerSecond, initialProfile.MaxWidth);
        Timing("capture_started");
        _captureStartedAt = Environment.TickCount64;

        _peer = new PeerConnection { Name = $"RelayDesk-{state.Generation}" };

        var offerReady = new TaskCompletionSource<SdpMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        var iceComplete = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var usableCandidate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var connected = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var candidates = new List<IceCandidate>();
        var candidateGate = new object();

        _peer.LocalSdpReadytoSend += message =>
        {
            if (message.Type == SdpMessageType.Offer) offerReady.TrySetResult(message);
        };
        _peer.IceCandidateReadytoSend += candidate =>
        {
            lock (candidateGate) candidates.Add(candidate);
            if (candidate.Content.Contains(" typ srflx", StringComparison.Ordinal) || candidate.Content.Contains(" typ relay", StringComparison.Ordinal))
                usableCandidate.TrySetResult();
        };
        _peer.IceGatheringStateChanged += gatheringState =>
        {
            if (gatheringState == IceGatheringState.Complete) iceComplete.TrySetResult();
        };
        _peer.Connected += () => connected.TrySetResult();
        _peer.IceStateChanged += iceState =>
        {
            if (iceState == IceConnectionState.Failed)
            {
                Volatile.Write(ref _iceInterrupted, true);
                _terminalFailure = "Native WebRTC ICE failed.";
            }
            else if (iceState == IceConnectionState.Disconnected)
            {
                Volatile.Write(ref _iceInterrupted, true);
                Interlocked.CompareExchange(ref _disconnectedAt, Environment.TickCount64, 0);
            }
            else if (iceState is IceConnectionState.Connected or IceConnectionState.Completed)
            {
                Volatile.Write(ref _iceInterrupted, false);
                Interlocked.Exchange(ref _disconnectedAt, 0);
            }
        };

        var configuration = new PeerConnectionConfiguration
        {
            BundlePolicy = BundlePolicy.MaxBundle,
            IceTransportType = IceTransportType.All,
            SdpSemantic = SdpSemantic.UnifiedPlan,
        };
        foreach (var server in state.IceServers)
        {
            if (server.Urls.Count == 0) continue;
            configuration.IceServers.Add(new IceServer
            {
                Urls = server.Urls.ToList(),
                TurnUserName = server.Username ?? string.Empty,
                TurnPassword = server.Credential ?? string.Empty,
            });
        }
        if (configuration.IceServers.Count == 0)
            configuration.IceServers.Add(new IceServer { Urls = ["stun:stun.cloudflare.com:3478"] });

        await _peer.InitializeAsync(configuration, cancellationToken);
        Timing("peer_initialized");
        // Capture and peer initialization run concurrently. Do not create the
        // external source until a real desktop frame is available to satisfy
        // libwebrtc's callback; only a stalled backend waits for fallback.
        await WaitForDesktopFrameAsync(cancellationToken);
        Timing("capture_frame_ready");
        _source = ExternalVideoTrackSource.CreateFromArgb32Callback(_capture.CompleteFrameRequest);
        _track = LocalVideoTrack.CreateFromSource(_source, new LocalVideoTrackInitConfig { trackName = "screen" });
        _peer.PreferredVideoCodec = _preferredCodec;
        _log($"Native WebRTC preferred codec: {_preferredCodec}.");
        _peer.SetBitrate(100_000, (uint)(initialProfile.Bitrate / 2), (uint)initialProfile.Bitrate);
        _transceiver = _peer.AddTransceiver(MediaKind.Video, new TransceiverInitSettings
        {
            Name = "screen",
            StreamIDs = ["relaydesk-screen"],
            InitialDesiredDirection = Transceiver.Direction.SendOnly,
        });
        _transceiver.LocalVideoTrack = _track;
        if (!_peer.CreateOffer()) throw new InvalidOperationException("The native WebRTC engine could not create a video offer.");

        var offer = await offerReady.Task.WaitAsync(TimeSpan.FromSeconds(8), cancellationToken);
        try
        {
            await Task.WhenAny(iceComplete.Task, usableCandidate.Task).WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
            if (!iceComplete.Task.IsCompleted) await Task.Delay(150, cancellationToken);
        }
        catch (TimeoutException) { _log("ICE gathering reached its bounded wait; publishing the candidates already available."); }
        Timing("candidates_ready");

        List<IceCandidate> snapshot;
        lock (candidateGate) snapshot = [.. candidates];
        var completeOffer = EmbedIceCandidates(offer.Content, snapshot, iceComplete.Task.IsCompletedSuccessfully);
        var mid = MidRegex().Match(completeOffer).Groups[1].Value.Trim();
        if (string.IsNullOrWhiteSpace(mid)) throw new InvalidOperationException("The native video publication did not include a media identifier.");

        Detail = state.TurnConfigured ? "Connecting through Cloudflare SFU with TURN fallback…" : "Connecting through Cloudflare SFU…";
        var publication = await _transport.PublishNativeRealtimeAsync(
            new NativeRealtimePublishRequest(state.Generation, mid, new SessionDescription("offer", completeOffer)),
            cancellationToken) ?? throw new InvalidOperationException("Cloudflare Realtime returned an empty publication response.");
        _sessionId = publication.SessionId;
        Timing("sfu_published");
        await _peer.SetRemoteDescriptionAsync(new SdpMessage
        {
            Type = SdpMessageType.Answer,
            Content = publication.SessionDescription.Sdp,
        });
        await connected.Task.WaitAsync(TimeSpan.FromSeconds(15), cancellationToken);
        Timing("transport_connected");
        // A successful ICE handshake says nothing about whether the capture
        // callback has provided any pixels. Do not advertise a pullable track
        // while the frame size or submission count is still zero.
        await WaitForMediaSubmissionAsync(cancellationToken);
        Timing("first_frame_submitted");
        Detail = $"Native {_preferredCodec} streaming through {_capture.BackendName} at {_capture.Width}×{_capture.Height}, {initialProfile.FramesPerSecond} FPS target.";
        await TryReportStatusAsync(true, cancellationToken);
        Timing("publisher_reported");
        _adaptationTask = AdaptAsync(_lifetime.Token);
    }

    private async Task WaitForDesktopFrameAsync(CancellationToken cancellationToken)
    {
        while (!NativePublisherPolicy.HasDesktopFrame(_capture.Width, _capture.Height))
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (_capture.FailureDetail is { } failure)
                throw new InvalidOperationException(failure);
            if (Environment.TickCount64 - _captureStartedAt >= NativePublisherPolicy.CaptureStartupTimeoutMs)
                throw new InvalidOperationException("Desktop capture did not produce an initial frame. Check that an authorized Windows desktop and display are available.");
            await Task.Delay(20, cancellationToken);
        }
    }

    private async Task WaitForMediaSubmissionAsync(CancellationToken cancellationToken)
    {
        var started = Environment.TickCount64;
        while (!NativePublisherPolicy.MediaReady(Connected, _capture.Width, _capture.Height, _capture.CapturedFrames))
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (_terminalFailure is { } terminal) throw new InvalidOperationException(terminal);
            if (_capture.FailureDetail is { } failure) throw new InvalidOperationException(failure);
            if (Environment.TickCount64 - started >= NativePublisherPolicy.MediaSubmissionTimeoutMs)
                throw new InvalidOperationException("WebRTC transport connected, but the desktop source has not submitted a video frame.");
            await Task.Delay(20, cancellationToken);
        }
    }

    private async Task AdaptAsync(CancellationToken cancellationToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2.5));
        while (await timer.WaitForNextTickAsync(cancellationToken))
        {
            var peer = _peer;
            if (peer is null) return;
            if (_standby.ExpireIfDue(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), () =>
            {
                _terminalFailure = "Warm standby expired.";
                peer.Close();
                _capture.Dispose();
            })) return;
            if (!Connected) Interlocked.CompareExchange(ref _disconnectedAt, Environment.TickCount64, 0);
            else Interlocked.Exchange(ref _disconnectedAt, 0);
            if (!Healthy) throw new InvalidOperationException(_terminalFailure ?? _capture.FailureDetail ?? "Native WebRTC disconnected beyond its recovery grace period.");
            if (!Idle && !NativePublisherPolicy.HasDesktopFrame(_capture.Width, _capture.Height) && Environment.TickCount64 - _captureStartedAt > 20_000)
                throw new InvalidOperationException("The capture engine did not produce its first desktop frame.");
            try
            {
                using var stats = await peer.GetSimpleStatsAsync();
                var transport = stats.GetStats<PeerConnection.TransportStats>().FirstOrDefault();
                var sender = stats.GetStats<PeerConnection.VideoSenderStats>().FirstOrDefault();
                var now = Environment.TickCount64;
                var elapsed = Math.Max(1, now - _lastStatsAt);
                var bytes = transport.BytesSent;
                var bitrate = _lastStatsAt == 0 || bytes < _lastBytesSent ? 0 : (int)Math.Min(int.MaxValue, (bytes - _lastBytesSent) * 8_000UL / (ulong)elapsed);
                var framesPerSecond = _lastStatsAt == 0 || sender.FramesEncoded < _lastEncodedFrames ? 0 : (int)Math.Round((sender.FramesEncoded - _lastEncodedFrames) * 1_000d / elapsed);
                _lastStatsAt = now;
                _lastBytesSent = bytes;
                _lastEncodedFrames = sender.FramesEncoded;
                // A static desktop can produce no new encoded frames. Low activity is
                // not a failure and never promotes beyond the requested quality cap.
                var activity = framesPerSecond <= 0 && bitrate <= 0 ? "static frame held" : $"{Math.Max(0, framesPerSecond)} encoded FPS · {Math.Max(0, bitrate / 1_000)} kbps";
                Detail = $"Native {_preferredCodec} · {_capture.BackendName} · {QualityProfile} · {_capture.Width}×{_capture.Height} · {activity}";
                await TryReportStatusAsync(Connected, cancellationToken, framesPerSecond, bitrate / 1_000);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { throw; }
            catch (Exception error) { WarnTelemetry(error); }
        }
    }

    public void UpdateSettings(NativeRealtimeState state)
    {
        var peer = _peer;
        if (peer is null) return;
        SetIdle(state.Idle, state.LeaseUntil);
        var profile = ProfileFor(state.TargetFps, state.MaxWidth);
        if (!string.Equals(MonitorId, state.MonitorId, StringComparison.Ordinal))
        {
            _capture.Start(state.MonitorId, profile.FramesPerSecond, profile.MaxWidth);
            _captureStartedAt = Environment.TickCount64;
            MonitorId = state.MonitorId;
            _log($"Native capture switched to {MonitorId}; the WebRTC peer is unchanged.");
        }
        _monitorRevision = state.MonitorRevision;
        if (_profile == profile) return;
        _profile = profile;
        QualityProfile = profile.Name;
        _capture.UpdateProfile(profile.FramesPerSecond, profile.MaxWidth);
        peer.SetBitrate(100_000, (uint)(profile.Bitrate / 2), (uint)profile.Bitrate);
        _log($"Native stream adapted to {profile.Name}: {profile.MaxWidth}px, {profile.FramesPerSecond} FPS, {profile.Bitrate / 1_000} kbps.");
    }

    public async Task ReportMonitorReadyAsync(CancellationToken token)
    {
        if (_monitorRevision == _reportedMonitorRevision || Idle) return;
        var started = Environment.TickCount64;
        while (_capture.CapturedFrames == 0 && Environment.TickCount64 - started < 3000)
            await Task.Delay(20, token);
        if (_capture.CapturedFrames == 0) return; // Regular telemetry retries later.
        _log($"Native monitor capture ready monitor={MonitorId} revision={_monitorRevision} elapsedMs={Environment.TickCount64 - started}");
        await TryReportStatusAsync(Connected, token, confirmMonitor: true);
    }

    private void SetIdle(bool idle, long leaseUntil)
    {
        var changed = _standby.Update(idle, leaseUntil, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), enabled =>
        {
            // Enabled=false sends black frames; no desktop pixels leave this track in standby.
            if (_track is not null) _track.Enabled = enabled;
        });
        if (!changed) return;
        _log(idle ? "Native warm standby: desktop track muted; transport retained until lease expiry." : $"Native warm resume generation={Generation}: existing SFU transport reused.");
    }

    private async Task TryReportStatusAsync(bool connected, CancellationToken cancellationToken, int fps = 0, int bitrateKbps = 0, bool confirmMonitor = false)
    {
        try { await ReportStatusAsync(connected, cancellationToken, fps, bitrateKbps, confirmMonitor); }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { throw; }
        catch (HttpRequestException error) when (error.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
        {
            _terminalFailure = "Agent authorization was revoked.";
            WarnTelemetry(error);
        }
        catch (Exception error) { WarnTelemetry(error); }
    }

    private void WarnTelemetry(Exception error)
    {
        var now = Environment.TickCount64;
        if (now - _lastWarningAt < 30_000) return;
        _lastWarningAt = now;
        _log($"Native telemetry temporarily unavailable; media is retained: {error.Message}");
    }

    private async Task ReportStatusAsync(bool connected, CancellationToken cancellationToken, int fps = 0, int bitrateKbps = 0, bool confirmMonitor = false)
    {
        await _statusGate.WaitAsync(cancellationToken);
        try
        {
            if (string.IsNullOrWhiteSpace(_sessionId)) return;
            // Snapshot idle state only after earlier reports finish. A delayed idle
            // report must not overwrite a later resume report on the Worker.
            var revision = _monitorRevision;
            var monitorReady = confirmMonitor && !Idle && _capture.CapturedFrames > 0 && revision > 0 && revision != _reportedMonitorRevision;
            await _transport.PostNativeRealtimeStatusAsync(new NativeRealtimeStatusRequest(
                Generation, _sessionId, connected && Connected,
                new NativeStreamTelemetry(fps, _capture.Width, _capture.Height, bitrateKbps, Idle ? "standby" : QualityProfile, $"Cloudflare SFU · {_capture.BackendName}"),
                MonitorId, revision, monitorReady), cancellationToken);
            if (monitorReady) _reportedMonitorRevision = revision;
        }
        finally { _statusGate.Release(); }
    }

    private static string EmbedIceCandidates(string sdp, IReadOnlyList<IceCandidate> candidates, bool gatheringComplete)
    {
        if (candidates.Count == 0) return sdp;
        var lines = candidates.Select(candidate => candidate.Content.StartsWith("a=", StringComparison.Ordinal)
            ? candidate.Content
            : $"a={candidate.Content}");
        return sdp.TrimEnd('\r', '\n') + "\r\n" + string.Join("\r\n", lines) + "\r\n" + (gatheringComplete ? "a=end-of-candidates\r\n" : string.Empty);
    }

    private static QualityTier ProfileFor(int fps, int maxWidth)
    {
        var width = NativePublisherPolicy.Width(maxWidth);
        var rate = NativePublisherPolicy.FrameRate(fps);
        var tier = Profiles[width >= 1920 ? (rate >= 55 ? "ultra" : "high") : width >= 1280 ? "balanced" : "constrained"];
        return tier with { FramesPerSecond = rate, MaxWidth = width };
    }

    private static readonly IReadOnlyDictionary<string, QualityTier> Profiles = new Dictionary<string, QualityTier>(StringComparer.Ordinal)
    {
        ["ultra"] = new("ultra", 60, 1920, 16_000_000),
        ["high"] = new("high", 45, 1600, 10_000_000),
        ["balanced"] = new("balanced", 30, 1280, 6_000_000),
        ["constrained"] = new("constrained", 30, 960, 3_500_000),
    };

    public async ValueTask DisposeAsync()
    {
        _lifetime.Cancel();
        if (_adaptationTask is not null)
        {
            try { await _adaptationTask; }
            catch (OperationCanceledException) { }
            catch (Exception error) { _log($"Native adaptation stopped: {error.Message}"); }
        }
        // Never let an older connected report arrive after the final disconnected report.
        if (!string.IsNullOrWhiteSpace(_sessionId))
        {
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            try { await ReportStatusAsync(false, deadline.Token); }
            catch (Exception) { }
        }
        if (_transceiver is not null) _transceiver.LocalVideoTrack = null;
        _track?.Dispose();
        _source?.Dispose();
        _peer?.Close();
        _peer?.Dispose();
        _capture.Dispose();
        _lifetime.Dispose();
    }

    private sealed record QualityTier(string Name, int FramesPerSecond, int MaxWidth, int Bitrate);

    [GeneratedRegex(@"^a=mid:([^\r\n]+)", RegexOptions.Multiline)]
    private static partial Regex MidRegex();
}
