@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PS1=%~dp0install-windows.ps1"
set "ARGS=-NoProfile -ExecutionPolicy Bypass -File "%PS1%""

if /I "%~1"=="/uninstall" (
    powershell %ARGS% -Uninstall
) else (
    powershell %ARGS%
)

echo.
pause
