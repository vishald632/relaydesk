# SaaS onboarding Stage B — 2.5.27 review

Base: Stage A, `feature/saas-console-stage-a`, official commit `ad019af0ffc2d794b2501a6768648cf95aa53ca2`, tree `3f737d83dda3c664264bf05941daa6e8aea4ecb5`. This is a stacked change; main is older. Native Agent stays 2.6.14.

## Scope and behavior

The existing rate-limited signup, encrypted email outbox, one-use verification/password setup and atomic workspace/trial creation are reused. No account or trial exists until verification succeeds. Public signup and mandatory MFA remain disabled in the repository configuration.

The homepage/navigation offers Start free trial only when signup is enabled, account email configuration is valid and the configured public signup plan exists. Otherwise it offers Request a trial via contact. Pricing offers self-service signup for that configured plan only. A query parameter cannot select a private or different plan. Signup displays the actual plan, trial days, device/account limits, three setup steps, no-card terms and generic email feedback. Provider acceptance does not mean inbox delivery.

Company overview shows remaining trial days, exact access end time, plan/usage limits, manual upgrade/contact action and a setup checklist. Independent summary/progress reads run in parallel, refresh every 30 seconds while active and abort on unmount. Existing expiry/suspension and feature entitlement checks remain authoritative.

`GET /api/admin/onboarding` requires an authenticated company administrator and rejects native launch credentials. It returns only that workspace's observational progress. Owner customer lists/details reuse the same projection, without granting remote access.

Four setup milestones are derived server-side:
- Company/admin setup: company/admin names and an active administrator with a configured password.
- First device: an enrolled, unrevoked device currently exists.
- Agent check-in: an unrevoked device has a recorded positive last-seen timestamp. This is historical check-in evidence, not a promise the device is online now.
- First remote screen: an authorized browser reported `first_frame`. This observational signal does not verify control, session duration or support resolution.

Email verification is shown separately as recorded/not recorded. Legacy/manual accounts without email evidence are not falsely called verified and are not locked out. Emailed invitations and an existing-account email-verification workflow belong to the following stage.

Device milestones reflect current unrevoked inventory; revoking the only device makes those tasks pending again. First-video evidence is durable and preserved after revocation/history cleanup. It never authorizes access.

## Additive migration 0022

`0022_workspace_onboarding.sql` creates one durable first-video timestamp per workspace and backfills the earliest retained browser first-frame report. If old history was already cleaned, no historical success is invented. New reports insert with conflict-ignore, preserving the first timestamp across retries and concurrent reports. No names, email, device/viewer tokens or event payloads are duplicated in this table.

Any later deployment needs existing migrations through 0021, then 0022 applied before publishing this Worker. No remote migration is performed during this review. Rolling code back leaves this additive table safely unused; do not restore an older database over new production changes. Existing deploy-mobile-video/deploy-db-latency scripts describe their older releases; do not use them to deploy Stage B.

## Local review — no real mail or production data

Install Node.js 24+, extract the review ZIP to a new folder and open PowerShell there:

```
npm ci
npm run check
node scripts/saas-browser-server.mjs
```

Keep the terminal running. The disposable fixture uses in-memory SQLite with all migrations and binds only to `127.0.0.1:4178`. It must never be deployed or exposed publicly.

1. Open `http://127.0.0.1:4178/__test/trial/start`. This explicitly enables only the disposable fixture's trial and real password-login path.
2. Review signup in light/dark themes and narrow/mobile layouts. Use fake details, e.g. `reviewer@example.test`; no real email is sent.
3. Submit the form. Open `http://127.0.0.1:4178/__test/trial/inbox` in a second tab. Click **Open local verification page** in your synthetic message. No real inbox or mail-provider setup is needed.
4. Choose a test passphrase of at least 15 characters, then sign in. Expect your own company overview, trial limits and 1 of 4 setup steps. Email evidence is recorded; no fake device or video success appears.
5. Owner pages/APIs must deny this customer. Refresh/back/forward should preserve the correct company.
6. Open `http://127.0.0.1:4178/__test/trial/stop` to disable the fixture trial and return to the synthetic owner. Search for your fake company/email and review its progress.
7. Stop with Ctrl+C. All fixture data disappears on restart. Real Windows agent enrollment, media and provider delivery require separate staging/physical-device acceptance.

Do not use a real production password for this local test. Automated browser checks perform the same actual local request → trapped email → verification → password login → company → owner flow in Chromium/Firefox/WebKit, with 320/390/768/1440 widths in both themes.

## Verification and next boundary

Run `npm run check` (includes API/tenant/role/migration/progress tests) and the existing browser CI. Local disposable D1 migration and Worker dry run are also required. Existing input, clipboard, file transfer, native policy and real local WebRTC regression checks stay enabled.

No production deployment, remote migration, signup enablement, real email, secret change or native installer publication is part of Stage B preparation. Stage C is emailed team invitations with resend/revoke and role/quota enforcement; verified delivery/bounce webhooks and reminders follow separately. Online payment collection is still pending.
