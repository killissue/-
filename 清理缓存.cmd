@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\clear-cache.ps1"
set "DIRECTOR_CACHE_EXIT=%ERRORLEVEL%"
pause
exit /b %DIRECTOR_CACHE_EXIT%
