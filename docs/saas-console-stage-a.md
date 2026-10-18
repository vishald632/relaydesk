# SaaS dashboard Stage A — 2.5.26

## Base and scope

Base: `fix/mobile-direct-video`, reviewed commit `9f1a82f59b44f7f83ad26032bb3575578f5c337d`, tree `168f6ecff5f40c3bbdcac46ece74bfc4ccb93a46` (PR #27, stacked on #26). The current main is older and lacks the SaaS work. This PR targets #27's branch. No independent mass merge is intended.

Existing workspaces, subscriptions, feature entitlements, password/MFA sessions, account email, agent enrollment, company-scoped permissions and remote-viewer behavior are reused. Stage A adds separate owner/company navigation and read-only platform metadata. Trial onboarding, emailed invitations, provider webhooks, reminders, checkout and global identity/memberships are later stages.

## Decisions and compatibility

- `/api/auth/me` resolves a safe role/workspace and landing route from the existing authenticated principal. A fresh request rechecks account/session authority. `/admin` remains compatible; its default dashboard resolves to the role landing in the browser. Explicit `/admin?view=...` bookmarks retain their existing views. Popup `/admin?viewer=...` does not load the new identity endpoint or redirect.
- `/owner/*` requires platform administrator authority on direct HTTP requests. `/app/*` is company-scoped; administrative pages require an administrator. Browser navigation also filters these views, but API checks remain authoritative. Role changes are reflected by periodic identity refresh; server denials are immediate.
- The owner can open their own existing workspace and return to the platform. Viewing another company's metadata grants no device ownership, remote-viewer token, control lease, file access or session impersonation.
- New read-only endpoints are `/api/owner/overview`, `/api/owner/companies` and `/api/owner/companies/:id?tab=overview|users|devices|subscription|activity`. Existing company/plan/subscription/setup-link mutation contracts, confirmation/reauthentication requirements and revision checks remain in use.
- Customer lists search company name/ID/administrator email and filter access state on the server. Fixed pages of 25 use `(created_at,id)` cursors, including ties. Overview totals cover all companies and exclude the internal global workspace. They are access counts, not revenue or payment metrics. Subscription lists use the paginated endpoint; legacy views retain legacy contracts.
- Detail tabs expose allowlisted metadata and subscription history only. Activity is explicitly subscription activity in this stage. Passwords, authenticator secrets, invitation tokens, device secrets and raw agent diagnostics are omitted.
- Owner screens load lazily; established media/control DOM stays mounted. Billing cards are extracted into reusable typed components and canonical pages fetch only relevant operation data. Both themes and the existing focus/dialog utilities are retained.

## Files and data

Backend: `worker/console-routing.js`, `worker/owner-console.js`, routing in `worker/index.js`, small service reuse in `worker/saas.js`. The retained controller in `worker/pages.js` bridges role routing and publishes safe console identity.

Frontend: `App.tsx`, `types.ts`, `main.tsx`, `BillingWorkspace.tsx`, shared `billing/types.ts`, `owner/*`, `company/CompanyOverview.tsx`, `console.css`.

Build/test: new module copies in `scripts/build.mjs`, owner API and browser tests, existing suite integration and CI branch targets. Generated files are produced exclusively by build scripts.

**No D1 migration.** Schema stays through 0021. Public signup, mandatory-MFA rollout, secrets, native agent/version and subscription-expiry behavior are unchanged. No production deployment, remote migration, real email, credential rotation or agent publication occurs during preparation.

## Acceptance and review

- Run `npm ci` and `npm run check`; apply migrations only to disposable local D1 for CI.
- API tests cover unauthenticated and non-owner denials, server page guards, current-session role changes, company-specific allowlists, cross-company remote-access denial, literal search and deterministic pagination/aggregate totals.
- Existing application, auth/MFA, safety, input/clipboard/files, viewer lifecycle and real local two-peer WebRTC tests remain required.
- Chromium/Firefox/WebKit browser tests cover default landing, safe customer metadata, deep-link refresh, guarded subscription/plan dialogs, workspace switch, mobile drawer/keyboard and 320/390/768/1440 light/dark layouts, plus empty/error/retry states. Screenshots are fixture evidence, not production customer screenshots or physical-device qualification.
- Check owner default landing and Open my workspace, then customer/technician/viewer landing and forbidden owner routes. Verify legacy billing bookmarks and existing mobile viewer/keyboard/clipboard/transfer flows.
- Treat invitations, onboarding milestones and payment automation as pending, not empty working features. Keep provider-accepted email distinct from delivered mail.

## Rollback and operational boundary

Review screenshots and the draft PR before starting Stage B. There is no database rollback for Stage A: restoring the previous Worker code restores the previous UI because the schema and mutation contracts are unchanged. Keep the previous verified ZIP. Any later deployment requires deliberate review of the existing Cloudflare environment/configuration. Never restore a database backup over newer production changes automatically.

Local browser installation may be unavailable in the coding environment; report that limitation and require successful CI browser checks instead. Actual production/iPhone/Windows acceptance is separate from browser fixture results.
