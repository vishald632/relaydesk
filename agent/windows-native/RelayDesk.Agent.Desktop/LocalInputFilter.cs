using System.ComponentModel;
using System.Runtime.InteropServices;

namespace RelayDesk.Agent.Desktop;

// Hooks run on a dedicated message pump, never on the network or encoder thread.
// Filter physical input only: injected technician input must remain usable.
internal sealed class LocalInputFilter
{
    internal static readonly LocalInputFilter Instance = new();
    private readonly TaskCompletionSource _ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly HookProc _keyboard;
    private readonly HookProc _mouse;
    private long _blockedUntil;
    private volatile bool _privacyActive;
    public event Action? EmergencyRelease;

    private LocalInputFilter()
    {
        _keyboard = KeyboardHook;
        _mouse = MouseHook;
        var thread = new Thread(Run) { IsBackground = true, Name = "RelayDesk local input filter" };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    public Task Ready => _ready.Task;
    public void Block(int seconds) => Interlocked.Exchange(ref _blockedUntil, Environment.TickCount64 + seconds * 1000L);
    public void Restore() => Interlocked.Exchange(ref _blockedUntil, 0);
    public void WatchPrivacy(bool active) => _privacyActive = active;
    internal bool Blocking => Environment.TickCount64 < Interlocked.Read(ref _blockedUntil);

    private void Run()
    {
        IntPtr keyboard = IntPtr.Zero, mouse = IntPtr.Zero;
        try
        {
            keyboard = SetWindowsHookEx(13, _keyboard, GetModuleHandle(null), 0);
            if (keyboard == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not install the local keyboard filter.");
            mouse = SetWindowsHookEx(14, _mouse, GetModuleHandle(null), 0);
            if (mouse == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not install the local mouse filter.");
            _ready.TrySetResult();
            Application.Run();
        }
        catch (Exception error) { _ready.TrySetException(error); }
        finally
        {
            Restore();
            if (keyboard != IntPtr.Zero) UnhookWindowsHookEx(keyboard);
            if (mouse != IntPtr.Zero) UnhookWindowsHookEx(mouse);
        }
    }

    private IntPtr KeyboardHook(int code, IntPtr message, IntPtr data)
    {
        if (code >= 0)
        {
            var item = Marshal.PtrToStructure<KeyboardData>(data);
            if (ConsentDialog.Active && (item.Flags & 0x10) != 0 && (item.Flags & 0x80) == 0) return (IntPtr)1;
            if ((item.Flags & 0x10) == 0)
            {
                // A physical Escape always releases both protections. Remote Escape passes through.
                if (item.Key == 0x1B && (Blocking || _privacyActive))
                {
                    Restore();
                    _privacyActive = false;
                    ThreadPool.QueueUserWorkItem(_ => EmergencyRelease?.Invoke());
                }
                else if (Blocking) return (IntPtr)1;
            }
        }
        return CallNextHookEx(IntPtr.Zero, code, message, data);
    }

    private IntPtr MouseHook(int code, IntPtr message, IntPtr data)
    {
        if (code >= 0)
        {
            var injected = (Marshal.PtrToStructure<MouseData>(data).Flags & 1) != 0;
            var buttonUp = message == (IntPtr)0x202 || message == (IntPtr)0x205 || message == (IntPtr)0x208 || message == (IntPtr)0x20C;
            if (ConsentDialog.Active && injected && !buttonUp) return (IntPtr)1;
            if (Blocking && !injected) return (IntPtr)1;
        }
        return CallNextHookEx(IntPtr.Zero, code, message, data);
    }

    private delegate IntPtr HookProc(int code, IntPtr message, IntPtr data);
    [StructLayout(LayoutKind.Sequential)] private struct KeyboardData { public uint Key, ScanCode, Flags, Time; public UIntPtr ExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] private struct MouseData { public int X, Y; public uint MouseDataValue, Flags, Time; public UIntPtr ExtraInfo; }
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetWindowsHookEx(int id, HookProc callback, IntPtr module, uint thread);
    [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string? name);
}
