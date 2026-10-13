# Agent 2.6.5: service access fix

The 2.6.4 screenshot confirms both agent executables are installed and the service runs, but the desktop log repeatedly reports access denied on its service channel. This release explicitly grants local interactive users read/write access to the service pipe, denies network pipe access, and grants read-only access to the protected IPC credential file. Only LocalSystem and administrators may change the credential file. IPC still verifies the installed client executable and authenticated messages. The client additionally checks the installed service process using limited process-query access.

The source checks and dashboard/API regression suite pass. Native compilation and live Windows service access must be verified on your PC.

## Build

Extract this source into a new folder. From its RelayDesk folder:

```powershell
npm ci
npm run build
npx wrangler deploy
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1 -ServerUrl "https://support.printnexas.com"
```

## Install and verify

Upgrade the affected PC with the new 2.6.5 installer, not the previously published 2.6.4 installer. Publish the new RelayDesk-Setup.exe and release.json together through your own dashboard. The artifacts are in artifacts\RelayDesk-Native-2.6.5-win-x64. Keep your existing enrollment; do not delete the device.

Restart Windows after the upgrade. In the signed-in user's PowerShell:

```powershell
Get-Content "$env:LOCALAPPDATA\RelayDesk\native-agent.log" -Tail 40
```

Look for a recent "Authenticated service health channel connected." line and verify both installed executables report 2.6.5. Refresh the dashboard after the next heartbeat. DNS flush and RelayDesk service repair should become selectable once the service connection is active. Execute each and review its report. If access still fails, send the new log; it now identifies the failing stage (credential read, pipe connection, or service process verification).

This remains a development-certificate build for controlled beta testing.
