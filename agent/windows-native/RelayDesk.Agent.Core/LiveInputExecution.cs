using System.ComponentModel;

namespace RelayDesk.Agent.Core;

public readonly record struct LiveInputOutcome(bool Applied, string? Code = null, int? WindowsError = null);

// A temporary capture transition must not be confused with a broken input socket.
// No failed event is retried or retained here.
public static class LiveInputExecution
{
    public static LiveInputOutcome Apply(bool paused, Func<bool> desktopReady, bool approvalPending, Action apply, Action release)
    {
        string? code = paused ? "INPUT_LOCAL_PAUSED" : approvalPending ? "INPUT_CONSENT_PENDING" : !desktopReady() ? "INPUT_DESKTOP_NOT_READY" : null;
        if (code is not null) { release(); return new(false, code); }
        int? windowsError = null;
        try { apply(); return new(true); }
        catch (Win32Exception error)
        {
            // Windows can switch the input desktop after the readiness check.
            code = desktopReady() ? "INPUT_OS_BLOCKED" : "INPUT_DESKTOP_NOT_READY";
            windowsError = error.NativeErrorCode;
        }
        catch (InvalidOperationException) { code = "INPUT_ACTION_FAILED"; }
        catch (Exception) { code = "INPUT_EXECUTION_FAILED"; }
        release();
        return new(false, code, windowsError);
    }
}
