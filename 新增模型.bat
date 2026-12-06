@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未检测到 Node.js，请先安装 https://nodejs.org/
  pause
  exit /b 1
)
node scripts\add-model.mjs %*
echo.
echo 新增后请再运行 一键启用.bat 刷新注入并启动 shim。
pause
