# Self-service trials — 2.5.34 review

The existing verification and tenant provisioning flows are retained. Customers
enter name, company and email, receive a one-use verification link, then choose
a password and sign in. Their company workspace and trial are created atomically
only when verification succeeds. No custom domain, email setup or card is needed.

This update adds a single plan eligibility check shared by the homepage offer,
signup endpoint and atomic verification. Public plans must have integer trial
days from 1–90 and positive integer device/account limits up to 1,000,000. The
internal owner plan can never be a public trial. Removing the plan from public
availability or changing the configured trial plan invalidates pending signup
activation. Existing subscriptions are not rewritten.

The signup form has a honeypot; malformed requests are rejected. Existing generic
responses, rate limits, encrypted retry queue, one-use verification, password
rules and tenant permissions remain in use. These controls reduce abuse; they
are not proof against all automated signup or repeated trials with new emails.

Owner > Account emails shows self-service trial readiness and the configured
plan. Setup progress now has one next-step action. Add your first device opens
the existing Windows enrollment dialog; later steps lead to device status and
connection. Existing owner customer search and onboarding progress remain.

## Local review without real emails

Use Node.js 24 or newer in a fresh extraction:

    npm ci
    npm run build
    node scripts/saas-browser-server.mjs

Keep the terminal open. Open http://127.0.0.1:4178/__test/trial/start and submit
any synthetic address, e.g. trial-review@example.test. Open
http://127.0.0.1:4178/__test/trial/inbox to use its verification link. Choose a
password of at least 15 characters, sign in, and review the trial, limits and
Add your first device dialog. Do not enroll a real device in this disposable
fixture. Use /__test/trial/stop to return to its synthetic owner dashboard, then
review Customers and Account emails. The fixture only listens on loopback,
intercepts email provider requests and stores data in memory. Restarting resets
it. The /__test routes are not deployed in the production Worker.

## Production activation is a separate step

PUBLIC_SIGNUP_ENABLED stays false in the checked-in production configuration.
There is no schema migration or agent update in this release. Review the local
flow and verify real account-email delivery before enabling public signup.
A rollout needs PUBLIC_SIGNUP_ENABLED=true and PUBLIC_SIGNUP_PLAN_ID set to a
reviewed public plan, plus the existing PUBLIC_APP_URL, verified Resend sender,
API key and encryption key. Do not rotate security keys or reuse fixture secrets.
Do not use the old 2.5.33 deployment helper for this version. This review package
does not publish or enable signup by itself. The new trial begins at email
verification and password setup; expiry pauses access without automatic billing.
