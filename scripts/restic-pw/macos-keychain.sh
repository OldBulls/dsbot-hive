#!/usr/bin/env bash
# dsbot-hive: macOS restic --password-command 包装脚本（读取 macOS Keychain）
# 初始化写入示例（在终端中手动执行，绝不把口令写进脚本或聊天框）：
#   security add-generic-password -a "$USER" -s "dsbot-hive-restic" -w
# 使用示例：
#   restic -r /Volumes/BackupDrive/kb-restic --password-command "scripts/restic-pw/macos-keychain.sh" snapshots
set -euo pipefail

SERVICE_NAME="${RESTIC_KEYCHAIN_SERVICE:-dsbot-hive-restic}"
ACCOUNT_NAME="${RESTIC_KEYCHAIN_ACCOUNT:-${USER:-$(id -un)}}"

if ! command -v security >/dev/null 2>&1; then
  echo "ERROR: macOS security CLI not found." >&2
  exit 127
fi

PW="$(security find-generic-password -a "$ACCOUNT_NAME" -s "$SERVICE_NAME" -w 2>/dev/null || true)"
if [ -z "$PW" ]; then
  echo "ERROR: Keychain entry not found (service=$SERVICE_NAME). Run: security add-generic-password -a \"\$USER\" -s \"$SERVICE_NAME\" -w" >&2
  exit 1
fi

printf '%s\n' "$PW"
