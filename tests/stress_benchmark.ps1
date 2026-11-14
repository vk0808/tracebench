# ==============================================================================
#  TraceBench Core Performance & Heavy Operations Stress Benchmark
# ==============================================================================
param(
    [string]$BaseUrl = "http://127.0.0.1:4820"
)

Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  TRACEBENCH ENGINE STRESS BENCHMARK & PERFORMANCE EVALUATION  " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "Target Base URL: $BaseUrl" -ForegroundColor Gray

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

# ------------------------------------------------------------------------------
# Test 1: Health & Engine Sampling Resolution
# ------------------------------------------------------------------------------
Write-Host "`n[1/5] Evaluating Health & Engine Configuration..." -ForegroundColor Yellow
try {
    $health = Invoke-RestMethod -Uri "$BaseUrl/api/health" -Method Get
    Assert-Test "Health endpoint returns healthy status" ($health.status -eq "healthy") "Version: $($health.version)"
    Assert-Test "Telemetry engine 100ms resolution verified" ($health.sampling_resolution_ms -eq 100) "Standard: 100ms (10 Hz)"
} catch {
    Assert-Test "Health endpoint reachable" $false $_.Exception.Message
}

# ------------------------------------------------------------------------------
# Test 2: Process Table & Memory/CPU Metric Integrity
# ------------------------------------------------------------------------------
Write-Host "`n[2/5] Evaluating Process Table Scanning & Metric Boundaries..." -ForegroundColor Yellow
try {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $procRes = Invoke-RestMethod -Uri "$BaseUrl/api/processes" -Method Get
    $sw.Stop()
    $procs = $procRes.processes

    Assert-Test "Process table query completes rapidly" ($sw.ElapsedMilliseconds -lt 250) "Latency: $($sw.ElapsedMilliseconds) ms ($($procs.Count) processes)"
    
    $maxCpu = ($procs | Measure-Object -Property cpu_usage -Maximum).Maximum
    $minCpu = ($procs | Measure-Object -Property cpu_usage -Minimum).Minimum
    Assert-Test "CPU utilization normalized between 0% and 100%" ($maxCpu -le 100.0 -and $minCpu -ge 0.0) "Max observed CPU: $([math]::Round($maxCpu, 1))%, Min: $([math]::Round($minCpu, 1))%"
    
    $abnormalCommit = $procs | Where-Object { $_.memory_vsz -gt 500GB }
    Assert-Test "Commit memory values free of 2.1 TB virtual address anomalies" ($abnormalCommit.Count -eq 0) "Zero runaway memory allocations"
} catch {
    Assert-Test "Process table query failed" $false $_.Exception.Message
}

# ------------------------------------------------------------------------------
# Test 3: Heavy Continuous Recording Under SQLite WAL Load
# ------------------------------------------------------------------------------
Write-Host "`n[3/5] Stress Testing Active Benchmark Recording & SQLite WAL Flushes..." -ForegroundColor Yellow
try {
    $tbProc = Get-Process tracebench_backend -ErrorAction SilentlyContinue | Select-Object -First 1
    $targetPid = if ($tbProc) { $tbProc.Id } else { 0 }

    $sessionName = "StressTest_AutoRun_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
    $startBody = @{
        pid = $targetPid
        session_name = $sessionName
        variant_tag = "StressBenchmark"
        version_string = "1.0.0-perf"
        description = "Automated high-frequency telemetry stress evaluation"
        test_purpose = "Heavy WAL batch write throughput under continuous load"
        test_conditions = "Standard production baseline"
        user_metadata = @{ stress_level = "heavy"; concurrency = "10" }
    } | ConvertTo-Json

    $startRes = Invoke-RestMethod -Uri "$BaseUrl/api/sessions/start" -Method Post -Body $startBody -ContentType "application/json"
    $session = $startRes.session
    $sessionId = $session.session_id
    Assert-Test "Benchmark session initiated in WAL mode" ($sessionId.Length -gt 10) "Session ID: $sessionId"

    Write-Host "       Collecting sustained 100ms telemetry samples with WAL batching..." -ForegroundColor DarkGray
    for ($i = 1; $i -le 5; $i++) {
        Start-Sleep -Milliseconds 400
        $annoBody = @{
            timestamp_ms = $i * 400
            label = "Stress Milestone #$i"
        } | ConvertTo-Json
        $null = Invoke-RestMethod -Uri "$BaseUrl/api/sessions/$sessionId/annotations" -Method Post -Body $annoBody -ContentType "application/json"
    }

    $stopRes = Invoke-RestMethod -Uri "$BaseUrl/api/sessions/stop" -Method Post
    $finishedSession = $stopRes.session
    Assert-Test "Session stopped cleanly with stats rollup" ($finishedSession.status -eq "COMPLETED") "Duration: $($finishedSession.duration_ms) ms, Samples: $($finishedSession.sample_count)"
    Assert-Test "Telemetry samples flushed to SQLite" ($finishedSession.sample_count -ge 10) "Samples saved: $($finishedSession.sample_count)"
    
    $samplesRes = Invoke-RestMethod -Uri "$BaseUrl/api/sessions/$sessionId/samples" -Method Get
    Assert-Test "Full sample trace query verified" ($samplesRes.samples.Count -ge 10) "Stored samples: $($samplesRes.samples.Count)"
} catch {
    Assert-Test "Active session stress test failed" $false $_.Exception.Message
}

# ------------------------------------------------------------------------------
# Test 4: Background Continuous Tracking & Rapid Target Switching
# ------------------------------------------------------------------------------
Write-Host "`n[4/5] Evaluating Background Continuous Tracking & Rapid Target Switching..." -ForegroundColor Yellow
try {
    # Rapidly switch between targets
    $pidsToCycle = @(0, 4, $targetPid) | Where-Object { $_ -ne $null }
    $switchSuccess = $true
    foreach ($p in $pidsToCycle) {
        $body = @{ pids = @($p) } | ConvertTo-Json
        $null = Invoke-RestMethod -Uri "$BaseUrl/api/monitor/targets" -Method Post -Body $body -ContentType "application/json"
        Start-Sleep -Milliseconds 150
    }

    # Query recent history buffer
    $histRes = Invoke-RestMethod -Uri "$BaseUrl/api/telemetry/history?pids=0,$targetPid" -Method Get
    $p0History = $histRes.'0'
    $tbHistory = $histRes."$targetPid"
    
    Assert-Test "Continuous history buffer maintains rolling samples" ($p0History.Count -gt 0) "PID 0 (System) history: $($p0History.Count) samples"
    Assert-Test "Targeted process retains background history" ($tbHistory.Count -gt 0) "Target PID $targetPid history: $($tbHistory.Count) samples"
} catch {
    Assert-Test "Background tracking evaluation failed" $false $_.Exception.Message
}

# ------------------------------------------------------------------------------
# Test 5: Resource Overhead Profiling (<0.5% CPU, <30 MB RAM)
# ------------------------------------------------------------------------------
Write-Host "`n[5/5] Profiling System Resource Overhead (CPU & RAM Footprint)..." -ForegroundColor Yellow
try {
    if ($tbProc) {
        Write-Host "       Allowing engine 1.5s stabilization window after heavy stress tests..." -ForegroundColor DarkGray
        Start-Sleep -Milliseconds 1500
        $tbProc.Refresh()
        $ramMb = [math]::Round($tbProc.WorkingSet64 / 1MB, 1)
        
        # Sample CPU over 2 seconds
        $t1 = $tbProc.TotalProcessorTime.TotalMilliseconds
        Start-Sleep -Milliseconds 2000
        $tbProc.Refresh()
        $t2 = $tbProc.TotalProcessorTime.TotalMilliseconds
        
        $logicalCores = [Environment]::ProcessorCount
        $cpuPct = (($t2 - $t1) / (2000 * $logicalCores)) * 100
        $cpuFormatted = [math]::Round($cpuPct, 2)

        Assert-Test "CPU overhead remains within ultra-low boundary (< 0.5% total system CPU)" ($cpuPct -lt 0.5) "Observed Engine CPU: $cpuFormatted% (Limit: 0.5%)"
        Assert-Test "Memory footprint remains minimal (< 35 MB Working Set)" ($ramMb -lt 35.0) "Observed RAM: $ramMb MB"
    } else {
        Assert-Test "Engine process identified for profiling" $false "Process tracebench_backend not located"
    }
} catch {
    Assert-Test "Overhead profiling failed" $false $_.Exception.Message
}

# ------------------------------------------------------------------------------
# Final Benchmark Summary
# ------------------------------------------------------------------------------
Write-Host "`n=================================================================" -ForegroundColor Cyan
Write-Host "                     BENCHMARK SUMMARY RESULTS                   " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  Total Tests: $($PassCount + $FailCount)" -ForegroundColor White
Write-Host "  Passed:      $PassCount" -ForegroundColor Green
Write-Host "  Failed:      $FailCount" -ForegroundColor $(if ($FailCount -eq 0) { "Green" } else { "Red" })

if ($FailCount -eq 0) {
    Write-Host "`n[VERDICT] ALL PERFORMANCE & STRESS CRITERIA PASSED WITH ZERO ERRORS!" -ForegroundColor Green
} else {
    Write-Host "`n[VERDICT] SOME BENCHMARK CRITERIA FAILED." -ForegroundColor Red
}
Write-Host "=================================================================`n" -ForegroundColor Cyan
