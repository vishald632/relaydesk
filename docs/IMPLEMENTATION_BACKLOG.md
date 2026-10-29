# RelayDesk staged implementation backlog

This resolves the missing backlog reference in the supplied 29 October brief. It is a plan, not authorization to execute all stages. PR 0 is the current scope; stop for review before PR 1. Preserve the existing stack and source behavior.

| Stage | Deliverable | Dependencies / acceptance |
|---|---|---|
| PR 0 | Integration baseline, migration journal repair, immutable SQL hashes, build/evidence audit, dependency graph and rollback guide | Hash-match current tip, preserve SQL/data, pass checks, review small PR |
| PR 1 | Production installer evidence/signature qualification and staged config/schema parity checks | Reuse release-qualification module; do not require Electron removal to qualify an installer; verify hashes/signatures/Win10+11 evidence; do not turn gates true automatically |
| PR 2 | Targeted owner/company UI improvements | Reuse existing pages, loading/error states, keyboard/mobile accessibility; backing APIs before new health/finance displays |
| PR 3 | Reliability aggregates and opt-in operational alerts | Define success denominator and p50/p95 first-frame/input-ready/reconnect windows; bounded retention and write/cost budget; no per-frame D1 writes; no screen/clipboard/file-name analytics |
| PR 4 | Sandbox billing adapter, provider-subscription mapping, immutable checkout price/term, event inbox and reconciliation | Commercial provider decision; durable acceptance and retry of unfinished duplicate events after crashes; atomic entitlement projection; period/cancellation/refund/dispute policy; keep manual access |
| PR 5 | Customer billing and owner finance UI | Verified provider ledger, server-authorized invoices, separate manual/trial/verified metrics; exact currency/cohort definitions |
| PR 6 | Qualified customer pilot and controlled rollout | Establish isolated staging earlier in PR 0/1 planning; later run real sender/SFU/payment sandbox tests with approved credentials, physical Windows/mobile, 24-hour soak then seven-day pilot, recovery and rollback evidence |

Backlog corrections carried forward:

- A duplicate webhook event is not proof its entitlement projection completed. Atomically acknowledge durable acceptance, recover failed/pending processing with bounded leases/retries, and reconcile ambiguous provider state. Never extend access twice.
- Provider-subscription identity, term boundaries, cancellation timing and price snapshots must be explicit before automatic renewals. Do not overwrite the current manual status enum opportunistically.
- Resolve alert-preference `PUT` versus `POST` into one documented contract before implementing; do not create duplicate route families.
- Owner commercial metadata must never grant customer remote-control, file or agent authority.
- First displayed frame is browser-reported evidence; input-ready telemetry must identify whether it is a browser observation or a verified agent acknowledgement. Do not label stored client claims as independent proof.
- Preserve emergency local release, revoke and supported unenrollment during subscription expiry. Qualify view-only, disabled-user, cross-company and command-expiry behavior at the API level.
- Multi-company memberships, enterprise SSO and pre-login/UAC desktop support are separate later designs.

Any production deployment, remote D1 operation, customer mutation, real outbound email, payment activation, secret/flag change or installer publication requires its own concrete review and authorization. This backlog alone does not authorize them.
