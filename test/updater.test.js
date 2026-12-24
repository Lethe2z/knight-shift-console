'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createUpdater, parseRelease, isNewer, ASSET_NAME, ASSET_PREFIX } = require('../src/main/updater');

const release = (extra, asset) => ({
  tag_name: 'v2.0.0',
  assets: [{ name: ASSET_NAME, digest: 'sha256:' + 'a'.repeat(64), browser_download_url: ASSET_PREFIX + 'v2.0.0/' + ASSET_NAME, size: 10, ...asset }],
  ...extra,
});

test('sürüm karşılaştırma sayısaldır; bozuk sürüm yeni sayılmaz', () => {
  assert.equal(isNewer('1.10.0', '1.9.9'), true);
  assert.equal(isNewer('v1.1.0', '1.1.0'), false);
  assert.equal(isNewer('1.0.9', '1.1.0'), false);
  assert.equal(isNewer('2.0.0-beta', '1.0.0'), false);
});

test('özetsiz, adı farklı ya da başka adresteki paket kabul edilmez', () => {
  assert.equal(parseRelease(release()).version, '2.0.0');
  assert.equal(parseRelease(release({}, { digest: null })), null);
  assert.equal(parseRelease(release({}, { name: 'x.zip' })), null);
  assert.equal(parseRelease(release({}, { browser_download_url: 'https://example.com/' + ASSET_NAME })), null);
  assert.equal(parseRelease(null), null);
});

function updater(over) {
  const calls = { opened: [], quit: 0, progress: [] };
  const u = createUpdater({
    fetch: async (url) => (url.includes('api.github.com')
      ? { ok: true, json: async () => release() }
      : new Response('bozuk')),
    currentVersion: '1.0.0', installDir: null, openExternal: async (url) => calls.opened.push(url), quit: () => { calls.quit++; }, onProgress: (p) => calls.progress.push(p), ...over,
  });
  return { u, calls };
}

test('denetim yalnız yeni sürümü bildirir; denetlenmeden kurulum başlamaz', async () => {
  assert.deepEqual(await updater().u.check(), { version: '2.0.0' });
  assert.equal(await updater({ currentVersion: '2.0.0' }).u.check(), null);
  assert.deepEqual(await updater().u.install(), { ok: false });
});

test('kaynaktan çalışırken sürüm sayfası açılır', async () => {
  const { u, calls } = updater();
  await u.check();
  assert.deepEqual(await u.install(), { ok: true, page: true });
  assert.match(calls.opened[0], /^https:\/\/github\.com\/.+\/releases\/latest$/);
});

test('özeti tutmayan indirme kurulmaz ve program kapanmaz', async () => {
  const { u, calls } = updater({ installDir: __dirname });
  await u.check();
  assert.deepEqual(await u.install(), { ok: false, error: 'SHA-256' });
  assert.equal(calls.quit, 0);
  assert.deepEqual(calls.progress, [50], 'indirme yüzdesi bildirilir');
});
