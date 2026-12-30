# Nexas Remote automated Windows release staging

The currently published 2.6.25 installer remains unchanged. Incoming GitHub builds use a separate R2 bucket, never the production bucket. A staging record is not evidence of production qualification. CI development certificates are disposable, and installing a differently signed update can be rejected by the installed publisher pin. Do not release these builds to existing customers.

## One-time account configuration

1. Create a private R2 bucket named `nexas-native-release-staging`. Do not enable public access or grant CI access to the production bucket. Configure a lifecycle expiration for old candidate objects (e.g. 30 days); the admin page handles expired files as unavailable. Keep the production bucket's rollback files untouched.
2. Create an R2 Object Read & Write token scoped only to this bucket. Store the access key ID and secret directly in the GitHub Actions environment `native-release-staging`, as `NEXAS_R2_STAGING_ACCESS_KEY_ID` and `NEXAS_R2_STAGING_SECRET_ACCESS_KEY`. Do not put keys in source, workflow inputs or chat. Restrict deployments in that environment to the protected `main` branch.
3. Create the environment variable `NEXAS_R2_ACCOUNT_ID` containing the Cloudflare account ID, and repository variable `NEXAS_R2_STAGING_ENABLED=true` only after the bucket and credentials are ready. The build job does not receive R2 credentials.
4. The candidate Worker configuration binds the separate bucket as `NATIVE_RELEASE_STAGING`. Provision it before deployment. The platform release-readiness API is platform-admin-only; it reports the latest staged candidate separately from the existing published release.

## What happens automatically

After a successful main-branch Windows build, the stage job fetches its GitHub artifact, validates the canonical URL, release version, package headers, sizes and SHA-256 of each installer. It uploads the EXE, MSI, bootstrap, release manifest and optional public test certificate into a unique workflow-run prefix. The candidate marker and latest pointer are written last. Older or equal versions cannot replace the review pointer; an interrupted upload cannot become the latest candidate. The pointer is not a live download manifest. Pull requests, non-main branches, failed builds and an unset enable variable cannot start a cloud upload.

## Validation and publication

In Super Admin → Release readiness, inspect the staged build version, files, signing profile and GitHub run, separately from the current published agent. Local source and staging checks do not substitute for clean Windows 10/11 tests, an upgrade test, publisher verification and an end-to-end remote connection. Retain the current 2.6.25 installer as rollback. Existing update verification and publication requirements are unchanged.

At this stage the system intentionally **does not automatically activate or import development-signed candidates into the live download bucket**. A safe approval/import operation will need an authenticated, reauthorized platform owner, consistent full/MSI/bootstrap manifest publication, complete package integrity evidence and a compatible signing publisher. The current manual publication flow remains unchanged. No new production certificate, paid upgrade, public bucket or production credential is required for staging.
