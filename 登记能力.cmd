@echo off
cd /d "%~dp0"
echo Registers scripts\capabilities\*.json into the capability center. Director Desk must be running.
"node_modules\bun\bin\bun.exe" "scripts\register-capabilities.mjs" %*
echo.
pause
