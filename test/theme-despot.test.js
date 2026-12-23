'use strict';
// Despot teması: labirent sahnesi, hareketli figürler ve arayüz katmanı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('../src/ui/themes/theme-despot-figures');
const M = require('../src/ui/themes/theme-monsters');
const { sahteCtx } = require('./ghetto-helper');
const oku = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const D = M.DESPOT_SAHNE;

test('CSS ile figür katmanı aynı ölçek ve kaymayı kullanır', () => {
  const css = oku('src/ui/themes/theme-despot.css'), k = ':root[data-theme="despot"] body::before';
  assert.ok(css.includes(`50% calc(100% + ${D.kay(3, 900)}px) / 1920px 1080px`));
  assert.ok(css.includes(`@media (max-height: 760px) {\n  ${k} { background-position-y: calc(100% + ${D.kay(3, 760)}px); }`));
  for (const [o, w, h, mw, mh] of [[4, 2560, 1440, 1921, 1081], [6, 3840, 2160, 2561, 1441]]) {
    assert.ok(css.includes(`@media (min-width: ${mw}px), (min-height: ${mh}px) {\n  ${k} { background-size: ${w}px ${h}px; background-position-y: calc(100% + ${D.kay(o, 1200)}px); }`), 'ölçek ' + o);
    assert.equal(D.olcek(mw, 800), o); assert.equal(D.olcek(800, mh), o); assert.notEqual(D.olcek(mw - 1, 800), o);
  }
});

test('hareketli figürler katman kutusundan taşmaz, geçersiz renk basmaz', () => {
  for (const [ad, ciz, h] of [['duvar', F.duvarCiz, F.DUVAR_ALT - F.DUVAR_UST], ['kos', F.kosCiz, F.KOS_ALT - F.KOS_UST]]) {
    let n = 0;
    for (let t = 0; t < 154; t += 0.21) {
      const c = sahteCtx(); ciz(c, t);
      for (const r of c.rec) { n++; if (r.y < 0 || r.y + r.h > h || !/^#[0-9a-f]{6}$/.test(r.c)) assert.fail(`${ad} t=${t} ${JSON.stringify(r)}`); }
    }
    assert.ok(n > 0, ad);
  }
});

test('yönetici göz kırpar ve güler, lahana ısırır; dinlenme karesi sahnenin kendisidir', () => {
  const say = (f, tur) => { const s = new Set(); for (let t = 0; t < tur; t += 0.03) s.add(f(t)); return [...s].sort(); };
  assert.deepEqual(say(F.yuzKare, F.YUZ_TUR), [0, 1, 2]);
  assert.deepEqual(say(F.lahanaKare, F.ISIR_TUR), [0, 1, 2, 3]);
  const c = sahteCtx(); F.duvarCiz(c, 0);
  assert.equal(c.rec.length, 0, 'dururken fazladan çizim yok');
});

test('kaçış turu: ekrana girer, çıkar, sonra boşluk olur; durgun halde sabit görünür', () => {
  assert.equal(F.kosU(F.KOS_SURE + 1), -1);
  const c = sahteCtx(); F.kosCiz(c, F.KOS_SURE + 1); assert.equal(c.rec.length, 0);
  const d = sahteCtx(); F.kosCiz(d, 0, true); assert.ok(d.rec.length > 0 && d.rec.every((r) => r.x >= 0 && r.x + r.w <= F.SAHNE_W));
});

test('müzik: kullanıcının verdiği albüm listesi', () => {
  assert.match(require('../src/ui/music/music-defaults').THEME_LINKS.despot, /list=OLAK5uy_lCsCr7Fa11EAfXbi-YYiuKz3_K8ZM8Yas$/);
});

// Panel zemini: en açık sahne pikseli (#fff6e6) üstünde %75 koyu yüzey = en kötü durum
require('./pixel-theme-helper')('despot', { panel: '#544d56', metinler: ['#fff0e6', '#d9cfe0'], birincil: ['#f0788a', '#220a16'] });
