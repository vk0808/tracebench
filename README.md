# TraceBench

A Task Manager you can rewind, record and compare.

TraceBench watches a whole Windows machine or a single application, keeps the history on screen, records benchmark runs to a local SQLite database and puts two runs side by side. A Rust backend does the measuring; the dashboard runs in your browser. Everything stays on your computer.

![Entire system view](docs/images/system.png)

## Contents

- [Features](#features)
- [Install](#install)
- [Using TraceBench](#using-tracebench)
- [Accuracy and overhead](#accuracy-and-overhead)
- [Security and privacy](#security-and-privacy)
- [Build from source](#build-from-source)
- [Project layout](#project-layout)
- [HTTP API](#http-api)
- [License](#license)

## Features

**Watch**
- CPU, memory, every disk, network adapter and GPU, with their hardware details.
- Scroll back through history: an hour for the whole system, about ten minutes for a single application.
- Applications grouped as in Task Manager, expandable to their processes.
- One application in depth: CPU time, up time, priority, memory peaks, I/O totals, threads, handles and GUI objects.

**Benchmark**
- Record a run with a name, variant, version, purpose and test conditions, sampled every 100 ms.
- Add markers while recording.
- Each run stores the machine's CPU, memory, disks and OS, and the target's path and SHA-256.
- Compare two runs: average and peak CPU, CPU time in core-seconds, peak memory and total I/O.
- Overlay several running applications, aligned by clock time. A restarted application is found again.

**Export**
- CSV and JSON for live data and saved runs, a PDF report for a run, and JSON import.

**Diagnose** (Windows)
- **Crash capture:** attaches as a debugger and, on an unhandled exception, writes a dump with the exception, faulting module and call stack.
- **Growth watch:** repeated snapshots of private memory, handles, threads and window objects. Figures that only rise are leak suspects; finding the allocating code needs a heap tool.
- **Dumps:** a mini or full memory dump on demand.

![Single application view](docs/images/process.png)

## Install

Windows 10 or 11, x64. [Building from source](#build-from-source) produces three packages in `dist-installer\`:

| File | Use |
| --- | --- |
| `TraceBench-Setup-v<version>-x64.exe` | Installs for the current user, no administrator rights. Adds Start Menu and desktop shortcuts. |
| `TraceBench-Portable-v<version>-x64.exe` | Single file. Unpacks into `TraceBench-Portable\` beside itself and starts. |
| `TraceBench-Portable-v<version>-x64.zip` | The same as a folder. Run `TraceBench.exe`. |

The builds are not code-signed, so Windows SmartScreen may warn the first time.

TraceBench opens `http://127.0.0.1:4820` in your browser. Its console window is the running program: close it to stop. Starting it a second time just opens the dashboard again.

Linux: a `.deb` can be built ([installer/README.md](installer/README.md)). It has been tested only under WSL 1, not on a Linux machine.

| On Linux | Status |
| --- | --- |
| Process list, apps, CPU, memory, threads, recording, comparison | Tested under WSL 1 |
| Per-process disk rates, system handle count, network rates, memory dumps (needs `gdb`), desktop launcher | Not yet verified |
| System disk and GPU figures, per-device hardware details | Not collected |
| Crash capture, memory snapshots, per-process extra statistics, app icons, foreground app | Windows only |

## Using TraceBench

| Tab | What it is for |
| --- | --- |
| Live Telemetry | Watch the system or one application. Pick the target at the top left. Drag the chart or use the slider to look back; Ctrl + scroll zooms. |
| Process Explorer | Every application with its CPU, memory and threads. Expand a row for its processes; record, inspect or dump from the row. |
| Comparative Studio | Overlay running applications, or compare two saved runs. |
| Benchmark Traces | Saved runs: replay, export, import, delete. |
| About | Where each figure comes from, and the limits. |

**Where data goes.** Installed and portable copies keep `tracebench.db` and `dumps\` beside `TraceBench.exe`. A source build uses the folder it is started from. Uninstalling asks before deleting recordings.

**Options.** `--no-open` (or `-n`) starts without opening a browser. Set `TRACEBENCH_PORT` to use another port.

Elevated and protected processes can be listed, but dumping or crash-watching them needs TraceBench to run as Administrator.

## Accuracy and overhead

- System CPU is busy time over a rolling one-second window, which current Windows 11 Task Manager shows. Older builds show a frequency-scaled figure, listed here as *Utility*. A difference from Task Manager has been seen on some readings and is not yet explained.
- Process memory is the private working set, as in Task Manager.
- Most Windows counters change once a second, so neighbouring 100 ms samples often repeat.
- Live figures trail real events by about a second, mostly because CPU is averaged over one.
- Network and GPU use are shown for the whole system only.
- Process disk figures count all of a process's I/O, so they can differ from Task Manager's disk column.

Backend CPU use, measured on a 4-core i7-1185G7 laptop as a share of the whole machine:

| State | CPU |
| --- | --- |
| No browser connected | about 0.04% |
| Live view open | 0.3% on a quiet machine, up to 0.6% when busy and clocked down |
| Application detail open | about 0.14% more |
| Recording a busy application | about 1% |

The browser tab costs far more than the backend (several percent), so close it during sensitive runs.

## Security and privacy

TraceBench sends nothing off your machine. The server listens on `127.0.0.1` only.

The local API has **no authentication and accepts requests from any origin**. While TraceBench is running, another program on this computer, or a web page that your browser lets reach local addresses, can read the process list and command lines and request memory dumps. Stop TraceBench when you are not using it, and treat dump files as sensitive: they contain the process's memory.

## Build from source

Needs [Rust](https://rustup.rs) (MSVC toolchain), Node.js 20.19+ or 22.12+, and for packaging [NSIS](https://nsis.sourceforge.io).

```powershell
# development: backend on :4820, frontend with hot reload on :5173
cd frontend; npm install; cd ..
.\start.ps1

# run the production build
cd frontend; npm run build; cd ..\backend
cargo run --release

# installer, portable exe and zip into dist-installer\
.\build.bat
```

`start.ps1` runs an existing release or debug backend if there is one, so rebuild after changing Rust code.

**Tests**

| Command | Checks |
| --- | --- |
| `cargo test` in `backend` | Sampler, process trees, database, comparison and diagnostics |
| `npm test` in `frontend` | App grouping, restart matching and formatting (needs Node 22.18+ or 24) |
| `npm run build` in `frontend` | Type check, including unused code, and production build |
| `tests\validate_taskmgr_parity.ps1` | Figures and overhead against Windows counters, with the backend running |
| `tests\stress_benchmark.ps1` | Records a run and checks overhead. It writes to the database of the backend it targets |

**Versioning.** The version is set in `backend/Cargo.toml` only; the program, packages and UI read it. To release, change it, run `build.bat` and tag the commit `v<version>`.

## Project layout

```text
backend/              Rust: Axum server, sampler, SQLite
  src/routes.rs       HTTP and WebSocket API
  src/telemetry/      sampling engine, process trees, device details
  src/diagnostics/    crash capture, memory snapshots, process facts
  src/storage/        database and run comparison
frontend/             React, TypeScript, Tailwind
  src/features/       one folder per screen: live, processes, compare, sessions, about
  src/components/     charts, icons and dialogs shared between screens
installer/            NSIS and .deb packaging
tests/                end-to-end PowerShell checks
docs/                 screenshots and the original specification and design
build.bat             build the release packages
start.ps1             run a development setup
```

The documents in `docs/` describe the original design and may lag behind the code.

## HTTP API

Served on `http://127.0.0.1:4820`.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Status and version |
| `GET /api/processes` | Process list |
| `GET /api/process/:pid/facts` | Totals and properties of a process tree |
| `GET /api/system/details`, `/api/system/history` | Hardware details and device history |
| `GET /api/telemetry/history?pids=` | Recent live samples |
| `POST /api/sessions/start`, `/api/sessions/stop` | Record a run |
| `GET /api/sessions`, `/api/sessions/:id/samples` | Saved runs |
| `POST /api/sessions/import` | Import an exported run |
| `GET /api/compare` | Compare two runs |
| `POST /api/process/:pid/dump` | Write a memory dump |
| `WS /ws` | Live samples. Send `{"type":"watch","pids":[0]}`; `0` is the whole system |

## License

[MIT](LICENSE)
