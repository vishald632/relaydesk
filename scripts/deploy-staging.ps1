$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed. Staging setup stopped." }
}
Write-Host 'RelayDesk 2.5.33 — isolated Cloudflare staging setup'
Write-Host 'Creates staging resources in your existing Cloudflare account. Production is not targeted.'
Invoke-Checked 'npm.cmd' @('ci')
Invoke-Checked 'npm.cmd' @('install', '--no-save', '--package-lock=false', 'wrangler@4.150.0')
Invoke-Checked 'node.exe' @('scripts/deploy-staging.mjs')
