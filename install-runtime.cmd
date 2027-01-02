@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1 || goto missing
where npm.cmd >nul 2>&1 || goto missing
node.exe -e "process.exit(process.arch==='x64' && process.versions.node.split('.')[0]==='24' ? 0 : 1)" || goto missing
set "ONNXRUNTIME_NODE_INSTALL=skip"
echo Installing Flictzz Editor dependencies from the package lock.
call npm.cmd ci --no-audit --no-fund
if errorlevel 1 goto failed
call npm.cmd run build
if errorlevel 1 goto failed
if not exist "node_modules\electron\dist\electron.exe" goto failed
if not exist "build\main.cjs" goto failed
if not exist "dist\index.html" goto failed
exit /b 0
:missing
echo Install Node.js 24 for Windows x64 with npm, then run install-runtime.cmd again.
pause
exit /b 2
:failed
echo Installation did not finish. Check the network and errors above.
echo You can retry using install-runtime.cmd in the installation folder.
pause
exit /b 1
