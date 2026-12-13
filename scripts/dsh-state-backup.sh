#!/usr/bin/env bash
# 团队状态备份（通用版）：把 DSH 数据目录加密备份到 NAS / 外接盘。
# - 有 restic 且配置了仓库：restic 增量 + 加密 + 自动保留策略（推荐）
# - 没有 restic：降级为 tar.gz（明文，仅限你自己的私有盘）
#
# 需要设置的变量（写在 launchd / systemd 的环境里，或本脚本顶部）：
#   DSH_HOME      DSH 数据目录，默认 ~/.dsh
#   BACKUP_DEST   备份落点根目录（NAS 挂载点或外接盘），必填
#   RESTIC_REPO   restic 仓库目录（可选；设置则优先用 restic）
#   RESTIC_PWCMD  restic 取密码的命令（如 macOS Keychain 包装脚本）
#   KEEP_DAILY / KEEP_WEEKLY / KEEP_MONTHLY  保留份数，默认 14 / 8 / 6
set -uo pipefail

DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
BACKUP_DEST="${BACKUP_DEST:-}"
RESTIC_REPO="${RESTIC_REPO:-}"
RESTIC_PWCMD="${RESTIC_PWCMD:-}"
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"
KEEP_MONTHLY="${KEEP_MONTHLY:-6}"
LOG="${OPS_LOG:-$HOME/.local/state/dsh-ops/state-backup.log}"

mkdir -p "$(dirname "$LOG")" 2>/dev/null
log() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

log "=== 开始 ==="

if [ -z "$BACKUP_DEST" ]; then
  log "ERROR: 未设置 BACKUP_DEST（NAS 挂载点或外接盘路径），本轮跳过"
  exit 2
fi
if [ ! -d "$DSH_HOME" ]; then
  log "ERROR: DSH 数据目录不存在：$DSH_HOME"
  exit 2
fi

# 落点不可见时给一次机会：macOS 可用 osascript 重挂 SMB
if [ ! -d "$BACKUP_DEST" ]; then
  log "备份落点不可见：$BACKUP_DEST"
  if [ -n "${SMB_URL:-}" ] && command -v osascript >/dev/null 2>&1; then
    log "尝试重新挂载 $SMB_URL"
    osascript -e "mount volume \"$SMB_URL\"" >/dev/null 2>&1
    sleep 6
  fi
  if [ ! -d "$BACKUP_DEST" ]; then
    log "ERROR: 落点仍不可达，本轮放弃（请检查 NAS 是否开机/已登录）"
    exit 2
  fi
fi

# 配了 restic 仓库但没装 restic：明确告警，避免“以为加密了、其实明文”
if [ -n "$RESTIC_REPO" ] && ! command -v restic >/dev/null 2>&1; then
  log "WARN: 已配置 RESTIC_REPO 但系统里没有 restic，本轮会降级成 tar.gz 明文备份。"
  log "      安装：macOS「brew install restic」；Windows「winget install restic.restic」；Linux「sudo apt install restic」或 https://restic.net"
fi

# 优先 restic
if [ -n "$RESTIC_REPO" ] && command -v restic >/dev/null 2>&1; then
  log "模式：restic 增量备份 -> $RESTIC_REPO"
  PW_ARGS=()
  [ -n "$RESTIC_PWCMD" ] && PW_ARGS=(--password-command "$RESTIC_PWCMD")
  restic -r "$RESTIC_REPO" "${PW_ARGS[@]}" backup "$DSH_HOME" \
    --tag dsh-team-state \
    --exclude "$DSH_HOME/logs" \
    --exclude 'node_modules' \
    --exclude '*.sock' >> "$LOG" 2>&1
  RC=$?
  if [ $RC -eq 0 ]; then
    restic -r "$RESTIC_REPO" "${PW_ARGS[@]}" forget --tag dsh-team-state \
      --keep-daily "$KEEP_DAILY" --keep-weekly "$KEEP_WEEKLY" --keep-monthly "$KEEP_MONTHLY" --prune >> "$LOG" 2>&1
    log "保留策略完成 rc=$?"
    # 每周日做一次仓库完整性抽查，尽早发现静默损坏
    if [ "$(date +%u)" = "7" ]; then
      log "周日仓库完整性抽查（read-data-subset=5%）"
      restic -r "$RESTIC_REPO" "${PW_ARGS[@]}" check --read-data-subset=5% >> "$LOG" 2>&1
      log "仓库抽查完成 rc=$?"
    fi
  else
    log "ERROR: restic 备份失败 rc=$RC"
  fi
  log "=== 结束 rc=$RC ==="
  exit $RC
fi

# 降级：tar.gz
DEST_DIR="$BACKUP_DEST/dsh-state-backup"
mkdir -p "$DEST_DIR"
STAMP="$(date '+%Y%m%d-%H%M%S')"
OUT="$DEST_DIR/dsh-state-$STAMP.tar.gz"
log "模式：tar.gz 明文备份 -> $OUT"
tar -czf "$OUT" \
  -C "$(dirname "$DSH_HOME")" "$(basename "$DSH_HOME")" \
  --exclude='logs' --exclude='node_modules' --exclude='*.sock' >> "$LOG" 2>&1
RC=$?
if [ $RC -eq 0 ]; then
  log "备份成功：$(du -h "$OUT" | awk '{print $1}')"
  ls -1t "$DEST_DIR"/dsh-state-*.tar.gz 2>/dev/null | tail -n +$((KEEP_DAILY + 1)) | while read -r old; do
    rm -f "$old" && log "清理旧备份：$(basename "$old")"
  done
else
  log "ERROR: tar 备份失败 rc=$RC"
fi
log "=== 结束 rc=$RC ==="
exit $RC
