@echo off
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\review-dashboard.ps1" -Mode staging
if errorlevel 1 echo Review stopped. Production was not targeted.
pause
