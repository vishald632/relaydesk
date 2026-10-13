param(
  [string]$Server = 'https://support.printnexas.com',
  [string]$CertificateThumbprint,
  [switch]$SkipMsi
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT') { throw 'Build this viewer on Windows x64.' }
$serverUri = [Uri]$Server
if ($serverUri.Scheme -ne 'https' -or $serverUri.UserInfo -or $serverUri.AbsolutePath -ne '/' -or $serverUri.Query -or $serverUri.Fragment) { throw 'Server must be an HTTPS origin.' }
foreach ($tool in @('git','cmake','dotnet')) { if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Install $tool before building. See README.md." } }
function Run([string]$Exe,[string[]]$Arguments) { & $Exe @Arguments; if ($LASTEXITCODE -ne 0) { throw "$Exe failed with exit code $LASTEXITCODE." } }
$artifacts = Join-Path $PSScriptRoot 'artifacts'
$dependencies = Join-Path $artifacts 'dependencies'
$vcpkg = Join-Path $dependencies 'vcpkg'
$baseline = 'e456309491fd875487bf02b8a0dca76c1b1b00cc'
New-Item -ItemType Directory -Force $dependencies | Out-Null
if (-not (Test-Path "$vcpkg\.git")) { Run git @('clone','https://github.com/microsoft/vcpkg.git',$vcpkg) }
$current = (& git -C $vcpkg rev-parse HEAD).Trim()
if ($current -ne $baseline) { Run git @('-C',$vcpkg,'fetch','origin',$baseline); Run git @('-C',$vcpkg,'checkout','--detach',$baseline) }
if (-not (Test-Path "$vcpkg\vcpkg.exe")) { Run "$vcpkg\bootstrap-vcpkg.bat" @('-disableMetrics') }
$media = Join-Path $PSScriptRoot 'media'
$build = Join-Path $artifacts 'media-build'
Run cmake @('-S',$media,'-B',$build,'-A','x64',"-DCMAKE_TOOLCHAIN_FILE=$vcpkg/scripts/buildsystems/vcpkg.cmake",'-DVCPKG_TARGET_TRIPLET=x64-windows-viewer','-DVCPKG_HOST_TRIPLET=x64-windows-viewer',"-DVCPKG_OVERLAY_PORTS=$media/overlays", "-DVCPKG_OVERLAY_TRIPLETS=$media/triplets")
Run cmake @('--build',$build,'--config','Release','--parallel','2')
Run ctest @('--test-dir',$build,'-C','Release','--output-on-failure')
$out = Join-Path $artifacts 'RelayDesk-Viewer-0.1.1-win-x64'
# Only remove this script's reproducible output, never certificates or enrollment files.
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory $out | Out-Null
Run dotnet @('publish',"$PSScriptRoot/RelayDesk.Viewer/RelayDesk.Viewer.csproj",'-c','Release','-r','win-x64','--self-contained','true','-p:PublishSingleFile=false','-p:DebugType=None','-o',$out)
Run cmake @('--install',$build,'--config','Release','--prefix',$out)
$installed = Join-Path $build 'vcpkg_installed/x64-windows-viewer'
Get-ChildItem "$installed/bin" -Filter '*.dll' | Copy-Item -Destination $out
$licenses=Join-Path $out 'third-party';New-Item -ItemType Directory $licenses | Out-Null
Get-ChildItem "$installed/share" -Directory | ForEach-Object {
  $copyright=Join-Path $_.FullName 'copyright'
  if(Test-Path $copyright){Copy-Item $copyright (Join-Path $licenses ($_.Name+'.txt'))}
}
Copy-Item "$PSScriptRoot/THIRD-PARTY.md" $out
Copy-Item "$PSScriptRoot/Install-NativeViewer.ps1" $out
Copy-Item "$PSScriptRoot/README.md" $out
[IO.File]::WriteAllText((Join-Path $out 'viewer-settings.json'),(@{server=$serverUri.GetLeftPart([UriPartial]::Authority)}|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
# App-local redistributable runtime for the dynamically linked native libraries.
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
if (-not(Test-Path $vswhere)) { throw 'Visual Studio C++ build tools are required.' }
$vs = (& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath).Trim()
$crt = Get-ChildItem "$vs/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT" -Directory | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $crt) { throw 'Visual C++ redistributable runtime was not found in the build tools installation.' }
Get-ChildItem $crt.FullName -Filter '*.dll' | Copy-Item -Destination $out
if($CertificateThumbprint) {
  $cert=Get-Item "Cert:/CurrentUser/My/$CertificateThumbprint" -ErrorAction SilentlyContinue
  if(-not $cert){$cert=Get-Item "Cert:/LocalMachine/My/$CertificateThumbprint"}
  Get-ChildItem $out -File | Where-Object { $_.Name -like 'RelayDesk*.exe' -or $_.Name -like 'RelayDesk*.dll' } | ForEach-Object {
    $signature=Set-AuthenticodeSignature $_.FullName $cert -HashAlgorithm SHA256 -TimestampServer 'http://timestamp.digicert.com'
    if($signature.Status -ne 'Valid'){throw "Signing failed for $($_.Name): $($signature.Status)"}
  }
}
Run dotnet @('run','--project',"$PSScriptRoot/tests/RelayDesk.Viewer.Tests.csproj",'-c','Release')
if (-not $SkipMsi) {
  $wixDir=Join-Path $artifacts 'wix'
  if(-not(Test-Path "$wixDir/wix.exe")){Run dotnet @('tool','install','wix','--version','6.0.2','--tool-path',$wixDir)}
  function Escape([string]$Value){[Security.SecurityElement]::Escape($Value)}
  $components=[Collections.Generic.List[string]]::new()
  function StableId([string]$Path) {
    # Identity follows the installed relative path, never file enumeration order
    # or the machine-specific build directory. Hashes here are identifiers.
    $relative=$Path.Substring($out.Length).TrimStart([char[]]'\/').Replace('\','/').ToLowerInvariant()
    $hash=[Security.Cryptography.SHA256]::Create()
    try {$bytes=$hash.ComputeHash([Text.Encoding]::UTF8.GetBytes('RelayDesk.NativeViewer/x64/'+$relative))}
    finally {$hash.Dispose()}
    return ([BitConverter]::ToString($bytes).Replace('-','')).Substring(0,32)
  }
  function DirectoryXml([string]$Path) {
    $xml=''
    foreach($file in Get-ChildItem $Path -File | Sort-Object Name){
      $stable=StableId $file.FullName;$id='C'+$stable;$guid=([Guid]$stable).ToString('D').ToUpperInvariant()
      $fileId=if($file.Name -eq 'RelayDesk.Viewer.exe'){'ViewerExe'}else{'F'+$stable};$components.Add($id)
      $xml+='<Component Id="'+$id+'" Guid="'+$guid+'"><RemoveFolder Id="R'+$id+'" On="uninstall"/><File Id="'+$fileId+'" Source="'+(Escape $file.FullName)+'"/><RegistryValue Root="HKCU" Key="Software\RelayDesk\NativeViewer\Files" Name="'+$id+'" Value="1" Type="integer" KeyPath="yes"/></Component>'
    }
    foreach($directory in Get-ChildItem $Path -Directory | Sort-Object Name){$xml+='<Directory Id="D'+(StableId $directory.FullName)+'" Name="'+(Escape $directory.Name)+'">'+(DirectoryXml $directory.FullName)+'</Directory>'}
    return $xml
  }
  $files=DirectoryXml $out
  $refs=($components|ForEach-Object{'<ComponentRef Id="'+$_+'"/>'})-join ''
  $xml=@"
<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs"><Package Name="RelayDesk Native Viewer Preview" Manufacturer="RelayDesk" Version="0.1.1" UpgradeCode="61B396B5-F183-4C3E-AE4F-78B57F8AEBB9" Scope="perUser" Compressed="yes">
<MajorUpgrade AllowSameVersionUpgrades="yes" DowngradeErrorMessage="A newer viewer is installed."/><MediaTemplate EmbedCab="yes"/>
<StandardDirectory Id="LocalAppDataFolder"><Directory Id="Programs" Name="Programs"><Directory Id="INSTALLFOLDER" Name="RelayDeskNativeViewer">$files
<Component Id="Protocol" Guid="F57962CB-3B9A-4438-9495-6E6A2E0262A1"><RemoveFolder Id="RemovePrograms" Directory="Programs" On="uninstall"/><RegistryValue Root="HKCU" Key="Software\Classes\relaydesk-native" Value="URL:RelayDesk Native Viewer" Type="string" KeyPath="yes"/><RegistryValue Root="HKCU" Key="Software\Classes\relaydesk-native" Name="URL Protocol" Value="" Type="string"/><RegistryValue Root="HKCU" Key="Software\Classes\relaydesk-native\shell\open\command" Value="&quot;[INSTALLFOLDER]RelayDesk.Viewer.exe&quot; &quot;%1&quot;" Type="string"/></Component>
</Directory></Directory></StandardDirectory><Feature Id="Viewer" Title="Native Viewer" Level="1">$refs<ComponentRef Id="Protocol"/></Feature></Package></Wix>
"@
  $wxs=Join-Path $artifacts 'Viewer.wxs';[IO.File]::WriteAllText($wxs,$xml)
  $msi=Join-Path $artifacts 'RelayDesk-Viewer-0.1.1-win-x64.msi'
  Run "$wixDir/wix.exe" @('build',$wxs,'-arch','x64','-o',$msi)
  if($CertificateThumbprint){$result=Set-AuthenticodeSignature $msi $cert -HashAlgorithm SHA256 -TimestampServer 'http://timestamp.digicert.com';if($result.Status-ne'Valid'){throw 'MSI signing failed.'}}
  Write-Host "Viewer MSI: $msi"
}
$zip=Join-Path $artifacts 'RelayDesk-Viewer-0.1.1-win-x64.zip';Compress-Archive "$out/*" $zip -Force
Write-Host "Viewer package: $zip"
Write-Host 'Native compilation is not a live connection test. Complete the validation checklist before deployment.'
