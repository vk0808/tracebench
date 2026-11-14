# TraceBench Installer & Packaging System

This directory contains the production-grade, one-click installer generation pipelines for **Windows (NSIS)** and **Linux (Debian / WSL)**.

---

## Quick Start: One-Click Generation

### Windows (.exe Installer via NSIS)
You can quickly generate the standalone Windows installer executable using either the batch script or PowerShell:

1. **Option A (Double-Click Batch Script):**
   - Double-click `build-installer.bat` at the repository root, or run:
     ```cmd
     .\installer\windows\build-installer.bat
     ```
   - Optionally pass a custom version:
     ```cmd
     .\installer\windows\build-installer.bat 1.2.0
     ```

2. **Option B (PowerShell):**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\installer\windows\build-installer.ps1 -Version 1.0.0
   ```

* **Generated Output:** `dist-installer\TraceBench-Setup-v1.0.0-x64.exe` (~2.1 MB)
* **What it does:**
  - Installs TraceBench to `%LOCALAPPDATA%\Programs\TraceBench` (no admin rights required).
  - Creates Desktop and Start Menu shortcuts.
  - Bundles the native Rust poller binary and pre-built frontend distribution.
  - Includes a clean uninstaller integrated with Windows **Add or Remove Programs**.
  - Starts the backend engine with `--open` which automatically launches your default browser at `http://127.0.0.1:4820`.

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
.\installer\linux\build-deb-wsl.bat 1.0.0 amd64
```
This automatically converts Windows workspace paths to `/mnt/...` in WSL, normalizes script line endings, and invokes the Debian packager inside your WSL environment.

#### 2. Building on Native Linux (Ubuntu / Debian / Fedora / Arch)
Execute the POSIX shell script with CLI flags:
```bash
chmod +x ./installer/linux/build-deb.sh
./installer/linux/build-deb.sh --version 1.0.0 --arch amd64
```

Supported Flags:
* `--version <ver>`: Sets package version (defaults to `1.0.0`).
* `--arch <arch>`: Sets target architecture (`amd64` or `arm64`, defaults to `amd64`).
* `-h` or `--help`: Displays syntax and options.

* **Generated Output:** `dist-installer/tracebench_1.0.0_amd64.deb`
* **Installing the .deb on Debian / Ubuntu / Mint:**
  ```bash
  sudo dpkg -i dist-installer/tracebench_1.0.0_amd64.deb
  ```
* **Installed Structure on Linux:**
  - `/usr/bin/tracebench` (launcher binary)
  - `/usr/lib/tracebench/tracebench_backend` (Rust telemetry binary)
  - `/usr/lib/tracebench/dist/` (compiled production web assets)
  - `/usr/share/applications/tracebench.desktop` (XDG Desktop Entry)
  - `/usr/share/icons/hicolor/scalable/apps/tracebench.svg` (Application Icon)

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
2. **Node.js & npm**: Node 18+ for compiling the Vite/React frontend.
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
sudo apt install -y build-essential curl pkg-config libsqlite3-dev dpkg-dev
# Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
# Node.js
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

---

## Standalone Self-Contained Execution

TraceBench is built with an integrated static file fallback server (`tower-http::services::ServeDir`). 
When installed, the native `tracebench_backend` executable automatically serves the bundled `dist/` web application at `http://127.0.0.1:4820`. 

Neither Node.js nor npm is required on the end-user's machine once installed.

