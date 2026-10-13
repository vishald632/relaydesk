namespace RelayDesk.Agent.Core;

public interface IAgentTransport : IDisposable, IAsyncDisposable
{
    Task<HeartbeatResponse?> HeartbeatAsync(HeartbeatRequest request, CancellationToken cancellationToken);
    Task<CommandList?> GetCommandsAsync(CancellationToken cancellationToken);
    Task PostResultAsync(CommandResultRequest request, CancellationToken cancellationToken);
    Task UploadFrameAsync(byte[] jpeg, string monitorId, CancellationToken cancellationToken);
    Task<NativeRealtimeState?> GetNativeRealtimeStateAsync(NativeRealtimeStateRequest request, CancellationToken cancellationToken);
    Task<NativeRealtimePublishResponse?> PublishNativeRealtimeAsync(NativeRealtimePublishRequest request, CancellationToken cancellationToken);
    Task PostNativeRealtimeStatusAsync(NativeRealtimeStatusRequest request, CancellationToken cancellationToken);
    Task<UpdateManifest?> GetUpdateManifestAsync(string currentVersion, CancellationToken cancellationToken);
    Task ReportUpdateStateAsync(string attemptId, string status, string message, CancellationToken cancellationToken);
}

public enum AgentTransportMode
{
    HttpsPolling,
    WebRtc,
}
