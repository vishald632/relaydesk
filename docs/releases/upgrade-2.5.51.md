# Dashboard 2.5.51 and Windows Agent 2.6.17

## What changed

- During a browser switch, existing controllers resume automatically after a matching capture acknowledgement and a new video frame. Older agents, browsers without frame callbacks, snapshots and the native Windows viewer still require visual confirmation. View-only sessions remain read-only. Existing video transport stays open while switching. The browser can recover the agent's capture confirmation through the Worker and preserves the latest valid choice when an earlier request fails.
- Quick Support creates a one-time link for a consent-based session. The customer can chat before sharing. Cancelled screen selection preserves the chat, and a failed send preserves the draft. The technician can end the session from the Quick Support page.
- The Devices page requests one page at a time. Totals and filters cover the whole authorized fleet. The latest selected device remains accessible while you page through the list.
- Diagnostics shows recent connection times, screen change failures and reconnect outcomes. Browser frame timing measures frame arrival. The technician confirms the display visually.
- The TypeScript database model covers all migrated tables and columns. Checked-in SQL migrations are the database history. Use the parity test before preparing new migrations. The historical Drizzle snapshot does not describe the current database.
- Razorpay test subscriptions support an INR checkout and test charge and refund activity. The test ledger is separate from company access and manual billing. The production site disables test checkout.

## Staging and rollout

1. Build from the reviewed candidate with Node 24. Run `npm ci`, `npm run check` and `npm run review:check`. Use the source audit to record the exact commit, build and migration history.
2. Use the [isolated preview setup](../isolated-previews.md). From an authenticated workstation with the saved preview state, run `npm run preview:setup` to apply the additive migrations to the preview database, then `npm run review:deploy` to check the existing review host and served bundles. The manual GitHub staging workflow uses the same isolation checks.
3. Compare Windows 10 and 11 on two physical monitors. Label each display, test fast returns and mixed resolutions, and confirm input remains paused until you resume it. Compare the time to the correct visible image over at least 30 switches per setup. Test agent installation, authorized remote access, disconnect, reboot and rollback. CI test installers use a development certificate.
4. Before production rollout, capture the deployed revision and production bindings and flags. Preserve working signup, MFA and storage settings. Review migrations `0028_monitor_capture_ready.sql` and `0029_test_billing.sql`. Apply these additive migrations before the new Worker. Retain the 2.5.49 Worker and existing agent installer as rollback options. Both additive migrations can remain in place when restoring older code.
5. Qualify the production-signed agent before publishing a production update. Verify Authenticode on the exact MSI and the installed payload, including the media runtime. Keep the existing update ring assignments during the pilot.

## Test checkout configuration

Use a disposable local Worker or an isolated preview. A Razorpay test account needs a test key ID, key secret, webhook secret and account ID. Configure a map from RelayDesk plan IDs to Razorpay test plan IDs in `RAZORPAY_TEST_PLANS`. Keep the interval and paise values identical. Enable `TEST_BILLING_PROVIDER=razorpay` only in that test environment. Configure the test webhook at `/api/billing/test/webhook` for subscription and refund events.

The adapter verifies the raw webhook signature before recording events. It checks the provider account and price, deduplicates event IDs and records refunds against the matching test payment. An uncertain provider response reserves the checkout for later reconciliation. Resolve it in the test account rather than creating a second checkout. Live merchant activation and legal invoice requirements are separate release work.
