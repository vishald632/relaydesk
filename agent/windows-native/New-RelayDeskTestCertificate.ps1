param(
  [string]$Subject = "CN=RelayDesk Development Test",
  [string]$FriendlyName = "RelayDesk Development Test Signing",
  [ValidateRange(30, 825)]
  [int]$ValidityDays = 365,
  [ValidateSet("None", "CurrentUser", "LocalMachine")]
  [string]$TrustScope = "CurrentUser",
  [string]$ExportDirectory = "$PSScriptRoot\artifacts\test-signing",
  [switch]$ForceNew
)

$ErrorActionPreference = "Stop"
# -CodeSigningCert already filters the certificate store by code-signing EKU.
# EnhancedKeyUsageList.ObjectId can be a string rather than an Oid object.
# Avoid dereferencing its .Value property; it differs across Windows providers.

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw "RelayDesk test certificates can only be created on Windows."
}

if ($TrustScope -eq "LocalMachine") {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = [Security.Principal.WindowsPrincipal]::new($identity)
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "LocalMachine trust requires an Administrator PowerShell window. Use -TrustScope CurrentUser for a non-elevated test build."
  }
}

$certificate = $null
if (-not $ForceNew) {
  $certificate = Get-ChildItem "Cert:\CurrentUser\My" -CodeSigningCert |
    Where-Object {
      $_.Subject -eq $Subject -and
      $_.HasPrivateKey -and
      $_.NotAfter -gt (Get-Date).AddDays(30)
    } |
    Sort-Object NotAfter -Descending |
    Select-Object -First 1
}

if (-not $certificate) {
  $certificate = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $Subject `
    -FriendlyName $FriendlyName `
    -CertStoreLocation "Cert:\CurrentUser\My" `
    -HashAlgorithm SHA256 `
    -KeyAlgorithm RSA `
    -KeyLength 3072 `
    -KeyExportPolicy NonExportable `
    -NotAfter (Get-Date).AddDays($ValidityDays)
  Write-Host "Created a non-exportable RelayDesk development signing certificate."
} else {
  Write-Host "Reusing the existing RelayDesk development signing certificate."
}

New-Item -ItemType Directory -Path $ExportDirectory -Force | Out-Null
$publicCertificatePath = Join-Path $ExportDirectory "RelayDesk-Development-Test.cer"
Export-Certificate -Cert $certificate -FilePath $publicCertificatePath -Force | Out-Null

if ($TrustScope -ne "None") {
  $rootStore = "Cert:\$TrustScope\Root"
  $publisherStore = "Cert:\$TrustScope\TrustedPublisher"
  Import-Certificate -FilePath $publicCertificatePath -CertStoreLocation $rootStore | Out-Null
  Import-Certificate -FilePath $publicCertificatePath -CertStoreLocation $publisherStore | Out-Null
  Write-Host "Trusted the public certificate in the $TrustScope Root and TrustedPublisher stores for controlled testing only."
}

$metadata = [ordered]@{
  purpose = "RelayDesk controlled development testing only"
  subject = $certificate.Subject
  thumbprint = $certificate.Thumbprint
  notBefore = $certificate.NotBefore.ToUniversalTime().ToString("O")
  notAfter = $certificate.NotAfter.ToUniversalTime().ToString("O")
  trustScope = $TrustScope
  publicCertificate = $publicCertificatePath
  privateKeyExportable = $false
  productionEligible = $false
}
$metadataPath = Join-Path $ExportDirectory "test-certificate.json"
$metadata | ConvertTo-Json | Set-Content -LiteralPath $metadataPath -Encoding UTF8

Write-Warning "This certificate is not publicly trusted and must never be used for a public RelayDesk release."
[pscustomobject]@{
  Certificate = $certificate
  Thumbprint = $certificate.Thumbprint
  PublicCertificatePath = $publicCertificatePath
  MetadataPath = $metadataPath
  TrustScope = $TrustScope
}
