param(
  [ValidateSet("win-x64")]
  [string]$Runtime = "win-x64",
  [string]$ServerUrl = "https://support.printnexas.com",
  [string]$BaselineMsiPath = ""
)

$ErrorActionPreference = "Stop"

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw "The RelayDesk MSI must be built on Windows 10 or Windows 11."
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Open PowerShell as Administrator and run this script again. Local-machine test-certificate trust requires elevation."
}

$dotnet = Get-Command dotnet.exe -ErrorAction SilentlyContinue
if (-not $dotnet) {
  throw "The .NET 10 SDK is not installed. Install the .NET 10 SDK, reopen PowerShell, and run this script again."
}
$sdkVersion = (& dotnet.exe --version).Trim()
if (-not $sdkVersion.StartsWith("10.")) {
  throw "RelayDesk requires the .NET 10 SDK. Detected SDK: $sdkVersion"
}
if (-not (Get-Command wix.exe -ErrorAction SilentlyContinue)) {
  throw "WiX Toolset v4 or later is not installed. Install the official WiX .NET tool, reopen PowerShell, and run this script again."
}

$props = [xml](Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Directory.Build.props') -Raw)
$agentVersion = [string]$props.Project.PropertyGroup.Version
if ($agentVersion -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid agent version.' }
Write-Host "Building RelayDesk $agentVersion controlled-test MSI..." -ForegroundColor Cyan
& "$PSScriptRoot\build-release.ps1" `
  -Runtime $Runtime `
  -BaselineMsiPath $BaselineMsiPath `
  -ServerUrl $ServerUrl `
  -DevelopmentSigning `
  -DevelopmentTrustScope LocalMachine `
  -BuildMsi
if ($LASTEXITCODE -ne 0) { throw "RelayDesk MSI build failed." }

$releaseRoot = Join-Path $PSScriptRoot "artifacts\RelayDesk-Native-$agentVersion-$Runtime"
$msi = Join-Path $releaseRoot "RelayDesk-$agentVersion-$Runtime.msi"
$certificate = Join-Path $PSScriptRoot "artifacts\test-signing\RelayDesk-Development-Test.cer"
if (-not (Test-Path $msi)) { throw "The MSI build completed without producing $msi" }
if (-not (Test-Path $certificate)) { throw "The test certificate was not exported." }

$signature = Get-AuthenticodeSignature -FilePath $msi
if ($signature.Status -ne "Valid") { throw "The generated MSI signature is not valid: $($signature.StatusMessage)" }

Write-Host "MSI ready: $msi" -ForegroundColor Green
Write-Host "Test certificate: $certificate"
Write-Host "SHA-256: $((Get-FileHash $msi -Algorithm SHA256).Hash.ToLowerInvariant())"
Write-Warning "This self-signed build is for your controlled Windows testing only. It is not suitable for public distribution."

Write-Host "New-device setup: $(Join-Path $releaseRoot 'RelayDesk-Setup.exe')" -ForegroundColor Green
Write-Host "Release information: $(Join-Path $releaseRoot 'release.json')"
Write-Warning "Controlled tests only. Do not publish this package to customer devices."

Write-Host "Size report: $(Join-Path $releaseRoot 'packaging-report.json')"
Write-Host "Optional technician viewer: $(Join-Path $releaseRoot "RelayDesk-Technician-Viewer-$agentVersion-win-x64.zip")"
