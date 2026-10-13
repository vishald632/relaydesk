# RelayDesk staged automatic updates · Agent 2.6.3

This release adds an opt-in, signed automatic-update system. It is disabled after migration so uploading a package cannot unexpectedly update the fleet.

## Deployment order

1. Apply `drizzle/0014_native_update_rollout.sql` to the production D1 database.
2. Deploy dashboard/Worker 2.4.0.
3. Build Agent 2.6.3 with `Build-RelayDeskTestMsi.ps1` for controlled testing, or the organization certificate for production.
4. In **Enroll device**, publish the full `RelayDesk-Setup.exe` with its matching `release.json`. Publish the small bootstrap separately.
5. Install 2.6.3 manually on the first test device. Older versions do not contain the elevated automatic-update engine.
6. In the device drawer, set that computer to **Canary**.
7. Open **Automation → Staged automatic updates**, enable rollout with **General fleet percentage = 0** and **Pause after failures = 1**.
8. Publish the next signed version to exercise the automatic path.

## Safety behavior

- A device receives an expiring, device-bound R2 download URL.
- The LocalSystem service downloads both the target setup and the previous setup when available.
- SHA-256, the Windows Authenticode chain, and the exact publisher thumbprint must all pass.
- MSI installation runs silently through the already-approved Windows service.
- The new service and per-user desktop worker must produce a fresh authenticated heartbeat.
- If an active desktop worker is unhealthy after five minutes, the saved signed previous setup is launched.
- Devices with a failed, rolled-back, or completed attempt are not offered the same release again.
- The global rollout automatically pauses at the configured failure threshold.
- A device in **Hold** never receives automatic releases.

## Production test matrix

Test on clean Windows 10 and Windows 11 VMs: successful canary update, restart during download, network interruption, wrong hash, wrong signer, MSI failure, no signed-in user, desktop-worker failure, rollback, and global auto-pause. Development signing is suitable only for your controlled machines; it does not establish public SmartScreen reputation.
