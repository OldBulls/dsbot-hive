#!/usr/bin/env bash
# 团队状态本机自动备份（2.0 单机闭环版）：把 DSH 数据目录备份到本机安全目录（无需外置硬盘或 NAS）。
# - 默认落点：$HOME/.dsbot-hive/backups（首次自动创建并设 0700 权限）
# - 配了 RESTIC_REPO 且已装 restic：走本机/自定义 restic 加密增量仓库（推荐）
# - 未配 RESTIC_REPO 或未装 restic：自动走本机 tar.gz 打包（权限 0600，按 KEEP_DAILY 自动轮转）
# - 日后若有外置硬盘或网络共享目录，只需把 BACKUP_DEST / RESTIC_REPO 指向该路径即可平滑扩展异地副本
#
# 可选变量（写在 launchd / systemd 环境或调用前传入）：
#   DSH_HOME      DSH 数据目录，默认 ~/.dsh
#   BACKUP_DEST   备份落点根目录，默认 ~/.dsbot-hive/backups（自动创建 0700）
#   RESTIC_REPO   restic 仓库路径（可选；支持本机目录如 ~/.dsbot-hive/backups/restic-repo 或异地路径）
#   RESTIC_PWCMD  restic 取密码的命令（如 macOS Keychain / Linux secret-tool 包装命令）
#   SMB_URL       纯可选；仅当用户主动配置了网络共享落点且需掉线重挂时设置
#   KEEP_DAILY / KEEP_WEEKLY / KEEP_MONTHLY  保留份数，默认 14 / 8 / 6
set -uo pipefail

DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
BACKUP_DEST="${BACKUP_DEST:-$HOME/.dsbot-hive/backups}"
RESTIC_REPO="${RESTIC_REPO:-}"
RESTIC_PWCMD="${RESTIC_PWCMD:-}"
SMB_URL="${SMB_URL:-}"
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"
KEEP_MONTHLY="${KEEP_MONTHLY:-6}"
LOG="${OPS_LOG:-$HOME/.local/state/dsh-ops/state-backup.log}"

mkdir -p "$(dirname "$LOG")" 2>/dev/null
log() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

log "=== 开始 ==="

if [ ! -d "$DSH_HOME" ]; then
  log "ERROR: DSH 数据目录不存在：$DSH_HOME"
  exit 2
fi

# 落点准备：未设置 SMB_URL 时默认按本机目录自动建（0700）；仅在显式配置了 SMB_URL 时走网络重挂逻辑
if [ ! -d "$BACKUP_DEST" ]; then
  if [ -n "$SMB_URL" ]; then
    log "网络共享备份落点不可见：$BACKUP_DEST"
    if command -v osascript >/dev/null 2>&1; then
      log "尝试重新挂载 $SMB_URL"
      osascript -e "mount volume \"$SMB_URL\"" >/dev/null 2>&1
      sleep 6
    fi
    if [ ! -d "$BACKUP_DEST" ]; then
      log "ERROR: 网络共享落点仍不可达，本轮放弃（请检查共享服务状态或改回本机默认备份目录）"
      exit 2
    fi
  else
    if ! mkdir -p "$BACKUP_DEST" 2>/dev/null; then
      log "ERROR: 无法创建本机备份目录：$BACKUP_DEST"
      exit 2
    fi
    chmod 700 "$BACKUP_DEST" 2>/dev/null || true
    log "INFO: 已自动创建本机备份目录（0700）：$BACKUP_DEST"
  fi
else
  # 若为默认本机备份根，确保权限收紧到 0700
  if [ -z "$SMB_URL" ] && [ "$BACKUP_DEST" = "$HOME/.dsbot-hive/backups" ]; then
    chmod 700 "$BACKUP_DEST" 2>/dev/null || true
  fi
fi

# 计算防自包含递归的排除规则（即使 BACKUP_DEST 被设在 DSH_HOME 子目录下也不会递归打包自身）
DSH_PARENT="$(dirname "$DSH_HOME")"
DSH_BASE="$(basename "$DSH_HOME")"
TAR_EXCLUDES=(
  "--exclude=logs"
  "--exclude=node_modules"
  "--exclude=*.sock"
  "--exclude=$BACKUP_DEST"
)
RESTIC_EXCLUDES=(
  "--exclude" "$DSH_HOME/logs"
  "--exclude" "node_modules"
  "--exclude" "*.sock"
  "--exclude" "$BACKUP_DEST"
)
case "$BACKUP_DEST" in
  "$DSH_HOME"/*)
    REL_UNDER_DSH="${BACKUP_DEST#"$DSH_HOME"/}"
    TAR_EXCLUDES+=("--exclude=$DSH_BASE/$REL_UNDER_DSH" "--exclude=./$DSH_BASE/$REL_UNDER_DSH")
    ;;
esac
if [ -n "$RESTIC_REPO" ]; then
  RESTIC_EXCLUDES+=("--exclude" "$RESTIC_REPO")
  TAR_EXCLUDES+=("--exclude=$RESTIC_REPO")
  case "$RESTIC_REPO" in
    "$DSH_HOME"/*)
      REL_REPO="${RESTIC_REPO#"$DSH_HOME"/}"
      TAR_EXCLUDES+=("--exclude=$DSH_BASE/$REL_REPO" "--exclude=./$DSH_BASE/$REL_REPO")
      ;;
  esac
fi

# 仅当用户显式配置了 RESTIC_REPO 但未装 restic 时给出降级提示；未配置时走本机 tar.gz 属正常默认路径
if [ -n "$RESTIC_REPO" ] && ! command -v restic >/dev/null 2>&1; then
  log "INFO: 已配置 RESTIC_REPO 但本机未检测到 restic，本轮先改用本机 tar.gz 打包兜底。"
  log "      如需启用加密增量仓库，可按需安装 restic（macOS: brew install restic / Windows: winget install restic.restic / Linux: apt/dnf/pacman install restic）"
fi

# 优先：已配置 RESTIC_REPO 且已装 restic（支持纯本机目录仓库与异地路径仓库）
if [ -n "$RESTIC_REPO" ] && command -v restic >/dev/null 2>&1; then
  log "INFO: 模式=restic 加密增量备份 -> $RESTIC_REPO"
  PW_ARGS=()
  [ -n "$RESTIC_PWCMD" ] && PW_ARGS=(--password-command "$RESTIC_PWCMD")
  restic -r "$RESTIC_REPO" "${PW_ARGS[@]}" backup "$DSH_HOME" \
    --tag dsh-team-state \
    "${RESTIC_EXCLUDES[@]}" >> "$LOG" 2>&1
  RC=$?
  if [ $RC -eq 0 ]; then
    restic -r "$RESTIC_REPO" "${PW_ARGS[@]}" forget --tag dsh-team-state \
      --keep-daily "$KEEP_DAILY" --keep-weekly "$KEEP_WEEKLY" --keep-monthly "$KEEP_MONTHLY" --prune >> "$LOG" 2>&1
    log "INFO: 保留策略完成 rc=$?"
    # 每周日做一次仓库完整性抽查
    if [ "$(date +%u)" = "7" ]; then
      log "INFO: 周日仓库完整性抽查（read-data-subset=5%）"
      restic -r "$RESTIC_REPO" "${PW_ARGS[@]}" check --read-data-subset=5% >> "$LOG" 2>&1
      log "INFO: 仓库抽查完成 rc=$?"
    fi
  else
    log "ERROR: restic 备份失败 rc=$RC"
  fi
  log "=== 结束 rc=$RC ==="
  exit $RC
fi

# 默认单机零依赖打包：tar.gz（0600 权限）
DEST_DIR="$BACKUP_DEST/dsh-state-backup"
mkdir -p "$DEST_DIR"
chmod 700 "$DEST_DIR" 2>/dev/null || true
STAMP="$(date '+%Y%m%d-%H%M%S')"
OUT="$DEST_DIR/dsh-state-$STAMP.tar.gz"
log "INFO: 模式=本机 tar.gz 打包备份 -> $OUT"
tar -czf "$OUT" \
  "${TAR_EXCLUDES[@]}" \
  -C "$DSH_PARENT" "$DSH_BASE" >> "$LOG" 2>&1
RC=$?
if [ $RC -eq 0 ]; then
  chmod 600 "$OUT" 2>/dev/null || true
  log "INFO: 备份成功：$(du -h "$OUT" | awk '{print $1}')"
  ls -1t "$DEST_DIR"/dsh-state-*.tar.gz 2>/dev/null | tail -n +$((KEEP_DAILY + 1)) | while read -r old; do
    rm -f "$old" && log "INFO: 清理旧备份：$(basename "$old")"
  done
else
  log "ERROR: tar 备份失败 rc=$RC"
fi
log "=== 结束 rc=$RC ==="
exit $RC
