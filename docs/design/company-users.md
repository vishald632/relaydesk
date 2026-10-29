# Company users and settings — Dashboard 2.5.39

This stage migrates company user management into typed React modules and separates company settings from platform settings. Agent stays 2.6.15; no SQL migration, secret rotation or installer publication.

## Delivered

- `team/UsersWorkspace.tsx`: search/status filters, account details, MFA/last-login display, existing device/group assignment summary, reviewed manual account creation/update, and reviewed enable/disable actions. It renders the existing technician form IDs for compatibility and preserves unfinished drafts across section changes.
- `team/api.ts` and `team/types.ts`: scoped typed projections of existing security data. Session IP hashes/user agents and unrelated response fields are not retained in the directory model. Missing/invalid security flags and a changed company context fail closed.
- React now owns user rows and the manual form. Corresponding legacy DOM rendering and submit handlers were removed. Other group, assignment, policy and active-session panels remain on the existing controller during migration; the controller exposes an optional refresh bridge after account mutations.
- Shared cancellation/loading/error/retry behavior moved from platform-specific settings to `workspace/useConsoleResource.ts`.
- `/app/settings`: company identity, current session/network policy, personal account-security links, team/access and billing links. This route is for company administrators and exposes no platform email, release or signing controls. Existing `/app/security` links still work; its `section` parameter supports policy/access deep links.

## Account safety

The existing manual POST account path could change an administrator's own role while the PATCH path rejected self-access changes. POST now uses the same self-role protection. Both update paths atomically preserve at least one active company administrator.

The typed enable/disable operation sends status plus the role/status that the administrator reviewed. It does not send a new role. The server rejects stale expectations and uses an atomic role/status predicate; a status change cannot silently restore an older role. Legacy explicit role/status PATCH requests remain supported. Disabling still revokes existing login sessions. Tenant, platform-account, role, quota and fresh-password/MFA checks remain enforced by the existing APIs.

Manual save retains the existing upsert behavior: saving an existing email updates its name/role and reactivates it. The UI explains this before confirmation. No invitation or password email is sent by manual access; Invitations is the emailed onboarding flow. Role templates/custom-role creation are not added in this stage.

## Verification

Local tests exercise actual SQLite/API behavior for self-access on both paths, cross-company denial, stale edits, partial expected-state rejection, status changes preserving role and login-session revocation. Typed-client tests cover projection, validation, exact payloads, AbortSignal propagation and client self-change refusal. Existing render checks still verify the actual React form IDs; the raw legacy HTML validator no longer expects a React-owned form inside the retired template.

Browser coverage creates a synthetic manual account through review/confirmation, checks details/search, cancels a disable, disables/re-enables without changing role, checks company/platform separation and policy deep links, and verifies both themes at 320/390/768/1440px. No real customer account or email is used in these fixtures.

`npm run dev` is a synthetic in-memory review server, never a production deployment. Production remains unchanged until a separate release action. Company branding, editable preferences, custom roles, SSO/SCIM and migration of the remaining legacy security panels are future stages, not delivered features here.
