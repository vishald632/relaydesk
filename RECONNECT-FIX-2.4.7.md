# RelayDesk reconnect correction: dashboard 2.4.7 / agent 2.6.9

## Confirmed blank-window fault

Dashboard 2.4.6 stored startupStages as a structured object inside first_frame connection events. ConnectionTimeline rendered every detail directly in a React child. React throws "Objects are not valid as a React child" for that object. Because the timeline is mounted in the popup and refreshed after connection events, a successful first connection could write the triggering history; the next refresh or popup opening could then remove the entire React page. This explains a blank window with the header and toolbar missing, rather than only a black video rectangle.

The React renderer reproduced the exception here. The new detail component renders known startup stages as a table, booleans as Yes/No, and unknown nested JSON as escaped text. Existing stored history remains compatible; do not delete devices, enrollment or connection history. A timeline error boundary now isolates rendering failures to the history panel.

## Deploy the dashboard first

Extract this complete source into a new folder. In its RelayDesk root:

```powershell
npm ci
npm run check
npx wrangler deploy
```

The supplied wrangler.toml uses your existing support.printnexas.com Worker, D1, R2 and SIGNAL_HUB. Keep current secrets and data. No new database migration is required. No deployment was made from this workspace.

Close every old viewer window and hard-refresh the dashboard with Ctrl+Shift+R. Try opening and closing the same device at least ten times, including with old first_frame events already present. The UI correction works with your existing Agent 2.6.8; install 2.6.9 for the separate native corrections below.

## Native reconnect review

Two additional code faults were found in warm standby:

1. The old resume code cleared the idle deadline before clearing the idle flag. The concurrent expiry timer could observe idle=true with deadline=0 and close the resumed peer. NativeWarmStandbyState now updates muting, idle state and deadline under one lock, and serializes expiry against resume. Expiry also releases capture resources when the idle lease ends, even if later HTTP state requests fail.
2. Periodic telemetry and immediate idle/resume status reports could overlap. An older muted report could arrive after a newer active report and leave the Worker showing standby. Reports are now serialized, and muting state is sampled after the preceding report finishes.

The Worker sends publisher.changed when desktop readiness changes across standby/resume, even if transport remained connected. The authenticated background signaling, bounded polling fallback, conditional generation activation and fast popup bootstrap are retained.

## Build and upgrade the agent

In Administrator PowerShell using the already-enrolled Windows account, from this source root:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1 -ServerUrl "https://support.printnexas.com"
.\Install-RelayDeskMsi.ps1 -MsiPath ".\artifacts\RelayDesk-Native-2.6.9-win-x64\RelayDesk-2.6.9-win-x64.msi" -DevelopmentCertificatePath ".\artifacts\test-signing\RelayDesk-Development-Test.cer"
(Get-Item "$env:ProgramFiles\RelayDesk\RelayDesk.Agent.Desktop.exe").VersionInfo.ProductVersion
```

Confirm 2.6.9 after installation. Existing enrollment/device identity is preserved by the helper. The build runs supplied pure policy tests, including a concurrent standby-resume test, before publishing. The signing file-lock retry correction is included. Publish the matching setup/release metadata only when distributing to other devices.

## Test the complete reconnect flow

1. Open the device and record First screen. The reported three-second first connection is your latest measured baseline; this update does not claim a new measured speed.
2. Close the viewer, confirm privacy Off and local input Allowed, then reopen after 5–10 seconds. Repeat ten times.
3. Open Connection details: historical startup timings must display as a table without making the window blank.
4. Open two viewers. Closing one must not stop the other. Repeat with a view-only account to check role behavior.
5. Close and wait over 60 seconds, then reopen to test expiry/cold startup. Restart Windows, sign in, and repeat.
6. Check remote clicks, typing, monitor changes, quality presets, the Hide/Show controls button, privacy/local-input toggles, and five minutes of continuous viewing.
7. Test your phone separately; physical iPhone behavior is not validated in this workspace.

If the header/toolbar remain visible but video stays black, collect the elapsed stage and native log. That is a different symptom from the fixed whole-page crash:

```powershell
Get-Content "$env:LOCALAPPDATA\RelayDesk\native-agent.log" -Tail 500 | Select-String 'Native startup|Native warm|Live signaling|Auto HD is reconnecting|Native adaptation stopped'
```

In the viewer console:

```javascript
JSON.stringify(window.relaydeskStartupTiming, null, 2)
```

## Validation and scope

npm run check passed: React/TypeScript build, existing dashboard/API/security/input/safety/recording/distribution suites, 44 browser-lifecycle harness assertions, native source consistency, and a new React rendering regression covering twenty repeated renders of historical nested timings, boolean values, nested JSON, escaping and missing details. API tests verify a standby-to-active readiness notification while transport remains connected.

Native Windows compilation, the new C# concurrent policy test, actual GPU/encoder behavior, real Cloudflare media/signaling and physical mobile/Windows restart tests require your environment. A headless browser executable was unavailable here; UI regression coverage uses the actual React server renderer and lifecycle harness. This is a reviewed, regression-checked correction, not certification that every production behavior is bug-free.
