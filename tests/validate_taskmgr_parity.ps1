# ==============================================================================
#  TraceBench Sustained Multi-Period Task Manager Parity & Overhead Validation
# ==============================================================================
param(
    [string]$BaseUrl = "http://127.0.0.1:4820",
    [int]$DurationSeconds = 15
)

$ErrorActionPreference = "Stop"
$PassCount = 0
$FailCount = 0

function Assert-Test([string]$TestName, [bool]$Condition, [string]$Details = "") {
    if ($Condition) {
        Write-Host "  [PASS] $TestName" -ForegroundColor Green
        if ($Details) { Write-Host "         $Details" -ForegroundColor DarkGray }
        $script:PassCount++
    } else {
        Write-Host "  [FAIL] $TestName" -ForegroundColor Red
        if ($Details) { Write-Host "         $Details" -ForegroundColor Yellow }
        $script:FailCount++
    }
}

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  TRACEBENCH ${DurationSeconds}s TASK MANAGER PARITY & CPU VALIDATION" -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# Ensure engine is monitoring PID 0
Invoke-RestMethod -Uri "$BaseUrl/api/monitor/select" -Method Post -ContentType "application/json" -Body '{"pid":0}' | Out-Null

$tbProc = Get-Process -Name "tracebench_backend" -ErrorAction Stop
$cores = [Environment]::ProcessorCount
$startCpu = $tbProc.CPU
$sw = [System.Diagnostics.Stopwatch]::StartNew()

$tbOsCpuSamples = @()
$winOsCpuSamples = @()
$tbMemSamples = @()
$winMemSamples = @()

Write-Host "`nCollecting ${DurationSeconds}s sustained samples (TraceBench vs Windows Task Manager counters)..." -ForegroundColor Yellow

for ($i = 1; $i -le $DurationSeconds; $i++) {
    # Windows Task Manager equivalent OS % Processor Time + OS RAM
    $winCpu = (Get-Counter '\Processor(_Total)\% Processor Time').CounterSamples[0].CookedValue
    $winOsCpuSamples += [double]$winCpu

    $tbProc.Refresh()
    $winMemSamples += [double]($tbProc.WorkingSet64)

    $hist = Invoke-RestMethod -Uri "$BaseUrl/api/telemetry/history?pids=0" -Method Get
    $arr = $hist.'0'
    if ($arr -and $arr.Count -gt 0) {
        $last = $arr[$arr.Count - 1]
        $tbOsCpuSamples += [double]$last.cpu_total_pct
    }

    $procRes = Invoke-RestMethod -Uri "$BaseUrl/api/processes" -Method Get
    $tbApi = $procRes.processes | Where-Object { $_.pid -eq $tbProc.Id } | Select-Object -First 1
    if ($tbApi) {
        $tbMemSamples += [double]$tbApi.memory_rss
    }

    Write-Host ("  [{0,2}/{1}] WinOS={2,5:N1}%  TraceBenchOS={3,5:N1}%  TB_RAM={4,5:N1}MB" -f $i, $DurationSeconds, $winCpu, $tbOsCpuSamples[-1], ($tbProc.WorkingSet64 / 1MB)) -ForegroundColor Gray
    Start-Sleep -Milliseconds 500
}

$sw.Stop()
$tbProc.Refresh()
$endCpu = $tbProc.CPU
$sustainedBackendCpuPct = (($endCpu - $startCpu) / $sw.Elapsed.TotalSeconds / $cores) * 100.0

$avgWinOs = ($winOsCpuSamples | Measure-Object -Average).Average
$avgTbOs = ($tbOsCpuSamples | Measure-Object -Average).Average
$osCpuDelta = [math]::Abs($avgWinOs - $avgTbOs)

$avgWinMemMb = (($winMemSamples | Measure-Object -Average).Average) / 1MB
$avgTbMemMb = (($tbMemSamples | Measure-Object -Average).Average) / 1MB
$memDeltaMb = [math]::Abs($avgWinMemMb - $avgTbMemMb)

Write-Host "`n[Parity & Sustained Overhead Assertions]" -ForegroundColor Yellow
Assert-Test "Sustained ${DurationSeconds}-sample TraceBench backend CPU < 0.5%" ($sustainedBackendCpuPct -lt 0.5) ("Sustained avg over $([math]::Round($sw.Elapsed.TotalSeconds,1))s: $([math]::Round($sustainedBackendCpuPct, 3))% (Limit: 0.5%)")
Assert-Test "OS Total CPU matches Windows Task Manager counter (delta <= 12%)" ($osCpuDelta -le 12.0) ("WinOS Avg=$([math]::Round($avgWinOs,1))% vs TraceBench Avg=$([math]::Round($avgTbOs,1))% (Delta=$([math]::Round($osCpuDelta,1))%)")
Assert-Test "Process Working Set RSS matches Windows Task Manager (delta <= 5 MB)" ($memDeltaMb -le 5.0) ("Win WorkingSet=$([math]::Round($avgWinMemMb,1))MB vs TraceBench RSS=$([math]::Round($avgTbMemMb,1))MB")

Write-Host "`n=================================================================" -ForegroundColor Cyan
Write-Host "  Total Tests: $($PassCount + $FailCount) | Passed: $PassCount | Failed: $FailCount" -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
if ($FailCount -gt 0) { exit 1 } else { exit 0 }
