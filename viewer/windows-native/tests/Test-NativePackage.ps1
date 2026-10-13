param([Parameter(Mandatory)][string]$Library)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -Path (Join-Path $PSScriptRoot 'NativePackageSmoke.cs')
[ViewerPackageSmoke]::Verify((Resolve-Path $Library).Path)
Write-Host 'Installed native library and receiver lifecycle passed.'
