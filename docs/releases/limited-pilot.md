# RelayDesk limited launch

Record the commit, Worker version, database migration journal and both installer hashes in the release ticket. Leave the public deployment unchanged while checking the following.

1. Build with Node 24 using `npm ci` and `npm run build`. Run `npm run test:release` with Playwright installed. On the Cloudflare workstation follow [isolated preview setup](../isolated-previews.md). Use `npm run preview:setup` and `npm run preview:deploy` on isolated D1 and R2. Verify the migration history through 0033. Stop if existing migration numbers differ. No production secrets in preview.
2. Follow the [merchant test](razorpay-launch.md). Verify the checkout amount, test mandate, charge, signed webhook, expiry extension, duplicate event, cancellation and processed refund. Reconcile provider and company history. Leave checkout off until the refund issue is resolved.
3. On the signing host use the provider's Authenticode timestamp endpoint in RELAYDESK_TIMESTAMP_SERVER and the certificate store. Run agent/windows-native/build-release.ps1 with -BuildMsi and -CertificateThumbprint. Record genuine results for each qualification gate. Test certificates do not qualify. Run the read-only verification with both extracted release folders and the independently confirmed signer thumbprint.

```powershell
./scripts/verify-production-pair.ps1 -Candidate $newFolder -Rollback $previousFolder -Publisher $thumbprint
```

4. On isolated physical Windows 10 and 11 PCs check a fresh install, enrollment, reboot, two monitors at mixed scaling, view-only switching, shared authorized input, another remote application, network loss and reconnect. Verify view-only users cannot send input. Test the upgrade from the actual previous version, then a failed upgrade in the lab. Confirm recovery of the old version, device identity, service heartbeat, screen and keyboard. Record OS build, versions, timestamps and results without customer content.
5. Compare live D1 history, take a recovery snapshot and record the active Worker before deploying. Confirm the previous Worker can still read the migrated database. Use the production installer mode. Keep general rollout at 0%, pause after one failure and assign only consenting test devices to canary. A 0% policy still offers updates to every selected canary. Check existing assignments before enabling. Use manual billing until the merchant test passes.
6. Start with internal devices, then one consenting company. After 24 hours of healthy check-ins and customer confirmation, review results before increasing reach. Any failed upgrade, missing heartbeat, payment discrepancy or access error stops expansion. Disable rollout, preserve evidence, restore the previous verified package on affected machines and confirm recovery. Revert the Worker only if payment reconciliation can continue. Do not drop billing tables or erase payment history.
