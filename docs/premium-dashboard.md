# RelayDesk 2.5.21 — Premium dashboard

A restrained workspace in warm white and charcoal with teal accents. The sidebar, header, fleet summary, service status, device table, forms, buttons, drawers, dialogs and management surfaces share one scoped design system. Metrics use a single divided surface; Connect is visually prominent and secondary actions are quieter.

The theme selector still supports System, Light and Dark with the existing stored preference. Mobile navigation retains focus management and closes after selection; touch controls remain at least 44px high on narrow screens. All IDs, permission checks, feature entitlements and device operations are retained. Public website, account pages and remote viewer layout/gestures retain their existing design. Agent 2.6.14 stays installed. No database migration or new installer is needed.

## Deploy and review

Extract the full release into a new folder. Run Deploy-Premium-Dashboard.ps1 with Node.js 24+. The script verifies file hashes, runs the full checks, signs into your Cloudflare account, checks existing migration history through 0020, exports a database backup, validates the deployment and publishes. It applies no migration. Keep the previous release ZIP for rollback.

The supplied wrangler.toml keeps the staged defaults for public signup and mandatory administrator MFA. Reconcile any deliberate local configuration changes before publishing; existing secrets are retained.

After deployment confirm Dashboard 2.5.21, try Light, Dark and System, refresh to check persistence, and review Devices, Recordings, Diagnostics, Automation, Security, Audit history and Company & billing. Review search/filter, thumbnails, device details, enrollment and your permitted actions on desktop and mobile. Verify the remote viewer, mouse, keyboard, scrolling, clipboard and file transfer on your actual Windows device. Automated fixture tests cannot replace this final production acceptance.
