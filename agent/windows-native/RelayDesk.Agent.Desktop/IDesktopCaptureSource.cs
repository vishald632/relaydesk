using Microsoft.MixedReality.WebRTC;

namespace RelayDesk.Agent.Desktop;

internal interface IDesktopCaptureSource : IDisposable
{
    string BackendName { get; }
    int Width { get; }
    int Height { get; }
    long CapturedFrames { get; }
    string? FailureDetail { get; }
    void Start(string monitorId, int targetFps, int maxWidth);
    void Suspend();
    void UpdateProfile(int targetFps, int maxWidth);
    void CompleteFrameRequest(in FrameRequest request);
}
