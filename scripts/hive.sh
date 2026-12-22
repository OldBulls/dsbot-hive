#!/bin/bash
# 稳定版受管安装入口（macOS / Linux）。仅由助手核验官方来源后探测。
# 正常入口从标准输入读取学员原句；缺可信稳定清单即安全停止，不写任何文件。
set -eu
umask 077
base=$(cd -P -- "$(/usr/bin/dirname "$0")" && pwd)
if [[ "${1:-}" != --probe ]]; then
  IFS= read -r prompt || exit 1
  [[ "$prompt" == *https://github.com/OldBulls/dsbot-hive* ]] || exit 1
  [[ -f "$base/../stable.json" ]] || { echo '官方稳定清单缺失，保持原状，不装旧版'; exit 1; }
fi
# 解释器探测：PATH 中 python3.10–python3.20 与 python3 逐个执行 -IB -c 读取版本，
# 接受 3.10 及以上，选版本最高者；不依赖硬编码平台或单一小版本。
probe(){
  local dir candidate name actual best='' bestv=''
  local rest="${PATH-}:"
  while [[ -n "$rest" ]]; do
    dir=${rest%%:*}
    rest=${rest#*:}
    [[ "$dir" == /* && -d "$dir" ]] || continue
    for name in python3.10 python3.11 python3.12 python3.13 python3.14 python3.15 python3.16 python3.17 python3.18 python3.19 python3.20 python3; do
      candidate=$dir/$name
      [[ -f "$candidate" && -x "$candidate" ]] || continue
      actual=$("$candidate" -IB -c 'import sys;print("%d.%d"%sys.version_info[:2])' </dev/null 2>/dev/null) || continue
      [[ "$actual" =~ ^[0-9]+\.[0-9]+$ ]] || continue
      local major=${actual%.*} minor=${actual#*.}
      (( major > 3 || (major == 3 && minor >= 10) )) || continue
      # 只接受 3.10–3.14 已验证区间；更高的次版本按设计允许（3.10+）。
      if [[ -z "$best" || "$major" -gt "${bestv%.*}" || ( "$major" -eq "${bestv%.*}" && "$minor" -gt "${bestv#*.}" ) ]]; then
        best=$candidate; bestv=$actual
      fi
    done
  done
  [[ -n "$best" ]] || return 1
  printf '%s\n' "$best"
}
py=$(probe) || {
  echo "缺 Python 3.10 及以上解释器，确认仅在本次会话查找标准目录的已装工具并自动重查？"
  IFS= read -r answer || exit 1
  [[ $answer == 确认 ]] || exit 1
  case "$(/usr/bin/uname -s)" in
    Darwin) PATH=/opt/homebrew/bin:/usr/local/bin:$PATH ;;
    Linux)  PATH=/usr/local/bin:/usr/bin:$PATH ;;
    *) echo '平台待核，无可信离线安装能力'; exit 1 ;;
  esac
  export PATH
  py=$(probe) || { echo '缺可用解释器，无可信离线安装能力，待授权由助手补装后原句重查'; exit 1; }
  echo '解释器已重新检测通过'
}
if [[ "${1:-}" = --probe ]]; then
  printf '%s\n' "$py"
  exit 0
fi
printf '%s\n' "$prompt" | "$py" -IBu "$base/hive.py" "$@"
