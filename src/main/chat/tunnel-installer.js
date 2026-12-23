'use strict';
// cloudflared ikilisi icin dogrulamali, guvenli kurulum yardimcisi.
// Yalniz ana surecte (node) kullanilir. Ag cagrisi YALNIZ install() icinde yapilir ve
// her adres (ilk adres + her yonlendirme) once checkUrl ile denetlenir.
// Testte `get` enjekte edilir; gercek cloudflared asla indirilmez/calistirilmez.
const { tr } = require('../../shared/i18n');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

// Resmi surum bilgileri (GitHub API ozeti + surum notlari ile dogrulandi). Degistirmeyin:
// test/tunnel-installer.test.js bu degerleri sabit string olarak kontrol eder.
const CLOUDFLARED = Object.freeze({
  version: '2026.12.2',
  asset: 'cloudflared-windows-amd64.exe',
  size: 56006800,
  sha256: '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264',
  url: 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe',
});

const VERIFIED_SOURCE = tr('GitHub resmi surum (API ozeti + surum notlari)');
const MAX_REDIRECTS = 5;
const IDLE_TIMEOUT_MS = 60000;
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

// Ag/dosya hatalarini anlasilir Turkce iletiye cevirir (ham Node hata metni gosterilmez).
function friendlyNetError(e) {
  const code = e && (e.code || (e.cause && e.code));
  const raw = String((e && e.message) || '');
  if (/ENOTFOUND|EAI_AGAIN/.test(code + raw)) return tr('İnternet bağlantısı kurulamadı (sunucu adı çözülemedi). Bağlantını kontrol edip tekrar dene.');
  if (/ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE|fetch failed|network/i.test(code + raw)) return tr('İndirme sunucusuna ulaşılamadı ya da bağlantı koptu. Biraz sonra tekrar dene.');
  if (/EACCES|EPERM|ENOSPC|EROFS/.test(code + raw)) return tr('Dosya yazılamadı (izin yok ya da disk dolu). Kurulum klasörünü kontrol et.');
  return raw || tr('Bilinmeyen hata');
}

function hostAllowed(host) {
  return host === 'github.com' || host.endsWith('.githubusercontent.com');
}

// Bir adresin indirilebilir olup olmadigini denetler: yalniz https, yalniz izinli host,
// kimlik bilgisi yok, varsayilan port.
function checkUrl(raw) {
  let u;
  try {
    u = new URL(String(raw));
  } catch (e) {
    return { ok: false, error: tr('Geçersiz indirme adresi') };
  }
  if (u.protocol !== 'https:') return { ok: false, error: tr('Yalnızca https adresleri kabul edilir') };
  if (u.username || u.password) return { ok: false, error: tr('Kimlik bilgisi içeren adres reddedildi') };
  if (u.port !== '') return { ok: false, error: tr('Özel port içeren adres reddedildi') };
  if (!hostAllowed(u.hostname)) return { ok: false, error: tr`İzinli olmayan sunucu: ${u.hostname}` };
  return { ok: true, url: u };
}

// Varsayilan istemci: tek bir istek atar, yonlendirmeleri install() kendisi takip eder.
function defaultGet(url, { signal } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(String(url));
    } catch (e) {
      reject(new Error(tr('Geçersiz indirme adresi')));
      return;
    }
    if (u.protocol !== 'https:') {
      reject(new Error(tr('Yalnızca https adresleri kabul edilir')));
      return;
    }
    const req = https.get(
      u,
      { signal, headers: { 'User-Agent': 'knight-shift-installer' } },
      (res) => resolve({ status: res.statusCode, headers: res.headers, body: res })
    );
    req.on('error', reject);
  });
}

function destroyBody(body) {
  try {
    if (body && typeof body.destroy === 'function') body.destroy();
    else if (body && typeof body.return === 'function') body.return().catch(() => {});
  } catch (e) {
    // yok say: yalnizca temizlik
  }
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const rs = fs.createReadStream(file);
    rs.on('data', (c) => h.update(c));
    rs.on('error', reject);
    rs.on('end', () => resolve(h.digest('hex')));
  });
}

function createInstaller(opts = {}) {
  if (!opts.baseDir || typeof opts.baseDir !== 'string') throw new Error(tr('baseDir gerekli'));
  const root = path.resolve(opts.baseDir);
  const spec = opts.spec || CLOUDFLARED;
  const get = opts.get || defaultGet;
  const now = opts.now || Date.now;
  const platform = opts.platform || process.platform;
  const arch = opts.arch || process.arch;
  const idleTimeoutMs = opts.idleTimeoutMs || IDLE_TIMEOUT_MS;
  const idleSec = Math.round(idleTimeoutMs / 1000);

  const destDir = path.join(root, 'cloudflared-' + spec.version);
  const destFile = path.join(destDir, spec.asset);

  function support() {
    if (platform === 'win32' && arch === 'x64') return { supported: true };
    return {
      supported: false,
      reason: tr`Bu platform (${platform}/${arch}) desteklenmiyor. Otomatik tünel yalnız Windows x64 için hazır.`,
    };
  }

  function inside(p) {
    const r = path.resolve(p);
    return r === root || r.startsWith(root + path.sep);
  }

  async function isTrustedBinary(file) {
    try {
      const st = await fsp.stat(file);
      if (!st.isFile()) return false;
      return (await sha256File(file)) === spec.sha256;
    } catch (e) {
      return false;
    }
  }

  async function info() {
    const s = support();
    if (!s.supported) return { supported: false, reason: s.reason, version: spec.version, asset: spec.asset };
    const installed = await isTrustedBinary(destFile);
    return {
      supported: true,
      version: spec.version,
      asset: spec.asset,
      url: spec.url,
      size: spec.size,
      sha256: spec.sha256,
      destDir,
      destFile,
      installed,
      verifiedSource: VERIFIED_SOURCE,
    };
  }

  async function install({ onProgress, signal } = {}) {
    const s = support();
    if (!s.supported) return { ok: false, error: s.reason };
    if (!inside(destFile) || !inside(destDir)) {
      return { ok: false, error: tr('Hedef yol izin verilen klasörün dışında') };
    }
    if (signal && signal.aborted) return { ok: false, error: tr('İndirme iptal edildi') };

    if (await isTrustedBinary(destFile)) {
      return { ok: true, path: destFile, sha256: spec.sha256, version: spec.version, at: now() };
    }

    const part = destFile + '.part';
    const ctl = new AbortController();
    let reason = null;
    const abortWith = (msg) => {
      if (reason) return;
      reason = msg;
      ctl.abort();
    };
    // Iptal/zaman asimi, bekleyen bir istek ya da akis okumasini da kesmek icin yaristirilir.
    const abortP = new Promise((_, rej) => {
      ctl.signal.addEventListener('abort', () => rej(new Error(reason || tr('İndirme iptal edildi'))), { once: true });
    });
    abortP.catch(() => {});
    const onExt = () => abortWith(tr('İndirme iptal edildi'));
    if (signal) signal.addEventListener('abort', onExt, { once: true });

    let timer = null;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => abortWith(tr`Zaman aşımı: ${idleSec} sn boyunca veri gelmedi`), idleTimeoutMs);
    };

    let res = null;
    let fh = null;
    let ok = false;
    try {
      arm();

      // Yonlendirmeleri elle takip et; her atlamada adres denetlenir.
      let url = spec.url;
      let hops = 0;
      for (;;) {
        const c = checkUrl(url);
        if (!c.ok) throw new Error(c.error);
        const r = await Promise.race([get(c.url.href, { signal: ctl.signal }), abortP]);
        if (REDIRECT_CODES.has(r.status)) {
          destroyBody(r.body);
          const loc = r.headers && r.headers.location;
          if (!loc) throw new Error(tr`Yönlendirme adresi eksik (HTTP ${r.status})`);
          hops += 1;
          if (hops > MAX_REDIRECTS) throw new Error(tr`Çok fazla yönlendirme (en çok ${MAX_REDIRECTS})`);
          url = new URL(String(loc), c.url).href;
          continue;
        }
        if (r.status !== 200) {
          destroyBody(r.body);
          throw new Error(tr`İndirme başarısız (HTTP ${r.status})`);
        }
        res = r;
        break;
      }

      const cl = res.headers && res.headers['content-length'];
      if (cl !== undefined && Number(cl) !== spec.size) {
        throw new Error(tr`Boyut beklenenden farklı (sunucu: ${cl}, beklenen: ${spec.size})`);
      }

      await fsp.mkdir(destDir, { recursive: true });
      await fsp.rm(part, { force: true });
      fh = await fsp.open(part, 'wx');
      const h = crypto.createHash('sha256');
      const it = res.body[Symbol.asyncIterator]();
      let received = 0;
      arm();
      for (;;) {
        const step = await Promise.race([it.next(), abortP]);
        if (step.done) break;
        const buf = Buffer.isBuffer(step.value) ? step.value : Buffer.from(step.value);
        received += buf.length;
        if (received > spec.size) {
          throw new Error(tr`Boyut sınırı aşıldı (beklenen ${spec.size} bayt), indirme iptal edildi`);
        }
        h.update(buf);
        await fh.write(buf);
        arm();
        if (typeof onProgress === 'function') onProgress({ received, total: spec.size });
      }
      await fh.close();
      fh = null;

      const digest = h.digest('hex');
      if (received !== spec.size || digest !== spec.sha256) {
        throw new Error(tr('Doğrulama başarısız: boyut veya SHA-256 beklenenle uyuşmuyor'));
      }
      await fsp.rename(part, destFile);
      ok = true;
      return { ok: true, path: destFile, sha256: digest, version: spec.version, at: now() };
    } catch (e) {
      return { ok: false, error: reason || friendlyNetError(e) };
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExt);
      if (res) destroyBody(res.body);
      if (fh) await fh.close().catch(() => {});
      if (!ok) await fsp.rm(part, { force: true }).catch(() => {});
    }
  }

  return { info, install, isTrustedBinary, destDir, destFile };
}

module.exports = { CLOUDFLARED, createInstaller, checkUrl, MAX_REDIRECTS, IDLE_TIMEOUT_MS };
