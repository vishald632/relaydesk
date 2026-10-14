# Low-latency input release: dashboard 2.5.4 / agent 2.6.12

The existing video pipeline is preserved. Browser and native viewer live input uses an authenticated per-device WebSocket relay on the existing SIGNAL_HUB Durable Object. Ordinary input avoids the commands table and per-event HTTP result uploads. No new database migration or binding is required.

Every batch checks current session, company/subscription expiry, role/device control grant, control ownership, features and IP policy. Native tokens additionally check their device, launch expiry, view-only flag and parent-login revocation. Agent sockets are bound to the enrolled device's credential hash and checked before receiving batches and accepting results. Audit records contain aggregate counts, never input text or key values.

Input batches preserve click/key transitions, have monotonic sequence numbers, bounded queues and short expiry. Only adjacent pending mouse positions are replaced. Mouse/scroll collection is reduced to 16 ms; mouse hover now follows the remote pointer. The agent executes input independently from command polling/HTTP result uploads, reports execution time asynchronously, and releases held input on disconnect, failed execution, lost heartbeat or local pause. No live-input packet is replayed through HTTP after an uncertain delivery.

Input RTT is browser send → agent execution acknowledgement → browser. It includes network and authorization time, but **does not measure input-to-visible-video latency**. Browser diagnostics expose rolling median/p95 RTT and agent execution time. Native diagnostics record input RTT/execution samples. These are measurements from actual sessions; tests use synthetic clocks and must not be presented as production speed evidence.

Older agents keep the compatibility HTTP path. The browser serializes compatibility input and rejects stale local work; the server expires input commands after one second. Full improvement requires replacing the tested PC agent with 2.6.12. Existing devices/credentials are retained by the normal upgrade installer; verify that on a test PC before wider rollout.

## Release order
1. Review the PR and CI, including Windows compilation/policy tests and browser regressions.
2. Deploy dashboard/server 2.5.4 using the existing PowerShell release process, without running migrations.
3. Build agent 2.6.12 on Windows using agent/windows-native/Build-RelayDeskTestMsi.ps1 for a controlled test, or build-release.ps1 -BuildMsi -CertificateThumbprint <your production certificate> for production signing.
4. Install/upgrade one test PC. Verify reconnect, company isolation, view-only denial, control takeover, and expiry/suspension during control.
5. Confirm the viewer says Live input/Input RTT, compare median/p95 timings while typing/clicking/dragging/scrolling, and separately observe visible response. Test modifier keys, punctuation, repeat, focus loss and lost network. There must be no duplicate clicks, stale replay or stuck keys.
6. Publish matching RelayDesk-Setup.exe, release.json and RelayDesk-Bootstrap.exe from that same build only after Windows validation. Existing agents do not automatically upgrade just because the installer is published.
7. The separate native technician viewer also needs the updated client build. Its video renderer/native dependency packaging remains unchanged; validate that client on Windows separately.

No production deployment, database mutation or installer publication is performed by this PR. Real Windows input injection and perceived response require end-to-end testing on the user's PCs. Development signing remains labelled as such; production signing requires the user's certificate.

## Rollback
Preserve the old release and installer. Deploy the previous Worker and restore the prior validated agent/client if necessary. This code-only release needs no database restore. The normal durable command path remains for privacy, clipboard, files, operations and legacy agents; its existing authorization and consent rules remain active.

## Dashboard 2.5.3 recovery correction
The Windows diagnostic measured handshake times of 839–951 ms and heartbeat RTT of 356–456 ms. These are handshake/heartbeat measurements, not input-to-visible-video latency. The prior 500 ms browser startup budget was shorter than those measured handshakes. Browser startup now has five seconds; input is accepted only after readiness, so clicks and keys are never replayed from a slow handshake. Closed/failed sockets can be replaced on reacquisition.

Input remains ordered and every new batch rechecks current D1 authority and credential hash. Agent acknowledgements reference a pending receipt issued to that exact authenticated socket; they do not grant new control and do not require another D1 read. Heartbeats and completions bypass the ordered batch queue. Count-only audits run through Durable Object waitUntil and restore their aggregate count if persistence fails. Replaced agent sockets close only their own viewers. Rejection codes distinguish protocol, authority, backlog and unavailable-agent failures without logging input values.

Agent 2.6.12 remains compatible and does not require reinstallation for this server/client change. The initial diagnostic HTTP 500 is not explained by handshake timing; collect Worker logs if it recurs. Validate on one test PC before wider rollout.

## Dashboard 2.5.4: drawer and scrolling correction
Readiness, preview and wake controls now have distinct device-scoped React keys. Browser regression coverage alternates optional sections and refreshes metadata twenty times while checking for exactly one readiness, policy and preview section.

Browser wheel input now interprets pixel, line and page units, retains fractional trackpad movement, uses the Windows horizontal direction and positions the remote pointer before scrolling. Mouse and touch scrolling share a bounded accumulator; losing control clears the timer so reacquisition remains usable. Live pointer movement also accepts the native viewer's omitted button as left movement, matching the existing compatibility API. Explicit invalid buttons remain rejected.

The working 2.5.3 transport, authorization and queue-expiry rules remain unchanged. Additional timing fields expose acceptance, server authorization, server queue and remote execution medians via window.relaydeskInputStats and the input status tooltip. These metrics identify where delay occurs; this release does not claim an RTT reduction from the user's measured 551 ms median / 830 ms p95. Agent 2.6.12 remains installed.
