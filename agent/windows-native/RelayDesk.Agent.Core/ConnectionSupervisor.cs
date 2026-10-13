namespace RelayDesk.Agent.Core;

public enum ConnectionState
{
    Starting,
    Online,
    Degraded,
    Recovering,
    Offline,
}

public sealed class ConnectionSupervisor
{
    private static readonly TimeSpan FreezeThreshold = TimeSpan.FromSeconds(8);
    private readonly object _gate = new();
    private int _consecutiveFailures;
    private DateTimeOffset _lastFrameAt = DateTimeOffset.MinValue;
    private DateTimeOffset _lastAcknowledgementAt = DateTimeOffset.MinValue;

    public ConnectionState State { get; private set; } = ConnectionState.Starting;
    public string Detail { get; private set; } = "Starting connection";

    public void RecordConnected()
    {
        lock (_gate)
        {
        _consecutiveFailures = 0;
        _lastAcknowledgementAt = DateTimeOffset.UtcNow;
        State = ConnectionState.Online;
        Detail = "Control plane connected";
        }
    }

    public void RecordFrame()
    {
        lock (_gate)
        {
        _lastFrameAt = DateTimeOffset.UtcNow;
        if (State is ConnectionState.Degraded or ConnectionState.Recovering) RecordConnected();
        }
    }

    public TimeSpan RecordFailure(string detail)
    {
        lock (_gate)
        {
        _consecutiveFailures++;
        State = _consecutiveFailures >= 3 ? ConnectionState.Recovering : ConnectionState.Degraded;
        Detail = detail;
        var ceilingSeconds = Math.Min(30, Math.Pow(2, Math.Min(_consecutiveFailures, 5)));
        return TimeSpan.FromMilliseconds(Random.Shared.Next(250, (int)(ceilingSeconds * 1_000) + 1));
        }
    }

    public bool StreamFrozen(bool streamActive, DateTimeOffset now)
    {
        lock (_gate) return streamActive && _lastFrameAt != DateTimeOffset.MinValue && now - _lastFrameAt > FreezeThreshold;
    }

    public bool ControlPlaneStale(DateTimeOffset now)
    {
        lock (_gate) return _lastAcknowledgementAt != DateTimeOffset.MinValue && now - _lastAcknowledgementAt > TimeSpan.FromSeconds(45);
    }
}
