param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'Programs\RelayDeskViewer'
$protocol = 'HKCU:\Software\Classes\relaydesk'
if ($Uninstall) {
  $command = Get-ItemProperty -LiteralPath "$protocol\shell\open\command" -ErrorAction SilentlyContinue
  if ($command -and $command.'(default)' -like "*$directory*") { Remove-Item -LiteralPath $protocol -Recurse -Force }
  if (Test-Path -LiteralPath $directory) { Remove-Item -LiteralPath $directory -Recurse -Force }
  Write-Host 'Optional RelayDesk technician viewer removed for this Windows account.'
  exit
}
$source = Join-Path $PSScriptRoot 'RelayDesk.Host.Viewer.exe'
if (-not (Test-Path -LiteralPath $source)) { throw 'Extract the technician viewer ZIP before running this installer.' }
New-Item -ItemType Directory -Path $directory -Force | Out-Null
Copy-Item -LiteralPath $source -Destination $directory -Force
Copy-Item -LiteralPath $PSCommandPath -Destination $directory -Force
$executable = Join-Path $directory 'RelayDesk.Host.Viewer.exe'
New-Item -Path "$protocol\shell\open\command" -Force | Out-Null
Set-Item -LiteralPath $protocol -Value 'URL:RelayDesk Protocol'
New-ItemProperty -LiteralPath $protocol -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
Set-Item -LiteralPath "$protocol\shell\open\command" -Value ('"' + $executable + '" "%1"')
Write-Host 'Optional technician viewer installed. Browser viewing requires no technician viewer installation.'
