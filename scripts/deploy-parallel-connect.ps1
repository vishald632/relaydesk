$ErrorActionPreference = 'Stop'
$releaseRoot = $PSScriptRoot
if (-not (Test-Path (Join-Path $releaseRoot 'package.json'))) { $releaseRoot = Split-Path -Parent $PSScriptRoot }
Set-Location $releaseRoot
$wrangler = 'wrangler@4.150.0'
function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed. Deployment stopped." }
}
function Get-AppliedMigrations {
    $raw = & npx.cmd --yes $wrangler d1 execute DB --remote --command 'SELECT name FROM d1_migrations ORDER BY name' --json
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read production migration history.' }
    $response = ($raw -join "`n") | ConvertFrom-Json
    @($response | ForEach-Object { $_.results } | ForEach-Object { $_.name })
}
Write-Host 'RelayDesk 2.5.23 -> https://support.printnexas.com'
Write-Host 'This release overlaps browser and agent startup. It adds two connection-tracking columns after backing up D1.'
$manifest = Get-Content -Raw (Join-Path $releaseRoot 'release-sha256.json') | ConvertFrom-Json
foreach ($entry in $manifest.files.PSObject.Properties) {
    $path = Join-Path $releaseRoot $entry.Name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw ('Release file missing: ' + $entry.Name) }
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $entry.Value) { throw ('Release file changed: ' + $entry.Name + '. Extract a fresh ZIP.') }
}
if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) { throw 'Install Node.js 24 or later and reopen PowerShell.' }
$nodeVersion = & node.exe --version
if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.') { throw 'Cannot determine Node.js version.' }
if ([int]$Matches[1] -lt 24) { throw 'Node.js 24 or later is required.' }
Write-Host '1/6 Validate release...'
Invoke-Checked 'npm.cmd' @('ci')
Invoke-Checked 'npm.cmd' @('run', 'check')
Write-Host '2/6 Sign in to Cloudflare...'
Invoke-Checked 'npx.cmd' @('--yes', $wrangler, 'login')
Invoke-Checked 'npx.cmd' @('--yes', $wrangler, 'whoami')
Write-Host '3/6 Check existing schema (read only)...'
$applied = @(Get-AppliedMigrations)
$required = @(Get-ChildItem (Join-Path $releaseRoot 'drizzle') -Filter '*.sql' | ForEach-Object { $_.Name })
$missing = @($required | Where-Object { $_ -notin $applied })
$unexpected = @($missing | Where-Object { $_ -ne '0021_parallel_viewer_transport.sql' })
if ($unexpected.Count -gt 0) { throw ('Earlier migrations missing: ' + ($unexpected -join ', ') + '. Stopped; install the preceding release first.') }
Write-Host '4/6 Back up production database and validate deployment...'
$backupDirectory = Join-Path $releaseRoot 'backups'
New-Item -ItemType Directory -Path $backupDirectory -Force | Out-Null
$backup = Join-Path $backupDirectory ('relaydesk-before-2.5.23-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.sql')
Invoke-Checked 'npx.cmd' @('--yes', $wrangler, 'd1', 'export', 'DB', '--remote', '--output', $backup)
if (-not (Test-Path -LiteralPath $backup) -or (Get-Item -LiteralPath $backup).Length -eq 0) { throw 'Backup missing or empty. Deployment stopped.' }
Write-Host "Backup saved: $backup"
Invoke-Checked 'npx.cmd' @('--yes', $wrangler, 'deploy', '--dry-run')
Write-Host '5/6 Apply additive transport migration 0021 if missing...'
if ($missing.Count -gt 0) { Invoke-Checked 'npx.cmd' @('--yes', $wrangler, 'd1', 'migrations', 'apply', 'DB', '--remote') }
$applied = @(Get-AppliedMigrations)
$remaining = @($required | Where-Object { $_ -notin $applied })
if ($remaining.Count -gt 0) { throw ('Schema verification failed: ' + ($remaining -join ', ')) }
Write-Host '6/6 Publish dashboard 2.5.23...'
Invoke-Checked 'npx.cmd' @('--yes', $wrangler, 'deploy')
Write-Host 'Deployment completed. Refresh /admin and confirm Dashboard 2.5.23.'
Write-Host 'Keep Agent 2.6.14. No Windows installer was replaced.'
Write-Host 'Your existing Worker secrets are retained. See docs/parallel-connect.md.'
Write-Host 'Compare cold and warm connection startup timing, then test mouse, keyboard, clipboard and file transfer.'
Write-Host 'Keep database backups private. No email credentials were included in this release.'
