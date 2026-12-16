# Offline MSI and desktop viewer — 2.5.35 / Agent 2.6.15

Desktop Connect now opens a separate viewer window, including on narrow or touch
Windows PCs. If the browser blocks it, the dashboard remains open and explains
how to allow popups. No remote session is prepared on a blocked desktop launch.
Android, iPhone and iPad retain same-tab mobile viewing.

New downloads prefer a matching standalone MSI after it is published. Until a
matching MSI is published, they use the complete existing EXE, never the tiny
bootstrap downloader. The existing signed EXE automatic-update path is retained.
MSIs have their own upload pointer and validated compound-file header; an EXE
is not renamed as an MSI. MSI uploads must use the matching release metadata,
including standalone enrollment, size and hash. Stale MSI/full combinations are
not offered. Existing publication qualification restrictions remain.

The MSI contains the agent, native screen/WebRTC library, shared private .NET
runtime and enrollment helper. Its Finish screen offers Connect this computer;
the same action is available in the Start menu. The installed helper asks for
the eight-character code and explicit persistent-access consent. It redeems the
code on the embedded HTTPS company server, saves DPAPI configuration, then uses
the installed provisioning script without invoking MSI installation again or
downloading another payload. Windows may request separate administrator approval
for MSI installation and machine enrollment. Existing protected enrollment can
be finished without redeeming another code. Configuration failure after redemption
can be retried; device identity is preserved. No plain-text config is bundled.

The payload is compressed and shared dependencies are included only once. A
self-contained MSI cannot match a tiny downloader's size. Build output includes
actual MSI MiB and packaging-report.json; do not promise an unmeasured size.
No capture/input codec or runtime dependency is removed to shrink the package.

## Build and publish

Use the existing Windows release process with a trusted signing certificate:

    ./agent/windows-native/build-release.ps1 -BuildMsi -CertificateThumbprint YOUR_SIGNER -ServerUrl https://support.printnexas.com

Production eligibility still requires the existing release gates; controlled-test
CI signatures do not qualify as production trust. For an isolated test build,
use -DevelopmentSigning; its test certificate must be trusted explicitly on the
test VM before enrollment validates installed signatures. Do not distribute a CI
development certificate as a production publisher.

On the platform owner workspace, open Enroll device > Publish Windows installer.
Upload the full RelayDesk-Setup.exe and matching release.json first, then select
its .msi and use Publish offline MSI with the same release.json. MSI readiness
appears only when it matches the published full release. Existing installations
and secrets are not changed by a dashboard/source update alone.

## Required Windows review

- Build, inspect signatures, install MSI on clean Windows 10/11 x64 machines.
- With network disconnected, confirm all binaries and runtime install without
  downloading anything. Enrollment should fail clearly until network is restored.
- Finish > Connect this computer: enter a fresh code, consent and verify online,
  screen, input, scroll, clipboard and file transfer.
- Cancel enrollment: no code should be redeemed; retry via the Start menu.
- Simulate provisioning failure after redemption; retry without creating a
  duplicate device. Test reboot, uninstall and an upgrade preserving identity.
- Test desktop popup success and blocked popup; dashboard stays present. Test
  narrow/touch Windows separately from Android/iOS same-tab operation.

Automated build success is not proof of live Windows installation or production
certificate trust. This release must not replace the active installer until
these installation checks pass.
