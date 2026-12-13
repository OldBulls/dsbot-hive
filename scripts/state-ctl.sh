#!/usr/bin/env bash
# dsbot-hive: state-ctl 薄包装（macOS / Linux）
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
NODE_BIN="$(command -v node 2>/dev/null || true)"
if [ -z "$NODE_BIN" ]; then
  for cand in /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node"; do
    if [ -x "$cand" ]; then NODE_BIN="$cand"; break; fi
  done
fi
if [ -z "$NODE_BIN" ]; then
  echo "[错误] 没找到 Node.js（需要 22.19 或更新版本）。" >&2
  echo "  macOS：brew install node@22   或从 https://nodejs.org/zh-cn 下载安装包" >&2
  echo "  Windows：用官方安装包，或 winget install OpenJS.NodeJS.LTS" >&2
  echo "  Linux：用 nvm（https://github.com/nvm-sh/nvm）装 22，或系统包管理器装 nodejs" >&2
  echo "  装完重开终端，跑 node -v 确认，再执行本命令。" >&2
  exit 127
fi
exec "$NODE_BIN" "$SCRIPT_DIR/state-ctl.mjs" "$@"
