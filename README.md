# RelayDesk

Source for RelayDesk remote support.

The reviewed consolidation candidate preserves dashboard 2.5.51 and the controlled-test Windows agent 2.6.21. See [the release baseline and rollback procedure](docs/releases/consolidated-baseline-2026-12-25.md). The Windows test build is not production-signing qualification. The next controlled-test candidate is agent 2.6.22 with dashboard 2.5.51; follow the [instant-connect pilot checklist](docs/releases/instant-connect-pilot-2.6.22.md) before public rollout.

## Development

Keep one checkout and use Git commits instead of extracting a fresh ZIP for every update.

```powershell
git clone https://github.com/vishald632/relaydesk.git
cd relaydesk
npm ci
npm run check
```

For subsequent updates, commit or stash your own changes first, then run `git pull --ff-only`.

## Windows installer

Build on Windows with the required .NET SDK and packaging tools described in
[the native agent README](agent/windows-native/README.md).

```powershell
cd agent/windows-native
.\Build-RelayDeskTestMsi.ps1
```

See [the latest fix notes](FIX-2.4.11.md) and [upgrade instructions](UPGRADE-2.4.10.md).
Keep your existing test-signing certificate and private key backed up securely outside Git;
changing the signing identity can prevent installed agents from accepting updates.

## Hosting and releases

Cloudflare deployment remains in your account. See [Cloudflare setup](CLOUDFLARE-START-HERE.md)
and [production migration](PRODUCTION-MIGRATION.md). The checked-in wrangler.toml targets
support.printnexas.com; other environments must supply their own resource identifiers.

Pushing source to GitHub does not deploy Cloudflare or update installed agents.
Build and validate a release, then publish the installer and release manifest through
RelayDesk's existing release workflow. Automatic CI deployment is not configured here.

Do not commit API tokens, passwords, enrollment credentials, private signing keys,
installed-agent configuration, recordings, node_modules, or generated installer packages.
Store installers as release assets or in your configured R2 distribution storage.

The web validation suite passed for this snapshot. Native builds and desktop/session
behavior require Windows testing; they cannot be validated by the web suite alone.

## Native Windows viewer preview

Development of the separate native technician viewer is on `feature/native-viewer`.
See [viewer build and Windows validation](viewer/windows-native/README.md).
The browser viewer stays the default; this preview is not production validated.

## Subscription release

See [subscription upgrade and deployment](docs/subscription-release.md).
Migration 0018 is required before deploying dashboard 2.5.0. Existing plan
features default to enabled; online payments remain unconfigured.

Trial and subscription management review (2.5.31): [behavior, reminders and local testing](docs/trial-subscription-management-2.5.31.md). Manual billing; Agent remains 2.6.14.

Website enquiry review (2.5.32): [direct submission, company-domain email, owner inbox and local testing](docs/website-enquiries-2.5.32.md).

Private enquiry recipient correction (2.5.33): [Gmail routing without public disclosure](docs/private-enquiry-inbox-2.5.33.md).

Self-service trial review: [2.5.34 setup and local testing](docs/self-service-trial-2.5.34.md).

[Offline MSI and desktop popup review](docs/offline-msi-viewer-2.5.35.md).

## Release consolidation review

Before preparing a release, read [PR 0 integration and migration audit](docs/releases/consolidation-audit-2026-10-29.md). Run `npm run build` then `npm run audit:release -- --output test-results/release-source-audit.json` for local source/build evidence. This does not deploy, read live D1 or qualify the production Windows installer. The [staged backlog](docs/IMPLEMENTATION_BACKLOG.md) separates later work from PR 0.

## Isolated Cloudflare previews

Use [the preview setup guide](docs/isolated-previews.md) and `scripts/setup-preview.ps1` for a separate test Worker/D1/R2 environment. The guarded `npm run preview:deploy` command uses generated preview configuration and pinned Wrangler; it does not use the default production configuration or run a production deployment. Cloudflare authentication and preview-only build inputs are required.
