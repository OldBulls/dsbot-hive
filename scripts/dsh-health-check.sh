#!/usr/bin/env bash
# 底座健康巡检（通用版）：Web 服务存活、备份新鲜度、磁盘余量，异常才出声。
# 与 dsh-state-backup.sh 配套；零 Token，由系统定时器每 30 分钟触发。
#
# 可设置变量：
#   DSH_HOME        数据目录，默认 ~/.dsh
#   DSH_WEB_URL     Web 地址，默认 http://127.0.0.1:3100/
#   BACKUP_LOG      备份日志路径，默认 ~/.local/state/dsh-ops/state-backup.log
#   MIN_FREE_PERCENT 磁盘最低剩余百分比，默认 10
#   STALE_HOURS     备份超过多少小时算过期，默认 48
#   CRITICAL_JOBS   macOS：要检查的 launchd 任务名（空格分隔）
#   CRITICAL_SYSTEMD_UNITS  Linux：要检查的 systemd --user 单元名（空格分隔）
set -uo pipefail

DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
DSH_WEB_URL="${DSH_WEB_URL:-http://127.0.0.1:3100/}"
BACKUP_LOG="${BACKUP_LOG:-$HOME/.local/state/dsh-ops/state-backup.log}"
MIN_FREE_PERCENT="${MIN_FREE_PERCENT:-10}"
STALE_HOURS="${STALE_HOURS:-48}"
LOG="${OPS_LOG:-$HOME/.local/state/dsh-ops/health.log}"
ALERT="$DSH_HOME/bot/workspace/health-alert.txt"
ALERTS=()

mkdir -p "$(dirname "$LOG")" 2>/dev/null
log() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

# 1) Web 服务响应
if command -v curl >/dev/null 2>&1; then
  CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 6 "$DSH_WEB_URL" 2>/dev/null)
  case "$CODE" in
    2*|3*|401|403) ;;
    *) ALERTS+=("Web 服务无正常响应（HTTP=$CODE）") ;;
  esac
fi

# 2) 备份新鲜度
if [ -f "$BACKUP_LOG" ]; then
  MTIME=$(stat -f %m "$BACKUP_LOG" 2>/dev/null || stat -c %Y "$BACKUP_LOG" 2>/dev/null || echo 0)
  NOW=$(date +%s)
  if [ $((NOW - MTIME)) -gt $((STALE_HOURS * 3600)) ]; then
    ALERTS+=("团队状态备份已超过 ${STALE_HOURS} 小时未更新")
  fi
else
  ALERTS+=("备份日志不存在，备份任务可能从未成功跑过")
fi

# 3) 磁盘余量
AVAIL=$(df -P / 2>/dev/null | awk 'NR==2{gsub("%","",$5); print 100-$5}')
if [ -n "${AVAIL:-}" ] && [ "$AVAIL" -lt "$MIN_FREE_PERCENT" ] 2>/dev/null; then
  ALERTS+=("系统盘剩余空间仅 ${AVAIL}%（低于 ${MIN_FREE_PERCENT}%）")
fi

# 4a) 关键定时任务上次退出码（Linux systemd --user）
if [ "$(uname -s)" = "Linux" ] && command -v systemctl >/dev/null 2>&1; then
  for U in ${CRITICAL_SYSTEMD_UNITS:-}; do
    if ! systemctl --user is-active --quiet "$U" 2>/dev/null; then
      ALERTS+=("systemd 任务 $U 未在运行（systemctl --user status $U 看原因）")
    fi
  done
fi

# 4b) 关键定时任务上次退出码（macOS launchd）
if [ "$(uname -s)" = "Darwin" ] && command -v launchctl >/dev/null 2>&1; then
  for L in ${CRITICAL_JOBS:-}; do
    ST=$(launchctl list "$L" 2>/dev/null | awk -F'= ' '/LastExitStatus/{gsub(/[;"]/,"",$2); print $2}')
    if [ -n "${ST:-}" ] && [ "$ST" != "0" ] 2>/dev/null; then
      ALERTS+=("定时任务 $L 上次退出码 $ST（非 0 表示异常）")
    fi
  done
fi

if [ ${#ALERTS[@]} -eq 0 ]; then
  log "OK"
  [ -f "$ALERT" ] && rm -f "$ALERT"
  exit 0
fi

mkdir -p "$(dirname "$ALERT")" 2>/dev/null
{
  echo "# 底座健康告警"
  echo "时间：$(date '+%F %T')"
  echo
  for a in "${ALERTS[@]}"; do echo "- $a"; done
} > "$ALERT" 2>/dev/null
log "ALERT ${ALERTS[*]}"

MSG=$(printf '%s；' "${ALERTS[@]}")
if [ "$(uname -s)" = "Darwin" ]; then
  osascript -e "display notification \"$MSG\" with title \"底座健康告警\" sound name \"Basso\"" >/dev/null 2>&1
elif command -v notify-send >/dev/null 2>&1; then
  notify-send "底座健康告警" "$MSG" >/dev/null 2>&1
fi

exit 1
