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
  echo '{"ok":false,"error":"Node.js not found; install Node >= 20 or use host bundled runtime"}' >&2
  exit 127
fi
exec "$NODE_BIN" "$SCRIPT_DIR/state-ctl.mjs" "$@"
