# Viewer control and startup — dashboard 2.5.36

Connect requests control automatically when the account, device grant and subscription allow it. An occupied device stays view-only; automatic requests never force takeover. Administrators retain a separate, confirmed Take control action. Viewer-role accounts cannot enable input.

The viewer toolbar offers **View only: On/Off** on desktop and mobile. Switching on stops live input and clipboard synchronization immediately, releases the exclusive lease and requests restoration of privacy/local-input controls. Switching off requests control without restarting the video. A pending acquisition response cannot undo a subsequent View-only choice. Transient post-video acquisition errors can retry on the viewer keepalive; permission denial stops automatic retry.

Several authorized browser sessions can share an existing publisher. Capacity now follows enabled company accounts: twice the number of active accounts, with a minimum of four and an infrastructure ceiling of 100 viewer slots per device. The same limit applies to viewer leases and SFU receivers. This is a resource guard, not permission to access other companies or devices. Existing account and device-plan limits still apply. One security session owns the input lease; multiple windows in that same signed-in browser retain the existing shared controller identity.

Cold connections prepare the browser transport alongside the agent publisher. Once the publisher is ready, an unfinished optional transport gets a 750 ms grace period before the browser uses the existing media-only negotiation path. TURN/public-candidate gathering retains its existing bounds. Warm resumes keep their shorter path. Late speculative preparation cannot replace or close the fallback peer; the server already conditionally assigns receiver ownership.

Connection speed details now show elapsed time from Connect for request acceptance, publisher readiness, browser negotiation, first displayed screen and actual live-input readiness. Input readiness is recorded on the input-ready acknowledgement, not on granting a control lease. Parallel stages overlap; their elapsed values must not be summed. Download the speed report for before/after comparisons. No production speed improvement is claimed until tested on a real agent/network.

## Validation

- Full application check: `npm run check`.
- Control intent/races: `node scripts/test-viewer-control.mjs`.
- Media lifecycle, bounded preparation and late-response cleanup: `node scripts/test-viewer-lifecycle.mjs`.
- Sharing, actual SFU receiver limits, tenant isolation, lease release and plan gates: `node scripts/test-viewer-sharing.mjs` (synthetic SFU).
- Startup and database round-trip budgets remain covered by their regression tests.
- Local Chromium layout checks passed at 1440×1000, 320×720, 390×844, 768×1024 and 844×390, including light/dark modes.
- Local WebRTC media fixture cannot complete because this environment's Chromium produces no ICE candidates. GitHub's Chromium/Firefox/WebKit matrix runs the real local-peer media fixture. It is not a production Cloudflare speed benchmark.

## Real-device review

1. Open an online device with Connect. Verify video and automatic mouse/keyboard control.
2. Switch View only on while typing or moving; verify input stops and the video continues. Switch it off and verify control returns without a video reconnect.
3. Use a different browser profile/account on the same device. Verify shared video and that the second viewer cannot send input while the first controls. Release the first controller; the waiting Connect viewer should acquire on a later keepalive. Explicit View-only viewers must stay read-only.
4. Check an account with viewer role, a restricted device grant and a plan without remoteControl. None may send remote input.
5. On Android/iOS check portrait/landscape, Tap to display screen when required, View only and touch input.
6. Download reports from Connection speed details for at least three cold connects and three reconnects, including after three minutes idle. Compare first_frame and input_ready, rather than request times alone.

## Release

Web/dashboard update only; native Agent 2.6.15 remains current. No new database migration or installer is required. Do not replace production data or secrets with fixture/staging data.

Build and check the complete source before release. Cloudflare authentication is required to deploy. The checked-in configuration disables public signup by default, while the established live site has signup enabled. For the existing live site use `npx wrangler@4.150.0 deploy --keep-vars --var PUBLIC_SIGNUP_ENABLED:true` after review; preserve existing secrets, bindings and the signup state. Deploying this build has not been performed by the local checks.
