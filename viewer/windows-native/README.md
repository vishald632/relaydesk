# RelayDesk Native Viewer preview 0.1.2

This is a separate **technician-side Windows application**, not a customer agent upgrade.
It uses WPF, native libdatachannel/libnice WebRTC, FFmpeg H.264 decoding with D3D11VA,
and a Direct3D 11 video processor/swap chain. There is no WebView2, browser process,
or JPEG polling in this viewer. The older `agent/windows-native/RelayDesk.Host.Viewer`
remains separate and is not this application.

### 0.1.2 negotiation diagnostics and startup recovery

The uploaded 0.1.1 diagnostic reached `answer_ready` but never `answer_accepted`.
This update removes publisher-only `msid` and dangling `ssrc-group` attributes
from the receive-only answer. This is a confirmed SDP cleanup defect; the earlier
log did not include Cloudflare's error code, so it does not establish that this
was the reason Cloudflare rejected that particular connection.

Failed API requests now record HTTP status, bounded public SFU error codes and
server timing. Safe offer/answer summaries contain codec IDs, profile IDs, roles
and attribute counts, without raw SDP, IPs, ICE secrets or fingerprints. The Worker
rejects oversized answers instead of silently truncating them. It no longer promises
automatic retry in every error message. The viewer retries transient startup failures
at most twice with a new receiving session, never by replaying an uncertain answer.
Invalid SDP, permissions and expired logins stop with a diagnostic message.

**Updating from 0.1.1 requires both the 0.1.2 Viewer MSI and the matching Worker code.**
No new database migration or customer agent reinstall is required if this preview
backend is already deployed. From a clean checkout of `feature/native-viewer`:

```powershell
git pull --ff-only
npm ci
npm run build
npx wrangler deploy
```

This uses the repository's `wrangler.toml` for `relaydesk-production` and
`support.printnexas.com`; review those values before deployment. Close native viewer
windows, install `RelayDesk-Viewer-0.1.2-win-x64.msi` on the technician PC, then launch
**Windows app (preview)** from the dashboard. Test a first connection and a reopen.
If either fails, use **Save diagnostics** immediately. Look for `answer` with
`outcome`, `sfu`, and `serverTiming`, followed by `answer_accepted` and `first_frame`
when successful. The local tests and CI do not prove live Cloudflare or GPU success.

### 0.1.1 connection fix

Fixes `rtpmap not found` before the first frame when an offer contains VP8/VP9,
their RTX payloads, and H.264. Codec inspection now finishes before removal,
because libdatachannel also removes RTX entries that depend on a removed codec.
H.264 payload IDs, profiles and feedback remain unchanged. Regression coverage
includes mixed-codec SDP, an encrypted local two-peer transfer, and offer handling
through the installed media DLL. These tests do not replace a live Cloudflare test.

Close all native viewer windows and install the 0.1.1 MSI on the technician PC to
replace 0.1.0. If the native viewer buttons are already present and migration 0016
has been applied, this fix needs no Worker deployment or customer agent reinstall.

## Status and limits

This branch is a development preview. A successful compile is not proof of a working
Cloudflare media session or GPU compatibility. Complete the Windows validation below
before merging it or making native viewing the default. The browser viewer remains available.

Implemented: single-use device-scoped launch; H.264 receiving/decoding/presentation;
software decode fallback; monitor switching; control/view-only sessions; keyboard and
pointer input through the existing authorized command API; clipboard text sending;
privacy/input leases; restart/shutdown commands; reconnect; timing diagnostics;
separate per-user ZIP and MSI packaging. The customer agent remains version 2.6.11.

TURN UDP/TCP use libnice. TURN/TLS endpoints are carried over .NET `SslStream` with
the Windows trust store, hostname validation and revocation checks. A bounded loopback
bridge connects libnice's TURN framing to this TLS stream; it shuts down with the viewer.
libnice's legacy TLS flag alone is not a standards-compliant TURN/TLS implementation.
No certificate-verification bypass is enabled. The UI reports a relay path without guessing
the selected relay transport; a live TLS bridge may be an unused ICE candidate.

This preview accepts H.264 publishers. VP8-only endpoints must use the browser viewer.
Rendering is aspect-fit (up to 4096 pixels per dimension). Audio, native recording, a file-transfer UI,
all-monitors compositing, automatic bidirectional clipboard synchronization and capture
of Windows-reserved shortcuts are not implemented in this milestone. Use the explicit
Alt+Tab / Windows-key / Ctrl+Alt+Delete toolbar commands. Input still traverses the existing
Worker command queue; no claim of reduced input latency is made. Reported video bitrate
is encoded payload throughput. Unavailable packet-loss/RTT measurements are shown as
unavailable rather than estimated. The renderer can fall back to software decoding;
GPU rendering still requires a usable D3D11 video processor.

## Build on GitHub (recommended to save local disk space)

The `Native Windows viewer preview` workflow builds on this feature branch using a Windows
runner. It does not deploy Cloudflare, publish a release, sign with your private key or update
customer agents. Download `RelayDesk-Native-Viewer-Preview` from a successful Actions run.
The workflow also installs/uninstalls the MSI on its disposable runner, verifies the launch
protocol and loads the packaged native dependencies. Those checks do not substitute for
the live GPU/SFU validation below. A local two-peer ICE/DTLS/SRTP test checks fragmented
H.264 delivery and reopening without external accounts. Preview rebuilds can replace
the same preview version.
TLS integration tests use a temporary generated machine trust anchor on the disposable
GitHub-hosted runner and remove it afterwards. They test successful byte transport, an
untrusted certificate and a mismatched hostname. Local builds only run URL checks;
certificate integration is guarded to run only on a GitHub-hosted CI machine.
These artifacts are unsigned development packages. Existing unsigned/test-signing restrictions
still apply. Do not disable security software to install them.

## Build locally

Install .NET 10 SDK, Git, CMake 3.25+, and Visual Studio 2022 Build Tools with **Desktop
development with C++**, the Windows SDK and x64 build tools. WiX 6.0.2 and pinned native
dependencies are restored by the script. The first native build downloads and compiles several
libraries and can consume multiple GB of local disk and significant time. Dependencies are built
in Release only; no duplicate Debug libraries are needed for these packages. Reuse the dependency
cache on subsequent builds; this is not an additional download on every customer device.

From repository root in PowerShell:

```powershell
git fetch origin
git switch --track origin/feature/native-viewer
.\viewer\windows-native\Build-NativeViewer.ps1
```

If the branch already exists locally, use `git switch feature/native-viewer` and
`git pull --ff-only`. Commit or stash your own changes first.

Outputs:

- `viewer/windows-native/artifacts/RelayDesk-Viewer-0.1.2-win-x64.msi`
- `viewer/windows-native/artifacts/RelayDesk-Viewer-0.1.2-win-x64.zip`

Optional signing uses an existing certificate from the Windows certificate store:
`-CertificateThumbprint YOUR_CERTIFICATE_THUMBPRINT`. No certificate/private key belongs
in GitHub. The viewer does not require SYSTEM or administrator privileges.

## Prepare the backend

The new device-bound session permissions require migration `0016_native_viewer_sessions.sql`.
Do not deploy this branch over an old database schema. For an approved deployment to your
existing Worker, back up the database, then from repository root:

```powershell
npm ci
npm run check
npx wrangler d1 migrations apply DB --remote
npx wrangler versions upload
```

Review/promote the uploaded version in Cloudflare when ready. `versions upload` does not
activate code or apply migrations. Existing native launch sessions created before this
migration must be reopened. No reinstall or re-enrollment of customer agents is required.

## Install and connect

1. Install the separate Viewer MSI on the technician's Windows PC, or extract the complete
   ZIP and run `Install-NativeViewer.ps1` (current user only).
2. Sign in at `https://support.printnexas.com` after the matching backend is deployed.
3. Open device details and choose **Windows app (preview)** or **Windows app · view only**.
4. Accept the browser's external-application prompt if shown.
5. The native window should show first-frame timing and live video. Use **Save diagnostics**
   if it fails. Do not paste launch URLs or session credentials into reports.

The on-screen first-frame time starts when this viewer's connection attempt begins and
is observed by its one-second status poll. It is approximate and excludes the browser's
launch request and ticket redemption. Saved diagnostics include the authorization and
individual request timings for investigating a slow startup.

The `relaydesk-native` protocol is deliberately separate from the older `relaydesk` protocol.
The configured HTTPS origin is in `viewer-settings.json`. Build with `-Server https://...`
for another deployment. The viewer rejects launch links for other origins and HTTP redirects.
Uninstall through Windows Installed Apps for MSI installations; use `Install-NativeViewer.ps1
-Uninstall` only for ZIP installations. Neither removes the customer agent.

## Windows validation gate

Record each result on clean Windows 10 and 11, with at least Intel and NVIDIA/AMD hardware
when available. Preserve failures and diagnostics; do not mark gates complete based on source checks.

- Install, launch from dashboard and uninstall as a standard user.
- Verify expired/reused ticket, wrong origin, revoked login, disabled technician and view-only rejection.
- H.264 hardware and forced software decode; first frame; resolution change; resize/minimize/restore.
- Twenty open/close/reopen cycles, plus Wi-Fi interruption and agent restart. No stale sessions.
- Two different monitors, portrait display and 125%/150% scaling; clicks must match video coordinates.
- Typing, shortcuts, dragging outside the video, wheel, focus loss and held-key release.
- Two technicians: one controller, one viewer. No silent forced takeover.
- Privacy and input blocking independently and together; close the app, kill the app and lose network.
  Confirm temporary restrictions restore when the agent lease expires and local recovery still works.
- TURN-only tests separately with UDP, TCP and TLS credentials/network constraints. Selecting Force
  TURN alone does not prove all three transports. Keep certificate/fingerprint validation enabled.
- Compare browser/native first-frame timings over 20 runs on the same devices and networks.
  No one-second or 30–60 FPS performance guarantee is made before these measurements.

A rollout should start with a small test group. Browser viewing remains the default on this branch.
