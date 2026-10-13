# RelayDesk stability review — Agent 2.5.5 / dashboard 1.16.5

Reviewed on 8 October 2026. This is a corrective stability release, not a claim
that every platform, feature, or deployment has been certified bug-free.

## Main findings and corrections

| Finding | Correction |
| --- | --- |
| Worker isolates can return different TURN expiration timestamps. Native 2.5.4 replaced the publisher on any difference. | Retain installed credentials and the healthy peer. Refresh only when the installed credentials are nearly expired and the new credentials meaningfully extend their lifetime. |
| A status POST timeout, 5xx response, or temporary statistics failure could fault the native adaptation task and destroy working video. | Separate telemetry failures from media failures, bound retries, rate-limit warnings, and retain the publisher. Revoked authorization still stops access. |
| Native connection setup and long commands could delay heartbeats enough to make a working computer appear offline. | Heartbeats and native-media synchronization now have independent loops. Connection-supervisor state is synchronized across those loops. |
| Every Start request, including another same-account tab, replaced the publisher. | Ordinary Start attaches idempotently. Publisher replacement requires an explicit request and control ownership. |
| Closing one viewer stopped other technicians' screens, and a stale Stop could delete the new control lease. | Add authenticated per-viewer leases, close only that viewer's subscriber, stop the publisher when no viewers remain, and reject stale-generation mutations. |
| A brief keepalive or control request failure immediately cleared video. | Preserve media during temporary HTTP failures. Renew stream and control leases together. Give ICE disconnections a 15-second recovery grace period. |
| A reconnect could retry an obsolete generation forever. | Follow the current active generation. Deliberate Stop, local Pause, expiry, or revocation is terminal rather than silently restarting access. |
| Static desktops and missing browser statistics were mistaken for freezes. | Holding an already-decoded static frame is healthy. Recover missing first frames or a confirmed decoder stall; reject late statistics from retired peers. |
| Sustained packet loss caused repeated publisher rebuilds. | Adjust the requested FPS and width in place, with sample thresholds, cooldowns, and recovery steps. Only the controller can change quality. |
| The requested Sharp 1080p profile could start at 1280px, then increase beyond the user's chosen limits. | Preserve the requested width/FPS limits. Remove unbounded profile promotion and lower the bitrate floor for WebRTC congestion control. |
| Native FPS statistics counted submitted capture callbacks rather than encoded video frames. | Report encoded frame deltas. Viewer statistics still measure received resolution/FPS. Native health dimensions are labeled as capture dimensions. |
| WGC async callbacks could fail after disposal; repeated capture errors could be swallowed indefinitely. | Guard retired capture callbacks, expose real backend failure, recover failed capture, and distinguish failure from a static desktop. |
| Changing the native monitor rebuilt the entire publisher. | Restart only the selected capture source; retain the track source and SFU peer. |
| Native “All monitors” actually selected one display. | Hide/reject that unsupported mode for native agents. Individual monitors remain available. Reconcile a disconnected monitor after heartbeat inventory changes. |
| SFU resources already closed/expired stayed pending forever and cleanup ran on every poll. | Treat explicit absent-track/expired-session responses as completed cleanup. Preserve unresolved results and retry transient failures after a 30-second deadline. |
| `/admin` and `/console` switched between two different interfaces. | `/admin` is the complete canonical dashboard. `/console` redirects there and preserves parameters. Navigation updates the URL and supports browser Back/Forward. The React fleet-only source is retained, but is not a second production entry point. |
| Dashboard refreshes reset control state before an authoritative response arrived. | Preserve control ownership when rendering partial health information. Show an Acquire control action and suppress remote input without a control lease. |
| Revoked browser sessions were automatically recreated after a 401. | Stop the viewer and require a new authenticated session. Immediate disconnect closes the revoked session's server-side subscribers. No extra privileged-action re-authentication prompt was added. |
| “Outdated” disabled supported operations and promised an automatic update that might not be distributed. | Keep supported actions available and distinguish a configured signed update from a source-only/manual MSI upgrade. |
| Reinstalling with a new enrollment could create duplicate device identities. | The MSI helper can upgrade using the existing DPAPI enrollment. A fresh installation still requires its approved configuration. Do not create a new device to upgrade an existing one. |

No device records are deleted by these corrections. The viewer-lease migration
adds a table and indexes; it does not re-enroll computers or replace agent secrets.

## Validation actually performed here

`npm run check` runs:

- TypeScript checking and the production build.
- Worker route/HTML/asset validation.
- Real SQLite-backed API integration tests with simulated R2, TURN/SFU, and identities.
- 28 behavioral viewer/dashboard assertions covering temporary API errors, control refresh,
  null publisher status, generation changes, revocation, static screens,
  first-frame failure, stale statistics, adaptive quality, and ICE recovery.
- Simulated legacy Electron capture-lifecycle tests.
- Native source/package/security-boundary checks and production-release gates.
- JavaScript syntax checks for the legacy controller and companion.

The API tests also cover repeated Start, a second tab closing, view-only principals,
foreign viewer identifiers, in-place adaptation, stale Stop, explicit repair,
SFU cleanup backoff, already-absent tracks, and expired SFU sessions.

The Windows release script now runs 15 executable C# lifecycle-policy assertions
before packaging. These C# tests were **not executed here**: this environment does
not have the Windows/.NET 10 build toolchain. Source checks are not compilation.
The VM script's `passed` result is explicitly a build/signature result, not a live
streaming certification.

## Upgrade your existing Windows installation

1. Extract `RelayDesk-Source-2.5.5.zip` into a new folder. Do not mix it with 2.5.4.
2. Open PowerShell as Administrator using the **same Windows account** as the
   existing installation, then enter the extracted source folder:

```powershell
cd .\RelayDesk-Source-2.5.5\agent\windows-native
.\Build-RelayDeskTestMsi.ps1
```

3. Upgrade using the existing protected enrollment:

```powershell
.\Install-RelayDeskMsi.ps1 `
  -MsiPath .\artifacts\RelayDesk-Native-2.5.5-win-x64\RelayDesk-2.5.5-win-x64.msi `
  -DevelopmentCertificatePath .\artifacts\test-signing\RelayDesk-Development-Test.cer
```

If the helper says this Windows account has no protected enrollment, supply the
**original configuration for this device** using `-ConfigPath`. Do not generate
a new installation code merely to update it. Keep the original configuration
private and keep the previous source/MSI for recovery.

The development certificate is for controlled testing, not public distribution.
The helper replaces the old native per-user binaries/startup registration when
present, but preserves the protected enrollment. It does not remove unrelated
legacy Node/Electron installations belonging to other device IDs.

4. Restart Windows if the installer requests it. Refresh the dashboard, verify
   **Agent 2.5.5**, and open the device in a fresh viewer tab.

## Required live Windows validation

Run these checks on Windows 10 and Windows 11 before promoting this release:

| Test | Expected behavior |
| --- | --- |
| Reboot, sign in to the enrolled Windows account, reconnect | Same device ID, service/desktop worker running, live video. |
| Motion for 5–10 minutes | Received FPS/resolution/bitrate update; no periodic publisher recreation. 30–60 FPS remains a target, not a guaranteed delivered rate. |
| Static desktop for 10 minutes | Video stays connected; zero new frames/low bitrate do not trigger repair. |
| Continuous session for at least 60 minutes | No TURN-expiry timestamp churn; credential renewal remains bounded. |
| Brief Wi-Fi interruption, then recovery | Brief interruption preserves the peer; a sustained failure creates one reconnect loop. |
| Two viewer tabs; close one | The surviving viewer remains connected. Closing the last viewer stops capture and restores safety controls. |
| Monitor switch and unplug/replug | Individual monitor switch retains the peer; removed monitor reconciles to an available display. |
| View-only technician | May view/close their own viewer, but cannot send input, repair the publisher, or change quality. |
| Administrator disconnects a technician session | That session loses access immediately; the viewer does not silently recreate it. |
| Privacy/local-input toggles, then close last viewer | Off commands are queued; local safety time limits remain enforced. |
| Devices/Security/Audit/Automation navigation, Back/Forward | One interface, correct view and URL, no `/admin`–`/console` interface switch. |

If a live test fails, use the device's diagnostic download and record the exact
time, agent version, browser, selected network path, and whether the desktop was
moving. Do not send an enrollment secret, full configuration JSON, or private key.

## Remaining deployment/capability boundaries

- Windows compilation, MSI signing, driver behavior, real encoder selection,
  delivered performance, and endurance still require the Windows tests above.
- GPU capture currently crosses an ARGB/CPU frame bridge into the native WebRTC
  runtime. This review does not certify a zero-copy GPU-to-Media-Foundation path
  or prove which hardware encoder is actually selected.
- The native dependency is MixedReality-WebRTC 2.0.2. A maintained runtime and
  independent security review remain commercial-release prerequisites.
- Capture operates in an enrolled, signed-in interactive Windows session.
  This release does not claim pre-login/secure-desktop capture or arbitrary
  administrator control. The LocalSystem service supervises the worker and
  its authenticated health channel; it is not an unrestricted command executor.
- Clipboard/file consent and bounded privacy/local-input policies are unchanged.
- Composite native capture is not implemented. Mobile portrait/landscape and
  touch behavior still require the separate real-iPhone test you deferred.
- Recording is browser-side, bounded by the existing 75 MiB upload limit, and
  requires the browser to remain open through upload. It is not server-side
  continuous recording. Check policy and Saved status before closing a recorder.
- A native source ZIP is not a deployed executable or automatic-update package.
  Signed executable publication, matching hashes/thumbprints, and your Windows
  installation must be completed separately.
- Electron-removal, real Windows media, production signing, VM, and actual
  Durable Object deployment gates remain false until evidence verifies them.

Relevant upstream references: [Cloudflare SFU error/cleanup semantics](https://developers.cloudflare.com/realtime/sfu/observability/error-codes/),
[native encoded-frame statistics](https://microsoft.github.io/MixedReality-WebRTC/api/Microsoft.MixedReality.WebRTC.PeerConnection.VideoSenderStats.html).
