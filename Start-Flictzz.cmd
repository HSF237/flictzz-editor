@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 goto missing
where npm.cmd >nul 2>&1
if errorlevel 1 goto missing
if not exist node_modules\electron\dist\electron.exe (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
call npm.cmd start
if errorlevel 1 goto failed
exit /b 0
:missing
echo Install Node.js 24 for Windows x64 with npm, then run this file again.
pause
exit /b 1
:failed
echo Flictzz could not start. Check the error above and keep the project folder writable.
pause
exit /b 1
