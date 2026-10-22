# Website enquiries and Resend — 2.5.32 review

Update: 2.5.33 removes the receiving-domain restriction while retaining the company
sender. See [private notification inbox](private-enquiry-inbox-2.5.33.md).

The public Contact form previously opened a mailto draft. It now posts to the same
RelayDesk website, stores an encrypted enquiry, and transactionally queues one
Resend notification. Receipt means the enquiry was saved; it is not a promise that
the notification reached an inbox. Owner > Enquiries shows notification queue and
signed delivery status separately from enquiry status (new, reviewed, closed).
No account, trial, device, ticket or payment is created by submitting this form.

## Company domain and receiving inbox

The website stays at `https://support.printnexas.com`. No `vishaldubey.in` address
or link remains in the public product pages or the new enquiry flow.
Configure `ENQUIRY_NOTIFICATION_TO` on the Worker to an EXISTING receiving mailbox
at `printnexas.com` (or its `support.printnexas.com` subdomain). No mailbox name is
assumed or created. The existing Resend `RESEND_FROM` sender must also belong to
one of those company domains and be verified in Resend. Retain your existing
Resend API key, webhook and RelayDesk security key. Never rotate that security key
for this update: it protects existing account data and encrypted outbox content.
Use the existing verified sender if it already uses the company domain.

Resend authenticates the company sender. The validated visitor address is Reply-To,
so a human can reply from the notified mailbox. Only the configured team inbox
receives notifications. No automatic acknowledgement is sent to a visitor address.
If email settings or domain configuration are missing, the form keeps its fields
and reports unavailability; it does not claim receipt or save an incomplete record.
The owner dashboard shows an email setup warning in this case.

## Reliability and access

- Each browser submission has a random request ID, with a content digest checked
  on retries. A single D1 transaction inserts the encrypted record and notification
  queue item. Concurrent retries do not create another enquiry or queued email.
- The existing encrypted outbox provides provider idempotency, claims, bounded
  retries and five-minute cron recovery. Provider failure after receipt preserves
  the enquiry and shows pending/failed notification status to the owner.
- Signed Resend webhook events report delivery, delay, bounce, complaint and failure;
  accepted-by-provider remains distinct from delivery. No new webhook endpoint needed.
- Only browser platform administrators may list/change enquiries. Customer admins,
  technicians, viewers and native-launch sessions cannot access them. UI text is
  escaped. Status updates use revisions and emit an audit event without the message.
- Enquiry content is encrypted using the existing application security key. Email
  and IP rate identifiers use keyed digests; no raw IP is stored in this table.
- The endpoint requires same-origin JSON, bounds requests and fields, validates
  topic/counts/email, and rejects a honeypot or submission under two seconds old.
  Atomic limits: three per IP/15 minutes, three per email/hour and 30 globally/hour.
  These are basic abuse controls, not proof that a visitor is human. Global limits
  can temporarily block legitimate submissions during abuse.
- Application enquiries expire after 90 days, disappear from the owner listing,
  and are deleted by hourly cleanup. Outbox retention follows existing account-mail
  cleanup. Mail delivered to an external inbox/provider follows its own retention.
- New lists use cursor pagination (25/page), status filters and light/dark layouts.
  Closing an enquiry does not delete it, send a reply or change any subscription.

## Local review (fake email only)

Use Node.js 24+. Extract the review ZIP to a new folder. Open PowerShell there:

```powershell
npm ci
npm run check
node scripts/saas-browser-server.mjs
```

Open `http://127.0.0.1:4178/__test/enquiries/start`. Fill the contact form, wait at
least two seconds and press Send enquiry. A receipt with a reference should appear.
The fixture uses fake company-domain credentials; it sends no real mail.
Visit `/owner/enquiries` to see the record, review it or change its status. Open
`/__test/trial/inbox` and apply a Delivered event to the New RelayDesk enquiry
notification, then refresh owner enquiries. Delivery must be separate from receipt.
Stop the server to discard local data. Fixture endpoints are never deployed.

Automated browser review needs a FRESH fixture for each engine:

```powershell
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
$env:RELAYDESK_TEST_BROWSER = "chromium"
node scripts/saas-browser-test.mjs
```

Firefox/WebKit use their own engine setting/install. The new browser check covers
actual submit/retry, fake notification, signed delivery, owner status/customer
isolation and 320/390/768/1440px in both themes. Actual workerd/D1 tests exercise
concurrent submissions, encryption, provider failure/retry and stale status saves.

## Production boundary

2.5.31 is the working live version. This review adds migration
`0027_product_enquiries.sql`; it adds a table/indexes without changing customer,
user, device, subscription or reminder records. A future authorized deployment
must verify migrations through 0026, back up production D1, apply only 0027,
configure the receiving company inbox, and deploy the exact qualified 2.5.32 source
with existing variables/secrets retained. Do not use the older 2.5.31 deployment
script or default staging config for this update. New deployment tooling must pin
the 2.5.32 manifest and target explicitly. No production publication, migration,
secret change, invitation, enquiry notification or agent update is performed by
this review. Agent remains 2.6.14. Verify real receipt/Reply-To and owner visibility
with one deliberate enquiry after deployment. Deleting application rows does not
recall delivered mail. Keep additive tables if reverting the code.
