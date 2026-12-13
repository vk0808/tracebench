# TraceBench: process and benchmark recorder

**TraceBench** watches the whole machine or one process tree, records benchmark runs to SQLite and compares them. It has a **Rust** backend and a **React** dashboard. Windows 10/11 is the verified platform; the Linux code path has not been tested against this version.

Recordings sample every 100 ms (most Windows counters change once per second); the live view updates twice a second. On a 4-core i7-1185G7 laptop the backend used about 0.1–0.2% of total CPU with the dashboard open on the whole system or one process, about 0.5% watching nine process trees, and about 1% while recording a busy one. The browser tab costs more (about 6% in headless Edge), so close it during sensitive runs.

---

## 🌟 Key Capabilities

### 1. Telemetry
- **Task Manager layout:** CPU, memory, each disk, each network adapter and each GPU, with current values and hardware details.
- **Process mode:** CPU, private working set, I/O, threads and handles for a process and its children. Network and GPU are system-wide only.
- **Foreground tracking:** notes whether the target application's window is focused.

### 2. Live Preview vs Benchmark Recording Modes
- **Rolling Memory Preview:** Selected applications stream continuous live telemetry into rolling memory buffers (30 mins to 1 hour) without writing to disk.
- **On-Demand Benchmark Recording:** When you click **Record**, TraceBench creates an official benchmark run, capturing user-defined session name, build variant, testing purpose, environmental conditions, and streams samples directly into **SQLite WAL** mode.

### 3. Comprehensive OS & Hardware Baseline Snapshot
Every benchmark run automatically snapshots:
- **Processor:** Model brand, physical cores, logical threads, base frequency.
- **System Memory:** Total physical RAM, used RAM, free/available RAM.
- **Storage Drives:** All mounted drives (e.g. `C:\`, `D:\`), file systems (NTFS/ext4), total capacity, free space, and available percentage.
- **Operating System:** Name, version, build number, kernel version, hostname.
- **Binary Signature:** Executable path, launch arguments, and SHA-256 cryptographic checksum.

### 4. Charts
- 60 s, 5 min and 10 min windows with pause and hover readout.
- Comparison views add zoom and maximise.

### 5. Comparative Benchmark & Variant Studio
- Pair any two runs (e.g. *Run A Baseline* vs *Run B Candidate Variant*).
- **Normalized Timeline Interpolation ($0\% \to 100\%$):** Normalizes runs of varying durations to compare execution phases side-by-side.
- **Delta KPIs:** average CPU, CPU time in core-seconds, recording length, Peak RAM delta, and Total I/O delta.

### 6. Report export
- PDF export of a recorded run.
- Raw **JSON** and **CSV** telemetry exports.

---

## Diagnosing a program (Windows)
On a process's page:
- **Watch for a crash:** attaches as a debugger. On an unhandled exception it writes a dump and reports the exception, faulting module and call stack. Elevated processes need TraceBench to run as Administrator.
- **Memory and resource growth:** repeated snapshots of private memory, handles, threads and window objects. Figures that only rise are leak suspects; finding the allocating code needs a heap tool (WinDbg, `dotnet-dump`, Visual Studio).
- **Dump:** an on-demand mini or full dump to open in a debugger.

---

## 🚀 Quick Start Guide

### Prerequisites
- Windows 10/11 or Linux
- Node.js (v18+)
- Rust (Cargo)

### Launching TraceBench

To start both the Rust backend daemon and the UI dashboard with a single command:

```powershell
.\start.ps1
```

Or start each component independently:

#### 1. Start Rust Backend Engine
```powershell
cd backend
cargo run --release
```
*API and WebSocket server listen at `http://localhost:4820`.*

#### 2. Start Frontend UI
```powershell
cd frontend
npm run dev
```
*UI dashboard will be available at `http://localhost:5173`.*

---

## 📂 Project Structure

```
Process Analyser/
├── backend/
│   ├── Cargo.toml               # Rust dependencies (Axum, SQLite WAL, sysinfo, sha2)
│   └── src/
│       ├── main.rs              # Axum HTTP & WebSocket server entry point
│       ├── models.rs            # Process, telemetry, session, and comparison structs
│       ├── db.rs                # SQLite WAL storage engine with batch flushing
│       ├── telemetry.rs         # Sampler and process tree aggregation
│       ├── details.rs           # Hardware, disk, adapter and GPU details
│       ├── routes.rs            # REST API endpoints & WebSocket broadcaster
│       └── comparison.rs        # Comparative benchmark studio & normalized curves
├── frontend/
│   ├── package.json             # React, TypeScript, Tailwind v4, jsPDF
│   ├── src/
│   │   ├── types.ts             # TypeScript definitions
│   │   ├── api.ts               # REST API & WebSocket client
│   │   ├── App.tsx              # Main dashboard shell & navigation
│   │   └── components/
│   │       ├── MetricCard.tsx              # Chart card used by comparisons
│   │       ├── TraceChart.tsx                  # Canvas chart
│   │       ├── live/                           # Resource list, target picker, details polling
│   │       ├── LiveTelemetryView.tsx       # Live resource view
│   │       ├── ProcessExplorerView.tsx     # Process table with filters & sparklines
│   │       ├── RecordSetupModal.tsx        # Pre-recording modal (name, variant, purpose, conditions)
│   │       ├── ComparativeStudioView.tsx   # Run A vs Run B comparison & curves
│   │       ├── SessionsHistoryView.tsx     # Saved runs archive with export (PDF, CSV, JSON)
│   │       ├── BenchmarkPdfReportModal.tsx # PDF report
│   │       └── AboutView.tsx               # Data sources and limits
├── start.ps1                    # Unified single-command launcher
├── SPECIFICATION.md             # Formal Software Requirements Specification
└── SYSTEM_DESIGN.md             # Detailed System Architecture Specification
```

---

## Tests
- `cargo test` in `backend`
- `tests/validate_taskmgr_parity.ps1`: compares against Windows counters while the backend runs
- `tests/stress_benchmark.ps1`: records a run and checks overhead (writes to the database of the backend it targets)
