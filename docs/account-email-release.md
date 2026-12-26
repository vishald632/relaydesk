# RelayDesk 2.5.16: account email

Resend integration adds email verification before a public company trial is created, welcome messages, self-service password recovery and password-change notices. Existing accounts, MFA, remote control and Agent 2.6.14 remain usable. This release does not email technician invitations or billing reminders.

## Setup

1. Deploy the release using `Deploy-Account-Email.ps1`. It checks files and tests, checks existing migration history, backs up D1, validates the Worker, applies only additive migration `0019_account_email.sql` when needed, and deploys. All prior migrations must already be present. Public signup remains disabled in the supplied configuration.
2. In your Resend account, add a sending domain, preferably `notify.printnexas.com`. Add the exact SPF/DKIM records Resend provides to DNS and wait for verification. Preserve existing mail DNS; do not create two SPF records on the same hostname. Configure DMARC for your sending domain according to your email policy.
3. From the extracted release folder, configure Worker secrets in your own Cloudflare account:

   ```powershell
   npx --yes wrangler@4.150.0 secret put RESEND_API_KEY
   npx --yes wrangler@4.150.0 secret put RESEND_FROM
   ```

   Enter the API key only at the local prompt. Use a sending-only key scoped to your verified domain where available. For `RESEND_FROM`, use `RelayDesk <accounts@notify.printnexas.com>` after that domain is verified. Optional `RESEND_REPLY_TO` must be a real monitored email address, configured with the same `secret put` command. Never paste credentials into chat or commit them.
4. Keep the existing `RELAYDESK_SECURITY_KEY`. It encrypts the outbox and existing authenticator secrets; do not rotate it casually. It must already be correctly configured. `PUBLIC_APP_URL` is pinned to `https://support.printnexas.com`, independent of request headers. Owner Billing > Account emails shows configuration presence and queue totals. “Configured” does not confirm the domain or inbox delivery.
5. With signup still disabled, test `/password/forgot` using an existing test account. Confirm delivery, correct domain/link, expiry, password change, revoked old sessions and MFA still required. Check Gmail and Outlook inbox/spam folders. Provider acceptance alone does not establish delivery.
6. To test signup, edit only `PUBLIC_SIGNUP_ENABLED = "true"` in `wrangler.toml` and deploy with `npx --yes wrangler@4.150.0 deploy`. Keep `PUBLIC_SIGNUP_PLAN_ID = "starter"` unless you intentionally choose another public plan. This enables public access immediately: do it only when ready for a controlled trial. Complete `/signup`, follow the verification link, set a password, sign in and confirm the correct company, limits and trial. Check welcome and password-change messages. Set the flag back to `"false"` and redeploy to stop new signup. An integrity-protected release script must not be rerun after modifying its files; use a fresh ZIP for a full deployment.

## Behavior and safeguards

- Signup stores a pending request; no active company/account is created until the one-use verification token is redeemed with a valid password. Verification expires after 30 minutes. Plan and privileges are server-controlled.
- Recovery expires after 15 minutes. Requests give the same acknowledgement for eligible and unknown addresses. Existing MFA is required at reset; successful reset revokes old sessions and sibling reset tokens.
- Raw tokens are stored only in an encrypted email payload; database token records store hashes. Links use URL fragments and the verification/reset page removes the fragment from the address bar. Never share links or browser screenshots containing tokens.
- Per normalized email: 3 requests per 15 minutes. Per IP: 10 per 15 minutes. Global: 200 per hour. These are initial low-volume limits, not a bulk-email service. Same-address requests have a 60-second cooldown.
- An encrypted D1 outbox sends promptly through Worker background tasks. A five-minute cron retries transient failures with leases and stable provider idempotency keys. Each message has at most five attempts. Successful, cancelled and exhausted messages discard their encrypted payload. Expired messages are cancelled; hourly cleanup removes old rate records, signup requests and seven-day outbox history.
- Owner-only queue totals use “provider accepted,” not “delivered.” Bounce/complaint webhooks and delivery tracking are pending; review Resend's dashboard during the controlled launch. Do not use the service for marketing mail.
- Existing users are not forced through email verification. Automatic email is unavailable until configured; administrator-issued secure setup/reset links remain available.

## Review and rollback

Local tests mock the Resend endpoint: no real email, DNS change or production deployment is performed while preparing this release. Integration tests cover verified tenant creation, isolation/privileges, one-use reset, MFA, session revocation, encrypted retries, concurrent queue claims, expiry, request limits and pinned links. Browser tests check the production page templates in light/dark themes at 320px and desktop widths. Physical mobile keyboards and real email delivery require acceptance testing.

Migration 0019 is additive. For rollback, disable signup and deploy the previous dashboard; leave the new schema in place. Do not restore a backup over new production accounts without reviewing the data impact. Retain database backups privately.

Provider documentation: https://resend.com/docs/dashboard/domains/introduction and https://resend.com/docs/api-reference/emails/send-email.
