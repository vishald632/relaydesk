# Service verification fix — Agent 2.6.11

The supplied log from Test1050 shows repeated `Windows denied service process inspection (Win32 error 5)` from the desktop agent. It confirms that the 2.6.10 verification method tries to open the SYSTEM service process and Windows denies that access. This blocks the IPC handshake despite the service and video being online.

## Change

The desktop agent now obtains the registered RelayDeskAgent process ID and configuration from Windows Service Control Manager using read-only QUERY_STATUS and QUERY_CONFIG rights. It checks running state, matching pipe/server PID, exact installed executable, dedicated-process service type, and LocalSystem account. The HMAC-authenticated handshake remains mandatory. The fix does not grant debugging rights or require the desktop worker to run as administrator.

Added native policy tests reject mismatched/zero PIDs, service startup, shared-process services, wrong accounts, wrong executable paths and unexpected arguments. These tests are included for the Windows .NET build; they were not executed in the Linux workspace. Source validation and the dashboard/API regression suite were run here.

## Install on the already enrolled test computer

Extract this complete source into a new folder. Open PowerShell as Administrator:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1
.\Install-RelayDeskMsi.ps1 -MsiPath .\artifacts\RelayDesk-Native-2.6.11-win-x64\RelayDesk-2.6.11-win-x64.msi
```

Use the same Windows account as the existing enrollment. Do not create another enrolled device. Use the installation helper instead of opening the raw MSI, so the service authority is provisioned. If building on a separate computer, copy the generated release and use the documented development-certificate trust procedure for your controlled test PC.

After installation, wait 10–20 seconds and refresh the dashboard. Expected log:

`Authenticated service health channel connected. Privileged service broker is ready (SCM identity verified).`

Expected device indicator: **Administrator operations: Service ready**.

If it still fails, collect the last 60 lines of `%LOCALAPPDATA%\RelayDesk\native-agent.log`. The updated diagnostic distinguishes SCM query permission failures from identity mismatches and unprovisioned authority. A restrictive Windows service ACL can still deny query access; authentication is not silently skipped in that case.

The existing 2.4.10 dashboard can display the corrected service readiness without redeployment. To update the dashboard's advertised latest-agent version, run `npm ci`, `npm run check`, and `npx wrangler deploy` from the new project root. There is no additional database migration beyond the 0015 migration included in 2.4.10.

## Separate video message

The screenshot also records `DXGI_ERROR_INVALID_CALL` followed by selection of the Windows Graphics Capture fallback. This patch does not claim to fix that capture failure. It is separate from the repeated service-authentication failure. Confirm whether video continues normally after fallback during Windows testing.

Native compilation, MSI installation and the actual Win32 error resolution still require validation on your Windows machine. No Cloudflare deployment was performed here.
