# Trial and subscription management — 2.5.31

RelayDesk subscriptions remain manually managed. This upgrade makes trial follow-up, expiry and renewal easier to operate. It does not add a payment gateway, recurring charges, invoices or automatic trial-to-paid conversion. Native Agent remains 2.6.14.

## Where to find the controls

| Screen | What changed |
| --- | --- |
| Owner > Overview | Follow-up shortcuts for trials ending soon, renewals due, expired companies and incomplete setup. |
| Owner > Customers | New filters: trials ending within seven days, active subscriptions due within seven days, and incomplete setup. Search and pagination remain company scoped. |
| Owner > Subscriptions | Same expiry filters, reviewed manual renewal, duration shortcuts and existing activation/extension/suspend/resume actions. |
| Owner > Customers > company > Subscription | Access timeline, usage limits, reminder settings and recent delivery history, plus subscription audit history. |
| Customer > Company & subscription | Time remaining, expiry, capacity and manual renewal information. Expired customers can still see account/subscription information. |

“Incomplete setup” uses all four existing milestones: administrator profile/password, first enrolled device, agent check-in and displayed first screen. It is not a keyboard/mouse qualification claim. Companies shown in the owner console do not grant the owner a remote-control lease.

## Access actions

| Action | Result |
| --- | --- |
| Activate | Manually sets active company/subscription access with the selected plan and future expiry. |
| Renew | Activates manual paid access and moves expiry beyond both today and the previous expiry. A trial becomes active; no payment is collected. |
| Extend | Moves expiry forward while preserving the current plan, subscription status and company suspension. Use this to extend a trial without marking it paid. |
| Suspend | Pauses the company immediately and preserves its plan/status/expiry. Existing restrictions and safety reconciliation apply. |
| Resume | Removes suspension while preserving plan/status/expiry. Expired access needs a future expiry through activation/renewal/extension. |

+7, +14, +30 and +90 day shortcuts calculate from the later of today or the existing expiry. Custom exact dates remain available. The review shows local time and UTC. A reason/reference and fresh owner reauthentication are required; concurrent edits return a conflict. The new UI declares its action and the server validates its semantics. Older authenticated owner clients retain their compatible manual-change API.

Subscription history records the action, before/after plan, company status, subscription status, expiry, revision and reason. It is access administration history, not proof of payment. Customers receive the existing limited subscription history fields; private owner reasons and other customers' information are not exposed.

## Optional reminder emails

Existing companies and new companies start opted out. The owner must select a verified, active company administrator with a configured password, select email windows, enter a reason, review the recipient/settings and confirm. This is separate from company setup email: a queued setup invitation alone is insufficient for reminder eligibility.

| Window | Eligibility at the scheduled check |
| --- | --- |
| 7-day | More than 3 days and no more than 7 days remain. |
| 3-day | More than 24 hours and no more than 3 days remain. |
| Final day | More than zero and no more than 24 hours remain. |
| Expired | Expired within the last 7 days. |

Each selected window is checked by the existing five-minute scheduler. Only the current window is queued; enabling at two days remaining does not send the seven-day message as catch-up. Delivery is asynchronous, not guaranteed at an exact instant. No backfill is sent for subscriptions expired seven days or longer.

A database uniqueness constraint and conditional transactional insertion permit one reminder per company/subscription revision/window, including concurrent scheduler runs. Changing reminder settings does not reset this deduplication. A later subscription revision is a new cycle. A reminder links to normal sign-in/billing, never to a password token, payment page or unauthenticated account action.

The scheduler requires an active company with active/trialing subscription status and an eligible bound administrator. It checks eligibility again before dispatch. Renewal and reminder-policy writes cancel obsolete unsent payloads transactionally. Changed email, role, verification, company status or expiry window prevents queued delivery. Already submitted/in-flight provider requests cannot be recalled.

The encrypted existing account email outbox supplies retry/backoff and provider idempotency. Batches are bounded (up to 40 new reminders per scheduler tick, existing sender up to 3 queued messages per drain); high-volume delivery can queue. Watch Owner > Account emails and reminder history before a larger rollout. Delivery receipts and outbox retention follow existing account-email policy; recent reminder metadata remains even after a queue record expires. The UI shows the latest 30 reminders.

Provider acceptance means the provider accepted the API request. “Delivered to recipient mail server” requires a signed delivery receipt. Neither means the email was read. Delayed, bounced, failed and spam-complaint states are visible. Operators should disable reminders and contact the customer after a bounce/complaint; this release does not add a persistent global email suppression service.

## Local review without sending email

With Node.js 24+, from a fresh extracted review folder:

```powershell
npm ci
npm run check
node scripts/saas-browser-server.mjs
```

Keep that terminal open. Visit `http://127.0.0.1:4178/__test/subscriptions/start`. This creates a disposable verified synthetic customer with five days left and opens its access dialog. The fixture uses in-memory data and intercepts account mail; it does not connect to production data or Windows agents. Do not enter production credentials or expose the fixture beyond localhost.

1. Choose Extend, +7 days, enter a reason and Review access change. Confirm. Verify the subscription remains trialing.
2. Manage access again, choose Renew, +30 days, enter a manual reference and review/confirm. Verify active access and the later expiry. If asked, the synthetic owner's local test password is `Beta-test-password-2026!`.
3. Open Owner > Customers, search “Subscription lifecycle fixture”, open the company and its Subscription tab. Read the before/after history.
4. Reminders must initially be disabled. Enable them, select the eligible administrator, choose windows, enter a reason and review/confirm. Nothing is mailed by saving alone; the scheduler normally runs on its cron in deployment.
5. To simulate a due reminder locally, open a second PowerShell in the SAME folder. Use the company ID displayed in the browser:

```powershell
$customerId = 'company_ID_SHOWN_IN_THE_LOCAL_PREVIEW'
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:4178/__test/subscriptions/due' -ContentType 'application/json' -Body (@{id=$customerId} | ConvertTo-Json)
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:4178/__test/subscriptions/tick'
```

6. Refresh reminders and expand history: provider acceptance should appear. Open `http://127.0.0.1:4178/__test/trial/inbox`, choose Delivered under the synthetic reminder and Apply local event. Refresh reminders: delivered should appear separately. Repeating the tick must not send a duplicate in that revision/window.
7. Disable reminders with a reviewed reason. Test expiry filters, phone widths and both themes. Stop the preview with Ctrl+C to discard the in-memory test data.

The fixture aging/tick endpoints exist only in `scripts/saas-browser-server.mjs`, never in the production Worker. Actual new tests cover precise expiry boundaries, tenant/origin/reauth guards, stale policy and subscription edits, verified recipients, concurrent scheduling, encrypted payloads, obsolete queue cancellation and signed delivery UI.

## Deployment review

Review release only. No remote migrations, production publication, live emails, secret changes, signup/MFA rollout or installer publication are authorized by building this package.

A future authorized deployment must back up the current D1 database, verify migrations through 0025 and apply additive `0026_subscription_reminders.sql` before publishing 2.5.31. It creates reminder tables and an expiry index; it does not rewrite users, devices, existing plans, expiry dates or memberships. Existing account-email credentials and signed webhook configuration are reused. Keep public signup and administrator MFA rollout flags at their currently reviewed values. Earlier release deployment scripts must not be used for this version.

After deployment, start with one reviewed customer policy and confirm real provider delivery, cron execution, renewal and cancellation. Physical mobile/device and real provider qualification remain separate from local/browser fixtures. For a code rollback, disable enabled reminder policies before reverting the Worker and leave additive tables in place; do not restore an older database over newer customer data.

## Plan editor focus correction (review revision)

A Windows WebKit run timed out at the plan editor's focus-return assertion. The
editor previously remembered `document.activeElement`; a pointer click need not
focus its button in WebKit. The catalog now passes the actual triggering button.
Focus returns after the modal closes and the trigger is enabled, including save.
The original browser assertion remains. A separate regression also exercises
Escape, dirty discard, create cancellation and save with an unfocused trigger.

Use a fresh extracted folder and a fresh local fixture for every browser run.
Stop the previous fixture with Ctrl+C. In the new folder run `npm ci`, then
`npm install --no-save --package-lock=false playwright@1.62.1` and
`npx playwright install webkit`. Start `node scripts/saas-browser-server.mjs`.
In another PowerShell in the same folder run:

```powershell
$env:RELAYDESK_TEST_BROWSER = "webkit"
node scripts/saas-browser-test.mjs
```

Do not browse or manually change the fixture during the automated run. The
fixture is disposable, intercepts email and does not change production data.
WebKit success must be observed on a working local browser environment; a build
or a Chromium result does not establish WebKit compatibility.

### Mobile navigation focus correction

The user's Windows WebKit run passed all plan focus regressions, then failed the
existing navigation-close focus assertion. Navigation now supplies its explicit
opening button to the modal focus hook. The hook's default behavior for other
drawers is preserved. A regression opens navigation with a different focused
control, checks forward/reverse Tab containment, then checks restoration after
Escape, its close button and the backdrop. Existing browser assertions remain.
Re-run WebKit on a fresh fixture using the commands above before deployment.
