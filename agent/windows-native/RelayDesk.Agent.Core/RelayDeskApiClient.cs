using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace RelayDesk.Agent.Core;

public sealed class RelayDeskApiClient : IAgentTransport
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly HttpClient _httpClient;
    private readonly string _agentId;
    private string _secret;
    public void RotateCredential(string secret) => Interlocked.Exchange(ref _secret, secret);

    public RelayDeskApiClient(AgentConfig config, HttpMessageHandler? handler = null)
    {
        config.Validate();
        _agentId = config.AgentId;
        _secret = config.Secret;
        _httpClient = handler is null ? new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) : new HttpClient(handler, true);
        _httpClient.BaseAddress = new Uri(config.ServerUrl, UriKind.Absolute);
        _httpClient.Timeout = TimeSpan.FromSeconds(20);

        _httpClient.DefaultRequestHeaders.UserAgent.ParseAdd("RelayDesk-Native-Agent/2.6.20");
    }

    public Task<HeartbeatResponse?> HeartbeatAsync(HeartbeatRequest request, CancellationToken cancellationToken) =>
        SendJsonAsync<HeartbeatRequest, HeartbeatResponse>(HttpMethod.Post, "/api/agent/heartbeat", request, cancellationToken);

    public Task<CommandList?> GetCommandsAsync(CancellationToken cancellationToken) =>
        SendAsync<CommandList>(HttpMethod.Get, "/api/agent/commands", null, cancellationToken);

    public async Task PostResultAsync(CommandResultRequest request, CancellationToken cancellationToken)
    {
        _ = await SendJsonAsync<CommandResultRequest, JsonElement>(HttpMethod.Post, "/api/agent/results", request, cancellationToken);
    }

    public async Task UploadFrameAsync(byte[] jpeg, string monitorId, CancellationToken cancellationToken)
    {
        var path = $"/api/agent/frame?agentId={Uri.EscapeDataString(_agentId)}&monitorId={Uri.EscapeDataString(monitorId)}";
        using var content = new ByteArrayContent(jpeg);
        content.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        content.Headers.Add("x-captured-at", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString());
        _ = await SendAsync<JsonElement>(HttpMethod.Post, path, content, cancellationToken, includeAgentId: false, expectBody: false);
    }

    public Task<NativeRealtimeState?> GetNativeRealtimeStateAsync(NativeRealtimeStateRequest request, CancellationToken cancellationToken) =>
        SendJsonAsync<NativeRealtimeStateRequest, NativeRealtimeState>(HttpMethod.Post, "/api/agent/realtime/state", request, cancellationToken);

    public Task<NativeRealtimePublishResponse?> PublishNativeRealtimeAsync(NativeRealtimePublishRequest request, CancellationToken cancellationToken) =>
        SendJsonAsync<NativeRealtimePublishRequest, NativeRealtimePublishResponse>(HttpMethod.Post, "/api/agent/realtime/publish", request, cancellationToken);

    public async Task PostNativeRealtimeStatusAsync(NativeRealtimeStatusRequest request, CancellationToken cancellationToken)
    {
        _ = await SendJsonAsync<NativeRealtimeStatusRequest, JsonElement>(HttpMethod.Post, "/api/agent/realtime/status", request, cancellationToken);
    }

    public Task<UpdateManifest?> GetUpdateManifestAsync(string currentVersion, CancellationToken cancellationToken) =>
        SendAsync<UpdateManifest>(
            HttpMethod.Get,
            $"/api/agent/native-update?currentVersion={Uri.EscapeDataString(currentVersion)}",
            null,
            cancellationToken);

    public async Task ReportUpdateStateAsync(string attemptId, string status, string message, CancellationToken cancellationToken)
    {
        _ = await SendJsonAsync<object, JsonElement>(HttpMethod.Post, "/api/agent/native-update/state", new { attemptId, status, message }, cancellationToken);
    }

    private Task<TResponse?> SendJsonAsync<TRequest, TResponse>(HttpMethod method, string path, TRequest body, CancellationToken cancellationToken)
    {
        var content = JsonContent.Create(body, options: JsonOptions);
        return SendAsync<TResponse>(method, path, content, cancellationToken);
    }

    private async Task<T?> SendAsync<T>(
        HttpMethod method,
        string path,
        HttpContent? content,
        CancellationToken cancellationToken,
        bool includeAgentId = true,
        bool expectBody = true)
    {
        var separator = path.Contains('?') ? '&' : '?';
        var requestPath = includeAgentId ? $"{path}{separator}agentId={Uri.EscapeDataString(_agentId)}" : path;
        using var request = new HttpRequestMessage(method, requestPath) { Content = content };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Volatile.Read(ref _secret));
        using var response = await _httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            var detail = response.ReasonPhrase ?? "RelayDesk request failed.";
            try
            {
                var problem = await response.Content.ReadFromJsonAsync<ApiProblem>(JsonOptions, cancellationToken);
                if (!string.IsNullOrWhiteSpace(problem?.Error)) detail = problem.Error;
            }
            catch (JsonException)
            {
                // Keep the HTTP status when the server did not return JSON.
            }

            throw new HttpRequestException(detail, null, response.StatusCode);
        }

        if (!expectBody || response.StatusCode == System.Net.HttpStatusCode.NoContent) return default;
        return await response.Content.ReadFromJsonAsync<T>(JsonOptions, cancellationToken);
    }

    public void Dispose() => _httpClient.Dispose();

    public ValueTask DisposeAsync()
    {
        Dispose();
        return ValueTask.CompletedTask;
    }

    private sealed record ApiProblem(string? Error);
}
