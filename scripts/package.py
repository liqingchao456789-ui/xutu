"""Pack only the files needed by each prebuilt distribution. Python 3.9+."""
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "release"
OUT.mkdir(exist_ok=True)


def version(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))["version"]


def assets(folder):
    base = ROOT / folder
    files = ["index.html", "mark.svg", "third-party-licenses.txt"]
    html = (base / "index.html").read_text(encoding="utf-8")
    for ext in ("js", "css"):
        matches = re.findall(r'"/(assets/[a-zA-Z0-9_-]+\.' + ext + r')"', html)
        if len(matches) != 1:
            raise ValueError(f"Expected a single {ext} bundle in {folder}")
        files.extend(matches)
    return {name: str(base / name) for name in files}


def identity(*files):
    return {f: f for f in files}


def pack(name, entries):
    dest = OUT / ("xutu-" + name + ".zip")
    with ZipFile(dest, "w") as archive:
        for output, source in sorted(entries.items()):
            path = ROOT / source
            path.resolve(strict=True).relative_to(ROOT)
            data = path.read_bytes()
            if not data:
                raise ValueError(f"Empty file: {source}")
            info = ZipInfo(output, (2026, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (0o100755 if output.endswith(".command") else 0o100644) << 16
            archive.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(dest) as archive:
        if archive.testzip() is not None:
            raise ValueError(f"Invalid package: {dest}")
    print(f"{dest.name} ({len(entries)} files, {dest.stat().st_size:,} bytes)")


if __name__ == "__main__":
    if len({version(p) for p in ("package.json", "plugin/plugin.json",
                                 "dist-extension/manifest.json")}) != 1:
        raise ValueError("Version mismatch. Rebuild both distributions before packaging.")
    common = identity(
        "LICENSE", "README.md", "docs/画布使用说明.md", "docs/canvas.png", "docs/codex-canvas.png",
        "docs/codex-current.png", "docs/organize.png", "docs/map-overview.png", "docs/project-status.png",
        "docs/codex-compact.png", "docs/codex-views.png",
        "docs/chatgpt-tabs.png", "docs/codex-threads.png", "docs/native-sync.png", "docs/answer.png", "docs/excerpt.png",
        "docs/launcher.png", "docs/project-import.png", "docs/handoff.png", "examples/跨项目示例.json",
        "examples/记忆与聚焦示例.json", "examples/ChatGPT-项目导入示例.json",
    )
    pack("chrome", {
        **common, **assets("dist-extension"),
        **identity("启动叙图助手.command","server.mjs","bridge.mjs","codex-library.mjs"),
        **{f: "dist-extension/" + f for f in ("manifest.json", "source.js", "worker.js", "inline.js", "composer.js")},
    })
    pack("chatgpt-mcp", {
        **common,
        **identity(".agents/plugins/marketplace.json", "plugin/plugin.json", "plugin/mcp.json",
                   "plugin/skills/xutu/SKILL.md", "plugin/server.mjs", "plugin/widget.html"),
        "third-party-licenses.txt": "dist-widget/third-party-licenses.txt",
    })
    pack("local", {
        **common, **identity("打开叙图.command", "server.mjs","bridge.mjs","codex-library.mjs","启动叙图助手.command"),
        **identity("dist/themes/pine.png", "dist/themes/night.png", "dist/themes/prism.png"),
        **{"dist/" + f: path for f, path in assets("dist").items()},
    })
