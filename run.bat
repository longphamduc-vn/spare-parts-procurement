@echo off
setlocal
title Ops Platform - Unified Runner

echo ================================================================
echo   OPS PLATFORM - UNIFIED RUNNER
echo ================================================================
echo Usage: run.bat [start ^| setup ^| docker] [options]
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1" %*
set ERR=%ERRORLEVEL%
if %ERR% NEQ 0 (
    echo.
    echo [ERROR] Runner exited with code: %ERR%
    pause
    exit /b %ERR%
)
