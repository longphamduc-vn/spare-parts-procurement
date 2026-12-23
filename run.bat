@echo off
setlocal
title procurement-system
rem Same commands and options as run.ps1 (run.bat help).
rem ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" %*
set ERR=%ERRORLEVEL%
if %ERR% NEQ 0 (
    echo.
    echo [ERROR] Runner exited with code: %ERR%
    pause
    exit /b %ERR%
)
