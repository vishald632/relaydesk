# Cloudflare Realtime video

RelayDesk uses one Auto HD WebRTC display path targeting native resolution and up to 60 FPS. The Site handles authenticated signaling; video travels between the installed Windows agent, Cloudflare's SFU, and the admin browser. The sender continuously adjusts bitrate, frame rate, and resolution scale to match network capacity, and the dashboard reports delivered resolution, FPS, bitrate, and latency. The JPEG path remains available for one-off diagnostics and snapshots, but is never selected as a live-view fallback. Remote input still uses the existing command channel.

## Browser-first technician viewer

The installed Windows agent remains the unattended-access boundary: it starts with Windows, captures the interactive desktop, performs authorized input operations, and recovers the media publisher. Technicians now use the browser viewer by default on desktop or mobile. The native Host Viewer remains an optional Windows fallback rather than the primary launch path.

The browser viewer provides:

- automatic connection when an offline device returns
- WebRTC freeze detection and exponential reconnect
- network-aware initial resolution and frame-rate selection
- continuous sender-side bitrate, frame-rate, and resolution adaptation
- screen wake-lock requests while an active viewer is visible
- live FPS, resolution, bitrate, latency, and packet-loss statistics
- fullscreen, fit, zoom, mobile tap mode, monitor selection, and a collapsible tool drawer
- an optional one-time `relaydesk://` native fallback ticket on Windows
- installable standalone-app metadata without caching protected administrator responses

Stopping the screen manually disables automatic reconnection for that viewer window. Closing the viewer releases its media lease and screen wake lock.

## Configure and use

In the Site's environment settings, configure `REALTIME_SFU_APP_ID` with the SFU app ID and `REALTIME_SFU_BEARER_TOKEN` as a secret containing that app's token. For restrictive networks, also configure `REALTIME_TURN_KEY_ID` and the secret `REALTIME_TURN_API_TOKEN`. RelayDesk exchanges those server-side credentials for short-lived ICE credentials; the long-lived token is never embedded in pages, downloads, or device configuration.

1. In the admin console, create a fresh customer installation code.
2. Have the customer use the installation link and run the one-file installer. It installs the control agent and Electron capture companion for the current signed-in Windows user.
3. RelayDesk runs in the notification area with no support window or terminal left open. If support is paused, the customer resumes it from the tray icon.
4. Select the newly enrolled device in the admin console, choose the monitor, then press **Connect**. Auto HD starts at the best available quality.
5. The viewer badge reports received FPS and video dimensions when frames arrive. A static screen can produce fewer frames. Resolution and FPS are ceilings, not guarantees.

Older installations must be reinstalled or repaired when the realtime companion is unavailable. RelayDesk does not silently downgrade a live session to 8 FPS. Reinstalling through a new code creates a new device enrollment; revoke an obsolete enrollment when it is no longer needed.

## Local controls and connection lifecycle

- The customer sees only the notification-area icon during normal operation. Pause/Resume, status, diagnostics, and Exit remain available from its menu. The status window opens only when the user explicitly requests it.
- Ordinary capture interruptions restart automatically and do not create a persistent local pause. A watchdog restarts the background processes, and the connected control agent independently relaunches Auto HD if the watchdog is interrupted.
- Native Agent 2.5.5 uses DXGI as its primary interactive capture engine and `Direct3D11CaptureFramePool.CreateFreeThreaded` as its fallback. ARGB frames enter the native WebRTC H.264 path. The capability probe does not certify hardware encoder selection or zero-copy GPU encoding; those require live Windows verification. Capture does not run in the LocalSystem service session.
- Both the sender and browser monitor submitted/decoded frame progress. A sustained zero-frame or frozen-frame condition replaces the complete publisher generation; ordinary packet-loss instability first rebuilds only the viewer transport.
- The adaptive sender uses four bounded profiles: 1920p60 at 16 Mbps, 1600p45 at 10 Mbps, 1280p30 at 6 Mbps, and 960p30 at 3.5 Mbps. It changes bitrate, resolution, and frame cadence without falling back to the 1–8 FPS JPEG loop.
- Closing the control agent stops realtime capture. Losing server authorization also stops capture.
- Admin views renew a short lease. Closing the tab stops its local connection and requests server cleanup; absent renewals expire within 25 seconds, plus the agent's polling interval.
- Sessions and answers are bound to the administrator, device, and stream generation. Revoked devices cannot publish or refresh their stream.
- Failed SFU track cleanup is retained and retried on subsequent agent state requests. Media capture stops locally even if the cleanup API is unavailable.
- Stale SFU cleanup runs outside the connection handshake, so a slow cleanup request cannot block a new Auto HD session.
- Short API interruptions are retried without flooding the local console. If authorization cannot be revalidated within the bounded grace period, capture stops securely.

## Validation and current limits

`npm run check` validates the Worker, database migrations and API flows using a mocked SFU, bundled installer assets, and agent sources. It does not run a Windows desktop or prove performance on real hardware. Validate screen motion, display selection, pause/resume, reconnect, and device revocation on an actual Windows PC before wider use.

The legacy installer still packages Electron as a release-gated fallback. Native Agent 2.5.5 moves Auto HD into the signed per-user .NET worker, keeps static desktops from being mistaken for failed publishers, and leaves the LocalSystem service limited to supervision and authenticated health IPC. RelayDesk reconnects after Windows restarts once the installed user signs in. There is no support for capturing the secure UAC or pre-sign-in desktop.

Without TURN environment credentials, RelayDesk remains usable through Cloudflare STUN/SFU but the dashboard reports that TURN is not configured. Cloudflare TURN credentials are short-lived and refreshed during long viewer sessions. The path badge reports Direct, Cloudflare SFU, TURN/UDP, TURN/TCP, TURN/TLS, or Reconnecting from the selected ICE candidate pair.

The transitional native WebRTC binding is Microsoft MixedReality-WebRTC 2.0.2. It supplies the Media Foundation H.264 hardware encoder and native ICE/RTP stack, but its upstream repository is archived. Electron removal therefore remains blocked until RelayDesk owns a maintained libwebrtc build, completes Windows 10/11 VM performance tests, and passes security review.

## Control, monitors, operations, recording, and Wake-on-LAN

- Remote control supports movement, press/release, dragging, wheel scrolling, double- and middle-click, key down/up, modifier and function keys, and mobile-friendly pointer mode. Secure Ctrl+Alt+Delete is only enabled when a signed `RelayDesk.SendSAS.exe` helper is installed; RelayDesk does not emulate this security boundary.
- Individual monitor switches retain the session. The legacy Electron composition supports an all-monitor layout; the native engine supports individual displays only and does not advertise a fake combined view.

See [Agent 2.5.5 stability review and upgrade guide](STABILITY-REVIEW-2.5.5.md) for
session ownership, recovery rules, validation evidence, and remaining gates.
- The administrator Operations workspace accepts only the built-in allowlist. Jobs have bounded execution time, role and re-authentication checks, an actor, status, output, and audit event. Arbitrary remote PowerShell is intentionally not exposed.
- Session recording is disabled by default. An administrator must set retention and reason policy first. Completed WebM recordings are stored in private R2 objects, expire according to policy, and are permission-checked before playback or download.
- Wake-on-LAN stores a device MAC and broadcast address, selects an online RelayDesk peer (preferring the same subnet), sends bounded magic-packet retries, records the result, and waits for the target device heartbeat before reconnecting.

Sources: [Cloudflare connection patterns](https://developers.cloudflare.com/realtime/sfu/get-started/connection-patterns/), [Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/), and [Electron desktop capture](https://www.electronjs.org/docs/latest/api/desktop-capturer).
