# Installer result handling — 2.5.8

The reported 2.5.7 MSI log ended successfully (status 0). The user confirmed
the service ran automatically, enrollment existed, remote access worked, and
the PC reconnected after restart. The exact failing post-install check was
not captured by that version; it is not proven by the MSI log.

Changes:
- Wait explicitly for the desktop enrollment/validation process and inspect
  its own exit code, instead of using the shared PowerShell LASTEXITCODE.
- Validate that saved enrollment is readable, as well as checking the service.
- Write a structured completed/failed result containing the installation stage.
- Exit the helper explicitly with success only after all health checks pass.
- Require both successful process exit and confirmed health in the setup UI.
- Drain stdout/stderr concurrently and save details in
  `%LOCALAPPDATA%\RelayDesk\setup-last.log`.
- Show the failing stage and message instead of only referring to the MSI log.
- Show a restart notice when MSI returns 3010; preserve the original error if
  restoring the old startup entry also fails.

## Replace the installer offered to new devices

Extract this release into a new folder, then in an elevated Windows PowerShell:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1
```

Upload `RelayDesk-Setup.exe` and `release.json` from
`artifacts\RelayDesk-Native-2.5.8-win-x64` in
**Enroll device → Publish Windows installer**.

Your currently working 2.5.7 PC does not need to be re-enrolled. Publishing the
replacement installer does not modify already-installed agents.

## Verification

The build runs SetupResult regression checks for confirmed success, required
restart, failed process exit, missing/malformed results, incomplete health
confirmation, and stage-specific failure messages. The development environment
here has neither PowerShell nor .NET; these new native checks run on the Windows
build PC. Web/agent source checks are separate from native execution.

On a test Windows PC, confirm new enrollment finishes with the success dialog,
the device is online, and restart/reconnect works. For any failure, send
`setup-last.log`; `C:\ProgramData\RelayDesk\msi-install.log` remains useful for
MSI-specific errors. Do not send enrollment JSON or DPAPI files.
