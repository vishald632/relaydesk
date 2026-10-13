namespace RelayDesk.Agent.Core;

/// <summary>Serializes idle/resume changes with expiry so a cleared deadline cannot close a resumed peer.</summary>
public sealed class NativeWarmStandbyState
{
    private readonly object _gate = new();
    private bool _idle;
    private bool _expired;
    private long _deadline;
    public bool Idle { get { lock (_gate) return _idle; } }

    public bool Update(bool idle, long leaseUntil, long now, Action<bool> setTrackEnabled)
    {
        lock (_gate)
        {
            if (_expired) throw new InvalidOperationException("Warm standby expired; recreate the publisher.");
            var changed = _idle != idle;
            if (changed) setTrackEnabled(!idle);
            _idle = idle;
            _deadline = idle ? Math.Min(leaseUntil, now + 120_000) : 0;
            return changed;
        }
    }

    public bool ExpireIfDue(long now, Action closePeer)
    {
        lock (_gate)
        {
            if (_expired || !_idle || now < _deadline) return false;
            _expired = true;
            closePeer();
            return true;
        }
    }
}
