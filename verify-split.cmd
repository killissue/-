@echo off
cd /d "%~dp0"
set LABEL=%1
if "%LABEL%"=="" set LABEL=check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\scripts\split-baseline.ps1" -Label %LABEL%
echo.
pause
