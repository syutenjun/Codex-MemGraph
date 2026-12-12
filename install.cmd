@echo off
setlocal
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
if errorlevel 1 (
  echo MemGraph requires Node.js 20 or later on PATH.
  goto failed
)
pushd "%~dp0" || goto failed
call codex plugin marketplace add .
if errorlevel 1 goto failed
call codex plugin add memgraph@memgraph-local
if errorlevel 1 goto failed
node scripts\sidebar.mjs --pin
if errorlevel 1 echo Sidebar setup was skipped. You can retry with node scripts\sidebar.mjs --pin
echo Restart the desktop app to load the sidebar.
echo MemGraph installed. Open a new local chat and review the two MemGraph hooks in Settings or /hooks.
popd
pause
exit /b 0

:failed
echo Installation failed. Check Node.js and the Codex CLI, then try again.
pause
exit /b 1
