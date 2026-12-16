# RelayDesk 2.5.8 — compact viewer workspace

## Changes

The viewer header retains the device name, control ownership and one fullscreen action. Host/Windows/agent metadata, online state, leave-viewer and optional native-client launch move into Connection. The redundant Browser viewer badge is removed.

One toolbar contains Fit, Tools, Connection, Connect/Disconnect and a manual collapse button. Touch-capable devices also expose touch mode and Keyboard. Desktop users can open the same remote keyboard from Tools > Input. A Controls button reopens the collapsed toolbar on both desktop and mobile.

Tools contains Display, Input, Clipboard, Files, Privacy, Operations and Recording. Display combines monitor/quality/scaling/cursor settings. Files and Operations load their data only when opened. Opening display settings no longer loads operations, transfers and health. Power and device lifecycle actions are collapsed under Operations; Connection retains statistics, diagnostics, logs and device metadata. Existing input, consent, permissions and safety restoration handlers remain in use.

Control setup is guarded against repeat initialization. There is one live toolbar in the interface; a toolbar that appears inside the captured remote image may be a remote viewer window and cannot be removed by deleting local controls. This update does not claim a connection-time or input RTT reduction.

## Validation

Full application and existing viewer/input/scroll/safety regressions. Browser fixture checks exercise desktop 1440x1000, touch portrait 390x844 and touch landscape 844x390 in Chromium, Firefox and WebKit. They verify unique IDs, responsive bounds, touch-specific controls, consolidated settings, no unrelated menu fetches, keyboard tab navigation, fullscreen/fallback, collapse/reopen, Connection metadata and both themes. Screenshots are captured for visual review.

Browser fixture checks do not certify real Windows capture/input or physical iOS/Android fullscreen and soft-keyboard behavior. Verify those on one real session after deployment. This release uses manual collapse, not an automatic disappearing toolbar.

## Deployment and rollback

Dashboard/Worker 2.5.8 only. No database migration, installer publication, agent update or Windows restart. Keep the installed agent; this release does not automatically upgrade older agents.

Extract the ZIP to a new folder and run Deploy-Viewer-Cleanup.ps1. It validates checksums, runs checks, verifies existing migration history, backs up D1, dry-runs and deploys. Keep the previous working ZIP for rollback by deploying its code; no database restore is needed for this change.

After deployment, confirm Dashboard 2.5.8. Open a real remote screen and verify click/type/scroll, desktop and touch controls, fullscreen, each Tools tab, Connection diagnostics/repair, privacy restoration, Disconnect and leaving the viewer. Check that collapsing controls leaves a reachable Controls button.
