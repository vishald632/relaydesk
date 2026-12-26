# Platform settings modules — Dashboard 2.5.38

This stage follows administration foundation 2.5.37 and introduces `/owner/settings`, plus independent account-email and release-configuration pages. Existing `/owner/email`, `/owner/operations` and legacy billing bookmarks remain supported.

## Boundaries

- `settings/PlatformSettingsWorkspace.tsx` owns overview and status-page composition. It requests email status and release readiness independently; a partial failure does not hide the other result.
- `settings/api.ts` validates and projects response fields. It forwards AbortSignal, uses read-only endpoints, rejects malformed status flags/counts and omits unexpected credentials. It does not cache cross-account data.
- `workspace/useConsoleResource.ts` (shared with company/user modules since 2.5.39) handles cancellation, loading, errors and retry. Retrying clears old data so stale healthy status is not presented after failure.
- `settings/StatusCards.tsx` owns email/signup and agent-qualification presentation; settings types no longer belong to billing.
- `billing/PlanCatalog.tsx` owns plan presentation. Canonical email/release pages no longer mount BillingWorkspace or require a subscription summary before loading their own status. App-wide entitlement loading remains in the shell.
- Legacy billing keeps its existing combined status cards for old bookmarks; company creation still reads email readiness to prevent queued setup invitations without a configured sender. Those are deliberate compatibility uses, not independent settings pages.

## Behavior

The settings overview links to email/signup, releases/connectivity, the owner's internal team/security and plan/trial administration. Each link leads to an existing authorized management area.

The release view shows publication mode, expected/published agent, signing metadata, launcher availability, realtime/signaling status and the seven publisher-supplied qualification flags. Missing flags indicate missing evidence rather than a proven feature failure. These values are not independent Authenticode or physical-Windows certification.

Configuration secrets remain in deployment settings. This UI has no credential entry, secret-read, signing bypass or runtime-setting write action. No email is sent by reviewing these pages.

Dashboard 2.5.38; Agent 2.6.15; 28 existing SQL migrations unchanged. This is a review branch and does not deploy production, publish an installer or alter user/device data.

## Verification

Local checks cover strict response parsing, exact independent read-only endpoints, cancellation propagation, permission failures, role routing and owner page guards. Browser tests cover subscription failure independence, partial status failure/retry, qualification evidence, existing deep links and all three settings views in light/dark themes at 320/390/768/1440px.

`npm run dev` remains a synthetic in-memory fixture, never a production server. Review `/owner/settings` after `npm run build`. Later work can migrate company settings and legacy team forms into typed modules with separately reviewed authorization and settings-write behavior.
