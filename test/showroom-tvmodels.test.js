'use strict';
// Çalıştır: node --test test/   (proje klasöründen)
// Vitrin TV modelleri (showroom-tvmodels.js): kimlikler, sahte ctx ile çizim, ekran penceresi dokunulmazlığı,
// taşma kutusu, animasyon kuralı (yalnız t'ye bağlı parçalar değişir), overlay, globalAlpha geri alma,
// strip önizlemesi, yasak kelime, Math.random yokluğu ve index.html sıralaması.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../src/shared/showroom-tvmodels');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src/shared/showroom-tvmodels.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'src/ui/index.html'), 'utf8');
const SCR = { x0: 9, y0: 4, x1: 54, y1: 33 }; // dahil sınırlar (9,4,46,30)
const NON_MODERN = M.IDS.filter((id) => id !== 'modern');

// Sahte ctx: fillStyle, globalAlpha ve fillRect; her dikdörtgen kaydedilir (alfa ile birlikte).
function fakeCtx(alpha0) {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: alpha0 === undefined ? 1 : alpha0,
    fillRect(x, y, w, h) { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
  };
  return { ctx, rec };
}

function drawRecs(id, x, y, t) {
  const { ctx, rec } = fakeCtx();
  M.frame(id).draw(ctx, x, y, 64, 56, t);
  return rec;
}
function overlayRecs(id, x, y, t) {
  const { ctx, rec } = fakeCtx();
  M.frame(id).overlay(ctx, x, y, 64, 56, t);
  return rec;
}
function intersectsScreen(r, ox, oy) {
  const x0 = r.x, x1 = r.x + r.w - 1, y0 = r.y, y1 = r.y + r.h - 1;
  return !(x1 < ox + SCR.x0 || x0 > ox + SCR.x1 || y1 < oy + SCR.y0 || y0 > oy + SCR.y1);
}
const key = (r) => `${r.x},${r.y},${r.w},${r.h},${r.c}`;

test('kimlikler: IDS sırası, isimler, has', () => {
  assert.deepEqual(M.IDS, ['modern', 'tup', 'antenli', 'plazma', 'hologram']);
  assert.equal(M.NAMES.modern, 'Modern TV');
  assert.equal(M.NAMES.tup, 'Eski tüplü TV');
  assert.equal(M.NAMES.antenli, 'Antenli retro TV');
  assert.equal(M.NAMES.plazma, 'Plazma TV');
  assert.equal(M.NAMES.hologram, 'Hologram TV');
  for (const id of M.IDS) assert.equal(M.has(id), true, id);
  assert.equal(M.has('yok'), false);
  assert.equal(M.has(undefined), false);
  assert.equal(M.has('__proto__'), false);
});

test('modern için frame null; bilinmeyen id için frame/bounds null', () => {
  assert.equal(M.frame('modern'), null);
  assert.equal(M.frame('yok'), null);
  assert.equal(M.frame(null), null);
  assert.equal(M.frame('constructor'), null);
  assert.equal(M.bounds('yok'), null);
  assert.equal(M.bounds(42), null);
});

test('her model hata atmadan çizer, boş değil, tam sayı koordinatlı dikdörtgenler', () => {
  for (const id of NON_MODERN) {
    const rec = drawRecs(id, 0, 0, 1.25);
    assert.ok(rec.length > 0, `boş çizim: ${id}`);
    for (const r of rec) {
      for (const v of [r.x, r.y, r.w, r.h]) assert.ok(Number.isInteger(v), `tam sayı değil: ${id}`);
      assert.ok(r.w >= 1 && r.h >= 1, `boyut: ${id}`);
    }
    assert.equal(typeof M.frame(id).extraH, 'number');
  }
});

test('determinizm: aynı t aynı çizim', () => {
  for (const id of NON_MODERN) {
    const a = drawRecs(id, 3, 5, 2.5).map(key);
    const b = drawRecs(id, 3, 5, 2.5).map(key);
    assert.deepEqual(a, b, id);
  }
});

test('ekran penceresi (9,4,46,30) draw içinde HİÇ boyanmaz', () => {
  for (const id of NON_MODERN) {
    for (const t of [0, 0.7, 3.1]) {
      for (const r of drawRecs(id, 0, 0, t)) {
        assert.equal(intersectsScreen(r, 0, 0), false, `${id} t=${t} ekran: ${JSON.stringify(r)}`);
      }
    }
  }
});

test('draw çizimi bounds kutusu içinde kalır (kaydırılmış (x,y) ile)', () => {
  for (const id of NON_MODERN) {
    const b = M.bounds(id);
    const X = 10, Y = 20;
    for (const r of drawRecs(id, X, Y, 0.4)) {
      assert.ok(r.x >= X + b.left, `sol taşma ${id}`);
      assert.ok(r.x + r.w <= X + b.right, `sağ taşma ${id}`);
      assert.ok(r.y >= Y + b.top, `üst taşma ${id}`);
      assert.ok(r.y + r.h <= Y + b.bottom, `alt taşma ${id}`);
    }
  }
});

test('bounds: antenler üst kutuyu aşar, diğerleri gövde içinde; sayısal alanlar', () => {
  assert.equal(M.bounds('antenli').top < 0, true);
  for (const id of M.IDS) {
    const b = M.bounds(id);
    assert.ok(b, id);
    assert.equal(b.left, 0, id);
    assert.equal(b.right, 64, id);
    assert.ok(b.bottom > 0 && b.bottom <= 56, `bottom: ${id}`);
  }
  // Dönen kopya: dışarıdan değiştirilse iç durum etkilenmez
  const b = M.bounds('tup');
  b.top = 999;
  assert.equal(M.bounds('tup').top, 0);
});

test('tup ve antenli animasyonsuz: t değişince çizim aynı', () => {
  for (const id of ['tup', 'antenli']) {
    assert.deepEqual(drawRecs(id, 0, 0, 0).map(key), drawRecs(id, 0, 0, 1.7).map(key), id);
  }
});

test('plazma: t değişince yalnız led değişir', () => {
  const isLed = (r) => r.y === 35 && r.x === 31 && r.w === 2 && r.h === 1;
  const a = drawRecs('plazma', 0, 0, 0);
  const b = drawRecs('plazma', 0, 0, 2.2);
  assert.deepEqual(a.filter((r) => !isLed(r)).map(key), b.filter((r) => !isLed(r)).map(key));
  assert.notEqual(a.find(isLed).c, b.find(isLed).c);
});

test('hologram: t değişince çizim değişir (akan noktalar)', () => {
  const a = drawRecs('hologram', 0, 0, 0).map(key);
  const b = drawRecs('hologram', 0, 0, 0.5).map(key);
  assert.notDeepEqual(a, b);
  // Yalnız ışın/nokta değişir: çerçeve ve kaide sabit kalır
  // Işın satırları (y 34..43, x 31..33) dışındaki her şey sabit: çerçeve, braket, kaide
  const fixed = (rs) => rs.filter((r) => !(r.y >= 34 && r.y <= 43 && r.x >= 31 && r.x <= 33)).map(key);
  assert.deepEqual(fixed(drawRecs('hologram', 0, 0, 0)), fixed(drawRecs('hologram', 0, 0, 0.5)));
});

test('overlay: tup, plazma, hologram var; antenli yok; yalnız ekran içinde çizer', () => {
  assert.equal(typeof M.frame('tup').overlay, 'function');
  assert.equal(typeof M.frame('plazma').overlay, 'function');
  assert.equal(typeof M.frame('hologram').overlay, 'function');
  assert.equal(M.frame('antenli').overlay, undefined);
  for (const id of ['tup', 'plazma', 'hologram']) {
    const rec = overlayRecs(id, 0, 0, 1.3);
    assert.ok(rec.length > 0, `overlay boş: ${id}`);
    for (const r of rec) {
      assert.ok(r.x >= SCR.x0 && r.x + r.w - 1 <= SCR.x1, `overlay yatay dışı: ${id}`);
      assert.ok(r.y >= SCR.y0 && r.y + r.h - 1 <= SCR.y1, `overlay dikey dışı: ${id}`);
    }
  }
});

test('overlay alfa değerleri yarı saydam ve sert (1-2 kademe)', () => {
  const alphas = (id) => new Set(overlayRecs(id, 0, 0, 0.9).map((r) => r.a));
  assert.deepEqual([...alphas('tup')].sort(), [0.08]);
  assert.deepEqual([...alphas('plazma')].sort(), [0.06]);
  const h = [...alphas('hologram')].sort();
  assert.ok(h.length <= 2 && h.every((v) => v > 0 && v <= 1), `hologram alfa: ${h}`);
});

test('globalAlpha draw ve overlay sonrası eski değerine döner', () => {
  for (const id of NON_MODERN) {
    const { ctx } = fakeCtx(0.37);
    const f = M.frame(id);
    f.draw(ctx, 0, 0, 64, 56, 1.1);
    assert.equal(ctx.globalAlpha, 0.37, `draw sonrası: ${id}`);
    if (f.overlay) {
      f.overlay(ctx, 0, 0, 64, 56, 1.1);
      assert.equal(ctx.globalAlpha, 0.37, `overlay sonrası: ${id}`);
    }
  }
});

test('hata durumunda da globalAlpha geri alınır (sahte ctx fillRect atar)', () => {
  const ctx = { fillStyle: '#000', globalAlpha: 0.5, fillRect() { throw new Error('boom'); } };
  assert.throws(() => M.frame('hologram').overlay(ctx, 0, 0, 64, 56, 0.2), /boom/);
  assert.equal(ctx.globalAlpha, 0.5);
});

test('NaN / sonsuz t hata atmaz ve sonlu çizer', () => {
  for (const id of NON_MODERN) {
    const rec = drawRecs(id, 0, 0, NaN).concat(drawRecs(id, 0, 0, Infinity));
    assert.ok(rec.length > 0);
    assert.ok(rec.every((r) => Number.isFinite(r.x) && Number.isFinite(r.y)));
  }
});

test('strip: 5 model için 400 px genişlik döner, ctx olmadan da çalışır', () => {
  const { ctx, rec } = fakeCtx();
  const w = M.strip(ctx, 0, 0, { t: 0.5 });
  assert.equal(w, 5 * 80);
  assert.ok(rec.length > 0);
});

test('kaynak: yasak marka kelimesi, gradyan ve Math.random yok', () => {
  const banned = ['sony', 'samsung', 'philips', 'panasonic', 'grundig', 'telefunken', 'nintendo', 'apple', 'bravia', 'ultima', 'commodore', 'sega', 'atari'];
  const low = SRC.toLowerCase();
  for (const w of banned) assert.equal(low.includes(w), false, `yasak kelime: ${w}`);
  assert.equal(SRC.includes('Math.random'), false);
  assert.equal(/Gradient|rgba\(/.test(SRC), false);
});

test('index.html: showroom-tvmodels.js tek satır, showroom-variants.js sonrası ve showroom-art.js öncesi', () => {
  const tag = '<script src="../shared/showroom-tvmodels.js"></script>';
  assert.equal(HTML.split(tag).length - 1, 1);
  const iv = HTML.indexOf('<script src="showroom/showroom-variants.js"></script>');
  const it = HTML.indexOf(tag);
  const ia = HTML.indexOf('<script src="showroom/showroom-art.js"></script>');
  assert.ok(iv >= 0 && it > iv && ia > it, 'sıralama');
});

test('showroom-tvmodels.js yalnız vitrin-tvmodels/test dosyalarına bağımlı değil; global ve module.exports', () => {
  assert.equal(typeof M.frame, 'function');
  assert.equal(M.IDS.length, 5);
  assert.equal(Object.isFrozen(M.IDS), true);
});
