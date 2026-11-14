# ==============================================================================
# TraceBench Automated Windows One-Click Installer Builder
# Compiles release artifacts and packages using NSIS
# ==============================================================================

param(
    [string]$Version = "1.0.0"
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = (Resolve-Path "$ScriptDir\..\..").Path

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Building TraceBench One-Click Windows Installer v$Version" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Build Frontend Production Assets
Write-Host "`n[1/3] Building Frontend Production Dist..." -ForegroundColor Yellow
Push-Location "$ProjectRoot\frontend"
try {
    npm run build
} finally {
    Pop-Location
}

# 2. Build Backend Release Binary
Write-Host "`n[2/3] Building Rust Backend (Release Profile)..." -ForegroundColor Yellow
Push-Location "$ProjectRoot\backend"
try {
    & "$env:USERPROFILE\.cargo\bin\cargo.exe" build --release
} finally {
    Pop-Location
}

# 3. Create Output Directory
$OutputDir = "$ProjectRoot\dist-installer"
if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

# 4. Invoke NSIS Compiler
Write-Host "`n[3/3] Compiling One-Click Installer via NSIS (makensis)..." -ForegroundColor Yellow
$NsisExe = "C:\Program Files (x86)\NSIS\makensis.exe"
if (-not (Test-Path $NsisExe)) {
    $NsisCmd = Get-Command makensis -ErrorAction SilentlyContinue
    if ($NsisCmd) {
        $NsisExe = $NsisCmd.Source
    } else {
        throw "NSIS executable 'makensis.exe' not found at '$NsisExe' or in system PATH."
    }
}

Push-Location "$ScriptDir"
try {
    & $NsisExe "/DPRODUCT_VERSION=$Version" tracebench.nsi
} finally {
    Pop-Location
}

$InstallerPath = Join-Path $OutputDir "TraceBench-Setup-v$Version-x64.exe"
if (Test-Path $InstallerPath) {
    $SizeMb = [math]::Round((Get-Item $InstallerPath).Length / 1MB, 2)
    Write-Host "`n[SUCCESS] Installer built successfully!" -ForegroundColor Green
    Write-Host "  Target: $InstallerPath ($SizeMb MB)" -ForegroundColor Cyan
} else {
    throw "Installer binary was not generated."
}

