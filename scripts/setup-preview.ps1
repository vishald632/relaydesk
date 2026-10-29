$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed. Preview setup stopped." }
}
Write-Host 'RelayDesk isolated preview setup - production is not targeted.'
$versionText = & node.exe --version
if ($LASTEXITCODE -ne 0) { throw 'Node.js is required.' }
if ([int]($versionText.Trim().TrimStart('v').Split('.')[0]) -lt 24) { throw 'Install Node.js 24 or newer first.' }
Invoke-Checked 'npm.cmd' @('ci')
Invoke-Checked 'npm.cmd' @('run', 'build')
Invoke-Checked 'node.exe' @('scripts/test-preview-config.mjs')
Invoke-Checked 'node.exe' @('node_modules/wrangler/bin/wrangler.js', 'login')
Invoke-Checked 'npm.cmd' @('run', 'preview:setup')
