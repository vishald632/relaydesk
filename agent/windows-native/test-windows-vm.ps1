param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("windows-10", "windows-11")]
  [string]$VmLabel,
  [string]$CertificateThumbprint = "",
  [switch]$DevelopmentSigning,
  [string]$OutputPath = "$PSScriptRoot\artifacts\$VmLabel-test-result.json"
)

$ErrorActionPreference = "Stop"
$os = Get-CimInstance Win32_OperatingSystem
$expectedCaption = if ($VmLabel -eq "windows-10") { "Windows 10" } else { "Windows 11" }
if ($os.Caption -notlike "*$expectedCaption*") { throw "This test must run on a clean $expectedCaption VM." }
if ($DevelopmentSigning -and -not [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
  throw "Choose either -DevelopmentSigning or -CertificateThumbprint, not both."
}
if (-not $DevelopmentSigning -and [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
  throw "A signed VM test requires -DevelopmentSigning or -CertificateThumbprint."
}

$buildArguments = @{ Runtime = "win-x64" }
if ($DevelopmentSigning) {
  $buildArguments["DevelopmentSigning"] = $true
} else {
  $buildArguments["CertificateThumbprint"] = $CertificateThumbprint
}
& "$PSScriptRoot\build-release.ps1" @buildArguments -BuildMsi

$releaseRoot = "$PSScriptRoot\artifacts\RelayDesk-Native-2.6.19-win-x64"
$desktop = Get-Item "$releaseRoot\msi-payload\RelayDesk.Agent.Desktop.exe"
$nativeWebRtc = Get-Item "$releaseRoot\msi-payload\mrwebrtc.dll"
$service = Get-Item "$releaseRoot\msi-payload\RelayDesk.Agent.Service.exe"
$hostViewer = Get-Item "$releaseRoot\viewer\RelayDesk.Host.Viewer.exe"
$setup = Get-Item "$releaseRoot\RelayDesk-Setup.exe"
$msi = Get-Item "$releaseRoot\RelayDesk-2.6.19-win-x64.msi"
. "$PSScriptRoot\PackagingTools.ps1"
Assert-RelayDeskSharedPayload -Directory "$releaseRoot\msi-payload"
$result = [ordered]@{
  privateRuntimeVerified = $true
  hostViewerSeparate = -not (Test-Path "$releaseRoot\msi-payload\RelayDesk.Host.Viewer.exe")
  packagingReport = Get-Content "$releaseRoot\packaging-report.json" -Raw | ConvertFrom-Json
  vm = $VmLabel
  osCaption = $os.Caption
  osVersion = $os.Version
  architecture = $os.OSArchitecture
  desktopBuilt = $desktop.Exists
  nativeWebRtcBuilt = $nativeWebRtc.Exists
  serviceBuilt = $service.Exists
  hostViewerBuilt = $hostViewer.Exists
  setupBuilt = $setup.Exists
  msiBuilt = $msi.Exists
  desktopSignature = (Get-AuthenticodeSignature $desktop.FullName).Status.ToString()
  nativeWebRtcSignature = (Get-AuthenticodeSignature $nativeWebRtc.FullName).Status.ToString()
  serviceSignature = (Get-AuthenticodeSignature $service.FullName).Status.ToString()
  hostViewerSignature = (Get-AuthenticodeSignature $hostViewer.FullName).Status.ToString()
  setupSignature = (Get-AuthenticodeSignature $setup.FullName).Status.ToString()
  msiSignature = (Get-AuthenticodeSignature $msi.FullName).Status.ToString()
  signingProfile = if ($DevelopmentSigning) { "development" } else { "user-supplied" }
  testedAt = [DateTimeOffset]::UtcNow.ToString("O")
  validationScope = "Build and signature checks only; not a live streaming test"
  liveStreamingValidated = $false
  passed = $false
}

$result.passed = $result.desktopBuilt -and $result.nativeWebRtcBuilt -and $result.serviceBuilt -and $result.hostViewerBuilt -and $result.setupBuilt -and $result.msiBuilt -and $result.desktopSignature -eq "Valid" -and $result.nativeWebRtcSignature -eq "Valid" -and $result.serviceSignature -eq "Valid" -and $result.hostViewerSignature -eq "Valid" -and $result.setupSignature -eq "Valid" -and $result.msiSignature -eq "Valid"
New-Item -ItemType Directory -Path (Split-Path $OutputPath) -Force | Out-Null
$result | ConvertTo-Json | Set-Content -LiteralPath $OutputPath -Encoding utf8
if (-not $result.passed) { throw "VM validation failed. Review $OutputPath." }
Write-Host "VM build/signature validation passed: $OutputPath" -ForegroundColor Green
Write-Warning "This result does not prove streaming stability, hardware encoder use, or remote input. Follow STABILITY-REVIEW-2.5.5.md for live tests."
