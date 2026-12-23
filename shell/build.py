"""Hafif sürümü derler ve paketler: python shell/build.py <çıktı klasörü>. Program dosyaları git'teki listeden alınır."""
import os
import shutil
import subprocess
import sys

SHELL = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SHELL)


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


def copy_shell(out):
    os.makedirs(os.path.join(out, 'shell'))
    for name in ('start.js', 'electron-shim.js', 'prelude.js'):
        shutil.copy(os.path.join(SHELL, name), os.path.join(out, 'shell'))


def copy_app(out):
    listing = subprocess.run(['git', '-C', ROOT, 'ls-files', '-z', 'src', 'package.json', 'LICENSE'], capture_output=True, check=True)
    for name in filter(None, listing.stdout.decode().split('\0')):
        target = os.path.join(out, 'app', name)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copy(os.path.join(ROOT, name), target)
    ws = next(p for p in (os.path.join(ROOT, 'node_modules', 'ws'), os.environ.get('DC_WS', '')) if os.path.isdir(p))
    shutil.copytree(ws, os.path.join(out, 'app', 'node_modules', 'ws'))


def main():
    out = os.path.abspath(sys.argv[1])
    if os.path.exists(out):
        sys.exit('çıktı klasörü zaten var: ' + out)
    build_exe(out)
    copy_shell(out)
    copy_app(out)
    shutil.copy(shutil.which('node'), os.path.join(out, 'node.exe'))


if __name__ == '__main__':
    main()
