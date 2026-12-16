using System.Runtime.InteropServices;
using System.Windows.Interop;

namespace RelayDesk.Viewer;

internal sealed class VideoHost : HwndHost
{
    public nint Window {get;private set;}
    public int VideoWidth {get;set;}
    public int VideoHeight {get;set;}
    public bool ControlEnabled {get;set;}
    public event Action<object,string>? Input;
    public event Action? ReleaseInput;
    private readonly HashSet<int> _keys=[];
    private readonly HashSet<string> _buttons=[];
    private double _x=.5,_y=.5;
    private char? _highSurrogate;
    protected override HandleRef BuildWindowCore(HandleRef parent)
    {
        Window=CreateWindowEx(0,"STATIC","",0x50000100,0,0,1,1,parent.Handle,0,0,0);
        if(Window==0)throw new System.ComponentModel.Win32Exception();
        return new HandleRef(this,Window);
    }
    protected override void DestroyWindowCore(HandleRef hwnd){DestroyWindow(hwnd.Handle);Window=0;}
    internal static (double X,double Y)? MapPoint(int x,int y,int cw,int ch,int vw,int vh,bool clamp)
    {
        if(cw<=0||ch<=0||vw<=0||vh<=0)return null;
        var scale=Math.Min(cw/(double)vw,ch/(double)vh);var width=vw*scale;var height=vh*scale;
        double px=(x-(cw-width)/2)/width,py=(y-(ch-height)/2)/height;
        if(!clamp&&(px<0||px>1||py<0||py>1))return null;
        return(Math.Clamp(px,0,1),Math.Clamp(py,0,1));
    }
    private void Emit(object payload,string kind="event"){if(ControlEnabled)Input?.Invoke(payload,kind);}
    public void ReleaseHeld()
    {
        foreach(var key in _keys.ToArray()){var name=KeyName(key);if(name is not null)Emit(new {action="key-state",key=name,pressed=false});}
        foreach(var button in _buttons.ToArray())Emit(new {action="up",button,x=_x,y=_y},"position");
        _keys.Clear();_buttons.Clear();_highSurrogate=null;ReleaseCapture();ReleaseInput?.Invoke();
    }
    private static string? KeyName(int key)=>key switch {
        8=>"BACKSPACE",9=>"TAB",13=>"ENTER",16=>"SHIFT",17=>"CTRL",18=>"ALT",27=>"ESC",32=>"SPACE",33=>"PAGEUP",34=>"PAGEDOWN",35=>"END",36=>"HOME",37=>"LEFT",38=>"UP",39=>"RIGHT",40=>"DOWN",45=>"INSERT",46=>"DELETE",91 or 92=>"WIN",
        >=112 and <=123=>"F"+(key-111),>=48 and <=57 or >=65 and <=90=>((char)key).ToString(),_=>null};
    protected override nint WndProc(nint hwnd,int msg,nint wp,nint lp,ref bool handled)
    {
        if(msg==0x84){handled=true;return 1;} // HTCLIENT: STATIC must receive pointer messages.
        if(msg==0x20){SetCursor(LoadCursor(0,32512));handled=true;return 1;}
        if(msg==0x87){handled=true;return 0x0004|0x0002;}
        if(msg==0x8 || msg==0x215){ReleaseHeld();return 0;}
        if(!ControlEnabled)return base.WndProc(hwnd,msg,wp,lp,ref handled);
        if(msg is >=0x200 and <=0x209)
        {
            GetClientRect(hwnd,out var rect);int x=(short)((long)lp&65535),y=(short)(((long)lp>>16)&65535);
            var point=MapPoint(x,y,rect.Right,rect.Bottom,VideoWidth,VideoHeight,_buttons.Count>0);
            if(point is null)return 0;
            (_x,_y)=point.Value;
            if(msg==0x200)Emit(new{action="move",x=_x,y=_y},"move");
            else {
                bool down=msg is 0x201 or 0x203 or 0x204 or 0x206 or 0x207 or 0x209;
                bool up=msg is 0x202 or 0x205 or 0x208;
                string button=msg is 0x204 or 0x205 or 0x206?"right":msg is 0x207 or 0x208 or 0x209?"middle":"left";
                if(down){SetFocus(hwnd);SetCapture(hwnd);_buttons.Add(button);Emit(new{action="down",button,x=_x,y=_y},"position");}
                if(up){_buttons.Remove(button);Emit(new{action="up",button,x=_x,y=_y},"position");if(_buttons.Count==0)ReleaseCapture();}
            }
            handled=true;return 0;
        }
        if(msg is 0x20A or 0x20E){int delta=(short)(((long)wp>>16)&65535);Emit(new{action="wheel",deltaX=msg==0x20E?delta:0,deltaY=msg==0x20A?delta:0});handled=true;return 0;}
        if(msg is 0x100 or 0x104 or 0x101 or 0x105)
        {
            int key=(int)wp;bool down=msg is 0x100 or 0x104;
            bool shortcut=_keys.Contains(17)||_keys.Contains(18)||_keys.Contains(91)||_keys.Contains(92);
            // Printable typing uses WM_CHAR (local keyboard layout/IME). Shortcuts use key states.
            bool printable=key is >=48 and <=90 or >=186 and <=226 || key==32;
            var name=KeyName(key);
            if(name is not null && (!printable || shortcut || _keys.Contains(key)))
            {
                if(down){_keys.Add(key);Emit(new{action="key-state",key=name,pressed=true});}
                else if(_keys.Remove(key))Emit(new{action="key-state",key=name,pressed=false});
            }
            handled=true;return 0;
        }
        if(msg==0x102){
            char c=(char)wp;
            if(char.IsHighSurrogate(c))_highSurrogate=c;
            else {
                string? text=char.IsLowSurrogate(c)?(_highSurrogate is {} high?new string(new[]{high,c}):null):c.ToString();
                _highSurrogate=null;
                if(text is not null && c>=32 && !_keys.Contains(17)&&!_keys.Contains(18)&&!_keys.Contains(91)&&!_keys.Contains(92))Emit(new{action="type",text});
            }
            handled=true;return 0;
        }
        return base.WndProc(hwnd,msg,wp,lp,ref handled);
    }
    [StructLayout(LayoutKind.Sequential)]private struct Rect{public int Left,Top,Right,Bottom;}
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)]private static extern nint CreateWindowEx(int ex,string cls,string text,int style,int x,int y,int w,int h,nint parent,nint menu,nint instance,nint param);
    [DllImport("user32.dll")]private static extern bool DestroyWindow(nint hwnd);
    [DllImport("user32.dll")]private static extern bool GetClientRect(nint hwnd,out Rect rect);
    [DllImport("user32.dll")]private static extern nint SetFocus(nint hwnd);
    [DllImport("user32.dll")]private static extern nint SetCapture(nint hwnd);
    [DllImport("user32.dll")]private static extern bool ReleaseCapture();
    [DllImport("user32.dll")]private static extern nint LoadCursor(nint instance,nint name);
    [DllImport("user32.dll")]private static extern nint SetCursor(nint cursor);
}
