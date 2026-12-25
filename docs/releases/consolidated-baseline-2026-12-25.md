# RelayDesk consolidated release baseline — 2026-12-25

## Source of truth and boundaries
- Previous main: `f4efd4ce986cf8ab8359292fb5c897bb387721d2`; immutable recovery reference `archive/main-before-consolidation-20261225`.
- Last confirmed deployed dashboard source: `c343a39afd4d1cd1768835001e4fb893d83591e6` (`release/agent-center-10991a4`), Dashboard 2.5.51. Rollback reference `rollback/production-20261225-c343a39`. Confirm the actual Cloudflare active deployment/version before any change; source history is not proof of live traffic.
- Windows agent controlled-test build 2.6.21: `eb9fcdfca30659c82254f4ba1556c3f7d8a4aa36`, Windows build run 51766066754 succeeded. A test-PC install was confirmed by the owner. Production code signing, real fleet rollout and full cross-version compatibility remain unverified.
- Consolidation includes the Windows native source files from that commit, generated release version metadata, version-derived CI artifact naming, and guarded review tooling. The production Worker routes, billing logic, frontend, database migrations, and production configuration are unchanged by design. Any differing web changes from the Windows branch are NOT treated as merged and must be reviewed separately.
- Keep the 2.6.22 controlled-test and simple-enrollment/health branches for independent review: they have not completed live acceptance. Do not send unsigned/development-signed builds to public customers or enable general automatic updates.
- Production billing flags and Worker secrets must be preserved. Never copy secrets into the repository or build logs.
- Native build artifacts are controlled test only; signer transitions, release signing and rollback require separate approval and qualification.

## Workflow
1. Start new work from `main` once this candidate has been accepted; use a short-lived feature/fix branch and review via pull request. Do not branch from stale releases or merge old stacked release PRs blindly.
2. Run all GitHub checks (source/migration audit, SaaS/browser and Windows build). Review the exact candidate commit, tests, migration compatibility and any CI failure. Preserve a record of the commit and artifact checksum.
3. Test Windows installation, enrollment, connection, upgrade/rollback and service recovery on an authorized test PC/VM. Verify the guarded staging preview with separate D1/R2 resources. Do not change production resources or deploy secrets from the test environment.
4. After owner approval, incorporate the reviewed commit into main without rewriting history. Confirm repository/Cloudflare settings use main and `npx wrangler versions upload` (upload only) before using the production build integration. Do not assume GitHub build success deploys live traffic.
5. Apply only explicitly reviewed forward migrations when required (none added by this consolidation). In Cloudflare, verify version, binding configuration and rollback availability, then promote the intended Worker version after smoke tests. Keep checkout paused and agent-wide rollout disabled until separately approved.
6. Monitor login, enrollment/heartbeat, connection and billing webhooks. If unhealthy, restore the exact previous compatible Cloudflare version (not the historic main branch); do not roll back D1 data or undo migrations casually. The rollback source ref is preserved for comparison/rebuild.

## Repository cleanup
Old stacked PRs and release branches are not automatically safe to delete. A branch may still be referenced by an open PR, a Cloudflare deployment hook, a future patch, or the current production rollback. Audit ancestry and check open PR/head/base references and Cloudflare branch settings. Only remove a branch after its work is incorporated or explicitly superseded and all references are cleared. Preserve the rollback and archive branches, 2.6.21 source, 2.6.22 trial branches, and any unmerged work.

This is a source consolidation and controlled test baseline, not a production rollout authorization.
