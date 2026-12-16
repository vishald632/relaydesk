using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;

namespace RelayDesk.Viewer;

internal sealed class LiveInputChannel(Uri server,string path,string authorization,Action<string> failed,Action<object> timing) : IDisposable
{
    private readonly ClientWebSocket _socket=new();
    private readonly CancellationTokenSource _lifetime=new();
    private readonly Channel<(object Value,long At)> _queue=Channel.CreateBounded<(object Value,long At)>(new BoundedChannelOptions(128){SingleReader=true});
    private readonly TaskCompletionSource _ready=new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly System.Collections.Concurrent.ConcurrentDictionary<long,long> _pending=new();
    private readonly SemaphoreSlim _sending=new(1,1);
    private readonly SemaphoreSlim _accepted=new(1,1);
    private Task? _run;
    private long _sequence;
    private bool _stopped;
    public async Task<JsonElement> SendAsync(object payload,CancellationToken token)
    {
        if(_stopped)throw new IOException("Live input stopped. Reconnect.");
        _run??=RunAsync();
        await _ready.Task.WaitAsync(TimeSpan.FromSeconds(2),token);
        if(!_queue.Writer.TryWrite((payload,Environment.TickCount64))){Stop("Input queue full. Reconnect.");throw new IOException("Input queue full.");}
        return JsonSerializer.SerializeToElement(new {status="buffered",live=true});
    }
    private async Task RunAsync()
    {
        try{
            _socket.Options.SetRequestHeader("Authorization",authorization);
            var endpoint=new UriBuilder(new Uri(server,path)){Scheme=server.Scheme=="https"?"wss":"ws"};
            using var connect=CancellationTokenSource.CreateLinkedTokenSource(_lifetime.Token);connect.CancelAfter(2000);
            await _socket.ConnectAsync(endpoint.Uri,connect.Token);
            var send=SendLoopAsync();var receive=ReceiveLoopAsync();var heartbeat=HeartbeatAsync();
            await Task.WhenAny(send,receive,heartbeat);_lifetime.Cancel();
            await Task.WhenAll(send,receive,heartbeat);
        }catch(Exception error){_ready.TrySetException(error);if(!_stopped)Stop("Live input disconnected. Reconnect and acquire control.");}
    }
    private async Task SendLoopAsync()
    {
        while(await _queue.Reader.WaitToReadAsync(_lifetime.Token)){
            var deadline=Environment.TickCount64+500;
            await _accepted.WaitAsync(_lifetime.Token);
            if(Environment.TickCount64>deadline)throw new TimeoutException("Input fell behind.");
            var events=new List<object>();while(events.Count<32&&_queue.Reader.TryRead(out var value)){if(Environment.TickCount64-value.At>500)throw new TimeoutException("Stale queued input.");events.Add(value.Value);}
            var sequence=Interlocked.Increment(ref _sequence);_pending[sequence]=Environment.TickCount64;
            await SendFrameAsync(new {type="input.batch",sequence,events});
        }
    }
    private async Task ReceiveLoopAsync()
    {
        var buffer=new byte[16384];
        while(!_lifetime.IsCancellationRequested){
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(_lifetime.Token);timeout.CancelAfter(3000);
            var received=await _socket.ReceiveAsync(buffer.AsMemory(),timeout.Token);
            if(received.MessageType==WebSocketMessageType.Close||!received.EndOfMessage)throw new IOException("Input connection closed.");
            using var document=JsonDocument.Parse(buffer.AsMemory(0,received.Count));var message=document.RootElement;var type=message.GetProperty("type").GetString();
            if(type=="input.ready"){_ready.TrySetResult();continue;}
            if(type=="input.accepted"){if(_accepted.CurrentCount==0)_accepted.Release();continue;}
            if(type=="input.error")throw new IOException("Input authority changed.");
            if(_pending.Any(p=>Environment.TickCount64-p.Value>1500))throw new TimeoutException("Input acknowledgements stopped.");
            if(type=="input.result"){
                if(!message.GetProperty("ok").GetBoolean())throw new IOException("Input execution failed.");
                if(_pending.TryRemove(message.GetProperty("sequence").GetInt64(),out var at))timing(new {stage="live_input",roundTripMs=Environment.TickCount64-at,executionMs=message.GetProperty("executionMs").GetDouble()});
            }
        }
    }
    private async Task HeartbeatAsync(){while(!_lifetime.IsCancellationRequested){await SendFrameAsync(new {type="input.ping"});await Task.Delay(1000,_lifetime.Token);}}
    private async Task SendFrameAsync(object value){await _sending.WaitAsync(_lifetime.Token);try{await _socket.SendAsync(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(value)).AsMemory(),WebSocketMessageType.Text,true,_lifetime.Token);}finally{_sending.Release();}}
    private void Stop(string message){if(_stopped)return;_stopped=true;_lifetime.Cancel();_queue.Writer.TryComplete();_socket.Abort();failed(message);}
    public void Dispose(){_stopped=true;_lifetime.Cancel();_queue.Writer.TryComplete();_socket.Abort();}
}
