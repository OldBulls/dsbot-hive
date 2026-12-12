#!/usr/bin/env bash
# dsbot-hive: Linux restic --password-command 包装脚本
# 优先使用 libsecret (secret-tool)；无桌面/未解锁时自动降级读取 0600 权限本地密钥文件。
# 初始化示例（桌面环境）：
#   secret-tool store --label="AI KB Restic" service dsbot-hive-restic account "$USER"
# 无桌面降级初始化：
#   install -m 600 /dev/null "$HOME/.config/dsbot-hive/restic.pw" && (stty -echo; read -r pw; stty echo; printf '%s\n' "$pw" > "$HOME/.config/dsbot-hive/restic.pw")
set -euo pipefail

SERVICE_NAME="${RESTIC_KEYCHAIN_SERVICE:-dsbot-hive-restic}"
ACCOUNT_NAME="${RESTIC_KEYCHAIN_ACCOUNT:-$USER}"
FALLBACK_FILE="${RESTIC_PW_FILE:-$HOME/.config/dsbot-hive/restic.pw}"

if command -v secret-tool >/dev/null 2>&1; then
  PW="$(secret-tool lookup service "$SERVICE_NAME" account "$ACCOUNT_NAME" 2>/dev/null || true)"
  if [ -n "$PW" ]; then
    printf '%s\n' "$PW"
    exit 0
  fi
fi

if [ -f "$FALLBACK_FILE" ]; then
  PERM="$(stat -c '%a' "$FALLBACK_FILE" 2>/dev/null || stat -f '%Lp' "$FALLBACK_FILE" 2>/dev/null || echo '')"
  if [ "$PERM" != "600" ] && [ "$PERM" != "400" ]; then
    echo "ERROR: Fallback password file permissions too open ($PERM); run chmod 600 on it." >&2
    exit 1
  fi
  PW="$(head -n1 "$FALLBACK_FILE" | tr -d '\r\n')"
  if [ -z "$PW" ]; then
    echo "ERROR: Fallback password file is empty." >&2
    exit 1
  fi
  printf '%s\n' "$PW"
  exit 0
fi

echo "ERROR: No restic password found in secret-tool or fallback file ($FALLBACK_FILE)." >&2
exit 1
