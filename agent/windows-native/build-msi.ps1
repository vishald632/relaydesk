param(
  [Parameter(Mandatory = $true)]
  [string]$PayloadDirectory,
  [string]$CertificateThumbprint = "",
  [string]$OutputPath = "$PSScriptRoot\artifacts\RelayDesk-2.6.17-x64.msi",
  [switch]$AllowUnsignedTest
)

$ErrorActionPreference = "Stop"
. "$PSScriptRoot\PackagingTools.ps1"
Copy-Item "$PSScriptRoot\Install-RelayDeskMsi.ps1" $PayloadDirectory -Force
$required = @("RelayDesk.Agent.Desktop.exe", "RelayDesk.Agent.Watchdog.exe", "RelayDesk.Agent.Service.exe", "mrwebrtc.dll")
foreach ($name in $required) {
  if (-not (Test-Path (Join-Path $PayloadDirectory $name))) { throw "Missing MSI payload: $name" }
}
if (-not (Get-Command wix.exe -ErrorAction SilentlyContinue)) {
  throw "WiX Toolset v4+ is required. Install it from the official WiX release before building the MSI."
}
if ([string]::IsNullOrWhiteSpace($CertificateThumbprint) -and -not $AllowUnsignedTest) {
  throw "A RelayDesk Authenticode certificate is required for a production MSI. Use -AllowUnsignedTest only in isolated test VMs."
}

$certificate = $null
if (-not [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
  $certificate = Get-ChildItem "Cert:\CurrentUser\My\$CertificateThumbprint" -ErrorAction SilentlyContinue
  if (-not $certificate) { $certificate = Get-ChildItem "Cert:\LocalMachine\My\$CertificateThumbprint" -ErrorAction SilentlyContinue }
  if (-not $certificate) { throw "The requested Authenticode certificate was not found." }

  $expectedThumbprint = $certificate.Thumbprint.Replace(" ", "").ToUpperInvariant()
  Get-ChildItem $PayloadDirectory -Recurse -Include *.exe,*.dll | ForEach-Object {
    $verificationPath = $_.FullName
    $payloadSignature = Invoke-RelayDeskFileLockRetry -FilePath $verificationPath -Operation { Get-AuthenticodeSignature -FilePath $verificationPath -ErrorAction Stop }
    $actualThumbprint = if ($payloadSignature.SignerCertificate) {
      $payloadSignature.SignerCertificate.Thumbprint.Replace(" ", "").ToUpperInvariant()
    } else {
      ""
    }
    if ($payloadSignature.Status -ne "Valid" -or $actualThumbprint -ne $expectedThumbprint) {
      throw "MSI payload validation failed for $($_.Name). Every EXE and DLL must have a valid signature from the selected certificate."
    }
  }
}

Assert-RelayDeskSharedPayload -Directory $PayloadDirectory
New-Item -ItemType Directory -Path (Split-Path $OutputPath) -Force | Out-Null
$fragment = $OutputPath + ".payload.wxs"
$payloadCount = New-RelayDeskPayloadFragment -Directory $PayloadDirectory -OutputPath $fragment
Write-Host "MSI includes $payloadCount verified shared-payload files."
& wix.exe build "$PSScriptRoot\installer\RelayDesk.wxs" $fragment -arch x64 -d "PayloadDir=$PayloadDirectory" -o $OutputPath
if ($LASTEXITCODE -ne 0) { throw "WiX MSI creation failed." }

if (-not [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
  $verifiedSignature = Set-RelayDeskAuthenticodeSignature -FilePath $OutputPath -Certificate $certificate
  if ($verifiedSignature.Status -ne "Valid" -or $verifiedSignature.SignerCertificate.Thumbprint.Replace(" ", "").ToUpperInvariant() -ne $expectedThumbprint) {
    throw "MSI signature verification failed after signing."
  }
}

$hash = (Get-FileHash $OutputPath -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Host "RelayDesk MSI created: $OutputPath"
Write-Host "SHA-256: $hash"
