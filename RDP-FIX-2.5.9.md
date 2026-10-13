# CPU-only and RDP support — 2.5.9

The supplied 2.5.8 log reports no hardware H.264 encoder. The readiness gate
required one and rejected streaming before WebRTC could start. An idle-state
message then replaced that reason with “Native Auto HD ready”. The service
also selected only the physical console, missing the user's active RDP session.

Changes:
- Capture availability no longer requires a hardware encoder.
- Machines without a reported hardware H.264 encoder request software VP8 over
  the existing WebRTC/SFU/TURN transport. H.264 remains preferred on machines
  with a hardware encoder. Capability enumeration does not prove which encoder
  is negotiated at runtime.
- Diagnostic messages preserve capture availability and report the preferred
  codec. This is not a JPEG fallback or a guarantee of 30–60 FPS on a CPU-only VM.
- The service enumerates active Windows desktop sessions, including RDP, and
  supervises the existing per-user worker there. Session 0, disconnected, and
  invalid sessions are excluded. Each worker still requires its own account's
  protected enrollment. Windows login and elevation boundaries remain intact.

## Upgrade this enrolled PC

Build on the Windows build PC:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1
```

On the affected PC, use the same Windows account as its current enrollment.
Copy the release's `Install-RelayDeskMsi.ps1`, MSI, and public test certificate,
then run the helper as Administrator without ConfigPath. Example from the source:

```powershell
.\Install-RelayDeskMsi.ps1 `
  -MsiPath .\artifacts\RelayDesk-Native-2.5.9-win-x64\RelayDesk-2.5.9-win-x64.msi `
  -DevelopmentCertificatePath .\artifacts\test-signing\RelayDesk-Development-Test.cer
```

Keep the existing device and enrollment. To offer 2.5.9 to new devices, upload
the new `RelayDesk-Setup.exe` and matching `release.json` in the dashboard.

## Verify on the affected RDP PC

1. Keep the RDP desktop active during this initial test. Confirm the service
   starts the agent without manually launching the desktop EXE.
2. Confirm agent version 2.5.9, open the remote viewer, and check the native log
   for the VP8 selection and the subsequent capture/transport outcome.
3. Test screen movement, remote input, reconnect, and sign-out/sign-in.
4. Record the actual resolution/FPS and CPU load; software throughput depends
   on available CPU. A VM still needs a working capturable display/driver.
5. Test RDP disconnect separately. This change does not provide a virtual display,
   a Windows-login bypass, or guaranteed capture from a disconnected RDP desktop.
   Concurrent sessions for the same Windows account are not validated.

Web/source checks pass in Linux. Policy regression cases for CPU codec selection
and active-session filtering run during the Windows build. Native compilation,
real RDP capture, CPU encoding, and device playback cannot be verified here.
