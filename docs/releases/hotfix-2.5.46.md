# Dashboard 2.5.46 — guarded video preparation and subscription batches

Builds on 2.5.45. Native Agent remains 2.6.15; no installer or migration change.

After SFU transport preparation, channel persistence and the viewer assignment now share an awaited database transaction. Assignment checks the authenticated owner/session, viewer expiry and generation, current active/unpaused stream, the original subscriber identity and the reserved transport. An old receiver is queued for closure only after a successful replacement. Rejected preparations retain their cleanup path.

After SFU media subscription, track persistence and viewer assignment also share one transaction. The assignment checks that the publication/session/generation is still current and that the viewer has not expired or switched receivers while the SFU call was in flight. Rejected allocations are queued for cleanup. These conditions replace a separate stream reread and sequential writes, reducing round trips while tightening race handling.

Browser transport preparation, ICE candidate gathering, SFU request ordering/timeouts, publisher readiness and remote input are unchanged. Permission, licensing and viewer-cap checks remain. No retry of uncertain SFU mutations was introduced.

Validation compares the same 2.5.45 and 2.5.46 SQLite-backed flows with an artificial delay per database binding call. It measures cold and repeat video preparation/subscription separately. In both phases, preparation including synchronous fixture cleanup fell from 10 to 8 round trips, and subscription from 8 to 6. At an artificial 20 ms per binding call, preparation was about 207–210 ms before and 168–170 ms after; subscription was 165–167 ms before and 125–126 ms after. Production background-cleanup timing differs; compare reductions rather than assuming these fixture counts are the browser request counts. It also checks stale preparation, publisher replacement, a newer receiver, viewer expiry, local pause and cleanup. Worker integration and the full project check apply. Fixture measurements are not a guarantee of time to first frame in physical Chrome.

The user's 2.5.45 Chrome report had healthy 1920x1080 playback and a first frame at 14.466 seconds; the SFU track operation itself took 861 ms. Database work was a larger part of setup. Deployment must preserve production variables, secrets, bindings and schedules. Production verification and physical Chrome timings are recorded separately.
