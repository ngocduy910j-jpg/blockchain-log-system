@echo off
setlocal
cd /d "%~dp0"
call npm.cmd run napthe
if errorlevel 1 pause
