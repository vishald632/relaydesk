# RelayDesk 2.4.3 / Native Agent 2.6.6

This upgrade changes installer packaging. It does not implement the separate one-second connection optimization.

## What changes

- The desktop worker, Windows service and watchdog remain three supervised processes, but use one private set of runtime DLLs inside the RelayDesk installation directory.
- The build merges only byte-identical dependencies. A different file with the same relative name stops the build instead of being silently overwritten.
- The agent MSI excludes the technician Host Viewer and its protocol registration. The browser and mobile viewers still work without installing the optional Host Viewer.
- MSI authoring includes all application DLLs, dependency files, runtime configurations, native libraries and nested resources. The old fixed list of executable files is insufficient for a shared-runtime package.
- MSI cabinets use high compression. The distribution ZIP excludes intermediate publish directories.
- The build writes actual MSI/setup sizes, bytes removed by dependency deduplication, and an optional comparison against the previous MSI. Raw dependency savings are not the same as final compressed MSI savings.
- An installed-file validator compares all deployed files with the signed release payload, catching missing dependencies and unexpected file changes.

No separate .NET 10 runtime installation or runtime download is required for the remote agent. Required runtime files stay inside the complete MSI. The tiny online bootstrap remains available separately and still downloads the complete setup.

## Build on Windows

Extract this source into a new directory. From its RelayDesk folder, open PowerShell as Administrator:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1 -ServerUrl "https://support.printnexas.com"
```

The script runs packaging regression tests before publishing. It requires the existing .NET 10 SDK, WiX and development-signing prerequisites. A clean release build rejects incomplete or incompatible payloads.

To compare against your previous MSI, supply its actual path:

```powershell
.\Build-RelayDeskTestMsi.ps1 -ServerUrl "https://support.printnexas.com" -BaselineMsiPath "C:\path\to\RelayDesk-2.6.5-win-x64.msi"
```

## Read the result

The output directory is `agent\windows-native\artifacts\RelayDesk-Native-2.6.6-win-x64`.

| Output | Purpose |
|---|---|
| RelayDesk-2.6.6-win-x64.msi | Complete offline remote-agent MSI |
| RelayDesk-Setup.exe and release.json | Publish these together through your dashboard as before |
| RelayDesk-Bootstrap.exe | Small online downloader; publish through the existing bootstrap workflow |
| packaging-report.json | Actual byte sizes, deduplication and optional old-MSI comparison |
| payload-manifest.json and Test-InstalledPackage.ps1 | Verify installed files after installation |
| RelayDesk-Technician-Viewer-2.6.6-win-x64.zip | Optional standalone viewer for the technician's PC |

Send the `packaging-report.json` output to assess the measured improvement. This source package does not include a compiled MSI, and a 14–28 MB final MSI is not guaranteed. The WinForms runtime and native WebRTC library still impose a size floor. Aggressive runtime trimming has not been enabled because it can break UI and reflection-based components.

## Test before publishing to all devices

1. Install the generated 2.6.6 package on a test PC, keeping the existing enrollment. A development-certificate build requires the certificate to be trusted on each controlled test PC.
2. From the artifact output directory run `./Test-InstalledPackage.ps1`. It checks every installed payload file.
3. Confirm the dashboard reports agent 2.6.6. Test screen viewing, keyboard/mouse input and reconnection after restarting Windows.
4. Test a clean Windows PC without .NET 10 installed. The MSI must work using its private runtime.
5. Only after those checks, publish RelayDesk-Setup.exe and release.json on your own support.printnexas.com dashboard. Do not upload the optional viewer ZIP as the agent installer.

To refresh the Worker version notice, deploy from the source root on your Cloudflare account using `npm ci`, `npm run check` and `npx wrangler deploy`. No new database migration is required for this packaging change.

## Optional technician viewer

Extract the technician-viewer ZIP on the technician's Windows PC and run `./Install-HostViewer.ps1`. It registers the relaydesk protocol for that Windows account. Remove it with `./Install-HostViewer.ps1 -Uninstall` from the extracted folder. It is not needed on remote PCs or for browser viewing.

## Validation completed and outstanding

The JavaScript/TypeScript build, API integration tests, viewer/input tests, installer distribution tests and native source checks pass in the source workspace. PowerShell packaging regression tests are supplied and automatically run by the Windows build. This environment has neither PowerShell nor the Windows .NET SDK, so those PowerShell tests, native MSI compilation, real size measurements and clean-Windows installation have not been run here.
