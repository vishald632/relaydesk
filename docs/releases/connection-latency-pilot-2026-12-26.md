# RelayDesk connection latency pilot: browser and server critical path

Baseline: instant-connect candidate `89d8d9fedace8272b5dad2e8939d021625055d1b` (dashboard 2.5.51, controlled-test agent 2.6.22). This is additive staging work, not a production deployment, agent signing change, or fleet rollout.

## Observed real-world baseline

The owner's two browser speed reports measured 10.446 seconds first frame (cold, generation 3) and 7.911 seconds on warm resume (same generation). The latter measured publisher ready at 3.704 s, subscribed at 6.292 s, answer accepted at 7.878 s, and first frame at 7.911 s. Fresh SFU subscription took 2.585 s, including 1.472 s track creation; individual D1 calls commonly measured about 180–220 ms. The reports identify dashboard 2.5.51, not the installed agent. The raw owner reports, device identifiers and browser details are not included in this repository.

## Changes

* Run independent, request-local, read-only plan, device, and scoped viewer snapshot checks concurrently on start, bootstrap, subscription and answer. Preserve the original error precedence and wait for every check before SFU calls or mutations. No cross-request authorization cache, persistent access expansion, or D1 schema change.
* Atomically register an attaching viewer and renew the current stream lease with generation, pause, ownership/session, expiry and support-grant guards. No successful viewer registration means no renewal.
* Scope the negotiation track lookup to its viewer's device and owner. Guard media-only receiving session assignment against viewer close, pause, generation replacement, expiry, and a conflicting assignment during SFU allocation.
* On warm startup only, consume a generation-matched publisher-ready notice received within 2 seconds. Skip an otherwise redundant status poll. The media subscription route still independently checks authorization, publisher state and stream generation. A single explicit pre-allocation not-ready rejection falls back to fresh polling; never retry an ambiguous SFU mutation on the basis of a notification. Missing, stale, mismatched or negative notices retain polling. Cold-start parallel transport and existing local-pause, disconnect, control and signing behavior stay unchanged.
* The speed report identifies `connectionPipeline: warm-signal-v1`, the reported agent version (or null), and receiver preparation/readiness/fallback timings. No screen contents, SDP, ICE credentials or account secrets are added.

## Controlled comparison and limitations

The existing SQLite/D1 adapter benchmark, using 80 ms artificial delay per binding call and a simulated SFU, compared the exact pre-change candidate and this implementation. Representative single isolated run:

| Request | Before | After | Binding calls |
|---|---:|---:|---:|
| Cold bootstrap | 332 ms | 246 ms | 4 → 4 |
| Cold start | 825 ms | 748 ms | 10 → 10 |
| Warm resume start | 589 ms | 411 ms | 7 → 6 |
| Warm receiver preparation | 423 ms | 247 ms | 5 → 5 |
| Warm video subscription | 413 ms | 249 ms | 5 → 5 |
| Warm answer | 248 ms | 171 ms | 3 → 3 |

Concurrent reads reduce the critical path even where call counts do not change. These are individual simulated request measurements, not an end-to-end speed claim; overlapping stages cannot be added together to determine time saved. Real D1 binding behavior, Cloudflare SFU track creation and network conditions still affect latency. A completely closed browser window cannot retain its active peer, so a new authorized receiver/negotiation is still necessary. The upgrade does not keep customer screen capture active outside the approved viewer session.

## Verification and release

Run the complete CI suite for the candidate commit, including browser engines. The targeted local viewer lifecycle checks cover valid, stale, wrong-generation, negative and cold notices, authorized subscribe/answer, not-ready fallback, pause, denial, and ambiguous conflict. The database benchmark asserts lower warm binding-call budgets, guarded lease renewal, pause during SFU allocation and no SFU contact after permission revocation.

On the isolated preview with the already-tested controlled agent, record five cold and five warm connections under the same network, monitor and browser conditions. Confirm `connectionPipeline: warm-signal-v1` and `reportedAgentVersion` in new speed reports. Check control exclusivity, view-only, pause, monitor switching, disconnect/reconnect, and idle resource use. Compare median and worst first-frame times. Existing production remains on its current version until explicit promotion approval; retain the old version for rollback. Do not bypass production signing requirements or direct the test agent at a different server by changing its existing enrollment.
