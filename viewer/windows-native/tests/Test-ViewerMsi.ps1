# Packaging smoke test for a disposable Windows CI runner. This does not test GPU video.
param([Parameter(Mandatory)][string]$Msi)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT') { throw 'This test requires Windows.' }
$Msi = (Resolve-Path $Msi).Path
$directory = Join-Path $env:LOCALAPPDATA 'Programs/RelayDeskNativeViewer'
$protocol = 'HKCU:/Software/Classes/relaydesk-native'
if ((Test-Path $directory) -or (Test-Path $protocol)) {
  throw 'Use a clean disposable Windows runner. An existing viewer must not be overwritten by this test.'
}
$logDirectory = Split-Path $Msi

Add-Type -Path (Join-Path $PSScriptRoot 'NativePackageSmoke.cs')

$installed = $false
try {
  $installLog = Join-Path $logDirectory 'native-viewer-install.log'
  $result = Start-Process msiexec.exe -ArgumentList "/i `"$Msi`" /qn /norestart /l*v `"$installLog`"" -Wait -PassThru
  if ($result.ExitCode -notin @(0,3010)) { throw "MSI installation failed ($($result.ExitCode)). See $installLog." }
  $installed = $true
  $exe = Join-Path $directory 'RelayDesk.Viewer.exe'
  if (-not (Test-Path $exe)) { throw 'The viewer executable was not installed in the expected per-user directory.' }
  $command = (Get-Item "$protocol/shell/open/command").GetValue('')
  if ($command -ne ('"'+$exe+'" "%1"')) { throw 'The MSI registered an incorrect protocol command.' }
  $settings = Get-Content (Join-Path $directory 'viewer-settings.json') -Raw | ConvertFrom-Json
  if (([Uri]$settings.server).Scheme -ne 'https') { throw 'The installed server setting is not HTTPS.' }
  [ViewerPackageSmoke]::Verify((Join-Path $directory 'RelayDesk.Viewer.Media.dll'))
  Write-Host 'MSI install, protocol registration, media DLL loading and receiver lifecycle checks passed.'
} finally {
  if ($installed) {
    $uninstallLog = Join-Path $logDirectory 'native-viewer-uninstall.log'
    $result = Start-Process msiexec.exe -ArgumentList "/x `"$Msi`" /qn /norestart /l*v `"$uninstallLog`"" -Wait -PassThru
    if ($result.ExitCode -notin @(0,3010)) { throw "MSI uninstall failed ($($result.ExitCode)). See $uninstallLog." }
  }
}
if ((Test-Path $directory) -or (Test-Path $protocol)) { throw 'MSI uninstall left viewer files or protocol registration behind.' }
Write-Host 'MSI uninstall cleanup passed. Live GPU/SFU video validation is still required.'
