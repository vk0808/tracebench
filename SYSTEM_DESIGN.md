# System Architecture & Detailed Design Specification
## TraceBench: Production Standard Cross-Platform Process & Benchmark Performance Recorder

> **Revision:** 2.0  
> **Status:** ARCHITECTURE DESIGN — READY FOR EXECUTION  
> **Target OS:** Windows 10/11 & Linux  
> **Sampling Resolution:** 100ms High-Frequency Native Polling  
> **Core Backend:** Rust + SQLite (WAL Mode)  
> **Frontend:** Modern React + TypeScript + WebGL/Canvas Time-Series (uPlot / Chart.js with Pan/Zoom & Synchronized Crosshair)

---

## 1. High-Level Architecture Overview

```mermaid
flowchart TD
    subgraph TargetOS["Operating System Layer (Windows / Linux)"]
        Proc["Target Process & Subprocess Tree\n(PIDs, Handles, Sockets)"]
        Win32["Win32 APIs / Linux ProcFS\n(GetProcessTimes, IoCounters, MemInfo, TCP Table)"]
        WindowMgr["Window Manager / Compositor\n(Foreground vs Background Active Focus)"]
    end

    subgraph RustEngine["Rust High-Performance Telemetry Core (<0.5% Overhead)"]
        Scanner["Process Scanner & Stack Traced Inspector\n(Tree Hierarchy, Path, SHA-256, Cmdline)"]
        Poller["100ms Atomic Sampling Engine\n(Lock-free Circular Ring Buffer)"]
        Aggregator["Family Tree Aggregator & Delta Calculator"]
        IPC["High-Speed Local WebServer & WebSocket\n(Actix-Web / Axum @ localhost:4820)"]
        
        Win32 --> Scanner
        WindowMgr --> Scanner
        Scanner --> Poller
        Poller --> Aggregator
        Aggregator --> IPC
    end

    subgraph Storage["Embedded Storage Engine"]
        SQLite["SQLite Embedded Database (WAL Mode)\nMemory-Mapped I/O, Async Batch Flush"]
        Traces["Trace & Benchmark Repository\n(App Metadata, Versions, Runs, Samples)"]
        Aggregator --> SQLite
        SQLite --> Traces
    end

    subgraph UserInterface["Modern UI (Hardware-Accelerated React + Canvas)"]
        Nav["Process Tree Navigator & Foreground Tracker"]
        MetaEditor["App Metadata & Process Stack Inspector\n(Auto-detected + User Editable/Overridable)"]
        
        subgraph GraphCards["Interactive Time-Series Suite (Scrollable & Zoomable)"]
            CPUCard["CPU Card (User/Kernel %, Per-Core, Zoom/Pan)"]
            MemCard["Memory Card (RSS, Virtual, Page Faults, Zoom/Pan)"]
            DiskCard["Disk I/O Card (Read/Write MB/s, Ops/s, Zoom/Pan)"]
            NetCard["Network I/O Card (Send/Recv KB/s, Active Sockets, Zoom/Pan)"]
            SyncCrosshair["Synchronized Scrub Crosshair & Time Window Slider"]
        end

        CompStudio["Comparative Benchmark Studio\n(Run A vs Run B Delta %, Normalized Timeline, p50/p90/p99)"]
        ExportEngine["Report Exporter (Self-Contained HTML, JSON, CSV, Parquet)"]

        IPC <--> UserInterface
    end
```

---

## 2. Telemetry Engine Design (Rust Core)

### 2.1 100ms Sampling Engine with Zero-Lock Ring Buffer
To guarantee an observer overhead $< 0.5\%$ CPU:
- **Direct Native Calls:**
  - **Windows:** Bypasses WMI (which consumes 5–15% CPU). Utilizes `OpenProcess` with `PROCESS_QUERY_LIMITED_INFORMATION`, `GetProcessTimes`, `GetProcessMemoryInfo`, `GetProcessIoCounters`, and cached handles to prevent repeated handle allocations.
  - **Linux:** Reads directly from `/proc/<pid>/stat`, `/proc/<pid>/statm`, and `/proc/<pid>/io` via cached file descriptors.
- **Lock-Free Ring Buffer:** Samples are pushed into a thread-safe atomic ring buffer (`crossbeam-channel` / atomic circular array).
- **Asynchronous Batch Flusher:** A background disk worker flushes batches of 50–100 samples (5 to 10 seconds of data) into SQLite using prepared transactions in WAL mode, avoiding synchronous disk blockages during high I/O benchmarks.

### 2.2 Process Hierarchy & Stack Resolution
- When an application launches (e.g., `compiler.exe` or `electron.exe`), it frequently spawns short-lived worker processes.
- The Engine maintains a living **Parent-Child Process Map**:
  - Traverses parent PIDs (`ppid`).
  - Automatically enqueues child processes into the benchmark session.
  - Computes both **Isolated Process Footprint** and **Total Family Tree Footprint** (sum of parent + all descendants).

### 2.3 Foreground vs. Background State Classification
- **Windows:** Tracks the window handle of `GetForegroundWindow()`. If the active foreground HWND belongs to the target process tree, the sample is tagged `is_foreground = true`.
- **Linux:** Interrogates active desktop window (`_NET_ACTIVE_WINDOW`) via X11/Wayland.
- Allows benchmark analysis to distinguish between when an app had active focus vs when it was background throttled.

---

## 3. App Metadata, Process Stack & User Override Subsystem

The tool features a dedicated **Metadata & Stack Inspector Drawer**:

### 3.1 Automatically Detected Fields
1. **Application Identity:**
   - Executable Name & Normalized Base Name (e.g. `blender.exe`).
   - Absolute Executable File Path (e.g. `C:\Program Files\Blender Foundation\Blender 4.2\blender.exe`).
   - Binary Integrity: SHA-256 Hash of executable.
   - Process Command Line & Full Argument Vector.
   - Working Directory (`CurrentDirectory`).
   - Process Environment Variables snapshot.
2. **Process Hierarchy & Stack:**
   - Parent PID & Parent Process Name.
   - Child PIDs currently active or exited during run.
   - Thread Count & Thread ID list with priority levels.
   - OS-assigned Process Window Title.
3. **Execution Context:**
   - Start Timestamp (ISO 8601 with microsecond precision).
   - Host Machine Baseline: CPU Model, Microarchitecture, Core/Thread count, Total Physical RAM, OS Build & Kernel.

### 3.2 User Interactive Edit & Annotation Capabilities
Before, during, or after a benchmark recording, the user can:
- **Edit/Override Application Label & Benchmark Name:** e.g., rename auto-detected `app.exe` to `MyEngine v2.1 (Release AVX-512)`.
- **Assign Test Variant Tags:** e.g., `variant = "O3_LTO"`, `dataset = "10M_Records"`.
- **Add Timeline Milestones / Markers:** 1-click or hotkey to inject milestone flags (e.g. `@ 00:01:23: "Payload Ingestion Started"`).
- **Custom Key-Value Notes:** Record environment notes (e.g. `Ambient Temperature: 22C`, `Driver: GameReady 560.81`).

---

## 4. UI/UX Interface Design: Zoomable & Scrollable Time-Series Suite

### 4.1 Modular Metric Cards
The dashboard provides dedicated, hardware-accelerated time-series cards for each resource dimension:

```
+--------------------------------------------------------------------------------------------------+
| [LIVE] Blender 4.2 (PID: 14208) [Foreground: YES]   Session: [ BMW27_Opt_v2 ]   Time: 00:04:12    |
+--------------------------------------------------------------------------------------------------+
| Global Time Controls: [ [<< 30s] [< 10s] [Live Tail (Auto-Scroll)] [Zoom In +] [Zoom Out -] ]    |
| Time Window Slider:   [========================[==== Visible Window ====]======================]  |
+--------------------------------------------------------------------------------------------------+
| CPU UTILIZATION CARD                                                            [Details] [Max]  |
| Current: 48.2% | User: 42.1% | Kernel: 6.1% | Peak: 98.4% | Avg: 52.3%                           |
| +----------------------------------------------------------------------------------------------+ |
| |        ^                                                                                     | |
| | 100% - |                  /\_/\                                                              | |
| |  50% - |              _.-'     '-._            .-/\_                                         | |
| |   0% - +-------------/-------------\----------/-----\---------------------------------------- | |
| +----------------------------------------------------------------------------------------------+ |
+--------------------------------------------------------------------------------------------------+
| MEMORY FOOTPRINT CARD                                                           [Details] [Max]  |
| Current RSS: 3.42 GB | Virtual: 5.12 GB | Peak RSS: 4.10 GB | Page Faults/s: 142                 |
| +----------------------------------------------------------------------------------------------+ |
| |        ^                                                                                     | |
| |  4GB - |                              /----------------------------\                         | |
| |  2GB - |                     _..----''                              '--..._                  | |
| |  0GB - +--------------------/----------------------------------------------\----------------- | |
| +----------------------------------------------------------------------------------------------+ |
+--------------------------------------------------------------------------------------------------+
| DISK & NETWORK I/O CARDS (Side-by-Side or Stacked)                              [Details] [Max]  |
| Disk Read: 18.4 MB/s | Disk Write: 2.1 MB/s       | Net Recv: 450 KB/s | Net Send: 85 KB/s       |
+--------------------------------------------------------------------------------------------------+
```

### 4.2 Interaction Specifications
1. **Infinite Past Scrolling:**
   - Users can drag or scroll horizontally across the timeline to inspect any point in the past.
   - A `"Snap to Live"` button instantly resumes real-time trailing.
2. **Smooth Zoom In / Zoom Out:**
   - **Mouse Wheel / Trackpad Pinch:** Zooms time resolution from 100ms micro-slices up to multiple hours.
   - **Click & Drag Box Zoom:** Select a rectangular region on any card to zoom directly into that spike.
   - **Preset Quick Buttons:** `10s`, `1m`, `5m`, `15m`, `Full Run`.
3. **Synchronized Cursor & Crosshair:**
   - Moving the mouse over the CPU card renders a vertical guideline that simultaneously cuts across Memory, Disk, Network, and Thread cards at the exact timestamp $T$.
   - A synchronized HUD pill displays: `Timestamp: 00:02:14.300 | CPU: 78.2% | RSS: 3.21 GB | Disk Write: 42 MB/s | Sockets: 8`.
4. **Card Maximization:**
   - Clicking `[Max]` expands any card into a full-viewport deep-dive view with sub-metric breakouts (e.g. per-core CPU heatmaps, minor vs major page faults, TCP vs UDP breakdown).

---

## 5. Comparative Benchmark Studio

To evaluate multiple runs/variants of the same application:
1. **Multi-Trace Selection:**
   - Select **Baseline Trace** (e.g., `Blender_v4.1_Default`) and **Target Trace** (e.g., `Blender_v4.2_AVX2`).
2. **Timeline Normalization ($T_0 \to 100\%$):**
   - Normalizes runs of varying execution durations into a percentage-complete timeline or aligned milestone markers.
3. **Delta KPI Matrix:**
   - **Execution Time:** $\Delta t$ and percentage speedup.
   - **CPU Core-Seconds:** Total energy/computational footprint variance.
   - **Memory Peak & Leak Slope:** Checks if memory failed to deallocate after workload completed.
   - **I/O Overhead:** Total bytes read/written delta.
4. **Overlay Differential Curves:**
   - Plots Run A (solid blue line) and Run B (dashed orange line) on the same graph with green/red variance fill highlighting improvements vs regressions.

---

## 6. Database Schema Design (SQLite WAL)

```sql
-- 1. Applications Registry
CREATE TABLE IF NOT EXISTS applications (
    app_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    executable_path TEXT NOT NULL,
    sha256_hash TEXT,
    command_line TEXT,
    category TEXT DEFAULT 'Foreground',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Benchmark Sessions / Runs
CREATE TABLE IF NOT EXISTS benchmark_sessions (
    session_id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    session_name TEXT NOT NULL,
    variant_tag TEXT,
    version_string TEXT,
    description TEXT,
    start_time_iso TEXT NOT NULL,
    end_time_iso TEXT,
    duration_ms INTEGER DEFAULT 0,
    sampling_interval_ms INTEGER DEFAULT 100,
    hardware_snapshot TEXT, -- JSON snapshot of CPU, RAM, OS
    user_metadata TEXT,     -- JSON custom annotations & key-values
    status TEXT DEFAULT 'RECORDING',
    FOREIGN KEY(app_id) REFERENCES applications(app_id)
);

-- 3. High-Frequency Telemetry Samples (100ms)
CREATE TABLE IF NOT EXISTS telemetry_samples (
    sample_id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    timestamp_ms INTEGER NOT NULL,
    pid INTEGER NOT NULL,
    is_foreground BOOLEAN NOT NULL DEFAULT 0,
    cpu_user_pct REAL NOT NULL,
    cpu_kernel_pct REAL NOT NULL,
    cpu_total_pct REAL NOT NULL,
    memory_rss_bytes INTEGER NOT NULL,
    memory_vsz_bytes INTEGER NOT NULL,
    page_faults_per_sec INTEGER DEFAULT 0,
    disk_read_bytes_sec INTEGER NOT NULL,
    disk_write_bytes_sec INTEGER NOT NULL,
    net_recv_bytes_sec INTEGER NOT NULL,
    net_sent_bytes_sec INTEGER NOT NULL,
    thread_count INTEGER NOT NULL,
    handle_count INTEGER NOT NULL,
    FOREIGN KEY(session_id) REFERENCES benchmark_sessions(session_id)
);

CREATE INDEX IF NOT EXISTS idx_samples_session_time 
ON telemetry_samples (session_id, timestamp_ms);

-- 4. Benchmark Milestones / Annotations
CREATE TABLE IF NOT EXISTS session_annotations (
    annotation_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    timestamp_ms INTEGER NOT NULL,
    label TEXT NOT NULL,
    details TEXT,
    FOREIGN KEY(session_id) REFERENCES benchmark_sessions(session_id)
);
```

---

## 7. Zero-Defect & Robustness Verification Plan

1. **Self-Monitoring Overhead Test:** Measure the recorder's own CPU, memory, and handle usage during a 100ms stress test across 200+ processes. Verify CPU $< 0.5\%$.
2. **Process Lifecycle Resilience:** Seamlessly handle target process crash, premature termination, child process explosion, and handle recycling without memory leaks.
3. **Data Integrity on Crash:** SQLite Write-Ahead Logging guarantees that even in an unexpected OS shutdown or power interruption, all completed flush windows remain uncorrupted.
4. **Cross-Platform Parity:** Verified telemetry algorithms on both Windows (NT APIs) and Linux (`procfs`).

