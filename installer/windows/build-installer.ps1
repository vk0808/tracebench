# Builds the Windows release: NSIS installer, single-file portable exe and portable zip.
# The version is read from backend\Cargo.toml.
param(
    [ValidateSet("all", "installer", "portable")]
    [string]$Only = "all",
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path "$PSScriptRoot\..\..").Path

$match = Select-String -Path "$Root\backend\Cargo.toml" -Pattern '^version = "(.+)"' | Select-Object -First 1
if (-not $match) { throw "No version in backend\Cargo.toml" }
$Version = $match.Matches[0].Groups[1].Value
Write-Host "TraceBench $Version" -ForegroundColor Cyan

$TargetDir = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { "target" }
if (-not [IO.Path]::IsPathRooted($TargetDir)) { $TargetDir = Join-Path "$Root\backend" $TargetDir }
$BackendExe = Join-Path $TargetDir "release\tracebench_backend.exe"

function Invoke-Step([string]$What, [scriptblock]$Command) {
    Write-Host "`n== $What" -ForegroundColor Yellow
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "$What failed with exit code $LASTEXITCODE" }
}

if (-not $SkipBuild) {
    Push-Location "$Root\frontend"
    try { Invoke-Step "Frontend" { npm run build } } finally { Pop-Location }
    Push-Location "$Root\backend"
    try { Invoke-Step "Backend" { & "$env:USERPROFILE\.cargo\bin\cargo.exe" build --release --jobs 2 } } finally { Pop-Location }
}
if (-not (Test-Path $BackendExe)) { throw "Missing $BackendExe" }
if (-not (Test-Path "$Root\frontend\dist\index.html")) { throw "Missing frontend\dist; build the frontend first" }
$built = (Get-Item $BackendExe).VersionInfo.ProductVersion
if ($built -ne $Version) { throw "$BackendExe is version '$built', not $Version; rebuild it" }

$Output = "$Root\dist-installer"
New-Item -ItemType Directory -Force $Output | Out-Null

$Nsis = "C:\Program Files (x86)\NSIS\makensis.exe"
if (-not (Test-Path $Nsis)) { $Nsis = (Get-Command makensis -ErrorAction Stop).Source }

$artifacts = @()
if ($Only -ne "portable") {
    Invoke-Step "Installer" { & $Nsis /V2 "/DPRODUCT_VERSION=$Version" "/DBACKEND_EXE=$BackendExe" "$PSScriptRoot\tracebench.nsi" }
    $artifacts += "$Output\TraceBench-Setup-v$Version-x64.exe"
}
if ($Only -ne "installer") {
    Invoke-Step "Portable exe" { & $Nsis /V2 "/DPRODUCT_VERSION=$Version" "/DBACKEND_EXE=$BackendExe" "$PSScriptRoot\portable.nsi" }
    $artifacts += "$Output\TraceBench-Portable-v$Version-x64.exe"

    Write-Host "`n== Portable zip" -ForegroundColor Yellow
    $Stage = "$Root\dist-portable\TraceBench-v$Version-Portable"
    if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force }
    New-Item -ItemType Directory -Force $Stage | Out-Null
    Copy-Item $BackendExe "$Stage\TraceBench.exe"
    Copy-Item "$Root\frontend\dist" "$Stage\dist" -Recurse
    @"
TraceBench $Version (portable, Windows x64)

Run TraceBench.exe. It opens http://127.0.0.1:4820 in your browser.
Close its console window to stop it.

Recordings (tracebench.db) and memory dumps are kept in this folder.
TraceBench.exe --no-open starts it without opening the browser.
"@ | Set-Content "$Stage\README-PORTABLE.txt" -Encoding ASCII
    $Zip = "$Output\TraceBench-Portable-v$Version-x64.zip"
    Compress-Archive -Path $Stage -DestinationPath $Zip -Force
    $artifacts += $Zip
}

Write-Host ""
foreach ($file in $artifacts) {
    "{0}  ({1:N1} MB)" -f $file, ((Get-Item $file).Length / 1MB) | Write-Host -ForegroundColor Green
}
