@echo off
setlocal
cd /d "%~dp0"
if not exist "integration\napthe\local\node_modules\@php-wasm\node\package.json" (
  pushd "integration\napthe\local"
  call npm.cmd ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
  popd
)
echo http://127.0.0.1:3120/deposits.html
call npm.cmd run napthe:local
if errorlevel 1 pause
