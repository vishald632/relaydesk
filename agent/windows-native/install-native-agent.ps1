param(
  [string]$ConfigPath = "$PSScriptRoot\relaydesk-config.json",
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$installDirectory = Join-Path $env:LOCALAPPDATA "Programs\RelayDesk"
$dataDirectory = Join-Path $env:LOCALAPPDATA "RelayDesk"
$installedAgentPath = Join-Path $installDirectory "RelayDesk.Agent.Desktop.exe"
$installedWatchdogPath = Join-Path $installDirectory "RelayDesk.Agent.Watchdog.exe"
$installedInstallerPath = Join-Path $installDirectory "install-native-agent.ps1"
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$runValueName = "RelayDesk Agent"
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\RelayDesk"
$payloadDirectory = Join-Path $PSScriptRoot "msi-payload"
if (-not (Test-Path $payloadDirectory)) { $payloadDirectory = Join-Path $PSScriptRoot "payload" }
$sourceAgentPath = Join-Path $payloadDirectory "RelayDesk.Agent.Desktop.exe"
$sourceWatchdogPath = Join-Path $payloadDirectory "RelayDesk.Agent.Watchdog.exe"
if (-not (Test-Path $sourceAgentPath)) { $sourceAgentPath = Join-Path $PSScriptRoot "RelayDesk.Agent.Desktop.exe" }
if (-not (Test-Path $sourceWatchdogPath)) { $sourceWatchdogPath = Join-Path $PSScriptRoot "RelayDesk.Agent.Watchdog.exe" }

function Stop-RelayDeskNativeAgent {
  Get-Process "RelayDesk.Agent.Watchdog" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-Process "RelayDesk.Agent.Desktop" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}

if ($Uninstall) {
  Stop-RelayDeskNativeAgent
  Remove-ItemProperty -Path $runKey -Name $runValueName -ErrorAction SilentlyContinue
  Remove-Item $uninstallKey -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $installDirectory -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $dataDirectory -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host "RelayDesk Native Agent and its enrollment were removed from this Windows account."
  exit 0
}

Write-Host "RelayDesk Native Agent 2.6.16" -ForegroundColor Cyan
Write-Host "This installs a visible tray application for the current Windows account."
Write-Host "Remote activity is authenticated and audited. Privacy, clipboard, and local-input requests require approval here."
$answer = Read-Host "Continue with persistent remote-support installation? [Y/N]"
if ($answer -notmatch "(?i)^y(es)?$") {
  Write-Host "Installation cancelled. Nothing was installed."
  exit 0
}

if (-not (Test-Path $sourceAgentPath)) { throw "Native desktop agent not found: $sourceAgentPath" }
if (-not (Test-Path $sourceWatchdogPath)) { throw "Native watchdog not found: $sourceWatchdogPath" }
if (-not (Test-Path $ConfigPath)) { throw "Enrollment configuration not found: $ConfigPath" }

Stop-RelayDeskNativeAgent
New-Item -ItemType Directory -Path $installDirectory -Force | Out-Null
if (-not (Test-Path -LiteralPath $payloadDirectory)) { throw "Extract the complete shared runtime payload before installation." }
Copy-Item "$payloadDirectory\*" $installDirectory -Recurse -Force
Copy-Item $PSCommandPath $installedInstallerPath -Force

& $installedAgentPath --import-config $ConfigPath
if ($LASTEXITCODE -ne 0) { throw "RelayDesk could not protect the enrollment configuration." }

New-Item -Path $runKey -Force | Out-Null
Set-ItemProperty -Path $runKey -Name $runValueName -Value "`"$installedWatchdogPath`""
New-Item -Path $uninstallKey -Force | Out-Null
Set-ItemProperty -Path $uninstallKey -Name "DisplayName" -Value "RelayDesk Remote Support"
Set-ItemProperty -Path $uninstallKey -Name "DisplayVersion" -Value "2.6.16"
Set-ItemProperty -Path $uninstallKey -Name "Publisher" -Value "RelayDesk"
Set-ItemProperty -Path $uninstallKey -Name "InstallLocation" -Value $installDirectory
Set-ItemProperty -Path $uninstallKey -Name "DisplayIcon" -Value $installedAgentPath
Set-ItemProperty -Path $uninstallKey -Name "UninstallString" -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$installedInstallerPath`" -Uninstall"
New-ItemProperty -Path $uninstallKey -Name "NoModify" -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $uninstallKey -Name "NoRepair" -Value 1 -PropertyType DWord -Force | Out-Null
Start-Process -FilePath $installedWatchdogPath

Write-Host "RelayDesk Native Agent is installed for this Windows account."
Write-Host "Its shield icon remains visible in the notification area while remote support is available."
Write-Host "The watchdog restarts the tray agent after an unexpected failure. Diagnostics and verified updates are available from the tray menu."
Write-Host "Remove it with:"
Write-Host "  powershell -ExecutionPolicy Bypass -File `"$installedInstallerPath`" -Uninstall"
