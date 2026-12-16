@echo off
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\review-dashboard.ps1" -Mode local
if errorlevel 1 echo Local review stopped.
pause
