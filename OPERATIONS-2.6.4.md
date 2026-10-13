# RelayDesk 2.4.1 / Agent 2.6.4

## Changes

Operation results now show readable tables, PowerShell dates, memory/disk units, device and technician labels, status, timing, expandable raw results, and JSON downloads. Audit history can open an operation report, including older reports outside the recent 30 jobs. Device permissions also protect report access.

The installed Windows service accepts only the fixed DNS flush and RelayDesk service configuration repair operations. It authenticates IPC messages and checks that the client executable is the installed desktop worker. Requests cannot supply scripts or shell arguments. Service repair restores automatic startup and reports service status; it does not restart an active stream. A disconnected or older service does not advertise the new privileged operation capability.

## Deploy on your Cloudflare account

From the extracted source folder in PowerShell:

```powershell
npm ci
npm run check
npx wrangler deploy
```

The included configuration targets support.printnexas.com. No new database migration is required for these report changes. Keep your existing Cloudflare secrets and database resources.

## Build and test the agent

On Windows with the .NET 10 SDK and existing build prerequisites:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1 -ServerUrl "https://support.printnexas.com"
```

Install the generated 2.6.4 package on your test device. Publish the matching installer and bootstrap through your own dashboard when ready. Refresh the device after its next heartbeat, then test Operations: inventory, disk health, DNS cache flush, and service repair. Confirm each result and open its report through Audit history. Restart Windows and repeat a read-only operation.

## Validation limits

The dashboard build, API integration tests, report rendering tests, and existing regression checks pass in the source workspace. Native source checks pass. Windows executable/MSI compilation and live LocalSystem IPC execution still require testing on Windows; they have not been completed in this environment. This is a source package, not a compiled installer or a deployed release.
