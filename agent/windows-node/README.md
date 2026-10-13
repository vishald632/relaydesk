# RelayDesk Windows Agent

RelayDesk Agent is an enrollment-based Windows companion for unattended remote support. It runs quietly in the notification area and connects outbound over HTTPS, so no inbound firewall port is required.

## Safety model

- The device must be enrolled from the protected RelayDesk admin console.
- Every command is authenticated with a revocable device secret and written to the server audit log.
- Privacy screen, clipboard changes, and local keyboard/mouse pause display a local Windows approval prompt.
- Privacy screen automatically expires after five minutes and can be dismissed with `Esc`.
- Local input pause is capped at 30 seconds, cannot run together with privacy screen, and Windows restores input if the process exits. `Ctrl+Alt+Delete` remains an emergency recovery path.
- The included installer requests one Windows administrator approval, creates an elevated controller task plus a normal user-session video task (with HKCU Run fallbacks), and keeps a visible notification-area icon. It does not install a service, driver, or security bypass.

## Requirements

- Windows 10 or later
- Node.js 20 or later
- A config generated from the RelayDesk admin console

## Run in the foreground

Place `relaydesk-agent.mjs` and the downloaded config in one folder, then run:

```powershell
node .\relaydesk-agent.mjs .\relaydesk-config.json
```

Keep the console open. The title and log make the agent's state visible.

## Install for the current Windows user

Place these three files in one folder:

- `relaydesk-agent.mjs`
- `relaydesk-config.json`
- `install-relaydesk.ps1`

Then run:

```powershell
powershell -ExecutionPolicy Bypass -File .\install-relaydesk.ps1
```

The installer copies the agent to `%LOCALAPPDATA%\RelayDesk` and starts it without a terminal window. The controller runs elevated for authorized input operations, while Auto HD runs at normal integrity in the signed-in desktop so Windows permits screen capture. Separate watchdog tasks restart either process after an unexpected exit. After Windows restarts, RelayDesk reconnects when that user signs in. Uninstall with:

```powershell
powershell -ExecutionPolicy Bypass -File .\install-relaydesk.ps1 -Uninstall
```

## Implemented capabilities

- durable heartbeat and reconnect loop
- monitor discovery and multi-monitor selection
- configurable stream width, JPEG quality, and 1/2/4/8 FPS compatibility capture
- the one-file installer includes a background Auto HD Electron WebRTC companion targeting native resolution and up to 60 FPS through Cloudflare Realtime
- adaptive bitrate, frame-rate, and resolution scaling with automatic high-resolution recovery when network conditions improve
- realtime reconnect without silently switching the technician to the 8 FPS compatibility viewer
- transient-network recovery that keeps an authorized stream alive through short API interruptions and retries automatically
- automatic capture recovery without turning an ordinary video interruption into a persistent local pause
- DirectX/GDI monitor capture for elevated unattended sessions, avoiding the Windows Graphics Capture `E_ACCESSDENIED` failure
- responsive mobile administration with horizontal device selection and left/right tap modes
- remote left/right click, text entry, and approved special keys
- administrator-preauthorized privacy shield with automatic expiry and Escape recovery
- administrator-preauthorized, 30-second physical keyboard/mouse filter that preserves injected remote input and Ctrl+Alt+Delete recovery
- consent-gated clipboard write protocol
- server-side device revocation and command audit history

## Production packaging still required

The JavaScript agent and realtime companion require validation on the target Windows computers. A commercial distribution still needs an organization-owned Windows code-signing certificate, signed installer/MSI, signed updates, and release infrastructure. The current installer runs per user at sign-in with elevated interactive privileges; it does not control the secure UAC or pre-sign-in Windows desktop. Explicit local Pause/Exit and approval-gated privacy, input-pause, and clipboard actions remain safety controls.

Use the admin console's one-file installation flow for the realtime companion. RelayDesk stays in the notification area after setup; no support window or terminal needs to remain open. Pause/Resume and Exit are available from the tray icon, and **RelayDesk Remote Support** in the Start menu opens the status window.
