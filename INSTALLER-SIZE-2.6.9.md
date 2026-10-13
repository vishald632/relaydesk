# RelayDesk installer size review (2.6.9)

The complete Windows agent includes its own .NET 10 Windows Desktop runtime and a native WebRTC library. The prior measured MSI was about 46 MiB and the prior setup EXE about 181 MiB. The 25 KB network launcher downloads that full package before it installs. Its small initial size does not reduce the total bytes transferred.

The build now compresses the managed assemblies embedded in the **full setup EXE** and writes its actual size, MSI size, whether each meets the 30 MiB target, and its 20 largest installed files to `packaging-report.json`. It retains the private runtime and the complete signed MSI, so an offline installer needs no runtime download. The build warns if the setup is still over 30 MiB. These results cannot be measured or certified in this Linux workspace; build on Windows and read the report before distributing anything.

In Administrator PowerShell, from the source root:

```powershell
cd agent\windows-native
.\Build-RelayDeskTestMsi.ps1 -ServerUrl "https://support.printnexas.com"
$report = Get-Content '.\artifacts\RelayDesk-Native-2.6.9-win-x64\packaging-report.json' -Raw | ConvertFrom-Json
$report | Select-Object setupBytes, msiBytes, targetInstallerBytes, setupWithinTarget, msiWithinTarget
$report.largestInstalledFiles | Select-Object -First 20
```

Run the EXE on a clean Windows 10 and Windows 11 test PC, then verify automatic enrollment, desktop video, service recovery after restart, and uninstall before publishing it. .NET single-file compression can increase setup launch time; compare that too.

If the size remains above target, the current self-contained agent architecture may require substantial native rewrites to make a complete offline 14–30 MiB package. A file that later downloads .NET or WebRTC would only move those bytes to the installation phase. Do not describe such a file as a complete 30 MiB installer.
