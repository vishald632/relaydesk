# Critical interface fixes — dashboard 2.5.1

Scope approved: U01–U06 and critical viewer safety visibility in U17 from the UI/UX review. This PR builds on subscription-release PR #3. It does not deploy, change existing plan entitlements, replace Windows installers, or apply production migrations. It requires the already released schema through 0018; there is no new migration.

## Changes
- Public support/install headers and informed-consent panels use theme colors; important consent/header text has rendered contrast checks in light and dark themes.
- Owner plan editing opens a hydrated dialog. Existing IDs are immutable, edits have discard and unload protection, and changes require a preview followed by explicit confirmation. Creation cannot overwrite an existing ID; timestamp checks reject stale concurrent edits. Old API clients can continue to omit the optimistic-lock fields.
- Access management separates Activate, Extend, Suspend, and Resume. Suspend/Resume preserve exact expiry; Extend must increase it; Activate resumes the company with paid-active status. Local date/time inputs are shown alongside exact UTC values and the effective-access result before saving. Existing subscription revision checks remain enforced. Suspending an expired company no longer requires inventing a future expiry; resuming active access still does.
- Fleet actions, previews, and device drawers explain subscription, role, device grant and connectivity restrictions. Viewer tools explain plan, view-only and device-policy denials instead of disappearing. Device overview/bootstrap responses expose the already enforced control grant to the UI. Wake/device-policy settings explain effective restrictions without changing permissions.
- Enter opens device details, matching the label. Explicit Connect/View only actions start viewing. Navigation/drawer overlays contain keyboard focus, make background content inert while modal, close with Escape and restore focus. A skip link reaches main content.
- An in-app confirmation precedes enabling display/input restrictions; cancelling performs no remote action. Persistent browser-viewer banner shows active display/input restrictions and the renewable 30-second lease. Restore display & input stays reachable after a downgrade, offline state or control loss. Enabling and restoration require completed/approved command results; a failed restore stays visible rather than claiming success. View-only browser sessions may submit safety-off commands only, on devices they are allowed to view. Other view-only commands remain blocked.

## Validation
- Full application suite, including company isolation and subscription-feature regressions.
- Focused integration: optimistic plan concurrency, duplicate IDs, expired suspend/resume, scoped safety-off, and technician/viewer device grants.
- Safety regression: pending enable cannot claim success, failed restoration remains visible, restore after downgrade/offline/control loss.
- Expanded CI browser checks: plan hydration/discard/confirmation/focus restoration; activation/suspension/resume/extension; mobile navigation focus; measured support/install contrast in both themes at mobile and desktop widths; existing customer plan visibility and owner-only publishing checks.

Local Chromium installation is blocked by a truncated/corrupt download. Check the PR CI result for browser evidence. Real Windows display/input behavior and native-viewer UI require Windows testing; this PR preserves the existing agent and native viewer.

## Review before release
- Review CI screenshots and test results; test representative owner and customer roles in staging.
- Verify privacy/input Restore with a real Windows agent, including connection loss.
- Confirm all plan feature values remain unchanged after deployment.
- Deploy only after separate release authorization. No production work was performed here.

## Still outside this phase
Navigation/layout redesign, device detail tabs, billing page separation, onboarding redesign, login/MFA/recovery improvements, full viewer-tool redesign, mobile table cleanup, recordings/diagnostics UX, marketing website and automated billing remain later work. This phase does not claim complete accessibility conformance or visual validation of Windows-native screens.
