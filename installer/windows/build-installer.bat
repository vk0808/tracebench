@echo off
setlocal enabledelayedexpansion

echo ==========================================================
echo   TraceBench Windows One-Click Installer Quick Generator
echo ==========================================================

set "SCRIPT_DIR=%~dp0"
set "PROJECT_ROOT=%SCRIPT_DIR%..\..\"
pushd "%PROJECT_ROOT%"

set "VERSION=1.0.0"
if not "%~1"=="" set "VERSION=%~1"

echo.
echo [1/3] Building Frontend Production Dist...
cd /d "%PROJECT_ROOT%frontend"
call npm run build
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Frontend build failed with code %ERRORLEVEL%.
    popd
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [2/3] Building Rust Backend (Release Profile)...
cd /d "%PROJECT_ROOT%backend"
call "%USERPROFILE%\.cargo\bin\cargo.exe" build --release
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Rust backend build failed with code %ERRORLEVEL%.
    popd
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [3/3] Compiling NSIS Installer...
if not exist "%PROJECT_ROOT%dist-installer" mkdir "%PROJECT_ROOT%dist-installer"

set "NSIS_EXE=C:\Program Files (x86)\NSIS\makensis.exe"
if not exist "!NSIS_EXE!" (
    where makensis >nul 2>&1
    if %ERRORLEVEL% equ 0 (
        set "NSIS_EXE=makensis"
    ) else (
        echo [ERROR] NSIS compiler (makensis.exe) not found at:
        echo   C:\Program Files (x86)\NSIS\makensis.exe
        echo Please ensure NSIS is installed.
        popd
        pause
        exit /b 1
    )
)

cd /d "%SCRIPT_DIR%"
"!NSIS_EXE!" /DPRODUCT_VERSION=%VERSION% tracebench.nsi
if %ERRORLEVEL% neq 0 (
    echo [ERROR] NSIS compilation failed with code %ERRORLEVEL%.
    popd
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo ==========================================================
echo [SUCCESS] Windows Installer built successfully!
echo Target: %PROJECT_ROOT%dist-installer\TraceBench-Setup-v%VERSION%-x64.exe
echo ==========================================================
popd

if "%~2"=="/nopause" goto :end
pause
:end
