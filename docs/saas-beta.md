# SaaS beta review

This change adds manual subscription administration and company workspaces to
the existing dashboard. Payment collection, invoices, payment-provider webhooks,
and automatic renewals are not implemented. Do not represent manual activation
as a successful payment.

## Completed behavior

- The platform administrator creates companies and single-use administrator
  setup links, configures plan capacity, and records manual subscription changes.
- Company administrators see their own devices, accounts, groups, sessions,
  audit history, recordings, automation, and security and recording policies.
- Trials and subscription expiry gate new enrollments and remote actions.
  Existing agent credentials and health reporting remain available, as do safety
  release commands and read-only reports.
- Database triggers enforce capacity, prevent device/account company moves,
  reject plans below current usage, and preserve an active company administrator.
- Revision checks reject stale or competing subscription changes.

## Migration and review boundary

`0017_saas_beta.sql` is additive. Existing resources remain in the `global`
workspace. The earliest active existing administrator (ordered by `created_at`,
then `id`) receives platform privileges; other administrators do not. Review that
selection against the intended operator before any approved production rollout.
New installations grant the bootstrap administrator platform privileges.

This branch builds on the native-viewer branch and its migration 0016. Review the
SaaS PR against `feature/native-viewer` so unrelated native changes stay in PR #1.
After that dependency is merged, retarget the SaaS PR to `main` and rerun CI.

No deployment or production migration is part of this review. Production
migrations require the user's approval. Before an approved rollout, take a
database backup, verify the intended platform operator, and validate existing
agent credentials and administrator login in a separate staging environment.

## Validation

- `npm run check`: passed after updating the native credential-revocation fixture
  to include a backup administrator, respecting the new last-admin invariant.
- All 18 migrations applied successfully using local Cloudflare D1 (Wrangler
  4.92.0), including 0017. The integration suite also checks migration of seeded
  legacy data, preserved secrets, and assignment of exactly one platform admin.
- SaaS API integration covers cross-company denial, permissions, scoped policies,
  reports, concurrent capacity and revision checks, onboarding link replay and
  rotation, expiry, manual renewal, and continued agent health reporting.
- Local browser checks were blocked: Playwright's Chromium executable was absent
  and downloading it returned corrupt archives. Desktop/mobile creation,
  activation, dialogs, overflow, and runtime-error checks are included in CI but
  must pass before the dashboard is considered browser-verified.

## Pending

- Review and pass GitHub CI, including browser screenshots and local D1 checks.
- Verify staging login/onboarding and legacy-agent behavior before rollout.
- Select pricing and a payment provider before implementing checkout, invoices,
  verified webhooks, and automated billing/renewal. This beta has no provider
  credentials or pricing assumptions.
- Obtain approval before production migrations and deployment.
