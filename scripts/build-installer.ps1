$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host '[1/3] Packaging Electron app...'
pnpm exec electron-builder --win --dir

$exe = Join-Path $root 'release\win-unpacked\ARCANE BREAKER.exe'
if (-not (Test-Path $exe)) { throw "Packaged executable not found: $exe" }

Write-Host '[2/3] Applying Windows icon and version metadata...'
$rcedit = $env:RCEDIT
if (-not $rcedit) {
  $rcedit = Get-ChildItem "$env:LOCALAPPDATA\electron-builder\Cache\winCodeSign" -Recurse -Filter 'rcedit-x64.exe' -ErrorAction SilentlyContinue |
    Select-Object -First 1 -ExpandProperty FullName
}
if ($rcedit) {
  & $rcedit $exe `
    --set-icon "$root\build\icon.ico" `
    --set-file-version '1.6.0' `
    --set-product-version '1.6.0' `
    --set-version-string 'ProductName' 'ARCANE BREAKER' `
    --set-version-string 'FileDescription' 'ARCANE BREAKER' `
    --set-version-string 'CompanyName' 'Candy924' `
    --set-version-string 'LegalCopyright' 'Copyright © 2026 Candy924' `
    --set-version-string 'OriginalFilename' 'ARCANE BREAKER.exe'
  if ($LASTEXITCODE -ne 0) { throw "rcedit failed with exit code $LASTEXITCODE" }
} else {
  Write-Warning 'rcedit not found; the executable will keep the default Electron icon.'
}

Write-Host '[3/3] Building NSIS installer...'
$makensis = $env:MAKENSIS
if (-not $makensis) {
  $makensis = Get-ChildItem "$env:LOCALAPPDATA\electron-builder\Cache\nsis" -Recurse -Filter 'makensis.exe' -ErrorAction SilentlyContinue |
    Select-Object -First 1 -ExpandProperty FullName
}
if (-not $makensis) { throw 'makensis.exe not found. Install NSIS or set MAKENSIS.' }

& $makensis /V3 "$root\desktop\installer.nsi"
if ($LASTEXITCODE -ne 0) { throw "makensis failed with exit code $LASTEXITCODE" }

$installer = "$root\release\ARCANE-BREAKER-Setup-1.6.0.exe"
if (-not (Test-Path $installer)) { throw "Installer was not created: $installer" }

# NSIS 3.04 can fail to open its own archive from a non-ASCII path.
# Copy the installer to Downloads so it can be launched directly.
$portableOut = Join-Path $env:USERPROFILE 'Downloads\ARCANE-BREAKER-Setup-1.6.0.exe'
Copy-Item $installer $portableOut -Force
Write-Host "Installer ready: $installer"
Write-Host "Runnable copy:   $portableOut"
