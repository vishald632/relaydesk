using System.Net;
using System.Net.Http;
using System.Text.Json;
using RelayDesk.Viewer;

internal static class SessionClientTests
{
    private static void Assert(bool value,string message){if(!value)throw new Exception(message);}
    private sealed class Handler(Func<HttpRequestMessage,HttpResponseMessage> respond):HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken token)=>Task.FromResult(respond(request));
    }
    public static async Task RunAsync()
    {
        var rejected=new {error="secret-response-error",sfu=new {operation="renegotiate",status=400,code="invalid_session_description",retryable=false},sdp="secret-response-sdp"};
        using var client=new SessionClient(new Uri("https://support.printnexas.com"),new Handler(_=>{
            var response=new HttpResponseMessage(HttpStatusCode.BadGateway){Content=new StringContent(JsonSerializer.Serialize(rejected))};
            response.Headers.TryAddWithoutValidation("server-timing","sfu_answer;dur=120.5, worker_total;dur=150, secret-header;dur=20, db_read;dur=NaN");
            return response;
        }));
        ApiFailure? failure=null;
        try{await client.CallAsync("/api/admin/devices/device-id/realtime/answer",new {ticket="secret-ticket",sdp="secret-request-sdp"},CancellationToken.None);}
        catch(ApiFailure ex){failure=ex;}
        Assert(failure is not null&&failure.Sfu?.Code=="invalid_session_description","SFU failure code lost");
        Assert(!StartupRecovery.ShouldRetry(failure!,0,false),"Rejected answer was retried");
        var report=client.DiagnosticsJson(null);
        Assert(!report.Contains("secret-",StringComparison.Ordinal),"Diagnostics leaked a body, exception message or arbitrary header");
        using(var doc=JsonDocument.Parse(report)) {
            var stage=doc.RootElement.GetProperty("stages")[0];
            Assert(stage.GetProperty("stage").GetString()=="answer"&&stage.GetProperty("status").GetInt32()==502,"Failed answer request was not recorded");
            Assert(stage.GetProperty("serverTiming").GetProperty("sfu_answer").GetDouble()==120.5,"Failed request server timing lost");
        }
        using var networkClient=new SessionClient(new Uri("https://support.printnexas.com"),new Handler(_=>throw new HttpRequestException("secret-network-error")));
        try{await networkClient.CallAsync("/api/admin/devices/device-id/realtime/subscribe",new {},CancellationToken.None);}catch(HttpRequestException){}
        Assert(networkClient.DiagnosticsJson(null).Contains("transport_error",StringComparison.Ordinal),"Network failure not recorded");
        Assert(!networkClient.DiagnosticsJson(null).Contains("secret-",StringComparison.Ordinal),"Network exception leaked");

        var transient=new ApiFailure(HttpStatusCode.BadGateway,"temporary",new("renegotiate",503,"retryable_transient_error",true));
        Assert(StartupRecovery.ShouldRetry(transient,0,false)&&StartupRecovery.ShouldRetry(transient,1,false),"Temporary startup failure did not get bounded recovery");
        Assert(!StartupRecovery.ShouldRetry(transient,2,false)&&!StartupRecovery.ShouldRetry(transient,0,true),"Retries ignored the limit or cancellation");
        Assert(!StartupRecovery.ShouldRetry(new ApiFailure(HttpStatusCode.Unauthorized,"expired"),0,false),"Expired login retried");
        Assert(!StartupRecovery.ShouldRetry(new ApiFailure(HttpStatusCode.BadGateway,"old generic server error"),0,false),"Unknown old server rejection retried blindly");
        Assert(StartupRecovery.ShouldRetry(new HttpRequestException(),0,false),"Transport failure not recoverable");
        using(var malformed=JsonDocument.Parse("{\"sfu\":{\"operation\":\"secret-path\",\"status\":\"secret-status\",\"code\":\"secret-code\",\"retryable\":true}}")) {
            var safe=SfuFailureInfo.Parse(malformed.RootElement);
            Assert(safe is {Operation:"unknown",Status:0,Code:"unknown",Retryable:false},"Malformed metadata was accepted or leaked");
        }
        const string sdp="v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 100\r\na=recvonly\r\na=setup:active\r\na=rtpmap:100 H264/90000\r\na=fmtp:100 profile-level-id=42e01f;packetization-mode=1\r\na=ice-ufrag:secret-username\r\na=ice-pwd:secret-password\r\na=fingerprint:sha-256 secret-fingerprint\r\na=candidate:1 1 udp 1 192.0.2.1 1234 typ relay\r\na=msid:secret-stream\r\na=ssrc-group:FID 42 43\r\n";
        var summary=JsonSerializer.Serialize(SdpSummary.Create(sdp));
        Assert(!summary.Contains("secret-",StringComparison.Ordinal)&&!summary.Contains("192.0.2.1",StringComparison.Ordinal),"SDP summary leaked private values");
        using(var doc=JsonDocument.Parse(summary)) {
            var root=doc.RootElement;
            Assert(root.GetProperty("h264Payloads")[0].GetInt32()==100&&root.GetProperty("profiles")[0].GetString()=="42e01f","Safe codec facts missing");
            Assert(root.GetProperty("setup")[0].GetString()=="active"&&root.GetProperty("relayCandidates").GetInt32()==1,"Safe transport facts missing");
            Assert(root.GetProperty("sourceGroups").GetInt32()==1&&root.GetProperty("streamAttributes").GetInt32()==1,"Source attributes not counted");
        }
        Console.WriteLine("Failed-request diagnostics, secret redaction, safe SDP summaries and bounded startup recovery policy passed.");
    }
}
