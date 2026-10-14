# Low-latency input release: dashboard 2.5.2 / agent 2.6.12

The existing video pipeline is preserved. Browser and native viewer live input uses an authenticated per-device WebSocket relay on the existing SIGNAL_HUB Durable Object. Ordinary input avoids the commands table and per-event HTTP result uploads. No new database migration or binding is required.

Every batch checks current session, company/subscription expiry, role/device control grant, control ownership, features and IP policy. Native tokens additionally check their device, launch expiry, view-only flag and parent-login revocation. Agent sockets are bound to the enrolled device's credential hash and checked before receiving batches and accepting results. Audit records contain aggregate counts, never input text or key values.

Input batches preserve click/key transitions, have monotonic sequence numbers, bounded queues and short expiry. Only adjacent pending mouse positions are replaced. Mouse/scroll collection is reduced to 16 ms; mouse hover now follows the remote pointer. The agent executes input independently from command polling/HTTP result uploads, reports execution time asynchronously, and releases held input on disconnect, failed execution, lost heartbeat or local pause. No live-input packet is replayed through HTTP after an uncertain delivery.

Input RTT is browser send → agent execution acknowledgement → browser. It includes network and authorization time, but **does not measure input-to-visible-video latency**. Browser diagnostics expose rolling median/p95 RTT and agent execution time. Native diagnostics record input RTT/execution samples. These are measurements from actual sessions; tests use synthetic clocks and must not be presented as production speed evidence.

Older agents keep the compatibility HTTP path. The browser serializes compatibility input and rejects stale local work; the server expires input commands after one second. Full improvement requires replacing the tested PC agent with 2.6.12. Existing devices/credentials are retained by the normal upgrade installer; verify that on a test PC before wider rollout.

## Release order
1. Review the PR and CI, including Windows compilation/policy tests and browser regressions.
2. Deploy dashboard/server 2.5.2 using the existing PowerShell release process, without running migrations.
3. Build agent 2.6.12 on Windows using agent/windows-native/Build-RelayDeskTestMsi.ps1 for a controlled test, or build-release.ps1 -BuildMsi -CertificateThumbprint <your production certificate> for production signing.
4. Install/upgrade one test PC. Verify reconnect, company isolation, view-only denial, control takeover, and expiry/suspension during control.
5. Confirm the viewer says Live input/Input RTT, compare median/p95 timings while typing/clicking/dragging/scrolling, and separately observe visible response. Test modifier keys, punctuation, repeat, focus loss and lost network. There must be no duplicate clicks, stale replay or stuck keys.
6. Publish matching RelayDesk-Setup.exe, release.json and RelayDesk-Bootstrap.exe from that same build only after Windows validation. Existing agents do not automatically upgrade just because the installer is published.
7. The separate native technician viewer also needs the updated client build. Its video renderer/native dependency packaging remains unchanged; validate that client on Windows separately.

No production deployment, database mutation or installer publication is performed by this PR. Real Windows input injection and perceived response require end-to-end testing on the user's PCs. Development signing remains labelled as such; production signing requires the user's certificate.

## Rollback
Preserve the old release and installer. Deploy the previous Worker and restore the prior validated agent/client if necessary. This code-only release needs no database restore. The normal durable command path remains for privacy, clipboard, files, operations and legacy agents; its existing authorization and consent rules remain active.
