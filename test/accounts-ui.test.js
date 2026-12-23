'use strict';
// Çalıştır: node --test test/accounts-ui.test.js  (DOM yok; gerçek CLI'a hiç spawn yapılmaz)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const U = require('../src/shared/auth-utils');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('a) helperPlan: kurulu+giriş tamam -> pop-up yok', () => {
  const p = U.helperPlan({
    detect: { claude: true, gemini: true, gpt: true },
    status: { claude: 'in', gemini: 'unknown', gpt: 'in' },
  });
  assert.equal(p.show, false);
  assert.deepEqual(p.missing, []);
  assert.deepEqual(p.needLogin, []);
});

test('a) helperPlan: eksik CLI -> gösterilir, yalnız eksik listelenir', () => {
  const p = U.helperPlan({
    detect: { claude: true, gemini: true, gpt: false },
    status: { claude: 'in', gemini: 'unknown' },
  });
  assert.equal(p.show, true);
  assert.deepEqual(p.missing, ['gpt']);
  assert.deepEqual(p.needLogin, []);
});

test('a) helperPlan: kurulu ama giriş yok (out) -> needLogin', () => {
  const p = U.helperPlan({
    detect: { claude: true, gemini: true, gpt: true },
    status: { claude: 'out', gemini: 'unknown', gpt: 'in' },
  });
  assert.equal(p.show, true);
  assert.deepEqual(p.missing, []);
  assert.deepEqual(p.needLogin, ['claude']);
});

test('a) helperPlan: gemini unknown tek başına uyarı üretmez', () => {
  const p = U.helperPlan({
    detect: { claude: true, gemini: true, gpt: true },
    status: { gemini: 'unknown' },
  });
  assert.equal(p.show, false);
});

test('a) helperPlan: dismissed -> hiçbir zaman gösterilmez', () => {
  const p = U.helperPlan({
    detect: { claude: false, gemini: false, gpt: false },
    status: {},
    dismissed: true,
  });
  assert.equal(p.show, false);
  assert.deepEqual(p.missing, ['claude', 'gemini', 'gpt']);
});

test('b) DC_FAKE_AUTH akışı: rozetler ve primary', () => {
  const fake = U.fakeFromEnv('claude=in,gemini=unknown,gpt=out');
  assert.deepEqual(fake, { claude: 'in', gemini: 'unknown', gpt: 'out' });
  const views = U.PROVIDERS.map((p) => U.viewOf(p.id, { state: fake[p.id] }));
  const by = Object.fromEntries(views.map((v) => [v.id, v]));
  assert.equal(by.claude.badge, 'giriş yapıldı');
  assert.equal(by.claude.primary, false);
  assert.equal(by.claude.canLogout, true);
  assert.equal(by.gemini.badge, 'bilinmiyor');
  assert.equal(by.gemini.primary, false);
  assert.equal(by.gemini.canLogout, true);
  assert.equal(by.gpt.badge, 'giriş yok');
  assert.equal(by.gpt.primary, true);
  assert.equal(by.gpt.canLogout, false);
});

test('b) fakeFromEnv geçersiz çiftleri atlar', () => {
  assert.deepEqual(U.fakeFromEnv('claude=bozuk,xyz=in,gpt=out,=in'), { gpt: 'out' });
  assert.deepEqual(U.fakeFromEnv(undefined), {});
});

test('b) viewOf e-postayı varsayılan olarak maskeler', () => {
  const v = U.viewOf('claude', { state: 'in', email: 'ornek@example.com' });
  assert.equal(v.email, 'o***@example.com');
  assert.ok(!JSON.stringify(v).includes('ornek@'));
});

test('c) accounts-ui.js ve main.js: innerHTML yok', () => {
  for (const f of ['src/ui/settings/accounts-ui.js', 'src/main/main.js', 'src/main/preload.js']) {
    assert.ok(!read(f).includes('innerHTML'), f + ' innerHTML içermemeli');
    assert.ok(!read(f).includes('insertAdjacentHTML'), f + ' insertAdjacentHTML içermemeli');
  }
});

test('c) accounts-ui.js: login/logout komutu kurmaz, window.confirm kullanmaz', () => {
  const src = read('src/ui/settings/accounts-ui.js');
  assert.ok(!/['"](login|logout)['"]\s*\]/.test(src), 'komut dizisi kurulmamalı');
  assert.ok(!src.includes('window.confirm('), 'tarayıcı confirm yerine uygulama içi onay');
});

test('c) main.js: login/logout komutu yalnız auth-utils whitelist üzerinden', () => {
  const src = read('src/main/main.js');
  assert.ok(src.includes("require('./auth-main')"), 'auth-main bağlanmalı');
  assert.ok(!/\[\s*'auth'\s*,\s*'(login|logout)'/.test(src), 'auth login/logout dizisi main.js içinde elle yazılmamalı');
  assert.ok(!/\[\s*'(login|logout)'\s*\]/.test(src), 'login/logout dizisi elle yazılmamalı');
  assert.ok(src.includes('confirmed !== true'), 'çıkış için onay kontrolü');
});

test('c) preload.js: auth köprüsü parola/token alanı taşımaz', () => {
  const src = read('src/main/preload.js');
  const block = src.slice(src.indexOf('auth: {'), src.indexOf('auth: {') + 700);
  assert.ok(block.length > 100, 'auth köprüsü bulunmalı');
  assert.ok(!/password|token|secret|apiKey/i.test(block), 'auth köprüsünde hassas alan olmamalı');
});
