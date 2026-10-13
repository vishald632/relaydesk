using System.IO;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using RelayDesk.Viewer;

internal static class TurnTlsTests
{
    internal static async Task RunAsync()
    {
        if(TurnTlsBridge.ParseEndpoint("turns:turn.example:443?transport=tcp")!=("turn.example",443)||
           TurnTlsBridge.ParseEndpoint("turns:turn.example")!=("turn.example",5349))throw new Exception("TURN/TLS URL parsing failed.");
        foreach(var url in new[]{"turn:turn.example:443","turns:user@turn.example:443","turns:turn.example/path","turns:turn.example?transport=udp","turns:turn.example#fragment","turns://turn.example","turns:turn.example:0"}) {
            bool rejected=false;try{TurnTlsBridge.ParseEndpoint(url);}catch(ArgumentException){rejected=true;}
            if(!rejected)throw new Exception("Unsafe TURN/TLS URL accepted.");
        }
        if(Environment.GetEnvironmentVariable("RELAYDESK_CI_TLS_TEST")!="1") {
            Console.WriteLine("TURN/TLS URL checks passed. Certificate/transport integration runs only on a disposable CI runner.");return;
        }
        if(Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true"||Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted")
            throw new InvalidOperationException("TLS certificate integration tests require a disposable GitHub-hosted runner.");
        // Only enabled on the disposable CI runner. The temporary trust anchor
        // is unique to this process and is removed even when a test fails.
        using var key=RSA.Create(2048);
        var request=new CertificateRequest("CN=RelayDesk CI "+Guid.NewGuid().ToString("N"),key,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(true,false,0,true));
        request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature|X509KeyUsageFlags.KeyCertSign,true));
        var names=new SubjectAlternativeNameBuilder();names.AddDnsName("localhost");request.CertificateExtensions.Add(names.Build());
        using var generated=request.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-5),DateTimeOffset.UtcNow.AddHours(1));
        // Windows SChannel cannot serve TLS with CreateSelfSigned's ephemeral
        // key. Import to the user key provider; do not persist after disposal.
        using var certificate=X509CertificateLoader.LoadPkcs12(generated.Export(X509ContentType.Pfx),null,X509KeyStorageFlags.UserKeySet);
        using var trustAnchor=X509CertificateLoader.LoadCertificate(certificate.RawData);
        Console.WriteLine("TLS: reject an untrusted certificate.");
        await RoundTripAsync(certificate,"localhost",false);
        // CurrentUser Root can display an interactive security dialog. This
        // administrative test runs only on the disposable hosted CI machine.
        using var roots=new X509Store(StoreName.Root,StoreLocation.LocalMachine);roots.Open(OpenFlags.ReadWrite);
        try {
            roots.Add(trustAnchor);
            Console.WriteLine("TLS: round trip through a trusted localhost endpoint.");
            await RoundTripAsync(certificate,"localhost",true);
            Console.WriteLine("TLS: reject a trusted certificate with the wrong hostname.");
            await RoundTripAsync(certificate,"127.0.0.1",false);
        } finally {roots.Remove(trustAnchor);}
        Console.WriteLine("TURN/TLS passthrough, untrusted-certificate rejection, hostname rejection and cleanup passed.");
    }
    private static async Task RoundTripAsync(X509Certificate2 certificate,string hostname,bool expected)
    {
        using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();
        int port=((IPEndPoint)listener.LocalEndpoint).Port;
        var server=EchoAsync(listener,certificate,deadline.Token);
        try {
            using var bridge=new TurnTlsBridge($"turns:{hostname}:{port}?transport=tcp");
            var local=new Uri("turn://"+bridge.LocalUrl[5..]);
            using var client=new TcpClient();await client.ConnectAsync(IPAddress.Loopback,local.Port,deadline.Token);
            byte[] message="RelayDesk TURN framing bytes"u8.ToArray();
            var stream=client.GetStream();await stream.WriteAsync(message,deadline.Token);
            var response=new byte[message.Length];bool received=false;
            try{await stream.ReadExactlyAsync(response,deadline.Token);received=true;}catch(IOException){}
            if(expected) {
                if(!received||!response.SequenceEqual(message))throw new Exception("Trusted TURN/TLS transport did not return identical data.");
            } else {
                if(received)throw new Exception("TURN/TLS accepted a certificate it must reject.");
                for(int i=0;i<100&&bridge.Error is null;i++)await Task.Delay(10,deadline.Token);
                if(bridge.Error is null||!bridge.Error.Contains("certificate"))throw new Exception("TLS rejection was not reported: "+bridge.Error+"; test server: "+server.Exception?.GetBaseException());
            }
        } finally {
            deadline.Cancel();listener.Stop();
            try{await server;}catch(OperationCanceledException){}catch(IOException){}catch(AuthenticationException){}catch(ObjectDisposedException){}
        }
    }
    private static async Task EchoAsync(TcpListener listener,X509Certificate2 certificate,CancellationToken token)
    {
        using var client=await listener.AcceptTcpClientAsync(token);
        using var cancel=token.Register(client.Dispose);
        using var tls=new SslStream(client.GetStream(),false);
        await tls.AuthenticateAsServerAsync(new SslServerAuthenticationOptions{ServerCertificate=certificate,ClientCertificateRequired=false},token);
        byte[] buffer=new byte[1024];int read;
        while((read=await tls.ReadAsync(buffer,token))>0)await tls.WriteAsync(buffer.AsMemory(0,read),token);
    }
}
