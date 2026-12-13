# TraceBench Installer & Packaging System

This directory contains the production-grade, one-click installer generation pipelines for **Windows (NSIS)** and **Linux (Debian / WSL)**.

---

## Quick Start: One-Click Generation

### Windows

```powershell
.\build.bat                       # builds everything, then packages it
.\build.bat -SkipBuild            # packages what is already built
.\build.bat -Only portable        # portable builds only
```

Output, in `dist-installer\`:

| File | What it is |
| --- | --- |
| `TraceBench-Setup-v<version>-x64.exe` | NSIS installer. Per user, no admin rights, Start Menu and desktop shortcuts, listed in Add or Remove Programs. Uninstalling asks before deleting recordings. |
| `TraceBench-Portable-v<version>-x64.exe` | NSIS single file. Unpacks into `TraceBench-Portable\` beside itself and starts. Recordings stay in that folder. |
| `TraceBench-Portable-v<version>-x64.zip` | The same files as a folder. |

### Versioning

The version is set in `backend/Cargo.toml` and nowhere else. The program file, installer, portable builds, `.deb` package and UI read it from there. To release, change it, run `build.bat`, then tag the commit `v<version>`.

---

### Linux (.deb Package via WSL or Native Linux)

TraceBench can be built for Linux either **directly from Windows using WSL** or on any **native Linux distribution**.

#### 1. Building from Windows using WSL (One-Click)
Run the provided WSL runner batch file from Command Prompt or PowerShell:
```cmd
.\installer\linux\build-deb-wsl.bat [version] [arch]
```
Example:
```cmd
.\installer\linux\build-deb-wsl.bat <version> amd64
```
This converts the Windows workspace path to `/mnt/...` and runs the packager inside WSL. Rust and Node must be installed in WSL itself; the Windows installs are not used.

#### 2. Building on Native Linux (Ubuntu / Debian / Fedora / Arch)
Execute the POSIX shell script with CLI flags:
```bash
bash installer/linux/build-deb.sh --arch amd64
```

Supported Flags:
* `--version <ver>`: Sets package version (defaults to the version in `backend/Cargo.toml`).
* `--arch <arch>`: Sets target architecture (`amd64` or `arm64`, defaults to `amd64`).
* `-h` or `--help`: Displays syntax and options.

The script builds in `~/.cache/tracebench-build` (override with `TRACEBENCH_BUILD_DIR`), so a checkout shared with Windows keeps its own `node_modules` and `target`.

* **Generated Output:** `dist-installer/tracebench_<version>_amd64.deb`
* **Installing the .deb on Debian / Ubuntu / Mint:**
  ```bash
  sudo dpkg -i dist-installer/tracebench_<version>_amd64.deb
  ```
* **Installed Structure on Linux:**
  - `/usr/bin/tracebench` (launcher script)
  - `/usr/lib/tracebench/tracebench_backend` (Rust telemetry binary)
  - `/usr/lib/tracebench/dist/` (compiled production web assets)
  - `/usr/share/applications/tracebench.desktop` (XDG Desktop Entry)
  - `/usr/share/icons/hicolor/scalable/apps/tracebench.svg` (Application Icon)
* **Data:** recordings and dumps are kept in `~/.local/share/tracebench` (`$XDG_DATA_HOME/tracebench`).

---

## Directory Structure

```text
installer/
├── README.md                          # This documentation guide
├── windows/
│   ├── tracebench.nsi                 # Modern UI 2 NSIS installer recipe
│   ├── build-installer.bat            # One-click Windows CMD/Explorer builder
│   └── build-installer.ps1            # Automated PowerShell builder
└── linux/
    ├── build-deb.sh                   # Linux Debian package builder script
    └── build-deb-wsl.bat              # Windows-to-WSL bridge runner script
```

---

## Prerequisites & Dependencies

### Windows Requirements
1. **Rust / Cargo**: Installed in `%USERPROFILE%\.cargo\bin` (or in `PATH`).
2. **Node.js & npm**: Node 20.19+ or 22.12+ for compiling the Vite/React frontend.
3. **NSIS (Nullsoft Scriptable Install System)**:
   - Typically installed at `C:\Program Files (x86)\NSIS\makensis.exe`.
   - Download from [nsis.sourceforge.io](https://nsis.sourceforge.io/) or install with winget:
     ```cmd
     winget install NSIS.NSIS
     ```

### Linux / WSL Requirements
Install essential build tools on your Linux/WSL distribution:
```bash
sudo apt update
sudo apt install -y build-essential curl dpkg-dev
# Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
# Node.js 22
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

---

## Standalone Self-Contained Execution

TraceBench is built with an integrated static file fallback server (`tower-http::services::ServeDir`). 
When installed, the native `tracebench_backend` executable automatically serves the bundled `dist/` web application at `http://127.0.0.1:4820`. 

Neither Node.js nor npm is required on the end-user's machine once installed.

