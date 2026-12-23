'use strict';
// Calistir: node --test test/tunnel-installer.test.js
// Gercek ag cagrisi YOK: tum indirmeler sahte `get` ile yapilir. Gecici dosyalar test/.tmp-tunnel-*/ altinda.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { CLOUDFLARED, createInstaller, checkUrl, MAX_REDIRECTS } = require('../src/main/chat/tunnel-installer');

const TMP_ROOT = __dirname;

function mkTmp() {
  return fs.mkdtempSync(path.join(TMP_ROOT, '.tmp-tunnel-'));
}

function sha(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function fakeSpec(buf, extra = {}) {
  return {
    version: '9.9.9-test',
    asset: 'fake-cloudflared.exe',
    size: buf.length,
    sha256: sha(buf),
    url: 'https://github.com/example/releases/download/t/fake-cloudflared.exe',
    ...extra,
  };
}

// Sahte istemci: her cagrida siradaki yaniti doner. Yanit: {status, headers, chunks, hang}.
function fakeGet(responses) {
  const calls = [];
  const get = async (url, opts = {}) => {
    calls.push(url);
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    async function* body() {
      for (const c of r.chunks || []) yield c;
      if (r.hang) await new Promise(() => {}); // asla bitmez: zaman asimi/iptal testleri icin
    }
    return { status: r.status ?? 200, headers: r.headers || {}, body: body() };
  };
  return { get, calls };
}

function ok200(buf) {
  return { status: 200, headers: { 'content-length': String(buf.length) }, chunks: [buf] };
}

function listParts(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.part'));
  } catch (e) {
    return [];
  }
}

test('CLOUDFLARED sabitleri resmi degerlerle birebir ayni', () => {
  assert.equal(CLOUDFLARED.version, '2026.12.2');
  assert.equal(CLOUDFLARED.asset, 'cloudflared-windows-amd64.exe');
  assert.equal(CLOUDFLARED.size, 56006800);
  assert.equal(CLOUDFLARED.sha256, '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264');
  assert.equal(
    CLOUDFLARED.url,
    'https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe'
  );
});

test('info: win32/x64 destekli, dosya yoksa kurulu degil, ag cagrisi yok', async () => {
  const dir = mkTmp();
  try {
    const { get, calls } = fakeGet([ok200(Buffer.from('x'))]);
    const inst = createInstaller({ baseDir: dir, get, platform: 'win32', arch: 'x64' });
    const i = await inst.info();
    assert.equal(i.supported, true);
    assert.equal(i.version, CLOUDFLARED.version);
    assert.equal(i.size, CLOUDFLARED.size);
    assert.equal(i.sha256, CLOUDFLARED.sha256);
    assert.equal(i.installed, false);
    assert.equal(i.verifiedSource, 'GitHub resmi surum (API ozeti + surum notlari)');
    assert.equal(i.destFile, path.join(dir, 'cloudflared-2026.12.2', CLOUDFLARED.asset));
    assert.equal(calls.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('info/install: desteklenmeyen platform Turkce aciklamayla reddedilir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('abc');
    const { get, calls } = fakeGet([ok200(buf)]);
    for (const [platform, arch] of [['linux', 'x64'], ['win32', 'arm64'], ['darwin', 'arm64']]) {
      const inst = createInstaller({ baseDir: dir, spec: fakeSpec(buf), get, platform, arch });
      const i = await inst.info();
      assert.equal(i.supported, false);
      assert.match(i.reason, /desteklenmiyor/);
      const r = await inst.install();
      assert.equal(r.ok, false);
      assert.match(r.error, /desteklenmiyor/);
    }
    assert.equal(calls.length, 0);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('basarili indirme: dogrulanir, .part yok, ilerleme olayi gelir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('sahte-cloudflared-ikili-dosya-'.repeat(50));
    const spec = fakeSpec(buf);
    const { get, calls } = fakeGet([{ status: 200, headers: { 'content-length': String(buf.length) }, chunks: [buf.subarray(0, 100), buf.subarray(100)] }]);
    const progress = [];
    const inst = createInstaller({ baseDir: dir, spec, get, platform: 'win32', arch: 'x64' });
    const r = await inst.install({ onProgress: (p) => progress.push(p) });
    assert.equal(r.ok, true, r.error);
    assert.equal(r.path, inst.destFile);
    assert.equal(r.sha256, spec.sha256);
    assert.equal(r.version, spec.version);
    assert.deepEqual(fs.readFileSync(inst.destFile), buf);
    assert.equal(fs.existsSync(inst.destFile + '.part'), false);
    assert.deepEqual(listParts(inst.destDir), []);
    assert.equal(calls.length, 1);
    assert.equal(calls[0], spec.url);
    assert.equal(progress.at(-1).received, buf.length);
    assert.equal(progress.at(-1).total, buf.length);
    assert.equal(await inst.isTrustedBinary(inst.destFile), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ozet uyusmazligi: hedef olusmaz, .part silinir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('gercek-icerik');
    const spec = fakeSpec(buf, { sha256: sha(Buffer.from('baska-icerik')) });
    const { get } = fakeGet([ok200(buf)]);
    const inst = createInstaller({ baseDir: dir, spec, get, platform: 'win32', arch: 'x64' });
    const r = await inst.install();
    assert.equal(r.ok, false);
    assert.match(r.error, /Doğrulama/);
    assert.equal(fs.existsSync(inst.destFile), false);
    assert.equal(fs.existsSync(inst.destFile + '.part'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('boyut asimi (Content-Length): derhal reddedilir, dosya yazilmaz', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('kisa');
    const spec = fakeSpec(buf);
    const big = Buffer.alloc(buf.length + 1, 1);
    const { get } = fakeGet([{ status: 200, headers: { 'content-length': String(big.length) }, chunks: [big] }]);
    const inst = createInstaller({ baseDir: dir, spec, get, platform: 'win32', arch: 'x64' });
    const r = await inst.install();
    assert.equal(r.ok, false);
    assert.match(r.error, /Boyut/);
    assert.equal(fs.existsSync(inst.destFile), false);
    assert.equal(fs.existsSync(inst.destFile + '.part'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('boyut asimi (akis): sinir asilinca iptal edilir, .part silinir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('12345678');
    const spec = fakeSpec(buf);
    const { get } = fakeGet([{ status: 200, headers: {}, chunks: [Buffer.from('12345'), Buffer.from('678901')] }]);
    const inst = createInstaller({ baseDir: dir, spec, get, platform: 'win32', arch: 'x64' });
    const r = await inst.install();
    assert.equal(r.ok, false);
    assert.match(r.error, /Boyut sınırı/);
    assert.equal(fs.existsSync(inst.destFile), false);
    assert.deepEqual(listParts(inst.destDir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yonlendirme: izinli host (githubusercontent) takip edilir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('yonlendirilmis-ikili');
    const spec = fakeSpec(buf);
    const { get, calls } = fakeGet([
      { status: 302, headers: { location: 'https://objects.githubusercontent.com/abc/fake' }, chunks: [] },
      ok200(buf),
    ]);
    const inst = createInstaller({ baseDir: dir, spec, get, platform: 'win32', arch: 'x64' });
    const r = await inst.install();
    assert.equal(r.ok, true, r.error);
    assert.equal(calls.length, 2);
    assert.equal(calls[1], 'https://objects.githubusercontent.com/abc/fake');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yonlendirme: izinsiz host reddedilir, ikinci istek hic yapilmaz', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('x');
    const { get, calls } = fakeGet([
      { status: 302, headers: { location: 'https://evil.com/fake.exe' }, chunks: [] },
      ok200(buf),
    ]);
    const inst = createInstaller({ baseDir: dir, spec: fakeSpec(buf), get, platform: 'win32', arch: 'x64' });
    const r = await inst.install();
    assert.equal(r.ok, false);
    assert.match(r.error, /zinli olmayan sunucu: evil\.com/);
    assert.equal(calls.length, 1);
    assert.equal(fs.existsSync(inst.destFile), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yonlendirme: http atlamasi reddedilir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('x');
    const { get, calls } = fakeGet([
      { status: 302, headers: { location: 'http://objects.githubusercontent.com/fake' }, chunks: [] },
      ok200(buf),
    ]);
    const inst = createInstaller({ baseDir: dir, spec: fakeSpec(buf), get, platform: 'win32', arch: 'x64' });
    const r = await inst.install();
    assert.equal(r.ok, false);
    assert.match(r.error, /https/);
    assert.equal(calls.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yonlendirme: 5 atlamayi asan zincir reddedilir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('x');
    const hop = { status: 302, headers: { location: 'https://github.com/a/b' }, chunks: [] };
    const { get, calls } = fakeGet([hop]);
    const inst = createInstaller({ baseDir: dir, spec: fakeSpec(buf), get, platform: 'win32', arch: 'x64' });
    const r = await inst.install();
    assert.equal(r.ok, false);
    assert.match(r.error, /Çok fazla yönlendirme/);
    assert.equal(calls.length, MAX_REDIRECTS + 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('http ve kimlik bilgili adres, ag cagrisi yapilmadan reddedilir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('x');
    for (const url of [
      'http://github.com/cloudflare/x.exe',
      'https://user:pass@github.com/cloudflare/x.exe',
      'https://github.com.evil.com/x.exe',
      'https://github.com:8443/x.exe',
    ]) {
      const { get, calls } = fakeGet([ok200(buf)]);
      const inst = createInstaller({ baseDir: dir, spec: fakeSpec(buf, { url }), get, platform: 'win32', arch: 'x64' });
      const r = await inst.install();
      assert.equal(r.ok, false, url);
      assert.equal(calls.length, 0, url);
    }
    assert.equal(checkUrl('https://objects.githubusercontent.com/a').ok, true);
    assert.equal(checkUrl('http://github.com/a').ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('varsayilan get de http adresini ag olmadan reddeder', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('x');
    const inst = createInstaller({ baseDir: dir, spec: fakeSpec(buf, { url: 'http://127.0.0.1:9/x' }), platform: 'win32', arch: 'x64' });
    const r = await inst.install();
    assert.equal(r.ok, false);
    assert.match(r.error, /https/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yol kacisi: asset dizin disina cikarsa hicbir sey yazilmaz', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('x');
    const { get, calls } = fakeGet([ok200(buf)]);
    const spec = fakeSpec(buf, { asset: path.join('..', '..', 'kacis-test.exe') });
    const inst = createInstaller({ baseDir: dir, spec, get, platform: 'win32', arch: 'x64' });
    const r = await inst.install();
    assert.equal(r.ok, false);
    assert.match(r.error, /izin verilen klasörün dışında/);
    assert.equal(calls.length, 0);
    assert.equal(fs.existsSync(path.join(dir, '..', 'kacis-test.exe')), false);
    assert.equal(fs.existsSync(path.join(dir, '..', '..', 'kacis-test.exe')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('zaman asimi: veri kesilirse iptal edilir, .part silinir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('abcdef');
    const { get } = fakeGet([{ status: 200, headers: {}, chunks: [Buffer.from('abc')], hang: true }]);
    const inst = createInstaller({ baseDir: dir, spec: fakeSpec(buf), get, platform: 'win32', arch: 'x64', idleTimeoutMs: 50 });
    const r = await inst.install();
    assert.equal(r.ok, false);
    assert.match(r.error, /Zaman aşımı/);
    assert.equal(fs.existsSync(inst.destFile), false);
    assert.deepEqual(listParts(inst.destDir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('iptal: AbortSignal indirmeyi keser, .part silinir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('abcdef');
    const { get } = fakeGet([{ status: 200, headers: {}, chunks: [Buffer.from('abc')], hang: true }]);
    const inst = createInstaller({ baseDir: dir, spec: fakeSpec(buf), get, platform: 'win32', arch: 'x64' });
    const ac = new AbortController();
    const p = inst.install({ signal: ac.signal });
    setTimeout(() => ac.abort(), 30);
    const r = await p;
    assert.equal(r.ok, false);
    assert.match(r.error, /iptal/);
    assert.equal(fs.existsSync(inst.destFile), false);
    assert.deepEqual(listParts(inst.destDir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('zaten kurulu: indirmeden ok doner', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('zaten-kurulu');
    const spec = fakeSpec(buf);
    const inst0 = createInstaller({ baseDir: dir, spec, get: null, platform: 'win32', arch: 'x64' });
    fs.mkdirSync(inst0.destDir, { recursive: true });
    fs.writeFileSync(inst0.destFile, buf);
    const boom = async () => {
      throw new Error('ag cagrisi olmamaliydi');
    };
    const inst = createInstaller({ baseDir: dir, spec, get: boom, platform: 'win32', arch: 'x64' });
    const i = await inst.info();
    assert.equal(i.installed, true);
    const r = await inst.install();
    assert.equal(r.ok, true, r.error);
    assert.equal(r.path, inst.destFile);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bozuk mevcut dosya: dogrulanamaz, yenisiyle degistirilir', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('yeni-dogru-icerik');
    const spec = fakeSpec(buf);
    const { get } = fakeGet([ok200(buf)]);
    const inst = createInstaller({ baseDir: dir, spec, get, platform: 'win32', arch: 'x64' });
    fs.mkdirSync(inst.destDir, { recursive: true });
    fs.writeFileSync(inst.destFile, 'bozuk');
    assert.equal(await inst.isTrustedBinary(inst.destFile), false);
    const r = await inst.install();
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(fs.readFileSync(inst.destFile), buf);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('isTrustedBinary: dogru, bozuk ve yok olan dosya', async () => {
  const dir = mkTmp();
  try {
    const buf = Buffer.from('ikili');
    const inst = createInstaller({ baseDir: dir, spec: fakeSpec(buf), platform: 'win32', arch: 'x64' });
    const good = path.join(dir, 'good.exe');
    const bad = path.join(dir, 'bad.exe');
    fs.writeFileSync(good, buf);
    fs.writeFileSync(bad, 'degisik');
    assert.equal(await inst.isTrustedBinary(good), true);
    assert.equal(await inst.isTrustedBinary(bad), false);
    assert.equal(await inst.isTrustedBinary(path.join(dir, 'yok.exe')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('baseDir zorunlu', () => {
  assert.throws(() => createInstaller({}), /baseDir/);
});

test('ag hatalari anlasilir Turkce iletiye cevrilir (friendlyNetError)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/main/chat/tunnel-installer.js'), 'utf8');
  assert.match(src, /function friendlyNetError/);
  assert.match(src, /error: reason \|\| friendlyNetError\(e\)/);
  assert.match(src, /İnternet bağlantısı kurulamadı/);
});
