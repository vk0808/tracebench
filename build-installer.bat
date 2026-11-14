@echo off
set "SCRIPT_DIR=%~dp0"
call "%SCRIPT_DIR%installer\windows\build-installer.bat" %*

