using System.ComponentModel;

namespace RelayDesk.Agent.Core;

public readonly record struct LiveInputOutcome(bool Applied, string? Code = null);

// A temporary capture transition must not be confused with a broken input socket.
// No failed event is retried or retained here.
public static class LiveInputExecution
{
    public static LiveInputOutcome Apply(bool paused, bool desktopReady, bool approvalPending, Action apply, Action release)
    {
        string? code = paused ? "INPUT_LOCAL_PAUSED" : approvalPending ? "INPUT_CONSENT_PENDING" : !desktopReady ? "INPUT_DESKTOP_NOT_READY" : null;
        if (code is not null) { release(); return new(false, code); }
        try { apply(); return new(true); }
        catch (Win32Exception) { code = "INPUT_OS_BLOCKED"; }
        catch (InvalidOperationException) { code = "INPUT_ACTION_FAILED"; }
        catch (Exception) { code = "INPUT_EXECUTION_FAILED"; }
        release();
        return new(false, code);
    }
}
