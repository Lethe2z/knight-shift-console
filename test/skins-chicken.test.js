'use strict';
// Çalıştır: node --test test/skins-chicken.test.js   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const { chicken } = require('../src/shared/skins-chicken');

const ACC_IDS = new Set([
  'crown', 'wizard', 'pirate', 'cowboy', 'tophat', 'party', 'chef', 'viking', 'halo', 'flower',
  'headband', 'antenna', 'bucket', 'cone', 'beanie', 'sombrero', 'bow', 'shades', 'mask', 'bubble',
  'goggles', 'horns', 'santa', 'wings', 'scarf', 'cape',
]);
const PAL_KEYS = new Set(['R', 'W', 'w', 'E', 'Y']);
const HEX = /^#[0-9a-fA-F]{6}$/;

test('tavuk skin listesi tam 30 kayıt', () => {
  assert.equal(Array.isArray(chicken), true);
  assert.equal(chicken.length, 30);
});

test('id\'ler benzersiz ASCII kebab-case', () => {
  const ids = chicken.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/, id);
});

test('level = indeks + 1 (1..30) ve sıralı', () => {
  chicken.forEach((s, i) => assert.equal(s.level, i + 1, s.id));
});

test('ilk skin "klasik" ve varsayılan', () => {
  assert.equal(chicken[0].id, 'klasik');
  assert.equal(chicken[0].level, 1);
});

test('her kayıtta isim ve tek cümlelik açıklama var', () => {
  for (const s of chicken) {
    assert.equal(typeof s.name, 'string', s.id);
    assert.ok(s.name.trim().length > 0, s.id);
    assert.equal(typeof s.desc, 'string', s.id);
    assert.ok(s.desc.trim().length > 0, s.id);
    assert.ok(!/[\r\n]/.test(s.desc), `${s.id}: açıklama tek satır olmalı`);
    assert.equal((s.desc.match(/[.!?](\s|$)/g) || []).length <= 1, true, `${s.id}: tek cümle olmalı`);
  }
});

test('acc: null veya izinli aksesuar kimliği', () => {
  for (const s of chicken) {
    if (s.acc === null) continue;
    assert.ok(ACC_IDS.has(s.acc), `${s.id}: bilinmeyen aksesuar ${s.acc}`);
  }
});

test('accPal: yalnızca a,b,c,d anahtarları ve hex renkler', () => {
  for (const s of chicken) {
    assert.equal(typeof s.accPal, 'object', s.id);
    for (const [k, v] of Object.entries(s.accPal)) {
      assert.ok(['a', 'b', 'c', 'd'].includes(k), `${s.id}: accPal anahtarı ${k}`);
      assert.match(v, HEX, `${s.id}: accPal.${k} hex değil (${v})`);
    }
  }
});

test('pal: yalnızca izinli anahtarlar ve hex renkler', () => {
  for (const s of chicken) {
    assert.equal(typeof s.pal, 'object', s.id);
    for (const [k, v] of Object.entries(s.pal)) {
      assert.ok(PAL_KEYS.has(k), `${s.id}: izinsiz pal anahtarı ${k}`);
      assert.match(v, HEX, `${s.id}: pal.${k} hex değil (${v})`);
    }
  }
});

test('göz (E) hiçbir skinde açık renge boyanmaz', () => {
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };
  for (const s of chicken) {
    if (s.pal.E !== undefined) assert.ok(lum(s.pal.E) < 80, `${s.id}: göz koyu olmalı`);
  }
});

test('gövde (W) ile gölge (w) ayrışıyor', () => {
  for (const s of chicken) {
    const W = s.pal.W, w = s.pal.w;
    if (W !== undefined && w !== undefined) assert.notEqual(W.toLowerCase(), w.toLowerCase(), s.id);
  }
});

test('ibik (R) ve gaga (Y) gövdeden farklı', () => {
  for (const s of chicken) {
    const W = (s.pal.W || '#f2eee4').toLowerCase();
    if (s.pal.R !== undefined) assert.notEqual(s.pal.R.toLowerCase(), W, `${s.id}: ibik gövdeyle aynı`);
    if (s.pal.Y !== undefined) assert.notEqual(s.pal.Y.toLowerCase(), W, `${s.id}: gaga gövdeyle aynı`);
  }
});

test('id ve isimler benzersiz; ad alanları dolu', () => {
  const names = chicken.map((s) => s.name);
  assert.equal(new Set(names).size, names.length);
});
