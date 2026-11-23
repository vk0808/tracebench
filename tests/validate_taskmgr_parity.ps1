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

$wsUrl = ($BaseUrl -replace '^http', 'ws') + '/ws'
$wsClient = New-Object System.Net.WebSockets.ClientWebSocket
$wsClient.ConnectAsync([uri]$wsUrl, [Threading.CancellationToken]::None).Wait()
Start-Sleep -Seconds 3
$port = ([uri]$BaseUrl).Port
$ownerPid = (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop | Select-Object -First 1).OwningProcess
$tbProc = Get-Process -Id $ownerPid -ErrorAction Stop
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
    $winCpu = [math]::Min(100.0, (Get-Counter '\Processor Information(_Total)\% Processor Time').CounterSamples[0].CookedValue)
    $winOsCpuSamples += [double]$winCpu

    $tbProc.Refresh()
    $winMemSamples += [double](Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Filter "IDProcess=$($tbProc.Id)").WorkingSetPrivate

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

# Worst-case burst: process stack inspection of the largest running executables (SHA-256 hashing)
$procList = (Invoke-RestMethod -Uri "$BaseUrl/api/processes" -Method Get).processes
$heavy = $procList | Where-Object { $_.executable_path } | Sort-Object executable_path -Unique |
    ForEach-Object { $f = Get-Item -LiteralPath $_.executable_path -ErrorAction SilentlyContinue; if ($f) { [pscustomobject]@{ Pid = $_.pid; Size = $f.Length } } } |
    Sort-Object Size -Descending | Select-Object -First 3
$repeatCalls = 0; $repeatCpuMs = 0.0
foreach ($rep in 1..2) {
    foreach ($h in $heavy) {
        $tbProc.Refresh(); $c0 = $tbProc.TotalProcessorTime.TotalMilliseconds
        Invoke-RestMethod -Uri "$BaseUrl/api/process/$($h.Pid)/stack" -Method Get | Out-Null
        $tbProc.Refresh()
        if ($rep -eq 2) { $repeatCalls++; $repeatCpuMs += ($tbProc.TotalProcessorTime.TotalMilliseconds - $c0) }
    }
}
$avgRepeatCpuMs = if ($repeatCalls -gt 0) { $repeatCpuMs / $repeatCalls } else { 0 }

$avgWinOs = ($winOsCpuSamples | Measure-Object -Average).Average
$avgTbOs = ($tbOsCpuSamples | Measure-Object -Average).Average
$osCpuDelta = [math]::Abs($avgWinOs - $avgTbOs)

$avgWinMemMb = (($winMemSamples | Measure-Object -Average).Average) / 1MB
$avgTbMemMb = (($tbMemSamples | Measure-Object -Average).Average) / 1MB
$memDeltaMb = [math]::Abs($avgWinMemMb - $avgTbMemMb)
$haveSamples = ($winOsCpuSamples.Count -gt 0) -and ($tbOsCpuSamples.Count -gt 0) -and ($winMemSamples.Count -gt 0) -and ($tbMemSamples.Count -gt 0)

# Per-process parity on a leaf process (no children, so the monitored tree equals the process itself)
$leafCandidates = @($procList | Where-Object { $_.children_pids.Count -eq 0 -and $_.pid -ne 0 -and $_.pid -ne $tbProc.Id } | Sort-Object cpu_usage -Descending | Select-Object -First 6)
$procThreadOk = $false; $procMemOk = $false; $procDetail = "no stable single-process leaf found among top candidates"
foreach ($leaf in $leafCandidates) {
    Invoke-RestMethod -Uri "$BaseUrl/api/monitor/select" -Method Post -ContentType "application/json" -Body (@{ pid = $leaf.pid } | ConvertTo-Json) | Out-Null
    Start-Sleep -Seconds 4
    $lp = Get-Process -Id $leaf.pid -ErrorAction SilentlyContinue
    if (-not $lp) { continue }
    $gtSamples = @(); $tbSamples = @(); $last = $null; $stable = $true
    foreach ($k in 1..5) {
        $perf = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Filter "IDProcess=$($leaf.pid)"
        $ls = (Invoke-RestMethod -Uri "$BaseUrl/api/telemetry/history?pids=$($leaf.pid)" -Method Get).("$($leaf.pid)")
        $last = $ls[$ls.Count - 1]
        if ($last.tree_process_count -ne 1) { $stable = $false; break }
        if ($perf) { $gtSamples += $perf.WorkingSetPrivate / 1MB; $tbSamples += $last.memory_rss_bytes / 1MB }
        Start-Sleep -Milliseconds 1000
    }
    if (-not $stable -or $gtSamples.Count -eq 0) { continue }
    $lp.Refresh()
    $procThreadOk = ([math]::Abs($lp.Threads.Count - $last.thread_count) -le 2)
    $gtMb = ($gtSamples | Sort-Object)[[int]($gtSamples.Count / 2)]; $tbMb = ($tbSamples | Sort-Object)[[int]($tbSamples.Count / 2)]
    $procMemOk = ([math]::Abs($gtMb - $tbMb) -le [math]::Max(10.0, $gtMb * 0.05))
    $procDetail = "$($leaf.name) PID $($leaf.pid): threads OS=$($lp.Threads.Count) TB=$($last.thread_count); median private WS OS=$([math]::Round($gtMb,1))MB TB=$([math]::Round($tbMb,1))MB"
    break
}
Invoke-RestMethod -Uri "$BaseUrl/api/monitor/select" -Method Post -ContentType "application/json" -Body '{"pid":0}' | Out-Null

# System details endpoint (Task Manager style panels)
Start-Sleep -Seconds 3
$det = Invoke-RestMethod -Uri "$BaseUrl/api/system/details" -Method Get
$visibleRam = (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
$detCpuOk = ($det.cpu.logical_processors -eq $cores) -and ($det.cpu.base_speed_mhz -gt 500) -and ($det.cpu.speed_mhz -gt 100) -and ($det.cpu.uptime_secs -gt 0)
$detMemOk = ([math]::Abs($det.memory.total_bytes - $visibleRam) / $visibleRam -lt 0.01) -and ($det.memory.in_use_bytes -gt 0) -and ($det.memory.committed_bytes -gt 0)
$pdhDisks = @((Get-Counter '\PhysicalDisk(*)\% Idle Time').CounterSamples | Where-Object { $_.InstanceName -ne '_total' }).Count
$detDiskOk = ($det.disks.Count -eq $pdhDisks)
$detGpuOk = ($det.gpus.Count -ge 1) -and ($det.gpus[0].shared_total_bytes -gt 0)

Write-Host "`n[Parity & Sustained Overhead Assertions]" -ForegroundColor Yellow
Assert-Test "Sustained ${DurationSeconds}-sample TraceBench backend CPU < 0.5%" ($sustainedBackendCpuPct -lt 0.5) ("Sustained avg over $([math]::Round($sw.Elapsed.TotalSeconds,1))s: $([math]::Round($sustainedBackendCpuPct, 3))% (Limit: 0.5%)")
Assert-Test "Repeat process stack inspection (cached SHA-256) costs < 100 ms CPU per call" ($avgRepeatCpuMs -lt 100.0) ("Average CPU per repeat call: $([math]::Round($avgRepeatCpuMs, 1)) ms over $repeatCalls calls (Limit: 100 ms)")
Assert-Test "Parity samples were collected from both sides" $haveSamples ("win cpu=$($winOsCpuSamples.Count) tb cpu=$($tbOsCpuSamples.Count) win mem=$($winMemSamples.Count) tb mem=$($tbMemSamples.Count)")
Assert-Test "OS Total CPU matches Task Manager utilization, i.e. % Processor Time (delta <= 10%)" ($osCpuDelta -le 10.0) ("WinOS Avg=$([math]::Round($avgWinOs,1))% vs TraceBench Avg=$([math]::Round($avgTbOs,1))% (Delta=$([math]::Round($osCpuDelta,1))%)")
Assert-Test "Process private working set matches Task Manager Memory column (delta <= 5 MB)" ($memDeltaMb -le 5.0) ("Win PrivateWS=$([math]::Round($avgWinMemMb,1))MB vs TraceBench=$([math]::Round($avgTbMemMb,1))MB")
Assert-Test "Per-process thread count matches the OS (delta <= 2)" $procThreadOk $procDetail
Assert-Test "Per-process memory is private working set (within 5% or 10 MB)" $procMemOk $procDetail
Assert-Test "System details: CPU speed/base/logical processors/uptime populated" $detCpuOk ("logical=$($det.cpu.logical_processors) base=$($det.cpu.base_speed_mhz)MHz speed=$([math]::Round($det.cpu.speed_mhz))MHz uptime=$($det.cpu.uptime_secs)s")
Assert-Test "System details: memory totals match the OS" $detMemOk ("total=$([math]::Round($det.memory.total_bytes/1GB,2))GB in-use=$([math]::Round($det.memory.in_use_bytes/1GB,2))GB committed=$([math]::Round($det.memory.committed_bytes/1GB,1))GB")
Assert-Test "System details: one disk entry per physical disk counter instance" $detDiskOk ("details=$($det.disks.Count) pdh=$pdhDisks")
Assert-Test "System details: GPU adapter reported with memory totals" $detGpuOk ("gpus=$($det.gpus.Count) util=$([math]::Round($det.gpus[0].utilization_pct,1))%")

Write-Host "`n=================================================================" -ForegroundColor Cyan
Write-Host "  Total Tests: $($PassCount + $FailCount) | Passed: $PassCount | Failed: $FailCount" -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
if ($FailCount -gt 0) { exit 1 } else { exit 0 }
