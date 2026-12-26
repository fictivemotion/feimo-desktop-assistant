@echo off
setlocal
chcp 65001 >nul
title FeiMo助手
cd /d "%~dp0"
if not exist node_modules\.bin\electron.cmd (
  echo [首次运行] 正在按锁文件安装依赖...
  call npm ci || goto :err
)
call npm start
if errorlevel 1 goto :err
exit /b 0
:err
echo 源码启动失败。请查看 RELEASE.md 中的 Windows 构建环境与故障排查。
echo 直接安装请访问 https://github.com/fictivemotion/feimo-desktop-assistant/releases/latest
pause
exit /b 1
