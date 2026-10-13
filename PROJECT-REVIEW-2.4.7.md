# RelayDesk project review for repeat-connection failures

| Finding | Evidence | Correction | Verification |
|---|---|---|---|
| Whole viewer disappears after connection history gains startupStages | Existing timeline renders an object directly; React renderer reproduced its exception | Typed unknown details, structured timing table, escaped JSON and timeline error boundary | Twenty repeated actual React renders plus nested/boolean/missing-detail cases |
| Standby timer can close a resuming peer | Resume previously wrote deadline=0 while idle could still be true | Atomic standby state with resume/expiry locking | Native source checks; deterministic concurrent C# test supplied for Windows build |
| Muted telemetry can overwrite resumed readiness | Two asynchronous report paths lacked ordering | Serialized status reports with a fresh muting snapshot | Source review; physical Windows transport validation pending |
| Resume did not push a readiness notification | Existing notification tested only transport-connected changes | Notify on desktop-ready transition as well | Worker API regression passes |
| Frontend helper retained ChatGPT sign-in fallback | Two helper 401 handlers still used the former login URL | Redirect to local /login | Type check/build passes; primary controller already used local login |

The review examined popup boot/rendering, stable media surfaces, authenticated launch/lease reuse, Worker state/ownership/control gates, SFU publisher and subscriber cleanup, native media/standby/status lifecycle, version/release consistency and packaging. The full available check suite also covers password login/MFA/CSRF/session revocation, scoped bootstrap/permissions, concurrent starts, TURN issuance, browser recovery, pointer/keyboard/mobile gesture logic, privacy/input release, recording uploads, diagnostic rendering and installer distribution.

No device/history deletion, credential bypass, role relaxation or deployment to the former ChatGPT Site was required. All configured resource bindings remain your support.printnexas.com Cloudflare account. Privileged repair work that was previously deferred has not been reopened by this fix.

External checks remain: Windows .NET compilation and C# tests, physical capture/encoder/media performance, restart/reconnect on clean Windows systems, and real iPhone/browser interaction. The user measured a first connection near three seconds; no speed figure or complete end-to-end result was independently measured here. See RECONNECT-FIX-2.4.7.md for deployment, installation and test steps.
