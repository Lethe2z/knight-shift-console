'use strict';
// Üst çubuk ve yuva mini kovalamacası: tema kostümü kuralı (mini-look-utils.js) ve Chase çizimi (mascots.js).
// Çalıştır: node --test test/mini-look.test.js  (dual-console klasöründen). Math.random yok; deterministik.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const ML = require('../src/ui/characters/mini-look-utils.js');

// Tarayıcı ortamı taklidi (mascots.js ve bağımlıları window/document üzerinden çalışır).
globalThis.window = globalThis;
let lastCtx = null;
function recCtx() {
  const calls = [];
  const ctx = {
    fillStyle: '', calls, globalAlpha: 1,
    clearRect() {}, save() {}, restore() {}, translate() {}, scale() {},
  };
  ctx.fillRect = (x, y, w, h) => calls.push({ x, y, w, h, c: ctx.fillStyle });
  return ctx;
}
globalThis.document = {
  documentElement: { dataset: {} },
  hidden: false,
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => (lastCtx = recCtx()), remove() {} }),
};
globalThis.requestAnimationFrame = () => 0;
globalThis.ResizeObserver = class { observe() {} disconnect() {} };

globalThis.DCSkins = {
  knight: require('../src/shared/skins-knight.js').knight,
  chicken: require('../src/shared/skins-chicken.js').chicken,
};
globalThis.DCSkinAcc = require('../src/ui/characters/skins-acc.js');
globalThis.DCSpritesHD = require('../src/ui/characters/sprites-hd.js');
const G = require('../src/ui/themes/gfx-quality.js');
G.init({ load: () => 'high', save: () => {} });
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src/ui/characters/mascots.js'), 'utf8'), { filename: 'src/ui/characters/mascots.js' });
const M = globalThis.Mascots;

// Yükseklik/genişlik önbelleği olan sahte yuva (Stage.fit okur).
const host = () => ({ offsetWidth: 56, clientWidth: 56, isConnected: true, appendChild() {} });
const colorsOf = (calls) => new Set(calls.map((k) => k.c));

// Bir Chase'i sahte tuvalle çizer; dönüş: çağrılar.
function drawOnce(st) {
  st.ctx = recCtx();
  st.draw();
  return st.ctx.calls;
}

// Miami tabard (T) ve tavuk kırmızısı (R) renkleri; klasik varsayılan karşılıkları.
const MIAMI_T = '#ff4fd8', CLASSIC_T = '#3c5caf';
const MIAMI_CH_R = '#ff4fd8', CLASSIC_CH_R = '#dc2d28';

test('miniCostume: yalnız tema kostümlü temalar, Düşük kalitede yok', () => {
  assert.equal(ML.miniCostume('miami', 'high'), 'miami');
  assert.equal(ML.miniCostume('miami', null), 'miami', 'DCGfx yoksa Yüksek varsayılır');
  assert.equal(ML.miniCostume('ortadunya', 'high'), 'ortadunya');
  assert.equal(ML.miniCostume('ghetto', 'high'), 'ghetto');
  assert.equal(ML.miniCostume('despot', 'high'), 'despot');
  assert.equal(ML.miniCostume('ultima', 'high'), 'ultima');
  assert.equal(ML.miniCostume('miami', 'low'), null, 'Düşük: konsol da kostümsüz klasik çizer');
  assert.equal(ML.miniCostume('gece', 'high'), null);
  assert.equal(ML.miniCostume('doom', 'high'), null, 'doom klasik çizimde ayrıca ele alınır');
  assert.equal(ML.miniCostume(undefined, 'high'), null);
});

test('Chase temaLook: Yüksek kalitede tema kostümü paleti ve zemin uygulanır', () => {
  globalThis.document.documentElement.dataset.theme = 'miami';
  G.set('high');
  const st = M.chase(host(), { scale: 3, mode: 'run', temaLook: true, focus: 'knight' });
  const colors = colorsOf(drawOnce(st));
  assert.ok(colors.has(MIAMI_T), 'şövalye tabardı Miami tonunda');
  assert.ok(!colors.has(CLASSIC_T), 'klasik tabard rengi kalmaz');
  assert.ok(colors.has('#14193a'), 'Miami zemin tonu');
});

test('Chase temaLook: tavuk da tema paletini alır (sağ yuva)', () => {
  globalThis.document.documentElement.dataset.theme = 'miami';
  G.set('high');
  const st = M.chase(host(), { scale: 2, mode: 'idle', temaLook: true, focus: 'chicken' });
  const colors = colorsOf(drawOnce(st));
  assert.ok(colors.has(MIAMI_CH_R), 'tavuk gövde/ibik Miami tonunda');
  assert.ok(!colors.has(CLASSIC_CH_R), 'klasik tavuk kırmızısı kalmaz');
});

test('Chase temaLook: Düşük kalitede kostüm yok, klasik renkler', () => {
  globalThis.document.documentElement.dataset.theme = 'miami';
  G.set('low');
  const st = M.chase(host(), { scale: 3, mode: 'run', temaLook: true, focus: 'knight' });
  const colors = colorsOf(drawOnce(st));
  assert.ok(colors.has(CLASSIC_T), 'klasik tabard');
  assert.ok(!colors.has(MIAMI_T));
  G.set('high');
});

test('Chase temaLook kapalıysa (dans sahnesi) tema kostümü uygulanmaz', () => {
  globalThis.document.documentElement.dataset.theme = 'miami';
  G.set('high');
  const st = M.chase(host(), { mode: 'dance', focus: 'knight' });
  const colors = colorsOf(drawOnce(st));
  assert.ok(colors.has(CLASSIC_T));
  assert.ok(!colors.has(MIAMI_T));
});

test('Chase temaLook: tema değişince bir sonraki karede canlı güncellenir', () => {
  G.set('high');
  const st = M.chase(host(), { scale: 3, mode: 'run', temaLook: true, focus: 'knight' });
  globalThis.document.documentElement.dataset.theme = 'miami';
  assert.ok(colorsOf(drawOnce(st)).has(MIAMI_T));
  globalThis.document.documentElement.dataset.theme = 'gece';
  const after = colorsOf(drawOnce(st));
  assert.ok(after.has(CLASSIC_T) && !after.has(MIAMI_T), 'tema gece olunca klasik döner');
});

test('Chase temaLook: kalite Düşük iken anında klasiğe döner (yeniden kurma gerekmez)', () => {
  globalThis.document.documentElement.dataset.theme = 'miami';
  G.set('high');
  const st = M.chase(host(), { scale: 3, mode: 'run', temaLook: true, focus: 'knight' });
  assert.ok(colorsOf(drawOnce(st)).has(MIAMI_T));
  G.set('low');
  const after = colorsOf(drawOnce(st));
  assert.ok(!after.has(MIAMI_T) && after.has(CLASSIC_T));
  G.set('high');
});

test('Chase temaLook: Orta Dünya kostümü klasik tabardı değiştirir ve zemin tonunu uygular', () => {
  globalThis.document.documentElement.dataset.theme = 'ortadunya';
  G.set('high');
  const st = M.chase(host(), { scale: 3, mode: 'run', temaLook: true, focus: 'knight' });
  const colors = colorsOf(drawOnce(st));
  assert.ok(!colors.has(CLASSIC_T), 'klasik tabard kalmaz');
  assert.ok(colors.has('#2a3726'), 'Orta Dünya zemin tonu');
});

test('Chase: skin seçimi bir sonraki karede mini sahneye yansır (canlı)', () => {
  globalThis.document.documentElement.dataset.theme = 'gece';
  G.set('high');
  // Paleti klasikten farklı bir skin seç (tek harfli anahtarlı, renk tanımlı).
  const sk = globalThis.DCSkins.knight.find((s) => s && s.id !== 'klasik' && s.pal && Object.keys(s.pal).some((k) => k.length === 1 && s.pal[k] !== CLASSIC_T));
  assert.ok(sk, 'test için skin bulunmalı');
  const st = M.chase(host(), { scale: 3, mode: 'run', temaLook: true, focus: 'knight' });
  M.setSkins({ knight: sk.id });
  const colors = colorsOf(drawOnce(st));
  const skinColor = Object.keys(sk.pal).filter((k) => k.length === 1).map((k) => sk.pal[k]);
  assert.ok(skinColor.some((c) => colors.has(c)), 'seçilen skin rengi mini sahnede çizilir');
  M.setSkins({ knight: 'klasik' });
});
