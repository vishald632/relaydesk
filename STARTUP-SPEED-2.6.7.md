# RelayDesk startup-speed test: dashboard 2.4.4 / agent 2.6.7

This source build removes avoidable setup waits and adds measurements. It has not been measured on your PC and does not guarantee a one-second connection on every network.

## Changes

- An authenticated agent WebSocket connects to the existing SIGNAL_HUB Durable Object. A start/stop notification wakes the media state loop immediately. Commands still pass their usual authenticated HTTP and permission checks. Notifications never execute a command payload.
- The browser listens for publisher notifications while retaining bounded HTTP polling when push delivery is unavailable.
- Browser TURN credentials start loading alongside publisher preparation and are prefetched after dashboard authentication. Concurrent credential requests within a Worker isolate share one issuance.
- Both endpoints can proceed after a public or relay candidate arrives, with a short settling interval. Host-only gathering retains its five-second fallback. Native SDP only declares end-of-candidates when gathering actually completed. UDP, TCP and TLS servers remain configured.
- The viewer shows the measured First screen duration and a notification when its first video frame plays. The measurement includes opening the popup when launched through the dashboard; it measures elapsed time, not a target or an estimate.
- Native logs record request observation, capture start, peer initialization, candidate readiness, SFU publication, transport connection and publisher reporting.
- The smaller shared-runtime packaging from 2.6.6 is retained. Capture/encoder design is unchanged. This release does not maintain an idle video publication after the last viewer closes.

## Deploy the dashboard on your Cloudflare account

Extract the complete source into a new folder. In its RelayDesk root:

```powershell
npm ci
npm run check
npx wrangler deploy
```

Keep your existing secrets, D1 database, R2 bucket and SIGNAL_HUB binding. No new database migration is required. The existing configuration targets support.printnexas.com. Refresh the browser after deployment.

## Build and upgrade your test PC

In Administrator PowerShell, from the same source root:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1 -ServerUrl "https://support.printnexas.com"
.\Install-RelayDeskMsi.ps1 -MsiPath ".\artifacts\RelayDesk-Native-2.6.7-win-x64\RelayDesk-2.6.7-win-x64.msi" -DevelopmentCertificatePath ".\artifacts\test-signing\RelayDesk-Development-Test.cer"
```

Use the already-enrolled Windows account. Keep the existing dashboard device. Verify the installed files using artifacts\RelayDesk-Native-2.6.7-win-x64\Test-InstalledPackage.ps1. These remain controlled development-certificate builds. Publish the matching setup and release metadata on your own dashboard after testing if you need to distribute to other devices.

## Measure screen startup

1. Confirm the dashboard reports Online and agent 2.6.7.
2. Open the remote screen. When video plays, note the "First screen received in ... seconds" notification. The same value appears in the streaming details under First screen (show detailed statistics if compact statistics hide it).
3. Close the remote viewer completely, wait ten seconds, and repeat five times. Record every time, including slow attempts.
4. Restart Windows, sign in, and repeat once. Also test your normal mobile network separately.
5. Confirm clicking, keyboard input and five minutes of stable video still work. Compare image quality with your previous release.

The original 42-second observation is your baseline. We need measured results from the new build before claiming a reduction or a one-second result.

## Collect useful logs if it remains slow

```powershell
Get-Content "$env:LOCALAPPDATA\RelayDesk\native-agent.log" -Tail 500 | Select-String 'Native startup|Live signaling|ICE gathering|Auto HD is reconnecting'
```

Generation numbers correlate stages for each agent publication. Their elapsedMs values reveal whether time is spent initializing capture, gathering candidates, publishing through the API, or establishing transport. Browser developer tools also expose window.relaydeskStartupTiming with publisher-ready, subscribed, browser-candidates-ready, answer-accepted and first-frame timestamps.

Your screenshot's service pipe verification error is a separate problem and is not proof of a video startup delay. This release makes that error identify either Windows process-inspection denial or an actual executable-path mismatch. It keeps the verification check and does not resume the paused privileged-repair feature work.

## Validation limits

The dashboard build, authenticated signaling route tests, TURN request coalescing test, startup/lifecycle regression tests and existing API/input/installer tests pass in this workspace. Native source checks pass. The actual Windows executable/MSI build, real Cloudflare WebSocket handshake, real video startup timing and network fallback performance must still be validated in your environment. No deployment has been performed from this workspace.
