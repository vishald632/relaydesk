param(
  [ValidateSet("win-x64")]
  [string]$Runtime = "win-x64",
  [string]$CertificateThumbprint = "",
  [switch]$DevelopmentSigning,
  [ValidateSet("CurrentUser", "LocalMachine")]
  [string]$DevelopmentTrustScope = "CurrentUser",
  [switch]$BuildMsi,
  [string]$ServerUrl = "https://support.printnexas.com",
  [string]$OutputDirectory = "$PSScriptRoot\artifacts",
  [string]$BaselineMsiPath = ""
)

$ErrorActionPreference = "Stop"
. "$PSScriptRoot\PackagingTools.ps1"
& "$PSScriptRoot\Test-Packaging.ps1"
$projectProperties = [xml](Get-Content -LiteralPath (Join-Path $PSScriptRoot "Directory.Build.props") -Raw)
$version = [string]$projectProperties.Project.PropertyGroup.Version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'The native agent must have a valid release version in Directory.Build.props.' }
$releaseRoot = [IO.Path]::GetFullPath((Join-Path $OutputDirectory "RelayDesk-Native-$version-$Runtime"))
$payloadOutput = Join-Path $releaseRoot "payload"
$serviceOutput = Join-Path $releaseRoot "service"
$watchdogOutput = Join-Path $releaseRoot "watchdog"
$viewerOutput = Join-Path $releaseRoot "viewer"
$msiPayloadOutput = Join-Path $releaseRoot "msi-payload"
$setupOutput = Join-Path $releaseRoot "setup-build"
$setupPayloadPath = Join-Path $PSScriptRoot "RelayDesk.Setup\payload.zip"

if ($DevelopmentSigning -and -not [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
  throw "Choose either -DevelopmentSigning or -CertificateThumbprint, not both."
}

$signingProfile = "unsigned"
if ($DevelopmentSigning) {
  $testCertificate = & "$PSScriptRoot\New-RelayDeskTestCertificate.ps1" -TrustScope $DevelopmentTrustScope
  $CertificateThumbprint = $testCertificate.Thumbprint
  $signingProfile = "development"
} elseif (-not [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
  $signingProfile = "user-supplied"
}

$productionGateNames = @(
  "windowsGraphicsCapture",
  "hardwareH264Encoding",
  "signedMsi",
  "windows10Vm",
  "windows11Vm",
  "durableObjectBinding",
  "nativeRealtimeTransport"
)
$releaseGates = Get-Content "$PSScriptRoot\release-gates.json" -Raw | ConvertFrom-Json
$allProductionGatesPassed = ($productionGateNames | Where-Object { -not $releaseGates.$_ }).Count -eq 0

if ($signingProfile -eq 'user-supplied' -and $BuildMsi -and $allProductionGatesPassed -and !$env:RELAYDESK_TIMESTAMP_SERVER) {
  throw 'Set RELAYDESK_TIMESTAMP_SERVER to the timestamp service supplied by your signing provider.'
}

if (-not (Get-Command dotnet.exe -ErrorAction SilentlyContinue)) {
  throw "The .NET 10 SDK is required to build RelayDesk Native Agent."
}

& dotnet.exe run --project "$PSScriptRoot\RelayDesk.Agent.PolicyTests\RelayDesk.Agent.PolicyTests.csproj" --configuration Release
if ($LASTEXITCODE -ne 0) { throw "Native publisher policy regression tests failed. Release packaging stopped." }

Remove-Item $releaseRoot -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item $setupPayloadPath -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $payloadOutput -Force | Out-Null
New-Item -ItemType Directory -Path $serviceOutput -Force | Out-Null
New-Item -ItemType Directory -Path $watchdogOutput -Force | Out-Null
New-Item -ItemType Directory -Path $viewerOutput -Force | Out-Null
New-Item -ItemType Directory -Path $msiPayloadOutput -Force | Out-Null
New-Item -ItemType Directory -Path $setupOutput -Force | Out-Null

$publishOptions = @(
  "-c", "Release",
  "-r", $Runtime,
  "--self-contained", "true",
  "-p:PublishSingleFile=true",
  "-p:IncludeNativeLibrariesForSelfExtract=true",
  "-p:PublishDocumentationFile=false",
  "-p:DebugType=None",
  "-p:DebugSymbols=false"
)

# Each app uses a loose private runtime. Merge identical dependencies once; keep setup/viewer standalone.
$sharedPublishOptions = @( $publishOptions | Where-Object { $_ -notmatch "PublishSingleFile|IncludeNativeLibrariesForSelfExtract" } ) + @("-p:PublishSingleFile=false", "-p:PublishTrimmed=false", "-p:PublishReadyToRun=false")
& dotnet.exe publish "$PSScriptRoot\RelayDesk.Agent.Desktop\RelayDesk.Agent.Desktop.csproj" @sharedPublishOptions "-p:RelayDeskServerUrl=$ServerUrl" -o $payloadOutput
if ($LASTEXITCODE -ne 0) { throw "Desktop agent publishing failed." }
& dotnet.exe publish "$PSScriptRoot\RelayDesk.Host.Viewer\RelayDesk.Host.Viewer.csproj" @publishOptions -o $viewerOutput
if ($LASTEXITCODE -ne 0) { throw "Native Host Viewer publishing failed." }
& dotnet.exe publish "$PSScriptRoot\RelayDesk.Agent.Watchdog\RelayDesk.Agent.Watchdog.csproj" @sharedPublishOptions -o $watchdogOutput
if ($LASTEXITCODE -ne 0) { throw "Agent watchdog publishing failed." }
& dotnet.exe publish "$PSScriptRoot\RelayDesk.Agent.Service\RelayDesk.Agent.Service.csproj" @sharedPublishOptions -o $serviceOutput
if ($LASTEXITCODE -ne 0) { throw "Service publishing failed." }

# Microsoft.MixedReality.WebRTC 2.0.2 does not reliably copy its native
# mrwebrtc.dll into a single-file publish directory. The managed assembly can
# therefore load successfully while the first PeerConnection call fails with
# DllNotFoundException. Locate the x64 native asset in the restored NuGet
# package and place it beside the desktop executable explicitly.
$nugetPackages = if (-not [string]::IsNullOrWhiteSpace($env:NUGET_PACKAGES)) {
  $env:NUGET_PACKAGES
} else {
  Join-Path ([Environment]::GetFolderPath("UserProfile")) ".nuget\packages"
}
$webRtcPackage = Join-Path $nugetPackages "microsoft.mixedreality.webrtc\2.0.2"
$webRtcDll = Get-ChildItem $webRtcPackage -Recurse -File -Filter "mrwebrtc.dll" -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match "x64" -and $_.FullName -notmatch "x86" } |
  Select-Object -First 1
if (-not $webRtcDll) {
  throw "The x64 mrwebrtc.dll native dependency was not found under $webRtcPackage. Run dotnet restore and rebuild."
}
Copy-Item $webRtcDll.FullName (Join-Path $payloadOutput "mrwebrtc.dll") -Force
Write-Host "Included native WebRTC runtime: $($webRtcDll.FullName)"

Copy-Item "$PSScriptRoot\Install-RelayDeskMsi.ps1" $payloadOutput
$packaging = Merge-RelayDeskPayloads -Sources @($payloadOutput, $serviceOutput, $watchdogOutput) -Destination $msiPayloadOutput
Assert-RelayDeskSharedPayload -Directory $msiPayloadOutput

if (-not [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
  $certificate = Get-ChildItem "Cert:\CurrentUser\My\$CertificateThumbprint" -ErrorAction SilentlyContinue
  if (-not $certificate) { $certificate = Get-ChildItem "Cert:\LocalMachine\My\$CertificateThumbprint" -ErrorAction SilentlyContinue }
  if (-not $certificate) { throw "The requested Authenticode certificate was not found." }
  $signingFiles = @(Get-ChildItem $msiPayloadOutput,$viewerOutput -Recurse -File -Include *.exe,*.dll)
  foreach ($signingFile in $signingFiles) {
    Set-RelayDeskAuthenticodeSignature -FilePath $signingFile.FullName -Certificate $certificate | Out-Null
  }
} else {
  Write-Warning "This package is unsigned. Secure automatic updates will reject it; use only for controlled testing."
}

$bootstrapPayload = $msiPayloadOutput
if ($BuildMsi) {
  if ([string]::IsNullOrWhiteSpace($CertificateThumbprint)) { throw "MSI setup requires a signing certificate." }
  $msiOutput = Join-Path $releaseRoot "RelayDesk-$version-$Runtime.msi"
  & "$PSScriptRoot\build-msi.ps1" -PayloadDirectory $msiPayloadOutput -CertificateThumbprint $CertificateThumbprint -OutputPath $msiOutput
  if ($LASTEXITCODE -ne 0) { throw "MSI build failed." }
  $bootstrapPayload = Join-Path $releaseRoot "bootstrap-payload"
  New-Item -ItemType Directory -Path $bootstrapPayload -Force | Out-Null
  Copy-Item $msiOutput (Join-Path $bootstrapPayload "RelayDesk.msi")
  Copy-Item "$PSScriptRoot\Install-RelayDeskMsi.ps1" $bootstrapPayload
  if ($DevelopmentSigning) {
    Export-Certificate -Cert $certificate -FilePath (Join-Path $bootstrapPayload "RelayDesk-Development-Test.cer") | Out-Null
  }
}

try {
  Compress-Archive -Path "$bootstrapPayload\*" -DestinationPath $setupPayloadPath -CompressionLevel Optimal -Force
  # Compress the setup's managed single-file bundle. The already compressed MSI
  # remains embedded for a complete offline install; no runtime download is added.
  & dotnet.exe publish "$PSScriptRoot\RelayDesk.Setup\RelayDesk.Setup.csproj" @publishOptions "-p:EnableCompressionInSingleFile=true" "-p:RelayDeskServerUrl=$ServerUrl" "-p:RelayDeskMsiSetup=$($BuildMsi.IsPresent.ToString().ToLowerInvariant())" "-p:RelayDeskSigningProfile=$signingProfile" -o $setupOutput
  if ($LASTEXITCODE -ne 0) { throw "One-file setup publishing failed." }
  $setupExecutable = Join-Path $setupOutput "RelayDesk.Setup.exe"
  if (-not (Test-Path $setupExecutable)) { throw "The one-file setup executable was not produced." }
  if (-not [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
    Set-RelayDeskAuthenticodeSignature -FilePath $setupExecutable -Certificate $certificate | Out-Null
  }
  Copy-Item $setupExecutable (Join-Path $releaseRoot "RelayDesk-Setup.exe") -Force
} finally {
  Remove-Item $setupPayloadPath -Force -ErrorAction SilentlyContinue
}

Copy-Item "$PSScriptRoot\install-native-agent.ps1" (Join-Path $releaseRoot "install-native-agent.ps1") -Force
Copy-Item "$PSScriptRoot\Install-RelayDeskMsi.ps1" (Join-Path $releaseRoot "Install-RelayDeskMsi.ps1") -Force
Copy-Item "$PSScriptRoot\README.md" (Join-Path $releaseRoot "README.md") -Force
Copy-Item "$PSScriptRoot\Install-HostViewer.ps1" (Join-Path $viewerOutput "Install-HostViewer.ps1") -Force
$viewerArchive = Join-Path $releaseRoot "RelayDesk-Technician-Viewer-$version-$Runtime.zip"
Compress-Archive -Path "$viewerOutput\*" -DestinationPath $viewerArchive -CompressionLevel Optimal
$setupHash = (Get-FileHash (Join-Path $releaseRoot "RelayDesk-Setup.exe") -Algorithm SHA256).Hash.ToLowerInvariant()
$publisherThumbprint = $null
if (-not [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
  $publisherThumbprint = $CertificateThumbprint.Replace(" ", "").ToUpperInvariant()
}
$releaseMetadata = [ordered]@{
  version = $version
  packaging = "shared-private-runtime-v1"
  includesHostViewer = $false
  technicianViewer = [ordered]@{ file = Split-Path $viewerArchive -Leaf; sha256 = (Get-FileHash $viewerArchive -Algorithm SHA256).Hash.ToLowerInvariant(); size = (Get-Item $viewerArchive).Length }
  installerFormat = $(if ($BuildMsi) { "native-msi-setup-v1" } else { "per-user-setup-v1" })
  runtime = $Runtime
  serverUrl = $ServerUrl
  sha256 = $setupHash
  signed = -not [string]::IsNullOrWhiteSpace($CertificateThumbprint)
  signingProfile = $signingProfile
  qualificationGates = $releaseGates
  productionEligible = $signingProfile -eq "user-supplied" -and $BuildMsi -and $allProductionGatesPassed
  publisherThumbprint = $publisherThumbprint
  builtAt = (Get-Date).ToUniversalTime().ToString("O")
}

if ($BuildMsi) {
  $releaseMetadata["msi"] = [ordered]@{
    file = Split-Path $msiOutput -Leaf
    sha256 = (Get-FileHash $msiOutput -Algorithm SHA256).Hash.ToLowerInvariant()
    signed = $true
    size = (Get-Item $msiOutput).Length
    standaloneEnrollment = $true
  }
} else {
  $releaseMetadata["msi"] = $null
}
if ($BuildMsi) {
  $bootstrapUri = [Uri]$ServerUrl
  if ($bootstrapUri.Scheme -ne "https" -or $bootstrapUri.AbsolutePath -ne "/" -or $bootstrapUri.Query -or $bootstrapUri.Fragment -or $bootstrapUri.UserInfo) { throw "Bootstrap requires an HTTPS server origin without a path or credentials." }
  $bootstrapExe = Join-Path $releaseRoot "RelayDesk-Bootstrap.exe"
  $bootstrapSource = Join-Path $setupOutput "Bootstrap.cs"
  $sourceText = [IO.File]::ReadAllText((Join-Path $PSScriptRoot "RelayDesk.Bootstrap\Bootstrap.cs"))
  $sourceText = $sourceText.Replace("__SERVER__", $bootstrapUri.GetLeftPart([UriPartial]::Authority)).Replace("__HASH__", $setupHash).Replace("__PUBLISHER__", $publisherThumbprint)
  [IO.File]::WriteAllText($bootstrapSource, $sourceText)
  $framework = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319"
  $compiler = Join-Path $framework "csc.exe"
  if (-not (Test-Path $compiler)) { throw "The Windows .NET Framework C# compiler is required for the small bootstrap." }
  & $compiler /nologo /target:winexe /platform:x64 /optimize+ "/out:$bootstrapExe" "/win32manifest:$PSScriptRoot\RelayDesk.Setup\app.manifest" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Net.Http.dll /r:System.Web.Extensions.dll $bootstrapSource
  if ($LASTEXITCODE -ne 0) { throw "Small bootstrap compilation failed." }
  Set-RelayDeskAuthenticodeSignature -FilePath $bootstrapExe -Certificate $certificate | Out-Null
  $releaseMetadata["bootstrap"] = [ordered]@{ file = "RelayDesk-Bootstrap.exe"; sha256 = (Get-FileHash $bootstrapExe -Algorithm SHA256).Hash.ToLowerInvariant(); size = (Get-Item $bootstrapExe).Length; requires = ".NET Framework 4.8 on Windows 10/11" }
}
$packaging["installedPayloadBytes"] = (Get-ChildItem -LiteralPath $msiPayloadOutput -Recurse -File | Measure-Object Length -Sum).Sum
$packaging["format"] = "shared-private-runtime-v1"
$packaging["setupBytes"] = (Get-Item (Join-Path $releaseRoot "RelayDesk-Setup.exe")).Length
$packaging["msiBytes"] = if ($BuildMsi) { (Get-Item $msiOutput).Length } else { $null }
$packaging["setupManagedBundleCompressed"] = $true
$packaging["targetInstallerBytes"] = 30MB
$packaging["setupWithinTarget"] = $packaging.setupBytes -le $packaging.targetInstallerBytes
$packaging["msiWithinTarget"] = $BuildMsi -and $packaging.msiBytes -le $packaging.targetInstallerBytes
$packaging["largestInstalledFiles"] = @(Get-ChildItem -LiteralPath $msiPayloadOutput -Recurse -File |
  Sort-Object Length -Descending | Select-Object -First 20 |
  ForEach-Object { [ordered]@{ file = $_.FullName.Substring($msiPayloadOutput.Length + 1).Replace('\', '/'); bytes = $_.Length } })
$packaging["technicianViewerBytes"] = (Get-Item $viewerArchive).Length
$packaging["includesHostViewer"] = $false
if ($BuildMsi -and -not [string]::IsNullOrWhiteSpace($BaselineMsiPath)) {
  $baseline = Get-Item -LiteralPath $BaselineMsiPath
  if ($baseline.Length -le 0) { throw "Baseline MSI is empty." }
  $packaging["baselineMsiBytes"] = $baseline.Length
  $packaging["msiBytesSaved"] = $baseline.Length - $packaging.msiBytes
  $packaging["msiReductionPercent"] = [Math]::Round(100 * (1 - $packaging.msiBytes / $baseline.Length), 2)
}
$packaging | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $releaseRoot "packaging-report.json") -Encoding UTF8
Write-Host ("Shared dependency deduplication removed {0:N2} MiB before compression." -f ($packaging.duplicateBytesRemoved / 1MB))
if ($BuildMsi) { Write-Host ("Final MSI: {0:N2} MiB" -f ($packaging.msiBytes / 1MB)) }
Write-Host ("Full offline setup: {0:N2} MiB; 30 MiB target met: {1}" -f ($packaging.setupBytes / 1MB), $packaging.setupWithinTarget)
if (-not $packaging.setupWithinTarget) { Write-Warning "The complete offline setup is above 30 MiB. See packaging-report.json for the 20 largest installed files; do not advertise it as a 30 MiB installer." }

$manifest = @(Get-ChildItem -LiteralPath $msiPayloadOutput -Recurse -File | Sort-Object FullName | ForEach-Object {
  [ordered]@{ path = $_.FullName.Substring($msiPayloadOutput.Length + 1).Replace('\', '/'); size = $_.Length; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
})
$manifest | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $releaseRoot "payload-manifest.json") -Encoding UTF8
Copy-Item "$PSScriptRoot\Test-InstalledPackage.ps1" (Join-Path $releaseRoot "Test-InstalledPackage.ps1") -Force
$releaseMetadata | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $releaseRoot "release.json") -Encoding UTF8

$archive = "$releaseRoot.zip"
Remove-Item $archive -Force -ErrorAction SilentlyContinue
# Distribution ZIP excludes intermediate publish trees and duplicate MSI payloads.
$distribution = Join-Path $releaseRoot "distribution"
New-Item -ItemType Directory -Path $distribution -Force | Out-Null
foreach ($name in @("RelayDesk-Setup.exe", "release.json", "packaging-report.json", "payload-manifest.json", "Test-InstalledPackage.ps1", "README.md")) {
  Copy-Item -LiteralPath (Join-Path $releaseRoot $name) -Destination $distribution -Force
}
Copy-Item -LiteralPath $viewerArchive -Destination $distribution -Force
if ($BuildMsi) {
  Copy-Item -LiteralPath $msiOutput -Destination $distribution -Force
  Copy-Item -LiteralPath $bootstrapExe -Destination $distribution -Force
  Copy-Item "$PSScriptRoot\Install-RelayDeskMsi.ps1" -Destination $distribution -Force
  if ($DevelopmentSigning) { Copy-Item "$PSScriptRoot\artifacts\test-signing\RelayDesk-Development-Test.cer" -Destination $distribution -Force }
}
Compress-Archive -Path "$distribution\*" -DestinationPath $archive -CompressionLevel Optimal
Write-Host "RelayDesk Native Agent package created: $archive"
Write-Host "One-file installer: $(Join-Path $releaseRoot "RelayDesk-Setup.exe")"
if ($BuildMsi) { Write-Host "MSI installer: $msiOutput" }
Write-Host "SHA-256: $setupHash"
