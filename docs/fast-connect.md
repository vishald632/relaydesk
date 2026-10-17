# RelayDesk 2.5.22 — Connection startup, first pass

This is a server-only upgrade on top of dashboard 2.5.21. Keep Native Agent 2.6.14. No installer publication, database migration or new Durable Object binding is required. The existing SIGNAL_HUB class/binding hosts a reserved credential coordinator instance as well as the existing per-device signal/input hubs.

## Changes

- Cold Worker instances reuse short-lived TURN credentials through a shared, SQLite-backed Durable Object cache, instead of independently asking the provider. The existing agent idle polling and dashboard ICE prefetch can warm this shared cache before Connect. An isolate-local cache remains the fast path.
- Concurrent requests share one issuance. A Durable Object eviction reloads persisted credentials. Credentials refresh with five minutes remaining while still-valid credentials are served immediately; credentials with less than 90 seconds remaining are never served. Failed refresh attempts back off for 30 seconds. API tokens are never persisted or sent to clients. Configuration fingerprints include both key ID and token, so rotation invalidates the cache.
- Missing or older coordinator bindings retain the direct provider path. Explicit upstream failures or coordinator timeouts do not trigger a duplicate provider request. Redirects are not followed. The existing STUN fallback remains available to callers when TURN is unavailable.
- Once access, control and viewer ownership have been confirmed, a cold-start request wakes the agent before compatibility bookkeeping and the stream-start audit finish. The HTTP response still waits for audit completion. Authentication and permission decisions remain per request.
- Server-Timing includes TURN credential time on timed connection requests and the ICE endpoint. Existing viewer startup stages and agent logs remain available for comparison.

## Limits

This does not change the media architecture, native/browser ICE candidate waiting, codecs, agent command polling, or the 60-second muted warm-standby policy. A never-used or newly rotated TURN configuration still needs its first provider request. Cache or provider outages can still cause fallback or connection failure on restricted networks. Actual startup improvement depends on the network and the stage that caused the previous delay; no production speed measurement or guaranteed connection time is claimed.

## Deploy and review

Extract the full release into a new folder and keep the previous ZIP. With Node.js 24+, run Deploy-Fast-Connect.ps1. It verifies hashes, installs dependencies, runs local checks, signs into your Cloudflare account, checks migration history through 0020, exports a database backup, validates and publishes the Worker. It applies no migration and publishes no agent binary. Existing Worker secrets remain in place. Reconcile any deliberate wrangler.toml changes before publishing; supplied public signup and mandatory administrator MFA settings remain staged off.

Measure at least five first connections after more than 60 seconds disconnected, then five reconnects within 60 seconds. Record click-to-first-frame and input readiness separately. In Connection/Diagnostics, compare viewer_bootstrap, start_accepted, publisher_ready, subscribed, browser_candidates_ready, answer_accepted and first_frame. Agent logs distinguish capture_started, peer_initialized, candidates_ready, sfu_published and transport_connected. Confirm input, scrolling, clipboard, uploads/downloads and local Pause still work. Review physical Windows/mobile behavior after deployment.
