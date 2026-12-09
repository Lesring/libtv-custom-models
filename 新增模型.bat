@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install from https://nodejs.org/
  pause
  exit /b 1
)
node scripts\add-model.mjs %*
echo.
echo After adding, run 一键启用.bat again to refresh inject and start shim.
pause