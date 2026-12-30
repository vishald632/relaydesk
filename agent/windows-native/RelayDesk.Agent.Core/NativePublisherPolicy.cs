namespace RelayDesk.Agent.Core;

/// <summary>Pure lifecycle decisions shared by the publisher and its regression tests.</summary>
public static class NativePublisherPolicy
{
    public static bool CaptureReady(bool dxgi, bool wgc) => dxgi || wgc;
    public static string PreferredCodec(bool hardwareH264) => hardwareH264 ? "H264" : "VP8";
    public static bool IsActiveDesktopSession(uint id, int state) => id != 0 && id != uint.MaxValue && state == 0;

    public const long DisconnectGraceMs = 15_000;
    public const long DxgiFirstFrameTimeoutMs = 3_000;
    public const long CaptureStartupTimeoutMs = 8_000;
    public const long MediaSubmissionTimeoutMs = 5_000;

    public static bool HasDesktopFrame(int width, int height) => width > 0 && height > 0;

    // Lack of desktop changes after an actual frame is normal. A fresh capture
    // selection that has never supplied pixels is different.
    public static bool ShouldFallbackForFirstFrame(int width, int height, long elapsedMs) =>
        !HasDesktopFrame(width, height) && elapsedMs >= DxgiFirstFrameTimeoutMs;

    // ICE connectivity alone is not a usable video publication. The sender
    // must have supplied actual captured pixels to WebRTC before advertising it.
    public static bool MediaReady(bool transportConnected, int width, int height, long submittedFrames) =>
        transportConnected && HasDesktopFrame(width, height) && submittedFrames > 0;

    public static bool ShouldRefreshIce(long? installedExpiry, long? offeredExpiry, long nowMs) =>
        installedExpiry.HasValue && offeredExpiry.HasValue &&
        installedExpiry.Value <= nowMs + 60_000 &&
        offeredExpiry.Value > installedExpiry.Value + 60_000;

    public static bool ConnectionHealthy(bool connected, bool failed, long disconnectedAt, long nowMs) =>
        !failed && (connected || (disconnectedAt > 0 && nowMs - disconnectedAt < DisconnectGraceMs));

    public static int FrameRate(int requested) => Math.Clamp(requested, 30, 60);
    public static int Width(int requested) => requested <= 0 ? 3840 : Math.Clamp(requested, 960, 3840);
}
