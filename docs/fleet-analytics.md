# Fleet analytics (release candidate)

Open **Devices**. Fleet totals are above the list; click a device name to expand its inventory, usage, health, history and existing authorized device actions without leaving the list. The analytics are read-only, company-scoped and respect technician device/group grants. Analytics refresh while the Devices page is visible every 30 seconds. Expanding a row does not trigger an update, restart, scan, or remote connection. The existing View only and Connect actions retain the stable viewer negotiation path; relay status distinguishes publisher readiness from verified received frames.

- **Resource usage:** latest reported CPU utilization (new native agent), used physical RAM, occupied disk capacity per fixed disk, and report timestamp. Missing values are shown as unavailable; 90% or higher on a fresh report is flagged. Disk space is not I/O utilization.
- **Connection quality:** the WebRTC viewer reports at most once per minute during playable video, using actual decoded FPS, selected media transport round-trip time and interval packet-loss counters. Missing counter data is not zero loss. RTT is not end-to-end input latency. HTTPS fallback and native technician viewer have no comparable browser RTP data.
- **Agent distribution/update progress:** accessible active devices, grouped by reported agent version and actual update status against the published release. No rollout configuration or signing gates are changed.
- **Availability:** current observed contact state and uptime at the last inventory report. An authenticated heartbeat after a reporting gap records the prior observed contact and resumed contact. These are not power-state measurements, and an ongoing outage is represented by last contact rather than a completed gap.
- **System health:** latest agent service/process health summary, local Windows Update reboot-required flag, and last successful install if Windows exposes it. No online scan, missing-patch enumeration, or update installation. Windows Update indicators are cached for 15 minutes in the new native agent. CPU utilization is derived from system-time deltas between heartbeats; the initial sample is unavailable.

Connection quality and resumed-contact events reuse the existing connection-events table, scoped to the authenticated workspace and device grant. Reads are capped at 100 newest events per category and seven days; the existing cleanup policy applies, with added scheduled cleanup. Data collected before this release cannot be reconstructed. Existing agents continue to report current inventory and health. New native telemetry requires a separately built, trusted and pilot-tested agent release; do not distribute the development build or disable production signing checks.

## Verification before release
- Run npm run check, including the fleet analytics API regression check; run the admin browser suite on Chromium, Firefox and WebKit.
- Test an existing agent, fresh Windows test agent, missing data, offline/reconnect, tenant and restricted technician access.
- Verify Windows CPU readings against Task Manager across two heartbeats; compare the local Windows Update indicators and confirm no scan or install was initiated.
- Check two simultaneous remote sessions and stable/static screens; verify correct handling of absent RTP fields.
- Retain current Cloudflare deployment for rollback. Deploy dashboard only after checks pass; package and qualify the next native agent separately.
