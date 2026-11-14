@echo off
setlocal enabledelayedexpansion

echo ==========================================================
echo   TraceBench Portable Zero-Install Generator
echo ==========================================================

set PORTABLE_DIR=dist-portable\TraceBench-v1.0.0-Portable
set ZIP_FILE=dist-installer\TraceBench-v1.0.0-Portable-Windows-x64.zip

echo [1/4] Preparing output directories...
if exist "%PORTABLE_DIR%" rmdir /s /q "%PORTABLE_DIR%"
mkdir "%PORTABLE_DIR%"
mkdir "%PORTABLE_DIR%\dist"
if not exist "dist-installer" mkdir "dist-installer"

echo [2/4] Copying compiled production binaries and assets...
copy /y "backend\target\release\tracebench_backend.exe" "%PORTABLE_DIR%\TraceBench.exe" > nul
xcopy /e /i /y "frontend\dist\*" "%PORTABLE_DIR%\dist" > nul

echo [3/4] Creating Portable Quick-Launchers and Documentation...

:: Write TraceBench-Portable.bat launcher
(
echo @echo off
echo title TraceBench Portable Engine
echo echo =========================================================
echo echo   TraceBench Portable Standard - No Install Required
echo echo =========================================================
echo echo Starting TraceBench engine and launching UI in browser...
echo cd /d "%%~dp0"
echo start "" "TraceBench.exe"
) > "%PORTABLE_DIR%\TraceBench-Portable.bat"

:: Write README-PORTABLE.txt
(
echo ===============================================================================
echo   TraceBench Portable Edition - Zero Installation Required (Windows x64^)
echo ===============================================================================
echo.
echo TraceBench is a high-frequency, ultra-low overhead application telemetry 
echo profiler and comparative performance benchmarking platform.
echo.
echo HOW TO RUN:
echo 1. Double-click "TraceBench-Portable.bat" (or "TraceBench.exe"^).
echo 2. TraceBench starts instantly and opens the interactive dashboard in your 
echo    default web browser at: http://127.0.0.1:4820
echo.
echo FEATURES:
echo - Zero installation: Runs anywhere from USB drive, Desktop, or Downloads.
echo - No administrator privileges required for standard application telemetry.
echo - Self-contained SQLite database (tracebench.db created in this folder^).
echo - Ultra-low overhead: ^<0.2%% CPU and ^<25 MB RAM idle footprint.
echo.
echo COMMAND-LINE FLAGS:
echo   TraceBench.exe            - Normal launch and auto-opens default browser
echo   TraceBench.exe --no-open  - Runs in background/daemon headless mode
echo.
echo ===============================================================================
) > "%PORTABLE_DIR%\README-PORTABLE.txt"

echo [4/4] Generating ZIP archive for instant portable download...
powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; if (Test-Path '%ZIP_FILE%') { Remove-Item -Force '%ZIP_FILE%' }; [System.IO.Compression.ZipFile]::CreateFromDirectory((Resolve-Path '%PORTABLE_DIR%'), (Join-Path (Resolve-Path .) '%ZIP_FILE%'))"

echo.
echo ==========================================================
echo   TraceBench Portable successfully created!
echo   Folder:  %PORTABLE_DIR%
echo   Zip:     %ZIP_FILE%
echo ==========================================================
