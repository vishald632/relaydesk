# RelayDesk viewer upgrade — Dashboard 2.1.0 / Agent 2.6.0

## Included

- Session tools split into Display, Input, Clipboard, Privacy, Operations and Recording.
- Compact toolbar, persistent close/disconnect actions, scrollable panels and visual-viewport sizing for portrait, landscape and the phone keyboard.
- Explicit trackpad right-click, drag and local pan; adjustable pointer/scroll speed; IME composition handling; cancelled gestures and lost focus clear pending input.
- Native held input is released when streaming stops, access is paused or remote-state communication is lost for 20 seconds.
- Quality presets update the current realtime stream, without restarting it. Data saver uses a 960px/30 FPS request; adaptive delivery can perform below the requested target.
- Per-device monitor and display preferences. Monitor switching keeps the WebRTC peer.
- Native capability reports gate unsupported actions in the dashboard and server. Unknown capabilities are not treated as native operation support.
- Fixed allowlisted background operations with subprocess time limits, bounded output, cached results and separate execution from input polling. DNS flush and service startup repair require an already elevated worker; no new UAC prompt is opened.
- Native Wake-on-LAN relay uses a matching active adapter, sends three packets, and rejects a broadcast address outside its reported networks. The server verifies technician access to the relay. Device details contain adapter/MAC/broadcast settings and history. Only a target heartbeat marks an attempt online; attempts time out after three minutes.
- Native Diagnose and Repair resets the video publisher and refreshes health/inventory. Service repair ensures the RelayDesk service is automatic and running; it does not reinstall damaged binaries.
- Native restart/shutdown are advertised only by an elevated worker, with a delay and a local shutdown /a cancellation path.

## Honest support boundaries

Native file transfer, secure Ctrl+Alt+Delete and agent-secret rotation are still not implemented. These controls are disabled with an explanation, and server requests are rejected before queuing. Legacy agents retain their existing support. Clipboard setting retains the existing local-approval requirement. Full monitor thumbnails were not added in this release.

An installation performed by an administrator does not prove that the current desktop worker has an elevated token. Privileged capabilities are reported from its actual token. A disabled privileged operation needs installation/session diagnostics, not repeated clicking.

## Build and update

On your Windows build computer, extract the source and run PowerShell as administrator:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1
```

Copy the generated MSI and Install-RelayDeskMsi.ps1 from artifacts\RelayDesk-Native-2.6.0-win-x64 and the public certificate from artifacts\test-signing\RelayDesk-Development-Test.cer onto the test computer.

In an elevated PowerShell under the same Windows account that enrolled the computer:

```powershell
.\Install-RelayDeskMsi.ps1 -MsiPath .\RelayDesk-2.6.0-win-x64.msi -DevelopmentCertificatePath .\RelayDesk-Development-Test.cer
```

Omit ConfigPath to preserve existing enrollment. No new enrollment code is needed.

Dashboard publication does not install or publish this new Windows binary. After successful tests, upload the generated RelayDesk-Setup.exe and release.json to Enroll → Publish Windows installer for new devices.

## Validation performed here

TypeScript checking, production dashboard build, API integration, recording lifecycle/policy/upload handling, installer distribution, safety toggles, realtime lifecycle and native source checks. Added executable gesture checks cover movement without accidental click, local pan, drag cancellation, focus loss, view-only input suppression and subnet capability matching. API tests cover native unsupported-action rejection, operation results, relay subnet eligibility, sent/online distinction and late acknowledgements.

## Required device tests — not performed here

The Linux environment does not have .NET 10 Windows build tools or physical Windows/iPhone hardware. No compiled MSI, Windows runtime validation, iPhone Safari visual validation or physical Wake-on-LAN success is claimed.

1. Compile 2.6.0, install on a physical Windows 10/11 test PC, and confirm version/capabilities after a heartbeat.
2. Run inventory, network diagnostics, DNS flush (elevated) and service startup repair; inspect outputs. Keep interacting with the desktop while an update scan runs.
3. Test iPhone portrait/landscape, keyboard open/closed, one-finger pointer movement, two-finger scroll, pinch zoom, Pan, drag cancellation and background/resume. Close must remain accessible.
4. Change quality and monitor during a session. Confirm no session teardown and no stuck keys after losing focus or disconnecting.
5. Enable privacy/input blocking together, then close the session and interrupt the network. Confirm restoration and existing automatic expiry.
6. Enable Wake-on-LAN in firmware/NIC settings. Keep a second 2.6.0 computer on the same subnet online. Save the target adapter, put the target to sleep, send Wake, and verify history reaches Online. Also test no-relay, wrong-network and timeout cases.
7. Verify recording policy, start/stop, upload failure/retry, stored recording playback, and permitted download in your configured environment.
