# Isolated Cloudflare preview setup

## Root cause and scope

The supplied build `2dee2f4c-09ec-4157-a203-c295644fc5d4` successfully ran `npm run build`, then failed at `npx wrangler preview` because the default production config has no `previews` block. Compilation was successful; this was preview deployment configuration.

This change adds a separate preview-host Worker, preview D1/R2 resources, a native Preview with its own Durable Object namespace, a guarded setup/deploy runner and an exact Wrangler 4.155.0 dependency. The original `wrangler.toml`, production routes, bindings, secrets, signup/MFA defaults, SQL migrations, app behavior and Agent 2.6.15 remain unchanged. Dashboard version remains 2.5.36. No migration number is added.

A separate host is deliberate: the production Worker has `preview_urls=false`. Enabling preview URLs on that host could require a production settings/deployment change. This runner instead creates a randomly named `relaydesk-preview-xxxxxxxx` host with preview URLs enabled. Neither its host nor its database/bucket can use a production identity.

**Preparation does not mean deployment.** Cloudflare CLI is unauthenticated in this assistant environment, so resource creation, actual URL provisioning and Cloudflare Build settings still require the account owner's authenticated setup. Never paste an API token or the generated preview keys into chat.

## First setup on Windows

Use the full source from `release/isolated-previews` (or its matching source ZIP), not an older release directory. Node.js 24 or newer is required. Extract into a new folder. In PowerShell in that folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-preview.ps1
```

The script installs the exact lockfile, builds, runs isolation checks and opens Cloudflare login. After login it runs `npm run preview:setup`. Authenticate to the existing account; no production token file is imported.

The setup performs real staging-only actions, subject to your Cloudflare resource usage:

1. Save a random resource identity and fresh preview-only security/bootstrap keys locally.
2. Create or reuse that exact named preview D1 database. Refuse any saved UUID/name mismatch.
3. Create a separate R2 bucket and confirm it. A bucket-creation crash with ambiguous state stops for inspection rather than silently adopting or deleting a bucket.
4. Apply current migrations only to generated `PREVIEW_DB` configuration. Inspect applied names and require exact current history.
5. Run pinned `wrangler preview` against the separate preview host, using a generated `previews` block with `DB`, `BUCKET`, `SIGNAL_HUB` and preview variables. The pinned CLI provisions a missing preview parent host and isolates the Preview's Durable Object namespace.
6. Discover the returned workers.dev origin, save it and redeploy the same Preview with its correct `PUBLIC_APP_URL`.

The runner prints the Preview URL and local file paths, not secret values. Open the Preview URL followed by `/setup`, use the generated `BOOTSTRAP_TOKEN` from your own local secrets file, and create a separate test owner/password. These resources start empty; production users/devices are not copied.

Retain this folder for safe retries:

- `.relaydesk-preview/resources.json`: account, staging resource identities and discovered URL.
- `.relaydesk-preview/secrets.json`: private preview-only key and bootstrap token.
- Generated preview/migration config files.

All are ignored by Git. Existing keys are reused. Missing keys for an existing setup cause a hard stop; they are never automatically rotated. No automatic cleanup deletes resources. Do not remove state and create a new environment on every retry. Temporary upload key files are deleted even if upload fails.

The Preview initially supports account/dashboard validation. Signup, real outbound email and online billing are disabled/unconfigured; no production sender, SFU, payment or enrollment credentials are copied. Remote media and real-email testing require a separate approved test-credential stage. The Preview has no cron triggers or custom-domain route. It uses authenticated management and a high-entropy setup token; protect its public workers.dev URL with Cloudflare Access before exposing it beyond trusted review.

## Configure automatic Preview builds after setup

In Cloudflare **Worker → Settings → Build**, configure the **Preview command**, not the production Deploy command:

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Preview command | `npm run preview:deploy` |
| Production Deploy command | Leave the existing approved value unchanged |
| Preview builds | Enable for this review; the runner accepts only `release/isolated-previews` |

For this initial review, approved builds use one dedicated preview resource pair. In Settings → Build → Branch control, preview builds may be queued for every non-production branch; the runner rejects other `WORKERS_CI_BRANCH` values before cloud operations. If your dashboard offers a branch include filter, restrict it to `release/isolated-previews`; do not rely on such a filter being available. Future independent branches need an explicitly reviewed resource mapping; do not share customer data across branch environments.

Under **Build variables and secrets**, add these two build-only inputs from your own local files:

| Build input | Value source |
|---|---|
| `RELAYDESK_PREVIEW_RESOURCES` | Complete JSON contents of `.relaydesk-preview/resources.json` |
| `RELAYDESK_PREVIEW_SECRETS` | Complete JSON contents of `.relaydesk-preview/secrets.json`; store as an encrypted secret |

Do not put these into the production Worker's runtime Variables & Secrets. Do not paste their values into GitHub, logs, screenshots or chat. Resource IDs are configuration, but the keys remain private. The build runner writes a short-lived private upload file and sends only these preview keys to the Preview via `--secrets-file`.

The Builds API token must have access to the new preview host, D1 metadata/reads and R2 bucket metadata. The automatic Builds token may need its staging permissions reviewed: inspect its scope in the Cloudflare dashboard rather than putting another credential into source. Setup additionally needs permissions to create staging resources and apply staging D1 migrations. The script never prints the token, changes it or grants itself permissions.

Start a **new build for the updated commit on `release/isolated-previews`**. A retry that checks out the old `16a01dba` commit will not contain this runner. The generated `wrangler.preview.json` has the required `previews` block; the original production config is not used by the preview command. The existing failed check cannot become green until these authenticated resource and build-setting steps are complete.

`preview:deploy` verifies source/build consistency, confirms the database UUID really belongs to the named preview database, confirms the bucket exists and requires the exact migration history. It performs read-only staging metadata/schema checks, then only the `preview` command. It does not create resources or apply migrations during CI. Future migrations require a reviewed local `preview:setup` run on staging before another preview deployment.

## Local validation

```text
npm ci
npm run check
node scripts/test-preview-config.mjs
```

The isolation tests cover forbidden production Worker/DB/bucket/origin/account settings, unexpected secrets, approved build branches, pinned Wrangler parsing, remote UUID/name mismatches, incomplete migration history, stable fresh/resumed provisioning and key cleanup after interrupted uploads. They use synthetic Cloudflare responses and make no cloud request.

The generated preview-host configuration was also bundled with the pinned CLI using `deploy --dry-run`. That validates compilation only; the deploy dry run does not activate Preview bindings or qualify remote behavior. The full application suite runs separately. Live creation/login/Durable Object/media tests remain unverified until authenticated setup is executed.

The dependency audit after pinning Wrangler 4.155.0 reports one existing high-severity Vite 8.3.2 advisory (fix available in 8.3.5). That application build-tool update is separate from this preview-only change; do not expose a Vite development server publicly. The new Wrangler dependency chain has no remaining reported advisory.

## Rollback and troubleshooting

This code change needs no production rollback: it changes no production binding or data. Revert these tooling/configuration files if needed. To pause automatic preview updates, disable only the preview branch build or restore the prior Preview command; leave the production Deploy command and runtime settings intact. Do not use `wrangler deploy` to try to fix a Preview failure.

- **Missing/invalid preview setup:** complete the local setup and both build inputs first.
- **D1 UUID/name mismatch:** preserve local state and inspect the actual staging database. Never substitute the production UUID.
- **Migration mismatch:** use the matching source/resource pair and run the staging setup; never reapply historical SQL or reset production D1.
- **No Preview URL returned:** preserve identities and keys. Inspect the separate preview host's URL settings; never enable production routes to work around it.
- **Lost preview keys:** restore the original local setup files; do not silently generate replacements for an existing preview.
- **Permission failure:** inspect the build token's staging-resource scope in Cloudflare. Do not weaken the application's authorization checks.

Removing preview cloud resources is a separate deliberate cleanup action. This runner contains no database/bucket/Worker deletion command and never rotates production credentials.

## Primary references

- https://developers.cloudflare.com/workers/previews/configuration/
- https://developers.cloudflare.com/workers/previews/resources/
- https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
- Wrangler 4.155.0 `preview --help` and installed command implementation: `--worker-name`, `--name`, `--ignore-base-config`, `--secrets-file`, `--json`.
