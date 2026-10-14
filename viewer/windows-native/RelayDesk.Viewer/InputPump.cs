namespace RelayDesk.Viewer;

// One compatibility HTTP input command is in flight; live input is batched. Motion is coalesced; key/button
// transitions remain ordered. An overflow stops control instead of replaying stale clicks.
internal sealed class InputPump(SessionClient session,Action<string> failed)
{
    private readonly Queue<(object Payload,string Kind,long At)> _events=[];
    private object? _move;
    private bool _running;
    public Task Drained {get;private set;}=Task.CompletedTask;
    public void Enqueue(object payload,string kind)
    {
        if(!session.HasControl)return;
        session.LastActivity=Environment.TickCount64;
        if(kind=="move")_move=payload;
        else {
            if(_events.Count>=128){_events.Clear();_move=null;failed("Input queue is full. Control has been paused; reconnect before continuing.");return;}
            // Coordinates on a down/up supersede motion. Wheel/keys need that
            // motion first so they target the intended remote pointer position.
            if(_move is not null && kind!="position")_events.Enqueue((_move,"move",Environment.TickCount64));
            _move=null;_events.Enqueue((payload,kind,Environment.TickCount64));
        }
        if(!_running)Drained=RunAsync();
    }
    public void Clear(){_events.Clear();_move=null;}
    private async Task RunAsync()
    {
        _running=true;
        try {
            while(_events.Count>0 || _move is not null)
            {
                if(_events.Count==0&&_move is not null)await Task.Delay(8);
                object payload;
                if(_events.TryDequeue(out var item)){
                    if(Environment.TickCount64-item.At>500)throw new TimeoutException("Remote input fell behind. Reconnect before sending more input.");
                    payload=item.Payload;
                } else {payload=_move!;_move=null;}
                using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(3));
                await session.CommandAsync("input",payload,timeout.Token);
            }
        }catch(Exception error){Clear();failed(error.Message);}
        finally{_running=false;}
    }
}
