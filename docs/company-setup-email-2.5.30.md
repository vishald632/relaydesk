# Customer administrator setup emails — 2.5.30 review

Builds on live 2.5.29. Native Agent stays 2.6.14. This review does not deploy or
change production secrets, signup/MFA flags, plans, device assignments or installers.

## Owner flow

Customers → Create a company now defaults to Email setup invitation. Fill company,
administrator name/email and trial plan, review the recipient/access, then Confirm
create and send setup. Fresh owner password/MFA confirmation is required. Company,
subscription, existing passwordless administrator, setup metadata and encrypted email
queue are created in one D1 transaction. A failed configuration/transaction cannot
leave a partial customer. No raw setup URL/token is returned to the owner for email mode.

Review customer setup opens the customer Overview. Administrator setup shows pending,
expired, revoked, blocked or Ready · password configured, independently of provider
acceptance, delivery delay/failure/bounce/complaint and delivered-to-server status.
Ready only means this administrator has a password; device onboarding and subscription
access remain separate. Legacy accounts without email verification are labelled clearly.
Refresh setup status polls on demand and every 30 seconds; Refresh customers updates
other overview milestones. This grants no platform-owner or remote-device authority.

Send/resend, revoke and email correction are reviewed mutations. Resending/correcting
rotates the one-use link and invalidates prior pending mail and manual password tokens.
It has a one-minute send cooldown, existing email/IP limits and revision conflict checks.
Correction changes only the pending administrator email and clears old email verification;
it cannot overwrite another account, move a company or reset an existing password.
Bounced/complained addresses require correction before another same-address send.
Revocation preserves the company/account. A later explicit resend issues a new link.
Revocation remains available while the company's subscription is inactive; sending and
recipient acceptance require active company access. Pending setup uses the administrator
account already counted toward the company's seat limit; it never creates a second seat.

Manual setup link remains an explicit creation choice and supports older API callers.
Sending email setup for such a company invalidates its prior manual bearer links.
Once email setup is managed, the old setup-link endpoint cannot issue parallel links;
use the customer Overview controls. The subscriptions view links to that Overview.

## Recipient and security

Email opens /company/setup#token=...; JavaScript removes the fragment from the address
bar, never writes it to local/session storage, and guards same-tab link changes against
stale preview/accept completions. The recipient must enter the bound address and choose
matching passwords (15 characters minimum, 72 UTF-8 bytes maximum). Preview exposes only
company/role/expiry after token validation; it does not disclose the receiving address.
Acceptance is a one-use D1 transaction on the existing account: sets its password and
verified email, preserves company/administrator role and platform_admin=0, invalidates
remaining legacy password tokens and existing security/native sessions. It issues no
login cookie. The recipient signs in normally; existing login/MFA policy still applies.

Existing passwords, disabled/non-administrator/MFA-enabled targets, inactive companies,
expired/revoked links and inactive/demoted issuing owners cannot complete this flow.
Sensitive mutations require current platform administrator browser access and fresh
reauthentication. Company admins/technicians/viewers and native viewer sessions cannot
manage or read another customer's setup. Request origin/body limits and brute-force
limits are retained. Raw tokens only exist in the encrypted outbox payload and recipient
fragment, not owner JSON or audit details. No fixture endpoint is part of the Worker.

The existing Resend outbox and signed delivery webhook from 2.5.29 are reused unchanged
in configuration. Queued retries recheck recipient/account/issuer/company/token authority;
revoked/replaced/ineligible requests have encrypted payloads cleared. Provider acceptance
is not delivery; delivered-to-server is not proof of reading or password completion.
Previously delivered email cannot be recalled, but superseded links stop working.

## Local review — no real mail

1. Stop the previous preview server with Ctrl+C; extract this full-source ZIP into a new folder.
2. With Node.js 24+, run one command at a time:

```powershell
npm ci
npm run check
node scripts/saas-browser-server.mjs
```

3. Open http://127.0.0.1:4178/__test/company-setup/start. It selects the synthetic owner,
   enables fake email and opens Customers. Create a company with a FAKE example.test
   email using the default Email setup invitation option. Review and confirm.
4. If asked for the synthetic owner's current password, use `Beta-test-password-2026!`.
   Never use this test credential for the live account.
5. Click Review customer setup. Open http://127.0.0.1:4178/__test/trial/inbox in another tab.
   Under the new fake message, use Simulate delivery → Delivered → Apply local event.
   Refresh setup status: delivery is shown separately from Pending password setup.
6. Copy Open local administrator setup page into an incognito/private window. Enter the
   receiving fake address, create a test password and sign in. You should see only that
   customer's company workspace. Return to owner Overview, Refresh setup status: Ready.
7. With another pending customer, test resend after one minute, correction and revoke.
   Old links must fail. Revoked setup can be explicitly resent with a fresh link.
8. Review light/dark and narrow/mobile layouts. Stop the server to erase in-memory data.

The localhost fixture intercepts every account email. Do not expose/deploy it. Its fake
inbox supports the new administrator setup link and selects real recipient login mode.
All test data disappears on restart. It does not qualify physical mobile/native devices
or send real messages. Local /__test/company-setup/age is only for CI to avoid waiting
one minute; it is never deployed in production.

## Later deployment — not performed

Before deploying 2.5.30, back up D1, confirm existing migrations through 0024, then apply
additive 0025_company_setup_invitations.sql. It creates only the setup table and does not
rename/move/delete existing users or devices. Rollback may leave this additive table
unused; do not restore an old database snapshot over newer data as a code rollback.
Keep the current production Resend credentials, signing secret, domain, agents and
rollout flags. No new secret or webhook event type is required. Existing earlier deploy
helpers name other versions; do not use them to deploy this review.

## Validation scope

API tests exercise atomic email-mode creation/no partial customer, legacy compatibility,
manual token invalidation, exact recipient proof, roles/tenants/reauth/origin, expiry,
revoke/resend/correction, conflicting addresses, competing rotations, password/MFA guards,
queued cancellation, safe status projection, signed delivery and scoped password login.
Actual workerd/D1 tests exercise encrypted dispatch, rotation, accept-vs-revoke concurrency
and normal customer sign-in without extra account creation. Browser automation exercises
owner create/review and recovery, fake receipt through the production signature handler,
recipient password setup/login, Ready status and responsive light/dark layouts.
See RELEASE-VALIDATION.txt in the ZIP for exact-head local and hosted test evidence.
