# Pricing and edge assets candidate — 2026-12-29

This is a source candidate, not authorization to publish discounts or change payment mandates. The additive 0035 migration creates hidden rows and preserves all existing subscriptions. Until activation, the public catalog and signup remain unchanged.

## Razorpay mapping

Create distinct test-mode plans at the exact INR price and billing frequency, interval 1. Map each RelayDesk ID to the corresponding Razorpay plan ID, preserving legacy mappings. Do not commit keys or secrets. Live-mode IDs are separate.

| RelayDesk ID | Price | Frequency | Checkout cycles |
| --- | ---: | --- | ---: |
| starter_regular_month_v2 | ₹499 | month | 12 |
| starter_regular_year_v2 | ₹4990 | year | 3 |
| starter_launch_month_v2 | ₹299 | month | 3 |
| starter_launch_year_v2 | ₹2990 | year | 1 |
| team_regular_month_v2 | ₹999 | month | 12 |
| team_regular_year_v2 | ₹9990 | year | 3 |
| team_launch_month_v2 | ₹499 | month | 3 |
| team_launch_year_v2 | ₹4990 | year | 1 |
| business_regular_month_v2 | ₹2499 | month | 12 |
| business_regular_year_v2 | ₹24990 | year | 3 |
| business_launch_month_v2 | ₹1499 | month | 3 |
| business_launch_year_v2 | ₹14990 | year | 1 |

Launch monthly terms end after three payments; annual terms end after one payment. Require fresh customer consent at the regular price. Do not silently increase a mandate. No charge or mandate is created by a free trial.

## Required before publishing

- Wire the verified-email trial path to the private trial plan and enforce seven-day access and safe expiration.
- Enforce workspace-wide concurrent unattended viewer limits atomically (one trial/Starter, two Team, four Business) in browser and native paths, without altering legacy entitlement. Test stale/reconnect, expired and simultaneous reservations.
- Add atomic launch entitlement/usage accounting (first 100 paying businesses or 60 days after activation, no repurchase), the monthly/yearly public catalog, and verified provider mapping. Preserve prior paid mandates and invoices.
- Confirm test checkout, amount/frequency, renewal/cancellation, webhook signature/idempotency, trial abuse and capacity, expiry, UI and migration tests before any live-mode mapping.
- Static assets publish fingerprinted build output only; all dashboard HTML remains Worker authenticated. No HTML/source maps/server code uploaded. Review Cloudflare placement and live asset headers in isolated preview.

No production migration or deployment has been performed by this candidate.
