# RelayDesk dashboard 2.5.0

## Implemented

- Customers see their assigned plan, price if configured, usage, expiry in local
  time, included features and customer-safe history. Other plans, private billing
  references, company management, installer publishing and rollout controls are
  restricted to the platform owner.
- Owners configure plan capacity, trial duration, price in minor units, currency,
  billing interval and feature switches. All customer features default to enabled
  for existing and new plans. Existing roles, company policy, device permission
  and reported agent capabilities remain authoritative.
- Backend gates protect viewing/control, native launch, screen blanking, local
  input blocking, clipboard, transfers, recording/downloads, automation,
  operations, Wake-on-LAN and enrollment. Agent command delivery and privileged
  service authorization recheck plan access. Turning safety controls off and
  closing viewers remain available after restrictions.
- Plan/subscription changes cancel restricted queued commands, revoke affected
  native launches, stop disabled remote streams, release control and queue safe
  restoration commands. Changes to browser control visibility refresh within
  30 seconds; backend checks do not depend on browser refresh.
- Dark, Light and System themes cover dashboard, viewer chrome, login/reset,
  setup and customer enrollment/support pages. The preference survives reloads
  and synchronizes across tabs. Video content itself is not recolored.
- Plans are named Starter, Team and Business. Real trials still display as
  trials. Development certificate and native-preview notices remain accurate.
- Enrollment preparation identifies the receiving company/device and code
  expiry. Launcher preparation respects enrollment feature restrictions.
- Owner release-readiness reports show published versus expected agent version,
  reported signing profile, matching launcher and Realtime/signaling configuration.
- An hourly Worker schedule performs bounded expired-recording/file cleanup,
  old password-token/attempt cleanup and expired-subscription reconciliation.

## Deployment boundary

Migration `0018_subscription_features.sql` adds fields to subscription plans and
renames only the default beta names. It preserves devices, credentials,
subscriptions, user-created plan names and current expiry dates. Existing plan
feature JSON defaults to `{}`, interpreted as all known features enabled.

Production migration 0018 and deployment were not performed by this upgrade.
The previous approval applied to 0017. Back up production and obtain approval for
0018 before applying it, then deploy the matching Worker. Keep the previous ZIP
and backup. Do not automatically restore data after a deployment failure.

The included PowerShell package validates locally, verifies earlier migrations,
exports a backup, requests explicit confirmation for 0018, applies that migration
and publishes. A previous migration already recorded in D1 is not rerun.

## Installation and signing

Upload your tested 2.6.11 `RelayDesk-Setup.exe` and `release.json` from the same
build through the owner enrollment dialog. Then upload matching
`RelayDesk-Bootstrap.exe`. Publishing changes new downloads, not existing agents.

Production signing requires an organization-owned signing certificate and real
Windows build/install/upgrade/reconnect validation. Dashboard checks do not
certify Windows binaries, live SFU compatibility or production certificate trust.
The separate native Windows viewer remains opt-in until those gates pass.

## Billing not implemented

Prices and subscription access can be administered manually. This release does
not charge cards or enable online checkout, payment webhooks, invoices, automatic
renewals, refunds or financial reconciliation. No placeholder payment endpoint
pretends to charge a customer. These require provider/pricing selection, provider
credentials, currency/tax rules and sandbox payment validation before launch.

## Validation

`npm run check` includes the existing complete suite plus subscription feature
tests for assigned-plan privacy, owner-only publishing, feature denial, queue
delivery, native revocation, safety releases, pricing and scheduled cleanup.
GitHub browser checks exercise owner/customer separation, desktop/mobile billing,
theme persistence, customer enrollment visibility and public login theming.
Local and CI D1 checks apply migrations only to disposable local databases.
