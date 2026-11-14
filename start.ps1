Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "  TraceBench: Ultra-Low Overhead Process & Benchmark Profiler" -ForegroundColor Green
Write-Host "  100ms Native Engine (Rust) | Multi-App Live Benchmark | Enterprise UI" -ForegroundColor DarkCyan
Write-Host "======================================================================" -ForegroundColor Cyan

$ScriptDir = $PSScriptRoot
if (-not $ScriptDir) {
    $ScriptDir = (Get-Location).Path
}

$BackendDir = Join-Path $ScriptDir "backend"
$BackendReleaseExe = Join-Path $BackendDir "target\release\tracebench_backend.exe"
$BackendDebugExe = Join-Path $BackendDir "target\debug\tracebench_backend.exe"

$BackendExe = if (Test-Path $BackendReleaseExe) { $BackendReleaseExe } else { $BackendDebugExe }

if (-not (Test-Path $BackendExe)) {
    Write-Host "[BUILD] Compiling Rust native engine..." -ForegroundColor Yellow
    Push-Location $BackendDir
    & "$env:USERPROFILE\.cargo\bin\cargo.exe" build --jobs 2
    Pop-Location
    $BackendExe = $BackendDebugExe
}

Write-Host "[1/2] Launching Rust Native Poller on http://127.0.0.1:4820..." -ForegroundColor Cyan
$BackendProc = Start-Process -FilePath $BackendExe -WorkingDirectory $BackendDir -PassThru -WindowStyle Hidden

Write-Host "[2/2] Launching Vite Frontend on http://localhost:5173..." -ForegroundColor Cyan
Push-Location (Join-Path $ScriptDir "frontend")
try {
    npm run dev
} finally {
    Write-Host "`n[CLEANUP] Gracefully shutting down Rust telemetry core (PID: $($BackendProc.Id))..." -ForegroundColor Yellow
    Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
    Pop-Location
    Write-Host "[STATUS] All processes terminated cleanly." -ForegroundColor Green
}
