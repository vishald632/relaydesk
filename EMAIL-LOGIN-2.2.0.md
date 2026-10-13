# RelayDesk 2.2.0 — email and password login

Existing administrator: open `/account/password` while signed in with your existing account. If prompted, use the existing ChatGPT identity once to prove account ownership. Set a passphrase of at least 15 characters, confirm it, and enter your authenticator code if two-factor authentication is enabled. Saving signs you out. Open `/login` and use the email shown during setup and your new password.

Devices, account IDs, roles and device permissions are preserved. Once an account has a password, ChatGPT identity cannot bypass its password login. Accounts that have not migrated can still use their existing verified identity to complete setup. There is no public registration or default password.

In Security, use **Password & sign out** to change your password or sign out. Administrators can expand **Technician setup and reset links**, select an active technician, and confirm their own password and authenticator code to create a one-use link. Add new technicians in Security first. Links expire after 15 minutes; share them privately. An existing technician's authenticator code remains required during reset. Resetting a password revokes existing web and native-viewer sessions.

Automatic password recovery emails are not configured. Keep a second trusted administrator with a working login for account recovery. A converted account cannot fall back to ChatGPT if its password is forgotten.

This update changes the dashboard and database only. The Windows agent remains 2.6.1; no MSI reinstall is needed.

Automated validation covers migration, device ownership, login without platform headers, MFA, cross-origin rejection, one-use reset links, session invalidation, expiry, roles, disabled accounts and durable rate limiting. Real-device browser sign-in and reset delivery must still be exercised during beta testing.
