'use strict';
// Çalıştır: node --test test/theme-ghetto-riders.test.js
// ghetto teması motorları ('monster-riders'): kare animasyonu, program ve insanlarla çakışmama güvencesi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../src/ui/themes/theme-monsters');
const F = require('../src/ui/themes/theme-ghetto-figures');
const { sahteCtx, sahteOrtam } = require('./ghetto-helper');

const ID = 'monster-riders';
const HEX = /^#[0-9a-f]{6}$/;
const imza = (rec) => rec.map((r) => [r.x, r.y, r.w, r.h, r.c, r.a].join()).join(';');
const kosuDenetle = (s, ad) => {
  for (const yon of [s.sag, s.sol]) {
    assert.ok(yon.length > 0, ad + ' boş');
    for (const [x, y, w, c] of yon) { assert.ok(x >= 0 && y >= 0 && w > 0 && x + w <= s.w && y < s.h, ad + ' kare dışı'); assert.match(c, HEX); }
  }
};

test('katman: yalnız ghetto; sahne bölgesinde, tam opak', () => {
  assert.deepEqual(M.layerIdsFor('ghetto'), [ID, 'monster-street']);
  for (const t of ['col', 'galaksi', 'ultima', 'gece', 'miami', 'ortadunya']) assert.equal(M.layerIdsFor(t).includes(ID), false);
  assert.equal(M.SPEC[ID].zone, 'sahne');
  assert.equal(M.SPEC[ID].stillOpacity, 1);
});

test('üç ekip: sürücü + artçı, farklı motor boyası, kask ve kıyafet; kareler sınır içinde', () => {
  assert.equal(F.EKIP.length, 3);
  assert.equal(new Set(F.EKIP.map((e) => e.boya)).size, 3);
  for (const k of ['surucu', 'artci']) for (const o of ['kask', 'ust']) assert.equal(new Set(F.EKIP.map((e) => e[k][o])).size, 3, k + ' ' + o);
  F.EKIP_KARE.forEach((e, n) => {
    kosuDenetle(e.govde, 'motor ' + n);
    assert.equal(e.kisi.length, 4);
    e.kisi.forEach((k) => kosuDenetle(k, 'binici ' + n));
    assert.equal(new Set(e.kisi.map((k) => JSON.stringify(k.sag))).size, 4, 'binici kareleri aynı');
  });
});

test('telli jant: 6 farklı dönüş karesi; sola giden kare aynadır', () => {
  assert.equal(new Set(F.TEKER.map((k) => JSON.stringify(k.sag))).size, 6);
  F.TEKER.forEach((k) => kosuDenetle(k, 'teker'));
  for (const s of [...F.TEKER, F.EKIP_KARE[0].govde]) {
    const ayna = s.sag.map(([x, y, w, c]) => [s.w - x - w, y, w, c].join()).sort();
    assert.deepEqual(s.sol.map((r) => r.join()).sort(), ayna);
  }
});

test('sürüş kare kare: 1 sn içinde tekerlek ve gövde kareleri değişir (kayan tek resim değil)', () => {
  const kareler = new Set();
  for (let yol = 0; yol < 56; yol += 1.9) { const c = sahteCtx(); F.motorCizAt(c, 0, 100, 1, yol, 0, false); kareler.add(imza(c.rec)); }
  assert.ok(kareler.size >= 12, 'az kare: ' + kareler.size);
});

test('program: tekrarlanabilir, aynı anda en çok bir motor, iki yön, üç ekip, seyrek', () => {
  assert.deepEqual(F.motorProgrami(20261222), F.MOTORLAR);
  assert.ok(F.MOTORLAR.length >= 20);
  assert.equal(new Set(F.MOTORLAR.map((p) => p.yon)).size, 2);
  assert.equal(new Set(F.MOTORLAR.map((p) => p.kit)).size, 3);
  F.MOTORLAR.forEach((p, i) => {
    assert.ok(p.son <= F.DONGU_S);
    if (i) assert.ok(p.bas - F.MOTORLAR[i - 1].son >= 14, 'iki geçiş arası 14 sn altında');
  });
});

test('her geçiş sahnenin dışında başlar ve dışında biter', () => {
  for (const p of F.MOTORLAR) for (const t of [p.bas + 1e-6, p.son - 1e-6]) {
    const m = F.motorAnlik(t);
    assert.equal(m.p, p);
    assert.ok(m.x + m.w <= 0 || m.x >= F.SAHNE_W, `ekran içinde: ${m.x}`);
  }
});

test('ÇAKIŞMA YOK: yol ve sokak şeritleri dikeyde ayrık; hiçbir ölçekte tuval kutuları kesişmez', () => {
  assert.ok(F.SOKAK_ALT <= F.YOL_UST);
  for (const [vw, vh] of [[1400, 850], [1384, 811], [900, 700], [1920, 1080], [2560, 1440], [3840, 2160], [5120, 2880]]) {
    const s = M.cssRect(M.SPEC['monster-street'], vw, vh, 60), y = M.cssRect(M.SPEC[ID], vw, vh, 60);
    assert.ok(s.top + s.h <= y.top, `${vw}x${vh} şeritler üst üste`);
    assert.equal(s.px, y.px);
  }
});

test('ÇAKIŞMA YOK: tüm program boyunca (30 dk, 0,1 sn adım) motor kutusu hiçbir insan kutusuna değmez', () => {
  const kesisir = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const sabit = F.SABIT.map((s) => ({ x: s.x - F.KISI_W / 2, y: F.SOKAK_Y - F.KISI_H, w: F.KISI_W, h: F.KISI_H }));
  let gorulen = 0;
  for (let t = 0; t < F.DONGU_S; t += 0.1) {
    const m = F.motorAnlik(t); if (!m) continue;
    gorulen++;
    for (const y of [...F.yayaAnlik(t), ...sabit]) assert.ok(!kesisir(m, y), `t=${t.toFixed(1)}`);
  }
  assert.ok(gorulen > 1000);
});

test('çizim gerçekten kendi şeridinde kalır: her piksel tuval içinde (tüm ekipler, iki yön)', () => {
  const h = F.YOL_ALT - F.YOL_UST;
  for (const kit of [0, 1, 2]) for (const yon of [1, -1]) for (let yol = 0; yol < 60; yol += 7) {
    const c = sahteCtx(); F.motorCizAt(c, kit, 300, yon, yol, 0, false);
    for (const r of c.rec) assert.ok(r.y >= 0 && r.y + r.h <= h, `dikey taşma ${JSON.stringify(r)}`);
  }
});

test('tekerlek yere basar: tekerlek tabanı YOL_Y satırında', () => {
  const c = sahteCtx(); F.motorCizAt(c, 0, 300, 1, 0, 0, false);
  const dolu = c.rec.filter((r) => r.a === 1 && r.x > 300 && r.x < 346);
  assert.equal(Math.max(...dolu.map((r) => r.y + r.h)) + F.YOL_UST, F.YOL_Y);
});

test('hareket azaltma ve düşük grafik: kare istenmez, motor sabit; normale dönünce döngü başlar', () => {
  const a = sahteCtx(), b = sahteCtx();
  M.SPEC[ID].still(a, 960, 43, 3); M.SPEC[ID].still(b, 960, 43, 77);
  assert.ok(a.rec.length > 0); assert.equal(imza(a.rec), imza(b.rec));
  for (const o of [{ reduced: true }, { low: true }]) {
    const E = sahteOrtam(o), ctl = M.createMonsters(E.env);
    ctl.sync('ghetto');
    assert.equal(E.pending.size, 0);
    assert.ok(E.body.children[0].ctx.rec.length > 0);
    E.env.lowGfx = () => false; E.env.reduced = () => false;
    ctl.relayout();
    assert.equal(E.pending.size, 2);
  }
});

test('yaşam döngüsü: kayıt, duraklatma, gizli belge ve temizlik', () => {
  const E = sahteOrtam(), ctl = M.createMonsters(E.env);
  ctl.sync('ghetto');
  assert.deepEqual(ctl.ids(), [ID, 'monster-street']);
  for (const c of E.body.children) { assert.equal(c.style.pointerEvents, 'none'); assert.equal(c.style.zIndex, '0'); assert.equal(c.style.opacity, '1'); }
  E.regs.get(ID).api.setPaused(true); assert.equal(E.pending.size, 1);
  E.regs.get(ID).api.setPaused(false); assert.equal(E.pending.size, 2);
  ctl.sync('gece');
  assert.equal(E.regs.size, 0); assert.equal(E.body.children.length, 0); assert.equal(E.pending.size, 0);
  const G = sahteOrtam(); G.env.doc.hidden = true; M.createMonsters(G.env).sync('ghetto'); assert.equal(G.pending.size, 0);
});

test('kaynak: marka adı, dış rastgelelik ve innerHTML yok', () => {
  for (const f of ['src/ui/themes/theme-monsters.js', 'src/ui/themes/theme-ghetto-figures.js', 'tools/pixel-themes/ghetto.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), k = src.toLowerCase();
    for (const w of ['honda', 'yamaha', 'suzuki', 'kawasaki', 'vespa', 'harley', 'ducati', '125cc']) assert.equal(k.includes(w), false, f + ': ' + w);
    assert.equal(/Math\.random|innerHTML/.test(src), false, f);
  }
});
