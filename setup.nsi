Unicode true
Name "Flictzz Editor"
OutFile "release\Flictzz-Setup.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Flictzz Editor"
SetCompressor zlib
ShowInstDetails show
!include "MUI2.nsh"
!include "LogicLib.nsh"
!define MUI_WELCOMEPAGE_TITLE "Install Flictzz Editor"
!define MUI_WELCOMEPAGE_TEXT "This per-user development build requires Windows x64, Node.js 24 x64 with npm, an internet connection and about 3 GB of free space.$\r$\n$\r$\nSetup copies the project, downloads dependencies using npm and builds the app. Your videos stay on this computer.$\r$\n$\r$\nKeep projects and source footage in a separate folder."
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE checkDirectory
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\QUICKSTART.md"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Read the quick start"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "English"
Function checkDirectory
  IfFileExists "$INSTDIR\*.*" 0 +3
  MessageBox MB_ICONEXCLAMATION "Choose a new folder. Existing files will be left alone."
  Abort
FunctionEnd
Section "Flictzz Editor"
  Call checkDirectory
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File "package.json"
  File "package-lock.json"
  File "index.html"
  File "tsconfig.json"
  File "bundle.mjs"
  File "vite.config.ts"
  File "review-agent.mjs"
  File "Start-Flictzz.cmd"
  File "install-runtime.cmd"
  File "README.md"
  File "QUICKSTART.md"
  File "LICENSES.md"
  File "NSIS-NOTICES.txt"
  File "PLAN.md"
  File "DECISIONS.md"
  File "licenses.mjs"
  File "STATUS.md"
  File "CONNECT.md"
  File "Flictzz.mcpb"
  SetOutPath "$INSTDIR\extension"
  File "extension\*.*"
  SetOutPath "$INSTDIR\public"
  File "public\*.*"
  SetOutPath "$INSTDIR\src"
  File "src\*.*"
  SetOutPath "$INSTDIR\test"
  File "test\*.*"
  SetOutPath "$INSTDIR"
  DetailPrint "Installing locked dependencies and building the desktop app..."
  ClearErrors
  ExecWait '"$SYSDIR\cmd.exe" /d /c call install-runtime.cmd' $0
  IfErrors failed
  IntCmp $0 0 completed failed failed
failed:
  MessageBox MB_ICONEXCLAMATION "Flictzz could not finish installing. Install Node.js 24 x64 with npm, check your connection, then run Start-Flictzz.cmd in $INSTDIR."
  Abort
completed:
  CreateShortcut "$SMPROGRAMS\Flictzz Editor.lnk" "$INSTDIR\node_modules\electron\dist\electron.exe" '"$INSTDIR"'
SectionEnd
