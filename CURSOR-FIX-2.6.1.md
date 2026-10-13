# Cursor and click fix — Dashboard 2.1.1 / Agent 2.6.1

This build is saved for testing. The live dashboard and published installer have not been changed.

Changes:
- Replace the crosshair (+) browser cursor with the normal arrow.
- Replace the mobile trackpad ring with an arrow whose tip marks the click position. Respect Hidden and Browser pointer cursor options.
- Send single clicks immediately, removing the previous 260 ms double-click detection timer. Two ordinary clicks are delivered as two clicks for Windows to recognize; the explicit double-click tool remains available. Real network timing can still affect double-click recognition.
- Reduce pointer movement batching from 90 to 40 ms.
- Use mouse coordinates for a hardware mouse even on a mobile-sized viewport or when Trackpad was previously selected.
- Discard stale pending movement on drag release and use the actual release coordinates.
- Native agent polls commands every 100 ms during active native or diagnostic screen streaming. Idle polling and error backoff are unchanged. This increases active-session HTTP/database request volume and does not remove network round-trip latency.

Validation: npm run check passed, including executable immediate-click, no-duplicate, drag-coordinate and cancelled-input checks. Native source checks passed. No Windows compilation or physical iPhone/Windows timing test was performed here.

Build on Windows:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1
```

The new MSI is artifacts\RelayDesk-Native-2.6.1-win-x64\RelayDesk-2.6.1-win-x64.msi. Upgrade an enrolled computer with Install-RelayDeskMsi.ps1 and the development certificate, under the same Windows account, omitting ConfigPath to preserve enrollment. See VIEWER-UPGRADE-2.6.0.md for that workflow, substituting 2.6.1 for file paths.

Installing the MSI enables faster active command polling, but does not change the live dashboard cursor or click timer. Those browser changes require publishing dashboard 2.1.1, which has intentionally been deferred. After dashboard publication, close the old viewer and reload before testing.
