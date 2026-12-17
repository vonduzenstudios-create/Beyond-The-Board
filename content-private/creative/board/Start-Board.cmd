@echo off
cd /d "%~dp0"
title Beyond the Board - keep open for the website and desktop alerts
node board.cjs desktop open
if errorlevel 1 pause
