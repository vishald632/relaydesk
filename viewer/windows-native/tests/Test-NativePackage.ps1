param([Parameter(Mandatory)][string]$Library)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -Path (Join-Path $PSScriptRoot 'NativePackageSmoke.cs')
$offer = Get-Content (Join-Path $PSScriptRoot '../media/fixtures/mixed-codecs.sdp') -Raw
[ViewerPackageSmoke]::Verify((Resolve-Path $Library).Path, $offer)
Write-Host 'Installed native library, mixed-codec SDP negotiation and receiver lifecycle passed.'
