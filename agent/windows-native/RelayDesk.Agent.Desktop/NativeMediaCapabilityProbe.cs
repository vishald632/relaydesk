using System.Runtime.InteropServices;
using RelayDesk.Agent.Core;
using Windows.Graphics.Capture;

namespace RelayDesk.Agent.Desktop;

internal sealed record NativeMediaCapabilities(
    bool DxgiDesktopDuplication,
    bool WindowsGraphicsCapture,
    bool HardwareH264Encoder,
    string CaptureDetail,
    string EncoderDetail)
{
    public bool Ready => NativePublisherPolicy.CaptureReady(DxgiDesktopDuplication, WindowsGraphicsCapture);
}

internal static partial class NativeMediaCapabilityProbe
{
    private const int MfVersion = 0x00020070;
    private const int MftEnumFlagHardware = 0x00000004;
    private static readonly Guid VideoEncoderCategory = new("F79EAC7D-E545-4387-BDEE-D647D7BDE42A");
    private static readonly Guid MediaTypeVideo = new("73646976-0000-0010-8000-00AA00389B71");
    private static readonly Guid VideoFormatH264 = new("34363248-0000-0010-8000-00AA00389B71");

    public static NativeMediaCapabilities Detect()
    {
        var dxgi = OperatingSystem.IsWindowsVersionAtLeast(6, 2) && Screen.AllScreens.Length > 0;
        var capture = OperatingSystem.IsWindowsVersionAtLeast(10, 0, 19041) && GraphicsCaptureSession.IsSupported();
        var encoder = HasHardwareH264Encoder(out var encoderDetail);
        return new NativeMediaCapabilities(
            dxgi,
            capture,
            encoder,
            dxgi
                ? "DXGI Desktop Duplication is primary; Windows.Graphics.Capture is the fallback"
                : capture ? "Windows.Graphics.Capture fallback is supported" : "No native desktop capture backend is available",
            encoderDetail);
    }

    private static bool HasHardwareH264Encoder(out string detail)
    {
        if (!OperatingSystem.IsWindows())
        {
            detail = "Media Foundation requires Windows";
            return false;
        }

        var startup = MFStartup(MfVersion, 0);
        if (startup < 0)
        {
            detail = $"Media Foundation startup failed: 0x{startup:X8}";
            return false;
        }

        IntPtr activations = IntPtr.Zero;
        try
        {
            var output = new MftRegisterTypeInfo { MajorType = MediaTypeVideo, Subtype = VideoFormatH264 };
            var result = MFTEnumEx(VideoEncoderCategory, MftEnumFlagHardware, IntPtr.Zero, ref output, out activations, out var count);
            if (result < 0)
            {
                detail = $"Hardware encoder enumeration failed: 0x{result:X8}";
                return false;
            }

            for (var index = 0; index < count; index++)
            {
                var activation = Marshal.ReadIntPtr(activations, index * IntPtr.Size);
                if (activation != IntPtr.Zero) Marshal.Release(activation);
            }
            detail = count > 0 ? $"{count} hardware H.264 encoder(s) available" : "No hardware H.264 encoder is available";
            return count > 0;
        }
        finally
        {
            if (activations != IntPtr.Zero) Marshal.FreeCoTaskMem(activations);
            _ = MFShutdown();
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MftRegisterTypeInfo
    {
        public Guid MajorType;
        public Guid Subtype;
    }

    [LibraryImport("mfplat.dll")]
    private static partial int MFStartup(int version, int flags);

    [LibraryImport("mfplat.dll")]
    private static partial int MFShutdown();

    [LibraryImport("mfplat.dll")]
    private static partial int MFTEnumEx(
        in Guid category,
        int flags,
        IntPtr inputType,
        ref MftRegisterTypeInfo outputType,
        out IntPtr activations,
        out int count);
}
