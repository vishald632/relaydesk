# RelayDesk Razorpay launch review

## Launch offer for approval

Pilot with the existing **Starter** plan at a proposed **₹499 per month**, 10 enrolled devices, 2 active accounts including the administrator and a one-day public trial. Billing begins when the first paid charge is confirmed. Checkout shows the charge and the maximum number of payments before redirecting to Razorpay. Confirm the final price, tax treatment, customer terms and refund policy before publishing the paid offer. The seed and live price stay under the platform owner's control.

## Set up the test merchant

1. In the Razorpay Dashboard, switch to **Test Mode**. Open **Subscriptions → Plans** and create **RelayDesk Starter** with a monthly interval of 1 and an INR amount of ₹499. The RelayDesk Starter price in the preview must be 49900 paise. Record the resulting `plan_…` ID.
2. Generate Test Mode API keys in **Account & Settings → API Keys**. Keep the `rzp_test_…` key ID and key secret in the preview's protected configuration. Use the `acc_…` account identifier from the Razorpay webhook event for the same merchant. Keep merchant secrets out of Git, chat, screenshots and logs.
3. With the original [isolated preview](../isolated-previews.md) setup, add the following to its existing protected secrets JSON. All values are JSON strings. Keep the preview bootstrap token and security key. The preview runner rejects live keys and other secret names.

| Setting | Test value |
| --- | --- |
| `RAZORPAY_MODE` | `test` |
| `RAZORPAY_CHECKOUT_ENABLED` | `true` for the test checkout |
| `RAZORPAY_KEY_ID` | Test API key ID |
| `RAZORPAY_KEY_SECRET` | Test API key secret |
| `RAZORPAY_WEBHOOK_SECRET` | Independently generated secret also entered in Razorpay’s webhook settings |
| `RAZORPAY_ACCOUNT_ID` | Merchant `acc_…` identifier |
| `RAZORPAY_PLANS` | JSON map encoded as a string, for example `{"starter":"plan_ReplaceWithTestId"}` |

4. Run `npm ci` and `npm run check`. Run `npm run preview:setup` from the authenticated workstation to apply migrations to its **preview D1**. Use `npm run review:deploy` with the same isolated state to verify served assets. The runner verifies the preview resource identities before using them.
5. In Razorpay Test Mode, add an endpoint at `<preview origin>/api/billing/razorpay/webhook` under **Account & Settings → Webhooks**. Use the same webhook secret. Select `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.paused`, `subscription.resumed`, `subscription.updated`, `subscription.cancelled`, `subscription.completed` and `refund.processed` wherever available. Check merchant account and successful delivery using a real Test Mode event.
6. As platform owner, set the **preview** Starter price to ₹499/month. Create a test Starter workspace and log in as its company administrator. Use **Billing → Razorpay test subscription → Create Razorpay checkout → Continue to Razorpay**. Refresh payment status after completing the Test Mode payment.

## Staging acceptance

- Compare provider plan, price and cycle length with the RelayDesk quote. Exercise successful, failed and abandoned checkout. Verify that a second click keeps the same checkout.
- Confirm that an authenticated mandate alone leaves workspace access unchanged. A verified captured subscription charge extends access through the billed period. Check the workspace expiry in Billing.
- Verify a paid renewal, webhook redelivery, an older event arriving after a newer one, a scheduled cancellation and a refund. Failed renewals preserve the last paid expiry. Cancellations retain already-paid access. Refunds are recorded for operator review.
- Compare the Razorpay payment and the RelayDesk receipt. For a checkout in review, check Razorpay before starting or replacing it. The checkout remains reserved after an ambiguous provider response.
- Sign in to a second company and verify separation. Confirm company signup, administrator email and MFA, agent enrollment, remote input, the customized Windows privacy screen and managed access expiry with the actual release candidate.

## Earlier preview results and reconciliation

- The captured ₹499 Starter charge, signed webhook, paid access through 17 January 2027 and end-of-period cancellation were verified on the isolated preview. The Razorpay dashboard and refund API both rejected the sandbox refund. A merchant support case remains open. The refund handler and reconciliation are covered by local fixtures.
- Enable the full event list above before the pilot and set a monitored alert email on the webhook. A successful checkout page can appear before a charge webhook reaches RelayDesk. Verify the payment in Razorpay and the credit in RelayDesk Billing. Razorpay retries failed delivery for 24 hours and can then disable the webhook. Fix rejected deliveries, re-enable the endpoint if needed and request replay through the provider workflow. Preserve the original signature and event ID. See the [Razorpay webhook guidance](https://razorpay.com/docs/webhooks/best-practices/).
- The deployed Worker's existing five-minute schedule checks at most four known subscription IDs and four recent payment IDs per run. It rotates through due records, retries a failed lookup after one hour, and waits a day after a successful lookup. The built-in Preview lacks Cron Triggers. Reconciliation is exercised in the automated billing tests.
- The job reads Razorpay. It closes locally tracked subscriptions when Razorpay reports a terminal state. It starts checking unactivated checkouts after 48 hours. It records processed refunds from the most recent 100 refunds per checked payment for the last 180 days. The same refund ID received by webhook is stored once. Payments and refunds remain visible across checkout changes in the same workspace.
- Payment activation and renewal still use a verified captured charge webhook. Investigate a captured charge missing from RelayDesk by comparing both payment records and replaying Razorpay's signed event. An ambiguous checkout with no known Razorpay subscription ID needs manual review before opening another checkout. Refunds keep the paid access expiry for operator review.
- Review the Worker logs for reconciliation retries, confirm the Razorpay webhook endpoint is enabled, and reconcile before enabling checkout if provider or webhook failures persist. Unresolved sandbox refund acceptance requires resolution or an explicit business decision before the live pilot.

## Production approval and operation

- Confirm Razorpay account onboarding, subscription payment methods, settlement details and the legal business identity. Review the public pricing, terms, privacy, refund and cancellation, digital service delivery and support information for your launch. Verify invoicing and tax handling with the business owner. Publish after approval.
- Use a separate live plan and live server credentials. Live billing configuration requires `RAZORPAY_MODE=live`, a live key ID and the exact production origin `https://support.printnexas.com`. Keep `RAZORPAY_CHECKOUT_ENABLED=false` until the signed live webhook, plan configuration and launch acceptance are reviewed. Deploy the additive migrations before the Worker. Review separate dashboard and agent release changes before bundling them.
- On launch, verify one authorized pilot payment end to end. Compare the provider charge, settlement record, receipt and access expiry. Review refunds or unapplied payments in RelayDesk Billing and Razorpay. An owner change to a company subscription stops automatic access changes for its existing checkout, so reconcile the charge or cancel the old mandate before switching plans.
- If checkout needs to be paused, set `RAZORPAY_CHECKOUT_ENABLED=false`. Existing subscription webhooks and cancellations stay available. Keep the billing endpoint and database migrations in place for paid customers while reconciling Razorpay. A rollback of application code must preserve processing for already-created subscriptions.

## Integrated candidate

The earlier preview results apply to the billing branch alone. Preserve the support migrations 0030 and 0031. Apply 0032, 0033 and 0034 only after comparing the target journal. Use a fresh preview if the earlier payment draft already occupies those numbers. Never repeat the payment tables on an existing preview.

Map each approved INR plan separately in RAZORPAY_PLANS. Starter, Team and Business can each use a merchant plan matching their configured price and interval. Leave unsupported plans unmapped. Checkout uses the subscription link returned by Razorpay. Eligible cards, UPI AutoPay and eMandate depend on merchant and bank support. A monthly subscription has up to 12 payments and a yearly one has up to 3. No price is set by the integration.

## Email-first AutoPay signup

Apply migrations through 0034 before enabling signup. Keep existing subscriptions unchanged. With verified email delivery, PUBLIC_SIGNUP_ENABLED and RAZORPAY_CHECKOUT_ENABLED both set to true, /signup offers every public, priced INR month or year plan mapped in RAZORPAY_PLANS. Confirm each mapping against the merchant dashboard. Plans without a valid mapping require sales contact. Disabling checkout restores the older manual signup flow. Disable public signup too if closing enrollment. Keep webhooks and cancellation available for existing subscribers.

1. Run node scripts/test-trial-autopay.mjs for simulated email, authorisation, cancellation and payment events. Use an isolated test environment with a mail sink. Keep production email keys out of the preview.
2. Verify a six-digit code within ten minutes. Review the selected price, payment count, first scheduled debit and cancellation terms. The ten-minute approval window starts after email verification. The first debit is scheduled 24 hours after that window closes. Approval may involve a refundable verification amount. Access opens once the merchant confirms authorisation. A late event can delay access.
3. Using the actual test merchant, check hosted checkout and subscription.authenticated delivery. Verify the signed webhook or provider reconciliation activates only that workspace. Check the dashboard and test cancellation in Company & billing before the first debit. Confirm the mandate is cancelled at Razorpay.
4. In a separate test workspace, verify the full charge and renewal against subscription.charged, including the amount and dates. Exercise failed payments, expiry, duplicate events and refunds. Confirm the payment method supports the scheduled start and required advance notice. Do not enable live checkout until these checks, pricing and customer terms are complete.

## Private single-cycle release

The monitor release uses the original viewer and installer. Apply additive migrations 0031 through 0034 in order. Migration 0031 reserves the shared-input column with default 0 and does not enable shared control. Create the dedicated private catalog row separately, never by editing Starter.

    INSERT INTO subscription_plans(id,name,device_limit,technician_limit,trial_days,public,updated_at,price_minor,currency,billing_interval) VALUES('pilot_inr1','Private pilot',1,1,1,0,unixepoch()*1000,100,'INR','month');

Keep RAZORPAY_CHECKOUT_ENABLED=false. GET /signup/pilot performs a read-only Razorpay plan check. Confirm key mode and merchant ID, configure the signed production webhook, then set RAZORPAY_PILOT_ENABLED=true only for the private pilot. Only the verified pilot address may enroll. The charge is capped at one cycle of INR 1, with a separate refundable INR 5 verification. Confirm total count, authorization, cancellation and payment from the actual provider before wider release. Remove the pilot flag to stop signups. Cancel any outstanding mandate separately at the provider. Keep receipt processing enabled.
