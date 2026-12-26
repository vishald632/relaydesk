# Private enquiry notification inbox — 2.5.33

2.5.32 incorrectly required the receiving inbox to use the company domain. A
receiving mailbox and a verified sending domain serve different purposes. This
patch accepts a valid owner-configured notification address, including Gmail,
while the Resend sender must still use printnexas.com or its subdomains.
The recipient is never taken from a public enquiry request or visitor input.

Private notification addresses are returned only by the authenticated platform
owner endpoint. Public product pages get a separate projection: an address is
published only if it uses the company domain, otherwise the contact form is used
without displaying a recipient address. A private Gmail recipient is not embedded
in the product HTML, browser script, receipt message or visitor response.

Use the already authorized notification recipient in the private deployment
package. Its address is a Worker variable, not hard-coded into the application.
Keep existing verified sender, Resend API/webhook and application security keys.
This does not create a mailbox, change account email or enable signup/reminders.
No new schema migration. Existing migration 0027 and records are retained.

Tests exercise Gmail routing using a synthetic fixture address, same-origin and
header-injection guards, absence from public pages, atomic deduplication, encrypted
outbox and owner reads, and actual workerd/D1 behavior. All provider calls during
testing are intercepted; no real notifications are sent. Existing visitor Reply-To
and owner delivery/review controls are unchanged.

For a future authorized production rollout, verify migrations through 0027, back
up D1 and deploy the exact qualified source with --keep-vars and the explicitly
chosen ENQUIRY_NOTIFICATION_TO. Do not alter the sender merely to change the
recipient. If Owner > Enquiries still reports incomplete email setup, check the
existing verified company-domain sender/account email settings before testing.
Submit one intentional contact enquiry after deployment and verify the owner
record, actual notification receipt, visitor Reply-To and no public email leak.
Agent remains 2.6.14. No device enrollment or installation change is required.
