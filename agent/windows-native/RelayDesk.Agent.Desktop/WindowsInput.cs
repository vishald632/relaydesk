using System.ComponentModel;
using System.Drawing;
using System.Runtime.InteropServices;

namespace RelayDesk.Agent.Desktop;

// Windows has a single input stream. Submit related events together so another
// mouse move cannot land between positioning and the click. Never retry a batch.
internal sealed class WindowsInput
{
    private const uint MoveAbsolute = 0x8000 | 0x4000 | 0x0001; // virtual desktop
    private const uint KeyUp = 2, Unicode = 4;
    private readonly object _gate = new();
    private readonly Dictionary<ushort, (uint Flags, HashSet<string> Owners)> _keys = new();
    private readonly Dictionary<uint, string> _buttons = new();
    private readonly Func<Packet[], (uint Count, int Error)> _send;

    internal WindowsInput(Func<Packet[], (uint Count, int Error)>? send = null) => _send = send ?? Submit;

    // Match INPUT's native union alignment on both 32-bit and 64-bit Windows.
    [StructLayout(LayoutKind.Sequential)]
    internal struct Packet
    {
        internal uint Type;
        internal Payload Data;
    }
    [StructLayout(LayoutKind.Explicit)]
    internal struct Payload
    {
        [FieldOffset(0)] internal Mouse Mouse;
        [FieldOffset(0)] internal Keyboard Keyboard;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct Mouse
    {
        internal int X, Y;
        internal uint Value, Flags, Time;
        internal UIntPtr ExtraInfo;
    }
    [StructLayout(LayoutKind.Sequential)]
    internal struct Keyboard
    {
        internal ushort Key, Scan;
        internal uint Flags, Time;
        internal UIntPtr ExtraInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, [In] Packet[] input, int size);

    private static (uint, int) Submit(Packet[] events)
    {
        var count = SendInput((uint)events.Length, events, Marshal.SizeOf<Packet>());
        return (count, Marshal.GetLastPInvokeError());
    }

    private static Packet PointerEvent(uint flags, int x = 0, int y = 0, int value = 0) =>
        new() { Data = new() { Mouse = new() { Flags = flags, X = x, Y = y, Value = unchecked((uint)value) } } };

    private static Packet KeyEvent(ushort code, uint flags, ushort scan = 0) =>
        new() { Type = 1, Data = new() { Keyboard = new() { Key = code, Flags = flags, Scan = scan } } };

    private void Send(Packet[] events)
    {
        if (events.Length == 0) return;
        var (accepted, error) = _send(events);
        if (accepted == events.Length) return;
        // Only balance downs in an accepted prefix. A failed click or text
        // operation must never be replayed. A blocked cleanup is best effort.
        for (int i = (int)accepted - 1; i >= 0; --i)
        {
            var item = events[i];
            if (item.Type == 1)
            {
                var key = item.Data.Keyboard;
                if ((key.Flags & KeyUp) != 0 || _keys.ContainsKey(key.Key)) continue;
                if (!events.Skip(i + 1).Take((int)accepted - i - 1).Any(next =>
                    next.Type == 1 && next.Data.Keyboard.Key == key.Key &&
                    next.Data.Keyboard.Scan == key.Scan && (next.Data.Keyboard.Flags & KeyUp) != 0))
                    _send([KeyEvent(key.Key, key.Flags | KeyUp, key.Scan)]);
                // A text batch contains adjacent down/up pairs.
                if ((key.Flags & Unicode) != 0) break;
            }
            else if (i == accepted - 1 && item.Data.Mouse.Flags is 2 or 8 or 32)
                _send([PointerEvent(item.Data.Mouse.Flags << 1)]);
        }
        throw new Win32Exception(error, "Windows did not accept the complete input batch.");
    }

    internal void Release(string? channel)
    {
        lock (_gate)
        {
            foreach (var (key, held) in _keys.ToArray())
            {
                if (channel is not null && (!held.Owners.Remove(channel) || held.Owners.Count > 0)) continue;
                _keys.Remove(key);
                _send([KeyEvent(key, KeyUp | held.Flags)]);
            }
            foreach (var (up, owner) in _buttons.ToArray())
            {
                if (channel is not null && owner != channel) continue;
                _buttons.Remove(up);
                _send([PointerEvent(up)]);
            }
        }
    }

    private static int Coordinate(int pixel, int origin, int extent)
    {
        if (extent <= 0 || pixel < origin || pixel - origin >= extent)
            throw new InvalidOperationException("Display geometry changed during input.");
        return (int)(((pixel - origin) * 65536L + 32768L) / extent);
    }

    internal void Pointer(Rectangle desktop, int x, int y, string button, string action, string channel)
    {
        uint down = button switch { "right" => 8, "middle" => 32, _ => 2 };
        uint up = down << 1;
        lock (_gate)
        {
            if (_buttons.Values.Any(owner => owner != channel)) return;
            if (action == "up" && !_buttons.ContainsKey(up)) return;
            var move = PointerEvent(MoveAbsolute, Coordinate(x, desktop.Left, desktop.Width), Coordinate(y, desktop.Top, desktop.Height));
            Send(action switch
            {
                "move" => [move],
                "down" => [move, PointerEvent(down)],
                "up" => [move, PointerEvent(up)],
                "click" => [move, PointerEvent(down), PointerEvent(up)],
                "double-click" => [move, PointerEvent(down), PointerEvent(up), PointerEvent(down), PointerEvent(up)],
                _ => throw new InvalidOperationException("Unsupported mouse action.")
            });
            if (action == "down") _buttons[up] = channel;
            else if (action != "move") _buttons.Remove(up);
        }
    }

    internal void Wheel(int deltaX, int deltaY, string channel)
    {
        lock (_gate)
        {
            if (_buttons.Values.Any(owner => owner != channel)) return;
            if (deltaY != 0) Send([PointerEvent(0x0800, value: Math.Clamp(deltaY, -2400, 2400))]);
            if (deltaX != 0) Send([PointerEvent(0x1000, value: Math.Clamp(deltaX, -2400, 2400))]);
        }
    }

    internal void TypeText(string text)
    {
        var events = new Packet[Math.Min(text.Length, 2000) * 2];
        for (var i = 0; i < events.Length; i += 2)
        {
            events[i] = KeyEvent(0, Unicode, text[i / 2]);
            events[i + 1] = KeyEvent(0, Unicode | KeyUp, text[i / 2]);
        }
        lock (_gate) Send(events);
    }

    internal void SendKey(string key)
    {
        string[] names = key switch
        {
            "CTRL+C" or "CTRL+V" or "CTRL+A" or "CTRL+X" or "ALT+TAB" => key.Split('+'),
            _ => [key]
        };
        lock (_gate)
        {
            var keys = names.Select(ResolveKey).Where(k => !_keys.ContainsKey(k.Code)).ToArray();
            Send([.. keys.Select(k => KeyEvent(k.Code, k.Flags)),
                  .. keys.Reverse().Select(k => KeyEvent(k.Code, k.Flags | KeyUp))]);
        }
    }

    internal void SetKeyState(string key, bool pressed, string channel)
    {
        var (code, flags) = ResolveKey(key);
        lock (_gate)
        {
            if (pressed)
            {
                if (_keys.TryGetValue(code, out var held) && held.Owners.Add(channel)) return;
                Send([KeyEvent(code, flags)]);
                _keys.TryAdd(code, (flags, new HashSet<string> { channel }));
                return;
            }
            if (!_keys.TryGetValue(code, out var previous) || !previous.Owners.Contains(channel)) return;
            if (previous.Owners.Count > 1) { previous.Owners.Remove(channel); return; }
            Send([KeyEvent(code, KeyUp | previous.Flags)]);
            _keys.Remove(code);
        }
    }

    private static (ushort Code, uint Flags) ResolveKey(string key)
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
            var value when value.Length == 1 && char.IsAsciiLetterOrDigit(value[0]) => value[0],
            _ => 0,
        };
        if (virtualKey == 0) throw new InvalidOperationException("The requested key state is not supported.");
        var extended = key.ToUpperInvariant() is "WIN" or "INSERT" or "DELETE" or "HOME" or "END" or "PAGEUP" or "PAGEDOWN" or "UP" or "DOWN" or "LEFT" or "RIGHT";
        return ((ushort)virtualKey, extended ? 1u : 0u);
    }
}
