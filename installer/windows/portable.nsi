; Single-file portable TraceBench: unpacks into a folder beside itself and starts. Nothing is installed.

!ifndef PRODUCT_VERSION
  !error "PRODUCT_VERSION is not defined; build with build-installer.ps1"
!endif

Name "TraceBench ${PRODUCT_VERSION} Portable"
OutFile "..\..\dist-installer\TraceBench-Portable-v${PRODUCT_VERSION}-x64.exe"
InstallDir "$EXEDIR\TraceBench-Portable"
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID lzma
Icon "..\..\backend\assets\tracebench.ico"

VIProductVersion "${PRODUCT_VERSION}.0"
VIAddVersionKey "ProductName" "TraceBench"
VIAddVersionKey "ProductVersion" "${PRODUCT_VERSION}"
VIAddVersionKey "FileVersion" "${PRODUCT_VERSION}"
VIAddVersionKey "FileDescription" "TraceBench Portable"
VIAddVersionKey "LegalCopyright" "TraceBench Systems"

Section
  ; already running: starting it again only opens the browser
  IfFileExists "$INSTDIR\TraceBench.exe" 0 unpack
    ClearErrors
    FileOpen $0 "$INSTDIR\TraceBench.exe" a
    IfErrors launch
    FileClose $0

  unpack:
  RMDir /r "$INSTDIR\dist"
  SetOverwrite on
  SetOutPath "$INSTDIR\dist"
  File /r "..\..\frontend\dist\*.*"
  SetOutPath "$INSTDIR"
  File /oname=TraceBench.exe "${BACKEND_EXE}"
  IfErrors 0 launch
    MessageBox MB_ICONSTOP "TraceBench could not be unpacked into $INSTDIR. Move this file to a folder you can write to."
    Abort

  launch:
  SetOutPath "$INSTDIR"
  Exec '"$INSTDIR\TraceBench.exe"'
SectionEnd
