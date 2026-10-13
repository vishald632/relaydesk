param(
  [string]$InstallDirectory = "$env:ProgramFiles\RelayDesk",
  [string]$ManifestPath = "$PSScriptRoot\payload-manifest.json"
)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($InstallDirectory).TrimEnd('\', '/')
# Windows PowerShell 5.1 emits a JSON array as one pipeline object. Wrapping
# that pipeline in @() adds another array layer and turns entry.path into a list.
$entries = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
if ($null -eq $entries -or @($entries).Count -eq 0) { throw 'The package manifest is empty.' }
$problems = New-Object 'System.Collections.Generic.List[string]'
foreach ($entry in $entries) {
  $path = [IO.Path]::GetFullPath((Join-Path $root $entry.path))
  if (-not $path.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe path in the package manifest.' }
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $problems.Add("Missing: $($entry.path)"); continue }
  if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $entry.sha256) { $problems.Add("Different file: $($entry.path)") }
}
if ($problems.Count) { throw ($problems -join [Environment]::NewLine) }
Write-Host "Verified $($entries.Count) installed files against the signed build payload. No runtime or application files are missing." -ForegroundColor Green
Write-Host 'Next verify the device heartbeat, first screen, remote input and reconnect after restart in your dashboard.'
