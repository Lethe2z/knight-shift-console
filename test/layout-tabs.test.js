'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/ui/settings/layout-utils.js');

test('sekme bazlı durdurma: yalnız o sekmede donar, eski kayıtlar geçerli', () => {
  let s = L.setTabMode(L.defaultState(), 'vitrin', 'fx', 'pause');
  assert.equal(L.resolve(s, 'gece', 'vitrin').fx, 'pause');
  assert.equal(L.resolve(s, 'gece', 'console').fx, 'asis');
  assert.equal(L.resolve(s, 'gece').fx, 'asis');
  s = L.setTabMode(s, 'vitrin', 'fx', 'asis');
  assert.deepEqual(s.tabs, {});
});

test('sekme bazlı: geçersiz sekme/katman/mod yok sayılır; gizleme sekmeyle ezilmez', () => {
  const s0 = L.defaultState();
  assert.deepEqual(L.setTabMode(s0, 'yok', 'fx', 'pause'), s0);
  assert.deepEqual(L.setTabMode(s0, 'music', 'yok', 'pause'), s0);
  assert.deepEqual(L.setTabMode(s0, 'music', 'fx', 'hide'), s0);
  let s = L.setMode(L.defaultState(), 't', 'fx', 'hide');
  s = L.setTabMode(s, 'music', 'fx', 'pause');
  assert.equal(L.resolve(s, 't', 'music').fx, 'hide');
});

test('eski durum (tabs alanı yok) sanitize ile açılır; reset sekmeleri de temizler', () => {
  const old = { v: 1, scope: 'global', global: { fx: 'pause' }, themes: {} };
  const s = L.sanitize(old);
  assert.deepEqual(s.tabs, {});
  assert.equal(L.resolve(s, '', 'music').fx, 'pause');
  const t = L.reset(L.setTabMode(s, 'profil', 'dance', 'pause'), '');
  assert.deepEqual(t.tabs, {});
});

test('göz düğmeleri kaldırıldı: layout-edit.js ekrana göz/düzen modu eklemez', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/settings/layout-edit.js'), 'utf8');
  assert.ok(!/👁|🙈|dc-layout-eye|layoutEditBtn|Düzeni düzenle/.test(src));
  assert.ok(/Animasyonları durdur/.test(src));
  assert.ok(!/\.innerHTML\s*=/.test(src));
});
