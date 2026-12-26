# RelayDesk instant-connect controlled pilot — 2.6.22

Dashboard 2.5.51 + native agent 2.6.22, stacked on the Fleet Analytics PR #69. This is an isolated controlled-test candidate, not a production-signed customer installer. The existing 2.6.21 installer and live Worker must remain available for rollback.

## Phase 1: already-enrolled owner's Windows test PC

1. Test baseline 2.6.21 first using a **separate technician browser/PC**, not the desktop being viewed. Record at least five first-frame times after fully closing the viewer and allowing its standby lease to expire. Then perform five short reconnects within the standby lease. Compare the same display, quality settings and network. Use the viewer's diagnostics and startup timings; simulated tests are not measured screen latency.
2. Download the successful Windows build's `RelayDesk-2.6.22-Controlled-Test-Installer` artifact from the reviewed candidate commit. Verify the GitHub artifact digest, extract both ZIP layers, and use the signed controlled-test installer only on the owner's approved test PC. Keep the 2.6.21 package for rollback. Development signing is not production signing.
3. On the already-enrolled account, use the approved upgrade option from the setup wrapper (`--upgrade`) and accept the Windows administrator prompt. Do not enter a new enrollment code, delete the DPAPI configuration, change Windows policy, disable security, or use the service rollout flag. Confirm ProductVersion 2.6.22, RelayDeskAgent Running/Automatic, and that the same existing device returns online. Review setup-last.log if anything fails. Never send enrollment secrets or unredacted logs containing credentials.
4. Repeat the same first-frame and reconnect trials. Check monitor switching, cursor, typing, click and drag, disconnect, user pause and reconnect. On no authorized viewer, preparation must not initiate screen capture or SFU publication. Check Task Manager for idle CPU/memory. Treat the result as agent-only until the candidate dashboard is deployed on the existing isolated preview; old production Worker behavior is unchanged.

## Phase 2: combined isolated preview

Use the original preview resources/secrets directory and the reviewed `Deploy-Staging.cmd` from the candidate checkout. Never use production D1, R2, security keys, payment credentials, or the production deployment hook. Existing preview resources are preserved; the runner checks their identity and migration history.

For actual video, create a **separate** Cloudflare Realtime SFU application and TURN key for preview. The saved private preview secrets JSON can optionally contain all four keys: REALTIME_SFU_APP_ID, REALTIME_SFU_BEARER_TOKEN, REALTIME_TURN_KEY_ID, REALTIME_TURN_API_TOKEN. Do not reuse production credentials or commit/share secret values. Partial media configurations are rejected. Preview signup remains disabled. Cloudflare Realtime usage may incur charges; monitor the separate test resources and remove them when no longer needed.

For a clean preview device (separate VM or spare PC), build a development MSI/Setup on an approved Windows development machine with the original preview origin: `Build-RelayDeskTestMsi.ps1 -ServerUrl <preview-origin>`. Do not point a production-enrolled device at preview or overwrite its enrollment. The ordinary CI artifact is for the existing production-enrollment agent-only pilot, not fresh preview enrollment. Verify the expected preview origin before entering its short code. Keep the production installer publication and fleet policy untouched.

From preview, verify the device's readiness transitions, live fleet invalidations, cold/warm timings and reconnects, same-mode repeated Connect focus, multi-monitor selection, exclusive input rights, view-only mode, local pause, revocation, tenant isolation and fallback polling. Use a separate viewer machine/browser. Confirm no unauthorized screen or activity is recorded outside an approved session.

## Release gate

Record actual measured pilot results (median and worst of five trials, network and display, pass/fail) and any remaining faults. CI Windows compile/package tests and Chromium/Firefox/WebKit browser regression tests must pass for the exact candidate commit. Physical Windows 10/11, signed MSI production eligibility, hardware encoding, production bindings, and explicit rollout approval remain separate gates. Do not merge PR #69 or PR #70 or promote production solely on successful CI.
