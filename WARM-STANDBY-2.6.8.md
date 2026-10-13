# RelayDesk 2.4.5 / Native Agent 2.6.8

## What changed

The authenticated signaling and health channels stay connected in the background. Inventory collection no longer delays starting live signaling.

After the last modern viewer closes, a healthy publisher can stay available for 60 seconds. Its desktop track is muted (the WebRTC library sends black frames), its viewer subscription is closed, and both privacy and local-input safety controls are released. Reopening within the window reuses the publisher generation and SFU transport. The viewer waits for confirmation that desktop video has resumed before treating the publisher as ready.

This is bounded reconnect standby, not continuous screen uploading. Capture/encoder resources remain allocated during that brief interval, so some CPU/GPU and connection traffic remain. After expiry, local pause, revocation or failure, the normal shutdown/recovery path applies. An idle state cannot create a fresh publisher. Agents older than 2.6.8 use the original shutdown behavior.

The first connection after restart or a long idle still prepares media. This release does not implement boot-time encoder/GPU preinitialization, an always-published SFU session, or a new explicit encoder keyframe API. Browser negotiation is still required. One-second startup is not yet verified, and the original 42-second browser delay needs the recorded browser stages to isolate.

## Deploy on your account

Extract this ZIP into a new folder. From the RelayDesk source root:

```powershell
npm ci
npm run check
npx wrangler deploy
```

The supplied wrangler.toml targets your existing support.printnexas.com account, D1, R2 and SIGNAL_HUB resources. No database migration or new secret is needed. Existing Cloudflare credentials must already be configured on your computer. No deployment was made here.

REALTIME_WARM_IDLE_SECONDS in [vars] defaults to 60; set to 0 to disable, or up to 120 for a longer bounded window. Redeploy after changing it. Refresh the viewer after deployment.

## Build and install the agent

In Administrator PowerShell, from that same source root:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1 -ServerUrl "https://support.printnexas.com"
.\Install-RelayDeskMsi.ps1 -MsiPath ".\artifacts\RelayDesk-Native-2.6.8-win-x64\RelayDesk-2.6.8-win-x64.msi" -DevelopmentCertificatePath ".\artifacts\test-signing\RelayDesk-Development-Test.cer"
(Get-Item "$env:ProgramFiles\RelayDesk\RelayDesk.Agent.Desktop.exe").VersionInfo.ProductVersion
```

The last command must show 2.6.8. Use the enrolled Windows account; the helper preserves device identity and enrollment. Building alone does not update your installed agent. This is a controlled test build. Upload the matching setup and release metadata on your own dashboard when distributing to other test devices.

## Test cold and warm separately

1. After deployment and installation, refresh the dashboard and confirm agent 2.6.8.
2. Connect and record Stats → First screen. This is the cold measurement.
3. Close the viewer. Confirm privacy Off and local input Allowed on the remote PC. The relay health should show Warm standby when refreshed.
4. Reconnect after 5–10 seconds. Record First screen again. Repeat five times within the standby window.
5. Close and wait more than 60 seconds. Connect again; this tests cold setup rather than transport reuse.
6. Test a second viewer, monitor switching, remote input and five minutes of continuous video. Closing one viewer must not disturb the other.
7. Test disabling standby with REALTIME_WARM_IDLE_SECONDS = "0" and redeployment if desired.

To retrieve browser stages from the viewer's developer console:

```javascript
JSON.stringify(window.relaydeskStartupTiming, null, 2)
```

The output includes warmResume and elapsed stages. To retrieve native logs:

```powershell
Get-Content "$env:LOCALAPPDATA\RelayDesk\native-agent.log" -Tail 500 | Select-String 'Native startup|Native warm|Live signaling|Auto HD is reconnecting'
```

Warm reconnects should log Native warm resume with the same publisher generation and should not repeat all the Native startup stages. A new generation indicates a cold start or recovery. Send both timings if the browser remains slow.

## Validation

The Worker/API regression suite exercises standby retention, unchanged generation, no publisher creation on attach, idle state, safety/control release, mute readiness gating, resume confirmation, expiry, local pause and disabling standby. Existing dashboard, browser lifecycle, input, security, recording and distribution checks also run under npm run check. Native source checks do not compile or execute Windows code. Windows compilation, real signaling, actual black-frame muting and measured screen startup require testing on your Windows PC.

## Signing file-lock correction

If the previous 2.6.8 build stopped with a DLL "being used by another process" error, use this corrected source ZIP. Payload, viewer, MSI, setup and bootstrap signing now retry temporary Windows sharing/lock errors up to eight attempts, 1.5 seconds apart. Every successful signature is verified against the selected certificate. Persistent locks and certificate/trust errors still stop the build. The build runs lock-recovery, retry-bound and certificate-error regression tests under PowerShell before publishing.

This is a packaging-only correction; your already-deployed 2.4.5 dashboard needs no redeployment. Extract to a fresh folder, then rerun Build-RelayDeskTestMsi.ps1 and Install-RelayDeskMsi.ps1 as shown above. Compilation in the earlier screenshot succeeded, but the signing failure means that build did not complete a new MSI.

PowerShell retry tests require Windows and were not executed in this Linux workspace. Native source checks pass; actual signing remains to be tested by rebuilding on your PC.
