#!/usr/bin/env bash
# dsbot-hive: macOS / Linux 零依赖多路径深度探测与作业验真脚本
# 安全边界：只读探测，绝不读取 $DSH_SECRET_*，绝不修改宿主配置或状态文件；输出 JSON 中家目录与用户名自动加盐哈希脱敏。
set -euo pipefail

MODE="probe"
NONCE=""
VAULT_PATH=""
MIN_NOTES="1"
PROOF_PREFIX=""
CHECK_DOCS_DIR=""

while [ $# -gt 0 ]; do
  case "$1" in
    --probe) MODE="probe"; shift ;;
    --verify) MODE="verify"; shift ;;
    --nonce) NONCE="${2:-}"; shift 2 ;;
    --vault) VAULT_PATH="${2:-}"; shift 2 ;;
    --min-notes) MIN_NOTES="${2:-1}"; shift 2 ;;
    --proof-prefix) PROOF_PREFIX="${2:-}"; shift 2 ;;
    --check-docs) CHECK_DOCS_DIR="${2:-}"; shift 2 ;;
    -h|--help)
      echo "Usage: probe.sh [--probe [--check-docs <dir>]] | [--verify --nonce <nonce> --vault <path> [--min-notes <N>] [--proof-prefix <prefix>]]"
      exit 0
      ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

json_escape() {
  local s="${1:-}"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="${s//$'\t'/\\t}"
  s="${s//$'\r'/}"
  s="${s//$'\n'/\\n}"
  printf '%s' "$s"
}

sha256_str() {
  if command -v shasum >/dev/null 2>&1; then
    printf '%s' "$1" | shasum -a 256 | awk '{print $1}'
  elif command -v sha256sum >/dev/null 2>&1; then
    printf '%s' "$1" | sha256sum | awk '{print $1}'
  elif command -v openssl >/dev/null 2>&1; then
    printf '%s' "$1" | openssl dgst -sha256 | awk '{print $NF}'
  else
    printf 'unavailable'
  fi
}

sha256_file() {
  local f="$1"
  if [ ! -f "$f" ]; then
    printf ''
    return
  fi
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$f" | awk '{print $1}'
  elif command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$f" | awk '{print $1}'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$f" | awk '{print $NF}'
  else
    printf 'unavailable'
  fi
}

sanitize_path() {
  local p="${1:-}"
  if [ -n "${HOME:-}" ]; then
    case "$p" in
      "$HOME"*) p="~${p#"$HOME"}" ;;
    esac
  fi
  printf '%s' "$p"
}

# 应用固定盐，降低短用户名字典反查风险
HOME_HASH="$(sha256_str "dsbot-hive-v1:${HOME:-unknown}" | cut -c1-12)"
OS_NAME="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH_NAME="$(uname -m)"
TIMESTAMP_UTC="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"

is_in_sync_zone() {
  local target="$1"
  case "$target" in
    *"/Library/Mobile Documents"*|*"/Dropbox"*|*"/OneDrive"*|*"/Nutstore"*|*"/坚果云"*|*"/iCloudDrive"*) return 0 ;;
    *) return 1 ;;
  esac
}

if [ "$MODE" = "verify" ]; then
  if [ -z "$NONCE" ] || [ -z "$VAULT_PATH" ]; then
    echo '{"ok":false,"error":"--verify requires --nonce <nonce> and --vault <path>"}' >&2
    exit 2
  fi
  if [ ! -d "$VAULT_PATH" ]; then
    printf '{"ok":false,"nonce":"%s","error":"vault directory not found"}\n' "$(json_escape "$NONCE")"
    exit 1
  fi
  VAULT_REAL="$(cd "$VAULT_PATH" && pwd -P)"
  VAULT_NAME="$(basename "$VAULT_REAL")"
  IN_SYNC="false"
  if is_in_sync_zone "$VAULT_REAL"; then
    IN_SYNC="true"
  fi
  REQ_DIRS=("00_Inbox" "10_Wiki" "20_Projects" "30_Sources" "90_System" "95_Deprecated" "assets")
  MISSING_JSON=""
  PRESENT_COUNT=0
  for d in "${REQ_DIRS[@]}"; do
    if [ -d "$VAULT_REAL/$d" ]; then
      PRESENT_COUNT=$((PRESENT_COUNT + 1))
    else
      [ -n "$MISSING_JSON" ] && MISSING_JSON+=","
      MISSING_JSON+="\"$(json_escape "$d")\""
    fi
  done

  # 大小写不敏感拦截 Clippings / clippings
  HAS_CLIPPINGS="false"
  for entry in "$VAULT_REAL"/*; do
    [ -e "$entry" ] || continue
    bname="$(basename "$entry" | tr '[:upper:]' '[:lower:]')"
    if [ "$bname" = "clippings" ]; then
      HAS_CLIPPINGS="true"
      break
    fi
  done

  INDEX_FILE="$VAULT_REAL/00. 顶层：索引与导航.md"
  INDEX_SHA="$(sha256_file "$INDEX_FILE")"
  GITIGNORE_SHA="$(sha256_file "$VAULT_REAL/.gitignore")"

  # 全量递归统计 .md 文件数（排除 .obsidian / .git / node_modules，三端统一口径）
  MD_COUNT="$(find "$VAULT_REAL" \( -name '.obsidian' -o -name '.git' -o -name 'node_modules' \) -prune -o -type f -name '*.md' -print 2>/dev/null | wc -l | tr -d ' ')"
  NOTE_COUNT="$MD_COUNT"
  if [ -n "$INDEX_SHA" ] && [ "$NOTE_COUNT" -gt 0 ]; then
    NOTE_COUNT=$((NOTE_COUNT - 1))
  fi

  RECEIPT_DIGEST="$(sha256_str "${NONCE}|${HOME_HASH}|${INDEX_SHA}|${GITIGNORE_SHA}|${NOTE_COUNT}")"

  # 可选 --proof-prefix 扫描 90_System/<prefix>*
  PROOF_JSON=""
  PROOF_COUNT=0
  if [ -n "$PROOF_PREFIX" ] && [ -d "$VAULT_REAL/90_System" ]; then
    for pf in "$VAULT_REAL/90_System/${PROOF_PREFIX}"*; do
      [ -f "$pf" ] || continue
      pf_name="$(basename "$pf")"
      pf_sha="$(sha256_file "$pf")"
      [ -n "$PROOF_JSON" ] && PROOF_JSON+=","
      PROOF_JSON+="{\"filename\":\"$(json_escape "$pf_name")\",\"sha256\":\"$(json_escape "$pf_sha")\"}"
      PROOF_COUNT=$((PROOF_COUNT + 1))
    done
  fi

  ERRORS_JSON=""
  add_verify_err() {
    [ -n "$ERRORS_JSON" ] && ERRORS_JSON+=","
    ERRORS_JSON+="\"$1\""
  }
  [ "$PRESENT_COUNT" -ne 7 ] && add_verify_err "missing_required_dirs"
  [ "$IN_SYNC" = "true" ] && add_verify_err "in_sync_danger_zone"
  [ "$HAS_CLIPPINGS" = "true" ] && add_verify_err "forbidden_clippings_dir"
  [ -z "$INDEX_SHA" ] && add_verify_err "missing_index_file"
  [ -z "$GITIGNORE_SHA" ] && add_verify_err "missing_gitignore"
  [ "$NOTE_COUNT" -lt "$MIN_NOTES" ] && add_verify_err "insufficient_notes"
  if [ -n "$PROOF_PREFIX" ] && [ "$PROOF_COUNT" -eq 0 ]; then
    add_verify_err "proof_files_missing"
  fi

  OK="true"
  [ -n "$ERRORS_JSON" ] && OK="false"

  printf '{\n'
  printf '  "mode": "verify",\n'
  printf '  "ok": %s,\n' "$OK"
  printf '  "errors": [%s],\n' "$ERRORS_JSON"
  printf '  "nonce": "%s",\n' "$(json_escape "$NONCE")"
  printf '  "receiptDigest": "%s",\n' "$(json_escape "$RECEIPT_DIGEST")"
  printf '  "timestampUtc": "%s",\n' "$TIMESTAMP_UTC"
  printf '  "homeHash": "%s",\n' "$HOME_HASH"
  printf '  "vault": {\n'
  printf '    "name": "%s",\n' "$(json_escape "$VAULT_NAME")"
  printf '    "pathSanitized": "%s",\n' "$(json_escape "$(sanitize_path "$VAULT_REAL")")"
  printf '    "inSyncDangerZone": %s,\n' "$IN_SYNC"
  printf '    "requiredDirsPresent": %d,\n' "$PRESENT_COUNT"
  printf '    "missingDirs": [%s],\n' "$MISSING_JSON"
  printf '    "hasForbiddenClippingsDir": %s,\n' "$HAS_CLIPPINGS"
  printf '    "markdownFileCount": %s,\n' "$MD_COUNT"
  printf '    "noteCount": %s,\n' "$NOTE_COUNT"
  printf '    "minNotesRequired": %s,\n' "$MIN_NOTES"
  printf '    "coreFileSha256": {\n'
  printf '      "00. 顶层：索引与导航.md": "%s",\n' "$(json_escape "$INDEX_SHA")"
  printf '      ".gitignore": "%s"\n' "$(json_escape "$GITIGNORE_SHA")"
  printf '    },\n'
  printf '    "proofFiles": [%s]\n' "$PROOF_JSON"
  printf '  }\n'
  printf '}\n'
  [ "$OK" = "true" ] && exit 0 || exit 1
fi

# ==================== 系统硬件、兼容性判定与长文档只读检测 ====================
MEM_GB=0
if [ "$OS_NAME" = "darwin" ]; then
  MEM_BYTES="$(sysctl -n hw.memsize 2>/dev/null || echo 0)"
  MEM_GB=$(( MEM_BYTES / 1024 / 1024 / 1024 ))
elif [ -r /proc/meminfo ]; then
  MEM_KB="$(awk '/MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  MEM_GB=$(( MEM_KB / 1024 / 1024 ))
fi

DISK_FREE_GB="$(df -k "${HOME:-/}" 2>/dev/null | awk 'NR==2 {printf "%d", $4/1024/1024}' || echo 0)"

ver_lt() {
  # 比较两个点分版本号 $1 < $2（最多 2 段 major.minor）
  local a_maj a_min b_maj b_min
  a_maj="$(printf '%s' "$1" | cut -d. -f1)"; a_min="$(printf '%s' "$1" | cut -d. -f2)"
  b_maj="$(printf '%s' "$2" | cut -d. -f1)"; b_min="$(printf '%s' "$2" | cut -d. -f2)"
  a_maj="${a_maj:-0}"; a_min="${a_min:-0}"; b_maj="${b_maj:-0}"; b_min="${b_min:-0}"
  if [ "$a_maj" -lt "$b_maj" ] 2>/dev/null; then return 0; fi
  if [ "$a_maj" -eq "$b_maj" ] 2>/dev/null && [ "$a_min" -lt "$b_min" ] 2>/dev/null; then return 0; fi
  return 1
}

COMPAT_STATUS="supported"
COMPAT_OS_VER=""
COMPAT_OS_BUILD=""
COMPAT_GLIBC=""
COMPAT_KERNEL="$(uname -r 2>/dev/null || true)"
COMPAT_ROUTE="desktop"
COMPAT_SKIP_MLX="true"
COMPAT_EGO_LITE="true"
COMPAT_ADV_JSON=""
add_compat_adv() {
  [ -n "$COMPAT_ADV_JSON" ] && COMPAT_ADV_JSON+=","
  COMPAT_ADV_JSON+="\"$(json_escape "$1")\""
}

if [ "$OS_NAME" = "darwin" ]; then
  COMPAT_OS_VER="$(sw_vers -productVersion 2>/dev/null || true)"
  COMPAT_OS_BUILD="$(sw_vers -buildVersion 2>/dev/null || true)"
  if [ -n "$COMPAT_OS_VER" ] && ver_lt "$COMPAT_OS_VER" "13.5"; then
    COMPAT_STATUS="blocked"
    COMPAT_ROUTE="tier0-only"
    COMPAT_SKIP_MLX="true"
    COMPAT_EGO_LITE="false"
    add_compat_adv "macOS 版本低于 13.5，建议升级至 macOS 13.5+；当前仅支持 Tier 0 纯 Obsidian 底座"
  elif [ "$ARCH_NAME" = "x86_64" ]; then
    COMPAT_STATUS="supported-with-advisory"
    COMPAT_ROUTE="plugin"
    COMPAT_SKIP_MLX="true"
    COMPAT_EGO_LITE="true"
    add_compat_adv "Intel Mac (x86_64) 不支持本地 Apple Silicon MLX，推荐插件路线并跳过 MLX"
  else
    COMPAT_STATUS="supported"
    COMPAT_ROUTE="desktop"
    COMPAT_SKIP_MLX="false"
    COMPAT_EGO_LITE="true"
  fi
elif [ "$OS_NAME" = "linux" ]; then
  COMPAT_OS_VER="$(grep -E '^PRETTY_NAME=' /etc/os-release 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '"' || true)"
  COMPAT_GLIBC="$(ldd --version 2>&1 | head -n1 | grep -Eo '[0-9]+\.[0-9]+' | head -n1 || true)"
  KERNEL_MM="$(printf '%s' "$COMPAT_KERNEL" | grep -Eo '^[0-9]+\.[0-9]+' || echo '0.0')"
  COMPAT_SKIP_MLX="true"
  COMPAT_EGO_LITE="false"
  if [ "$ARCH_NAME" = "i386" ] || [ "$ARCH_NAME" = "i686" ] || [ "$ARCH_NAME" = "armv7l" ]; then
    COMPAT_STATUS="blocked"
    COMPAT_ROUTE="tier0-only"
    add_compat_adv "Linux 32 位架构不受支持，需 64 位系统"
  elif [ -n "$COMPAT_GLIBC" ] && ver_lt "$COMPAT_GLIBC" "2.28"; then
    COMPAT_STATUS="blocked"
    COMPAT_ROUTE="tier0-only"
    add_compat_adv "glibc 版本 ($COMPAT_GLIBC) 低于 2.28，无法运行现代 Node/DSH 二进制"
  elif ver_lt "$KERNEL_MM" "4.18"; then
    COMPAT_STATUS="blocked"
    COMPAT_ROUTE="tier0-only"
    add_compat_adv "Linux 内核 ($COMPAT_KERNEL) 低于 4.18，建议升级系统内核"
  else
    COMPAT_ROUTE="plugin"
    if [ -n "${WAYLAND_DISPLAY:-}" ]; then
      COMPAT_STATUS="supported-with-advisory"
      add_compat_adv "检测到 Wayland 会话，部分桌面剪贴板/浏览器自动化需兼容配置"
    elif [ -z "${DISPLAY:-}" ]; then
      COMPAT_STATUS="supported-with-advisory"
      add_compat_adv "检测到无桌面环境（无 DISPLAY/WAYLAND_DISPLAY），GUI 工具与 Obsidian CLI 需降级纯文件读写"
    fi
  fi
fi

# 长 .md 入口只读防截断检测（> 12,000 字符或 > 400 行）
LONG_DOCS_JSON=""
LONG_DOCS_SEEN=""
check_long_doc() {
  local f="$1"
  [ -f "$f" ] || return 0
  case "$LONG_DOCS_SEEN" in *"|$f|"*) return 0 ;; esac
  LONG_DOCS_SEEN+="|$f|"
  local lines chars
  lines="$(awk 'END{print NR+0}' "$f" 2>/dev/null || echo 0)"
  chars="$(LC_ALL=en_US.UTF-8 wc -m < "$f" 2>/dev/null | tr -d ' ' || wc -c < "$f" | tr -d ' ')"
  if [ "${chars:-0}" -gt 12000 ] 2>/dev/null || [ "${lines:-0}" -gt 400 ] 2>/dev/null; then
    [ -n "$LONG_DOCS_JSON" ] && LONG_DOCS_JSON+=","
    LONG_DOCS_JSON+="{\"path\":\"$(json_escape "$(sanitize_path "$f")")\",\"chars\":${chars:-0},\"lines\":${lines:-0},\"suggestion\":\"超过 12,000 字符或 400 行，建议按 better-notes 拆分为主索引 + 分册防上下文截断\"}"
  fi
}
check_long_doc "$HOME/.claude/CLAUDE.md"
check_long_doc "$HOME/.dsh/MEMORY.md"
if [ -n "$CHECK_DOCS_DIR" ] && [ -d "$CHECK_DOCS_DIR" ]; then
  for docname in CLAUDE.md AGENTS.md GEMINI.md MEMORY.md; do
    check_long_doc "$CHECK_DOCS_DIR/$docname"
  done
fi

SYNC_ZONES_JSON=""
add_sync_zone() {
  local label="$1"
  local path="$2"
  if [ -d "$path" ]; then
    [ -n "$SYNC_ZONES_JSON" ] && SYNC_ZONES_JSON+=","
    SYNC_ZONES_JSON+="{\"name\":\"$(json_escape "$label")\",\"path\":\"$(json_escape "$(sanitize_path "$path")")\"}"
  fi
}
add_sync_zone "iCloud" "$HOME/Library/Mobile Documents"
add_sync_zone "Dropbox" "$HOME/Dropbox"
for p in "$HOME"/OneDrive* "$HOME"/Nutstore* "$HOME"/坚果云*; do
  [ -d "$p" ] && add_sync_zone "$(basename "$p")" "$p"
done

# ==================== 多路径搜索目录 ====================
SEARCH_DIRS=(
  "/opt/homebrew/bin"
  "/usr/local/bin"
  "$HOME/.volta/bin"
  "$HOME/.pyenv/shims"
  "$HOME/.local/bin"
  "$HOME/.cargo/bin"
  "$HOME/miniconda3/bin"
  "$HOME/anaconda3/bin"
  "/snap/bin"
  "/usr/bin"
  "/bin"
)
for d in "$HOME"/.nvm/versions/node/*/bin "$HOME"/.fnm/node-versions/*/installation/bin "$HOME"/.pyenv/versions/*/bin; do
  [ -d "$d" ] && SEARCH_DIRS+=("$d")
done

DEFAULT_NODE="$(command -v node 2>/dev/null || true)"
NODE_SEEN=""
NODE_JSON=""
check_node_bin() {
  local bin="$1"
  [ -x "$bin" ] || return 0
  case "$NODE_SEEN" in *"|$bin|"*) return 0 ;; esac
  NODE_SEEN+="|$bin|"
  local ver
  ver="$("$bin" -v 2>/dev/null | tr -d '\r\n' || true)"
  [ -n "$ver" ] || return 0
  local clean="${ver#v}"
  local major minor
  major="$(printf '%s' "$clean" | cut -d. -f1)"
  minor="$(printf '%s' "$clean" | cut -d. -f2)"
  local meets_plugin="false"
  local lts_rec="false"
  if [ "${major:-0}" -gt 22 ] 2>/dev/null || { [ "${major:-0}" -eq 22 ] && [ "${minor:-0}" -ge 19 ]; } 2>/dev/null; then
    meets_plugin="true"
  fi
  if { [ "${major:-0}" -eq 22 ] && [ "${minor:-0}" -ge 19 ]; } 2>/dev/null || [ "${major:-0}" -eq 24 ] 2>/dev/null; then
    lts_rec="true"
  fi
  local is_def="false"
  [ "$bin" = "$DEFAULT_NODE" ] && is_def="true"
  [ -n "$NODE_JSON" ] && NODE_JSON+=","
  NODE_JSON+="{\"path\":\"$(json_escape "$(sanitize_path "$bin")")\",\"version\":\"$(json_escape "$ver")\",\"isDefault\":$is_def,\"meetsPluginMin\":$meets_plugin,\"isLtsRecommended\":$lts_rec}"
}
[ -n "$DEFAULT_NODE" ] && check_node_bin "$DEFAULT_NODE"
for d in "${SEARCH_DIRS[@]}"; do
  [ -x "$d/node" ] && check_node_bin "$d/node"
done

DEFAULT_PY="$(command -v python3 2>/dev/null || true)"
PY_SEEN=""
PY_JSON=""
check_py_bin() {
  local bin="$1"
  [ -x "$bin" ] || return 0
  case "$PY_SEEN" in *"|$bin|"*) return 0 ;; esac
  PY_SEEN+="|$bin|"
  local ver
  ver="$("$bin" --version 2>&1 | head -n1 | awk '{print $2}' | tr -d '\r\n' || true)"
  [ -n "$ver" ] || return 0
  local mm
  mm="$(printf '%s' "$ver" | awk -F. '{print $1"."$2}')"
  local is_rec="false"
  local is_avoid="false"
  case "$mm" in 3.11|3.12) is_rec="true" ;; 3.14|3.15) is_avoid="true" ;; esac
  local is_def="false"
  [ "$bin" = "$DEFAULT_PY" ] && is_def="true"
  [ -n "$PY_JSON" ] && PY_JSON+=","
  PY_JSON+="{\"path\":\"$(json_escape "$(sanitize_path "$bin")")\",\"version\":\"$(json_escape "$ver")\",\"isDefault\":$is_def,\"isRecommended\":$is_rec,\"isAvoid\":$is_avoid}"
}
[ -n "$DEFAULT_PY" ] && check_py_bin "$DEFAULT_PY"
for d in "${SEARCH_DIRS[@]}"; do
  for name in python3 python3.11 python3.12 python3.13 python3.14 python3.15; do
    [ -x "$d/$name" ] && check_py_bin "$d/$name"
  done
done

GIT_INSTALLED="false"
GIT_VER=""
XCODE_CLT="n/a"
if [ "$OS_NAME" = "darwin" ]; then
  if xcode-select -p >/dev/null 2>&1; then
    XCODE_CLT="installed"
    if command -v git >/dev/null 2>&1; then
      GIT_VER="$(git --version 2>/dev/null | awk '{print $3}' || true)"
      [ -n "$GIT_VER" ] && GIT_INSTALLED="true"
    fi
  else
    XCODE_CLT="missing"
  fi
else
  if command -v git >/dev/null 2>&1; then
    GIT_VER="$(git --version 2>/dev/null | awk '{print $3}' || true)"
    [ -n "$GIT_VER" ] && GIT_INSTALLED="true"
  fi
fi

SQLITE_VER=""
SQLITE_FTS5="false"
if command -v sqlite3 >/dev/null 2>&1; then
  SQLITE_VER="$(sqlite3 --version 2>/dev/null | awk '{print $1}' || true)"
  if sqlite3 :memory: "CREATE VIRTUAL TABLE t USING fts5(c, tokenize='trigram'); INSERT INTO t VALUES('测试知识库'); SELECT count(*) FROM t WHERE t MATCH '知识库';" >/dev/null 2>&1; then
    SQLITE_FTS5="true"
  fi
fi

OBS_APP="false"
[ -d "/Applications/Obsidian.app" ] && OBS_APP="true"
OBS_CLI="false"
OBS_CLI_VER=""
OBS_BIN="$(command -v obsidian 2>/dev/null || true)"
if [ -z "$OBS_BIN" ] && [ -x "/Applications/Obsidian.app/Contents/MacOS/obsidian" ]; then
  OBS_BIN="/Applications/Obsidian.app/Contents/MacOS/obsidian"
fi
if [ -n "$OBS_BIN" ]; then
  OBS_OUT="$("$OBS_BIN" version 2>&1 | head -n 2 | tr '\r\n' ' ' || true)"
  if printf '%s' "$OBS_OUT" | grep -Eqi '[0-9]+\.[0-9]+\.[0-9]+'; then
    OBS_CLI="true"
    OBS_CLI_VER="$(printf '%s' "$OBS_OUT" | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+' | head -n1)"
  fi
fi

find_tool() {
  local name="$1"
  local found
  found="$(command -v "$name" 2>/dev/null || true)"
  if [ -z "$found" ]; then
    for d in "${SEARCH_DIRS[@]}"; do
      if [ -x "$d/$name" ]; then
        found="$d/$name"
        break
      fi
    done
  fi
  printf '%s' "$found"
}

RESTIC_BIN="$(find_tool restic)"
RESTIC_VER=""
[ -n "$RESTIC_BIN" ] && RESTIC_VER="$("$RESTIC_BIN" version 2>/dev/null | awk '{print $2}' || true)"

DEFUDDLE_BIN="$(find_tool defuddle)"
DEFUDDLE_VER=""
[ -n "$DEFUDDLE_BIN" ] && DEFUDDLE_VER="$("$DEFUDDLE_BIN" --version 2>/dev/null | head -n1 | tr -d '\r\n' || true)"

KNAP_BIN="$(find_tool knap)"
KNAP_VER=""
[ -n "$KNAP_BIN" ] && KNAP_VER="$("$KNAP_BIN" --version 2>/dev/null | head -n1 | tr -d '\r\n' || true)"

PNPM_BIN="$(find_tool pnpm)"
PNPM_VER=""
[ -n "$PNPM_BIN" ] && PNPM_VER="$("$PNPM_BIN" --version 2>/dev/null | head -n1 | tr -d '\r\n' || true)"

UV_BIN="$(find_tool uv)"
UV_VER=""
[ -n "$UV_BIN" ] && UV_VER="$("$UV_BIN" --version 2>/dev/null | awk '{print $2}' || true)"

# GitHub CLI (gh) 只读版本与登录态探测（绝不输出任何 token）
GH_BIN="$(find_tool gh)"
GH_VER=""
GH_AUTH="false"
if [ -n "$GH_BIN" ]; then
  GH_VER="$("$GH_BIN" --version 2>/dev/null | head -n1 | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+' | head -n1 || true)"
  if "$GH_BIN" auth status >/dev/null 2>&1; then
    GH_AUTH="true"
  fi
fi

EGOLITE_INSTALLED="false"
if [ "$(uname -s)" = "Darwin" ]; then
  if [ -n "$(find_tool ego-browser)" ] || [ -d "/Applications/ego lite.app" ] || [ -f "$HOME/.local/share/ego/lite_running_version" ]; then
    EGOLITE_INSTALLED="true"
  fi
fi

DSH_BIN="$(find_tool dsh)"
DSH_VER=""
[ -n "$DSH_BIN" ] && DSH_VER="$("$DSH_BIN" --version 2>/dev/null | head -n1 | tr -d '\r\n' || true)"
HAS_ROUTE_A="false"
[ -d "$HOME/.ds-bot" ] && HAS_ROUTE_A="true"
HAS_ROUTE_B="false"
[ -d "$HOME/.dsh" ] && HAS_ROUTE_B="true"

CLI_LIST=(
  codebuddy codebuddy-code qodercli qoder qoderclicn qodercn qoder-cn qwen kimi glm-acp-agent mcode iflow
  claude codex agy gemini cursor-agent opencode copilot devin cline kilo kilocode goose grok kiro-cli droid auggie vibe-acp junie ollama
)
DSH_ROOT="${DSH_HOME:-$HOME/.dsh}"
ENGINES_JS=""
for candidate in \
  "$DSH_ROOT/profiles/desktop/node_modules/ds-bot/src/host/local-agents/engines.js" \
  "$DSH_ROOT/profiles/desktop/node_modules/ds-bot/src/local-agents/engines.js" \
  "$DSH_ROOT/profiles/web/node_modules/ds-bot/src/host/local-agents/engines.js" \
  "$DSH_ROOT/profiles/web/node_modules/ds-bot/src/local-agents/engines.js" \
  "$HOME/.dsh/profiles/desktop/node_modules/ds-bot/src/host/local-agents/engines.js" \
  "$HOME/.dsh/profiles/web/node_modules/ds-bot/src/host/local-agents/engines.js" \
  "$HOME/.ds-bot/node_modules/ds-bot/src/host/local-agents/engines.js" \
  "$HOME/.ds-bot/node_modules/ds-bot/src/local-agents/engines.js"; do
  if [ -f "$candidate" ]; then
    ENGINES_JS="$candidate"
    break
  fi
done
if [ -n "$ENGINES_JS" ]; then
  while IFS= read -r extra_cmd; do
    [ -n "$extra_cmd" ] && CLI_LIST+=("$extra_cmd")
  done < <(grep -Eo "command:[[:space:]]*['\"][a-zA-Z0-9._-]+['\"]" "$ENGINES_JS" 2>/dev/null | sed -E "s/.*['\"]([^'\"]+)['\"].*/\1/" | sort -u)
fi

CLI_SEEN=""
CLI_JSON=""
for c in "${CLI_LIST[@]}"; do
  case "$CLI_SEEN" in *"|$c|"*) continue ;; esac
  CLI_SEEN+="|$c|"
  cbin="$(find_tool "$c")"
  if [ -n "$cbin" ]; then
    [ -n "$CLI_JSON" ] && CLI_JSON+=","
    CLI_JSON+="{\"name\":\"$(json_escape "$c")\",\"path\":\"$(json_escape "$(sanitize_path "$cbin")")\"}"
  fi
done

printf '{\n'
printf '  "mode": "probe",\n'
printf '  "timestampUtc": "%s",\n' "$TIMESTAMP_UTC"
printf '  "system": {\n'
printf '    "os": "%s",\n' "$OS_NAME"
printf '    "arch": "%s",\n' "$ARCH_NAME"
printf '    "memoryGb": %d,\n' "$MEM_GB"
printf '    "homeDiskFreeGb": %s,\n' "${DISK_FREE_GB:-0}"
printf '    "homeHash": "%s"\n' "$HOME_HASH"
printf '  },\n'
printf '  "syncDangerZones": [%s],\n' "$SYNC_ZONES_JSON"
printf '  "osCompatibility": {\n'
printf '    "status": "%s",\n' "$COMPAT_STATUS"
printf '    "arch": "%s",\n' "$ARCH_NAME"
printf '    "osVersion": "%s",\n' "$(json_escape "$COMPAT_OS_VER")"
printf '    "osBuild": "%s",\n' "$(json_escape "$COMPAT_OS_BUILD")"
printf '    "glibcVersion": "%s",\n' "$(json_escape "$COMPAT_GLIBC")"
printf '    "kernelVersion": "%s",\n' "$(json_escape "$COMPAT_KERNEL")"
printf '    "recommendedRoute": "%s",\n' "$COMPAT_ROUTE"
printf '    "skipMlx": %s,\n' "$COMPAT_SKIP_MLX"
printf '    "egoLiteSupported": %s,\n' "$COMPAT_EGO_LITE"
printf '    "advisories": [%s]\n' "$COMPAT_ADV_JSON"
printf '  },\n'
printf '  "longDocsWarnings": [%s],\n' "$LONG_DOCS_JSON"
printf '  "runtimes": {\n'
printf '    "node": [%s],\n' "$NODE_JSON"
printf '    "python": [%s],\n' "$PY_JSON"
printf '    "git": {"installed": %s, "version": "%s", "xcodeClt": "%s"},\n' "$GIT_INSTALLED" "$(json_escape "$GIT_VER")" "$XCODE_CLT"
printf '    "pnpm": {"installed": %s, "version": "%s"},\n' "$([ -n "$PNPM_BIN" ] && echo true || echo false)" "$(json_escape "$PNPM_VER")"
printf '    "uv": {"installed": %s, "version": "%s"},\n' "$([ -n "$UV_BIN" ] && echo true || echo false)" "$(json_escape "$UV_VER")"
printf '    "sqlite3": {"version": "%s", "fts5Trigram": %s}\n' "$(json_escape "$SQLITE_VER")" "$SQLITE_FTS5"
printf '  },\n'
printf '  "tools": {\n'
printf '    "obsidianApp": %s,\n' "$OBS_APP"
printf '    "obsidianCli": {"installed": %s, "version": "%s"},\n' "$OBS_CLI" "$(json_escape "$OBS_CLI_VER")"
printf '    "restic": {"installed": %s, "version": "%s"},\n' "$([ -n "$RESTIC_BIN" ] && echo true || echo false)" "$(json_escape "$RESTIC_VER")"
printf '    "defuddle": {"installed": %s, "version": "%s"},\n' "$([ -n "$DEFUDDLE_BIN" ] && echo true || echo false)" "$(json_escape "$DEFUDDLE_VER")"
printf '    "knap": {"installed": %s, "version": "%s"},\n' "$([ -n "$KNAP_BIN" ] && echo true || echo false)" "$(json_escape "$KNAP_VER")"
printf '    "gh": {"installed": %s, "version": "%s", "authenticated": %s},\n' "$([ -n "$GH_BIN" ] && echo true || echo false)" "$(json_escape "$GH_VER")" "$GH_AUTH"
printf '    "egoLite": %s\n' "$EGOLITE_INSTALLED"
printf '  },\n'
printf '  "host": {\n'
printf '    "dsh": {"installed": %s, "version": "%s"},\n' "$([ -n "$DSH_BIN" ] && echo true || echo false)" "$(json_escape "$DSH_VER")"
printf '    "routeADataDir": %s,\n' "$HAS_ROUTE_A"
printf '    "routeBDataDir": %s,\n' "$HAS_ROUTE_B"
printf '    "enginesJsDetected": %s\n' "$([ -n "$ENGINES_JS" ] && echo true || echo false)"
printf '  },\n'
printf '  "agentClis": [%s]\n' "$CLI_JSON"
printf '}\n'
