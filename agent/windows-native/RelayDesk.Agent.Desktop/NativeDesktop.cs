using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal static class NativeDesktop
{
    private const uint MouseLeftDown = 0x0002;
    private const uint MouseLeftUp = 0x0004;
    private const uint MouseRightDown = 0x0008;
    private const uint MouseRightUp = 0x0010;
    private const uint MouseMiddleDown = 0x0020;
    private const uint MouseMiddleUp = 0x0040;
    private const uint MouseWheel = 0x0800;
    private const uint MouseHorizontalWheel = 0x01000;
    private const uint KeyUp = 0x0002;
    private static readonly object InjectedInputGate = new();
    private static readonly Dictionary<byte, (uint Flags, HashSet<string> Owners)> HeldKeys = new();
    private static readonly Dictionary<uint, string> HeldMouseUps = new();
    public static void ReleaseInjectedInput() => ReleaseInjectedInput(null);

    public static void ReleaseInjectedInput(string? channel)
    {
        lock (InjectedInputGate)
        {
            foreach (var (key, held) in HeldKeys.ToArray())
            {
                if (channel is not null && (!held.Owners.Remove(channel) || held.Owners.Count > 0)) continue;
                keybd_event(key, 0, KeyUp | held.Flags, UIntPtr.Zero);
                HeldKeys.Remove(key);
            }
            foreach (var (up, owner) in HeldMouseUps.ToArray())
            {
                if (channel is not null && owner != channel) continue;
                mouse_event(up, 0, 0, 0, UIntPtr.Zero);
                HeldMouseUps.Remove(up);
            }
        }
    }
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
        var (down, up) = button.ToLowerInvariant() switch
        {
            "right" => (MouseRightDown, MouseRightUp),
            "middle" => (MouseMiddleDown, MouseMiddleUp),
            _ => (MouseLeftDown, MouseLeftUp),
        };
        lock (InjectedInputGate)
        {
            // All remote users share the Windows cursor. Keep an in-progress
            // drag with the input source that pressed the button.
            if (HeldMouseUps.Values.Any(owner => owner != channel)) return;
            if (action == "up" && !HeldMouseUps.ContainsKey(up)) return;
            if (!SetCursorPos(x, y)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            if (action is "down" or "click" or "double-click")
            {
                mouse_event(down, 0, 0, 0, UIntPtr.Zero);
                HeldMouseUps[up] = channel;
            }
            if (action is "up" or "click" or "double-click")
            {
                mouse_event(up, 0, 0, 0, UIntPtr.Zero);
                HeldMouseUps.Remove(up);
            }
            if (action == "double-click")
            {
                Thread.Sleep(Math.Min(80, SystemInformation.DoubleClickTime / 3));
                mouse_event(down, 0, 0, 0, UIntPtr.Zero);
                mouse_event(up, 0, 0, 0, UIntPtr.Zero);
            }
        }
    }

    public static void Wheel(int deltaX, int deltaY, string channel = "")
    {
        lock (InjectedInputGate)
        {
            if (HeldMouseUps.Values.Any(owner => owner != channel)) return;
            if (deltaY != 0) mouse_event(MouseWheel, 0, 0, unchecked((uint)Math.Clamp(deltaY, -2400, 2400)), UIntPtr.Zero);
            if (deltaX != 0) mouse_event(MouseHorizontalWheel, 0, 0, unchecked((uint)Math.Clamp(deltaX, -2400, 2400)), UIntPtr.Zero);
        }
    }

    public static void TypeText(string text) => SendKeys.SendWait(EscapeSendKeys(text[..Math.Min(text.Length, 2_000)]));

    public static void SendKey(string key)
    {
        var sequence = key.ToUpperInvariant() switch
        {
            "ENTER" => "{ENTER}",
            "TAB" => "{TAB}",
            "ESC" => "{ESC}",
            "BACKSPACE" => "{BACKSPACE}",
            "DELETE" => "{DELETE}",
            "INSERT" => "{INSERT}",
            "HOME" => "{HOME}",
            "END" => "{END}",
            "PAGEUP" => "{PGUP}",
            "PAGEDOWN" => "{PGDN}",
            "UP" => "{UP}",
            "DOWN" => "{DOWN}",
            "LEFT" => "{LEFT}",
            "RIGHT" => "{RIGHT}",
            "SPACE" => " ",
            "CTRL+C" => "^c",
            "CTRL+V" => "^v",
            "CTRL+A" => "^a",
            "CTRL+X" => "^x",
            "ALT+TAB" => "%{TAB}",
            "WIN" => "^{ESC}",
            var value when value.Length == 1 && char.IsLetterOrDigit(value[0]) => value,
            var value when value.StartsWith('F') && int.TryParse(value[1..], out var function) && function is >= 1 and <= 12 => $"{{{value}}}",
            _ => throw new InvalidOperationException("The requested keyboard command is not supported."),
        };
        SendKeys.SendWait(sequence);
    }

    public static void SetKeyState(string key, bool pressed, string channel = "")
    {
        var virtualKey = key.ToUpperInvariant() switch
        {
            "OEM_1" => 0xBA,"OEM_PLUS" => 0xBB,"OEM_COMMA" => 0xBC,"OEM_MINUS" => 0xBD,"OEM_PERIOD" => 0xBE,"OEM_2" => 0xBF,"OEM_3" => 0xC0,"OEM_4" => 0xDB,"OEM_5" => 0xDC,"OEM_6" => 0xDD,"OEM_7" => 0xDE,
            "CTRL" => 0x11,
            "ALT" => 0x12,
            "SHIFT" => 0x10,
            "WIN" => 0x5B,
            "ENTER" => 0x0D,
            "TAB" => 0x09,
            "ESC" => 0x1B,
            "BACKSPACE" => 0x08,
            "DELETE" => 0x2E,
            "INSERT" => 0x2D,
            "HOME" => 0x24,
            "END" => 0x23,
            "PAGEUP" => 0x21,
            "PAGEDOWN" => 0x22,
            "SPACE" => 0x20,
            var functionKey when functionKey.StartsWith("F") && int.TryParse(functionKey[1..], out var number) && number >= 1 && number <= 12 => 0x70 + number - 1,
            "UP" => 0x26,
            "DOWN" => 0x28,
            "LEFT" => 0x25,
            "RIGHT" => 0x27,
            var value when value.Length == 1 && char.IsLetterOrDigit(value[0]) => value[0],
            _ => 0,
        };
        if (virtualKey == 0) throw new InvalidOperationException("The requested key state is not supported.");
        var extended = key.ToUpperInvariant() is "WIN" or "INSERT" or "DELETE" or "HOME" or "END" or "PAGEUP" or "PAGEDOWN" or "UP" or "DOWN" or "LEFT" or "RIGHT";
        lock (InjectedInputGate)
        {
            var code = (byte)virtualKey;
            if (pressed)
            {
                if (HeldKeys.TryGetValue(code, out var held))
                {
                    if (held.Owners.Add(channel)) return;
                }
                else
                {
                    HeldKeys[code] = (extended ? 1u : 0u, new HashSet<string> { channel });
                }
                keybd_event(code, 0, extended ? 1u : 0u, UIntPtr.Zero);
                return;
            }
            if (!HeldKeys.TryGetValue(code, out var previous) || !previous.Owners.Remove(channel) || previous.Owners.Count > 0) return;
            keybd_event(code, 0, KeyUp | previous.Flags, UIntPtr.Zero);
            HeldKeys.Remove(code);
        }
    }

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

    private static string EscapeSendKeys(string text)
    {
        const string reserved = "+^%~(){}[]";
        return string.Concat(text.Select(character => reserved.Contains(character) ? $"{{{character}}}" : character.ToString()));
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll")]
    private static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extraInfo);

    [DllImport("user32.dll")]
    private static extern void keybd_event(byte virtualKey, byte scanCode, uint flags, UIntPtr extraInfo);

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
