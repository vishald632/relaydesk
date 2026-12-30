# Nexas Remote Windows Agent 2.6.26 controlled-test candidate

2.6.26 consolidates the verified 2.6.25 native agent fixes, including dynamic MSI ProductVersion validation, first-frame readiness, and local Windows recovery review, with the current web project. New builds target https://app.nexasremote.com. Existing enrolled devices retain their stored URL and protected device identity. This source candidate is not a production release; the existing 2.6.25 artifact remains active. See [automated staging](../../docs/native-release-staging.md).

Version 2.6.24 adds local Windows Security recovery setup for all authorized remote controllers. Interactive MSI-based setup and the small signed launcher offer a separate local administrator review after enrollment. The administrator may explicitly enable Services on an unmanaged workgroup computer only when the policy is unconfigured. Windows domain, Entra/work-account or MDM registration, unknown management state, existing restrictive settings and declined prompts never trigger a write. This system-wide Windows setting remains after uninstall; unattended MSI, service upgrades and remote commands never change it. The installed agent's tray menu offers policy status and the Windows Group Policy Editor for existing installations. The dashboard continues to require a ready authorized service and active console. Wait for the next device report and choose Check again. The service continues to use SendSAS(false). Windows can acknowledge the request without confirming screen delivery.

Pilot verification: on a disposable Windows 10/11 console, verify declined review, missing policy opt-in, preconfigured allowed and restricted values, managed-device refusal, a service-not-ready condition, and a real Ctrl+Alt+Delete request and return to the desktop. Verify unattended upgrades leave policy unchanged. Existing production signing, VM and release gates remain unchanged. Do not distribute a development-signed package to customers.

Version 2.6.11 adds authenticated live signaling, earlier ICE publication when a public/relay candidate is available, and startup stage timings. See [the speed-testing guide](../../STARTUP-SPEED-2.6.11.md). Version 2.6.6 packages one private runtime shared by the remote desktop agent, service and watchdog. The technician viewer is a separate optional ZIP. See [the packaging guide](../../PACKAGING-2.6.6.md). Version 2.6.5 fixed service pipe permissions. Version 2.6.4 added approved DNS flush and service configuration repair through authenticated service IPC. Version 2.6.3 added staged automatic updates and rollback. See [the automatic-update guide](../../AUTO-UPDATES-2.6.3.md).

See [viewer upgrade and testing guide](../../VIEWER-UPGRADE-2.6.0.md) for the current changes, support boundaries, and build instructions. Older examples below describe prior releases.

# RelayDesk Native Windows Agent

This directory contains RelayDesk Native Agent 2.6.20: a .NET 10 Windows desktop agent, native Host Viewer, one-file installer source, staged signed updater, connection supervisor, borderless DXGI Desktop Duplication capture with Windows Graphics Capture fallback, native H.264 WebRTC publishing, and a LocalSystem Windows service that supervises the signed per-user desktop worker. The required x64 `mrwebrtc.dll` native runtime is explicitly packaged beside the desktop worker.

Version 2.5.6 fixes native local-input filtering and allows simultaneous privacy/input protection. See [privacy/input validation](../../PRIVACY-INPUT-2.5.6.md) before use.

The native media pipeline captures a selected display through DXGI, falls back to WGC, bridges ARGB frames into the native WebRTC runtime, prefers H.264, and publishes through Cloudflare Realtime/SFU with short-lived TURN credentials. The hardware-encoder capability probe is not proof of the negotiated encoder. Version 2.5.5 preserves requested width/FPS limits, uses WebRTC bitrate control, and accepts bounded receiver quality feedback without replacing the peer. It does not restart healthy media on a refreshed TURN expiry, temporary telemetry failure, or static desktop. Diagnostic JPEG capture is not a live-view fallback. Electron-removal and Windows performance/signing gates remain blocked in `release-gates.json` pending real validation.

The current WebRTC bridge uses Microsoft's MIT-licensed `Microsoft.MixedReality.WebRTC` 2.0.2 package because it exposes the Windows Media Foundation H.264 hardware path and external ARGB frame source required by the native agent. Microsoft has archived that upstream project, so RelayDesk must vendor and security-maintain the bridge or replace it with a maintained libwebrtc build before declaring the commercial native-media gate complete. This preview targets Windows x64; ARM64 remains on the Electron fallback until the replacement WebRTC runtime is validated for that architecture.

The MSI registers the `relaydesk://` protocol. The dashboard creates a one-time, device-bound launch ticket and Windows opens `RelayDesk.Host.Viewer.exe` in its own native window. The ticket expires after one minute and never contains an administrator cookie or reusable device secret.

## What works in this preview

- one-file `RelayDesk-Setup.exe` build with no Node.js or Electron dependency
- DPAPI-protected enrollment configuration scoped to the current Windows user
- visible notification-area status with local pause, resume, logs, and exit controls
- durable heartbeat, reconnect, device revocation, and command result reporting
- native multi-monitor discovery and JPEG screen capture
- remote pointer and approved keyboard operations
- consent dialogs with automatic timeout
- installation-authorized privacy overlay and 30-second maximum physical-input pause, with separate consent for clipboard updates
- per-user installation and complete uninstall script
- Windows Apps & Features uninstall registration
- watchdog restart after unexpected tray-agent exits
- privacy-safe diagnostic ZIP export from the tray menu
- six-hour staged update checks with SHA-256, Authenticode trust, publisher verification, service installation, health confirmation, and rollback
- optional Authenticode signing during release packaging
- mutually authenticated HMAC-SHA256 named-pipe health channel between the Windows service and interactive desktop helper

## Service boundary

`RelayDesk.Agent.Service` handles health, signed updates, rollback, and authenticated IPC. It explicitly does not capture screens or execute remote-control commands. Interactive work stays in the per-user desktop process. The IPC channel accepts authenticated hello, heartbeat, and signed-update handoff messages only.

## Build on Windows

Requirements:

- Windows 10/11
- .NET 10 SDK
- WiX Toolset v4+ when building the MSI
- optional organization-owned Authenticode code-signing certificate for public releases

Run in PowerShell:

```powershell
.\build-release.ps1 -Runtime win-x64
```

For a signed controlled-test package:

```powershell
.\build-release.ps1 -Runtime win-x64 -DevelopmentSigning
```

This free test path creates or reuses a non-exportable self-signed code-signing certificate, trusts only its public certificate for the current Windows user, signs every packaged EXE and DLL, and marks `release.json` as `productionEligible: false`. A user-supplied certificate also remains ineligible until the other production release gates pass. The workflow does not disable SmartScreen or Windows signature enforcement.

To build both the one-file installer and a signed test MSI in one command:

```powershell
.\build-release.ps1 -Runtime win-x64 -DevelopmentSigning -BuildMsi
```

For the simplest controlled test on your own Windows 10/11 x64 computer, open PowerShell as Administrator and run:

```powershell
.\Build-RelayDeskTestMsi.ps1
```

This verifies the .NET 10 and WiX prerequisites, creates a free self-signed development certificate, trusts it only on the test computer, signs every packaged binary and the MSI, and verifies the finished MSI signature. It does not create a publicly trusted installer.

The combined MSI payload is prepared automatically under `msi-payload`; manual file staging is no longer required. To trust the public test certificate for all accounts in a disposable VM, run PowerShell as Administrator and use `-DevelopmentTrustScope LocalMachine`.

To create/export only the public test certificate for another controlled VM:

```powershell
.\New-RelayDeskTestCertificate.ps1 -TrustScope CurrentUser
```

Import the generated `.cer` into that VM's Root and Trusted Publishers stores. The private key is deliberately non-exportable and remains on the build computer. Never use this development certificate for public distribution.

For an organization-signed package:

```powershell
.\build-release.ps1 -Runtime win-x64 -CertificateThumbprint YOUR_CERTIFICATE_THUMBPRINT -BuildMsi
```

The package is written under `artifacts`. `RelayDesk-Setup.exe` contains the desktop agent and watchdog. Without a certificate, the script clearly marks the output as unsuitable for automatic updates or public distribution.

You can also rebuild only the MSI from an already prepared payload. Every EXE and DLL must already have a valid signature from the same selected certificate:

```powershell
.\build-msi.ps1 -PayloadDirectory C:\RelayDesk\signed-payload -CertificateThumbprint YOUR_CERTIFICATE_THUMBPRINT
```

The MSI build refuses unsigned production output. `-AllowUnsignedTest` is restricted to isolated test VMs.

Run the clean-VM signature validation with the free development certificate path:

```powershell
.\test-windows-vm.ps1 -VmLabel windows-11 -DevelopmentSigning
```

## Install

Version 2.5.9 adds CPU-only VP8 streaming selection and active RDP-session startup. See [RDP testing](../../RDP-FIX-2.5.9.md).

Version 2.5.8 corrects installer result handling. See [setup fix and validation](../../SETUP-FIX-2.5.8.md).

For new devices, use the [single-download enrollment guide](../../EASY-INSTALL-2.5.7.md). MSI builds now produce a service-based setup EXE with all dependencies embedded. Upload that EXE and release.json once in the enrollment dialog, then share codes.

Run the generated `RelayDesk-Setup.exe`, enter the eight-character installation code from the administrator, and approve persistent access. The installer redeems the code directly over HTTPS, protects the enrollment with Windows DPAPI, and starts the tray watchdog.

To install the test MSI and enroll the signed-in Windows account in one administrator-approved operation, download that device's `relaydesk-config.json`, open PowerShell as Administrator using the same Windows account, and run:

```powershell
.\Install-RelayDeskMsi.ps1 `
  -MsiPath .\artifacts\RelayDesk-Native-2.5.9-win-x64\RelayDesk-2.5.9-win-x64.msi `
  -ConfigPath .\relaydesk-config.json `
  -DevelopmentCertificatePath .\artifacts\test-signing\RelayDesk-Development-Test.cer
```

The script validates the configuration, verifies the MSI signature, safely pauses any previous per-user watchdog installation, installs the LocalSystem service, imports the enrollment with Windows DPAPI for the signed-in account, configures Windows service recovery, starts the service, and checks that both service and enrollment are healthy. Only after those checks succeed does it remove the old binaries and startup entry; a failed upgrade restores the previous watchdog automatically. The protected enrollment is preserved. After this one install approval, normal boots and reconnects do not request administrator approval again. The desktop worker is started only inside the active signed-in Windows session; it does not bypass the Windows sign-in screen or UAC secure desktop.

The current MSI enrollment is intentionally single-Windows-account. Run the enrollment step separately for another Windows account. A future service-brokered machine enrollment must undergo ACL and secret-isolation review before replacing this safer account-scoped design.

For controlled manual testing, put `relaydesk-config.json` beside the extracted payload and run:

```powershell
powershell -ExecutionPolicy Bypass -File .\install-native-agent.ps1 -ConfigPath .\relaydesk-config.json
```

The installer asks for confirmation, imports the enrollment into a DPAPI-protected file, installs the visible tray application for the current user, creates a normal `HKCU` startup entry, and registers a clean uninstall entry. It does not install a hidden remote-control service, driver, or `UIAccess` bypass.

## Secure update publication

Automatic rollout is disabled by default. Apply D1 migration `0014_native_update_rollout.sql`, deploy the Worker, then publish the signed full setup and matching `release.json` from the enrollment dialog. In **Automation → Staged automatic updates**, assign at least one device to **Canary**, enable rollout at 0%, and increase the general percentage only after the canary reports healthy.

The LocalSystem service installs without another UAC prompt only after HTTPS download, exact SHA-256 verification, Windows Authenticode chain validation, and signer-thumbprint verification. The previous published release is retained for rollback. Development-signed packages remain controlled-test builds and do not become publicly trusted.

## Remaining production gates

- compile and smoke-test the one-file installer on clean Windows 10/11 virtual machines
- organization-owned EV/OV Authenticode certificate and reputation-building release process
- clean-VM validation of staged update, forced failure, rollback, and auto-pause behavior
- clean-VM verification of the native WGC → H.264 → Cloudflare SFU path, including TURN/UDP, TURN/TCP, and TURN/TLS
- maintained libwebrtc ownership plan before retiring the archived transitional WebRTC bridge
- endpoint-security review and independent penetration testing

The existing background Node/Electron agent remains the default live customer installer until the native executable is built on Windows, signed by the organization, smoke-tested, and published with the four update values above.
