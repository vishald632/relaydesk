# Product website: dashboard/server 2.5.5

The public root now introduces RelayDesk rather than redirecting to customer support. Product pages are `/`, `/features`, `/pricing`, `/requirements`, `/help` and `/contact`. Existing `/join`, `/support`, `/install`, `/login`, `/admin` and API paths retain their roles.

The design follows the user's vishaldubey.in reference: large typography, light grid background, teal accents, an interactive product panel and a persistent system/light/dark theme using the existing RelayDesk theme setting. Responsive navigation, keyboard-accessible illustration tabs, an FAQ and an email enquiry brief are included. The form prepares an email draft; it does not send mail, create a ticket or collect payment.

Only public subscription catalog fields are rendered. Private plans, workspaces, usage, billing references, subscriptions and customer records are excluded. Configured amounts, currency, billing period, trial days, limits and features are displayed; unpublished prices and catalog failures show request pricing. Billing remains manual. No invented prices, customer claims or speed guarantees are published.

Canonical metadata, social tags, SoftwareApplication structured data, robots.txt and a six-page sitemap are included. Marketing pages remain anonymous while the console and administration API require their existing authentication. No database migration or agent update is required. Keep Agent 2.6.12 and the 2.5.4 rollback package.

Validation includes the full application checks, public route/catalog/security regressions and CI browser checks over all six pages at 390, 768 and 1440 widths in both themes. Browser tests cover contrast, overflow, tab keyboard navigation, theme persistence, mobile navigation and copying the enquiry brief.

Deployment requires the existing Cloudflare PowerShell process: validate source, check existing migrations read-only, export a database backup, validate the Worker, then deploy. Verify the homepage, published pricing, support join, installer code entry, sign-in, and the working viewer after deployment. No production deployment is performed by preparation of this release.
