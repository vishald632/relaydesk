# Email delivery and invitation recovery — 2.5.29 review

Builds on Stage C 2.5.28. Native Agent remains 2.6.14. No production deployment,
provider configuration, secret change or real email is part of this review.

## Behavior

Security → Team invitations and owner Customers → company → Invitations now show
queued, sending, provider accepted/unconfirmed, delayed, delivered to the recipient
mail server, failed, bounced or complained status. A delivered event does not prove
inbox placement, reading or invitation acceptance. Acceptance remains a separate
one-use account-creation result.

Customers → company → Overview includes accepted/pending/expired/revoked counts
and the number of pending invitations with delivery issues. Owner metadata remains
read-only; the owner is not granted customer remote access or invitation mutations.
Use Refresh customers to obtain current progress, or Refresh invitations in Security.

Company administrators may correct the email on a pending/expired invitation, with
fresh password/MFA confirmation and the existing one-minute send cooldown. Correction
atomically rotates the link, changes its bound recipient, preserves company/role,
queues encrypted replacement mail and invalidates/cancels the previous link/pending
mail. It never changes an accepted account. Already-delivered email cannot be recalled.
Existing-account email collisions, conflicting invitation addresses, stale revisions,
company entitlement and account capacity are checked. Pending invitations reserve no
seat; acceptance rechecks the quota. Bounced/complained invitations cannot be resent to
the same address through Resend invitation; correct the address or revoke instead.

## Verified provider events

POST /api/webhooks/resend is server-to-server; it requires a valid Svix HMAC signature
rather than a browser session. Raw bytes are verified using Workers Web Crypto,
svix-id/timestamp/signature, endpoint signing secret and a five-minute timestamp
window. Multiple v1 signatures support rotation. Bodies are limited to 32 KiB even
without Content-Length. No redirects, public keys or unverified callbacks are trusted.

Only email.sent, email.delivery_delayed, email.delivered, email.failed, email.bounced,
and email.complained are projected. Open/click tracking is ignored. Store just unique
signed message ID, provider email ID, status/priority and occurrence/receipt times;
never raw event payloads, tokens, free-form bounce errors or recipient lists.
Duplicate IDs do nothing. A callback arriving before the send API response is retained
and matched when the provider ID is recorded. Late sent/delay events cannot overwrite
delivered; complaint/bounce/failure conservatively outrank delivered. Status belongs
to the current invitation token, so a previous recipient's bounce cannot label a
corrected invitation. No webhook can create an account, accept an invitation or grant
remote control.

## Local review (no real email)

Stop the old preview with Ctrl+C and extract the new ZIP into a new folder. Node 24+:

```powershell
npm ci
npm run check
node scripts/saas-browser-server.mjs
```

Open http://127.0.0.1:4178/__test/invitations/start. Invite a fake example.test address.
If prompted, the synthetic owner password is `Beta-test-password-2026!`.
Open http://127.0.0.1:4178/__test/trial/inbox. Each fake message has a Simulate delivery
selector and Apply local event button. These controls sign a synthetic callback and
exercise the same Worker endpoint; they do not call Resend. Select Bounced, refresh
invitations, and confirm resend is disabled. After one minute choose Correct email,
enter a different fake address and confirm. The old link must fail. Simulate Delivered
for the replacement message, refresh, and confirm the status. The replacement remains
Pending until the recipient accepts. Use a private window for acceptance/password login.

Fixture controls exist only in the disposable localhost server. Do not deploy it.
All in-memory data disappears when stopped. Local-only /__test/invitations/age is for
browser automation to avoid waiting a minute and is absent from production routes.

## Later production configuration — not performed

1. Back up the database and apply existing migrations through 0023, then additive
   0024_email_delivery.sql before publishing 2.5.29. It adds indexed receipts; existing
   accounts, device secrets and native agents are unchanged. Reverting code may leave
   the additive table in place; do not replace the database with an old snapshot.
2. In Resend create an outbound webhook for
   https://support.printnexas.com/api/webhooks/resend, selecting the six events above.
3. Store that endpoint's signing secret as Worker secret RESEND_WEBHOOK_SECRET using
   the normal secret-management process. Do not paste it into source, chat or frontend.
   It is a different credential from RESEND_API_KEY. No secret is bundled in this ZIP.
4. Use Resend's test/replay tools and an explicitly approved controlled recipient to
   verify live provider routing. Provider message ID must belong to a RelayDesk outbox
   send for the receipt to appear on an invitation. Dashboard sample IDs are harmless
   unmatched receipts. Historical events require provider replay; no false backfill.
5. Without this configuration existing email sending still works, while delivery stays
   unconfirmed and the UI identifies missing tracking configuration. Public signup and
   mandatory MFA flags remain disabled by default.

The scheduled cleanup retains outbox metadata until 30 days after expiry and receipts
for 37 days after receipt. Encrypted payloads still disappear on successful send,
permanent failure, cancellation or expiry. Old metadata eventually becomes unavailable;
invitation acceptance history remains separately recorded. No indefinite delivery log.

## Validation

The new API tests cover an official Svix test vector, altered/invalid signatures,
rotating signatures, past/future timestamp rejection, oversized/invalid payloads,
duplicate IDs, late/out-of-order events, callback-before-send, scoped owner/company
metadata, conflicting addresses, concurrent corrections and old-link rejection.
The actual workerd/D1 test covers real Web Crypto verification and idempotent delivery
projection alongside invitation quota races. Chromium browser checks exercise bounce,
blocked resend, correction and delivered labels at 320/390/768/1440 in both themes.
CI runs the same browser flow for Chromium, Firefox and WebKit; check run results
separately from local evidence. This review does not claim physical mobile or live
email-provider qualification.

Reference protocols:
https://resend.com/docs/webhooks/verify-webhooks-requests
https://docs.svix.com/receiving/verifying-payloads/how-manual
