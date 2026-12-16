# RelayDesk 2.5.23: parallel connection startup

2.5.22's shared TURN cache did not improve the user's observed connection speed.
This release changes negotiation order instead. Native Agent 2.6.14 stays installed.

Previously, the browser waited for the publisher to connect before starting its
own WebRTC negotiation. Cold connections now prepare the browser-to-SFU transport
while the Windows agent starts capture and connects its publisher. The browser
then adds the screen to that existing connection. Warm resumes retain the shorter
media-only path to avoid an unnecessary transport negotiation.

Cloudflare's documented reserved `server-events` channel establishes the browser
transport. It carries no RelayDesk input, clipboard, file or desktop content.
After its offer is answered and the browser transport connects, the existing
`tracks/new` remote subscription adds video. Same-session negotiations are
serialized. Publisher readiness still requires the agent's connected report;
publishing SDP and muted standby alone never qualify.

References checked during implementation:

- https://developers.cloudflare.com/realtime/sfu/get-started/connection-patterns/
- https://developers.cloudflare.com/realtime/sfu/api/
- https://github.com/cloudflare/cloudflare-docs/blob/production/public/realtime/static/realtime-api-2024-05-21.yaml

## Safety and fallback

Preparation starts only inside an authorized viewer, after Connect. It uses the
same device permissions, feature/license checks, security session, viewer lease,
generation and connection limit as video. Prepared receivers count toward the
four-viewer limit. The transport never authorizes a desktop subscription before
the publisher is ready. Answering and attaching have atomic phase claims to
prevent overlapping mutations. Closing, replacing, expiring or revoking the
viewer schedules media and reserved-channel cleanup; failures remain retryable.

A failed preparation closes that peer and uses a fresh media-only connection.
If transport connects but video never displays a frame, recovery also switches
to media-only rather than repeatedly using the same preparation path.
Authentication denials stop rather than falling through. Uncertain mutations
are not replayed on the prepared session. This fallback can add time when the
provider or network rejects preparation; acceptance must include restricted
networks, as well as normal connections.

Migration `0021_parallel_viewer_transport.sql` adds two columns to the existing
track table. It changes no account, password, permission or MFA records. The
deployment script validates the release, checks earlier migrations, exports a
private production backup, validates deployment, applies only the pending
additive migration and verifies migration history before publishing. Retain the
previous source ZIP for Worker rollback; the added columns can remain in place.

## Validation and acceptance

The lifecycle fixture holds publisher readiness pending and verifies that the
browser answers its transport offer first. With identical simulated waits of
6 seconds for the publisher and 3 seconds for browser candidates, answer acceptance
changes from 9000ms serial to 6000ms parallel. These are controlled fixture
durations, not measured production results or a promised improvement percentage.

The browser compatibility test runs the actual lifecycle script against a second
local WebRTC peer. It establishes a negotiated DataChannel, withholds publisher
readiness until that transport connects, adds canvas video through a second offer,
and requires real first-frame playback. This checks browser negotiation support;
the local peer does not emulate Cloudflare's complete network/service behavior.

API tests exercise early preparation without a publisher, readiness enforcement,
ownership, duplicate-answer/attach rejection, per-channel errors, receiver reuse
and reserved-channel cleanup. Existing input, clipboard, file transfer, account,
MFA and tenant isolation checks remain required.

After deploying, confirm Dashboard 2.5.23 and test at least five cold connections
(more than 60 seconds disconnected), then five warm reconnects. Record click to
first displayed frame and usable input separately. Diagnostics now include
`transport_candidates_ready`, `browser_transport_ready` and `transport_fallback`.
Compare those with `publisher_ready`, `subscribed`, `answer_accepted` and
`first_frame`. If preparation repeatedly falls back or first-frame time worsens,
keep the previous working release and retain the diagnostics for investigation.
Do not disable authentication, local pause, consent policy or restricted-network
fallback to improve timing.

Physical Windows and phone testing against the actual SFU is still required.
No production speedup is claimed until those measurements are available.
