@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未检测到 Node.js，请先安装 https://nodejs.org/
  pause
  exit /b 1
)
if not exist ".env" copy ".env.example" ".env" >nul
echo 启动 LibTV Custom Video Shim ...
node src\server.js
pause
