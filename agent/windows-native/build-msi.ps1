param(
  [Parameter(Mandatory = $true)]
  [string]$PayloadDirectory,
  [string]$CertificateThumbprint = "",
  [string]$OutputPath = "",
  [switch]$AllowUnsignedTest
)

$ErrorActionPreference = "Stop"
$props = [xml](Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Directory.Build.props') -Raw)
$agentVersion = [string]$props.Project.PropertyGroup.Version
if ($agentVersion -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid agent version.' }
if (!$OutputPath) { $OutputPath = Join-Path $PSScriptRoot "artifacts\RelayDesk-$agentVersion-x64.msi" }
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
& wix.exe build "$PSScriptRoot\installer\RelayDesk.wxs" $fragment -arch x64 -d "AgentVersion=$agentVersion" -d "PayloadDir=$PayloadDirectory" -o $OutputPath
if ($LASTEXITCODE -ne 0) { throw "WiX MSI creation failed." }

if (-not [string]::IsNullOrWhiteSpace($CertificateThumbprint)) {
  $verifiedSignature = Set-RelayDeskAuthenticodeSignature -FilePath $OutputPath -Certificate $certificate
  if ($verifiedSignature.Status -ne "Valid" -or $verifiedSignature.SignerCertificate.Thumbprint.Replace(" ", "").ToUpperInvariant() -ne $expectedThumbprint) {
    throw "MSI signature verification failed after signing."
  }
}

# Read the actual installer database without executing any installer actions.
function Assert-RelayDeskProductVersion {
  param([string]$Path, [string]$Expected)
  $engine = $database = $view = $row = $null
  try {
    $engine = New-Object -ComObject WindowsInstaller.Installer
    $database = $engine.OpenDatabase((Resolve-Path -LiteralPath $Path).Path, 0)
    $view = $database.OpenView('SELECT `Value` FROM `Property` WHERE `Property` = ''ProductVersion''')
    $view.Execute()
    $row = $view.Fetch()
    if (!$row -or $row.StringData(1) -ne $Expected) { throw "MSI ProductVersion does not match $Expected" }
    Write-Host "Verified MSI ProductVersion: $Expected"
  } finally {
    foreach ($item in @($row,$view,$database,$engine)) {
      if ($null -ne $item) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($item) }
    }
  }
}
Assert-RelayDeskProductVersion -Path $OutputPath -Expected $agentVersion

$hash = (Get-FileHash $OutputPath -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Host "RelayDesk MSI created: $OutputPath"
Write-Host "SHA-256: $hash"
