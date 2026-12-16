# Dashboard 2.5.47 — startup and bootstrap database work

Builds on 2.5.46. Native Agent remains 2.6.15. No installer, schema migration or browser transport change.

Device and direct/group permission results are shared only within the current HTTP request. Bootstrap and control acquisition no longer reread the same device; separate requests still observe disabled accounts, revoked devices, changed permissions and subscription restrictions immediately. Internal permission columns are removed from the device object.

Startup reads expired viewers and current control in one database batch. If pruning removes stale sessions, control is reread after cleanup before acquisition. Stream activation and its resulting state are read in one transaction while preserving generation guards. Viewer registration enforces capacity and session ownership in one INSERT/UPSERT RETURNING statement; rejected requests retain diagnostic ownership checks. Compatibility commands and audit writes remain awaited, and capture is notified only after viewer registration and access/control checks.

The same SQLite-backed Worker flows were compared against 2.5.46 with an artificial 20 ms delay per database binding call:

| Request | Before trips | After trips | Before ms | After ms |
| --- | ---: | ---: | ---: | ---: |
| Cold bootstrap | 5 | 4 | 109 | 84 |
| Cold startup | 15 | 11 | 315 | 233 |
| Repeat bootstrap | 5 | 4 | 104 | 84 |
| Repeat startup with an active viewer | 12 | 9 | 249 | 189 |
| Warm resume with no remaining viewers | 12 | 9 | 249 | 188 |

These are controlled request measurements, not physical time to first video. Preparation/subscription binding-call counts do not increase. The user's latest 2.5.46 warm-resume report showed a first frame at 10.391 seconds; a new physical Chrome cold/repeat comparison is needed after deployment.

Regression coverage includes session cleanup and control snapshot invalidation, atomic viewer ownership/capacity, competing controllers, direct and group grants, immediate permission revocation, company isolation, plan restrictions, browser preparation/subscription and durable startup bookkeeping. SQLite test adapters now return SELECT rows from atomic batches, matching the D1 result shape. The full project check and production evidence are recorded separately.

Deployment must preserve existing production variables, secrets, bindings, schedules, accounts and devices. No database relocation or network/ICE change is included.
