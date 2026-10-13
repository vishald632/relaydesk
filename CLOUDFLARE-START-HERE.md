# RelayDesk Cloudflare 2.3.1 / Windows agent 2.6.2

This is the small-launcher and remote-uninstall update for support.printnexas.com. It has NOT been deployed to your account. Windows binaries are not included: build and test them on your Windows PC.

## 1. Deploy the dashboard

Extract into a new folder. Open PowerShell in RelayDesk-Cloudflare (containing package.json).

```powershell
npm ci
npm run build
npx wrangler@4 deploy
```

Keep the existing Cloudflare database, secrets, bucket and domain. No database migration is needed for this update.

## 2. Build the Windows release

Open PowerShell as Administrator in the new source folder:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1 -ServerUrl "https://support.printnexas.com"
```

The existing .NET 10 SDK and WiX build requirements remain. The small launcher additionally compiles with the Windows .NET Framework compiler. It uses the installed .NET Framework 4.8 on Windows 10/11, instead of bundling a second runtime. Its actual size is printed in release.json after compilation; no unmeasured size is promised.

Output folder: agent\windows-native\artifacts\RelayDesk-Native-2.6.2-win-x64

- RelayDesk-Setup.exe: full offline installer; retained as backup.
- RelayDesk-Bootstrap.exe: small online launcher.
- release.json: hashes and metadata for BOTH executables.
- RelayDesk-2.6.2-win-x64.msi: native installer payload.

Development signing remains for controlled testing. Windows may still show trust warnings; this update does not establish public publisher trust or bypass Windows Security.

## 3. Publish both installers

Open Enroll device > Publish Windows installer (administrator).

1. Choose RelayDesk-Setup.exe and release.json from the SAME new build. Click Upload and publish installer.
2. Choose RelayDesk-Bootstrap.exe in Small launcher. Keep that same release.json selected. Click Upload small launcher.
3. Confirm the package status says Small launcher ready.

The server only selects a launcher when its pinned full-installer checksum matches the currently published full installer. Publishing a newer full installer automatically falls back to full downloads until its matching launcher is published.

## 4. Test enrollment on one Windows PC

Generate a fresh enrollment link. On the target PC, approve persistent remote support on the install page, download the launcher and approve Windows administrator access. Keep the original download filename: it contains the short-lived enrollment code. If renamed, the launcher asks for the code.

The launcher displays progress, downloads the full files, validates the pinned SHA-256 and publisher certificate, and automatically enrolls and installs the background service. It does not open PowerShell/console windows. Do not close it until completion or an error is shown. The dashboard enrollment dialog shows stage updates and Online only after the agent reports in.

If installation fails after the code was redeemed, obtain a fresh code. Setup errors are in %LOCALAPPDATA%\RelayDesk\setup-automatic.log and setup-last.log; MSI logs are in %ProgramData%\RelayDesk. Do not share enrollment secrets or configuration files publicly.

## 5. Remote uninstall test

First update a TEST computer to agent 2.6.2. Select it in the dashboard, then Device management > Uninstall agent. Type its exact device name to confirm. Check uninstall status for pending, running, failed or completed.

- Only dashboard administrators can queue removal.
- Offline requests expire after seven days; being offline never proves removal.
- The elevated desktop worker starts an independent scheduled helper so service shutdown cannot kill the removal process.
- Completed requires an authenticated receipt after Windows Installer removes the MSI registration and service. The server then invalidates the device credential and retains its record/audit history under disabled devices.
- A removed device must be enrolled again with a new code; Restore cannot revive its old credential.
- Local Windows uninstall remains available. No tamper-proof or impossible-to-remove agent is implemented.
- The temporary removal helper is scheduled for deletion at the next Windows restart; removal logs remain. If receipt delivery fails, status can remain running even when Windows removed the software; check local result.txt under %ProgramData%\RelayDesk\RelayDesk-Removal-*.

## Validation and release limitations

JavaScript/TypeScript builds and automated API tests cover launcher/full-package separation, progress tokens, enrollment, administrator/confirmation gates, receipt authentication, idempotent receipts and credential revocation. Windows compilation, UAC behavior, installer size, MSI upgrade and removal on clean Windows 10/11 still require your Windows environment. Do not roll this release out broadly until that single-PC test passes.
