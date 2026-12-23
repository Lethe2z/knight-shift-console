'use strict';
// Çalıştır: node --test test/theme-scenes.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../tools/pixel-themes/build-scenes');

const themes = fs.readFileSync(path.join(__dirname, '..', 'src/ui/themes/themes.js'), 'utf8');

test('her sahne 640x360, belirlenimci, dolu ve temaya ait', () => {
  for (const [id, m] of S.moduller()) {
    assert.ok(themes.includes("id: '" + id + "'"), id + ': themes.js listesinde yok');
    const t = m.sahne();
    assert.equal(t.w, 640, id); assert.equal(t.h, 360, id);
    assert.ok(t.d.every(Boolean), id + ': boş (saydam) piksel var');
    assert.ok(t.png().equals(m.sahne().png()), id + ': her üretimde aynı olmalı');
    assert.ok(new Set(t.d).size >= 12, id + ': en az 12 renk');
    assert.match(m.zemin, /^#[0-9a-f]{6}$/i, id);
    assert.match(m.perde, /^\d+, \d+, \d+$/, id);
    assert.equal(m.yol.length, 3, id);
  }
});

test('sahneler birbirinin yeniden boyanmışı değil', () => {
  // Renkten bağımsız yapı: yatay komşusundan farklı piksellerin haritası
  const izler = S.moduller().map(([id, m]) => { const t = m.sahne(); return [id, t.d.map((c, i) => (i % t.w && c !== t.d[i - 1] ? 1 : 0))]; });
  for (let a = 0; a < izler.length; a++) for (let b = a + 1; b < izler.length; b++) {
    let ortak = 0, birlesim = 0;
    for (let i = 0; i < izler[a][1].length; i++) { const x = izler[a][1][i], y = izler[b][1][i]; ortak += x & y; birlesim += x | y; }
    assert.ok(ortak / birlesim < 0.6, izler[a][0] + ' ~ ' + izler[b][0]);
  }
});

test('theme-scenes.css güncel (üretici yeniden çalıştırılmalı)', () => {
  assert.equal(fs.readFileSync(S.HEDEF, 'utf8').replace(/\r\n/g, '\n'), S.uret());
});
