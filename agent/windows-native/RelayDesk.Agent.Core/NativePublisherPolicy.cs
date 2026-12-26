namespace RelayDesk.Agent.Core;

/// <summary>Pure lifecycle decisions shared by the publisher and its regression tests.</summary>
public static class NativePublisherPolicy
{
    public static bool CaptureReady(bool dxgi, bool wgc) => dxgi || wgc;
    public static string PreferredCodec(bool hardwareH264) => hardwareH264 ? "H264" : "VP8";
    public static bool IsActiveDesktopSession(uint id, int state) => id != 0 && id != uint.MaxValue && state == 0;

    public const long DisconnectGraceMs = 15_000;

    public static bool ShouldRefreshIce(long? installedExpiry, long? offeredExpiry, long nowMs) =>
        installedExpiry.HasValue && offeredExpiry.HasValue &&
        installedExpiry.Value <= nowMs + 60_000 &&
        offeredExpiry.Value > installedExpiry.Value + 60_000;

    // An idle peer contains only local WebRTC state, not an offer or a desktop track.
    // Refresh expired/near-expired TURN credentials before the first publication.
    public const long PreparedTransportLifetimeMs = 10 * 60_000;
    public static bool CanReusePreparedTransport(long preparedAt, long? installedExpiry, long? offeredExpiry, long nowMs)
    {
        if (preparedAt <= 0 || nowMs < preparedAt || nowMs - preparedAt >= PreparedTransportLifetimeMs) return false;
        if (installedExpiry.HasValue != offeredExpiry.HasValue) return false;
        return !installedExpiry.HasValue || installedExpiry.Value > nowMs + 60_000;
    }

    public static bool ConnectionHealthy(bool connected, bool failed, long disconnectedAt, long nowMs) =>
        !failed && (connected || (disconnectedAt > 0 && nowMs - disconnectedAt < DisconnectGraceMs));

    public static int FrameRate(int requested) => Math.Clamp(requested, 30, 60);
    public static int Width(int requested) => requested <= 0 ? 3840 : Math.Clamp(requested, 960, 3840);
}
