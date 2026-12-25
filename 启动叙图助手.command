#!/bin/bash
set -eu
cd -P -- "$(dirname -- "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:${PATH:-/usr/bin:/bin}"
if ! command -v node >/dev/null || ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; then
  echo '需要安装 Node.js 22.13 或更新版本。'
  read -r -p '按回车关闭窗口。' _
  exit 1
fi
exec node server.mjs --helper
