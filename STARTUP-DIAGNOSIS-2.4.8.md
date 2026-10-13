# RelayDesk first-screen diagnosis: dashboard 2.4.8 / agent 2.6.9

The October 12 screenshots show a successful 1920×1080 stream at 32 FPS with 52 ms reported latency and 0% packet loss. First screen still took 24.14 seconds. The agent log for generation 55 shows capture began 0.21 seconds after receiving the request and reported the publisher in 2.91 seconds. The browser timings from the same connection are relative to clicking Connect:

| Stage | Elapsed |
| --- | ---: |
| Start accepted | 10.45 s |
| Publisher ready | 13.23 s |
| SFU subscribed | 19.62 s |
| Browser candidates ready | 20.02 s |
| SFU answer accepted | 23.42 s |
| First frame | 23.88 s |

The 10.45 seconds before start acceptance includes opening the viewer, security session, scoped device bootstrap, and the start request. Previously these parts were not separately measured, so the evidence does not support attributing all 10.45 seconds to one component. The 6.39 seconds between publisher ready and subscription includes readiness polling and the Cloudflare Realtime SFU requests. The 3.40 seconds between candidates ready and answer acceptance includes a Worker/Realtime request. The browser console also showed `Failed to fetch` in the RelayDesk service worker; its pass-through GET interception offered no offline behavior and could convert a network failure into a rejected fetch. Dashboard 2.4.8 removes that interception. The Cloudflare analytics beacon warning results from the site's content security policy and does not explain the media delay.

This release adds named timestamps for security session, device bootstrap and start-request submission to the existing timeline and `window.relaydeskStartupTiming`. The change requires a **dashboard deployment only**; the installed 2.6.9 agent can stay enrolled and installed.

From the extracted source's RelayDesk root in PowerShell:

```powershell
npm ci
npm run check
npx wrangler deploy
```

Deploy to the existing `support.printnexas.com` Worker in your Cloudflare account. No migration or new secret is needed. Close viewer tabs, hard-refresh the dashboard, then open the device three times, including a reconnect within 60 seconds. In each new viewer DevTools console run:

```javascript
JSON.stringify(window.relaydeskStartupTiming, null, 2)
```

Connection history also displays the stages. For a slow run, open DevTools Network and check the duration of `/api/security/session`, `/viewer-bootstrap`, `/realtime/start`, `/realtime/state`, `/realtime/subscribe`, and `/realtime/answer`. Exporting a sanitized HAR may identify Worker/SFU delays; remove cookies, tokens, URLs with credentials and personal data before sharing. Compare the first and warm reconnect times. No production speed improvement has been measured for this change yet.

`npm run check` passes here, including React rendering, Worker/API, security, and viewer-lifecycle checks. Windows/GPU behavior and Cloudflare network timings require live testing in your environment.
