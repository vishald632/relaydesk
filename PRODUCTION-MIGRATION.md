# RelayDesk production migration

RelayDesk 1.10 introduces a compatibility-first hybrid architecture. Native Agent 2.2 adds connection supervision, adaptive fallback quality, native media capability detection, and service-supervised per-user worker startup. The existing Node/Electron media agent remains the supported live client until the native package is built, signed, and validated on Windows.

## Active in this release

- React and TypeScript fleet console at `/console`
- existing protected APIs, remote popup, security center, sessions, and audit history
- Cloudflare Worker, D1, R2, and Realtime SFU transport
- optional Durable Object signaling notification adapter with polling fallback
- .NET 10 native-agent source and authenticated service/desktop health IPC
- signed-update and rollback foundations

## Activation gates

### Durable signaling

`DeviceSignalHub` is exported and `notifySignalHub()` automatically activates when an environment provides a `SIGNAL_HUB` Durable Object namespace. ChatGPT Sites currently provisions this project with D1 and R2 only, so production continues using bounded polling. Do not remove polling until the binding is deployed and reconnect/load tests pass.

### Native Windows agent

The native agent must not replace the current installer until all of these pass:

1. Build with the .NET 10 SDK on Windows 10 and Windows 11.
2. Apply an organization-owned Authenticode certificate to every EXE and DLL.
3. Restrict the service pipe and protected secret to the expected service and interactive user identities.
4. Verify install, upgrade, rollback, reboot, multi-user logon, sleep/resume, and uninstall in clean VMs.
5. Implement and test Windows.Graphics.Capture with DXGI fallback and hardware H.264 encoding.
6. Complete an independent penetration test before enabling service-mediated remote-control commands.

## Recommended release channels

- `internal`: engineering VMs only
- `beta`: selected test devices with automatic rollback
- `stable`: signed, staged production rollout

Update manifests must include version, HTTPS download URL, SHA-256, publisher thumbprint, channel, minimum compatible version, and rollback package.

### Native Host Viewer

Native Agent 2.3 includes `RelayDesk.Host.Viewer.exe`. The MSI registers the `relaydesk://` URL protocol. A dashboard double-click on Windows creates a one-minute, one-use, device-bound launch ticket and opens the native viewer. The redeemed viewer authority lasts four hours, is restricted to that device and originating network address, and is separately audited. Mobile and non-Windows browsers retain the web viewer.
