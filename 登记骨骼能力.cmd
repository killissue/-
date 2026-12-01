@echo off
cd /d "%~dp0"
node scripts/register-capabilities.mjs humanoid-rig-local
pause
