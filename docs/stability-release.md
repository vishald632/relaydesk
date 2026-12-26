# RelayDesk 2.5.20 maintenance release

## Changes

Expired recordings and transfers retain their storage key when deletion fails. They are marked expired, receive a generic pending-deletion message and are selected again by subsequent cleanup runs. A successful retry clears the key and pending message. Already-missing objects are idempotent success. Updates check the selected key and expiry so a stale cleanup snapshot cannot erase a newer row. The existing 25-row limit and hourly cleanup schedule remain; this release does not promise a new cleanup throughput or repair orphaned objects whose keys were already lost before deployment.

Audit CSV applies a shared safe text-cell formatter to every field. Formula-leading values, including whitespace/format-prefixed variants, receive a leading apostrophe in addition to normal CSV quoting. Commas, double quotes, multiline text and Unicode survive quoting. This intentionally changes exported risky text to make its text interpretation explicit; spreadsheet save/reopen behavior still needs acceptance in the organization's spreadsheet application.

The dashboard version is generated from package.json. The Worker expected native version is generated from native Directory.Build.props and is now 2.6.14. A generation guard checks that native runtime and HTTP User-Agent versions agree. It fails the build on drift. No agent executable is replaced by this dashboard deployment.

Installer uploads retain signed/MSI-signing metadata and recognized qualification gates. The release build includes its gate evidence in release.json. The readiness API separately reports productionSigned, productionEligible, signatureVerification and publication mode. The normal external-certificate profile is user-supplied; development certificates never qualify for production. Existing published records without evidence remain unverified rather than being retrospectively declared qualified.

These fields describe publisher-supplied build evidence. The Worker does not perform Authenticode verification of Windows executables. Windows publisher/hash/signature checks and real qualification remain necessary. Do not manually mark gate files true to obtain a ready status.

Optional Worker variable INSTALLER_PUBLICATION_MODE=production requires a qualified external-signer release and all seven recognized native gates at upload start and completion. An unset value defaults to controlled-test publication compatibility. Unrecognized configured modes fail closed instead of silently downgrading to controlled-test. This release does not enable production publication mode, replace active installers, modify rollout policy, or claim existing binaries are production-qualified. The policy controls new publication; switching it does not remove an existing active installer.

Windows compilation, policy, viewer and controlled-test packaging checks now run for relevant pull requests regardless of branch names, and for relevant main pushes. The native viewer UI workflow also covers relevant PRs. Tests produce controlled-test artifacts only; no installer is published automatically. The false native qualification gates remain false until actual evidence is available.

## Deployment and review

Extract the complete ZIP into a new folder and run Deploy-Stability.ps1 with Node.js 24+. It verifies release hashes, installs dependencies, runs the full checks, verifies all existing database migrations through 0020, exports a private D1 backup, dry-runs and deploys. No new migration is applied. Keep Agent 2.6.14 and the previous working ZIP. Existing Worker secrets and stored records are retained.

Configuration defaults match 2.5.19: public signup and mandatory administrator MFA remain disabled in the included wrangler.toml. If deployment configuration was deliberately changed outside that release, reconcile the chosen configuration before publishing. Preserve the security encryption key and account-email secrets.

After deployment:

- Confirm Dashboard 2.5.20, login/MFA and device viewing/control.
- Export Audit history and open in a supported spreadsheet; formula-looking messages should be text. Check quotes, commas and Unicode too.
- Review expired transfers/recordings. Failed deletion remains pending and expired; a later successful cleanup removes the object. Never deliberately interrupt production storage to test this; fault-injection is covered by isolated regressions.
- As platform administrator, inspect /api/admin/release-readiness. Expected agent version is 2.6.14. Unverified old artifacts should stay unqualified. Normal company users remain denied.
- Verify input, scrolling, clipboard and upload/download on a real enrolled device.

This is the first maintenance stage from the project review. D1 write throttling, polling/update-loop changes, mixed-DPI agent work, email invitations, delivery webhooks and billing automation are separate follow-up upgrades.
