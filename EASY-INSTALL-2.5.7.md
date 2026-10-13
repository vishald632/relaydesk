# New-device enrollment — RelayDesk 2.5.7

## Prepare once on the Windows build PC

Extract this source into a new folder. Open PowerShell as Administrator using
your normal Windows account. The build PC needs the .NET 10 SDK and WiX.

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1
```

In the dashboard, open **Enroll device → Publish Windows installer**. Select
these two files from `agent\windows-native\artifacts\RelayDesk-Native-2.5.7-win-x64`:

- `RelayDesk-Setup.exe`
- `release.json`

Click **Upload and publish installer**. Wait for **Windows installer ready**.
The upload checks that the EXE matches the release manifest, uses bounded chunks,
retries interrupted chunk requests, and activates only a completed upload.
Only an administrator can publish. Previous active downloads are not overwritten.

This is a test-signed package. The setup consent explains that it installs a
development certificate into this test computer's trust stores. Windows may
show additional reputation warnings. Public distribution needs a properly
trusted production signing solution and Windows validation.

## Each new Windows 10/11 x64 device

1. In Enroll device, enter the computer name and create an installation code.
2. Share **Copy link**, or share the code and your site's `/install` page.
3. On the new computer, open the link, approve persistent access, and download.
4. Open `RelayDesk-Setup-XXXXXXXX.exe`, approve Windows elevation, and confirm
   installation. The filename fills the code automatically; if renamed, enter
   the shared code manually.
5. Setup extracts its bundled MSI, runtime dependencies, native media library,
   install helper, and test certificate if applicable. It installs the service,
   protects enrollment for the signed-in account, and starts RelayDesk.
6. Confirm the new device is online and reports 2.5.7 before testing remote access.

There is no build, SDK, WiX, separate configuration download, or PowerShell command
on the new device. The computer needs internet for enrollment and remote support.
Use the intended Windows account for enrollment; this does not grant access to
other Windows accounts or bypass the Windows sign-in/secure desktop.

Downloading does not consume a code. It expires after 20 minutes or is consumed
once by setup's enrollment request. If installation fails, retry in the same setup
window: it retains the redeemed configuration in memory. Closing that window
before enrollment is saved may require a new code. Never share configuration secrets.

## Validation and limits

Automated tests cover role checks, wrong-server rejection, chunk bounds, incomplete
uploads, manifest mismatch, immutable published parts, byte-exact downloads, and
download retries without consuming an invitation. They do not verify Authenticode
on the server; Windows verifies MSI trust during installation.

The Linux development environment cannot build or execute the Windows package.
A Windows build and one fresh-device installation are still required. No setup
binary is fabricated or published automatically from these source files. Until
an administrator uploads the Windows build, the page explains that setup is not
ready and leaves codes unused. Prior uploaded chunks are retained in R2; cleanup
of superseded/abandoned uploads is a separate operational task.
