#!/bin/bash
# 70城住宅价格指数看板 - Mac 一键启动脚本
# 双击即可启动本地服务并打开浏览器；关闭终端窗口即可停止服务。

cd "$(dirname "$0")" || exit 1

PORT=8000
URL="http://127.0.0.1:${PORT}/"

# 如果服务已经在运行，直接打开浏览器
if curl -s -m 2 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
  echo "服务已在运行：${URL}"
  open "${URL}"
  exit 0
fi

# 首次运行自动创建虚拟环境并安装依赖
if [ ! -x ".venv/bin/uvicorn" ]; then
  echo "首次启动，正在准备运行环境..."
  python3 -m venv .venv || { echo "创建虚拟环境失败，请确认已安装 Python 3"; exit 1; }
  .venv/bin/pip install -q -r requirements.txt || { echo "安装依赖失败，请检查网络"; exit 1; }
fi

echo "正在启动服务：${URL}"
echo "关闭此终端窗口或按 Ctrl+C 即可停止服务。"

# 等服务起来后自动打开浏览器
(
  for i in $(seq 1 30); do
    if curl -s -m 1 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
      open "${URL}"
      break
    fi
    sleep 0.5
  done
) &

exec .venv/bin/uvicorn backend.main:app --host 127.0.0.1 --port "${PORT}"
