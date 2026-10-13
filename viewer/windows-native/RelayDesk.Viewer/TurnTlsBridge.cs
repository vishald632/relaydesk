using System.IO;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;

namespace RelayDesk.Viewer;

// libnice 0.1.23 does not implement RFC TURN/TLS. Keep its TURN framing and
// authentication, but carry the byte stream through the platform TLS stack.
// The listener is loopback-only, short-lived and bound to this viewer session.
internal sealed class TurnTlsBridge : IDisposable
{
    private readonly TcpListener _listener=new(IPAddress.Loopback,0);
    private readonly CancellationTokenSource _stop=new();
    private readonly Task _accept;
    private readonly string _host;
    private readonly int _port;
    private int _disposed,_active;
    private string? _error;
    public string LocalUrl {get;}
    public int ActiveConnections=>Volatile.Read(ref _active);
    public string? Error=>Volatile.Read(ref _error);

    internal static (string Host,int Port) ParseEndpoint(string url)
    {
        if(!url.StartsWith("turns:",StringComparison.OrdinalIgnoreCase)||url.StartsWith("turns://",StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Expected a TURN/TLS URL.");
        if(!Uri.TryCreate("turns://"+url[6..],UriKind.Absolute,out var uri)||string.IsNullOrEmpty(uri.Host)||
           uri.UserInfo.Length!=0||uri.Fragment.Length!=0||uri.AbsolutePath is not ("" or "/")||
           uri.Query is not ("" or "?transport=tcp")||Uri.CheckHostName(uri.DnsSafeHost)==UriHostNameType.Unknown)
            throw new ArgumentException("Invalid TURN/TLS endpoint.");
        int port=uri.Port<0?5349:uri.Port;
        if(port<1||port>65535)throw new ArgumentException("Invalid TURN/TLS port.");
        return(uri.DnsSafeHost,port);
    }
    public TurnTlsBridge(string url)
    {
        (_host,_port)=ParseEndpoint(url);
        _listener.Start(16);
        LocalUrl=$"turn:127.0.0.1:{((IPEndPoint)_listener.LocalEndpoint).Port}?transport=tcp";
        _accept=AcceptAsync(_stop.Token);
    }
    internal static JsonElement PrepareIce(JsonElement ice,List<TurnTlsBridge> bridges)
    {
        var servers=new List<object>();var byEndpoint=new Dictionary<(string,int),TurnTlsBridge>();int count=0;
        foreach(var item in ice.EnumerateArray()) {
            var value=item.GetProperty("urls");
            var urls=value.ValueKind==JsonValueKind.String?new[]{value.GetString()!}:value.EnumerateArray().Select(x=>x.GetString()!).ToArray();
            var mapped=new List<string>();
            foreach(var url in urls) {
                if(string.IsNullOrEmpty(url)||++count>32)throw new InvalidDataException("Invalid ICE server list.");
                if(url.StartsWith("turns:",StringComparison.OrdinalIgnoreCase)) {
                    var endpoint=ParseEndpoint(url);
                    if(!byEndpoint.TryGetValue(endpoint,out var bridge)) {
                        if(bridges.Count>=8)throw new InvalidDataException("Too many TURN/TLS endpoints.");
                        bridge=new TurnTlsBridge(url);bridges.Add(bridge);byEndpoint.Add(endpoint,bridge);
                    }
                    mapped.Add(bridge.LocalUrl);
                } else mapped.Add(url);
            }
            servers.Add(new{urls=mapped,username=item.TryGetProperty("username",out var u)?u.GetString()??"":"",credential=item.TryGetProperty("credential",out var c)?c.GetString()??"":""});
        }
        return JsonSerializer.SerializeToElement(servers);
    }
    private async Task AcceptAsync(CancellationToken token)
    {
        var sessions=new List<Task>();
        try {
            while(!token.IsCancellationRequested) {
                var client=await _listener.AcceptTcpClientAsync(token);
                sessions.RemoveAll(x=>x.IsCompleted);
                if(sessions.Count>=16){client.Dispose();continue;}
                sessions.Add(ForwardAsync(client,token));
            }
        } catch(OperationCanceledException)when(token.IsCancellationRequested){}
          catch(SocketException)when(token.IsCancellationRequested){}
          catch(ObjectDisposedException)when(token.IsCancellationRequested){}
        finally {await Task.WhenAll(sessions);}
    }
    private async Task ForwardAsync(TcpClient incoming,CancellationToken token)
    {
        using(incoming)
        using(var remote=new TcpClient{NoDelay=true})
        using(var connection=CancellationTokenSource.CreateLinkedTokenSource(token))
        using(var closeSockets=connection.Token.Register(()=>{incoming.Dispose();remote.Dispose();})) {
            bool active=false;
            try {
                incoming.NoDelay=true;connection.CancelAfter(TimeSpan.FromSeconds(10));
                await remote.ConnectAsync(_host,_port,connection.Token);
                using var tls=new SslStream(remote.GetStream(),false);
                await tls.AuthenticateAsClientAsync(new SslClientAuthenticationOptions {
                    TargetHost=_host,EnabledSslProtocols=SslProtocols.None,
                    CertificateRevocationCheckMode=X509RevocationMode.Online
                    // Default certificate chain and hostname validation; no override callback.
                },connection.Token);
                connection.CancelAfter(Timeout.InfiniteTimeSpan);
                active=true;Interlocked.Increment(ref _active);Volatile.Write(ref _error,null);
                var local=incoming.GetStream();
                var outbound=local.CopyToAsync(tls,32768,connection.Token);
                var inbound=tls.CopyToAsync(local,32768,connection.Token);
                try {await Task.WhenAny(outbound,inbound);}
                finally {
                    connection.Cancel();
                    try{await Task.WhenAll(outbound,inbound);}catch(OperationCanceledException){}catch(IOException){}catch(ObjectDisposedException){}
                }
            } catch(AuthenticationException){Volatile.Write(ref _error,"TURN/TLS certificate validation or negotiation failed.");}
              catch(OperationCanceledException)when(token.IsCancellationRequested){}
              catch(Exception)when(token.IsCancellationRequested){}
              catch(OperationCanceledException){Volatile.Write(ref _error,"TURN/TLS connection timed out.");}
              catch(Exception error){Volatile.Write(ref _error,"TURN/TLS connection could not be established ("+error.GetType().Name+").");}
            finally{if(active)Interlocked.Decrement(ref _active);}
        }
    }
    public void Dispose()
    {
        if(Interlocked.Exchange(ref _disposed,1)!=0)return;
        _stop.Cancel();_listener.Stop();
        try{_accept.GetAwaiter().GetResult();}finally{_stop.Dispose();}
    }
}
