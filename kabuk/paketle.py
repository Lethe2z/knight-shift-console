"""Hafif sürümü derler ve paketler: python kabuk/paketle.py <çıktı klasörü>. Program dosyaları git'teki listeden alınır."""
import os, shutil, subprocess, sys
K = os.path.dirname(os.path.abspath(__file__)); KOK = os.path.dirname(K); C = os.path.abspath(sys.argv[1])
if os.path.exists(C): sys.exit('çıktı klasörü zaten var: ' + C)
subprocess.run(['dotnet', 'build', os.path.join(K, 'DualConsole.csproj'), '-c', 'Release', '-v', 'q', '-nologo', '-o', C], check=True)
for a in os.listdir(C):
    if a.endswith(('.xml', '.pdb')) or 'Wpf' in a: os.remove(os.path.join(C, a))
if os.path.isdir(os.path.join(C, 'runtimes')):
    shutil.copy(os.path.join(C, 'runtimes', 'win-x64', 'native', 'WebView2Loader.dll'), C); shutil.rmtree(os.path.join(C, 'runtimes'))
os.makedirs(os.path.join(C, 'kabuk'))
for a in ('baslat.js', 'electron-yerine.js', 'prelude.js'): shutil.copy(os.path.join(K, a), os.path.join(C, 'kabuk'))
UZ = ('.js', '.css', '.html', '.ttf', '.json', '.bat', '.ps1')
for f in subprocess.run(['git', '-C', KOK, 'ls-files', '-z'], capture_output=True, check=True).stdout.decode().split('\0'):
    if not f or not f.endswith(UZ) or (os.path.dirname(f) and not f.startswith('lobi/')) or f.startswith('package-lock'): continue
    h = os.path.join(C, 'app', f); os.makedirs(os.path.dirname(h), exist_ok=True); shutil.copy(os.path.join(KOK, f), h)
ws = next(p for p in (os.path.join(KOK, 'node_modules', 'ws'), os.environ.get('DC_WS', '')) if os.path.isdir(p))
shutil.copytree(ws, os.path.join(C, 'app', 'node_modules', 'ws'))
shutil.copy(shutil.which('node'), os.path.join(C, 'node.exe'))
