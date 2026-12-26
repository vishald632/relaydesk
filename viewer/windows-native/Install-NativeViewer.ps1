param([switch]$Uninstall)
$ErrorActionPreference='Stop'
$directory=Join-Path $env:LOCALAPPDATA 'Programs/RelayDeskNativeViewer'
$protocol='HKCU:/Software/Classes/relaydesk-native'
if($Uninstall){
  $command=Get-Item -LiteralPath "$protocol/shell/open/command" -ErrorAction SilentlyContinue
  if($command -and $command.GetValue('') -eq ('"'+(Join-Path $directory 'RelayDesk.Viewer.exe')+'" "%1"')){Remove-Item $protocol -Recurse -Force}
  if(Test-Path $directory){Remove-Item $directory -Recurse -Force}
  Write-Host 'Native viewer removed. The customer agent is unchanged.';return
}
if(-not(Test-Path "$PSScriptRoot/RelayDesk.Viewer.Media.dll")){throw 'Extract the complete native viewer ZIP first.'}
if([IO.Path]::GetFullPath($PSScriptRoot)-ne[IO.Path]::GetFullPath($directory)){
  New-Item -ItemType Directory -Force $directory|Out-Null
  Get-ChildItem $PSScriptRoot | Copy-Item -Destination $directory -Recurse -Force
}
New-Item "$protocol/shell/open/command" -Force|Out-Null
Set-Item $protocol -Value 'URL:RelayDesk Native Viewer'
New-ItemProperty $protocol -Name 'URL Protocol' -Value '' -PropertyType String -Force|Out-Null
Set-Item "$protocol/shell/open/command" -Value ('"'+(Join-Path $directory 'RelayDesk.Viewer.exe')+'" "%1"')
Write-Host 'Viewer installed for your Windows account. Open a device using Windows app (preview).'
