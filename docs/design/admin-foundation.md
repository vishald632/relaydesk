# Administration foundation — Dashboard 2.5.37

This is the first implementation of the approved dashboard redesign. It is a review build, not a completed backend rewrite or production deployment.

## Delivered

- Shared administration colors for light/dark modes, compact controls, sidebar hierarchy, responsive spacing and focus styles. Remote viewer styling remains independently scoped.
- Reusable metric, heading and section-navigation components under `frontend/admin/src/workspace`.
- Owner overview with actual API counts, lifecycle follow-up filters and platform shortcuts. No fabricated revenue, uptime or activity.
- Customer directory heading, identity, usage presentation and reusable customer detail navigation. Existing tenant isolation, onboarding, subscription editor and pagination remain in place.
- Team & Access module with Users, Invitations, Device groups, Device access, Security policy, Active logins and Security events. Panels remain mounted while sections change to preserve controller bindings and unsaved fields. Existing `/app/security` links continue to work.
- Dashboard version 2.5.37; Agent remains 2.6.15. No SQL migration, credential rotation, new role privileges or installer publication.

## Preview and review

`npm ci`, `npm run build`, then `npm run dev`. This starts the **synthetic local fixture**, normally at `http://127.0.0.1:4178`. Open `/owner/overview`, `/owner/customers` or `/app/security`. This developer fixture automatically supplies a test identity; never expose it as production. It uses an in-memory database and stubbed email. The production Worker build does not import the fixture.

The fixture also accepts `--host` and `--port` for the managed private review daemon. It constructs incoming Worker request URLs using the incoming Host so same-origin validation continues to run normally on the forwarded preview hostname. Production origin/security checks are unchanged.

Review both themes, mobile navigation and customer details. In Team & Access, expand manual access, enter an unsaved name, switch to Device groups, then return to Users: the draft must remain. Do not submit unless you intend to change the synthetic test account.

`npm run check` covers source/runtime regressions. The browser workflow runs Chromium, Firefox and WebKit with additional foundation navigation, focus, draft preservation and 320/390/768/1440px checks. Those are browser-engine fixtures, not physical mobile or Windows qualification.

## Architecture boundaries and next stages

This stage extracts a dedicated Team & Access composition while retaining existing controller-owned forms. Those forms have not yet been rewritten as typed React feature modules. Platform email, release readiness and subscriptions still share the existing BillingWorkspace. Next stages should separate those domains, then centralize typed API hooks and migrate retained forms individually with tenant/permission regression coverage.

Company owner/billing-manager/custom roles, SSO/SCIM, new settings APIs and new session capabilities are proposals, not implemented features in this build. Existing role and subscription enforcement remains authoritative.

Publication is a separate release action. Review in an isolated environment before changing the current production Worker. Do not reuse old deployment helpers that assert Dashboard 2.5.36, and do not deploy checked-in disabled signup/MFA defaults over live runtime values.
