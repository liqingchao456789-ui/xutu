#!/bin/bash
# Build with Apple's Command Line Tools, after npm run build. Never launches the app.
set -euo pipefail
cd -P -- "$(dirname -- "$0")"
[[ -f ../dist/index.html ]] || { printf >&2 '请先在项目目录运行 npm run build。\n'; exit 1; }
output="$PWD/../dist-mac"
mkdir -p "$output"
# Keep the signing stage away from synced folders that automatically add FinderInfo.
base="${TMPDIR:-/tmp}"
tmp="$(mktemp -d "${base%/}/xutu-build.XXXXXXXX")"
trap 'rm -rf -- "$tmp"' EXIT
name='叙图画布.app'
app="$tmp/$name"
contents="$app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
compiler=(/usr/bin/xcrun swiftc -swift-version 5 -target arm64-apple-macosx13.0 -module-cache-path "${base%/}/xutu-swift-cache-$UID" -parse-as-library)
"${compiler[@]}" Rules.swift DesktopRoute.swift Tests.swift -o "$tmp/RulesTests"
"$tmp/RulesTests"
"${compiler[@]}" -O -framework AppKit -framework WebKit Rules.swift DesktopRoute.swift LocalServer.swift Button.swift Canvas.swift main.swift -o "$contents/MacOS/Xutu"
"${compiler[@]}" Icon.swift -o "$tmp/MakeIcon"
"$tmp/MakeIcon" "$contents/Resources/Xutu.icns"
cp -X Info.plist "$contents/"
/usr/bin/plutil -lint "$contents/Info.plist"
cp -RX ../dist ../server.mjs ../bridge.mjs ../codex-library.mjs ../native-context.mjs ../xutu-submit.cjs ../LICENSE "$contents/Resources/"
/usr/bin/xattr -cr "$app"
/usr/bin/codesign --force --sign - --timestamp=none "$app"
/usr/bin/codesign --verify --strict "$app"
if [[ -e "$output/$name" ]]; then mv "$output/$name" "$tmp/previous"; fi
if ! mv "$app" "$output/$name"; then
    if [[ -e "$tmp/previous" ]]; then mv "$tmp/previous" "$output/$name"; fi
    exit 1
fi
/usr/bin/codesign --verify "$output/$name"
printf '已构建 dist-mac/%s\n' "$name"
