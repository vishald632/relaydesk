# Device groups and access — Dashboard 2.5.40

The company Team & access sections now use a typed device assignment module instead of imperative legacy form handlers. Device groups can be created and edited, including membership and name. Both group edits and permission changes require review before saving.

Each direct and group assignment has its own none/view/control choice. The previous bulk checkbox initialized itself from any control grant and could unintentionally promote every selected view-only assignment when saved. Granular payloads preserve those differences. Existing integrations retain their deviceIds/groupIds/canControl format; mixed formats and malformed granular rows are rejected before writes. Both assignment tables are replaced in one D1 batch after company and device/group validation. Existing authentication, fresh reauthentication, administrator checks and security events remain.

The effective access preview combines direct and inherited grants, respects the view-only role cap and explains administrator-wide access. It is a draft preview, not a live authorization verdict: device status, entitlements, consent and session controls still apply. Disabled accounts cannot sign in; disabled computers remain disabled when their group or assignment is edited. Open remote sessions may need separate closure. Concurrent administrators still use last-write-wins saves; refresh before editing shared assignments. No new real-time revocation guarantee or optimistic concurrency protocol is introduced.

User drafts remain in mounted React state across section changes. Refresh assignments discards the permission draft. Group membership changes list the affected existing group assignment count. Existing unknown device IDs are retained by the draft, so saving unrelated fields does not silently remove them. No group deletion is introduced.

Validation: test-device-access.mjs exercises the actual Worker with SQLite fixtures, strict typed projections, mixed grant preservation, inheritance, view-only role caps, cross-company rejection without clearing prior grants, disabled device preservation and legacy payload compatibility. device-access-browser-check.mjs exercises create/review/edit and permission round trips in the Chromium/Firefox/WebKit CI matrix, with both themes at 320/390/768/1440 widths. npm run check covers the broader application regressions.

No migrations, agent binaries, credentials or production resources change. This branch stacks on architecture/company-users and is not deployed automatically.
