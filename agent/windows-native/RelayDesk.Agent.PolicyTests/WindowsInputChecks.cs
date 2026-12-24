using System.Drawing;
using System.Runtime.InteropServices;
using RelayDesk.Agent.Core;
using RelayDesk.Agent.Desktop;

internal static class WindowsInputChecks
{
    internal static void Run()
    {
        var checks = 0;
        void Check(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
            checks++;
        }
        Check(Marshal.SizeOf<WindowsInput.Packet>() == (IntPtr.Size == 8 ? 40 : 28), "Wrong INPUT layout");
        Check(Marshal.OffsetOf<WindowsInput.Packet>("Data").ToInt32() == IntPtr.Size, "Misaligned INPUT union");

        var calls = new List<WindowsInput.Packet[]>();
        uint? nextCount = null;
        var input = new WindowsInput(batch =>
        {
            calls.Add(batch);
            var count = nextCount ?? (uint)batch.Length;
            nextCount = null;
            return (count, 5);
        });
        var screen = new Rectangle(-1920, -200, 3840, 1280);
        void Pointer(string action, string source = "a", string button = "left") =>
            input.Pointer(screen, -1920, 1079, button, action, source);
        LiveInputOutcome Apply(Action action) =>
            LiveInputExecution.Apply(false, () => true, false, action, () => input.Release("a"));

        Pointer("click");
        Check(calls.Count == 1 && calls[0].Select(p => p.Data.Mouse.Flags).SequenceEqual(new uint[]{0xC001,2,4}), "Click must move and click atomically");
        var pos = calls[0][0].Data.Mouse;
        Check(pos.X * screen.Width / 65536 == 0 && pos.Y * screen.Height / 65536 == 1279, "Offset display mapped to the wrong pixel");
        Pointer("double-click", button:"right");
        Check(calls.Last().Select(p => p.Data.Mouse.Flags).SequenceEqual(new uint[]{0xC001,8,16,8,16}), "Double click was split");
        input.Wheel(5000, -120, "a");
        Check((int)calls[^2][0].Data.Mouse.Value == -120 && calls[^1][0].Data.Mouse.Value == 2400, "Wheel direction or bound changed");
        calls.Clear();
        Pointer("down", "b", "middle");
        Pointer("move");Pointer("up");input.Wheel(0,100,"a");input.Release("a");
        Check(calls.Count == 1, "Another channel changed the drag");
        input.Release("b");
        Check(calls.Count == 2 && calls.Last()[0].Data.Mouse.Flags == 64, "Drag did not release");
        calls.Clear();
        input.SetKeyState("CTRL",true,"a");input.SetKeyState("CTRL",true,"b");
        input.Release("a");
        Check(calls.Count == 1, "A shared modifier released early");
        input.SendKey("CTRL+C");
        Check(calls.Last().Length == 2 && calls.Last().All(p => p.Data.Keyboard.Key == 'C'), "Shortcut released another channel's Ctrl");
        input.Release("b");
        Check(calls.Count == 3 && calls.Last()[0].Data.Keyboard.Flags == 2, "Final modifier release was lost");
        input.SetKeyState("LEFT",true,"a");input.Release("a");
        Check(calls[^2][0].Data.Keyboard.Flags == 1 && calls[^1][0].Data.Keyboard.Flags == 3, "Extended key lost its flag");
        input.TypeText("+{}é😀");
        Check(calls.Last().Length == 12 && calls.Last().All(p => p.Type == 1 && p.Data.Keyboard.Key == 0), "Unicode text was parsed as shortcuts");

        foreach (var op in new Action[]{()=>Pointer("move"),()=>Pointer("click"),()=>input.Wheel(0,120,"a"),
            ()=>input.SetKeyState("A",true,"a"),()=>input.SendKey("CTRL+C"),()=>input.TypeText("sample")})
        {
            calls.Clear();nextCount=0;
            var result=Apply(op);
            Check(!result.Applied && result.Code=="INPUT_OS_BLOCKED" && result.WindowsError==5, "Windows refusal reported as success");
            Check(calls.Count==1, "Rejected input was replayed or tracked as held");
        }
        calls.Clear();nextCount=2;
        Check(!Apply(()=>Pointer("click")).Applied && calls.Count==2 && calls.Last().Single().Data.Mouse.Flags==4, "Partial click did not balance the button");
        calls.Clear();nextCount=3;
        Check(!Apply(()=>input.SendKey("CTRL+V")).Applied && calls.Count==2 && calls.Last().Single().Data.Keyboard.Key==0x11 &&
            calls.Last()[0].Data.Keyboard.Flags==2, "Partial shortcut must release only its accepted modifier");
        calls.Clear();nextCount=3;
        Check(!Apply(()=>input.TypeText("abc")).Applied && calls.Count==2 && calls.Last().Single().Data.Keyboard.Scan=='b' &&
            calls.Last()[0].Data.Keyboard.Flags==6, "Partial text replayed");
        calls.Clear();
        input.SetKeyState("SHIFT",true,"b");nextCount=0;
        Check(!Apply(()=>Pointer("click")).Applied && calls.Count==2, "A rejected input disturbed another viewer");
        input.Release("b");Check(calls.Count==3, "Shared viewer lost key ownership");
        calls.Clear();
        Check(Apply(()=>Pointer("click")).Applied && calls.Count==1, "Fresh manual input could not resume");
        Console.WriteLine($"Windows input adapter passed {checks} assertions with simulated Windows acceptance and rejection.");
    }
}
