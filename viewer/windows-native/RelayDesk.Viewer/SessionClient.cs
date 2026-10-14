using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace RelayDesk.Viewer;

internal sealed class ApiFailure(HttpStatusCode status,string message,SfuFailureInfo? sfu=null) : Exception(message)
{
    public HttpStatusCode Status { get; }=status;
    public SfuFailureInfo? Sfu {get;}=sfu;
}
internal sealed class SessionClient : IDisposable
{
    private readonly HttpClient _http;
    private LiveInputChannel? _liveInput;
    public event Action<string>? InputFailure;
    private readonly Stopwatch _clock=Stopwatch.StartNew();
    private readonly List<object> _timings=[];
    public string DeviceId {get;private set;}="";
    public string ViewerId {get;private set;}="";
    public long Generation {get;private set;}
    public bool ViewOnly {get;private set;}
    public bool HasControl {get;private set;}
    public JsonElement Device {get;private set;}
    public long LastActivity {get;set;}=Environment.TickCount64;
    public string DevicePath=>"/api/admin/devices/"+Uri.EscapeDataString(DeviceId);
    public SessionClient(Uri server,HttpMessageHandler? handler=null)
    {
        _http=new HttpClient(handler??new HttpClientHandler {AllowAutoRedirect=false,UseCookies=false}){BaseAddress=server,Timeout=TimeSpan.FromSeconds(20),MaxResponseContentBufferSize=2*1024*1024};
        _http.DefaultRequestHeaders.UserAgent.ParseAdd("RelayDesk-Native-Viewer/0.1.2");
    }
    private void Record(object entry){lock(_timings){if(_timings.Count<500)_timings.Add(entry);}}
    public void Mark(string stage)=>Record(new {stage,elapsedMs=_clock.ElapsedMilliseconds});
    public void RecordDescription(string stage,string sdp)=>Record(new {stage,elapsedMs=_clock.ElapsedMilliseconds,summary=SdpSummary.Create(sdp)});
    public async Task<JsonElement> CallAsync(string path,object? body,CancellationToken token)
    {
        using var request=new HttpRequestMessage(body is null?HttpMethod.Get:HttpMethod.Post,path);
        if(body is not null)request.Content=JsonContent.Create(body);
        if(Environment.TickCount64-LastActivity<30000)request.Headers.Add("x-relaydesk-user-active","1");
        var watch=Stopwatch.StartNew();
        int? status=null;string outcome="invalid_response";SfuFailureInfo? sfu=null;
        Dictionary<string,double>? serverTiming=null;
        try {
            using var response=await _http.SendAsync(request,token);
            status=(int)response.StatusCode;
            serverTiming=SafeServerTiming(response);
            var content=await response.Content.ReadAsStringAsync(token);
            if(!response.IsSuccessStatusCode) {
                outcome="http_error";
                string message=$"RelayDesk returned HTTP {status}.";
                try {
                    using var problem=JsonDocument.Parse(content);
                    if(problem.RootElement.ValueKind==JsonValueKind.Object) {
                        if(problem.RootElement.TryGetProperty("error",out var error)&&error.ValueKind==JsonValueKind.String)message=error.GetString()??message;
                        sfu=SfuFailureInfo.Parse(problem.RootElement);
                    }
                }catch(JsonException){}
                throw new ApiFailure(response.StatusCode,message,sfu);
            }
            if(content.Length>2*1024*1024)throw new InvalidDataException("RelayDesk response exceeded the size limit.");
            using var document=JsonDocument.Parse(content);
            outcome="ok";return document.RootElement.Clone();
        }
        catch(OperationCanceledException){outcome=token.IsCancellationRequested?"cancelled":"timeout";throw;}
        catch(HttpRequestException){outcome="transport_error";throw;}
        finally {
            // Never record request/response bodies, arbitrary headers or exception text.
            // Paths for commands contain IDs; use a fixed name instead of those IDs.
            var stage=path.Contains("/commands/",StringComparison.Ordinal)?"command-result":path.Split('/').Last().Split('?')[0];
            Record(new {stage,elapsedMs=_clock.ElapsedMilliseconds,requestMs=watch.ElapsedMilliseconds,status,outcome,sfu,serverTiming});
        }
    }
    private static Dictionary<string,double> SafeServerTiming(HttpResponseMessage response)
    {
        var result=new Dictionary<string,double>();
        if(!response.Headers.TryGetValues("server-timing",out var values))return result;
        foreach(var item in values.SelectMany(value=>value.Split(','))) {
            var fields=item.Trim().Split(';');var name=fields[0];
            if(name is not ("worker_total" or "db_read" or "db_write" or "sfu_session_create" or "sfu_track_create" or "sfu_answer" or "sfu_other"))continue;
            var duration=fields.Skip(1).Select(field=>field.Trim()).FirstOrDefault(field=>field.StartsWith("dur=",StringComparison.Ordinal));
            if(duration is not null&&double.TryParse(duration[4..],System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out var ms)&&double.IsFinite(ms)&&ms>=0&&ms<600000)result[name]=ms;
        }
        return result;
    }
    public async Task RedeemAsync(string ticket,CancellationToken token)
    {
        var result=await CallAsync("/api/native/launch/redeem",new {ticket},token);
        _http.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("RelayDesk-Launch",result.GetProperty("sessionToken").GetString());
        DeviceId=result.GetProperty("deviceId").GetString()!;
        ViewOnly=result.TryGetProperty("viewOnly",out var readOnly)&&readOnly.GetBoolean();
        Mark("authorized");
    }
    public async Task<JsonElement> BootstrapAsync(CancellationToken token)
    {
        var bootstrapTask=CallAsync(DevicePath+"/viewer-bootstrap",null,token);
        var iceTask=CallAsync("/api/admin/realtime/ice",null,token);
        await Task.WhenAll(bootstrapTask,iceTask);
        Device=bootstrapTask.Result.GetProperty("device").Clone();
        Mark("bootstrap_ready");return iceTask.Result.GetProperty("iceServers").Clone();
    }
    public async Task StartAsync(CancellationToken token,int fps,int maxWidth)
    {
        ViewerId="native_"+Guid.NewGuid().ToString("N");
        var monitor=Device.TryGetProperty("selectedMonitorId",out var selected)?selected.GetString():"display-0";
        var state=await CallAsync(DevicePath+"/realtime/start",new {viewerId=ViewerId,viewOnly=ViewOnly,monitorId=monitor,fps,maxWidth},token);
        Generation=state.GetProperty("generation").GetInt64();UpdateControl(state);Mark("start_accepted");
    }
    public void UpdateControl(JsonElement state)
    {
        if(state.TryGetProperty("control",out var control))HasControl=!ViewOnly && control.GetProperty("isController").GetBoolean();
    }
    public async Task<JsonElement> SubscribeAsync(CancellationToken token)
    {
        var watch=Stopwatch.StartNew();
        while(watch.Elapsed<TimeSpan.FromSeconds(45))
        {
            var state=await CallAsync(DevicePath+"/realtime/state?startup=1",null,token);
            if(state.GetProperty("localPaused").GetBoolean())throw new InvalidOperationException("Remote support is paused on the computer.");
            if(state.TryGetProperty("lastError",out var error)&&error.ValueKind==JsonValueKind.String)throw new InvalidOperationException(error.GetString());
            UpdateControl(state);
            if(state.GetProperty("publisherReady").GetBoolean())
            {
                Generation=state.GetProperty("generation").GetInt64();
                var subscription=await CallAsync(DevicePath+"/realtime/subscribe",new {viewerId=ViewerId},token);
                Mark("subscribed");return subscription;
            }
            await Task.Delay(400,token);
        }
        throw new TimeoutException("The agent did not publish video within 45 seconds. Check the device's Auto HD health.");
    }
    public Task<JsonElement> CommandAsync(string type,object payload,CancellationToken token)
    {
        if(type=="input" && Device.TryGetProperty("agentVersion",out var reported) && Version.TryParse(reported.GetString(),out var version) && version>=new Version(2,6,12)){
            if(!HasControl||ViewOnly)throw new InvalidOperationException("Acquire control first.");
            _liveInput??=new LiveInputChannel(_http.BaseAddress!,DevicePath+"/input-socket",_http.DefaultRequestHeaders.Authorization!.ToString(),message=>{HasControl=false;InputFailure?.Invoke(message);},Record);
            return _liveInput.SendAsync(payload,token);
        }
        return CallAsync(DevicePath+"/commands",new {type,payload},token);
    }
    public async Task<JsonElement> ConfirmedCommandAsync(string type,object payload,CancellationToken token)
    {
        using var deadline=CancellationTokenSource.CreateLinkedTokenSource(token);deadline.CancelAfter(TimeSpan.FromSeconds(12));
        try {
            var queued=await CommandAsync(type,payload,deadline.Token);
            string id=queued.GetProperty("commandId").GetString()!;
            for(int i=0;i<20;i++) {
                await Task.Delay(500,deadline.Token);
                var status=await CallAsync("/api/admin/commands/"+Uri.EscapeDataString(id),null,deadline.Token);
                var state=status.GetProperty("status").GetString();
                if(state is "completed" or "approved")return status;
                if(state is "failed" or "expired" or "denied")throw new InvalidOperationException(type+" was not completed. Check the agent diagnostic log.");
            }
        } catch(OperationCanceledException)when(!token.IsCancellationRequested){}
        throw new TimeoutException(type+" is still pending. Its state is not confirmed.");
    }
    public async Task<JsonElement> KeepAliveAsync(CancellationToken token)
    {
        var state=await CallAsync(DevicePath+"/realtime/keepalive",new {viewerId=ViewerId,generation=Generation},token);UpdateControl(state);return state;
    }
    public async Task StopAsync(bool endSession)
    {
        HasControl=false;_liveInput?.Dispose();_liveInput=null;
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(8));
        try
        {
            if(ViewerId!="")await CallAsync(DevicePath+"/realtime/stop",new {viewerId=ViewerId},timeout.Token);
        }
        catch(Exception){Mark("stop_not_confirmed_agent_lease_will_expire");}
        ViewerId="";
        if(endSession && DeviceId!="")try{await CallAsync("/api/native/session/close",new {},timeout.Token);}catch(Exception){Mark("session_close_not_confirmed");}
    }
    public void SaveDiagnostics(string path,JsonElement? media)
    {
        File.WriteAllText(path,DiagnosticsJson(media));
    }
    internal string DiagnosticsJson(JsonElement? media)
    {
        object[] timings;lock(_timings)timings=_timings.ToArray();
        return JsonSerializer.Serialize(new {viewerVersion="0.1.2",generatedAt=DateTimeOffset.UtcNow,stages=timings,media},new JsonSerializerOptions{WriteIndented=true});
    }
    public void Dispose(){_liveInput?.Dispose();_http.Dispose();}
}
