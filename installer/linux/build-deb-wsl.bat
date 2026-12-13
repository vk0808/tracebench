@echo off
setlocal enabledelayedexpansion

echo ==========================================================
echo   TraceBench Linux (.deb) Builder via WSL (Windows)
echo ==========================================================

set "VERSION="
set "ARCH=amd64"

if not "%~1"=="" set "VERSION=%~1"
if not "%~2"=="" set "ARCH=%~2"

echo Target Version: %VERSION%
echo Target Architecture: %ARCH%
echo.

where wsl >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERROR] WSL is not installed or not in PATH.
    echo Please install WSL with: wsl --install
    pause
    exit /b 1
)

set "SCRIPT_DIR=%~dp0"
set "PROJECT_ROOT=%SCRIPT_DIR%..\..\"
pushd "%PROJECT_ROOT%"
set "CURRENT_DIR=%CD%"
popd

:: Convert Windows path to WSL path (e.g. D:\path -> /mnt/d/path)
for /f "usebackq tokens=*" %%i in (`wsl wslpath -u "%CURRENT_DIR%"`) do set "WSL_PATH=%%i"

echo [WSL] Working directory: %WSL_PATH%
echo [WSL] Executing installer/linux/build-deb.sh...

set "VERSION_ARG="
if not "%VERSION%"=="" set "VERSION_ARG=--version %VERSION%"
wsl bash -c "cd '%WSL_PATH%' && dos2unix installer/linux/build-deb.sh 2>/dev/null || sed -i 's/\r$//' installer/linux/build-deb.sh && chmod +x installer/linux/build-deb.sh && ./installer/linux/build-deb.sh %VERSION_ARG% --arch %ARCH%"

if %ERRORLEVEL% neq 0 (
    echo.
    echo [WARNING] If the build failed inside WSL, verify that Node.js, Rust/Cargo, and dpkg-deb are installed in your WSL distribution:
    echo   wsl sudo apt update
    echo   wsl sudo apt install -y build-essential curl pkg-config libsqlite3-dev
    echo   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
    echo.
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo ==========================================================
echo [SUCCESS] Linux Debian package generation complete!
echo Check output in: dist-installer/
echo ==========================================================

if "%~3"=="/nopause" goto :end
pause
:end

