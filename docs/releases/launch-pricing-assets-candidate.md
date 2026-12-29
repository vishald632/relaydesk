# Pricing and edge assets candidate — 2026-12-29

This is a source candidate. The merchant approved annual amounts ending in ₹999 and supplied live plan IDs. No production deployment or payment mandates are authorized by this file. The additive 0035 migration creates hidden rows and preserves all existing subscriptions. Until activation, the public catalog and signup remain unchanged.

## Razorpay mapping

Create distinct test-mode plans at the exact INR price and billing frequency, interval 1. Map each RelayDesk ID to the corresponding Razorpay plan ID, preserving legacy mappings. Do not commit keys or secrets. Live-mode IDs are separate.

| RelayDesk ID | Price | Frequency | Checkout cycles |
| --- | ---: | --- | ---: |
| starter_regular_month_v2 | ₹499 | month | 12 |
| starter_regular_year_v2 | ₹4999 | year | 3 |
| starter_launch_month_v2 | ₹299 | month | 3 |
| starter_launch_year_v2 | ₹2999 | year | 1 |
| team_regular_month_v2 | ₹999 | month | 12 |
| team_regular_year_v2 | ₹9999 | year | 3 |
| team_launch_month_v2 | ₹499 | month | 3 |
| team_launch_year_v2 | ₹4999 | year | 1 |
| business_regular_month_v2 | ₹2499 | month | 12 |
| business_regular_year_v2 | ₹24999 | year | 3 |
| business_launch_month_v2 | ₹1499 | month | 3 |
| business_launch_year_v2 | ₹14999 | year | 1 |

Launch monthly terms end after three payments; annual terms end after one payment. Require fresh customer consent at the regular price. Do not silently increase a mandate. No charge or mandate is created by a free trial.

## Preview activation and required validation

Enable `RELAYDESK_FREE_TRIAL_ENABLED=true` and `RELAYDESK_NEW_CATALOG_ENABLED=true` only in isolated preview. Set `RELAYDESK_LAUNCH_START` to the agreed UTC campaign start; offer capacity includes unresolved unpaid checkout reservations, which fail closed until reconciled. No production flag or key has been changed. Live provider IDs are fixed identifiers, not credentials. Confirm all 12 via authenticated read-only Razorpay plan lookups, especially the Business Launch Monthly ID transcribed from the dashboard screenshot. Preview must use separate test IDs.

Before production:

- Verify the implemented email-link path creates an active seven-day trial with no provider transaction, expiry, and one-use link protections.
- Validate workspace-wide concurrent unattended viewer admission atomically (one trial/Starter, two Team, four Business) in browser and native paths, without altering legacy entitlement. Test stale/reconnect, expired and simultaneous reservations.
- Validate atomic launch entitlement/usage accounting (first 100 paying businesses or 60 days after activation, no repurchase), the monthly/yearly public catalog, and verified provider mapping. Preserve prior paid mandates and invoices.
- Confirm test checkout, amount/frequency, renewal/cancellation, webhook signature/idempotency, trial abuse and capacity, expiry, UI and migration tests before any live-mode mapping.
- Static assets publish fingerprinted build output only; all dashboard HTML remains Worker authenticated. No HTML/source maps/server code uploaded. Review Cloudflare placement and live asset headers in isolated preview.

No production migration or deployment has been performed by this candidate.
