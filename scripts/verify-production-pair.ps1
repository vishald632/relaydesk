# Read-only validation on a trusted Windows release host. Never installs or publishes.
param(
  [Parameter(Mandatory)][string]$Candidate,
  [Parameter(Mandatory)][string]$Rollback,
  [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{40}$')][string]$Publisher
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
function Test-ReleaseDirectory([string]$Root) {
  $meta=Get-Content -LiteralPath (Join-Path $Root 'release.json') -Raw | ConvertFrom-Json
  if ($meta.version -notmatch '^\d+\.\d+\.\d+$' -or $meta.runtime -ne 'win-x64' -or
      $meta.serverUrl.TrimEnd('/') -ne 'https://support.printnexas.com' -or
      $meta.signingProfile -ne 'user-supplied' -or $meta.publisherThumbprint -ne $Publisher -or
      $meta.productionEligible -isnot [bool] -or !$meta.productionEligible -or
      $meta.signed -isnot [bool] -or !$meta.signed -or $meta.msi.signed -isnot [bool] -or !$meta.msi.signed) {
    throw 'Expected a production-qualified Windows release for this publisher and origin.'
  }
  foreach ($gate in 'windowsGraphicsCapture','hardwareH264Encoding','signedMsi','windows10Vm','windows11Vm','durableObjectBinding','nativeRealtimeTransport') {
    if ($meta.qualificationGates.$gate -isnot [bool] -or !$meta.qualificationGates.$gate) { throw "Missing qualification $gate" }
  }
  if ($meta.msi.file -ne "RelayDesk-$($meta.version)-win-x64.msi" -or $meta.bootstrap.file -ne 'RelayDesk-Bootstrap.exe') { throw 'Unexpected installer names.' }
  $files=@{'RelayDesk-Setup.exe'=$meta.sha256; $meta.msi.file=$meta.msi.sha256; $meta.bootstrap.file=$meta.bootstrap.sha256}
  foreach ($name in $files.Keys) {
    $path=Join-Path $Root $name
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $files[$name]) { throw "Hash mismatch for $name" }
    $sig=Get-AuthenticodeSignature -LiteralPath $path
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Thumbprint -ne $Publisher -or !$sig.TimeStamperCertificate) {
      throw "Invalid signature, publisher or timestamp for $name"
    }
  }
  return [version]$meta.version
}
$next=Test-ReleaseDirectory $Candidate
$prior=Test-ReleaseDirectory $Rollback
if ($prior -ge $next) { throw 'Rollback must be an earlier version.' }
Write-Output "Verified production installer files $prior -> $next. Device recovery still requires a physical test."
