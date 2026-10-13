# RelayDesk 2.4.9 — connection startup, thumbnails and View only

This is the Cloudflare source for your existing support.printnexas.com deployment. The native agent remains 2.6.9. This release has not been deployed from this workspace, and live startup speed has not yet been measured.

## Deploy

1. Extract the source ZIP to a new folder. Open PowerShell in the extracted relaydesk-cloudflare folder containing package.json and wrangler.toml.
2. Confirm wrangler.toml targets your existing relaydesk-production Worker, D1, R2, SIGNAL_HUB and support.printnexas.com. Keep your existing Cloudflare secrets in the account; do not paste them into the source.
3. Run:

```powershell
npm ci
npm run check
npx wrangler deploy
```

If Wrangler asks you to sign in, use your existing Cloudflare account. No database migration, enrollment reset, installer upload, or MSI reinstall is required for this dashboard release. Close previous viewer windows and hard refresh the dashboard after deployment.

## New controls

- Fleet: choose Thumbnails, then Refresh preview on the desired computer. A one-shot screenshot is requested from the existing agent, displayed with its capture time, and fetched through the authenticated frame endpoint. It does not open a video session. Offline, paused, failed and timed-out captures display an explanation. Refresh waits for a new server-received image instead of presenting an old frame as fresh. Previews are also in device details. Refresh is manual; there is no continuous fleet screenshot collection.
- View only: opens live video without acquiring control. Authorized view-only accounts can start a cold live stream as well as attach to an existing stream. The viewer suppresses remote input and device changes, and server role/device permission checks continue to apply. A technician with control permission can use Acquire control to change mode. Opening or closing an additional view must not interrupt another active viewer.
- Viewer details: expand Connection speed details and use Download speed report. It contains request durations and database/SFU server timings. It contains no cookies, credentials, SDP or image bytes. It can contain device identifiers, so share it only with your support team.

## Startup changes

- Desktop popup adopts the dashboard's pending Start result instead of issuing another successful Start request. A missing/failed handoff falls back to the idempotent start endpoint. Mobile starts from its new page.
- Authenticated device bootstrap avoids an extra security-session request in the popup. The bootstrap still checks the session, current account, IP policy and device permissions.
- Existing realtime rows are read without an INSERT OR IGNORE on every poll. Password-session activity writes are coalesced to five-second intervals while each request still checks revocation and expiry. Security settings are reused within the authenticated request.
- Startup uses a smaller readiness response. Receiving SFU allocation begins while waiting for the publisher on cold paths; tracks are subscribed only once ready. A confirmed expired prepared allocation is replaced. Warm resumes skip the additional preparation call.
- Viewer signaling reconnects after a dropped WebSocket. HTTP readiness polling remains available.
- Server-Timing separates database reads/writes, SFU session creation, track creation, answer submission and total Worker time. Browser request timing includes network and application work; these values may overlap and must not simply be added together.
- The existing 60-second publisher standby remains the reconnect policy. Stop/close retains existing safety-release behavior.

Smart Placement has not been changed. Use the timing report first to determine whether backend distance is significant before running that comparison.

## Test on your Windows device

1. Connect after more than 60 seconds of inactivity and download the speed report after the first frame. This is a cold connection.
2. Close the viewer, wait 5–10 seconds, reconnect and download another report. This is a warm test. Repeat 10 cold and 10 warm tests on the same device/network and note failures as well as elapsed times.
3. Open View only on a device with no active viewer. Confirm video appears but clicks, keys, clipboard writes, privacy/input controls and operations cannot change the remote computer.
4. Use an authorized technician to Acquire control and confirm mouse and keyboard then work. A view-only role must never acquire control.
5. Keep a control viewer open, open a second View only window, then close that second window. The controller's video and input should continue.
6. Choose Thumbnails and refresh a device. Change something visible on the PC and refresh again. Confirm both the image and capture time update. Test an offline or locally paused device for a clear error.
7. Check normal viewer close still restores privacy screen and local input when appropriate.

Engineering goals are under 10 seconds cold and under 5 seconds warm. These are not measured guarantees. This release does not claim one-second startup.

## Validation completed here

npm run check passes: TypeScript, production build, dashboard rendering, Worker/API integration, authentication/authorization, viewer lifecycle and input, safety controls, recordings, installer distribution and native source checks. Added checks cover prepared session ownership/reuse, cold view-only start without a control lease, preview coalescing/pause handling, duplicate Start avoidance, and parallel receiving-session preparation. git diff --check passes.

Real Windows screenshot capture, iPhone layout, GPU video and Cloudflare network speed still require your live testing. No Windows binary was rebuilt by this dashboard update.
