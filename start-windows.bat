@echo off
setlocal
cd /d "%~dp0"
echo BlockLog Guard - Windows Event Log
echo Open http://127.0.0.1:3110/windows.html after startup
call npm.cmd run windows
if errorlevel 1 pause
