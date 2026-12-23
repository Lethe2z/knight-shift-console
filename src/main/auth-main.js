'use strict';
// Sağlayıcı giriş yöneticisi (ana süreç). Çalıştırıcı (run) ve dış açıcı (openExternal) ENJEKTE edilir;
// bu dosya child_process kullanmaz. Gerçek spawn yalnızca makeSpawnRunner(spawn) ile, parametre olarak verilir.
// Gizlilik: hata mesajları yalnızca kısa kodlardır; çıktı metni asla hata sonucuna girmez.
const C = require('../shared/auth-utils');

const STATUS_TIMEOUT_MS = 15 * 1000;
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_CAPTURE = 64 * 1024; // çıktı tamponu sınırı (bellek)

// spawn: child_process.spawn benzeri fonksiyon. Döner: (bin, args, {timeoutMs}) => Promise<{code,stdout,stderr,missing,timedOut}>
function makeSpawnRunner(spawn) {
  return function run(bin, args, opts) {
    const timeoutMs = (opts && opts.timeoutMs) || STATUS_TIMEOUT_MS;
    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let done = false;
      let timer = null;
      let child = null;
      const finish = (r) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        resolve({ code: null, stdout, stderr, missing: false, timedOut: false, ...r });
      };
      try {
        child = spawn(bin, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        finish({ missing: !!e && e.code === 'ENOENT' });
        return;
      }
      if (child.stdout) child.stdout.on('data', (d) => { if (stdout.length < MAX_CAPTURE) stdout += String(d); });
      if (child.stderr) child.stderr.on('data', (d) => { if (stderr.length < MAX_CAPTURE) stderr += String(d); });
      child.on('error', (e) => finish({ missing: !!e && e.code === 'ENOENT', code: -1 }));
      child.on('close', (code) => finish({ code }));
      timer = setTimeout(() => {
        try { child.kill(); } catch (e) { /* zaten bitmiş olabilir */ }
        finish({ timedOut: true, code: -1 });
      }, timeoutMs);
    });
  };
}

// agy giriş sonucunu userData\auth-self.json'a yazar (yalnızca Electron'da; testte yol verilmezse bellekte kalır).
function defaultSelfFile() {
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') return require('path').join(app.getPath('userData'), 'auth-self.json');
  } catch (e) { /* electron yok: bellek */ }
  return null;
}
function loadSelf(file) {
  const out = {};
  if (!file) return out;
  try {
    const raw = JSON.parse(require('fs').readFileSync(file, 'utf8'));
    if (raw && (raw.gemini === 'in' || raw.gemini === 'out')) out.gemini = raw.gemini;
  } catch (e) { /* yok ya da bozuk: bilinmiyor */ }
  return out;
}
function saveSelf(file, data) {
  if (!file) return;
  try { require('fs').writeFileSync(file, JSON.stringify({ gemini: data.gemini }), 'utf8'); } catch (e) { /* yazılamadı: bellekte kalır */ }
}

// opts: { run(bin,args,{timeoutMs}), openExternal(url), now?(), isInstalled?(id), selfFile? (null = yalnız bellek) }
function createAuth(opts) {
  const o = opts || {};
  const run = o.run;
  const openExternal = o.openExternal || (() => {});
  const now = o.now || Date.now;
  const installed = (id) => (o.isInstalled ? !!o.isInstalled(id) : true);
  const busy = new Set(); // aynı sağlayıcıda aynı anda tek login/logout
  const lastChecked = {};

  // Durum komutu olmayan sağlayıcı (agy) için: uygulamanın kendi yaptığı son giriş/çıkış sonucu.
  // Doğrulanmış değildir (CLI'ye sorulamaz); yalnızca { gemini: 'in' | 'out' } tutar, diske userData'ya yazılır.
  const SELF_IDS = ['gemini'];
  const selfFile = o.selfFile !== undefined ? o.selfFile : defaultSelfFile();
  const self = loadSelf(selfFile);
  function setSelf(id, state) {
    if (!SELF_IDS.includes(id)) return;
    self[id] = state;
    saveSelf(selfFile, self);
  }

  async function status(id) {
    if (!C.PROVIDERS.some((p) => p.id === id)) return C.parseStatus(id, { missing: true });
    lastChecked[id] = now();
    const cmd = C.commandFor(id, 'status');
    if (!cmd) {
      if (!installed(id)) return C.parseStatus(id, { missing: true });
      if (SELF_IDS.includes(id) && (self[id] === 'in' || self[id] === 'out')) return { state: self[id], email: null, method: null, self: true };
      return C.parseStatus(id, {}); // gemini: yalnızca kurulu mu kontrolü
    }
    const res = await run(cmd.bin, cmd.args, { timeoutMs: STATUS_TIMEOUT_MS });
    return C.parseStatus(id, res || {});
  }

  async function statusAll(viewOpts) {
    const out = [];
    for (const p of C.PROVIDERS) {
      const parsed = await status(p.id);
      const v = C.viewOf(p.id, parsed, viewOpts);
      if (parsed && parsed.self) v.badge = parsed.state === 'in' ? 'giriş yapıldı (son işlem)' : 'giriş yok (son işlem)';
      out.push(v);
    }
    return out;
  }

  // Login: token/parola/kod ASLA parametre değildir; CLI kendi akışını yürütür, bitince durum yeniden sorulur.
  async function login(id) {
    const cmd = C.commandFor(id, 'login');
    if (!cmd) return { ok: false, error: 'desteklenmiyor' };
    if (busy.has(id)) return { ok: false, error: 'mesgul' };
    busy.add(id);
    let res;
    try {
      res = await run(cmd.bin, cmd.args, { timeoutMs: LOGIN_TIMEOUT_MS });
    } finally {
      busy.delete(id);
    }
    if (res && res.code === 0 && !res.missing && !res.timedOut) setSelf(id, 'in');
    const parsed = await status(id);
    const view = C.viewOf(id, parsed);
    if (parsed && parsed.self) view.badge = 'giriş yapıldı (son işlem)';
    if (res && res.missing) return { ok: false, error: 'cli-yok', view };
    if (res && res.timedOut) return { ok: false, error: 'zaman-asimi', view };
    if (!res || res.code !== 0) return { ok: false, error: 'hata', view };
    return { ok: true, view };
  }

  // Logout: onaysız hiçbir zaman çalışmaz.
  async function logout(id, opt) {
    if (!opt || opt.confirmed !== true) return { ok: false, error: 'onay-gerekli' };
    const cmd = C.commandFor(id, 'logout');
    if (!cmd) return { ok: false, error: 'desteklenmiyor' };
    if (busy.has(id)) return { ok: false, error: 'mesgul' };
    busy.add(id);
    let res;
    try {
      res = await run(cmd.bin, cmd.args, { timeoutMs: STATUS_TIMEOUT_MS });
    } finally {
      busy.delete(id);
    }
    if (res && res.code === 0 && !res.missing && !res.timedOut) setSelf(id, 'out');
    const parsed = await status(id);
    const view = C.viewOf(id, parsed);
    if (parsed && parsed.self) view.badge = parsed.state === 'in' ? 'giriş yapıldı (son işlem)' : 'giriş yok (son işlem)';
    if (res && res.missing) return { ok: false, error: 'cli-yok', view };
    if (!res || res.code !== 0) return { ok: false, error: 'hata', view };
    return { ok: true, view };
  }

  // Yalnızca whitelist'teki kurulum (gpt/npm) çalışır.
  async function installRun(id) {
    const cmd = C.runnableInstall(id);
    if (!cmd) return { ok: false, error: 'desteklenmiyor' };
    const key = 'install:' + id;
    if (busy.has(key)) return { ok: false, error: 'mesgul' };
    busy.add(key);
    let res;
    try {
      res = await run(cmd.bin, cmd.args, { timeoutMs: INSTALL_TIMEOUT_MS });
    } finally {
      busy.delete(key);
    }
    if (res && res.missing) return { ok: false, error: 'cli-yok' };
    if (!res || res.code !== 0) return { ok: false, error: 'hata' };
    return { ok: true };
  }

  // Yalnızca https resmi sayfası açılır.
  async function openOfficial(id) {
    const info = C.INSTALL_INFO[id];
    if (!info || typeof info.url !== 'string' || !info.url.startsWith('https://')) return { ok: false, error: 'gecersiz' };
    await openExternal(info.url);
    return { ok: true };
  }

  return {
    status, statusAll, login, logout, installRun, openOfficial,
    lastChecked: () => ({ ...lastChecked }),
  };
}

module.exports = { createAuth, makeSpawnRunner, STATUS_TIMEOUT_MS, LOGIN_TIMEOUT_MS, INSTALL_TIMEOUT_MS };
