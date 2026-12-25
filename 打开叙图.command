#!/bin/bash
# Finder may not include the Homebrew or Node installer directories in PATH.
set -u
cd -P -- "$(dirname -- "$0")" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:${PATH:-/usr/bin:/bin}"
export PORT=43127
url="http://127.0.0.1:$PORT"

threadmap_error() {
  printf '\n%s\n' "$1" >&2
  if [[ -t 0 ]]; then read -r -p '按回车键关闭此窗口。' _; fi
  exit 1
}

threadmap_running() {
  /usr/bin/curl -q -fsS --noproxy '*' --max-time 1 "$url/api/status" 2>/dev/null |
    /usr/bin/grep -Eq '^\{"name":"threadmap","codex":(true|false)\}$'
}

if threadmap_running; then
  if ! /usr/bin/curl -q -fsS --noproxy '*' --max-time 2 \
    -H "Origin: $url" -H 'X-Threadmap: 1' -H 'Content-Type: application/json' \
    -d '{}' "$url/api/bridge/status" 2>/dev/null | /usr/bin/grep -q '"threadSync":true'; then
    threadmap_error '旧版叙图仍在运行。请先在旧终端按 Control+C 停止服务，再重新打开新版叙图。'
  fi
  printf '叙图已启动。请回到现有标签页，或在同一浏览器中访问 %s\n' "$url"
  exit 0
fi

[[ -r server.mjs && -r bridge.mjs && -r codex-library.mjs && -r dist/index.html ]] ||
  threadmap_error '缺少服务文件或网页。请完整解压叙图本地版后再运行。'

node_bin=''
for candidate in /usr/local/bin/node /opt/homebrew/bin/node "$(command -v node || true)"; do
  if [[ -x "$candidate" ]] && "$candidate" -e 'const [major,minor]=process.versions.node.split(".").map(Number); process.exit(major>22 || (major===22 && minor>=13) ? 0 : 1)' 2>/dev/null; then
    node_bin=$candidate
    break
  fi
done
[[ -n "$node_bin" ]] || threadmap_error '需要 Node.js 22.13 或更新版本。请检查本机 Node.js 版本。'

printf '正在启动叙图…\n'
"$node_bin" server.mjs &
server_pid=$!
threadmap_stop() {
  kill -TERM "$server_pid" 2>/dev/null || true
  wait "$server_pid" 2>/dev/null || true
}
trap threadmap_stop EXIT
trap 'exit 0' INT HUP TERM

for ((attempt=0; attempt<100; attempt++)); do
  if threadmap_running; then
    printf '请保留此窗口。在这里按 Control+C 可以停止叙图。\n'
    /usr/bin/open "$url" || printf '请手动打开 %s\n' "$url"
    wait "$server_pid"
    status=$?
    trap - EXIT
    exit "$status"
  fi
  kill -0 "$server_pid" 2>/dev/null || break
  sleep 0.15
done
threadmap_stop
trap - EXIT
threadmap_error "启动失败。请确认 $PORT 端口空闲，并检查上方的提示。"
