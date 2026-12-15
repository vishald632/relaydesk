param([ValidateSet('staging','local')][string]$Mode='staging',[string]$StateDirectory='')
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
function Invoke-Checked { param([string]$Program,[string[]]$Arguments) & $Program @Arguments; if($LASTEXITCODE -ne 0){throw "$Program failed. Review stopped; do not run a production deploy command."} }
Write-Host 'RelayDesk combined dashboard review 2.5.48 - production is not targeted.'
if(-not (Get-Command node.exe -ErrorAction SilentlyContinue)){throw 'Install Node.js 24 or newer first.'}
$versionText=& node.exe --version
if($LASTEXITCODE -ne 0 -or [int]($versionText.Trim().TrimStart('v').Split('.')[0]) -lt 24){throw 'Install Node.js 24 or newer first.'}
Invoke-Checked 'node.exe' @('scripts/dashboard-review.mjs','source')
Invoke-Checked 'npm.cmd' @('ci')
Invoke-Checked 'npm.cmd' @('run','build')
Invoke-Checked 'node.exe' @('scripts/dashboard-review.mjs','check')
Invoke-Checked 'node.exe' @('scripts/test-preview-config.mjs')
if($Mode -eq 'local'){
 Write-Host 'Synthetic local review: http://127.0.0.1:4178/owner/overview'
 Write-Host 'This uses disposable in-memory test accounts, not your real customers. Keep this window open; Ctrl+C stops review.'
 Invoke-Checked 'node.exe' @('scripts/saas-browser-server.mjs','--host','127.0.0.1','--port','4178','--strictPort')
 exit
}
if(-not $StateDirectory){
 $found=& node.exe scripts/dashboard-review.mjs locate 2>$null
 if($LASTEXITCODE -eq 0){$StateDirectory=($found | Out-String).Trim()}
 else{
  Write-Host 'Select the OLD RelayDesk preview folder. Its .relaydesk-preview directory contains the saved resource identity and private keys.'
  Add-Type -AssemblyName System.Windows.Forms
  $picker=New-Object System.Windows.Forms.FolderBrowserDialog
  $picker.Description='Select the OLD RelayDesk preview folder, or its .relaydesk-preview folder'
  if($picker.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK){throw 'No folder selected. No staging upload was made.'}
  $StateDirectory=$picker.SelectedPath
 }
}
if(Test-Path (Join-Path $StateDirectory '.relaydesk-preview/resources.json')){$StateDirectory=Join-Path $StateDirectory '.relaydesk-preview'}
Invoke-Checked 'node.exe' @('scripts/dashboard-review.mjs','locate',$StateDirectory)
$identity=& node.exe node_modules/wrangler/bin/wrangler.js whoami 2>&1 | Out-String
if($LASTEXITCODE -ne 0){throw 'Cloudflare sign-in could not be checked. Review the account connection and try again.'}
if($identity -match 'not authenticated'){Invoke-Checked 'node.exe' @('node_modules/wrangler/bin/wrangler.js','login')}
Invoke-Checked 'node.exe' @('scripts/dashboard-review.mjs','deploy',$StateDirectory)
