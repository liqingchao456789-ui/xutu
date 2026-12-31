"""Assemble a Windows x64 portable build from a short, explicit allowlist."""
from hashlib import sha256
import json
from os import environ
from pathlib import Path
import re
import sys
from urllib.request import urlopen
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo
from tempfile import TemporaryDirectory
import shutil

ROOT = Path(__file__).resolve().parent.parent
WIN = ROOT / 'windows'
OUT = ROOT / 'release'
ARTIFACT = OUT / 'xutu-codex-windows-x64.zip'
NODE = 'node-v24.24.0-win-x64'
NODE_SHA = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
EXE_SHA = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def copy(dst, name, source):
    p = dst / name
    p.parent.mkdir(exist_ok=True, parents=True)
    if not source.is_file() or source.is_symlink() or source.stat().st_size == 0:
        raise ValueError('Missing build file: ' + str(source))
    shutil.copyfile(source, p)


def pack(destination, node_zip):
    artifacts = WIN / 'bin/Release/net48'
    for file in ['Xutu.exe', 'Xutu.exe.config', 'Microsoft.Web.WebView2.Core.dll',
                 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll',
                 'runtimes/win-x64/native/WebView2Loader.dll']:
        copy(destination, file, artifacts / file)
    copy(destination, 'LICENSE.txt', ROOT / 'LICENSE')
    copy(destination, 'Readme.txt', WIN / 'Readme.txt')
    lock = json.loads((WIN / 'packages.lock.json').read_text(encoding='utf-8'))
    sdk = lock['dependencies']['.NETFramework,Version=v4.8']['Microsoft.Web.WebView2']['resolved']
    packages = Path(environ.get('NUGET_PACKAGES', Path.home() / '.nuget/packages'))
    for file in ['LICENSE.txt', 'NOTICE.txt']:
        copy(destination, 'WebView2-' + file, packages / 'microsoft.web.webview2' / sdk / file)
    res = destination / 'resources'
    for file in ['server.mjs', 'bridge.mjs', 'codex-library.mjs', 'native-context.mjs', 'xutu-submit.cjs', 'windows/paths.mjs', 'windows/host.mjs']:
        copy(res, file, ROOT / file)
    html = (ROOT / 'dist/index.html').read_text(encoding='utf-8')
    assets = re.findall(r'"/(assets/[\w-]+\.(?:js|css))"', html)
    if len(assets) != 2:
        raise ValueError('Build the web client first.')
    for file in ['index.html', 'mark.svg', 'third-party-licenses.txt', 'themes/pine.png',
                 'themes/night.png', 'themes/prism.png', 'themes/lake-day.png',
                 'themes/lake-night.png', *[f'themes/{kind}-{theme}.webp'
                   for kind in ('silk', 'ink') for theme in ('night', 'pine', 'prism', 'paper')], *assets]:
        copy(res / 'dist', file, ROOT / 'dist' / file)

    if digest(node_zip) != NODE_SHA:
        raise ValueError('Node.js archive digest mismatch')
    with ZipFile(node_zip) as z:
        for member, target in [('node.exe', 'node.exe'), ('LICENSE', 'Node-LICENSE.txt')]:
            (res / target).write_bytes(z.read(NODE + '/' + member))
    if digest(res / 'node.exe') != EXE_SHA:
        raise ValueError('Node.js binary digest mismatch')

    entries = sorted(p for p in destination.rglob('*') if p.is_file())
    with ZipFile(ARTIFACT, 'w') as z:
        for p in entries:
            entry = ZipInfo('Xutu/' + p.relative_to(destination).as_posix(), (2026, 1, 1, 0, 0, 0))
            entry.create_system = 0
            entry.external_attr = 32
            z.writestr(entry, p.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=6)
    with ZipFile(ARTIFACT) as z:
        if z.testzip() is not None:
            raise RuntimeError('Invalid Windows archive')
    print(ARTIFACT.name, len(entries), 'files', digest(ARTIFACT))


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=OUT) as scratch:
        node_zip = Path(scratch) / 'node.zip'
        if len(sys.argv) == 2:
            node_zip = Path(sys.argv[1])
        else:
            with urlopen('https://nodejs.org/dist/v24.24.0/' + NODE + '.zip', timeout=90) as response:
                with node_zip.open('wb') as stream:
                    shutil.copyfileobj(response, stream)
        pack(Path(scratch) / 'Xutu', node_zip)
