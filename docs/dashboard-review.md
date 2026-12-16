# Combined dashboard review — 2.5.50

The combined candidate includes all six redesign stages, the startup/relay fix, command/upload hardening, Connect batching and video subscription batching. See `docs/releases/hotfix-2.5.50.md`. Screen selection is placed in the top header above the video and applies immediately, supports a queued return to the previous monitor, and remains accessible in compact mode. Production is not changed by the review runner.

## Start on Windows

1. Download the combined review ZIP and extract it into a **new** folder.
2. Double-click **Deploy-Staging.cmd**. Node.js 24 or newer is required. It installs the locked dependencies, checks source/build consistency and reuses the saved setup for `relaydesk-preview-3c7bd3fb`.
3. If asked for a folder, select the **old RelayDesk preview setup folder**, whose `.relaydesk-preview` directory contains `resources.json` and `secrets.json`. Cloudflare login opens in your own browser only when the CLI is signed out.
4. Open the printed staging URL and sign in with the **existing preview owner**. If no preview owner was ever created, open that URL followed by `/setup` and use the original `BOOTSTRAP_TOKEN` from the old private `secrets.json` file to create a test owner. Confirm Dashboard **2.5.50**. Production credentials and devices are separate.

The runner automatically checks the current folder and the original preview locations under Downloads. For another location, select it in the folder picker or run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\review-dashboard.ps1 -Mode staging -StateDirectory 'C:\path\to\old-setup\.relaydesk-preview'
```

Keep the original setup folder. Do not upload its private keys to GitHub or chat. Missing or mismatched state stops the runner; it does not create an environment, apply migrations, replace an owner or rotate keys. It targets the existing preview only, checks D1/R2 identities and applied migration names, and never uses the production Worker, production D1, custom domain or cron configuration. It preserves the original `wrangler.toml` bytes. If upload succeeds but asset verification fails, the error includes the preview URL; preserve the saved setup instead of starting over.

The generated `.relaydesk-preview/review-report.json` records the target, source version, migration count and verified served asset count. It contains no bootstrap/security key values and is ignored by Git. This is upload/asset evidence, not completed functional sign-off.

If cloud sign-in is unavailable, **Review-Local.cmd** starts the synthetic review on `http://127.0.0.1:4178/owner/overview`. Keep its console open. It uses disposable in-memory accounts and local-only binding; it is not a cloud staging deployment and must not be exposed publicly.

## What is included

| Stage | Version | Review area |
| --- | --- | --- |
| PR40 | 2.5.37 | Shared light/dark foundation, owner overview, customers, Team & access sections |
| PR41 | 2.5.38 | Separate platform settings, email readiness and release readiness |
| PR42 | 2.5.39 | Company users and company settings |
| PR43 | 2.5.40 | Editable device groups and granular device/group assignments |
| PR44 | 2.5.41 | Reviewed security policy and active-login revocation |
| PR45 | 2.5.42 | Searchable security events, paginated audit history and filtered CSV |

This review uses application commit `1af1567011a3d41875afaa87fb5fe42b610218d1`. The review manifest hashes application source and review tooling with normalized LF line endings so Windows extraction is supported. It detects accidental source changes; it is not a signed release attestation. Agent **2.6.16** adds capture confirmation and resource reuse. An existing 2.6.15 agent can switch screens and reports request acceptance only. This review requires no SQL migration. Keep the published installer unchanged until Windows packaging and two-display tests pass.

## Manual review

Use test companies/accounts in the preview. Existing live users/devices are intentionally absent. Keep the IP allowlist blank for the initial UI review so desktop and mobile reviewers can both sign in.

| Review | Expected result |
| --- | --- |
| Existing preview owner | Login works; version 2.5.50; existing staging data remains |
| Owner overview / Customers | Counts match staging data; search and customer detail links work |
| Company creation | Create a test company and use its manual setup link when email is unconfigured |
| Company administration | Company settings show that company; platform email/releases are unavailable to its administrator |
| Users / Invitations | Search and reviewed access changes work; disabled accounts lose login; email controls reflect preview configuration |
| Groups / Assignments | Edit an empty test group; per-device assignments need preview-enrolled test devices; view/control choices remain distinct |
| Security policy | Review/discard a timeout change; confirm saving; stale edits require reload |
| Active logins | Cancel first; then end a second test-browser login; the other login stays active |
| Security events | Search a test account; review markers and drawer details work; Escape restores focus |
| Audit / CSV | Search older records, use Older/Previous pages, export applied filters; CSV is limited to newest 1,000 matches |
| Desktop / Mobile | Both themes; mobile menu, buttons, tables and drawers fit the viewport |

The preview runner does **not** configure email, payments, remote-media credentials or publish an installer. Signup remains disabled in the preview configuration. Real email, installer download, screen connection and physical Windows/mobile behavior require a separate approved test configuration; absence of production devices or provider credentials is expected here. Automated fixture coverage is not proof of those external integrations.

Record each manual check as pass/fail, the browser/device and any screenshot or exact error. These checks remain pending until performed against the uploaded preview. Do not treat CI success or an HTTP 200 as production sign-off.

## Release boundary

This branch is a staging review candidate. Production remains at the user's existing deployment until a separate live release action is authorized. Do not use the old Dashboard-2.5.36-only live deployment helper for this candidate. No production users, devices, secrets, signup/MFA settings or custom domains are copied or changed by this review runner.
