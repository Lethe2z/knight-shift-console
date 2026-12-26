"""Hafif sürümü derler ve paketler: python shell/build.py <çıktı klasörü> [hedef]

Hedefler: win-x64 (varsayılan, Windows + .NET SDK), mac-apple-silicon ve mac-intel (Mac + Xcode araçları), linux-x64 (her Unix).
Program dosyaları git'teki listeden alınır.
"""
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import urllib.request

SHELL = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SHELL)
NODE_VERSION = 'v26.13.0'
NODE_SHA256 = {
    'darwin-arm64': 'd38bd5e5a2ddce6bbb5ce45e46e208337da4d51fffe611e567fd32073d6439f6',
    'darwin-x64': '525c9b29bb0263d687de60a4cec0e2a6db876a8eb032369e5795eca71e7c358e',
    'linux-x64': '5848553868b402d3fabb5b09270649977780a390f832155721025a08b5104455',
}
UNIX_SHELL = ('start.js', 'electron-shim.js', 'prelude.js', 'webkit-prelude.js', 'youtube-relay.js')
WINDOWS_SHELL = UNIX_SHELL[:3]


def build_exe(out):
    project = os.path.join(SHELL, 'KnightShift.csproj')
    subprocess.run(['dotnet', 'build', project, '-c', 'Release', '-v', 'q', '-nologo', '-o', out], check=True)
    for name in os.listdir(out):
        if name.endswith(('.xml', '.pdb')) or 'Wpf' in name:
            os.remove(os.path.join(out, name))
    runtimes = os.path.join(out, 'runtimes')
    if os.path.isdir(runtimes):
        shutil.copy(os.path.join(runtimes, 'win-x64', 'native', 'WebView2Loader.dll'), out)
        shutil.rmtree(runtimes)


def copy_shell(out, names):
    os.makedirs(os.path.join(out, 'shell'))
    for name in names:
        shutil.copy(os.path.join(SHELL, name), os.path.join(out, 'shell'))


def copy_app(out):
    listing = subprocess.run(['git', '-C', ROOT, 'ls-files', '-z', 'src', 'package.json', 'LICENSE'], capture_output=True, check=True)
    for name in filter(None, listing.stdout.decode().split('\0')):
        target = os.path.join(out, 'app', name)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copy(os.path.join(ROOT, name), target)
    ws = next(p for p in (os.path.join(ROOT, 'node_modules', 'ws'), os.environ.get('DC_WS', '')) if os.path.isdir(p))
    shutil.copytree(ws, os.path.join(out, 'app', 'node_modules', 'ws'))


def allow_youtube_relay(out):
    """Mac ve Linux'ta oynatıcı youtube-relay.js'in bu bilgisayardaki sayfasından açılır; sayfanın izin listesine o eklenir."""
    page = os.path.join(out, 'app', 'src', 'ui', 'index.html')
    with open(page, encoding='utf-8', newline='') as f:
        html = f.read()
    for rule in ('frame-src ', 'child-src '):
        assert html.count(rule) == 1, rule
        html = html.replace(rule, rule + 'http://127.0.0.1:* ')
    with open(page, 'w', encoding='utf-8', newline='') as f:
        f.write(html)


def download_node(platform, node, licenses):
    """Resmî Node'u indirir, özetini denetler; programı ve lisansını yerine koyar."""
    name = f'node-{NODE_VERSION}-{platform}'
    with urllib.request.urlopen(f'https://nodejs.org/dist/{NODE_VERSION}/{name}.tar.gz') as r:
        data = r.read()
    if hashlib.sha256(data).hexdigest() != NODE_SHA256[platform]:
        sys.exit('Node özeti tutmadı: ' + name)
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        for member, target in (('bin/node', node), ('LICENSE', licenses)):
            with archive.extractfile(f'{name}/{member}') as src, open(target, 'wb') as dst:
                shutil.copyfileobj(src, dst)
    os.chmod(node, 0o755)


def build_windows(out):
    build_exe(out)
    copy_shell(out, WINDOWS_SHELL)
    copy_app(out)
    shutil.copy(shutil.which('node'), os.path.join(out, 'node.exe'))


def build_mac(out, arch):
    contents = os.path.join(out, 'Contents')
    binaries, resources = os.path.join(contents, 'MacOS'), os.path.join(contents, 'Resources')
    os.makedirs(binaries)
    os.makedirs(resources)
    swift_arch = 'arm64' if arch == 'arm64' else 'x86_64'
    subprocess.run(['swiftc', '-O', '-swift-version', '5', '-target', swift_arch + '-apple-macos13.5', os.path.join(SHELL, 'mac', 'main.swift'),
                    '-o', os.path.join(binaries, 'Knight Shift')], check=True)
    with open(os.path.join(ROOT, 'package.json'), encoding='utf-8') as f:
        version = json.load(f)['version']
    with open(os.path.join(SHELL, 'mac', 'Info.plist'), encoding='utf-8') as f:
        plist = f.read().replace('@VERSION@', version)
    with open(os.path.join(contents, 'Info.plist'), 'w', encoding='utf-8') as f:
        f.write(plist)
    copy_shell(resources, UNIX_SHELL)
    copy_app(resources)
    allow_youtube_relay(resources)
    download_node('darwin-' + arch, os.path.join(binaries, 'node'), os.path.join(resources, 'NODE-LICENSE.txt'))
    subprocess.run(['codesign', '--force', '--sign', '-', out], check=True)  # Apple hesabı yok: yalnız bütünlük imzası


def build_linux(out):
    os.makedirs(out)
    copy_shell(out, UNIX_SHELL)
    copy_app(out)
    allow_youtube_relay(out)
    program = os.path.join(out, 'knight-shift')
    shutil.copy(os.path.join(SHELL, 'linux', 'knight-shift'), program)
    os.chmod(program, 0o755)
    download_node('linux-x64', os.path.join(out, 'node'), os.path.join(out, 'NODE-LICENSE.txt'))


TARGETS = {
    'win-x64': build_windows,
    'mac-apple-silicon': lambda out: build_mac(out, 'arm64'),
    'mac-intel': lambda out: build_mac(out, 'x64'),
    'linux-x64': build_linux,
}


def main():
    out = os.path.abspath(sys.argv[1])
    if os.path.exists(out):
        sys.exit('çıktı klasörü zaten var: ' + out)
    TARGETS[sys.argv[2] if len(sys.argv) > 2 else 'win-x64'](out)


if __name__ == '__main__':
    main()
