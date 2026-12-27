#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  echo "[首次运行] 正在安装前端依赖 npm install ..."
  npm install
fi

if [ ! -x ".venv-voice/bin/python" ]; then
  echo "[首次运行] 正在初始化本地语音环境 npm run setup ..."
  npm run setup
fi

node scripts/launch.mjs "$@"
