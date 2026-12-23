'use strict';
// Çalıştır: node --test test/skins-knight.test.js  (proje klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const DS = require('../src/shared/skins-knight.js');

const KNIGHT = DS.knight;
const ALLOWED_PAL = new Set(['H', 'h', 'V', 'P', 'p', 'T', 'G', 'L', 'l', 'F', 'W', 'w']);
const ALLOWED_ACC = new Set([
  'crown', 'wizard', 'pirate', 'cowboy', 'tophat', 'party', 'chef', 'viking', 'halo', 'flower',
  'headband', 'antenna', 'bucket', 'cone', 'beanie', 'sombrero', 'bow', 'shades', 'mask', 'bubble',
  'goggles', 'horns', 'santa', 'wings', 'scarf', 'cape',
]);
const HEX = /^#[0-9a-fA-F]{6}$/;

// WCAG göreli parlaklık
function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test('30 şövalye kaydı var', () => {
  assert.equal(Array.isArray(KNIGHT), true);
  assert.equal(KNIGHT.length, 30);
  assert.ok(DS.knight === KNIGHT);
});

test('id benzersiz ve ASCII kebab-case', () => {
  const ids = KNIGHT.map((s) => s.id);
  assert.equal(new Set(ids).size, 30, 'id tekrarı var');
  for (const id of ids) assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/, 'geçersiz id: ' + id);
});

test('level = indeks + 1 ve 1. kayıt klasik', () => {
  KNIGHT.forEach((s, i) => assert.equal(s.level, i + 1, s.id));
  assert.equal(KNIGHT[0].id, 'klasik');
});

test('klasik kaydın pal değeri boş', () => {
  assert.deepEqual(KNIGHT[0].pal, {});
  assert.equal(KNIGHT[0].acc, null);
});

test('her kayıtta ad ve tek satır açıklama var', () => {
  for (const s of KNIGHT) {
    assert.equal(typeof s.name, 'string', s.id);
    assert.ok(s.name.trim().length > 0, s.id);
    assert.equal(typeof s.desc, 'string', s.id);
    assert.ok(s.desc.trim().length > 0, s.id);
    assert.ok(!/[\r\n]/.test(s.desc), 'açıklama tek satır olmalı: ' + s.id);
  }
});

test('acc değeri null ya da izinli aksesuar', () => {
  for (const s of KNIGHT) {
    if (s.acc === null) continue;
    assert.ok(ALLOWED_ACC.has(s.acc), s.id + ' -> ' + s.acc);
  }
});

test('pal anahtarları yalnız izinli harfler, renkler #rrggbb', () => {
  for (const s of KNIGHT) {
    for (const [k, v] of Object.entries(s.pal)) {
      assert.ok(ALLOWED_PAL.has(k), s.id + ' bilinmeyen pal anahtarı: ' + k);
      assert.match(v, HEX, s.id + ' pal.' + k);
    }
  }
});

test('accPal anahtarları yalnız a-d, renkler #rrggbb', () => {
  for (const s of KNIGHT) {
    for (const [k, v] of Object.entries(s.accPal || {})) {
      assert.ok(['a', 'b', 'c', 'd'].includes(k), s.id + ' bilinmeyen accPal anahtarı: ' + k);
      assert.match(v, HEX, s.id + ' accPal.' + k);
    }
  }
});

test('okunabilirlik: siper koyu, miğfer ile tabard ayrışır', () => {
  // Varsayılan renkler (mascots.js knightPal) — pal'da yoksa bunlar geçerlidir.
  const DEF = { H: '#bec3cd', V: '#19161e', T: '#3c5caf' };
  for (const s of KNIGHT) {
    const p = Object.assign({}, DEF, s.pal);
    assert.ok(lum(p.V) < 0.12, s.id + ' siper koyu olmalı (V=' + p.V + ')');
    assert.ok(ratio(p.H, p.T) >= 1.5, s.id + ' miğfer/tabard ayrışmıyor (' + p.H + ' / ' + p.T + ')');
  }
});
