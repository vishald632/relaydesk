# This file is dot-sourced. Do not change the caller's strict-mode settings.

function Merge-RelayDeskPayloads {
  param([Parameter(Mandatory)][string[]]$Sources, [Parameter(Mandatory)][string]$Destination)
  $destinationRoot = [IO.Path]::GetFullPath($Destination)
  if ((Test-Path -LiteralPath $destinationRoot) -and (Get-ChildItem -LiteralPath $destinationRoot -Force)) { throw 'The shared payload destination must be empty to prevent stale dependencies.' }
  New-Item -ItemType Directory -Path $destinationRoot -Force | Out-Null
  $files = @{}
  [long]$inputBytes = 0
  [long]$duplicateBytes = 0
  foreach ($source in $Sources) {
    $sourceRoot = [IO.Path]::GetFullPath($source).TrimEnd('\', '/')
    foreach ($file in (Get-ChildItem -LiteralPath $sourceRoot -Recurse -File | Sort-Object FullName)) {
      if (($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "Reparse points are not allowed in a release payload: $($file.FullName)" }
      $relative = $file.FullName.Substring($sourceRoot.Length + 1)
      $inputBytes += $file.Length
      $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
      if ($files.ContainsKey($relative)) {
        if ($files[$relative] -ne $hash) { throw "Conflicting shared dependency: $relative. Align package/runtime versions; never overwrite it silently." }
        $duplicateBytes += $file.Length
        continue
      }
      $target = Join-Path $destinationRoot $relative
      New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
      Copy-Item -LiteralPath $file.FullName -Destination $target -Force
      $files[$relative] = $hash
    }
  }
  return [ordered]@{ inputBytes = $inputBytes; duplicateBytesRemoved = $duplicateBytes; uniqueBytes = $inputBytes - $duplicateBytes; uniqueFiles = $files.Count }
}

function Assert-RelayDeskSharedPayload {
  param([Parameter(Mandatory)][string]$Directory)
  $required = @('hostfxr.dll', 'hostpolicy.dll', 'coreclr.dll', 'System.Private.CoreLib.dll', 'System.Windows.Forms.dll', 'mrwebrtc.dll')
  foreach ($app in @('RelayDesk.Agent.Desktop', 'RelayDesk.Agent.Service', 'RelayDesk.Agent.Watchdog')) {
    $required += @("$app.exe", "$app.dll", "$app.deps.json", "$app.runtimeconfig.json")
  }
  foreach ($name in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $Directory $name) -PathType Leaf)) { throw "Shared runtime payload is incomplete: $name" }
  }
  if (Get-ChildItem -LiteralPath $Directory -Recurse -File -Filter 'RelayDesk.Host.Viewer*') { throw 'The technician viewer must not be shipped in the remote-agent payload.' }
  foreach ($app in @('RelayDesk.Agent.Desktop', 'RelayDesk.Agent.Service', 'RelayDesk.Agent.Watchdog')) {
    $config = Get-Content -LiteralPath (Join-Path $Directory "$app.runtimeconfig.json") -Raw | ConvertFrom-Json
    if (-not ($config.runtimeOptions.PSObject.Properties.Name -contains 'includedFrameworks')) { throw "$app must use a private self-contained runtime." }
  }
}

function Get-RelayDeskStableId {
  param([string]$Prefix, [string]$Value)
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $hex = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Value.ToLowerInvariant()))).Replace('-', '') }
  finally { $sha.Dispose() }
  return $Prefix + $hex.Substring(0, 24)
}

function New-RelayDeskPayloadFragment {
  param([Parameter(Mandatory)][string]$Directory, [Parameter(Mandatory)][string]$OutputPath)
  $root = [IO.Path]::GetFullPath($Directory).TrimEnd('\', '/')
  $explicit = @('RelayDesk.Agent.Desktop.exe', 'RelayDesk.Agent.Service.exe', 'RelayDesk.Agent.Watchdog.exe', 'mrwebrtc.dll')
  $namespace = 'http://wixtoolset.org/schemas/v4/wxs'
  $doc = New-Object System.Xml.XmlDocument
  $wix = $doc.CreateElement('Wix', $namespace); $doc.AppendChild($wix) | Out-Null
  $fragment = $doc.CreateElement('Fragment', $namespace); $wix.AppendChild($fragment) | Out-Null
  $directoryRef = $doc.CreateElement('DirectoryRef', $namespace); $directoryRef.SetAttribute('Id', 'INSTALLFOLDER'); $fragment.AppendChild($directoryRef) | Out-Null
  $groupFragment = $doc.CreateElement('Fragment', $namespace); $wix.AppendChild($groupFragment) | Out-Null
  $group = $doc.CreateElement('ComponentGroup', $namespace); $group.SetAttribute('Id', 'SharedPayloadComponents'); $groupFragment.AppendChild($group) | Out-Null
  $directories = @{ '' = $directoryRef }
  $packaged = New-Object 'System.Collections.Generic.List[string]'
  foreach ($file in (Get-ChildItem -LiteralPath $root -Recurse -File | Sort-Object FullName)) {
    $relative = $file.FullName.Substring($root.Length + 1).Replace('\', '/')
    $packaged.Add($relative)
    if ($explicit -contains $relative) { continue }
    $parent = $directoryRef; $path = ''
    $segments = $relative.Split('/')
    for ($i = 0; $i -lt $segments.Length - 1; $i++) {
      $path = if ($path) { "$path/$($segments[$i])" } else { $segments[$i] }
      if (-not $directories.ContainsKey($path)) {
        $child = $doc.CreateElement('Directory', $namespace)
        $child.SetAttribute('Id', (Get-RelayDeskStableId 'D_' $path)); $child.SetAttribute('Name', $segments[$i])
        $parent.AppendChild($child) | Out-Null; $directories[$path] = $child
      }
      $parent = $directories[$path]
    }
    $id = Get-RelayDeskStableId 'C_' $relative
    $component = $doc.CreateElement('Component', $namespace); $component.SetAttribute('Id', $id); $component.SetAttribute('Guid', '*')
    $entry = $doc.CreateElement('File', $namespace); $entry.SetAttribute('Id', (Get-RelayDeskStableId 'F_' $relative)); $entry.SetAttribute('Source', $file.FullName); $entry.SetAttribute('KeyPath', 'yes')
    $component.AppendChild($entry) | Out-Null; $parent.AppendChild($component) | Out-Null
    $reference = $doc.CreateElement('ComponentRef', $namespace); $reference.SetAttribute('Id', $id); $group.AppendChild($reference) | Out-Null
  }
  $doc.Save([IO.Path]::GetFullPath($OutputPath))
  $packaged | ConvertTo-Json | Set-Content -LiteralPath ($OutputPath + '.files.json') -Encoding UTF8
  return $packaged.Count
}

# Retry only Windows sharing/lock failures. Certificate, hash and trust errors fail immediately.
function Invoke-RelayDeskFileLockRetry {
  param(
    [Parameter(Mandatory)][scriptblock]$Operation,
    [Parameter(Mandatory)][string]$FilePath,
    [ValidateRange(1, 12)][int]$MaxAttempts = 8,
    [ValidateRange(0, 5000)][int]$RetryDelayMilliseconds = 1500
  )
  for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
    try { return (& $Operation) }
    catch {
      $failure = $_
      $locked = $false
      $exception = $failure.Exception
      while ($null -ne $exception) {
        if ($exception.HResult -eq -2147024864 -or $exception.HResult -eq -2147024863 -or
            $exception.Message -match 'being used by another process|sharing violation|lock violation|0x8007002[01]') { $locked = $true; break }
        $exception = $exception.InnerException
      }
      if (-not $locked) { throw }
      if ($attempt -eq $MaxAttempts) {
        throw "File remains locked after $MaxAttempts attempts: $FilePath. Close applications using this build folder, wait for the lock to clear, then rebuild. Original error: $($failure.Exception.Message)"
      }
      Write-Host "Temporary file lock; retrying signing/verification ($attempt/$MaxAttempts): $FilePath"
      if ($RetryDelayMilliseconds -gt 0) { Start-Sleep -Milliseconds $RetryDelayMilliseconds }
    }
  }
}

function Set-RelayDeskAuthenticodeSignature {
  param([Parameter(Mandatory)][string]$FilePath, [Parameter(Mandatory)]$Certificate)
  Invoke-RelayDeskFileLockRetry -FilePath $FilePath -Operation {
    $options = @{}
    if ($env:RELAYDESK_TIMESTAMP_SERVER) {
      $tsa = [uri]$env:RELAYDESK_TIMESTAMP_SERVER
      if (!$tsa.IsAbsoluteUri -or $tsa.Scheme -notin @('http','https') -or $tsa.UserInfo -or $tsa.Fragment) { throw 'Invalid timestamp server URL.' }
      $options.TimestampServer = $tsa.AbsoluteUri
    }
    $signature = Set-AuthenticodeSignature @options -FilePath $FilePath -Certificate $Certificate -HashAlgorithm SHA256 -ErrorAction Stop
    if ($signature.Status -ne 'Valid') { throw "Signing failed for ${FilePath}: $($signature.StatusMessage)" }
    $verified = Get-AuthenticodeSignature -FilePath $FilePath -ErrorAction Stop
    $expected = $Certificate.Thumbprint.Replace(' ', '').ToUpperInvariant()
    $actual = if ($verified.SignerCertificate) { $verified.SignerCertificate.Thumbprint.Replace(' ', '').ToUpperInvariant() } else { '' }
    if ($verified.Status -ne 'Valid' -or $actual -ne $expected) { throw "Signature verification failed for ${FilePath}: $($verified.StatusMessage)" }
    if ($options.Count -and !$verified.TimeStamperCertificate) { throw "Missing trusted timestamp for $FilePath" }
    return $verified
  }
}
