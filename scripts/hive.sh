#!/bin/bash
set -eu
umask 077
base=$(cd -P -- "$(/usr/bin/dirname "$0")" && pwd)
# 仅由助手在核验官方来源后探测。正常入口从标准输入读取学员原句。
if [[ "${1:-}" != --probe ]]; then
  IFS= read -r prompt || exit 1
  [[ "$prompt" == *https://github.com/OldBulls/dsbot-hive* ]] || exit 1
  [[ -f "$base/../stable.json" ]] || { echo '官方稳定清单缺失，保持原状，不装旧版'; exit 1; }
fi
[[ $(/usr/bin/uname -sm) == 'Darwin arm64' ]] || { echo '平台待核';exit 1; }
probe(){
 case "$1" in
   解释器)
      local dir candidate name actual
      local rest="${PATH-}:"
      while [[ -n "$rest" ]]; do
        dir=${rest%%:*}
        rest=${rest#*:}
        [[ "$dir" == /* ]] || continue
        for name in python3.11 python3; do
          candidate=$dir/$name
          [[ -f "$candidate" && -x "$candidate" ]] || continue
          if actual=$("$candidate" -IB -c 'import sys;print("%d.%d"%sys.version_info[:2])' </dev/null 2>/dev/null) && [[ "$actual" == 3.11 ]];then
            py=$candidate
            return 0
          fi
        done
      done
      return 1 ;;
   编译器) compiler=$(command -v cc || true)
      [[ $compiler == /* ]] && "$compiler" -fsyntax-only -x c /dev/null >/dev/null 2>&1 ;;
 esac
}
for kind in 解释器 编译器; do
 if ! probe "$kind"; then
   echo "缺可用${kind}，确认仅在本次会话查找标准目录的已装工具并自动重查？"
   IFS= read -r answer || exit 1
   [[ $answer == 确认 ]] || exit 1
   if [[ $kind == 解释器 ]];then PATH=/opt/homebrew/bin:/usr/local/bin:$PATH;else PATH=/usr/bin:$PATH;fi
   export PATH
   probe "$kind" || { echo "缺${kind}，无可信离线安装能力，待授权由助手补装后原句重查";exit 1; }
   echo "$kind 已重新检测通过"
 fi
done
if [[ "${1:-}" = --probe ]]; then
  printf '%s\n' "$py"
  exit 0
fi
printf '%s\n' "$prompt" | "$py" -IBu "$base/hive.py" "$@"
