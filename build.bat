@echo off
rem Installer, portable exe and zip. Options: -Only installer^|portable, -SkipBuild
call "%~dp0installer\windows\build-installer.bat" %*
