# Stage C team invitations — 2.5.28 review

Base: Stage B `feature/saas-onboarding-stage-b`, official commit `319414ba700b5ac6a0417978db32cbe4fb098b11`, tree `b71b820098cb833e13dabad1996627c895576bb1` (PR #29). This is stacked work, not an independent update to older main. Windows Native Agent remains 2.6.14.

## What is implemented

Company administrators manage emailed team invitations from Security → Team invitations. Creating an invitation has a review step showing email and role. Resend/revoke require confirmation and a fresh sensitive-action session. The existing manual account-access form remains under Advanced, with explicit wording that it sends no email. Current role/status and device/group assignment controls remain available.

Invitations expire after 24 hours. Resend rotates the token, extends expiry and invalidates the previous link. It has a one-minute cooldown and existing account-email rate limits. Revocation immediately invalidates pending links, including expired ones, without disabling accepted accounts. Accepted accounts use the existing account-management controls.

Pending invitations do not reserve or consume account seats. Creation/resend checks current access/capacity, and acceptance atomically inserts a new account under the existing D1 entitlement/account-limit triggers. Two acceptances competing for one remaining seat cannot exceed the limit; the losing transaction retains its pending link. There are at most 100 live pending invitations per company and lists use deterministic pages of 25.

Email is normalized and bound to the invitation. Acceptance requires the same address and a valid new password; it never overwrites an existing account, password, MFA state or workspace. The administrator chooses only administrator/technician/viewer. Client attempts to supply platform privileges, a different company or a different role are ignored. New technicians/viewers receive no device or group assignments. Administrators have the existing company-admin authority, never platform authority.

Acceptance and email dispatch both recheck that the issuing technician remains an active administrator in the same active company with a valid subscription. Another current administrator can resend to become the issuer. Expired/suspended subscriptions cannot create/resend/accept, but revocation remains available. MFA policy and sign-in remain the existing flows; the new account must sign in after acceptance.

Platform owner customer details add a read-only Invitations tab alongside Users. It contains allowlisted invitation identity/role/status/expiry/email status only. It grants no account mutation, impersonation, password reset or remote access to another company.

## Email and security contracts

The existing encrypted, idempotent account-email outbox is reused. Only the token hash enters the invitation table. The raw one-use token lives in the encrypted email payload until dispatch and in the recipient's fragment link. No admin API or audit event returns a token/link, password or outbox payload. Fragment tokens leave the address bar immediately and are held only in the acceptance page closure. Public acceptance endpoints have existing password-attempt rate limits, bounded JSON, origin checks and no token in a URL query string.

Create/resend and outbox insertion use a D1 batch; replacement uses revision/hash checks so a losing concurrent resend cannot queue an orphan link. Revoke/accept invalidate the same token. Already accepted provider requests cannot be recalled, but their old/revoked links cannot create accounts. Sender/company validity is checked before retry. Email status distinguishes queued/sending/failed/cancelled from provider_accepted. Provider acceptance is not delivery or an inbox receipt. Delivery/bounce webhooks remain Stage D.

Routes: company `GET/POST /api/admin/team-invitations`; `POST /api/admin/team-invitations/:id/resend|revoke`; public `POST /api/auth/invitations/preview|accept`; acceptance HTML `/invite`. Authenticated mutations require company administrator browser credentials and fresh reauthentication; native launch credentials are rejected. Public signup need not be enabled for an existing company to use invitations, but account email must be configured.

## Additive migration and rollback

Migration 0023 creates team_invitations and indexes. No existing account, native agent, device, password, session or subscription is modified. Any later deployment must apply prerequisites through 0022 and migration 0023 before publishing this Worker. No remote migration or deployment happens during review. Rolling code back leaves this additive table unused. Do not restore an old database over newer production data. Older deployment scripts describe previous releases and must not deploy Stage C.

## Local review without sending mail

Extract the review ZIP into a NEW folder, install Node.js 24+, and run one command at a time in PowerShell:

```
npm ci
npm run check
node scripts/saas-browser-server.mjs
```

Keep the terminal running. The test server uses disposable in-memory SQLite, synthetic authentication and a fake inbox, bound only to localhost. Never deploy or expose it publicly.

1. Open `http://127.0.0.1:4178/__test/invitations/start`. This configures only the local fake mail provider, resets the selected company to the synthetic owner and opens its own workspace Security page.
The synthetic owner reauthentication password, if prompted after five minutes, is `Beta-test-password-2026!` (local fixture only).

2. In Team invitations, enter a fake name and email, select Viewer or Technician, review, then confirm/send. No real email is sent. The local fixture owner has ample seats; production company limits remain enforced.
3. Open `http://127.0.0.1:4178/__test/trial/inbox` in a second tab. Click Open local invitation page in your synthetic message.
4. Enter that fake email and choose a test passphrase of at least 15 characters. Accept once, then sign in. Opening the same link again must fail. The local invitation page automatically selects the fixture's real password-login mode, so no extra authentication-switch link is needed. For simultaneous sender/recipient testing, open the invitation in an incognito/private browser window.
5. Refresh invitations to see Accepted. New technicians/viewers need device assignments; no remote-device access is automatically granted.
6. Create another invitation and revoke it; its local inbox link must fail. For resend, wait one minute, then confirm replacement. The previous link must fail. Expired invitations can be resent/revoked.
7. Review light/dark themes and mobile widths. For a customer-admin flow and platform owner review, first create a synthetic company using the Stage B trial flow, then invite from that company's Security page. Return via `http://127.0.0.1:4178/__test/trial/stop`, open Customers, search that company and select Invitations. Owner metadata has no resend/revoke buttons for that company.
8. Stop with Ctrl+C; all local data disappears. No production email delivery, installed agent or physical-device behavior is asserted by this fixture.

The fixture return-to-owner action now clears the selected Bravo workspace as well as the real-auth flag, fixing the review navigation confusion from Stage B.

## Verification boundary

Backend tests cover email binding, wrong email/password, replay, rotation, revocation, expiry, issuer downgrade/disable, inactive subscriptions, missing email configuration, fresh reauthentication, tenant/role guards, concurrent quota and one-use acceptance, concurrent resend, encrypted retry cancellation and deterministic pagination. Browser tests use actual local create → trapped email → resend/revoke → accept → password login → viewer restrictions → owner metadata, plus 320/390/768/1440 widths in both themes.

Existing account email, MFA, signup, onboarding, viewer, input, clipboard, file transfer and native-policy checks stay enabled. CI browser results and physical production-provider acceptance are distinct. No production deployment, public-signup or mandatory-MFA rollout, real mail, secret change or native publication is authorized by this review package.
