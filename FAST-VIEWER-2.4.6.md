# RelayDesk Dashboard 2.4.6 / Agent 2.6.8

## Deploy this update only

Your screenshot confirms Agent 2.6.8 is installed. You do not need to rebuild or reinstall the agent for these viewer changes.

Extract this ZIP into a new folder. Open PowerShell in its RelayDesk source root:

```powershell
npm ci
npm run check
npx wrangler deploy
```

The included wrangler.toml targets your existing support.printnexas.com Worker, D1, R2 and SIGNAL_HUB. Keep existing secrets. No database migration is needed. After deployment, close old viewer windows and refresh the dashboard with Ctrl+Shift+R.

## Changes

- Initial device status says Checking instead of reporting Offline before data loads.
- A popup uses a scoped, authenticated viewer-bootstrap endpoint for one device and the signed-in role. It does not wait for fleet overview, technician/session management or security-history queries.
- After an explicit Connect click, the dashboard starts publisher preparation in parallel with opening the popup. Both requests share a viewer identifier and the same authenticated security session. Existing permissions, pause state and control checks still apply. Idle device browsing does not start capture.
- The early request respects the selected monitor, saved quality profile and detected network settings. If it fails or is cancelled, the popup's normal authenticated start remains the fallback.
- Concurrent starts on an inactive stream use the existing conditional activation instead of resetting each other's generation. The API regression test verifies that launch and popup share a single generation and viewer lease.
- Initial Auto HD availability uses fresh bootstrap readiness rather than requiring another sequential state request. Offline media still uses the original recovery checks.
- Transfer and operation-panel requests are deferred until tools open. Health monitoring continues in the background.
- The Acquire control button stays hidden during automatic connection; server-side start still acquires authorized control or attaches in view-only mode.
- A live connecting badge shows real elapsed time and the pending stage. First screen still measures actual video playback from the original Connect click.
- Completed browser startup stages are stored in the existing connection event history. Only named numeric stages and a warm-resume boolean are accepted; arbitrary content is discarded.

The 60-second muted warm standby from Agent 2.6.8 remains. This update does not provide an always-on video publication or remove network/WebRTC negotiation. It removes known viewer prerequisites; the full 35-second observation cannot yet be assigned to one stage from screenshots alone. One-second startup is not guaranteed or verified here.

## Test

1. Refresh the dashboard and click Connect once. Initial status should be Checking rather than Offline until the real device data arrives.
2. Watch the elapsed stage badge. Note any stage that lasts more than a few seconds: Starting publisher, Waiting for publisher, SFU subscription, Browser network negotiation, SFU answer, or Waiting for video.
3. Record Stats → First screen when video appears. Close and reconnect after 5–10 seconds to compare warm startup.
4. Repeat five times. Also test after waiting longer than 60 seconds for a cold connection.
5. Confirm keyboard, clicks, quality presets, monitor selection, tools and closing work. Privacy and local input must release on close.

If startup remains near 35 seconds, send the longest waiting-stage screenshot and the viewer console output below. The existing connection-history first_frame event also stores startupStages.

```javascript
JSON.stringify(window.relaydeskStartupTiming, null, 2)
```

These elapsed stages include popup loading before start_accepted. Differences between successive stages reveal whether the wait is in popup/API setup, native publication, SFU subscription, candidate gathering, answer processing or video playback. No speed result has been measured on your domain from this workspace.

## Validation

npm run check passed: dashboard build/type checks, Worker auth/API regression tests (including scoped bootstrap, permission denial, concurrent launch starts and bounded timing sanitization), 44 viewer lifecycle assertions, remote input, safety, recording, installer distribution and native source consistency. Live Cloudflare latency and actual desktop/browser media negotiation still require your domain test. No deployment was performed here.
