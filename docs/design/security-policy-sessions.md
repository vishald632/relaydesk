# Company security policy and active logins — Dashboard 2.5.41

Two typed React workspaces replace the legacy policy/session form markup, DOM handlers and confirm dialogs. The existing company routes and Team & access tabs remain. Other security events and identity summary panels are retained.

## Policy

The policy editor has review/confirm, draft preservation across tabs, explicit discard/reload, immediate removal of stale fields while reload is pending, loading/error feedback and a link to personal MFA. Inactivity timeout is a whole number from 5 to 720 minutes. Activity renews session expiry; saving a shorter timeout does not immediately shorten all previously issued expiries. Active logins provides explicit revocation.

The server now rejects invalid timeouts instead of silently clamping them. It validates up to 50 exact IPv4/IPv6 addresses or IPv4 CIDRs, rejects invalid/unsupported ranges instead of truncating entries, normalizes separators/deduplicates, and keeps the current-IP self-lockout guard. IPv6 CIDRs remain unsupported. Exact IPv6 comparisons retain the existing matcher semantics; alternate textual spellings may fail the current-IP check rather than silently broadening access.

Typed saves include the policy originally loaded. The UPDATE compares its timeout and allowlist in the same SQL statement, rejecting stale saves with 409. This guards the settings edited here, not a general revision protocol; older clients without expectedPolicy remain compatible and use last-write-wins. A policy changed away and back to the same values is intentionally considered equivalent. Five-minute sensitive-action confirmation is fixed and cannot be switched off here.

## Active logins

Administrators can search account/browser metadata, identify this browser, inspect login start/last-active/expiry, and review before ending one login. Session token hashes, IP hashes and reauthentication internals are not projected into the typed UI. User-agent text is untrusted descriptive metadata, rendered as text and limited to 512 characters, not a trusted browser fingerprint. Refresh is manual or on tab entry.

Revocation now requires fresh password/MFA confirmation. Company scope is checked before mutation. The browser login and native launch sessions with that parent are revoked together in one D1 batch. Existing coordinator cleanup then prunes browser/native viewer leases, schedules track cleanup and releases control/safety through the established lifecycle. Other logins stay active. Revoking this browser stops its local viewer and returns to /admin. This is authorization invalidation and coordinated cleanup, not a guarantee of zero-millisecond media shutdown or device uninstallation.

## Verification and release

`test-security-workspaces.mjs` exercises real Worker/SQLite policy validation, malformed responses, minimal projections, IP lockout, cross-company isolation, concurrent stale policy writes, fresh-auth enforcement, linked native session revocation, other-login preservation and current-session invalidation. Browser CI adds real review/save, preserved drafts, stale edit conflict, cancellation, selected second-login revocation and responsive light/dark layouts in Chromium, Firefox and WebKit. These are synthetic test accounts, not customer sessions.

Stacks on architecture/device-access (PR43). No migration, agent binary, installer or production change. Dashboard 2.5.41; Agent remains 2.6.15.
