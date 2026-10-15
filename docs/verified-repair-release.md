# RelayDesk 2.5.7 — diagnosis and verified video reset

## Behavior

Diagnose reads recent authenticated, device-scoped health reports. It does not send the native `diagnose-repair` command or reset video. Reports identify offline controller/video engine, local pause, missing relay configuration, standby and reported relay errors. Publisher readiness is explicitly distinguished from playable video.

Reset video is separate, named for the exact operation supported by existing agents, and asks for confirmation before interrupting active viewers. It refreshes diagnosis when needed, blocks local pause/offline controller/missing relay configuration, queues the existing command, then polls its returned command ID. Pending/claimed/running/approved are not completion. Failed/denied/expired/cancelled and timeouts are reported without automatic requeue.

After confirmed command completion, an active local WebRTC viewer must have a ready publisher, connected peer, playable video element and increasing decoded-frame counts before the UI reports verified recovery. Without an active viewer in the same window, the UI reports completed reset with video recovery still unverified. Static frame counts and server readiness alone cannot produce success.

The drawer uses operations entitlement plus role/device control permission for reset; it no longer requires the remoteControl or remoteView plan feature. Server authentication, subscription, device scope, native capability and controller-online checks remain enforced. Diagnosis remains available as a read-only health check to users who can view device metadata.

## Compatibility and verification

Dashboard/Worker update only. Agent 2.6.12 does not need reinstalling, and existing 2.6.x agents that support diagnose-repair can execute this video reset. No schema migration, installer publication, Windows reboot, service repair or certificate changes are included.

Tests cover read-only diagnosis, cancellation, paused/misconfigured prerequisites, command failure/timeout/approval, no-viewer honesty, advancing vs frozen frames and device-switch isolation. API tests cover operations-only authorization, cross-company denial and no commands from diagnosis. Rendering tests cover plan/role/device/offline restrictions. Browser fixture checks exercise Diagnose without issuing POST /repair across Chromium, Firefox and WebKit. Actual Windows video reset/recovery still requires one controlled PC test after deployment.

## Deployment and review

Extract the release ZIP into a new folder and run Deploy-Verified-Repair.ps1. The script validates checksums, runs application checks, verifies existing schema history, backs up D1 and performs a dry run before deployment. Keep the previous working ZIP for code rollback; this release needs no database restore.

On one test PC: connect and click Diagnose while video works; it must not interrupt input/video. Click Reset video and cancel; no command should be queued. Confirm a reset, observe command progress and reconnecting video; success requires newly decoded frames. Also reset from the dashboard without local video and verify that it does not claim video recovery. Test a view-only account and an operations-only plan, then review failed/offline behavior. Confirm Dashboard 2.5.7.
