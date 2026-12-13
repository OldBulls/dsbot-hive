#!/usr/bin/env bash
# dsbot-hive: macOS / Linux 开发环境自动诊断与安装脚本
# 安全红线：默认 --dry-run 只输出诊断与安装/PATH 复用计划及回滚命令，必须显式传 --apply 才执行；
# 严禁修改运行中 <DSH_HOME>/profiles/、cordis.patch.yml、bot/state.json 或自动运行 ds-bot doctor --fix。
set -euo pipefail

APPLY="false"
NPM_REGISTRY="https://registry.npmmirror.com"
PIP_INDEX="https://pypi.tuna.tsinghua.edu.cn/simple"

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) APPLY="false"; shift ;;
    --apply) APPLY="true"; shift ;;
    -h|--help)
      echo "Usage: dev-env-setup.sh [--dry-run | --apply]"
      exit 0
      ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

OS_NAME="$(uname -s | tr '[:upper:]' '[:lower:]')"
echo "=== dsbot-hive dev-env-setup (mode=$([ "$APPLY" = "true" ] && echo APPLY || echo DRY-RUN), os=$OS_NAME) ==="

# 1. 检测可复用的非默认路径工具，优先修 PATH 而非重复安装
REUSE_HINTS=()
check_reuse() {
  local tool="$1"
  shift
  if command -v "$tool" >/dev/null 2>&1; then
    echo "[OK] $tool 已在默认 PATH：$(command -v "$tool")"
    return 0
  fi
  for cand in "$@"; do
    if [ -x "$cand" ]; then
      local dir
      dir="$(dirname "$cand")"
      echo "[REUSE] 检测到未进 PATH 的 $tool：$cand（优先复用，不重复安装）"
      REUSE_HINTS+=("export PATH=\"$dir:\$PATH\"")
      return 0
    fi
  done
  return 1
}

NEED_NODE="false"
check_reuse node /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node" || NEED_NODE="true"

NEED_UV="false"
check_reuse uv "$HOME/.local/bin/uv" "$HOME/.cargo/bin/uv" /opt/homebrew/bin/uv /usr/local/bin/uv || NEED_UV="true"

NEED_GIT="false"
if [ "$OS_NAME" = "darwin" ] && ! xcode-select -p >/dev/null 2>&1; then
  echo "[MISSING] macOS 缺少 Xcode Command Line Tools（Git 空壳），需先运行：xcode-select --install"
  NEED_GIT="true"
else
  check_reuse git /opt/homebrew/bin/git /usr/local/bin/git /usr/bin/git || NEED_GIT="true"
fi

echo ""
echo "--- 计划变更 ---"
if [ "${#REUSE_HINTS[@]}" -gt 0 ]; then
  echo "1) 复用已有二进制（追加到 ~/.zshrc 或 ~/.bashrc）："
  for h in "${REUSE_HINTS[@]}"; do
    echo "   $h"
  done
fi
echo "2) 国内镜像配置："
echo "   npm config set registry $NPM_REGISTRY"
echo "   uv/pip 镜像：$PIP_INDEX"
[ "$NEED_NODE" = "true" ] && echo "3) 安装 Node.js 22 LTS（推荐 22.19+ / 24 LTS）"
[ "$NEED_UV" = "true" ] && echo "4) 安装 uv（并用于隔离 Python 3.12 环境，避免污染系统 Python 或踩 3.14/3.15 坑）"

echo ""
echo "--- 回滚命令参考 ---"
echo "  npm config delete registry"
echo "  若通过 brew 安装：brew uninstall node@22"
echo "  若写入 shell profile：从 ~/.zshrc 或 ~/.bashrc 删除对应 PATH 行"

if [ "$APPLY" != "true" ]; then
  echo ""
  echo "[DRY-RUN] 未执行任何修改。确认计划无误后请显式运行：bash scripts/dev-env-setup.sh --apply"
  exit 0
fi

# ==================== --apply 执行区 ====================
if command -v npm >/dev/null 2>&1; then
  CUR_REG="$(npm config get registry 2>/dev/null | tr -d '\r\n' || true)"
  case "$CUR_REG" in
    ""|"undefined"|"https://registry.npmjs.org/"|"https://registry.npmjs.org"|"https://registry.npmmirror.com/"|"https://registry.npmmirror.com")
      npm config set registry "$NPM_REGISTRY"
      echo "[APPLIED] npm registry -> $NPM_REGISTRY"
      ;;
    *)
      echo "[SKIP] 检测到自定义/私服 npm registry（$CUR_REG），保留原配置不覆盖。"
      ;;
  esac
fi

if [ "$NEED_NODE" = "true" ]; then
  if [ "$OS_NAME" = "darwin" ] && command -v brew >/dev/null 2>&1; then
    brew install node@22
  elif [ "$OS_NAME" = "linux" ]; then
    if command -v apt-get >/dev/null 2>&1; then
      echo "[MANUAL] 请安装 Node.js 22：推荐用 nvm（curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash && nvm install 22）；"
      echo "         或用系统源：sudo apt-get install -y nodejs npm（版本可能偏旧，需 >= 22.19）。"
    elif command -v dnf >/dev/null 2>&1; then
      echo "[MANUAL] 请安装 Node.js 22：sudo dnf install -y nodejs，或 nvm install 22（需 >= 22.19）。"
    else
      echo "[MANUAL] 请安装 Node.js 22.19+ LTS（nvm install 22 或 https://nodejs.org/zh-cn）。"
    fi
  else
    echo "[MANUAL] 请安装 Node.js 22.19+ LTS（nvm install 22 或 https://nodejs.org/zh-cn）。"
  fi
fi

if [ "$NEED_UV" = "true" ]; then
  if command -v brew >/dev/null 2>&1; then
    brew install uv
  elif command -v pip3 >/dev/null 2>&1; then
    pip3 install --user -i "$PIP_INDEX" uv
  else
    echo "[MANUAL] 请从 https://docs.astral.sh/uv/ 安装 uv，然后运行 uv venv --python 3.12"
  fi
fi

echo "[DONE] dev-env-setup --apply 执行完毕。请重新运行 scripts/probe.sh 验真。"
