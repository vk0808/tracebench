; ==============================================================================
; TraceBench NSIS One-Click Installer Script
; Modern UI 2 with Desktop & Start Menu Shortcuts, Uninstaller & Add/Remove Programs
; ==============================================================================

!include "MUI2.nsh"
!include "FileFunc.nsh"

; General Definitions
!define PRODUCT_NAME "TraceBench"
!ifndef PRODUCT_VERSION
  !define PRODUCT_VERSION "1.0.0"
!endif
!define PRODUCT_PUBLISHER "TraceBench Systems"
!define PRODUCT_WEB_SITE "https://github.com/tracebench"
!define PRODUCT_DIR_REGKEY "Software\Microsoft\Windows\CurrentVersion\App Paths\TraceBench.exe"
!define PRODUCT_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_NAME}"
!define PRODUCT_UNINST_ROOT_KEY "HKCU"

; Installer Attributes
Name "${PRODUCT_NAME} ${PRODUCT_VERSION}"
OutFile "..\..\dist-installer\TraceBench-Setup-v${PRODUCT_VERSION}-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\TraceBench"
InstallDirRegKey ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_DIR_REGKEY}" ""
RequestExecutionLevel user
SetCompressor /SOLID lzma

; Interface Configuration
!define MUI_ABORTWARNING

; Installer Pages (One-Click flow with Directory & Finish)
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\TraceBench.bat"
!define MUI_FINISHPAGE_RUN_TEXT "Launch TraceBench Now"
!insertmacro MUI_PAGE_FINISH

; Uninstaller Pages
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

; Languages
!insertmacro MUI_LANGUAGE "English"

; Installation Section
Section "MainSection" SEC01
  SetOutPath "$INSTDIR"
  SetOverwrite on

  ; Copy backend executable
  File /oname=tracebench_backend.exe "..\..\backend\target\release\tracebench_backend.exe"

  ; Copy frontend distribution assets
  SetOutPath "$INSTDIR\dist"
  File /r "..\..\frontend\dist\*.*"

  ; Create Launcher Batch Script (Starts backend with --open and minimizes terminal)
  SetOutPath "$INSTDIR"
  FileOpen $0 "$INSTDIR\TraceBench.bat" w
  FileWrite $0 '@echo off$\r$\n'
  FileWrite $0 'start "" "%~dp0tracebench_backend.exe" --open$\r$\n'
  FileClose $0

  ; Create Shortcuts in Start Menu and Desktop
  CreateDirectory "$SMPROGRAMS\TraceBench"
  CreateShortcut "$SMPROGRAMS\TraceBench\TraceBench.lnk" "$INSTDIR\TraceBench.bat" "" "$INSTDIR\tracebench_backend.exe" 0
  CreateShortcut "$SMPROGRAMS\TraceBench\Uninstall TraceBench.lnk" "$INSTDIR\uninst.exe"
  CreateShortcut "$DESKTOP\TraceBench.lnk" "$INSTDIR\TraceBench.bat" "" "$INSTDIR\tracebench_backend.exe" 0

  ; Write Uninstaller
  WriteUninstaller "$INSTDIR\uninst.exe"

  ; Registry Keys for Add/Remove Programs
  WriteRegStr ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_DIR_REGKEY}" "" "$INSTDIR\TraceBench.bat"
  WriteRegStr ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "DisplayName" "$(^Name)"
  WriteRegStr ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "UninstallString" "$INSTDIR\uninst.exe"
  WriteRegStr ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "DisplayIcon" "$INSTDIR\tracebench_backend.exe"
  WriteRegStr ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "URLInfoAbout" "${PRODUCT_WEB_SITE}"
  WriteRegStr ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}" "Publisher" "${PRODUCT_PUBLISHER}"
SectionEnd

; Uninstallation Section
Section Uninstall
  ; Remove Desktop & Start Menu Shortcuts
  Delete "$DESKTOP\TraceBench.lnk"
  Delete "$SMPROGRAMS\TraceBench\TraceBench.lnk"
  Delete "$SMPROGRAMS\TraceBench\Uninstall TraceBench.lnk"
  RMDir "$SMPROGRAMS\TraceBench"

  ; Remove Installed Files
  RMDir /r "$INSTDIR\dist"
  Delete "$INSTDIR\tracebench_backend.exe"
  Delete "$INSTDIR\TraceBench.bat"
  Delete "$INSTDIR\tracebench.db"
  Delete "$INSTDIR\tracebench.db-shm"
  Delete "$INSTDIR\tracebench.db-wal"
  Delete "$INSTDIR\uninst.exe"
  RMDir "$INSTDIR"

  ; Remove Registry Keys
  DeleteRegKey ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_UNINST_KEY}"
  DeleteRegKey ${PRODUCT_UNINST_ROOT_KEY} "${PRODUCT_DIR_REGKEY}"
  SetAutoClose true
SectionEnd
