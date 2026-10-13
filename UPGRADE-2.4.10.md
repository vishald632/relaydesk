# RelayDesk 2.4.10 / Windows Agent 2.6.10

This source release targets your existing Cloudflare resources at https://support.printnexas.com. It is not deployed automatically. It does not contain a compiled MSI.

## Included

1. Restart, shutdown, removal and privileged repair route through the installed SYSTEM service. The desktop supplies only a command ID; the service retrieves the authorized payload from the enrolled server. Current technician/device permissions are rechecked. Persistent receipts prevent blindly repeating a power/removal action after a crash.
2. Service IPC accepts up to eight concurrent connections, with bounded messages, a 10-second handshake deadline and a 45-second idle deadline. Existing authentication and installed-path verification remain.
3. Administrator-managed per-device clipboard and file policies: ask locally, unattended, or disabled. Unattended mode still requires installation authorization. Existing devices default to asking locally. A policy applies on the next desktop heartbeat.
4. Native file transfer (current 50 MiB limit), checksum-verified downloads, credential rotation persisted in desktop/service storage, and service-based Ctrl+Alt+Delete. Files delivered to a computer are saved beneath its user's Downloads/RelayDesk folder; requested uploads use that user's filesystem permissions. Network/UNC and device paths are rejected. Large-file chunking/resume is not part of this release.
5. Privacy and physical-input controls renew separate 30-second leases every eight seconds while the controlling viewer remains connected. Explicit close requests restoration; loss of connection restores controls when their leases expire. Local emergency recovery stops renewal. An existing privacy overlay renews without being recreated.
6. Readiness panel distinguishes service connectivity, desktop-worker connectivity, no signed-in user, locked/secure desktop, administrator-operation readiness, and video diagnostics. Locked and secure desktop are intentionally combined because the current worker cannot distinguish them reliably. Service-only availability is not presented as a working remote desktop.
7. Removed the obsolete hidden re-authentication timeout from the dashboard payload. The policy explicitly states that privileged actions use the existing authorized session. Login authentication, roles, device permissions and audit records remain enforced.
8. Automatic updater independently re-fetches its authorized release, pins the installation's publisher certificate, restricts downloads to the enrolled origin, rejects redirects and downgrades, and verifies both the signature and hash. A protected installation authority is provisioned during elevated MSI setup. Unsigned installations cannot enable signed automatic updates merely through a desktop-supplied manifest.

## Upgrade your Cloudflare deployment first

Extract into a new folder. Preserve your account/domain configuration in wrangler.toml. From the project root:

```powershell
npm ci
npm run check
npx wrangler d1 migrations apply relaydesk-production --remote
npx wrangler deploy
```

Migration 0015 adds access-policy and service-readiness columns without deleting existing devices. Apply it before deploying the Worker. Back up D1 through your normal Cloudflare process before production changes. Existing 2.6.9 agents can keep connecting while you test the new MSI.

## Build and install on one Windows test computer

Open PowerShell as Administrator with the .NET 10 SDK installed:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1
```

Use the generated Setup executable for a newly enrolled device, or upgrade an already enrolled device using the existing installation helper, from the same Windows account that originally enrolled it:

```powershell
.\Install-RelayDeskMsi.ps1 -MsiPath .\artifacts\RelayDesk-Native-2.6.10-win-x64\RelayDesk-2.6.10-win-x64.msi
```

This elevated helper is required for the first 2.6.10 upgrade: installing only the raw MSI does not provision the new service authority. The development certificate is for controlled testing; a second computer must trust that test certificate through the existing test-install procedure. Keep your existing signing certificate for subsequent builds.

Setup enables software secure attention for services only when the Windows policy is unconfigured. Existing explicit local/domain policy is preserved. Ctrl+Alt+Delete currently targets the active console session; RDP-targeted SAS is rejected. Windows returns no delivery acknowledgement from SendSAS, so the UI reports it as requested, not verified delivered. It does not add secure-desktop capture or control of UAC windows.

After installing, select the device in the dashboard. Confirm Windows service is Online and Administrator operations says Service ready. Set clipboard/file policy to Allow authorized technicians if wanted. Wait one heartbeat before testing.

## Required Windows validation before wider rollout

- Use a standard Windows user after the administrator installation. Confirm restart is scheduled through the service without a new UAC prompt; test reconnection after restarting.
- Exercise service repair and, on a disposable test device, uninstall. Verify the dashboard receives the MSI removal result. A crash after service acceptance is shown as uncertain rather than replayed automatically.
- Connect multiple enrolled user sessions and test IPC recovery. The per-user enrollment architecture is retained; this release does not automatically enroll every Windows user.
- Test clipboard in all three policy modes, both file directions, checksum mismatch and an interrupted transfer. Verify viewer-role users cannot mutate policies or transfer files.
- Rotate the agent credential, reconnect, restart, and confirm both service and desktop remain authenticated.
- Enable privacy and input block together, leave them active beyond one minute, turn either off independently, close the viewer, interrupt the network, and exercise local Escape recovery. No automatic renewal may re-enable an expired control.
- Check readiness when signed out, locked, at a UAC prompt, and with the desktop worker stopped. Service online does not promise login-screen capture or command execution without an enrolled interactive worker.
- Try an update with a wrong publisher, changed hash, stale offer, foreign origin, and lower version: each must be rejected. Test a correctly signed staged update and rollback on a disposable VM.
- Run Windows 10/11 capture and hardware-encoder tests plus iPhone portrait/landscape tests. No one-second startup or universal hardware support is claimed.

## Validation performed here

The JavaScript/TypeScript build and existing regression suite pass, including new Worker authorization/policy/readiness checks and privacy/input renewal/failure tests. Native source checks pass. This environment has no Windows .NET SDK, Windows desktop, GPU or test VMs: native compilation, MSI installation, secure attention and real capture remain Windows validation gates. Release gates remain unapproved until those tests are performed.

## Publish the installer after the test passes

Upload these two generated files through Dashboard > Enroll device > Publish Windows installer:

- artifacts/RelayDesk-Native-2.6.10-win-x64/RelayDesk-Setup.exe
- artifacts/RelayDesk-Native-2.6.10-win-x64/release.json

Keep the prior release available for rollback. Do not automatically roll this beta out to the full fleet before the Windows checks pass.
