# RelayDesk 2.5.24: fewer connection database round trips

The uploaded production speed report recorded a 17.294-second cold connection.
Publisher readiness was observed at 11.417s, browser transport readiness at
11.723s, subscription at 15.317s and final answer acceptance at 17.279s.
The first displayed frame followed 15ms later. The parallel path worked, but
database access still contributed substantial request time: subscription reported
1647ms of reads and 659ms of writes; the final answer reported 1334ms of reads.
These observations identify database access overhead, not its physical cause.
They do not distinguish query execution, queueing and cross-region round trips.
The report contains no individual SQL execution timings or verified D1 location.

This release targets actual binding calls instead of another media change:

| Route | 2.5.23 calls | 2.5.24 calls |
| --- | ---: | ---: |
| Startup state | 7 | 3 |
| Prepared video subscription | 13 | 8 |
| Final media answer | 7 | 3 |
| Viewer keepalive | 16 | 6 |

Counts are measured against both Worker versions using the same real SQLite
fixture and authentication policy. The activity timestamp is fresh in that
fixture; production's periodic activity refresh may add a write. Conditional
recovery, native sessions and non-administrator permissions can add calls.
Counts are database binding round trips, not browser requests or SQL CPU times.

## Changes and authority

- Password authentication reads the session, active technician and workspace IP
  policy in one indexed join. Revoked/expired sessions, disabled accounts,
  password changes and IP restrictions are still checked in the database on
  every request. MFA and recent-reauthentication policy remain unchanged.
- Device authorization results are reused only within one measured realtime
  HTTP request, keyed by principal, session, workspace, device and capability.
  No authorization result persists into the next request; a view grant cannot
  satisfy a control check.
- Viewer, stream, track and viewer count are read in one snapshot for subscription
  and answer. Owner, security session, expiry, generation, control mode and
  subscriber identity checks remain. Atomic negotiation claims and the fresh
  post-SFU generation check remain separate.
- Startup state joins its stream and current control lease in one read. It
  ignores expired control leases without deleting them on each poll. Control
  acquisition and ordinary cleanup retain their existing expiry behavior.
  Authentication activity refresh may still write periodically.
- Keepalive batches three guarded lease updates in one D1 transaction. Every
  update requires the same live generation, so stopped/paused/replaced streams
  cannot renew viewer or control leases. The browser requests a compact response
  containing stream readiness and control instead of a full health report.
  Older/native clients still receive the full response unless they opt in.
- SaaS access reads now use the timed helper, and keepalive is included in
  startup measurement. Server-Timing adds `db_roundtrips` and `db_statements`
  counts in description fields, plus `db_slowest` duration. Query texts, tokens
  and credentials are never returned. Read durations can overlap and are not
  additive wall-clock totals; counts describe the instrumented helper calls.

No database migration, authentication bypass, read replica, database relocation,
new binding, native installer or media protocol change is introduced.
Keep Native Agent 2.6.14. Deployment requires the schema through migration 0021.

## Validation and measurement

`scripts/test-connection-db-latency.mjs` enforces binding-call budgets, timing
header accuracy, read-only expired-control behavior, guarded keepalive updates,
immediate permission revocation and immediate account disablement. Existing
integration tests cover tenant isolation, session revocation, MFA, stale
publishers/subscribers and concurrent viewer limits.

The optional comparison mode imports a separately extracted 2.5.23 Worker and
applies an equal artificial delay to each database call. With 40ms delay, the
local comparison recorded startup-state 284→123ms, subscription 528→326ms,
answer 284→123ms and keepalive 569→245ms. These are artificial fixture results,
not production measurements or a promised reduction from 17.294 seconds.

Cloudflare documents batch transactions and their round-trip reduction:
https://developers.cloudflare.com/d1/worker-api/d1-database/

After deployment, confirm Dashboard 2.5.24. Reproduce a cold connection after
more than 60 seconds disconnected, then download the speed report immediately.
Compare total first-frame time, subscription and answer durations, database
round-trip counts and slowest database call. Test warm reconnect, mouse,
keyboard, scrolling, clipboard, file transfer and local Pause on your actual
Windows device and phone. If individual database calls remain slow, investigate
actual D1/Worker location and execution/queueing metrics as a separate measured
step. This release does not claim to make network or agent capture time zero.

The supplied deployment script verifies source hashes, runs checks, reads
migration history, exports a private D1 backup, validates deployment and then
publishes. It applies no migration. Preserve existing secrets and encryption
key; public signup and mandatory administrator MFA remain configured as in the
preceding staged release. Keep the previous source ZIP for Worker rollback.
