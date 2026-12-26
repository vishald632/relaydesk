# Private pilot release checks

This release preserves the existing browser viewer. The public checkout switch stays off throughout the pilot.

- Verify the migration ledger through 0034 and the private INR 100 paise plan.
- Check /signup/pilot before enabling the separate pilot flag. Verify the signed subscription webhook at /api/billing/razorpay/webhook.
- Confirm normal signups and public prices are unchanged. Check the pilot checkout for one cycle, a 24-hour trial and no additional renewal.
- Check the provider record and application access for the same workspace after payment. Monitor failures and refunds before approving a broader launch.
