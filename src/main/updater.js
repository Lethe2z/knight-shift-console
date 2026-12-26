'use strict';
// Yeni sürüm denetimi ve kurulumu. Kaynak yalnızca bu deponun GitHub sürümleridir; indirilen paketin SHA-256 özeti tutmazsa kurulmaz.
// Kurulum: paket geçici klasöre açılır, program kapanınca update-swap.js dosyaları yerine koyar ve programı yeniden açar.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const { tr } = require('../shared/i18n');
const { current: PACKAGE } = require('./releases');

const REPO = 'Lethe2z/knight-shift-console';
const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;
const ASSET_NAME = PACKAGE ? PACKAGE.asset : '';
const ASSET_PREFIX = `https://github.com/${REPO}/releases/download/`;
const TEMP_PREFIX = 'knight-shift-update-';
const CHECK_TIMEOUT_MS = 15000;
const DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;

function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v));
  return m ? m.slice(1).map(Number) : null;
}

function isNewer(candidate, current) {
  const a = parseVersion(candidate), b = parseVersion(current);
  if (!a || !b) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

// GitHub yanıtı -> { version, url, sha256, size } ya da null (paket eksikse ya da özeti yoksa).
function parseRelease(release) {
  const assets = release && Array.isArray(release.assets) ? release.assets : [];
  const asset = assets.find((a) => a && a.name === ASSET_NAME);
  const digest = asset && /^sha256:([0-9a-f]{64})$/.exec(asset.digest);
  if (!digest || !parseVersion(release.tag_name) || !String(asset.browser_download_url).startsWith(ASSET_PREFIX)) return null;
  return { version: release.tag_name.replace(/^v/, ''), url: asset.browser_download_url, sha256: digest[1], size: asset.size };
}

// Önceki güncellemeden kalan geçici klasörler (kurulum sırasında kendi node.exe'si çalıştığı için o an silinemez).
function removeOldDownloads() {
  for (const name of fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(TEMP_PREFIX))) {
    try { fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true }); } catch (e) { /* hâlâ kullanımda */ }
  }
}

// installDir: hafif sürümün klasörü; kaynaktan çalışırken null olur ve yalnızca sürüm sayfası açılır.
function createUpdater({ fetch, currentVersion, installDir, openExternal, quit, onProgress }) {
  let release = null;
  let installing = false;
  if (installDir) removeOldDownloads();

  async function check() {
    const res = await fetch(LATEST_API, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    if (!res.ok) return null;
    const found = parseRelease(await res.json());
    release = found && isNewer(found.version, currentVersion) ? found : null;
    return release && { version: release.version };
  }

  async function download(dir) {
    const res = await fetch(release.url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const chunks = [];
    let received = 0;
    let shown = -1;
    for await (const chunk of res.body) {
      chunks.push(chunk);
      received += chunk.length;
      const percent = Math.min(99, Math.floor((received / release.size) * 100));
      if (percent > shown) onProgress(shown = percent);
    }
    const data = Buffer.concat(chunks);
    if (crypto.createHash('sha256').update(data).digest('hex') !== release.sha256) throw new Error('SHA-256');
    const zip = path.join(dir, ASSET_NAME);
    fs.writeFileSync(zip, data);
    return zip;
  }

  async function extract(zip, dir) {
    const out = path.join(dir, 'new');
    fs.mkdirSync(out);
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    await promisify(execFile)(tar, ['-xf', zip, '-C', out], { windowsHide: true });
    const source = path.join(out, PACKAGE.root);
    if (!fs.existsSync(path.join(source, PACKAGE.exe))) throw new Error(PACKAGE.exe);
    return source;
  }

  async function install() {
    if (!release || installing) return { ok: false };
    if (!installDir) {
      await openExternal(RELEASES_PAGE);
      return { ok: true, page: true };
    }
    installing = true;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
    try {
      fs.accessSync(installDir, fs.constants.W_OK);
      const zip = await download(dir);
      onProgress(100);
      const source = await extract(zip, dir);
      startSwap(dir, source);
      quit();
      return { ok: true };
    } catch (e) {
      installing = false;
      fs.rmSync(dir, { recursive: true, force: true });
      return { ok: false, error: e.message };
    }
  }

  function startSwap(dir, source) {
    const script = path.join(dir, 'update-swap.js');
    fs.copyFileSync(path.join(__dirname, 'update-swap.js'), script);
    const args = [script, source, installDir, PACKAGE.exe, `${process.pid},${process.ppid}`,
      tr`Knight Shift ${release.version} kuruluyor…`, tr('Birkaç saniye sürer. Program kendiliğinden açılacak.')];
    spawn(path.join(source, PACKAGE.node), args, { cwd: dir, detached: true, windowsHide: true, stdio: 'ignore' }).unref();
  }

  return { check, install };
}

// Hafif sürüm, paketteki node ile çalışır; paketin kökü onun yerinden bulunur. Yazılamayan klasör (Mac'te Finder'ın
// indirilen programı geçici olarak açtığı yer gibi) kendini güncelleyemez: null döner, sürüm sayfası açılır.
function findInstallDir() {
  if (!PACKAGE || !process.execPath.endsWith(path.sep + path.normalize(PACKAGE.node))) return null;
  const dir = process.execPath.slice(0, -PACKAGE.node.length - 1);
  if (!fs.existsSync(path.join(dir, PACKAGE.exe))) return null;
  try { fs.accessSync(dir, fs.constants.W_OK); } catch (e) { return null; }
  return dir;
}

module.exports = { createUpdater, findInstallDir, parseRelease, isNewer, ASSET_NAME, ASSET_PREFIX };
