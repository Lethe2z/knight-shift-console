'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Grafik kalitesi (Yüksek/Düşük): saf çekirdek, kalıcılık, seçim tabloları ve vitrin/ayar kaynak kontrolleri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../src/ui/themes/gfx-quality.js');
const A = require('../src/ui/showroom/showroom-art');
const D = require('../src/shared/showroom-data');
const KNIGHT = require('../src/shared/skins-knight.js').knight;
const CHICKEN = require('../src/shared/skins-chicken.js').chicken;

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Her testten sonra varsayılana dön.
function resetGfx() { G.init({ load: () => 'high', save: () => {} }); }

// Sahte ctx: fillStyle/fillRect/globalAlpha kaydı.
function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
  };
  return { ctx, rec };
}

const COLORS = { wall: '#3b4a6b', wall2: '#34425f', floor: '#8a5a3a', floor2: '#7a4e31', trim: '#2a1e18', shelf: '#6a4a2a', shadow: '#1b1a26' };

// Her eşya için sahte HD tanımı: kendi işaretini (sabit renk, 1 piksel) bırakır; kutu boyutları katalogdan.
function fakeHdProps() {
  const defs = {};
  for (const p of D.PROPS) {
    defs[p.id] = {
      w: p.w, h: p.h, anim: false,
      draw(ctx, x, y) { ctx.fillStyle = '#abcdef'; ctx.fillRect(x, y, 1, 1); },
    };
  }
  return { defs };
}

test('normalize: geçersiz ve tanınmayan giriş "high" olur', () => {
  assert.equal(G.normalize('high'), 'high');
  assert.equal(G.normalize('low'), 'low');
  for (const v of ['LOW', 'orta', '', null, undefined, 42, {}, ['low']]) assert.equal(G.normalize(v), 'high', String(v));
  assert.deepEqual(G.QUALITIES, ['high', 'low']);
  assert.equal(G.DEFAULT, 'high');
});

test('varsayılan: init yoksa ya da yükleyici hata/boş dönerse "high"', () => {
  assert.equal(G.init(), 'high');
  assert.equal(G.get(), 'high');
  assert.equal(G.init({ load: () => undefined }), 'high');
  assert.equal(G.init({ load: () => { throw new Error('bozuk'); } }), 'high');
  assert.equal(G.init({ load: () => 'çöp' }), 'high');
  assert.equal(G.isHigh(), true);
  resetGfx();
});

test('init: yükler, kaydetmez ve dinleyiciye haber vermez', () => {
  const saved = [];
  let calls = 0;
  G.onChange(() => { calls++; });
  assert.equal(G.init({ load: () => 'low', save: (v) => saved.push(v) }), 'low');
  assert.equal(G.get(), 'low');
  assert.equal(G.isHigh(), false);
  assert.deepEqual(saved, []);
  assert.equal(calls, 0);
  resetGfx();
});

test('set: kaydeder; değişince dinleyiciyi bir kez çağırır; aynı değerde çağırmaz', () => {
  const saved = [];
  const seen = [];
  G.init({ load: () => 'high', save: (v) => saved.push(v) });
  const off = G.onChange((q) => seen.push(q));
  assert.equal(G.set('low'), 'low');
  assert.equal(G.get(), 'low');
  assert.deepEqual(saved, ['low']);
  assert.deepEqual(seen, ['low']);
  G.set('low');
  assert.deepEqual(saved, ['low', 'low']);
  assert.deepEqual(seen, ['low']);
  G.set('bilinmeyen');
  assert.equal(G.get(), 'high');
  assert.deepEqual(seen, ['low', 'high']);
  off();
  resetGfx();
});

test('onChange: kaldırma fonksiyonu dinleyiciyi çıkarır; cb olmayan girdi güvenli', () => {
  let n = 0;
  const off = G.onChange(() => { n++; });
  G.set('low');
  off();
  G.set('high');
  assert.equal(n, 1);
  assert.equal(typeof G.onChange(null), 'function');
  assert.doesNotThrow(() => G.onChange(null)());
  resetGfx();
});

test('onChange: bir dinleyici hata fırlatsa da diğerleri çağrılır', () => {
  const orig = console.error;
  console.error = () => {};
  const got = [];
  try {
    const o1 = G.onChange(() => { throw new Error('kötü'); });
    const o2 = G.onChange((q) => got.push(q));
    G.set('low');
    o1(); o2();
  } finally {
    console.error = orig;
  }
  assert.deepEqual(got, ['low']);
  resetGfx();
});

test('kayıt hatası bellekteki kaliteyi bozmaz', () => {
  G.init({ load: () => 'high', save: () => { throw new Error('disk dolu'); } });
  assert.equal(G.set('low'), 'low');
  assert.equal(G.get(), 'low');
  resetGfx();
});

// Skin kimlikleri: 30 erkek (şövalye) + 30 tavuk = 60.
const SKINS = [
  ...KNIGHT.map((s) => ({ who: 'knight', id: s.id })),
  ...CHICKEN.map((s) => ({ who: 'chicken', id: s.id })),
];

test('pickSprite: 60 skin x iki kalite; high => hd (48), low => orig (16)', () => {
  assert.equal(SKINS.length, 60);
  for (const s of SKINS) {
    assert.deepEqual(G.pickSprite('high', s.who, s.id), { kind: 'hd', size: 48 }, s.id);
    assert.deepEqual(G.pickSprite('low', s.who, s.id), { kind: 'orig', size: 16 }, s.id);
  }
  assert.deepEqual(G.pickSprite('bozuk', 'knight', 'klasik'), { kind: 'hd', size: 48 });
});

test('pickScene / pickProp / pickAvatar tablosu', () => {
  const scene = [['high', 'chaseHD'], ['low', 'chase'], ['x', 'chaseHD']];
  for (const [q, want] of scene) assert.equal(G.pickScene(q), want, q);

  const prop = [
    ['high', true, 'hd'], ['high', false, 'orig'], ['low', true, 'orig'], ['low', false, 'orig'], ['x', true, 'hd'],
  ];
  for (const [q, has, want] of prop) assert.equal(G.pickProp(q, 'kitap', has), want, q + '/' + has);

  const av = [
    ['high', true, 'canvasHD'], ['high', false, 'domPreview'], ['low', true, 'domPreview'], ['low', false, 'domPreview'],
  ];
  for (const [q, has, want] of av) assert.equal(G.pickAvatar(q, has), want, q + '/' + has);
});

test('vitrin-art: Düşükte DCPropsHD tanımı olsa bile eski PROP_FN çizimi kullanılır', () => {
  const ids = A.PROP_IDS;
  const B = 0.5;
  // Referans: HD tanımı hiç yokken çizim.
  delete globalThis.DCPropsHD;
  G.init({ load: () => 'low' });
  const legacy = ids.map((id) => {
    const c = fakeCtx();
    A.drawPropAt(c.ctx, id, 60, 60, B);
    return c.rec;
  });
  // Düşük + HD tanımı: sonuç aynı olmalı.
  globalThis.DCPropsHD = fakeHdProps();
  const lowHd = ids.map((id) => {
    const c = fakeCtx();
    A.drawPropAt(c.ctx, id, 60, 60, B);
    return c.rec;
  });
  assert.deepEqual(lowHd, legacy);
  // Düşük + drawProp (sol-üst) yolu da eski çizimi kullanır.
  const legacyTl = ids.map((id) => { const c = fakeCtx(); A.drawProp(c.ctx, id, 10, 10, B); return c.rec; });
  globalThis.DCPropsHD = fakeHdProps();
  assert.deepEqual(ids.map((id) => { const c = fakeCtx(); A.drawProp(c.ctx, id, 10, 10, B); return c.rec; }), legacyTl);
  // Yüksekte HD tanımı kullanılır: işaretçi renk çizilir.
  G.init({ load: () => 'high' });
  const hiRec = fakeCtx();
  A.drawPropAt(hiRec.ctx, 'kitap', 60, 60, B);
  assert.ok(hiRec.rec.some((r) => r.c === '#abcdef'), 'yüksekte HD çizim bekleniyor');
  delete globalThis.DCPropsHD;
  resetGfx();
});

test('vitrin-art: drawScene Düşükte eşya çizimini HD ile değiştirmez ve karakter çizmez', () => {
  const slots = { 'shelf-a': 'kitap', 'floor-a': 'gitar', 'wall-a': 'kilic' };
  const opts = { colors: COLORS, slots, tv: { on: true, ch: 'araba' }, cut: [{ s: 'papatya' }], skin: { k: 'klasik', c: 'klasik' }, t: 1.2 };
  let charCalls = 0;
  const fakeSprites = { draw() { charCalls++; } };

  delete globalThis.DCPropsHD;
  delete globalThis.DCSpritesHD;
  G.init({ load: () => 'low' });
  const ref = fakeCtx();
  A.drawScene(ref.ctx, opts);

  globalThis.DCPropsHD = fakeHdProps();
  globalThis.DCSpritesHD = fakeSprites;
  const low = fakeCtx();
  A.drawScene(low.ctx, opts);
  assert.deepEqual(low.rec, ref.rec, 'düşükte eşya çizimi eski yolla aynı olmalı');
  assert.equal(charCalls, 0, 'düşükte karakter DCSpritesHD ile çizilmemeli');

  G.init({ load: () => 'high' });
  const high = fakeCtx();
  A.drawScene(high.ctx, opts);
  assert.equal(charCalls, 2, 'yüksekte iki karakter HD ile çizilmeli');
  assert.ok(high.rec.some((r) => r.c === '#abcdef'), 'yüksekte HD eşya çizimi bekleniyor');

  delete globalThis.DCPropsHD;
  delete globalThis.DCSpritesHD;
  resetGfx();
});

test('kaynak: gfx-quality.js, theme-look-ui.js innerHTML içermez; "Grafik kalitesi" Temalar menüsünde', () => {
  // Yorumlar hariç kod satırlarında innerHTML olmamalı (başlık yorumu bu kuralı anlatır).
  const code = (f) => read(f).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.equal(code('src/ui/themes/gfx-quality.js').includes('innerHTML'), false);
  const ui = read('src/ui/themes/theme-look-ui.js');
  assert.equal(code('src/ui/settings/settings-ui.js').includes('innerHTML'), false);
  assert.equal(code('src/ui/themes/theme-look-ui.js').includes('innerHTML'), false);
  assert.ok(ui.includes('Grafik kalitesi'), 'Temalar menüsünde "Grafik kalitesi" metni olmalı');
  assert.ok(ui.includes('Düşük: eski 16x16 piksel görünümü; daha az çizim'), 'ayar açıklaması olmalı');
});

test('kaynak: index.html gfx-quality.js satırı mascots.js ve sprites-hd.js öncesinde', () => {
  const html = read('src/ui/index.html');
  const g = html.indexOf('src="themes/gfx-quality.js"');
  assert.ok(g > 0, 'gfx-quality.js script satırı yok');
  assert.ok(g < html.indexOf('src="characters/mascots.js"'));
  assert.ok(g < html.indexOf('src="characters/sprites-hd.js"'));
});
