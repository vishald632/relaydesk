using System.Net;
using System.Net.Http;
using System.Text.Json;

namespace RelayDesk.Viewer;

internal sealed record SfuFailureInfo(string Operation,int Status,string Code,bool Retryable)
{
    public static SfuFailureInfo? Parse(JsonElement body)
    {
        if(!body.TryGetProperty("sfu",out var value)||value.ValueKind!=JsonValueKind.Object)return null;
        static string? Text(JsonElement value,string name)=>value.TryGetProperty(name,out var item)&&item.ValueKind==JsonValueKind.String?item.GetString():null;
        var operation=Text(value,"operation");
        if(operation is not ("sessions/new" or "tracks/new" or "renegotiate" or "tracks/close"))operation="unknown";
        var code=Text(value,"code");
        if(code is not ("invalid_session_description" or "session_error" or "decoding_error" or "invalid_params" or "payload_too_large" or "retryable_transient_error" or "temporarily_unavailable_error" or "transport_unavailable_error" or "backend_error" or "internal_error" or "close_track_error" or "request_timeout" or "network_error" or "invalid_response" or "http_error"))code="unknown";
        int status=value.TryGetProperty("status",out var statusValue)&&statusValue.ValueKind==JsonValueKind.Number&&statusValue.TryGetInt32(out var number)&&number>=0&&number<=599?number:0;
        bool transient=code is "retryable_transient_error" or "temporarily_unavailable_error" or "transport_unavailable_error" or "request_timeout" or "network_error"
            || (code=="session_error"&&status==410) || (code=="http_error"&&(status==429||status>=500));
        bool retryable=value.TryGetProperty("retryable",out var retry)&&retry.ValueKind==JsonValueKind.True&&transient&&status is not (401 or 403);
        return new(operation,status,code,retryable);
    }
}

internal static class StartupRecovery
{
    public const int MaxRetries=2;
    public static bool ShouldRetry(Exception error,int completedRetries,bool cancelled)
    {
        if(cancelled||completedRetries>=MaxRetries)return false;
        // Retry the startup as a new receiving session, never replay an answer or
        // a remote command. Rejected SDP, expired logins and permissions stop here.
        return error switch {
            ApiFailure failure=>failure.Status==HttpStatusCode.BadGateway&&failure.Sfu?.Retryable==true,
            HttpRequestException=>true,
            OperationCanceledException=>true, // HttpClient timeout, caller was not cancelled
            TimeoutException=>true,
            _=>false
        };
    }
}
