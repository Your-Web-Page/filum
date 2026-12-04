# Sign, verify and pack the Windows portable build (the Portable workflow).
# Nothing is packed unless the signature verifies: a missing certificate, a
# failed timestamp or an untrusted signature stops the run before the ZIP is
# written. Called by .github/workflows/portable.yml after the Tauri build.

[CmdletBinding()]
param(
  [string]$Exe = "",
  [Parameter(Mandatory = $true)][string]$Pfx,
  [string]$Password = $env:WINDOWS_CERT_PASSWORD,
  [string]$Version = "",
  [string]$OutDir = "target/portable",
  [string]$Subject = "",
  [string]$TimestampUrl = "",
  [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Stop-Build([string]$Message) {
  throw $Message
}

if (-not $CheckOnly -and -not (Test-Path -LiteralPath $Exe -PathType Leaf)) { Stop-Build "The app was not built: $Exe is missing." }
if (-not (Test-Path -LiteralPath $Pfx -PathType Leaf)) { Stop-Build "The signing certificate was not found: $Pfx" }
if ([string]::IsNullOrWhiteSpace($Password)) { Stop-Build "WINDOWS_CERT_PASSWORD is empty; the portable build is not published unsigned." }
if ([string]::IsNullOrWhiteSpace($TimestampUrl)) {
  $TimestampUrl = if ([string]::IsNullOrWhiteSpace($env:WINDOWS_TIMESTAMP_URL)) { "http://timestamp.digicert.com" } else { $env:WINDOWS_TIMESTAMP_URL }
}

# open the PFX first: a wrong password, an expired certificate or a certificate
# without code signing fails here, before any signing or packing
$certificate = $null
try {
  $certificate = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new(
    $Pfx,
    $Password,
    [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet
  )
} catch {
  try {
    $certificate = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($Pfx, $Password)
  } catch {
    Stop-Build "The signing certificate could not be opened with WINDOWS_CERT_PASSWORD; nothing is published."
  }
}
if (-not $certificate.HasPrivateKey) { Stop-Build "The signing certificate has no private key; use an exportable PFX." }
if ($certificate.NotAfter -lt (Get-Date)) {
  Stop-Build "The signing certificate expired on $($certificate.NotAfter.ToString('yyyy-MM-dd')); use a current certificate."
}
$codeSigning = "1.3.6.1.5.5.7.3.3"
$usages = @()
$ekuExtension = $certificate.Extensions | Where-Object { $_.Oid.Value -eq "2.5.29.37" } | Select-Object -First 1
if ($ekuExtension) {
  try {
    $usages = @(([System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]$ekuExtension).EnhancedKeyUsages | ForEach-Object { $_.Value })
  } catch {
    Stop-Build "The certificate's enhanced key usage could not be read; nothing is published."
  }
}
# no EKU means every purpose, which Windows accepts for code signing
if ($usages.Count -gt 0 -and -not ($usages -contains $codeSigning)) {
  Stop-Build "The certificate is not a code-signing certificate; nothing is published."
}
if (-not [string]::IsNullOrWhiteSpace($Subject) -and $certificate.Subject.IndexOf($Subject, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
  Stop-Build "The certificate's subject does not contain '$Subject': $($certificate.Subject)"
}
$certificate.Dispose()

if ($CheckOnly) {
  Write-Output "The signing certificate is usable."
  return
}

# signtool ships with the Windows SDK, not always on PATH
$signtool = $null
$fromEnv = [Environment]::GetEnvironmentVariable("SIGNTOOL_PATH")
if (-not [string]::IsNullOrWhiteSpace($fromEnv)) { $signtool = $fromEnv }
if (-not $signtool) {
  $command = Get-Command signtool.exe -ErrorAction SilentlyContinue
  if ($command) { $signtool = $command.Source }
}
if (-not $signtool) {
  $kits = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"
  if (Test-Path -LiteralPath $kits) {
    $signtool = Get-ChildItem -LiteralPath $kits -Filter signtool.exe -Recurse -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match '\\x64\\signtool\.exe$' } |
      Sort-Object -Property FullName -Descending |
      Select-Object -First 1 -ExpandProperty FullName
  }
}
if (-not $signtool -or -not (Test-Path -LiteralPath $signtool)) {
  Stop-Build "signtool.exe was not found. Install the Windows SDK, or set SIGNTOOL_PATH."
}

$exePath = (Resolve-Path -LiteralPath $Exe).Path
Write-Host "Signing $exePath"
& $signtool sign /fd SHA256 /f $Pfx /p $Password /tr $TimestampUrl /td SHA256 /d "Filum" $exePath
if ($LASTEXITCODE -ne 0) { Stop-Build "signtool sign failed (exit $LASTEXITCODE); nothing is published unsigned." }

Write-Host "Verifying the signature"
& $signtool verify /pa /all $exePath
if ($LASTEXITCODE -ne 0) { Stop-Build "signtool verify failed (exit $LASTEXITCODE); the exe is not a trusted signed build." }

$signature = Get-AuthenticodeSignature -LiteralPath $exePath
if ($signature.Status -ne [System.Management.Automation.SignatureStatus]::Valid) {
  Stop-Build "The Authenticode status is $($signature.Status), not Valid."
}
if (-not $signature.SignerCertificate) { Stop-Build "The exe has no signer certificate." }
if (-not $signature.TimeStamperCertificate) { Stop-Build "The signature has no timestamp; sign again with a reachable timestamp server." }
if (-not [string]::IsNullOrWhiteSpace($Subject) -and $signature.SignerCertificate.Subject.IndexOf($Subject, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
  Stop-Build "The certificate's subject does not contain '$Subject': $($signature.SignerCertificate.Subject)"
}

if ([string]::IsNullOrWhiteSpace($Version)) {
  $config = Get-Content -LiteralPath "src-tauri/tauri.conf.json" -Raw | ConvertFrom-Json
  $Version = [string]$config.version
}
if ([string]::IsNullOrWhiteSpace($Version)) { Stop-Build "The app version is empty." }
$fileVersion = $Version -replace '[\\/:*?"<>|]', '-'

$out = [IO.Path]::GetFullPath($OutDir)
New-Item -ItemType Directory -Force -Path $out | Out-Null
# the workflow uploads these exact names: never leave an older run's files behind
Get-ChildItem -LiteralPath $out -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -eq "SHA256SUMS.txt" -or $_.Name -match '^Filum-.*-windows-x64-portable\.zip$' } |
  Remove-Item -Force
$tempRoot = if ([string]::IsNullOrWhiteSpace($env:RUNNER_TEMP)) { [IO.Path]::GetTempPath() } else { $env:RUNNER_TEMP }
$stage = Join-Path $tempRoot ("filum-stage-" + [Guid]::NewGuid().ToString("N"))
$check = Join-Path $tempRoot ("filum-check-" + [Guid]::NewGuid().ToString("N"))
$zip = Join-Path $out "Filum-$fileVersion-windows-x64-portable.zip"

try {
  New-Item -ItemType Directory -Force -Path $stage | Out-Null
  Copy-Item -LiteralPath $exePath -Destination (Join-Path $stage "Filum.exe")
  Copy-Item -LiteralPath "LICENSE" -Destination (Join-Path $stage "LICENSE")
  $readme = @"
Filum $Version — portable Windows build

Run Filum.exe — there is no installer.

Requires Windows 10 or 11 with the WebView2 runtime: Windows 11 includes it;
on older versions install the Evergreen runtime.

The executable was signed and verified before this archive was written. Check it
again with:
  signtool verify /pa Filum.exe
or in PowerShell:
  Get-AuthenticodeSignature .\Filum.exe

Signature: $($signature.SignerCertificate.Subject)
"@
  Set-Content -LiteralPath (Join-Path $stage "README.txt") -Value $readme -Encoding utf8
  if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
  Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip -CompressionLevel Optimal

  # the copy inside the archive is the one people run: verify it too
  Expand-Archive -LiteralPath $zip -DestinationPath $check -Force
  $packed = Join-Path $check "Filum.exe"
  & $signtool verify /pa /all $packed
  if ($LASTEXITCODE -ne 0) { Stop-Build "The packaged executable no longer verifies." }
  $packedSignature = Get-AuthenticodeSignature -LiteralPath $packed
  if ($packedSignature.Status -ne [System.Management.Automation.SignatureStatus]::Valid) {
    Stop-Build "The packaged executable's Authenticode status is $($packedSignature.Status)."
  }

  $zipHash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
  $exeHash = (Get-FileHash -LiteralPath $packed -Algorithm SHA256).Hash.ToLowerInvariant()
  # LF, so `sha256sum -c SHA256SUMS.txt` works on Linux and macOS too
  $sumsPath = Join-Path $out "SHA256SUMS.txt"
  [IO.File]::WriteAllText($sumsPath, "$zipHash  $(Split-Path -Path $zip -Leaf)`n$exeHash  Filum.exe`n", [Text.Encoding]::ASCII)

  Write-Host "Portable archive: $zip"
  Write-Host "SHA-256: $zipHash"
  Write-Host "Signed by: $($signature.SignerCertificate.Subject)"
  Write-Output "portable_zip=$zip"
  Write-Output "portable_sha256=$zipHash"
}
finally {
  foreach ($dir in @($stage, $check)) {
    if ($dir -and (Test-Path -LiteralPath $dir)) { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
  }
}
