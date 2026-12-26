# Account email hotfix 2.5.17

The initial sender used `fetch` with `redirect: 'error'`. Cloudflare workerd rejects that value before contacting Resend. The Node fetch mock did not validate this runtime behavior, so the original test suite missed it. A queued message could remain pending with `NETWORK_OR_PAYLOAD` until attempts or expiry were exhausted.

The sender now uses `redirect: 'manual'`. It never follows a provider redirect or forwards the API key to another address. Redirect responses are recorded as HTTP errors. Payload decryption failure is now `PAYLOAD_DECRYPTION`; transport exceptions are `NETWORK_FAILURE`. Only fixed codes are stored, with no keys, plaintext links or provider error bodies.

A test using the actual workerd runtime reproduces the unsupported old option, invokes the production sending function against an intercepted Resend endpoint and proves that a 302 response is not followed. Additional integration tests cover those error codes and terminal payload/redirect failures. No real emails are sent by tests.

## Deploy and verify

1. Start with the already deployed 2.5.16 account-email schema. Extract this release into a NEW folder. Run `powershell -ExecutionPolicy Bypass -File .\Deploy-Email-Fix.ps1` in that folder. It checks release hashes/tests/schema, exports a private D1 backup, validates the deployment and publishes 2.5.17. It applies no migration and replaces no installer.
2. Existing Worker secrets are retained; keep your existing security encryption key. If an API key appeared in a screenshot or shell command, revoke it in Resend and replace `RESEND_API_KEY` at the local Wrangler secret prompt. No credentials are included in this package.
3. Refresh the dashboard and confirm version 2.5.17. Keep Agent 2.6.14. Keep public signup disabled until real email acceptance is complete.
4. Once 15 minutes have elapsed since the previous reset requests, submit ONE request at `/password/forgot` using your existing account email. A previously exhausted or expired email is not revived; request a fresh link. Valid pending messages retain their normal bounded retries and expiry.
5. Check Resend's email log, your inbox/spam folder and Owner Billing > Account emails. Provider acceptance is not proof of inbox delivery. Follow the fresh link and verify password reset, old-session revocation and existing MFA. Do not share the link or API key.

If mail still fails, use this read-only diagnostic and share the fixed codes, not credentials:

```powershell
npx --yes wrangler@4.150.0 d1 execute DB --remote --command "SELECT kind,status,attempts,error_code FROM account_email_outbox ORDER BY created_at DESC LIMIT 5;" --json
```

`HTTP_401`/`HTTP_403` points to provider authentication/authorization or account restrictions; inspect the Resend dashboard. `PAYLOAD_DECRYPTION` means the stored payload could not be decoded, for example after an encryption-key change. `NETWORK_FAILURE` requires transport investigation. Do not rotate the encryption key or delete rate limits to work around these errors.

Rollback is a deployment of the previous source with the additive email schema retained, but 2.5.16 still contains the sender defect. This hotfix does not confirm real production email delivery; that must be checked after your deployment.
