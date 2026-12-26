using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal static class NativeDesktop
{
    private static readonly WindowsInput Input = new();
    public static void ReleaseInjectedInput() => Input.Release(null);
    public static void ReleaseInjectedInput(string? channel) => Input.Release(channel);

    private static readonly object InputPauseGate = new();
    private static CancellationTokenSource? _inputPause;

    public static IReadOnlyList<MonitorDescriptor> EnumerateMonitors()
    {
        return Screen.AllScreens.Select((screen, index) => new MonitorDescriptor(
            $"display-{index}",
            screen.Primary ? "Primary display" : $"Display {index + 1}",
            screen.Primary,
            screen.Bounds.X,
            screen.Bounds.Y,
            screen.Bounds.Width,
            screen.Bounds.Height)).ToArray();
    }

    public static byte[] CaptureJpeg(string monitorId, int maxWidth, int quality)
    {
        var screen = ResolveScreen(monitorId);
        using var source = new Bitmap(screen.Bounds.Width, screen.Bounds.Height, PixelFormat.Format24bppRgb);
        using (var graphics = Graphics.FromImage(source))
            graphics.CopyFromScreen(screen.Bounds.Location, Point.Empty, screen.Bounds.Size, CopyPixelOperation.SourceCopy);

        Bitmap output = source;
        var ownsOutput = false;
        if (maxWidth > 0 && source.Width > maxWidth)
        {
            var targetHeight = Math.Max(1, (int)Math.Round(source.Height * (double)maxWidth / source.Width));
            output = new Bitmap(maxWidth, targetHeight, PixelFormat.Format24bppRgb);
            ownsOutput = true;
            using var graphics = Graphics.FromImage(output);
            graphics.CompositingQuality = System.Drawing.Drawing2D.CompositingQuality.HighSpeed;
            graphics.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
            graphics.DrawImage(source, 0, 0, maxWidth, targetHeight);
        }

        try
        {
            using var stream = new MemoryStream();
            var encoder = ImageCodecInfo.GetImageEncoders().First(item => item.MimeType == "image/jpeg");
            using var parameters = new EncoderParameters(1);
            parameters.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, Math.Clamp(quality, 35, 92));
            output.Save(stream, encoder, parameters);
            return stream.ToArray();
        }
        finally
        {
            if (ownsOutput) output.Dispose();
        }
    }

    public static void Click(string monitorId, double xRatio, double yRatio, bool rightButton) => Pointer(monitorId, xRatio, yRatio, rightButton ? "right" : "left", "click");

    public static void Pointer(string monitorId, double xRatio, double yRatio, string button, string action, string channel = "")
    {
        var screen = ResolveScreen(monitorId);
        var x = screen.Bounds.Left + (int)Math.Round((screen.Bounds.Width - 1) * Math.Clamp(xRatio, 0, 1));
        var y = screen.Bounds.Top + (int)Math.Round((screen.Bounds.Height - 1) * Math.Clamp(yRatio, 0, 1));
        Input.Pointer(SystemInformation.VirtualScreen, x, y, button, action, channel);
    }

    public static void Wheel(int deltaX, int deltaY, string channel = "") => Input.Wheel(deltaX, deltaY, channel);
    public static void TypeText(string text) => Input.TypeText(text);
    public static void SendKey(string key) => Input.SendKey(key.ToUpperInvariant());
    public static void SetKeyState(string key, bool pressed, string channel = "") => Input.SetKeyState(key, pressed, channel);

    public static async Task PauseLocalInputAsync(int seconds, CancellationToken cancellationToken)
    {
        await LocalInputFilter.Instance.Ready.WaitAsync(cancellationToken);
        cancellationToken.ThrowIfCancellationRequested();
        var duration = Math.Clamp(seconds, 5, 30);
        CancellationTokenSource source;
        lock (InputPauseGate)
        {
            _inputPause?.Cancel();
            source = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            LocalInputFilter.Instance.Block(duration);
            _inputPause = source;
        }
        _ = RestoreLocalInputAfterDelayAsync(source, duration);
    }

    public static void RestoreLocalInput()
    {
        CancellationTokenSource? source;
        lock (InputPauseGate)
        {
            source = _inputPause;
            source?.Cancel();
            _inputPause = null;
            LocalInputFilter.Instance.Restore();
        }
    }

    private static async Task RestoreLocalInputAfterDelayAsync(CancellationTokenSource source, int seconds)
    {
        try { await Task.Delay(TimeSpan.FromSeconds(seconds), source.Token); }
        catch (OperationCanceledException) { }
        finally
        {
            lock (InputPauseGate)
            {
                if (ReferenceEquals(_inputPause, source))
                {
                    _inputPause = null;
                    LocalInputFilter.Instance.Restore();
                }
            }
            source.Dispose();
        }
    }

    internal static IntPtr ResolveMonitorHandle(string monitorId)
    {
        var screen = ResolveScreen(monitorId);
        var match = IntPtr.Zero;
        _ = EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr monitor, IntPtr deviceContext, in NativeRectangle rectangle, IntPtr data) =>
        {
            if (rectangle.Left == screen.Bounds.Left && rectangle.Top == screen.Bounds.Top &&
                rectangle.Right - rectangle.Left == screen.Bounds.Width && rectangle.Bottom - rectangle.Top == screen.Bounds.Height)
            {
                match = monitor;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        if (match == IntPtr.Zero) throw new InvalidOperationException("Windows could not resolve the selected monitor for GPU capture.");
        return match;
    }

    private static Screen ResolveScreen(string monitorId)
    {
        var digits = new string(monitorId.Where(char.IsDigit).ToArray());
        var index = int.TryParse(digits, out var parsed) ? parsed : 0;
        var screens = Screen.AllScreens;
        if (screens.Length == 0) throw new InvalidOperationException("Windows did not report an interactive display.");
        return screens[Math.Clamp(index, 0, screens.Length - 1)];
    }

    [DllImport("user32.dll")]
    private static extern bool EnumDisplayMonitors(IntPtr deviceContext, IntPtr clippingRectangle, MonitorEnumProc callback, IntPtr data);

    private delegate bool MonitorEnumProc(IntPtr monitor, IntPtr deviceContext, in NativeRectangle rectangle, IntPtr data);

    [StructLayout(LayoutKind.Sequential)]
    private readonly struct NativeRectangle
    {
        public readonly int Left;
        public readonly int Top;
        public readonly int Right;
        public readonly int Bottom;
    }
}
