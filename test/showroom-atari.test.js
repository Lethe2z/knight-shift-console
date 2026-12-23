'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Vitrin atari kabini: cizim (sahte ctx), isabet dikdortgeni, vitrin-art ve vitrin-ui kancalari (kaynak + davranis).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const V = require('../src/ui/showroom/showroom-atari');
const A = require('../src/ui/showroom/showroom-art');
const D = require('../src/shared/showroom-data');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Sahte ctx: yalnız fillStyle ve fillRect; her dikdörtgen renkle birlikte kaydedilir.
function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle }); },
  };
  return { ctx, rec };
}

function within(r, box) {
  return r.w > 0 && r.h > 0 && r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h;
}
function overlaps(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const scene = { x: 0, y: 0, w: D.SCENE.w, h: D.SCENE.h };
const tvBox = { x: D.TV_POS.ax - D.TV_POS.w / 2, y: D.TV_POS.ay - D.TV_POS.h, w: D.TV_POS.w, h: D.TV_POS.h };

function drawAll(t, opts) {
  const c = fakeCtx();
  V.draw(c.ctx, t, opts);
  return c.rec;
}

test('a) RECT sahne içinde, TV kutusuyla çakışmaz, zemin ufku altında', () => {
  const r = V.RECT;
  assert.ok(within(r, scene), 'RECT sahne içinde');
  assert.equal(overlaps(r, tvBox), false, 'TV ile çakışmaz');
  assert.ok(r.y >= 92, 'zemin ufku (y=92) altında');
  assert.ok(r.x >= tvBox.x + tvBox.w, 'TV’nin sağında');
});

test('b) draw: tüm dikdörtgenler RECT içinde; yüksek kalite düşükten ayrıntılı', () => {
  const high = drawAll(0.5, { high: true });
  const low = drawAll(0.5, { high: false });
  assert.ok(high.length > 0 && low.length > 0);
  assert.ok(high.length > low.length, 'yüksek kalite daha çok parça');
  for (const r of high.concat(low)) assert.ok(within(r, V.RECT), JSON.stringify(r));
});

test('c) hareketli ekran: farklı t farklı kare üretir', () => {
  const a = JSON.stringify(drawAll(0.1, { high: true }));
  const b = JSON.stringify(drawAll(0.37, { high: true }));
  assert.notEqual(a, b);
});

test('d) reduced: t etkisiz (hareket yok)', () => {
  const a = JSON.stringify(drawAll(0.1, { reduced: true }));
  const b = JSON.stringify(drawAll(5, { reduced: true }));
  assert.equal(a, b);
});

test('e) geçersiz t sıfır gibi davranır; ctx yoksa sessiz', () => {
  assert.equal(JSON.stringify(drawAll(NaN, {})), JSON.stringify(drawAll(0, {})));
  assert.doesNotThrow(() => V.draw(null, 1, {}));
  assert.doesNotThrow(() => V.draw({}, 1, {}));
});

test('f) renkler sabit hex; yalnız fillStyle/fillRect kullanılır', () => {
  const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  for (const c of Object.values(V.COLORS)) assert.match(c, HEX);
  for (const r of drawAll(0.3, {})) assert.match(r.c, HEX);
  const src = read('src/ui/showroom/showroom-atari.js');
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
});

test('g) browser global ve Node export', () => {
  const src = read('src/ui/showroom/showroom-atari.js');
  assert.match(src, /else g\.DCVitrinAtari = api;/);
  assert.equal(typeof V.draw, 'function');
  assert.equal(typeof V.RECT.x, 'number');
});

test('h) vitrin-art: atari çağrısı TV bloğunun içinde, sessiz (global yoksa)', () => {
  const src = read('src/ui/showroom/showroom-art.js');
  const start = src.indexOf('function drawScene(ctx, o)');
  const tvIf = src.indexOf('if (m.tv) {', start);
  const call = src.indexOf('g.DCVitrinAtari.draw(', start);
  const floor = src.indexOf("for (const it of ordered('floor'))", start);
  assert.ok(start > 0 && tvIf > start, 'drawScene ve TV bloğu bulunur');
  assert.ok(call > tvIf && call < floor, 'çağrı if (m.tv) bloğunun içinde');
  assert.match(src.slice(call - 80, call), /if \(g\.DCVitrinAtari\)/);
});

test('h2) vitrin-art davranış: m.tv varken çağrılır, yokken çağrılmaz', () => {
  const calls = [];
  globalThis.DCVitrinAtari = { draw: (ctx, t, o) => calls.push({ t, o }) };
  try {
    const c1 = fakeCtx();
    A.drawScene(c1.ctx, { colors: {}, slots: {}, tv: { on: true, ch: 'araba' }, cut: [], skin: null, t: 1.2 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].t, 1.2);
    assert.equal(typeof calls[0].o.high, 'boolean');
    assert.equal(calls[0].o.reduced, false);
    const c2 = fakeCtx();
    A.drawScene(c2.ctx, { colors: {}, slots: {}, tv: null, cut: [], skin: null, t: 1.2 });
    assert.equal(calls.length, 1, 'TV yoksa atari da yok (aynı kilit)');
  } finally {
    delete globalThis.DCVitrinAtari;
  }
  // Global yokken sessizce çizilir
  const c3 = fakeCtx();
  assert.doesNotThrow(() => A.drawScene(c3.ctx, { colors: {}, slots: {}, tv: { on: false, ch: 'araba' }, cut: [], skin: null, t: 0 }));
});

test('i) vitrin-ui: atariHit keşfedilebilir (etiket+title+imleç); yalnız düzenleme kapalıyken oyunu açar', () => {
  const src = read('src/ui/showroom/showroom-ui.js');
  const m = /function atariHit\(\) \{([\s\S]*?)\n    \}\r?\n/.exec(src);
  assert.ok(m, 'atariHit bulunur');
  const body = m[1];
  assert.match(body, /DCVitrinAtari/);
  assert.match(body, /aria-label': tr\('Atari oyunu: oynamak için tıkla'\)/);
  assert.match(body, /title: tr\('Atari: oynamak için tıkla'\)/);
  assert.match(body, /cursor = edit \? 'default' : 'pointer'/);
  assert.match(body, /if \(edit\) return;/, 'düzenleme modunda oyun açılmaz');
  assert.match(body, /window\.dc && window\.dc\.atari/);
  assert.match(body, /a\.open\(\)/);
  assert.doesNotMatch(body, /showTip|pointerenter|pointerleave|focus'|tooltip|vt-tip/, 'ipucu bağlanmaz');
  assert.doesNotMatch(body, /hitBtn\(/, 'genel hitBtn (ipucu bağlı) kullanılmaz');
  assert.match(src, /if \(model\.tv\) atariHit\(\);/);
  // Çağrı yuvalardan önce: yuva düğmeleri kabinin üstünde kalır
  const bh = src.indexOf('function buildHits()');
  assert.ok(bh > 0 && src.indexOf('if (model.tv) atariHit();') > bh, 'çağrı buildHits içinde');
  assert.ok(src.indexOf('if (model.tv) atariHit();') < src.indexOf('for (const slot of D.SLOTS)', bh));
});

test('j) vitrin-ui: atariHit yalnız TV varken ve hits açıkken (buildHits zaten hitsOn ister)', () => {
  const src = read('src/ui/showroom/showroom-ui.js');
  assert.match(src, /if \(!hitsOn \|\| !scale\) \{ clear\(hits\); return; \}/);
  assert.match(src, /if \(model\.tv\) atariHit\(\);/);
});

test('k) yüksek kalite: stop noktaları ve kesikli çizgi t ile değişir', () => {
  const hiA = JSON.stringify(drawAll(0.0, { high: true }));
  const hiB = JSON.stringify(drawAll(0.15, { high: true }));
  assert.notEqual(hiA, hiB);
});
