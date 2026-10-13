# Privacy and local input — Native Agent 2.5.6

Dashboard 2.0.1 allows privacy and local-input pause together, in either order.
Each switch can be disabled independently. Closing the viewer retains the existing
two-command release and server lease-expiry cleanup.

Native changes:
- Replaced thread-affine BlockInput calls with physical-input filtering on a
  dedicated Windows message-loop thread. Injected remote input passes through.
- Local physical Escape releases input and closes privacy overlays.
- The privacy overlay does not activate or intercept remote mouse clicks and
  requests exclusion from capture. Affinity failures are reported, not ignored.
- Removed the native mutual-exclusion check and fixed a timer/re-enable race.
- Existing installation preauthorization, authenticated controller permissions,
  and bounded automatic release remain (input 30 seconds, privacy 300 seconds).
  Secure desktops and Windows elevation boundaries are not bypassed.

## Install and validate on Windows

Use this complete source, not an older extracted folder:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1
```

Install the generated `RelayDesk-2.5.6-win-x64.msi` using the existing controlled-test
signing workflow. Keep enrollment/configuration; do not delete the device or its
configuration. Confirm the dashboard reports 2.5.6, then refresh the viewer.
The deployed dashboard does not update an installed Windows executable by itself.
Legacy Node agents are not changed by this release; use the native MSI for this fix.

1. Enable privacy, then block input. Test remote movement, click, drag, scroll,
   text, and keyboard shortcuts while a person at the PC tests physical input.
2. Turn either option Off: the other must stay On. Repeat in the reverse order.
3. Press physical Escape: the display and physical input must both recover.
   A remote Escape must still reach the remote application normally.
4. Test timeout, viewer Stop/Back/close, network loss, and agent exit. With network
   loss, local timers provide bounded recovery even if release commands cannot arrive.
5. Repeat with DXGI and WGC, multiple displays, and Windows 10/11. Verify the local
   privacy overlay is absent from the transmitted picture and clicks reach the app.
6. Test standard and elevated target windows separately; session privilege boundaries
   remain Windows-enforced. This change does not grant a standard process elevation.

Automated checks exercise both toggle orders, independent Off, command failure,
viewer closing during an enable command, and release commands. Native Windows
compilation, physical-input filtering, and GPU capture behavior require the above
real Windows tests; they cannot be validated in the Linux build environment.

Implementation references: Microsoft Learn `BlockInput`, `LowLevelKeyboardProc`,
`LowLevelMouseProc`, and `SetWindowDisplayAffinity`.
