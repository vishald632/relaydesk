using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

namespace RelayDesk.Viewer;

internal sealed class NativeMedia : IDisposable
{
    private nint _handle;
    private readonly object _gate = new();
    private readonly List<TurnTlsBridge> _tlsBridges=[];
    public NativeMedia(nint window, JsonElement ice, bool relayOnly, bool softwareOnly)
    {
        try {
            var prepared=TurnTlsBridge.PrepareIce(ice,_tlsBridges);
            var error=new StringBuilder(2048);
            _handle=Create(window,JsonSerializer.Serialize(new { iceServers=prepared,relayOnly,softwareOnly }),error,error.Capacity);
            if(_handle==0)throw new InvalidOperationException(error.ToString());
        } catch {foreach(var bridge in _tlsBridges)bridge.Dispose();throw;}
    }
    public async Task<string> AnswerAsync(string offer,CancellationToken cancellationToken)
    {
        await Task.Run(()=> { lock(_gate) { ObjectDisposedException.ThrowIf(_handle==0,this);var error=new StringBuilder(2048);if(Offer(_handle,offer,error,error.Capacity)!=0)throw new InvalidOperationException("Video negotiation failed: "+error); } },cancellationToken);
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(cancellationToken); timeout.CancelAfter(TimeSpan.FromSeconds(15));
        while(true)
        {
            timeout.Token.ThrowIfCancellationRequested();
            var status=Status(true);
            if(status.TryGetProperty("sdp",out var sdp))return sdp.GetString()!;
            if(status.GetProperty("state").GetInt32()>=4)throw new InvalidOperationException("Native WebRTC failed during negotiation.");
            await Task.Delay(100,timeout.Token);
        }
    }
    public JsonElement Status(bool includeSdp=false)
    {
        lock(_gate)
        {
            ObjectDisposedException.ThrowIf(_handle==0,this);
            var buffer=new StringBuilder(131072);
            if(Poll(_handle,includeSdp?1:0,buffer,buffer.Capacity)!=0)throw new InvalidOperationException("Cannot read native media state.");
            using var doc=JsonDocument.Parse(buffer.ToString());
            var data=doc.RootElement.EnumerateObject().ToDictionary(p=>p.Name,p=>(object?)p.Value.Clone());
            data["turnTlsConnections"]=_tlsBridges.Sum(b=>b.ActiveConnections);
            data["turnTlsError"]=_tlsBridges.Select(b=>b.Error).FirstOrDefault(e=>e is not null);
            return JsonSerializer.SerializeToElement(data);
        }
    }
    public void RequestKeyframe(){lock(_gate)if(_handle!=0)Keyframe(_handle);}
    public void SetBitrate(uint bitrate){lock(_gate)if(_handle!=0)Bitrate(_handle,bitrate);}
    public void Dispose(){lock(_gate){try{if(_handle!=0){Destroy(_handle);_handle=0;}}finally{foreach(var bridge in _tlsBridges)bridge.Dispose();_tlsBridges.Clear();}}}
    private const string Library="RelayDesk.Viewer.Media.dll";
    [DllImport(Library,EntryPoint="rdv_create",CallingConvention=CallingConvention.Cdecl,CharSet=CharSet.Ansi)]
    private static extern nint Create(nint window,[MarshalAs(UnmanagedType.LPUTF8Str)]string settings,StringBuilder error,int capacity);
    [DllImport(Library,EntryPoint="rdv_offer",CallingConvention=CallingConvention.Cdecl,CharSet=CharSet.Ansi)]
    private static extern int Offer(nint handle,[MarshalAs(UnmanagedType.LPUTF8Str)]string offer,StringBuilder error,int capacity);
    [DllImport(Library,EntryPoint="rdv_status",CallingConvention=CallingConvention.Cdecl,CharSet=CharSet.Ansi)]
    private static extern int Poll(nint handle,int includeSdp,StringBuilder buffer,int capacity);
    [DllImport(Library,EntryPoint="rdv_keyframe",CallingConvention=CallingConvention.Cdecl)]private static extern void Keyframe(nint handle);
    [DllImport(Library,EntryPoint="rdv_bitrate",CallingConvention=CallingConvention.Cdecl)]private static extern void Bitrate(nint handle,uint bitrate);
    [DllImport(Library,EntryPoint="rdv_destroy",CallingConvention=CallingConvention.Cdecl)]private static extern void Destroy(nint handle);
}
