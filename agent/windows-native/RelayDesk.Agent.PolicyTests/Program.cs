using RelayDesk.Agent.Core;

var count = 0;
void Check(bool condition, string message)
{
    if (!condition) throw new InvalidOperationException(message);
    count++;
}

const long now = 1_000_000;
Check(!NativePublisherPolicy.ShouldRefreshIce(now + 3_600_000, now + 3_601_000, now), "TURN expiry churn must not replace a healthy publisher.");
Check(!NativePublisherPolicy.ShouldRefreshIce(now + 3_600_000, now + 3_500_000, now), "Older credentials must not replace newer installed credentials.");
Check(!NativePublisherPolicy.ShouldRefreshIce(now + 30_000, now + 30_500, now), "A tiny credential difference is not a useful renewal.");
Check(NativePublisherPolicy.ShouldRefreshIce(now + 30_000, now + 3_600_000, now), "Nearly expired credentials with a meaningful renewal must refresh.");
Check(!NativePublisherPolicy.ShouldRefreshIce(null, now + 3_600_000, now), "A STUN-only connection must not restart on later TURN configuration.");
Check(!NativePublisherPolicy.ShouldRefreshIce(now + 30_000, null, now), "A temporary TURN API failure must not destroy the installed credentials.");
Check(NativePublisherPolicy.ConnectionHealthy(true, false, 0, now), "A connected peer is healthy.");
Check(NativePublisherPolicy.ConnectionHealthy(false, false, now - 10_000, now), "A brief network interruption has a recovery grace period.");
Check(!NativePublisherPolicy.ConnectionHealthy(false, false, now - 16_000, now), "A confirmed long disconnection must recover.");
Check(!NativePublisherPolicy.ConnectionHealthy(true, true, 0, now), "Fatal ICE failure cannot be marked healthy.");
Check(!NativePublisherPolicy.ConnectionHealthy(false, false, 0, now), "A publisher that never connected is not healthy.");
Check(NativePublisherPolicy.FrameRate(60) == 60 && NativePublisherPolicy.FrameRate(30) == 30, "Supported requested frame rates must be preserved.");
Check(NativePublisherPolicy.FrameRate(15) == 30 && NativePublisherPolicy.FrameRate(1000) == 60, "Native capture rate limits must be bounded.");
Check(NativePublisherPolicy.Width(1920) == 1920, "Sharp 1080p must not silently become 720p.");
Check(NativePublisherPolicy.Width(0) == 3840 && NativePublisherPolicy.Width(960) == 960, "Automatic and constrained widths must remain valid.");
Console.WriteLine($"Native publisher policy: {count} regression assertions passed.");

var healthySetup = """{"status":"completed","serviceRunning":true,"enrollmentValid":true,"restartRequired":false}""";
Check(!RelayDesk.Setup.SetupResult.Validate(0, healthySetup, "", "setup.log"), "Verified completion must succeed without a restart.");
Check(RelayDesk.Setup.SetupResult.Validate(0, healthySetup.Replace("false", "true"), "", "setup.log"), "A successful MSI requiring restart must retain that information.");
void SetupMustFail(int exitCode, string? result, string stderr, string expected)
{
    try { RelayDesk.Setup.SetupResult.Validate(exitCode, result, stderr, "setup.log"); }
    catch (InvalidOperationException error) { Check(error.Message.Contains(expected), "Setup failure must preserve its diagnostic reason."); return; }
    throw new InvalidOperationException("Unverified setup was incorrectly accepted.");
}
SetupMustFail(1, healthySetup, "shell failure", "shell failure");
SetupMustFail(0, null, "", "could not confirm");
SetupMustFail(0, "{bad json", "", "could not confirm");
SetupMustFail(0, healthySetup.Replace("\"enrollmentValid\":true", "\"enrollmentValid\":false"), "", "could not confirm");
SetupMustFail(0, healthySetup.Replace("\"serviceRunning\":true", "\"serviceRunning\":false"), "", "could not confirm");
SetupMustFail(1, """{"status":"failed","stage":"Saving device enrollment","message":"Access denied"}""", "", "Saving device enrollment: Access denied");
Console.WriteLine("Setup result contract: success, restart, failed shell, missing/malformed result, health checks, and stage errors passed.");

Check(RelayDesk.Setup.EnrollmentLaunchCode.FromSetupPath("RelayDesk-Setup-AB12CD34.exe") == "AB12CD34", "A personalized setup must carry the enrollment code.");
Check(RelayDesk.Setup.EnrollmentLaunchCode.FromSetupPath("relaydesk-setup-ab12cd34 (2).EXE") == "AB12CD34", "A browser duplicate filename must preserve the code.");
Check(RelayDesk.Setup.EnrollmentLaunchCode.FromSetupPath("RelayDesk-Setup.exe") is null, "Generic files require manual entry.");
Check(RelayDesk.Setup.EnrollmentLaunchCode.FromSetupPath("RelayDesk-Setup-AB12CD34.msi") is null, "An MSI is not a personalized setup executable.");
Check(RelayDesk.Setup.EnrollmentLaunchCode.FromSetupPath("RelayDesk-Setup-AB12CD34.exe.txt") is null, "A renamed non-executable cannot supply a code.");
Check(RelayDesk.Setup.EnrollmentLaunchCode.FromSetupPath("RelayDesk-Setup-AB12CD34-more.exe") is null, "Only exact personalized filenames are accepted.");
Check(RelayDesk.Setup.EnrollmentLaunchCode.FromManualEntry(" ab12cd34 ") == "AB12CD34", "Manual entry may normalize case and surrounding whitespace.");
Check(RelayDesk.Setup.EnrollmentLaunchCode.FromManualEntry("AB12CD3") is null && RelayDesk.Setup.EnrollmentLaunchCode.FromManualEntry("AB12CD345") is null, "Manual entries must contain exactly eight characters.");
Check(RelayDesk.Setup.EnrollmentLaunchCode.FromManualEntry("AB12CD3!") is null, "Invalid characters cannot silently form another code.");
Console.WriteLine("Personalized setup code and manual fallback checks passed.");


Check(NativePublisherPolicy.CaptureReady(true, false), "DXGI capture must be permitted independently of hardware encoding.");
Check(NativePublisherPolicy.CaptureReady(false, true), "WGC-only capture must be permitted.");
Check(!NativePublisherPolicy.CaptureReady(false, false), "Missing capture support must remain unavailable.");
Check(NativePublisherPolicy.PreferredCodec(false) == "VP8", "A CPU-only machine must use the software codec path.");
Check(NativePublisherPolicy.PreferredCodec(true) == "H264", "An H.264-capable machine retains its preferred codec.");
Check(NativePublisherPolicy.IsActiveDesktopSession(2, 0), "An active RDP session must be supervised.");
Check(NativePublisherPolicy.IsActiveDesktopSession(1, 0), "An active console session must be supervised.");
Check(!NativePublisherPolicy.IsActiveDesktopSession(0, 0), "Service session zero is not a desktop.");
Check(!NativePublisherPolicy.IsActiveDesktopSession(2, 4), "A disconnected session must not be started as an active desktop.");
Check(!NativePublisherPolicy.IsActiveDesktopSession(uint.MaxValue, 0), "An invalid session must be excluded.");
Console.WriteLine("CPU-only media selection and active desktop session policy checks passed.");

var standby = new NativeWarmStandbyState();
var enabled = true;
standby.Update(true, 1000, 0, value => enabled = value);
Check(standby.Idle && !enabled, "Standby mutes the desktop track.");
Check(!standby.ExpireIfDue(999, () => throw new Exception("Early expiry")), "Standby retains transport before its deadline.");
using var resumeEntered = new ManualResetEventSlim();
using var finishResume = new ManualResetEventSlim();
using var expiryStarted = new ManualResetEventSlim();
var resume = Task.Run(() => standby.Update(false, 5000, 2000, value =>
{
    resumeEntered.Set();
    if (!finishResume.Wait(TimeSpan.FromSeconds(5))) throw new TimeoutException("Resume test blocked.");
    enabled = value;
}));
if (!resumeEntered.Wait(TimeSpan.FromSeconds(5))) throw new TimeoutException("Resume test did not start.");
var closed = false;
var expiry = Task.Run(() => { expiryStarted.Set(); return standby.ExpireIfDue(2000, () => closed = true); });
if (!expiryStarted.Wait(TimeSpan.FromSeconds(5))) throw new TimeoutException("Expiry test did not start.");
finishResume.Set();
await resume;
Check(!await expiry && !closed && enabled && !standby.Idle, "Expiry cannot observe half of a concurrent resume and close its peer.");
standby.Update(true, 5000, 2000, value => enabled = value);
Check(standby.ExpireIfDue(5000, () => closed = true) && closed, "Standby expires at its deadline.");
Check(!standby.ExpireIfDue(6000, () => throw new Exception("Repeated expiry")), "Expired peers close only once.");
Console.WriteLine("Warm standby policy: muting, bounded expiry and concurrent resume checks passed.");

const string installedService = @"C:\Program Files\RelayDesk\RelayDesk.Agent.Service.exe";
Check(ServiceIdentityPolicy.Matches(100, 100, 4, 0x10, installedService, installedService, "LocalSystem"), "The registered running LocalSystem service must match its pipe PID.");
Check(ServiceIdentityPolicy.Matches(100, 100, 4, 0x10, "\"" + installedService + "\"", installedService, "LocalSystem"), "Quoted MSI service paths must match.");
Check(!ServiceIdentityPolicy.Matches(101, 100, 4, 0x10, installedService, installedService, "LocalSystem"), "Another pipe server process must be rejected.");
Check(!ServiceIdentityPolicy.Matches(0, 0, 4, 0x10, installedService, installedService, "LocalSystem"), "Zero PIDs are never an authenticated service.");
Check(!ServiceIdentityPolicy.Matches(100, 100, 2, 0x10, installedService, installedService, "LocalSystem"), "A starting service has no reliable PID identity.");
Check(!ServiceIdentityPolicy.Matches(100, 100, 4, 0x20, installedService, installedService, "LocalSystem"), "A shared-process service must not impersonate the dedicated agent service.");
Check(!ServiceIdentityPolicy.Matches(100, 100, 4, 0x10, installedService, installedService, "LocalService"), "A differently configured service account must be rejected.");
Check(!ServiceIdentityPolicy.Matches(100, 100, 4, 0x10, @"C:\Temp\RelayDesk.Agent.Service.exe", installedService, "LocalSystem"), "A service outside the installed agent directory must be rejected.");
Check(!ServiceIdentityPolicy.Matches(100, 100, 4, 0x10, installedService + " --alternate-config", installedService, "LocalSystem"), "Unexpected service arguments must be rejected.");
Console.WriteLine($"Native policies including service identity: {count} assertions passed.");

await ClipboardSyncChecks.RunAsync();

// Capture/approval transitions drop input, release held keys and preserve a reason.
var appliedInput = 0; var releasedInput = 0;
foreach (var item in new[] {
    (Paused: true, Ready: true, Approval: false, Code: "INPUT_LOCAL_PAUSED"),
    (Paused: false, Ready: false, Approval: false, Code: "INPUT_DESKTOP_NOT_READY"),
    (Paused: false, Ready: true, Approval: true, Code: "INPUT_CONSENT_PENDING") })
{
    var outcome = LiveInputExecution.Apply(item.Paused, () => item.Ready, item.Approval, () => appliedInput++, () => releasedInput++);
    Check(!outcome.Applied && outcome.Code == item.Code, "Input state reason must be preserved.");
}
Check(appliedInput == 0 && releasedInput == 3, "Unavailable input must never be applied or held.");
Check(LiveInputExecution.Apply(false, () => true, false, () => appliedInput++, () => releasedInput++).Applied && appliedInput == 1, "A ready desktop must accept new input.");
var blockedInput = LiveInputExecution.Apply(false, () => true, false, () => throw new System.ComponentModel.Win32Exception(5), () => releasedInput++);
Check(!blockedInput.Applied && blockedInput.Code == "INPUT_OS_BLOCKED" && blockedInput.WindowsError == 5 && releasedInput == 4, "Windows rejection on an active desktop must be distinct and release keys.");
var readinessChecks = 0;
var inputAttempts = 0;
var desktopTransition = LiveInputExecution.Apply(false, () => ++readinessChecks == 1, false, () =>
{
    inputAttempts++;
    throw new System.ComponentModel.Win32Exception(5);
}, () => releasedInput++);
Check(!desktopTransition.Applied && desktopTransition.Code == "INPUT_DESKTOP_NOT_READY" && releasedInput == 5,
    "A desktop switch during input must pause without disconnecting the viewer.");
Check(readinessChecks == 2 && inputAttempts == 1, "A rejected action must not be replayed during a desktop switch.");
var failedInput = LiveInputExecution.Apply(false, () => true, false, () => throw new InvalidOperationException("private typed data"), () => releasedInput++);
Check(failedInput.Code == "INPUT_ACTION_FAILED", "Failure results must contain fixed codes, not private exception text.");
Console.WriteLine("Live input outcome policies passed: transient state, pause, approval, Windows rejection and no replay.");

CaptureCacheChecks.Run();
WindowsInputChecks.Run();
