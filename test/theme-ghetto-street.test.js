'use strict';
// Çalıştır: node --test test/theme-ghetto-street.test.js
// ghetto teması: üst sokaktaki insanlar ('monster-street') ve yamaç sahnesi (tools/pixel-themes/ghetto.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../src/ui/themes/theme-monsters');
const F = require('../src/ui/themes/theme-ghetto-figures');
const G = require('../tools/pixel-themes/ghetto');
const { sahteCtx, sahteOrtam } = require('./ghetto-helper');

const ID = 'monster-street';
const HEX = /^#[0-9a-f]{6}$/;
const oku = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const altSatir = (s) => Math.max(...s.sag.map((r) => r[1]));

test('yürüyüş: 4 kişi x 8 farklı kare; ayak zeminde, renkler geçerli', () => {
  assert.equal(F.YURUYEN.length, 4);
  F.YURUYEN_KARE.forEach((k, n) => {
    assert.equal(k.length, 8);
    assert.equal(new Set(k.map((s) => JSON.stringify(s.sag))).size, 8, F.YURUYEN[n].ad + ': kareler aynı');
    for (const s of k) { assert.equal(altSatir(s), F.KISI_H - 1, 'ayak zeminde değil'); for (const r of s.sag) { assert.ok(r[0] >= 0 && r[0] + r[2] <= s.w); assert.match(r[3], HEX); } }
  });
});

test('ayak kaymaz: kare, yürünen yola bağlıdır (20 px = 8 kare)', () => {
  const p = F.YAYALAR[0].find((q) => q.yon > 0);
  for (let yol = 0; yol < 60; yol += 2.5) { const y = F.yayaAnlik(p.bas + (yol + 0.01) / p.hiz).find((q) => q.p === p); assert.equal(y.kare, Math.floor((yol + 0.01) / 2.5) % 8); }
});

test('ateş başı ve sohbet: her duran figürün en az 3 ayrı karesi var; ayak zeminde; figürler birbirine binmez', () => {
  assert.equal(F.SABIT.length, 5);
  for (const s of F.SABIT) { assert.ok(new Set(s.k.map((k) => JSON.stringify(k.sag))).size >= 3, s.ad); for (const k of s.k) assert.equal(altSatir(k), F.KISI_H - 1, s.ad); }
  const xs = F.SABIT.map((s) => s.x).sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 17, `duranlar iç içe: ${xs[i - 1]} ${xs[i]}`);
});

test('ÇAKIŞMA YOK (aynı şerit): tüm program boyunca yayalar birbirine ve duranlara değmez', () => {
  // duran figürlerin gerçek yatay kapsamı
  const duran = F.SABIT.map((s) => {
    const kk = s.k.flatMap((k) => (s.yon > 0 ? k.sag : k.sol)), x0 = s.x - (s.yon > 0 ? 12 : F.KISI_W - 13);
    return [x0 + Math.min(...kk.map((r) => r[0])), x0 + Math.max(...kk.map((r) => r[0] + r[2]))];
  });
  duran.push([F.VARIL_X - 7, F.VARIL_X + 8]);
  for (const b of F.BOLGELER) for (const [a, c] of duran) assert.ok(c <= b.a || a >= b.b, `duran figür yürüme bölgesinde: ${a}-${c}`);
  let enCok = 0;
  for (let t = 0; t < F.DONGU_S; t += 0.1) {
    const l = F.yayaAnlik(t); enCok = Math.max(enCok, l.length);
    assert.equal(new Set(l.map((y) => y.p.bolge)).size, l.length, `aynı bölgede iki yaya t=${t}`);
  }
  assert.equal(enCok, 2);
  assert.ok(F.BOLGELER[0].b <= F.BOLGELER[1].a);
});

test('çizim: bütün pikseller kendi şeridinde; yayalar geçit ağızları arasında kırpılır', () => {
  const h = F.SOKAK_ALT - F.SOKAK_UST;
  for (let t = 0; t < 120; t += 1.7) {
    const c = sahteCtx(); F.sokakCiz(c, t, false);
    for (const r of c.rec) { assert.ok(r.y >= 0 && r.y + r.h <= h, `t=${t} ${JSON.stringify(r)}`); assert.match(r.c, HEX); assert.ok(r.a > 0 && r.a <= 1); }
  }
  const p = F.YAYALAR[1][0], c = sahteCtx(), b = F.BOLGELER[1];
  F.sokakCiz(c, p.bas + 1.2, false);
  for (const r of c.rec.filter((q) => q.x >= 484 && q.x < 722)) assert.ok(r.x >= b.a && r.x + r.w <= b.b);
});

test('program tekrarlanabilir; iki yön ve dört yaya da görünür', () => {
  assert.deepEqual(F.yayaProgrami(20261223), F.YAYALAR);
  const hep = F.YAYALAR.flat();
  assert.equal(new Set(hep.map((p) => p.kit)).size, 4);
  assert.equal(new Set(hep.map((p) => p.yon)).size, 2);
});

test('hareket azaltma / düşük grafik: sabit kare, yaya yok, kare istenmez', () => {
  const a = sahteCtx(), b = sahteCtx();
  M.SPEC[ID].still(a, 960, 57, 3); M.SPEC[ID].still(b, 960, 57, 77);
  assert.ok(a.rec.length > 0); assert.deepEqual(a.rec, b.rec);
  for (const o of [{ low: true }, { reduced: true }]) {
    const E = sahteOrtam(o); M.createMonsters(E.env).sync('ghetto');
    assert.equal(E.pending.size, 0);
    assert.ok(E.body.children.find((x) => x.attrs['data-monster'] === ID).ctx.rec.length > 0);
  }
});

// ---- Sahne ----
const S = G.sahne();
test('sahne: 960x540, palet 256 altında, belirlenimci ve ayrıntılı', () => {
  assert.equal(S.w, F.SAHNE_W); assert.equal(S.h, F.SAHNE_H);
  assert.ok(S.d.every(Boolean), 'boş piksel var');
  assert.ok(new Set(S.d).size <= 250);
  assert.deepEqual(G.sahne().d, S.d);
  // ev bandında renk geçişi yoğunluğu: düz/boş kalan sahne burada takılır
  let n = 0; for (let y = 325; y < 374; y++) for (let x = 140; x < 820; x++) if (S.al(x, y) !== S.al(x + 1, y)) n++;
  assert.ok(n / (49 * 680) > 0.3, 'ayrıntı az: ' + n / (49 * 680));
});

test('sahne: sıcak pencere ışıkları iki panelde de var; zemin çizgileri figür şeritleriyle aynı', () => {
  const parlak = (c) => { const v = parseInt(c.slice(1), 16); return (v >> 16) > 235 && ((v >> 8) & 255) > 190; };
  for (const [a, b] of [[140, 365], [492, 820]]) { let n = 0; for (let y = 328; y < 372; y++) for (let x = a; x < b; x++) if (parlak(S.al(x, y))) n++; assert.ok(n > 300, `ışık az: ${n}`); }
  const cizgi = (y) => { const m = {}; for (let x = 0; x < S.w; x++) m[S.al(x, y)] = (m[S.al(x, y)] || 0) + 1; return Math.max(...Object.values(m)) / S.w; };
  assert.ok(cizgi(F.SOKAK_Y) > 0.6, 'üst kaldırım kenarı yok'); assert.ok(cizgi(F.YOL_Y + 5) > 0.9, 'ön kaldırım kenarı yok');
});

test('bölücü (sahne x 477..483) üstünde kesilen duran figür yok', () => {
  for (const s of F.SABIT) assert.ok(s.x + 10 < 478 || s.x - 10 > 482, s.ad);
});

test('CSS ile figür katmanı aynı ölçek ve kaymayı kullanır', () => {
  const css = oku('src/ui/themes/theme-ghetto.css');
  assert.ok(css.includes(`50% calc(100% + ${M.sahneKay(2)}px) / 1920px 1080px`));
  assert.ok(css.includes(`@media (max-height: 760px) {\n  :root[data-theme="ghetto"] body::before { background-position-y: calc(100% + ${M.sahneKay(2, 760)}px); }`));
  for (const [o, w, h, mw, mh] of [[3, 2880, 1620, 1921, 1081], [4, 3840, 2160, 2881, 1621], [6, 5760, 3240, 3841, 2161]]) {
    assert.ok(css.includes(`@media (min-width: ${mw}px), (min-height: ${mh}px) {\n  :root[data-theme="ghetto"] body::before { background-size: ${w}px ${h}px; background-position-y: calc(100% + ${M.sahneKay(o)}px); }`), 'ölçek ' + o);
    assert.equal(M.sahneOlcek(mw, 800), o); assert.equal(M.sahneOlcek(mw - 1, 800), o === 6 ? 4 : o - 1);
  }
});

test('arayüz: müzik ikonları piksel çizim; pasif düğme metni opak', () => {
  const css = oku('src/ui/themes/theme-ghetto.css'), sanat = oku('src/ui/themes/theme-ghetto-art.css');
  for (const [s, i] of [['#btnShuffle::before', 'karistir'], ['#btnRepeat::before', 'tekrar'], ['.vol::before', 'ses'], ['#btnThemeOwn .ico-e', 'muzik']]) assert.ok(css.includes(`${s} { background-image: var(--pi-${i}); }`), s);
  assert.ok(sanat.includes('--pi-radyo: '));
  assert.ok(css.includes('.btn:disabled:not(.primary) { opacity: 1;'));
});

// Panel zemini: en açık pencere rengi (#fff2be) üstünde %75 koyu yüzey = en kötü durum
require('./pixel-theme-helper')('ghetto', { panel: '#534945', metinler: ['#fff2e2', '#e4d0c4'], birincil: ['#f08a38', '#1c0f18'] });
