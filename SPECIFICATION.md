# System Requirements Specification & Architecture Design
## Cross-Platform Process & Benchmark Performance Recorder ("TraceBench" / "ProcessProfiler")

> **Document Status:** PROPOSED — PENDING USER APPROVAL  
> **Target OS:** Windows 10/11/Server, Linux (Ubuntu, Debian, RHEL, Fedora, Arch)  
> **Mission:** Production-grade, zero-defect standard benchmark recorder with ultra-low observer overhead (<0.5% CPU), capturing full process tree telemetry (CPU, Memory, Disk, Network, Handles/Threads, GPU), multi-run comparative analysis, and high-fidelity interactive visualization.

---

## 1. Executive Summary & Vision

Modern benchmarking, regression testing, and performance profiling often suffer from three critical flaws:
1. **The Observer Effect:** Profilers that consume 3–8% CPU or lock threads, distorting the very benchmark they are measuring.
2. **Process Tree Blindness:** Modern applications (browsers, Electron apps, microservice runtimes, compilers, game engines) spawn worker subprocesses. Profiling only the main PID misses 70–90% of actual system utilization.
3. **Lack of Versioned Benchmarking Context:** Most system monitors are transient (Task Manager, htop). They do not treat performance as versioned test artifacts (e.g., comparing *App v1.2 Release* vs *App v1.3 Candidate* on identical workloads).

This specification outlines the architecture for an enterprise-grade, deterministic **Process & Benchmark Performance Recorder**. It enables developers, QA engineers, and performance analysts to discover, isolate, monitor, and record multi-metric performance traces across multiple variants/runs of any foreground or background process.

---

## 2. System Architecture

```mermaid
flowchart TD
    subgraph TargetSystem["Target Operating System (Windows / Linux)"]
        subgraph Processes["Tracked Processes"]
            RootProc["Root Process (PID: X)"]
            ChildProc1["Child Process 1 (PID: Y)"]
            ChildProc2["Child Process 2 (PID: Z)"]
            RootProc --> ChildProc1
            RootProc --> ChildProc2
        end
        OSKern["OS Kernel & Subsystems\n(Win32 / PDH / ETW / ProcFS / SysFS)"]
    end

    subgraph NativeCore["Core Telemetry Engine (Rust / Native Daemon)"]
        Scanner["Process Discovery & State Classifier\n(Foreground vs Background Tracker)"]
        TreeTracker["Process Tree & Child Lifecycle Watcher"]
        Sampler["High-Frequency Sampling Engine (100ms - 2s)\nLock-free Ring Buffer"]
        MetricsAgg["Aggregate & Delta Compute Engine\n(CPU, RAM, Disk, Net, Handles, GPU)"]
        Scanner --> Sampler
        TreeTracker --> Sampler
        OSKern --> Sampler
        Sampler --> MetricsAgg
    end

    subgraph StorageLayer["Persistence & Storage Engine"]
        StorageEngine["Embedded Storage (SQLite WAL / DuckDB Timeseries)"]
        TraceRepo["Trace & Run Repository\n(Metadata: App, Version, Variant, Hardware, Tags)"]
        MetricsAgg --> StorageEngine
        StorageEngine --> TraceRepo
    end

    subgraph Presentation["User Interface & Analysis Suite (Modern Tauri / WebGL)"]
        LiveView["Live Process Explorer & Sparkline Matrix"]
        RecordCtrl["Session & Benchmark Run Controller"]
        CompareStudio["Variant Diff & Regression Studio\n(Run A vs Run B, p50/p90/p99, Delta %)"]
        Exporter["Export Engine (HTML Interactive, CSV, JSON, Parquet)"]
        TraceRepo --> LiveView
        TraceRepo --> CompareStudio
        RecordCtrl --> NativeCore
        CompareStudio --> Exporter
    end
```

---

## 3. Functional Requirements (FR)

### FR-1: Process Discovery & Intelligent Classification
- **FR-1.1 Active Discovery:** Scan and enumerate all running applications (both system-level services, background daemons, and interactive foreground desktop windows) at high frequency.
- **FR-1.2 Foreground vs. Background State Detection:**
  - **Windows:** Detect active focused application via `GetForegroundWindow()`, `GetWindowThreadProcessId()`, window title, taskbar presence, and AppUserModelID.
  - **Linux:** Query active window via X11 (`_NET_ACTIVE_WINDOW`) or Wayland compositor protocol (or procfs TTY/session group / cgroup heuristics).
  - Track transition history (e.g., when the app was in the foreground vs minimized or backgrounded during a benchmark run).
- **FR-1.3 Dynamic Process Tree Aggregation:**
  - When profiling an app (e.g., `code.exe`, `chrome`, `node`), automatically capture and group all dynamically spawned subprocesses.
  - Aggregate metrics to report both **Per-Process** and **Total Family / Tree** resource footprints.

### FR-2: Ultra-Precise Multi-Resource Telemetry
The recorder tracks the following metrics per sampling tick:

| Category | Windows Source | Linux Source | Metrics Captured |
|---|---|---|---|
| **CPU** | `GetProcessTimes`, PDH | `/proc/[pid]/stat` | Normalized Total CPU %, User Space %, Kernel/Privileged %, Per-Core distribution |
| **Memory** | `GetProcessMemoryInfo` | `/proc/[pid]/statm`, `status` | Private Working Set / RSS, Virtual Size (Commit), Paged/Non-paged pool, Minor/Major Page Faults |
| **Disk I/O** | `GetProcessIoCounters` | `/proc/[pid]/io` | Read/Write Bytes/sec, Ops/sec, Delta bytes, Cumulative throughput |
| **Network I/O** | `GetExtendedTcpTable`, ETW | `/proc/net/dev`, socket inode correlation | Per-process TCP/UDP Send/Receive rate (B/s), Active Socket Counts, Packet Dropped |
| **Kernel Handles** | `GetProcessHandleCount` | `/proc/[pid]/fd` | Open Handle count (Windows), File Descriptor count (Linux), Thread Count |
| **GPU / VRAM** *(Opt)* | DXGI / D3DKMT, NVML | Sysfs / NVML | GPU 3D/Compute Engine % utilization, Dedicated VRAM allocated |

### FR-3: Benchmark Run & Trace Management
- **FR-3.1 Trace Identification:** Every benchmark recording includes:
  - **Trace Name:** Custom label (e.g., `Build_LLVM_Release_O3`).
  - **Application Identity:** Executable Name, Full Path, SHA-256 binary hash, Command-Line Arguments, Environment variables.
  - **Version & Variant:** Version string (e.g., `v2.4.1`), Build Variant (`AVX-512`, `Baseline`, `Release-LTO`), Run Index.
  - **Hardware Baseline Manifest:** CPU model, physical/logical core count, RAM capacity/speed, OS build & kernel version, Power Plan profile.
  - **Annotations & Milestones:** Add manual or automated timeline markers (e.g., "Step 1: Data Ingestion Started", "Step 2: Processing Peak", "Step 3: Cleanup").
- **FR-3.2 Multiple Runs & Variants per Application:**
  - Organize recordings in a hierarchical workspace: `Application -> Benchmark Suite -> Variant -> Run Iteration (Run 1..N)`.
  - Statistical aggregation across identical runs (Mean, Median, Standard Deviation, p95, Min, Max) to eliminate thermal and background OS noise.

### FR-4: Observer-Effect Mitigation (Target: <0.5% CPU overhead)
- Polling decoupled from I/O: Data collection runs in a dedicated thread using lock-free ring buffers.
- Batch disk writes: Metrics stream into memory buffers and flush asynchronously using SQLite WAL (Write-Ahead Logging) or binary columnar blocks.
- Selective metric tiers: Fast mode (CPU + Memory @ 100ms, Disk/Net @ 500ms) or Ultra-Light mode for sensitive micro-benchmarks.

### FR-5: Comparative Analysis Studio (Diff & Regression)
- **Side-by-Side Run Comparison:** Compare Run A (e.g., *v1.0*) against Run B (e.g., *v1.1*).
- **Metric Delta Highlighting:**
  - Peak Memory Delta ($\pm \Delta$ MB, $\pm \%$).
  - Total CPU Core-Seconds consumed.
  - I/O Intensity & Network saturation variance.
  - Time-to-stabilize / idle recovery time.
- **Overlay Visualizer:** Synchronize two benchmark traces along a normalized timeline $T_0 \to T_{\text{end}}$ to pinpoint regressions in execution phases.

### FR-6: Reporting & Exporting
- Export standalone interactive HTML report (single-file bundle with self-contained WebGL charts — no external internet connection needed).
- Export raw telemetry to standard formats: **CSV**, **JSON**, and **Apache Parquet** for external analysis in Python/Pandas/R/PowerBI.
- Export Benchmark Certificate (PDF/Markdown summary with SHA-256 provenance for compliance and release gating).

---

## 4. Technology Stack Evaluation & Recommendation

To meet the strict constraint of **"no bugs, production standard recorder, minimal observer footprint, best UI"**, we evaluate the three primary architectural stacks:

```
+------------------------------------------------------------------------------------------------+
| Stack Option                   | CPU Footprint | Memory Usage | UI Quality & Responsiveness    |
+------------------------------------------------------------------------------------------------+
| A. Rust Core + Tauri v2        | Ultra-Low     | ~30-50 MB    | ⭐⭐⭐⭐⭐ Modern WebGL/React/    |
|    (React / TypeScript / uPlot)| (< 0.2%)      |              | Canvas, Native Frameless Window|
+------------------------------------------------------------------------------------------------+
| B. Python + PySide6 (Qt)       | Moderate      | ~120-180 MB  | ⭐⭐⭐⭐ Solid Native Qt,       |
|    (psutil + PyQtGraph)        | (1.5 - 3.5%)  |              | but heavy Python GIL locks     |
+------------------------------------------------------------------------------------------------+
| C. Go Daemon + Local Web App   | Low           | ~40-60 MB    | ⭐⭐⭐⭐ Excellent API, requires|
|    (Fiber/Gin + React)         | (< 0.5%)      |              | browser or separate webview    |
+------------------------------------------------------------------------------------------------+
```

### Recommended Architecture:
1. **Core Collector Engine:** High-performance, low-overhead native service with zero-allocation ring buffers.
2. **Persistence:** Embedded SQLite with Write-Ahead Logging (WAL) and memory-mapped I/O.
3. **User Interface:** Modern, dark-mode, hardware-accelerated dashboard (React 18 + TypeScript + Tailwind + Canvas/uPlot timeseries charts).
4. **Distribution:** Native desktop executable (Tauri) or unified standalone binary with embedded UI server.

---

## 5. UI/UX Interface Architecture

```
+--------------------------------------------------------------------------------------------------+
| TraceBench - Benchmark Standard Performance Recorder                            [-][o][x]       |
+--------------------------------------------------------------------------------------------------+
| [Processes]  [Active Recording: Chrome-v128-BuildA (00:03:45)]  [Compare Studio]  [Settings]     |
+--------------------------------------------------------------------------------------------------+
| SEARCH: [ filter apps... (Ctrl+F) ] | Filter: [v] All  [ ] Foreground Only  [ ] High Utilization |
+-----------------------------------+--------------------------------------------------------------+
| RUNNING APPLICATIONS (Tree View)  | LIVE TELEMETRY DASHBOARD (Selected: Blender 4.2 Render)      |
| > [F] Blender.exe (PID 14208)     | +----------------------------------------------------------+ |
|   |-- blender_worker (14210)      | | CPU:  42.4% (Peak 98.2%)   RAM: 3.42 GB (Private: 3.1 GB) | |
|   \-- blender_worker (14211)      | | Disk: 14.2 MB/s Read       Net: 120 KB/s Send             | |
|   [B] Code.exe (PID 8920)         | +----------------------------------------------------------+ |
|   [B] postgres.exe (PID 3340)     | [ === CPU % Utilization (0 - 100%) Time Series Chart === ]   |
|   [F] Terminal.exe (PID 1120)     | [ === Memory (RSS & Working Set) Ramp Chart =========== ]   |
|                                   | [ === Disk & Network I/O Throughput Chart ============= ]   |
|                                   +--------------------------------------------------------------+
|                                   | RECORD NEW BENCHMARK TRACE                                   |
|                                   | Name:        [ Blender_BMW27_Benchmark_v4.2               ] |
|                                   | Variant:     [ Opt-AVX2-Release                         ] |
|                                   | Description: [ Cycles CPU render benchmark 500 samples    ] |
|                                   | [ START RECORDING (F9) ]   [ AUTO-TRIGGER ON LAUNCH ]        |
+-----------------------------------+--------------------------------------------------------------+
| COMPARISON STUDIO: [Run A: v4.1 Baseline]  VS  [Run B: v4.2 AVX2]  ==> Speedup: +14.2%  RAM: -8% |
+--------------------------------------------------------------------------------------------------+
```

---

## 6. Data Storage & Schema Design

The persistence engine uses SQLite in WAL mode with the following normalized structure:

1. **`applications`**:
   - `id` (UUID), `executable_name`, `path`, `sha256_hash`, `first_seen`, `category` (Foreground/Background).
2. **`benchmark_sessions`**:
   - `id` (UUID), `app_id` (FK), `session_name`, `variant_tag`, `version_string`, `description`, `start_time`, `end_time`, `duration_ms`, `hardware_snapshot_json`, `status` (Completed, Aborted).
3. **`telemetry_samples`** (Optimized timeseries table partitioned or indexed on session + timestamp):
   - `session_id` (FK), `timestamp_ms`, `pid`, `is_foreground`, `cpu_user_pct`, `cpu_system_pct`, `cpu_total_pct`, `memory_rss_bytes`, `memory_vsz_bytes`, `disk_read_bytes_sec`, `disk_write_bytes_sec`, `net_recv_bytes_sec`, `net_sent_bytes_sec`, `threads_count`, `handles_count`.
4. **`session_annotations`**:
   - `id`, `session_id` (FK), `timestamp_ms`, `label`, `details`.
5. **`benchmark_comparisons`**:
   - Saved comparison reports pairing two or more sessions with delta calculations and baseline anchors.

---

## 7. Phased Implementation Plan

- **Phase 1: Architecture Sign-Off & Schema Setup**
  - Lock stack selection, verify platform APIs for Windows and Linux.
  - Setup core database repository and benchmark schema.
- **Phase 2: Core Telemetry & Process Tree Engine**
  - High-performance, low-overhead native process scanner.
  - Foreground vs background window detector.
  - Process tree ancestry resolution.
  - Lock-free timeseries collector (CPU, RAM, Disk, Network, Handles).
- **Phase 3: Recording, Persistence & Benchmark Session Management**
  - Session lifecycle management (Start, Pause, Resume, Stop, Annotate).
  - Version, variant, and hardware metadata recording.
  - SQLite WAL timeseries writer with binary/batch flushing.
- **Phase 4: World-Class Interactive UI & Visualization**
  - Process list with live status badges, search, filter, and tree hierarchy.
  - High-FPS time-series charts (uPlot / Canvas) with synchronized crosshairs.
  - Real-time recording controls and annotation triggers.
- **Phase 5: Benchmark Comparison Studio & Reporting**
  - Run A vs Run B comparison view with delta overlays and regression indicators.
  - Export capabilities: Standalone Interactive HTML Report, CSV, JSON, Parquet.
- **Phase 6: Verification, Benchmark Testing & Hardening**
  - Measure profiler's own overhead (<0.5% CPU validation).
  - Long-running stability tests (stress test with 500+ spawned processes).
  - Production packaging (Windows installer / Linux binary).

