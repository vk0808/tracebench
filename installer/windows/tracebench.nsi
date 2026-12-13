; TraceBench installer. Build with build-installer.ps1, which supplies the version and paths.

!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef PRODUCT_VERSION
  !error "PRODUCT_VERSION is not defined; build with build-installer.ps1"
!endif

!define PRODUCT_NAME "TraceBench"
!define PRODUCT_PUBLISHER "TraceBench Systems"
!define PRODUCT_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_NAME}"

Name "${PRODUCT_NAME} ${PRODUCT_VERSION}"
OutFile "..\..\dist-installer\TraceBench-Setup-v${PRODUCT_VERSION}-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\TraceBench"
InstallDirRegKey HKCU "${PRODUCT_UNINST_KEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma

VIProductVersion "${PRODUCT_VERSION}.0"
VIAddVersionKey "ProductName" "${PRODUCT_NAME}"
VIAddVersionKey "ProductVersion" "${PRODUCT_VERSION}"
VIAddVersionKey "FileVersion" "${PRODUCT_VERSION}"
VIAddVersionKey "FileDescription" "${PRODUCT_NAME} Setup"
VIAddVersionKey "CompanyName" "${PRODUCT_PUBLISHER}"
VIAddVersionKey "LegalCopyright" "${PRODUCT_PUBLISHER}"

!define MUI_ICON "..\..\backend\assets\tracebench.ico"
!define MUI_UNICON "..\..\backend\assets\tracebench.ico"
!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\TraceBench.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch TraceBench Now"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "English"

; A running program keeps its file locked, so opening it for writing fails
!macro RequireClosed UN FILE
  IfFileExists "$INSTDIR\${FILE}" 0 closed_${UN}${FILE}
  retry_${UN}${FILE}:
    ClearErrors
    FileOpen $0 "$INSTDIR\${FILE}" a
    IfErrors 0 opened_${UN}${FILE}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "TraceBench is running. Close its window, then choose Retry." /SD IDCANCEL IDRETRY retry_${UN}${FILE}
    Abort "TraceBench is still running."
  opened_${UN}${FILE}:
    FileClose $0
  closed_${UN}${FILE}:
!macroend

Section "MainSection" SEC01
  !insertmacro RequireClosed "i" "TraceBench.exe"
  !insertmacro RequireClosed "i" "tracebench_backend.exe"

  ; 1.0 layout
  Delete "$INSTDIR\tracebench_backend.exe"
  Delete "$INSTDIR\TraceBench.bat"
  ; asset names change every build
  RMDir /r "$INSTDIR\dist"

  SetOverwrite on
  SetOutPath "$INSTDIR\dist"
  File /r "..\..\frontend\dist\*.*"
  SetOutPath "$INSTDIR"
  File /oname=TraceBench.exe "${BACKEND_EXE}"

  ; minimised: the console window is how the user stops TraceBench
  CreateDirectory "$SMPROGRAMS\TraceBench"
  CreateShortcut "$SMPROGRAMS\TraceBench\TraceBench.lnk" "$INSTDIR\TraceBench.exe" "" "$INSTDIR\TraceBench.exe" 0 SW_SHOWMINIMIZED
  CreateShortcut "$SMPROGRAMS\TraceBench\Uninstall TraceBench.lnk" "$INSTDIR\uninst.exe"
  CreateShortcut "$DESKTOP\TraceBench.lnk" "$INSTDIR\TraceBench.exe" "" "$INSTDIR\TraceBench.exe" 0 SW_SHOWMINIMIZED

  WriteUninstaller "$INSTDIR\uninst.exe"

  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "Publisher" "${PRODUCT_PUBLISHER}"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "DisplayIcon" "$INSTDIR\TraceBench.exe"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "UninstallString" '"$INSTDIR\uninst.exe"'
  WriteRegDWORD HKCU "${PRODUCT_UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${PRODUCT_UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${PRODUCT_UNINST_KEY}" "EstimatedSize" "$0"
SectionEnd

Section Uninstall
  !insertmacro RequireClosed "u" "TraceBench.exe"

  Delete "$DESKTOP\TraceBench.lnk"
  Delete "$SMPROGRAMS\TraceBench\TraceBench.lnk"
  Delete "$SMPROGRAMS\TraceBench\Uninstall TraceBench.lnk"
  RMDir "$SMPROGRAMS\TraceBench"

  RMDir /r "$INSTDIR\dist"
  Delete "$INSTDIR\TraceBench.exe"
  Delete "$INSTDIR\uninst.exe"

  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your recorded benchmarks and memory dumps?" /SD IDNO IDNO keep
    Delete "$INSTDIR\tracebench.db"
    Delete "$INSTDIR\tracebench.db-shm"
    Delete "$INSTDIR\tracebench.db-wal"
    RMDir /r "$INSTDIR\dumps"
  keep:
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "${PRODUCT_UNINST_KEY}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\TraceBench.exe"
  SetAutoClose true
SectionEnd
