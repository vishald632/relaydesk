# RelayDesk 2.5.6 — connection startup

This dashboard/Worker release keeps Agent 2.6.12. It requires no schema migration or installer replacement. It includes the product website prepared in 2.5.5.

## Changes

- Subscription lookups shared across service instances within a single startup HTTP request. Every new request reads current subscription and authentication state; billing/mutation routes do not use this memoization.
- Mobile Connect sends its authenticated keepalive start request before navigation. Both requests use the same viewer ID so the new page can safely retry. Offline devices still cannot start a publisher.
- Warm reconnect allocates the receiving SFU session while waiting for the publisher to resume, using the same validated preparation path as cold connection. Failed/expired preparation still falls back to normal subscription.

## Verification and limits

The isolated SQLite cold-start fixture issues 27 SQL statements and one subscription lookup, compared with 29 statements and three subscription lookups before this change. This measures redundant queries, not production network latency.

Targeted API tests check immediate feature downgrade, expiry, missing authentication and revoked-session denial. Lifecycle tests check mobile ordering/lease identity, cold and warm receiver preparation, and existing input/session recovery behavior. Full application and three-engine browser fixture checks must pass before release packaging.

Actual click-to-first-frame improvement needs measurements from the deployed service and real Windows computer. Publisher capture, ICE connectivity, SFU response time and an offline desktop agent can still affect startup. Authentication duration and the 60-second muted warm standby policy remain unchanged.

## Deploy and review

Extract the checked release ZIP, then run `./Deploy-Faster-Connection.ps1` in PowerShell. The script verifies release hashes, runs checks, verifies the existing schema, backs up D1, performs a dry run and deploys. It uses your Cloudflare account; production is not deployed by preparing this release.

Check Dashboard 2.5.6, open an online PC three times after the previous viewer has been closed for more than 60 seconds, then reconnect three times within 60 seconds. Record click-to-first-frame and the Startup diagnostics stages for each attempt. Test mobile navigation, view-only access, typing, scrolling, closing and reconnecting. Also check a revoked login and an account without remote access remain denied.

Keep your last known working ZIP. For rollback, extract that release and run its deployment script; do not restore the database for this code-only change. No installer replacement is needed.
