@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\dependencies.ps1" %*
set "status=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %status%
