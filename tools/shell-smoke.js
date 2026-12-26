'use strict';
// Paketlenmiş Mac/Linux sürümünü gerçekten açıp dener: node tools/shell-smoke.js <paket klasörü> <arşiv> <çıktı klasörü>
// Paketin bir kopyasında, geçici profille çalışır; gerçek sohbet odasına bağlanmaz. İkinci bölüm kendini güncellemeyi dener.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { PACKAGES } = require('../src/main/releases');

const MAC = process.platform === 'darwin';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOBBY = JSON.stringify({ v: 2, url: 'ws://127.0.0.1:8799', name: 'Knight-4821', visible: true, shareRoom: false });

// ---- Program içinde çalışan bölüm: start.js'in yerine geçen dosya bunu yükler ----
function inside() {
  const appDir = process.env.DC_KABUK_APP;
  const shim = require(path.join(process.env.KS_SHELL, 'electron-shim.js'));
  process.env.DC_KABUK_APP = appDir; // electron-shim.js siler, start.js'e de gerekir
  const out = process.env.KS_OUT, result = {};
  const load = shim.BrowserWindow.prototype.loadFile;
  shim.BrowserWindow.prototype.loadFile = function (f) { this.webContents.once('did-finish-load', () => run(this).catch((e) => { result.error = e.stack; }).finally(finish)); return load.call(this, f); };
  const finish = () => { fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1)); shim.app.quit(); };

  async function run(win) {
    const js = (code) => win.webContents.executeJavaScript(code);
    // Söz (promise) döndüren kod: sonuç sayfada saklanır, hazır olunca okunur.
    const ask = async (code, ms = 10000) => {
      await js(`window.__s = null; (async () => { ${code} })().then((v) => { window.__s = { v: v ?? null }; }, (e) => { window.__s = { e: String(e) }; }); 0`);
      for (let t = 0; t < ms; t += 200) { const s = await js('JSON.stringify(window.__s)'); if (s !== 'null') return JSON.parse(s); await sleep(200); }
      return { e: 'zaman aşımı' };
    };
    const shot = (name) => spawnSync(MAC ? 'screencapture' : 'import', MAC ? ['-x', path.join(out, name + '.png')] : ['-window', 'root', path.join(out, name + '.png')]);
    const tab = (name) => js(`document.querySelector('[data-tab="${name}"]').click(); 0`);
    await js("window.__err = []; addEventListener('error', (e) => __err.push(e.message)); addEventListener('unhandledrejection', (e) => __err.push(String(e.reason))); 0");
    await sleep(5000);
    result.page = await ask(`return { version: await dc.update.current(), theme: document.documentElement.dataset.theme, buttons: [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length).length,
      size: [innerWidth, innerHeight], overflow: document.querySelector('#topbar').scrollWidth - document.querySelector('#topbar').clientWidth, mic: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia), webm: window.MediaRecorder ? MediaRecorder.isTypeSupported('audio/webm') : null, agent: navigator.userAgent }`);
    result.cli = await ask('return dc.detectCli(true)');
    shot('1-console');
    for (const theme of ['ortadunya', 'miami']) { win.webContents.send('ui:theme', theme); await sleep(3500); assert.equal(await js('document.documentElement.dataset.theme'), theme); shot('2-' + theme); }
    win.webContents.send('ui:theme', 'gece');
    result.storage = await ask("localStorage.setItem('ks', '1'); return localStorage.getItem('ks')");

    await tab('browser');
    await sleep(500);
    await js("(() => { const a = document.querySelector('#brAddr'); a.value = 'https://example.com'; a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })(); 0");
    await sleep(6000);
    result.browser = await js("document.querySelector('#brList').innerText");
    shot('3-browser');

    await tab('music');
    await js(`window.__yt = []; addEventListener('message', (e) => { try { const d = JSON.parse(e.data); __yt.push([e.origin, d.event, typeof d.info === 'number' ? d.info : d.info && d.info.playerState]); } catch (x) {} });
      document.querySelector('#urlInput').value = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'; document.querySelector('#urlPlay').click(); 0`);
    await sleep(9000);
    result.youtube = JSON.parse(await js('JSON.stringify(__yt.slice(0, 12))'));
    shot('4-music');

    const states = result.window = {};
    const until = async (f) => { for (let i = 0; i < 40 && !f(); i++) await sleep(100); return f(); };
    win.maximize(); states.maximized = await until(() => win.isMaximized());
    win.unmaximize(); states.unmaximized = await until(() => !win.isMaximized());
    win.setFullScreen(true); states.full = await until(() => win.isFullScreen()); await sleep(1500);
    win.setFullScreen(false); states.normal = await until(() => !win.isFullScreen()); await sleep(1500);
    const doomed = path.join(out, 'silinecek.txt');
    fs.writeFileSync(doomed, 'x');
    await shim.shell.trashItem(doomed);
    result.trash = !fs.existsSync(doomed);
    result.errors = JSON.parse(await js('JSON.stringify(__err)'));
  }
}

// ---- Deneyi yöneten bölüm ----
function copyPackage(source, to) {
  fs.cpSync(source, to, { recursive: true, verbatimSymlinks: true });
  return { dir: to, resources: MAC ? path.join(to, 'Contents', 'Resources') : to };
}
function replaceIn(file, pairs) {
  let s = fs.readFileSync(file, 'utf8');
  for (const [a, b] of pairs) { assert.ok(s.includes(a), a); s = s.replace(a, b); }
  fs.writeFileSync(file, s);
}
async function until(ms, f) { for (let t = 0; t < ms; t += 250) { if (f()) return true; await sleep(250); } return false; }

async function tryApp(source, out, pack, work) {
  const { dir, resources } = copyPackage(source, path.join(work, 'dene', pack.root));
  const shell = path.join(resources, 'shell');
  fs.renameSync(path.join(shell, 'start.js'), path.join(shell, 'start-asil.js'));
  fs.writeFileSync(path.join(shell, 'start.js'), `require(${JSON.stringify(__filename)}).inside();\nrequire('./start-asil.js');\n`);
  const profile = path.join(work, 'profil');
  fs.mkdirSync(profile);
  fs.writeFileSync(path.join(profile, 'lobi-config.json'), LOBBY);
  fs.writeFileSync(path.join(profile, 'auth-helper.json'), JSON.stringify({ v: 1, dismissed: true })); // kurulum yardımcısı görüntüyü kapatmasın
  const app = spawn(path.join(dir, pack.exe), ['--user-data-dir=' + profile], { stdio: 'inherit', env: { ...process.env, KS_OUT: out, KS_SHELL: shell } });
  let code = null;
  app.on('exit', (c) => { code = c; });
  const ended = await until(100000, () => code !== null);
  if (!ended) app.kill('SIGKILL');
  const log = path.join(profile, 'kabuk-hata.log');
  if (fs.existsSync(log)) console.log('kabuk-hata.log:', fs.readFileSync(log, 'utf8'));
  const r = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8'));
  console.log(JSON.stringify(r, null, 1));
  assert.ok(ended, 'program kendiliğinden kapanmadı');
  assert.equal(r.error, undefined);
  assert.equal(r.page.v.version, require('../package.json').version);
  assert.ok(r.page.v.buttons > 40);
  assert.equal(r.page.v.overflow, 0);
  assert.equal(r.storage.v, '1');
  assert.match(r.browser, /Example Domain/);
  assert.ok(r.youtube.some(([origin]) => origin === 'https://www.youtube.com'), 'YouTube oynatıcısından ileti gelmedi');
  assert.deepEqual(r.window, { maximized: true, unmaximized: true, full: true, normal: true });
  assert.ok(r.trash);
  assert.deepEqual(r.errors, []);
  assert.ok(!fs.existsSync(log));
}

// Eski sürüm gibi davranan kopya, bu bilgisayardaki sahte yayından gerçek paketi indirip kendini günceller ve yeniden açılır.
async function tryUpdate(source, archive, pack, work) {
  const { dir, resources } = copyPackage(source, path.join(work, 'eski', pack.root));
  const data = fs.readFileSync(archive), version = require('../package.json').version;
  const server = http.createServer((q, s) => s.end(q.url === '/latest' ? JSON.stringify({ tag_name: 'v' + version, assets: [{ name: pack.asset, size: data.length,
    digest: 'sha256:' + crypto.createHash('sha256').update(data).digest('hex'), browser_download_url: 'http://127.0.0.1:8798/' + pack.asset }] }) : data));
  await new Promise((r) => server.listen(8798, '127.0.0.1', r));
  replaceIn(path.join(resources, 'app', 'package.json'), [[`"version": "${version}"`, '"version": "0.0.1"']]);
  replaceIn(path.join(resources, 'app', 'src', 'main', 'updater.js'), [['`https://api.github.com/repos/${REPO}/releases/latest`', "'http://127.0.0.1:8798/latest'"], ['`https://github.com/${REPO}/releases/download/`', "'http://127.0.0.1:8798/'"]]);
  fs.appendFileSync(path.join(resources, 'app', 'src', 'main', 'main.js'), '\nsetTimeout(async () => { console.log("denetim", await updater.check()); console.log("kurulum", await updater.install()); }, 4000);\n');
  const real = MAC ? path.join(os.homedir(), 'Library', 'Application Support', 'Knight Shift') : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'knight-shift');
  assert.ok(!fs.existsSync(real), 'bu bilgisayarda gerçek profil var; güncelleme denemesi yalnız boş makinede çalışır');
  fs.mkdirSync(real, { recursive: true });
  fs.writeFileSync(path.join(real, 'lobi-config.json'), LOBBY);
  const old = spawn(path.join(dir, pack.exe), ['--user-data-dir=' + path.join(work, 'profil2')], { stdio: 'inherit' });
  let closed = false;
  old.on('exit', () => { closed = true; });
  const now = () => { try { return JSON.parse(fs.readFileSync(path.join(resources, 'app', 'package.json'), 'utf8')).version; } catch (e) { return ''; } };
  assert.ok(await until(40000, () => closed && now() === version), 'güncelleme yerine konmadı: ' + now());
  // Yeni program gerçek profil klasörüne kayıt yazınca açılmış demektir.
  assert.ok(await until(20000, () => fs.readdirSync(real).length > 3), 'yeni sürüm açılmadı');
  spawnSync('pkill', ['-f', path.join(dir, pack.exe)]);
  if (MAC) assert.equal(spawnSync('codesign', ['--verify', '--strict', dir], { stdio: 'inherit' }).status, 0, 'imza bozuldu');
  console.log('güncelleme tamam:', now());
  server.close();
}

module.exports = { inside };

if (require.main === module) {
  (async () => {
    const [source, archive, out] = process.argv.slice(2).map((p) => path.resolve(p));
    const pack = Object.values(PACKAGES).find((p) => p.asset === path.basename(archive));
    fs.mkdirSync(out, { recursive: true });
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ks-dene-'));
    await tryApp(source, out, pack, work);
    await tryUpdate(source, archive, pack, work);
    process.exit(0);
  })().catch((e) => { console.error(e); process.exit(1); });
}
