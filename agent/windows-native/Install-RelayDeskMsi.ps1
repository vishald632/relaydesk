param(
  [string]$MsiPath = "",
  [switch]$ConfigureOnly,
  [int]$EnrollmentProcessId = 0,
  [string]$ConfigPath = "",
  [string]$DevelopmentCertificatePath = "",
  [string]$ResultPath = "",
  [switch]$ServiceUpdate
)

$ErrorActionPreference = "Stop"
$setupStage = "Checking installation prerequisites"
function Write-SetupResult($result) {
  if (-not [string]::IsNullOrWhiteSpace($ResultPath)) {
    $result | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath $ResultPath -Encoding UTF8
  }
}
function Invoke-DesktopConfiguration([string]$arguments) {
  $process = Start-Process -FilePath $desktopAgent -ArgumentList $arguments -WindowStyle Hidden -PassThru
  try {
    if (-not $process.WaitForExit(30000)) {
      $process.Kill()
      throw "The enrollment helper did not finish within 30 seconds."
    }
    if ($process.ExitCode -ne 0) { throw "The enrollment helper returned exit code $($process.ExitCode)." }
  } finally { $process.Dispose() }
}
try {

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw "RelayDesk MSI installation requires Windows 10 or Windows 11."
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Open PowerShell as Administrator and run this script again. This is the one required administrator approval."
}

if (-not $ConfigureOnly) { $MsiPath = (Resolve-Path $MsiPath).Path }
$hasNewConfig = -not [string]::IsNullOrWhiteSpace($ConfigPath)
if ($hasNewConfig) { $ConfigPath = (Resolve-Path $ConfigPath).Path }
$configProtected = Join-Path $env:LOCALAPPDATA "RelayDesk\config.dpapi"
if (-not $ServiceUpdate -and -not $hasNewConfig -and -not (Test-Path -LiteralPath $configProtected)) {
  throw "This Windows account has no existing RelayDesk enrollment. For a new device, supply -ConfigPath with its dashboard configuration. For an upgrade, use the same Windows account as the original installation."
}
$legacyInstallDirectory = Join-Path $env:LOCALAPPDATA "Programs\RelayDesk"
$legacyRunKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$legacyUninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\RelayDesk"
$legacyRunValue = (Get-ItemProperty -Path $legacyRunKey -Name "RelayDesk Agent" -ErrorAction SilentlyContinue)."RelayDesk Agent"

function Stop-LegacyRelayDeskInstall {
  Get-Process "RelayDesk.Agent.Watchdog" -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -and $_.Path.StartsWith($legacyInstallDirectory, [StringComparison]::OrdinalIgnoreCase) } catch { $false }
  } | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-Process "RelayDesk.Agent.Desktop" -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -and $_.Path.StartsWith($legacyInstallDirectory, [StringComparison]::OrdinalIgnoreCase) } catch { $false }
  } | Stop-Process -Force -ErrorAction SilentlyContinue
  Remove-ItemProperty -Path $legacyRunKey -Name "RelayDesk Agent" -ErrorAction SilentlyContinue
}

function Remove-LegacyRelayDeskInstall {
  Remove-Item $legacyUninstallKey -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $legacyInstallDirectory -Recurse -Force -ErrorAction SilentlyContinue
}

function Restore-LegacyRelayDeskInstall {
  if ([string]::IsNullOrWhiteSpace($legacyRunValue)) { return }
  New-Item -Path $legacyRunKey -Force | Out-Null
  Set-ItemProperty -Path $legacyRunKey -Name "RelayDesk Agent" -Value $legacyRunValue
  $legacyWatchdog = Join-Path $legacyInstallDirectory "RelayDesk.Agent.Watchdog.exe"
  if (Test-Path $legacyWatchdog) { Start-Process -FilePath $legacyWatchdog }
}

if ($hasNewConfig) {
  try { $config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json }
  catch { throw "The RelayDesk enrollment configuration is not valid JSON." }
  if ([string]::IsNullOrWhiteSpace($config.serverUrl) -or [string]::IsNullOrWhiteSpace($config.agentId) -or [string]::IsNullOrWhiteSpace($config.secret)) {
    throw "The enrollment configuration is incomplete. It must contain serverUrl, agentId, and secret."
  }
}

if (-not [string]::IsNullOrWhiteSpace($DevelopmentCertificatePath)) {
  $DevelopmentCertificatePath = (Resolve-Path $DevelopmentCertificatePath).Path
  $developmentCertificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new($DevelopmentCertificatePath)
  $hasCodeSigningEku = $false
  foreach ($extension in $developmentCertificate.Extensions) {
    if ($extension -is [Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]) {
      $hasCodeSigningEku = $extension.EnhancedKeyUsages | Where-Object { $_.Value -eq "1.3.6.1.5.5.7.3.3" }
    }
  }
  if ($developmentCertificate.Subject -ne "CN=RelayDesk Development Test" -or -not $hasCodeSigningEku) {
    throw "The supplied development certificate is not the RelayDesk code-signing test certificate."
  }
  Import-Certificate -FilePath $DevelopmentCertificatePath -CertStoreLocation "Cert:\LocalMachine\Root" | Out-Null
  Import-Certificate -FilePath $DevelopmentCertificatePath -CertStoreLocation "Cert:\LocalMachine\TrustedPublisher" | Out-Null
  Write-Warning "A RelayDesk development certificate was trusted on this test computer. Remove it before using a production-signed release."
}

$setupStage = "Verifying installer signature"
$signaturePath = if ($ConfigureOnly) { Join-Path $env:ProgramFiles "RelayDesk\RelayDesk.Agent.Desktop.exe" } else { $MsiPath }
$signature = Get-AuthenticodeSignature -FilePath $signaturePath
if ($signature.Status -ne "Valid") {
  throw "Windows does not trust the MSI signature: $($signature.StatusMessage)"
}

# The former per-user watchdog can otherwise keep an obsolete worker alive and
# prevent the MSI service from starting the signed Program Files worker. Keep
# the DPAPI enrollment under LocalAppData\RelayDesk; only the old binaries and
# startup registration are removed.
try {
  $setupStage = "Stopping the previous agent"
  Stop-LegacyRelayDeskInstall
  $existingService = Get-Service -Name RelayDeskAgent -ErrorAction SilentlyContinue
  if ($existingService -and $existingService.Status -eq "Running") { Stop-Service -Name RelayDeskAgent -Force }
  $expectedDesktopPath = Join-Path $env:ProgramFiles "RelayDesk\RelayDesk.Agent.Desktop.exe"
  Get-Process "RelayDesk.Agent.Desktop" -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Id -ne $EnrollmentProcessId -and $_.Path -and $_.Path.Equals($expectedDesktopPath, [StringComparison]::OrdinalIgnoreCase) } catch { $false }
  } | Stop-Process -Force -ErrorAction SilentlyContinue

$logDirectory = Join-Path $env:ProgramData "RelayDesk"
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$installLog = Join-Path $logDirectory "msi-install.log"
$installer = [pscustomobject]@{ ExitCode = 0 }
if (-not $ConfigureOnly) {
$msiArguments = "/i `"$MsiPath`" /qn /norestart /L*v `"$installLog`""
$setupStage = "Installing the MSI"
$installer = Start-Process msiexec.exe -ArgumentList $msiArguments -Wait -PassThru
if ($installer.ExitCode -notin @(0, 3010)) {
  throw "Windows Installer stopped with code $($installer.ExitCode). Review $installLog"
}

}

$installDirectory = Join-Path $env:ProgramFiles "RelayDesk"
$desktopAgent = Join-Path $installDirectory "RelayDesk.Agent.Desktop.exe"
if (-not (Test-Path $desktopAgent)) { throw "The MSI completed but the desktop agent is missing from $installDirectory" }

if ($hasNewConfig) {
  Get-Process "RelayDesk.Agent.Desktop" -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -and $_.Path.Equals($desktopAgent, [StringComparison]::OrdinalIgnoreCase) } catch { $false }
  } | Stop-Process -Force -ErrorAction SilentlyContinue
  $setupStage = "Saving device enrollment"
  Invoke-DesktopConfiguration "--import-config `"$ConfigPath`" --service-child"
} elseif (-not $ServiceUpdate) {
  $setupStage = "Checking existing enrollment"
  Invoke-DesktopConfiguration "--validate-config --service-child"
}

# Provision the machine authority from the existing current-user enrollment during elevated setup.
if (-not $ServiceUpdate) {
  $setupStage = "Provisioning privileged service authority"
  Invoke-DesktopConfiguration "--provision-service --service-child"
  $sasPolicyPath = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System"
  $existingSas = Get-ItemProperty -Path $sasPolicyPath -Name SoftwareSASGeneration -ErrorAction SilentlyContinue
  if ($null -eq $existingSas) {
    New-Item -Path $sasPolicyPath -Force | Out-Null
    New-ItemProperty -Path $sasPolicyPath -Name SoftwareSASGeneration -PropertyType DWord -Value 1 -Force | Out-Null
  }
}

$setupStage = "Configuring service recovery"
& sc.exe failure RelayDeskAgent reset= 86400 actions= restart/5000/restart/15000/restart/60000 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Windows could not configure service recovery (exit $LASTEXITCODE)." }
& sc.exe failureflag RelayDeskAgent 1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Windows could not configure the service recovery flag (exit $LASTEXITCODE)." }
$setupStage = "Starting the service"
Set-Service -Name RelayDeskAgent -StartupType Automatic
Restart-Service -Name RelayDeskAgent -Force

$deadline = (Get-Date).AddSeconds(25)
$service = Get-Service -Name RelayDeskAgent
while ($service.Status -ne "Running" -and (Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 500
  $service.Refresh()
}
if ($service.Status -ne "Running") { throw "The RelayDesk service did not reach Running state. Review $installLog" }

$configProtected = Join-Path $env:LOCALAPPDATA "RelayDesk\config.dpapi"
if (-not $ServiceUpdate) {
  if (-not (Test-Path $configProtected)) { throw "The protected RelayDesk enrollment was not created for this Windows account." }
  $setupStage = "Validating saved enrollment"
  Invoke-DesktopConfiguration "--validate-config --service-child"
}
  $setupStage = "Removing the previous startup entry"
  Remove-LegacyRelayDeskInstall
} catch {
  $originalError = $_
  try { Restore-LegacyRelayDeskInstall } catch { Write-Warning "The previous startup entry could not be restored." }
  if ($existingService) { Start-Service -Name RelayDeskAgent -ErrorAction SilentlyContinue }
  throw $originalError
}

Write-Host "RelayDesk MSI installation is healthy." -ForegroundColor Green
Write-Host "Service: $($service.Status) / Automatic"
if ($ServiceUpdate) { Write-Host "Enrollment: preserved for all enrolled Windows users" }
else { Write-Host "Enrollment: protected with Windows DPAPI for $($identity.Name)" }
if (-not $hasNewConfig) { Write-Host "Upgrade preserved the existing device identity and enrollment." }
Write-Host "Future service starts do not require another administrator approval."
Write-Host "Previous per-user RelayDesk startup files were removed without deleting the protected enrollment."
if ($installer.ExitCode -eq 3010) { Write-Warning "Windows Installer requested a restart to finish replacing files." }

Write-SetupResult @{ status = "completed"; stage = "Finished"; serviceRunning = $true; enrollmentValid = $true; restartRequired = ($installer.ExitCode -eq 3010) }
exit 0
} catch {
  $message = $_.Exception.Message
  try { Write-SetupResult @{ status = "failed"; stage = $setupStage; message = $message; serviceRunning = $false; enrollmentValid = $false } } catch { }
  Write-Error "$setupStage`: $message" -ErrorAction Continue
  exit 1
}
