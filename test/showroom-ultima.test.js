'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Ultima Diyarı teması (theme:'ultima'): renk yeniden eşleme, taş oda, mesale titremesi, eşya parıltısı,
// ahşap TV çerçevesi. Varsayılan (tema yok) çıktının değişmediği de burada doğrulanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/ui/showroom/showroom-art');
const D = require('../src/shared/showroom-data');

function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
  };
  return { ctx, rec };
}

const W = D.SCENE.w, H = D.SCENE.h;
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const HEX6_RE = /^#[0-9a-f]{6}$/;
const SPARK = '#fff3c4';
const COLORS = { wall: '#3b4a6b', wall2: '#34425f', floor: '#8a5a3a', floor2: '#7a4e31', trim: '#2a1e18', shelf: '#6a4a2a', shadow: '#1b1a26' };

function inScene(r) {
  return r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H;
}
function lumaHex(c) {
  const n = parseInt(c.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}
function rectsOf(list) {
  return list.map((r) => [r.x, r.y, r.w, r.h]);
}
// Eşya yuvalarını katalogdan doldur (TV yuvası hariç).
function fullSlots() {
  const s = {};
  let i = 0;
  for (const slot of D.SLOTS) {
    if (slot.kind === 'tv') continue;
    s[slot.id] = D.PROPS[i % D.PROPS.length].id;
    i++;
  }
  return s;
}

test('remapColor: çıktı her zaman #rrggbb; 3 haneli ve 6 haneli giriş aynı sonuç', () => {
  for (const c of ['#3b4a6b', '#ff0000', '#00ff00', '#0000ff', '#808080', '#d0a0ff', '#ffffff', '#000000']) {
    const out = A.remapColor(c);
    assert.match(out, HEX6_RE, `${c} -> ${out}`);
  }
  assert.equal(A.remapColor('#abc'), A.remapColor('#aabbcc'));
  assert.equal(A.remapColor('#ABC'), A.remapColor('#aabbcc'));
});

test('remapColor: luminans korunur (|ΔY| <= 12, uç değerler dahil)', () => {
  for (const c of ['#3b4a6b', '#ff0000', '#00ff00', '#0000ff', '#808080', '#d0a0ff', '#7fbf3f', '#ffffff', '#000000', '#202020', '#e0c8a0']) {
    const dy = Math.abs(lumaHex(A.remapColor(c)) - lumaHex(c));
    assert.ok(dy <= 12, `${c}: luma farkı ${dy.toFixed(1)}`);
  }
});

test('remapColor: ton kayması (mavi -> zümrüt, kırmızı -> bordo); nötr -> altın', () => {
  const bn = parseInt(A.remapColor('#3b4a6b').slice(1), 16);
  assert.ok(((bn >> 8) & 255) > ((bn >> 16) & 255), 'mavi giriş zümrüt tonuna (g>r) kaymalı');
  const rn = parseInt(A.remapColor('#ff0000').slice(1), 16);
  assert.ok(((rn >> 16) & 255) > ((rn >> 8) & 255), 'kırmızı giriş bordo tonunda kalmalı (r>g)');
  const gn = parseInt(A.remapColor('#808080').slice(1), 16);
  const gr = (gn >> 16) & 255, gg = (gn >> 8) & 255, gb = gn & 255;
  assert.ok(gr >= gg && gg >= gb, 'nötr giriş altın (r>=g>=b) olmalı');
});

test('remapColor: geçersiz girişler olduğu gibi döner, hata fırlatmaz', () => {
  for (const c of ['red', 'rgb(1,2,3)', '#12', '', null, undefined, 42, {}]) {
    assert.doesNotThrow(() => A.remapColor(c));
    assert.equal(A.remapColor(c), c);
  }
});

test('oda (ultima): sahte ctx ile hatasız; tüm kutular sahne içinde; renkler hex; globalAlpha geri döner', () => {
  const c = fakeCtx();
  assert.doesNotThrow(() => A.drawRoom(c.ctx, COLORS, { theme: A.THEME_ULTIMA, t: 1.2 }));
  assert.ok(c.rec.length > 300, `az çizim: ${c.rec.length}`);
  for (const r of c.rec) {
    assert.ok(inScene(r), `oda kutusu dışında: ${JSON.stringify(r)}`);
    assert.match(r.c, HEX_RE);
  }
  assert.equal(c.ctx.globalAlpha, 1, 'globalAlpha geri yüklenmedi');
  assert.doesNotThrow(() => A.drawRoom(fakeCtx().ctx, undefined, { theme: A.THEME_ULTIMA }));
});

test('oda (ultima): altın, bordo, zümrüt, alev ve ahşap paleti kullanılır', () => {
  const c = fakeCtx();
  A.drawRoom(c.ctx, COLORS, { theme: A.THEME_ULTIMA, t: 0 });
  const colors = new Set(c.rec.map((r) => r.c));
  for (const k of ['#d6a646', '#7a1f2b', '#2f8f5b', '#e8a33a', '#5a3a1e']) assert.ok(colors.has(k), `palet rengi yok: ${k}`);
});

test('tema yoksa çıktı değişmez: opts yok / theme yok / bilinmeyen tema aynı çağrı dizisi', () => {
  const a = fakeCtx(), b = fakeCtx(), d = fakeCtx();
  A.drawRoom(a.ctx, COLORS);
  A.drawRoom(b.ctx, COLORS, { theme: undefined, t: 1.5, reduced: true });
  A.drawRoom(d.ctx, COLORS, { theme: 'baska' });
  assert.deepEqual(b.rec, a.rec);
  assert.deepEqual(d.rec, a.rec);

  const s1 = fakeCtx(), s2 = fakeCtx(), s3 = fakeCtx();
  const base = { colors: COLORS, slots: fullSlots(), tv: { on: true, ch: 'araba' }, cut: [{ s: 'papatya' }], skin: null, t: 0.8 };
  A.drawScene(s1.ctx, base);
  A.drawScene(s2.ctx, { ...base, theme: null, reduced: false });
  A.drawScene(s3.ctx, { ...base, theme: 'baska' });
  assert.deepEqual(s2.rec, s1.rec);
  assert.deepEqual(s3.rec, s1.rec);
});

test('mesale titremesi deterministik: aynı t aynı kare; farklı t farklı alev', () => {
  const a = fakeCtx(), b = fakeCtx(), c = fakeCtx();
  A.drawRoom(a.ctx, COLORS, { theme: A.THEME_ULTIMA, t: 1.2 });
  A.drawRoom(b.ctx, COLORS, { theme: A.THEME_ULTIMA, t: 1.2 });
  A.drawRoom(c.ctx, COLORS, { theme: A.THEME_ULTIMA, t: 1.9 });
  assert.deepEqual(b.rec, a.rec, 'aynı t farklı kare');
  assert.notDeepEqual(c.rec, a.rec, "alev t'ye bağlı titremiyor");
});

test('reduced-motion: oda t etkisiz (t=0 ile sabit)', () => {
  const a = fakeCtx(), b = fakeCtx();
  A.drawRoom(a.ctx, COLORS, { theme: A.THEME_ULTIMA, t: 0, reduced: true });
  A.drawRoom(b.ctx, COLORS, { theme: A.THEME_ULTIMA, t: 1.7, reduced: true });
  assert.deepEqual(b.rec, a.rec, 'reduced-motion iken t etkiliyor');
});

test('reduced-motion: eşya parıltısı hiç çizilmez; normalde 0..13 sn arasında görülür', () => {
  const slots = fullSlots();
  let seenNormal = false;
  for (let t = 0; t <= 13; t += 0.25) {
    const still = fakeCtx();
    A.drawScene(still.ctx, { colors: COLORS, slots, tv: null, cut: [], skin: null, t, theme: A.THEME_ULTIMA, reduced: true });
    assert.ok(!still.rec.some((r) => r.c === SPARK), `reduced-motion iken parıltı t=${t}`);
    const live = fakeCtx();
    A.drawScene(live.ctx, { colors: COLORS, slots, tv: null, cut: [], skin: null, t, theme: A.THEME_ULTIMA, reduced: false });
    if (live.rec.some((r) => r.c === SPARK)) seenNormal = true;
  }
  assert.ok(seenNormal, 'normal modda hiç parıltı yok');
});

test('parıltı: aktifken 2-4 piksel, 1x1, eşya kutusu içinde; deterministik', () => {
  const id = D.PROPS[0].id;
  const d = A.propDims(id);
  const ax = 100, ay = 100;
  const x0 = ax - Math.floor(d.w / 2), y0 = ay - d.h;
  let found = false;
  for (let t = 0; t <= 13; t += 0.1) {
    const a = fakeCtx(), b = fakeCtx();
    A.sparkle(a.ctx, id, ax, ay, t);
    A.sparkle(b.ctx, id, ax, ay, t);
    assert.deepEqual(b.rec, a.rec, `t=${t} farklı`);
    if (a.rec.length === 0) continue;
    found = true;
    assert.ok(a.rec.length >= 2 && a.rec.length <= 4, `t=${t} piksel sayısı ${a.rec.length}`);
    for (const r of a.rec) {
      assert.equal(r.w, 1);
      assert.equal(r.h, 1);
      assert.equal(r.c, SPARK);
      assert.ok(r.x >= x0 && r.x < x0 + d.w, `x kutu dışı: ${r.x}`);
      assert.ok(r.y >= y0 && r.y < y0 + d.h, `y kutu dışı: ${r.y}`);
    }
  }
  assert.ok(found, 'hiç parıltı görülmedi');
});

test('eşya (ultima): dikdörtgenler varsayılanla aynı; her renk remapColor ile eşlenir (parıltısız)', () => {
  for (const id of ['kitap', 'lamba', 'kilic']) {
    const plain = fakeCtx(), themed = fakeCtx();
    A.drawPropAt(plain.ctx, id, 60, 80, 0);
    A.drawPropThemed(themed.ctx, id, 60, 80, 0, true);
    assert.ok(plain.rec.length > 0, `${id} çizilmedi`);
    assert.deepEqual(rectsOf(themed.rec), rectsOf(plain.rec), `${id}: dikdörtgen geometrisi değişti`);
    for (let i = 0; i < plain.rec.length; i++) {
      assert.equal(themed.rec[i].c, A.remapColor(plain.rec[i].c), `${id} #${i}: renk eşlemesi yanlış`);
    }
  }
});

test('TV (ultima): altın kenar ve ahşap gövde; ekran içeriği varsayılanla aynı', () => {
  const P = D.TV_POS;
  const S = P.screen;
  const def = fakeCtx(), ul = fakeCtx();
  A.drawTv(def.ctx, 10, 10, 'araba', 1.2, true);
  A.drawTv(ul.ctx, 10, 10, 'araba', 1.2, true, A.THEME_ULTIMA);
  assert.ok(ul.rec.some((r) => r.c === '#d6a646'), 'altın kenar yok');
  assert.ok(!ul.rec.some((r) => r.c === '#2b2b33'), 'varsayılan gövde rengi hâlâ var');
  const inScreen = (r) => r.x >= 10 + S.x && r.y >= 10 + S.y && r.x + r.w <= 10 + S.x + S.w && r.y + r.h <= 10 + S.y + S.h;
  assert.deepEqual(ul.rec.filter(inScreen), def.rec.filter(inScreen), 'kanal içeriği/ekran değişti');
  for (const r of ul.rec) {
    assert.ok(r.x >= 10 && r.y >= 10 && r.x + r.w <= 10 + P.w && r.y + r.h <= 10 + P.h, 'TV kutu dışı');
  }
});

test('ortak sahne (ultima): karakter ve eşya çizimi sahne içinde kalır; hata yok', () => {
  const c = fakeCtx();
  assert.doesNotThrow(() => A.drawScene(c.ctx, {
    colors: COLORS, slots: fullSlots(), tv: { on: true, ch: 'sehir' }, cut: [{ s: 'papatya' }], skin: null, t: 2.4, theme: A.THEME_ULTIMA,
  }));
  for (const r of c.rec) assert.ok(inScene(r), `sahne kutusu dışında: ${JSON.stringify(r)}`);
});
