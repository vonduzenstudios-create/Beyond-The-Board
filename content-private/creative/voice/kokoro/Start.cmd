@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" 2>nul
if errorlevel 1 (
 echo Install Node.js 24 LTS from https://nodejs.org/ then reopen Start.cmd.
 pause
 exit /b 1
)
if not exist ".voice-ready" (
 echo Installing Kokoro in this folder. The first run needs internet access.
 call npm.cmd install --no-audit --no-fund --omit=dev --fetch-retries=1
 if errorlevel 1 (
  echo Package installation failed. See the npm message above.
  pause
  exit /b 1
 )
 echo ready>.voice-ready
)
node --use-system-ca server.mjs --open
pause
