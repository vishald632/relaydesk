# RelayDesk 2.5.31 staging review

Application revision `b78b85da68b861a1034e6a761ea760c827b88190` completed
GitHub subscription release checks, Chromium/Firefox/WebKit audits and Windows
builds, including artifact uploads. This package adds deployment tooling; it does
not change the tested application or Windows Agent 2.6.14.

## Run on your Windows PC

Extract the staging ZIP to a NEW folder. Open PowerShell there:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy-staging.ps1
```

The script installs the pinned CLI, verifies release hashes, validates the Worker
bundle, opens Cloudflare login and creates a uniquely named staging Worker, D1
database and R2 bucket in account `978d2a48cd9ed3c273dcec6ec04fc908`. It applies
all migrations through 0026 to that new staging database. These are real Cloudflare
resources and usage is subject to your Cloudflare plan. There is no production
domain mapping, production database binding, production bucket or customer copy.
Durable Objects belong to the new staging Worker. The generated config pins
password login and disabled public signup. All reminder policies start disabled.
The regular cron runs against staging only; email cannot send without its separate
configuration. Staging has a public workers.dev URL and authenticated management.

Every remote command uses `--config wrangler.staging.json`. Do not run bare
`wrangler deploy` from this project: its retained default config is production.
Do not use older production deployment scripts for staging.

The local `.relaydesk-staging` directory retains resource IDs, the random setup
token and security key for safe retries. It and generated config are ignored by
Git. Keep them private; never upload them, paste them in chat or show their contents
in screenshots. The installer refuses to rotate a missing existing key. It never
deletes resources, resets databases or restores production backups. If a command
fails, keep this folder and share the non-secret error; do not delete state and
repeatedly create new staging environments. On a retry, existing migrations are
preserved. A crash between creating a bucket and recording its identity can require
manual recovery; the script fails rather than deleting or overwriting a bucket.

Wrangler prints the staging URL after deployment. The first upload discovers the
account's workers.dev subdomain; a second upload binds the actual staging URL for
future email links. Only staging is targeted by both uploads.

## Create a separate owner

1. Open the printed staging URL followed by `/setup`.
2. Locally open `.relaydesk-staging/bootstrap-token.txt`, paste its token into the
   setup form and choose your email and a NEW staging password.
3. Sign in at `/login`. Confirm Dashboard 2.5.31 and an empty staging customer/device
   inventory. Your live login and customer records remain on the production site.
4. Remove the **staging Worker's** `BOOTSTRAP_TOKEN` secret in Cloudflare after owner
   creation. The application also closes setup once the owner exists. A rerun of
   this first-install script re-uploads its stored bootstrap secret, so remove it
   again afterward if you rerun. Never reset a production administrator for this test.
5. Do not share the token or the local deploy-secrets JSON. Share only the staging
   URL, dashboard version and any non-secret error output.

## Qualify integrations in order

Initially there are no email, SFU or TURN credentials in staging. These features
are intentionally unconfigured, so initial deployment alone cannot qualify them.

**Email:** use a separate restricted Resend sending key for the verified sender and
set the staging Worker's `RESEND_API_KEY` and `RESEND_FROM` secrets. Add a separate
Resend webhook endpoint `<staging URL>/api/webhooks/resend` and save that endpoint's
own signing secret as staging `RESEND_WEBHOOK_SECRET`. Preserve production's
webhook and keys. No need to change PUBLIC_SIGNUP_ENABLED. Create one reviewed
customer invitation addressed only to an inbox you own. Confirm actual receipt,
one-use password setup and signed delivery status. Then use an explicitly reviewed
reminder policy for that test customer and its verified owner. Confirm one reminder,
delivery tracking and no duplicate for the same subscription revision/window.
Fixture `/__test/*` aging/tick/inbox routes are not deployed; real cron checks run
every five minutes. Change only a staging customer's trial/expiry for this test.
Use fresh authentication and a reason for every policy/access change.

**Video:** create separate staging Cloudflare Realtime SFU credentials and, when
used, TURN credentials. Set staging `REALTIME_SFU_APP_ID`,
`REALTIME_SFU_BEARER_TOKEN`, `REALTIME_TURN_KEY_ID` and `REALTIME_TURN_API_TOKEN`.
Enroll a spare Windows test device against the staging URL using staging's own
enrollment instructions. No signed installer is published by this script. Do not
repoint, reinstall or replace the working production agent on your main computer.
Agent remains 2.6.14. A test installer must be separately qualified before use.

Check first connection/reconnection, real mouse/keyboard/scroll, clipboard both
ways, file upload/download location, and device/company isolation. Test phone
layout and touch control, plus Safari/iPhone video if it is a supported target.
GitHub's WebKit audit passing does not establish physical Safari device behavior.

**Release decision:** review actual results before a separate production deployment.
Production deployment still needs a D1 backup, existing schema verification and
additive migration 0026 before publishing. This script does none of those production
operations. It does not merge PR #33 or change the live site's route or runtime.
