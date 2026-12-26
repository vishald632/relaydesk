using System.Text.Json;

namespace RelayDesk.Agent.Core;

public sealed record AgentConfig
{
    public required string ServerUrl { get; init; }
    public required string AgentId { get; init; }
    public required string Secret { get; init; }
    public int PollIntervalMs { get; init; } = 900;
    public int HeartbeatIntervalMs { get; init; } = 10_000;
    public AgentCapabilities Capabilities { get; init; } = new();
    public AgentSafety Safety { get; init; } = new();

    public void Validate()
    {
        if (!Uri.TryCreate(ServerUrl, UriKind.Absolute, out var uri))
            throw new InvalidDataException("The RelayDesk server URL is invalid.");
        if (uri.Scheme != Uri.UriSchemeHttps && !uri.IsLoopback)
            throw new InvalidDataException("RelayDesk requires HTTPS except for local development.");
        if (string.IsNullOrWhiteSpace(AgentId) || string.IsNullOrWhiteSpace(Secret))
            throw new InvalidDataException("The configuration must contain an agent ID and secret.");
    }
}

public sealed record AgentCapabilities
{
    public bool ScreenView { get; init; } = true;
    public bool PointerAndKeyboard { get; init; } = true;
    public bool PrivacyScreenWithLocalApproval { get; init; } = true;
    public bool LocalInputPauseWithLocalApproval { get; init; } = true;
    public bool UnattendedPrivacyControls { get; init; } = false;
}

public sealed record AgentSafety
{
    public bool ShowConsole { get; init; } = true;
    public int PrivacyScreenMaximumSeconds { get; init; } = 300;
    public int LocalInputPauseMaximumSeconds { get; init; } = 30;
    public bool LocalApprovalRequired { get; init; } = true;
    public bool PreauthorizedAtInstallation { get; init; } = false;
}

public sealed record MonitorDescriptor(
    string Id,
    string Name,
    bool Primary,
    int X,
    int Y,
    int Width,
    int Height,
    double Scale = 1);

public sealed record HeartbeatRequest(
    string Hostname,
    string Platform,
    string AgentVersion,
    IReadOnlyList<MonitorDescriptor> Monitors,
    string Runtime = "windows-native",
    AgentDiagnostics? Diagnostics = null,
    AgentInventory? Inventory = null,
    AgentHealth? Health = null);

public sealed record AgentDiagnosticStatus(
    string State,
    string Detail,
    string UpdatedAt,
    int? Pid = null);

public sealed record AgentDiagnostics(
    string GeneratedAt,
    AgentDiagnosticStatus Controller,
    AgentDiagnosticStatus AutoHd,
    object? Update,
    string RecentControllerLog,
    string RecentSetupLog,
    object? Capabilities = null);

public sealed record AgentDisk(
    string Name,
    string Filesystem,
    long SizeBytes,
    long FreeBytes);

public sealed record AgentInventory(
    string Cpu,
    int CpuCores,
    long MemoryTotalBytes,
    long MemoryFreeBytes,
    string OsName,
    string OsVersion,
    string Architecture,
    long UptimeSeconds,
    IReadOnlyList<string> LocalIps,
    IReadOnlyList<AgentDisk> Disks,
    string CollectedAt,
    double? CpuUtilizationPercent = null);

public sealed record AgentHealthEntry(string Name, string State, string Detail);

public sealed record WindowsUpdateHealth(bool? RebootRequired, string? LastSuccessfulInstall, string CollectedAt);

public sealed record AgentHealth(
    string Overall,
    IReadOnlyList<AgentHealthEntry> Services,
    IReadOnlyList<AgentHealthEntry> Processes,
    string CollectedAt,
    WindowsUpdateHealth? WindowsUpdate = null);

public sealed record DeviceAccessPolicy(string ClipboardMode = "approval", string FileMode = "approval");
public sealed record HeartbeatResponse(string? SelectedMonitorId, DeviceAccessPolicy? AccessPolicy = null);

public sealed record IceServerDescriptor(
    IReadOnlyList<string> Urls,
    string? Username = null,
    string? Credential = null);

public sealed record NativeRealtimeRuntime(string State, string Detail, string Version);

public sealed record NativeRealtimeStateRequest(
    bool Paused,
    NativeRealtimeRuntime Runtime);

public sealed record NativeRealtimeState(
    bool Configured,
    bool TurnConfigured,
    IReadOnlyList<IceServerDescriptor> IceServers,
    long? IceExpiresAt,
    bool DesiredActive,
    long Generation,
    int TargetFps,
    int MaxWidth,
    string MonitorId,
    MonitorDescriptor? Monitor,
    bool Idle = false,
    long LeaseUntil = 0,
    long MonitorRevision = 0);

public sealed record SessionDescription(string Type, string Sdp);

public sealed record NativeRealtimePublishRequest(
    long Generation,
    string Mid,
    SessionDescription SessionDescription);

public sealed record NativeRealtimePublishResponse(
    SessionDescription SessionDescription,
    string SessionId);

public sealed record NativeRealtimeStatusRequest(
    long Generation,
    string SessionId,
    bool Connected,
    NativeStreamTelemetry? Telemetry = null,
    string? MonitorId = null,
    long MonitorRevision = 0,
    bool MonitorReady = false);

public sealed record NativeStreamTelemetry(
    int FramesPerSecond,
    int Width,
    int Height,
    int BitrateKbps,
    string QualityProfile,
    string TransportPath);

public sealed record CommandList(IReadOnlyList<AgentCommand> Commands);

public sealed record AgentCommand(
    string Id,
    string Type,
    JsonElement Payload,
    long CreatedAt);

public sealed record CommandResultRequest(
    string CommandId,
    string Status,
    string Message,
    object? Data = null);

public sealed record UpdateManifest(
    bool Available,
    string CurrentVersion,
    string? Version,
    string? DownloadUrl,
    string? Sha256,
    string? PublisherThumbprint,
    long? PublishedAt,
    bool Automatic = false,
    string? AttemptId = null,
    string? RollbackVersion = null,
    string? RollbackDownloadUrl = null,
    string? RollbackSha256 = null,
    string? RollbackPublisherThumbprint = null);

public sealed record StreamSettings
{
    public bool Active { get; set; }
    public string MonitorId { get; set; } = "display-0";
    public int MaxWidth { get; set; } = 1280;
    public int Quality { get; set; } = 72;
    public int FramesPerSecond { get; set; } = 4;
}
