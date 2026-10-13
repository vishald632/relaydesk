$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\PackagingTools.ps1"
$temporary = Join-Path ([IO.Path]::GetTempPath()) ('RelayDesk-packaging-test-' + [Guid]::NewGuid().ToString('N'))
function Assert-Packaging([bool]$Condition, [string]$Message) { if (-not $Condition) { throw "Packaging regression failed: $Message" } }
try {
  $retryState = @{ attempts = 0 }
  $recovered = Invoke-RelayDeskFileLockRetry -FilePath 'test.dll' -MaxAttempts 3 -RetryDelayMilliseconds 0 -Operation {
    $retryState.attempts++
    if ($retryState.attempts -lt 3) { throw [IO.IOException]::new('The process cannot access the file because it is being used by another process.', -2147024864) }
    return 'verified'
  }
  Assert-Packaging ($retryState.attempts -eq 3 -and $recovered -eq 'verified') 'temporary sharing lock recovers'
  $retryState.attempts = 0
  $failed = $false
  try {
    Invoke-RelayDeskFileLockRetry -FilePath 'test.dll' -MaxAttempts 3 -RetryDelayMilliseconds 0 -Operation { $retryState.attempts++; throw 'Certificate is invalid' } | Out-Null
  } catch { $failed = $_.Exception.Message -eq 'Certificate is invalid' }
  Assert-Packaging ($failed -and $retryState.attempts -eq 1) 'certificate errors are never retried or suppressed'
  $retryState.attempts = 0
  $failed = $false
  try {
    Invoke-RelayDeskFileLockRetry -FilePath 'test.dll' -MaxAttempts 3 -RetryDelayMilliseconds 0 -Operation { $retryState.attempts++; throw [IO.IOException]::new('Localized lock error', -2147024863) } | Out-Null
  } catch { $failed = $_.Exception.Message -like '*remains locked after 3 attempts*' }
  Assert-Packaging ($failed -and $retryState.attempts -eq 3) 'persistent locks stop at the retry bound'
  $a = Join-Path $temporary 'a'; $b = Join-Path $temporary 'b'; $merged = Join-Path $temporary 'merged'
  New-Item -ItemType Directory -Path $a,$b -Force | Out-Null
  [IO.File]::WriteAllText((Join-Path $a 'shared.dll'), 'identical')
  [IO.File]::WriteAllText((Join-Path $b 'shared.dll'), 'identical')
  [IO.File]::WriteAllText((Join-Path $b 'service.dll'), 'service-only')
  New-Item -ItemType Directory -Path (Join-Path $a 'en-US') -Force | Out-Null
  [IO.File]::WriteAllText((Join-Path $a 'en-US\resource&data.dll'), 'nested')
  $result = Merge-RelayDeskPayloads @($a,$b) $merged
  Assert-Packaging ($result.uniqueFiles -eq 3) 'one copy of the shared dependency'
  Assert-Packaging ($result.duplicateBytesRemoved -eq 9) 'accurate byte accounting'
  Assert-Packaging (Test-Path -LiteralPath (Join-Path $merged 'en-US\resource&data.dll')) 'nested resources preserved'
  $fragment = Join-Path $temporary 'payload.wxs'
  $count = New-RelayDeskPayloadFragment $merged $fragment
  [xml]$xml = Get-Content -LiteralPath $fragment -Raw
  $manager = New-Object System.Xml.XmlNamespaceManager($xml.NameTable)
  $manager.AddNamespace('w', 'http://wixtoolset.org/schemas/v4/wxs')
  Assert-Packaging ($count -eq 3) 'all files counted'
  Assert-Packaging ($xml.SelectNodes('//w:File', $manager).Count -eq 3) 'all dependencies included in WiX'
  Assert-Packaging ($xml.SelectNodes('//w:Directory[@Name="en-US"]', $manager).Count -eq 1) 'nested MSI directory preserved'
  $firstXml = [IO.File]::ReadAllText($fragment)
  New-RelayDeskPayloadFragment $merged $fragment | Out-Null
  Assert-Packaging ($firstXml -eq [IO.File]::ReadAllText($fragment)) 'stable component IDs'
  $manifest = @(Get-ChildItem -LiteralPath $merged -Recurse -File | ForEach-Object {
    @{ path = $_.FullName.Substring($merged.Length + 1); sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
  })
  $manifestPath = Join-Path $temporary 'manifest.json'
  ConvertTo-Json -InputObject $manifest | Set-Content -LiteralPath $manifestPath -Encoding UTF8
  & "$PSScriptRoot\Test-InstalledPackage.ps1" -InstallDirectory $merged -ManifestPath $manifestPath
  [IO.File]::WriteAllText((Join-Path $merged 'service.dll'), 'changed')
  $failed = $false
  try { & "$PSScriptRoot\Test-InstalledPackage.ps1" -InstallDirectory $merged -ManifestPath $manifestPath } catch { $failed = $_.Exception.Message -like '*Different file*' }
  Assert-Packaging $failed 'installed-file hash differences detected'
  $failed = $false
  try { Assert-RelayDeskSharedPayload $merged } catch { $failed = $_.Exception.Message -like '*incomplete*' }
  Assert-Packaging $failed 'missing runtime rejected'
  $complete = Join-Path $temporary 'complete'
  New-Item -ItemType Directory -Path $complete -Force | Out-Null
  foreach ($name in @('hostfxr.dll','hostpolicy.dll','coreclr.dll','System.Private.CoreLib.dll','System.Windows.Forms.dll','mrwebrtc.dll')) {
    [IO.File]::WriteAllText((Join-Path $complete $name), 'fixture')
  }
  foreach ($app in @('RelayDesk.Agent.Desktop','RelayDesk.Agent.Service','RelayDesk.Agent.Watchdog')) {
    foreach ($extension in @('exe','dll','deps.json')) { [IO.File]::WriteAllText((Join-Path $complete "$app.$extension"), 'fixture') }
    [IO.File]::WriteAllText((Join-Path $complete "$app.runtimeconfig.json"), '{"runtimeOptions":{"includedFrameworks":[{"name":"Microsoft.NETCore.App","version":"10.0.0"}]}}')
  }
  Assert-RelayDeskSharedPayload $complete
  [IO.File]::WriteAllText((Join-Path $complete 'RelayDesk.Host.Viewer.exe'), 'viewer')
  $failed = $false
  try { Assert-RelayDeskSharedPayload $complete } catch { $failed = $_.Exception.Message -like '*technician viewer*' }
  Assert-Packaging $failed 'technician viewer excluded from the agent'
  Remove-Item -LiteralPath (Join-Path $complete 'RelayDesk.Host.Viewer.exe')
  [IO.File]::WriteAllText((Join-Path $complete 'RelayDesk.Agent.Service.runtimeconfig.json'), '{"runtimeOptions":{"framework":{"name":"Microsoft.NETCore.App","version":"10.0.0"}}}')
  $failed = $false
  try { Assert-RelayDeskSharedPayload $complete } catch { $failed = $_.Exception.Message -like '*private self-contained runtime*' }
  Assert-Packaging $failed 'external runtime dependency rejected'
  [IO.File]::WriteAllText((Join-Path $b 'shared.dll'), 'different')
  $failed = $false
  try { Merge-RelayDeskPayloads @($a,$b) (Join-Path $temporary 'conflict') | Out-Null } catch { $failed = $_.Exception.Message -like '*Conflicting shared dependency*' }
  Assert-Packaging $failed 'different dependency versions rejected'
  Write-Host 'Packaging checks passed: deduplication, conflicts, byte accounting, nested files, XML escaping, complete MSI authoring, stable IDs and private runtime enforcement.'
} finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Recurse -Force } }
