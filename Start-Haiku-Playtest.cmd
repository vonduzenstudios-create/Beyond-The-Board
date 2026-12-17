@echo off
setlocal
cd /d "%~dp0"
title Beyond the Board - Haiku playtest
powershell.exe -NoProfile -STA -ExecutionPolicy RemoteSigned -File "%~dp0tools\host-playtest.ps1"
if errorlevel 1 pause
