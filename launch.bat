@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "node_modules" (
  echo [首次运行] 正在安装前端依赖 npm install ...
  call npm install
)

if not exist ".venv-voice\Scripts\python.exe" (
  echo [首次运行] 正在初始化本地语音环境 npm run setup ...
  call npm run setup
)

rem 默认在首次未保存 menuOpen 偏好时以简洁桌宠视图启动（不遮挡舞台）；传入 --menu 可默认展开右侧面板
node scripts\launch.mjs %*
