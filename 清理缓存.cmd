@echo off
cd /d "%~dp0"
echo Deletes experiments\dual-engine-shot\node_modules (about 2.2 GB, mostly render cache).
echo Reinstall later with: cd experiments\dual-engine-shot then npm ci
set /p OK=Type Y to continue: 
if /i not "%OK%"=="Y" goto end
if exist "experiments\dual-engine-shot\node_modules" rmdir /s /q "experiments\dual-engine-shot\node_modules"
echo Done.
:end
pause
