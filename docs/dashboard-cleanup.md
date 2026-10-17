# Dashboard 2.5.19

The dashboard now focuses on enrolled Windows devices. Live support, New session, support-code creation, browser-sharing video and attended chat were removed from the navigation, React markup and dashboard controller. Device Connect, View only, mouse/keyboard, clipboard, file transfers, recordings, diagnostics, automation and MFA remain available under their existing permissions.

The attended-session summary was replaced with Needs attention: active devices with an available update or a failed/error/missing diagnostic. A device is counted once. Filter devices by Needs attention to find these computers. Offline status is reported separately and does not by itself indicate a diagnostic failure.

Retired /admin?view=sessions bookmarks open Devices and remove the obsolete query parameter. Navigation group labels use the visible feature list. The small-screen header wraps actions within the viewport, retaining accessible refresh and enrollment controls. Both light and dark themes remain supported. Light-mode fleet cards use readable theme colors, inherited badge styling is cleared from navigation labels, and the navigation close button is limited to the open mobile menu.

This is a dashboard removal. Existing attended-session backend endpoints, public join links and historical data are retained for compatibility; no new attended sessions can be created through this dashboard. Decommissioning the public join product and its APIs is a separate change. Technician login sessions in Security are account access records and remain necessary.

## Install

Extract the complete release ZIP into a new folder and run Deploy-Dashboard-Cleanup.ps1 with Node.js 24+. The script checks hashes, runs the complete test suite, verifies all existing migrations including 0020, exports a private database backup, validates the Worker deployment and publishes it. It applies no migration and publishes no Windows installer. Keep Agent 2.6.14.

The included wrangler.toml uses the same staged defaults as 2.5.18 (public signup and mandatory administrator MFA disabled). If you deliberately changed these deployment configuration values since 2.5.18, reconcile that configuration before deployment. Never replace the existing security encryption key or email secrets.

## Review after deployment

- Refresh /admin and confirm Dashboard 2.5.19. Live support and New session should be absent.
- Devices: compare Needs attention to its status filter; open device details and Connect/View only.
- Exercise input, scroll, clipboard and upload/download on an enrolled Windows device.
- Check Security, MFA and account recovery; verify company and billing navigation.
- At mobile width, open navigation, select Security and return to Devices. Check both themes.
- Existing recordings and audit history should remain accessible.

Automated fixtures cannot establish physical-device latency or OS input behavior. Those need the existing enrolled Windows device for acceptance testing. No production changes are made while preparing the release.
