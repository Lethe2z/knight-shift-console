'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Tek ızgaralı sahne: yuva yerleşimi, TV sehpası, gölge yardımcısı, oda ve ortak sahne kompozisyonu.
// HD tanımları (DCPropsHD / DCSpritesHD) yokken eski çizime düşülmeli; testler bu durumu sahteyle dener.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/ui/showroom/showroom-art');
const D = require('../src/shared/showroom-data');
const SC = require('../src/ui/showroom/showroom-scale');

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
const COLORS = { wall: '#3b4a6b', wall2: '#34425f', floor: '#8a5a3a', floor2: '#7a4e31', trim: '#2a1e18', shelf: '#6a4a2a', shadow: '#1b1a26' };

function inScene(r) {
  return r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H;
}

function clearHd() {
  delete globalThis.DCPropsHD;
  delete globalThis.DCSpritesHD;
}

test('sahne 256x144 ve yuvalar sahne içinde (48x48 yer, raf yuvası 34 yüksek kutu)', () => {
  assert.deepEqual({ w: D.SCENE.w, h: D.SCENE.h }, { w: 256, h: 144 });
  for (const s of D.SLOTS) {
    const hgt = s.kind === 'shelf' ? 34 : 48;
    // floor-b atari kabininin sağındaki dar şeritte: 48 px yerine en geniş zemin eşyasının katalog kutusu (32) sığar.
    const hw = s.id === 'floor-b' ? Math.max(...D.PROPS.filter((p) => p.kind === 'floor').map((p) => p.w)) / 2 : 24;
    assert.ok(s.ax - hw >= 0 && s.ax + hw <= W, `${s.id} yatay taşıyor`);
    assert.ok(s.ay - hgt >= 0 && s.ay <= H, `${s.id} dikey taşıyor`);
  }
});

test('raf yuvaları birbirinden en az 44 piksel arayla', () => {
  const shelves = D.SLOTS.filter((s) => s.kind === 'shelf');
  assert.equal(shelves.length, 3);
  for (let i = 0; i < shelves.length; i++) {
    for (let j = i + 1; j < shelves.length; j++) {
      assert.ok(Math.abs(shelves[i].ax - shelves[j].ax) >= 44, `${shelves[i].id}-${shelves[j].id} çok yakın`);
    }
  }
});

test('yuva kutuları çakışmıyor (raf kutusu 44x34, duvar/zemin 48x48)', () => {
  // Raf eşyası en çok 44 px genişlik (raf aralığı 44); duvar/zemin eşyası 48x48.
  const box = (s) => {
    const hw = s.kind === 'shelf' ? 22 : 24, hgt = s.kind === 'shelf' ? 34 : 48;
    return { x0: s.ax - hw, x1: s.ax + hw, y0: s.ay - hgt, y1: s.ay };
  };
  for (let i = 0; i < D.SLOTS.length; i++) {
    for (let j = i + 1; j < D.SLOTS.length; j++) {
      const a = box(D.SLOTS[i]), b = box(D.SLOTS[j]);
      const ov = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
      assert.equal(ov, false, `${D.SLOTS[i].id} ile ${D.SLOTS[j].id} çakışıyor`);
    }
  }
});

test('TV: kutu sahne içinde, ekran TV kutusunda, sehpa ayakları zemin ufku+orta altında', () => {
  const P = D.TV_POS;
  assert.equal(P.w, 64);
  assert.equal(P.h, 56);
  const tv = { x0: P.ax - P.w / 2, y0: P.ay - P.h, x1: P.ax + P.w / 2, y1: P.ay };
  assert.ok(tv.x0 >= 0 && tv.x1 <= W && tv.y0 >= 0 && tv.y1 <= H, 'TV sahne dışında');
  const S = P.screen;
  assert.ok(S.x >= 0 && S.y >= 0 && S.x + S.w <= P.w && S.y + S.h <= P.h, 'ekran TV kutusu dışında');
  const { HZ, H: SH } = A.GEOM;
  const mid = HZ + (SH - HZ) / 2;
  // Ayaklar kutu içinde yerel 44..55 satırlarında: en üst ayak satırı P.ay - 12
  assert.ok(P.ay - 12 >= mid, `ayaklar ufuk+orta (${mid}) üstünde`);
  assert.ok(P.ay <= H, 'sehpa alt kenarı sahne dışında');
});

test('kanal içeriği (34x22, ekranda ortalı) ekran içinde ve 1:1 piksel', () => {
  const S = D.TV_POS.screen;
  const off = { x: 6, y: 4, w: 34, h: 22 };
  assert.ok(off.x + off.w <= S.w && off.y + off.h <= S.h);
  assert.equal(S.x + off.x + off.w + (S.w - off.x - off.w), S.x + S.w);
  for (const ch of D.TV_CHANNELS) {
    const c = fakeCtx();
    A.drawTv(c.ctx, 0, 0, ch.id, 0.3, true);
    for (const r of c.rec) assert.ok(r.w >= 1 && r.h >= 1 && Number.isInteger(r.x) && Number.isInteger(r.y), `${ch.id} tamsayı değil`);
  }
});

test('vazolar vazo rafında (ay sabit) ve sahne içinde', () => {
  assert.equal(D.VASES.length, 4);
  for (const v of D.VASES) {
    assert.equal(v.ay, A.GEOM.VASE_SHELF_Y, `${v.id} rafta değil`);
    assert.ok(v.ax - 4 >= 0 && v.ax + 4 <= W && v.ay - 16 >= 0, `${v.id} sahne dışında`);
  }
});

test('gölge yardımcısı: tamsayı koordinat, sahne içinde, globalAlpha geri alınır', () => {
  for (const kind of ['ground', 'shelf']) {
    const c = fakeCtx();
    c.ctx.globalAlpha = 1;
    A.shadow(c.ctx, 50.4, 100.6, 18, 0.4, kind);
    assert.ok(c.rec.length > 0, `${kind} gölge çizmedi`);
    for (const r of c.rec) {
      assert.ok(Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.w) && Number.isInteger(r.h), 'tamsayı değil');
      assert.ok(inScene(r), `${kind} gölge sahne dışında: ${JSON.stringify(r)}`);
      assert.match(r.c, HEX_RE);
      assert.ok(r.a > 0 && r.a <= 1);
    }
    assert.equal(c.ctx.globalAlpha, 1, 'globalAlpha geri alınmadı');
  }
  // Sahne kenarında kırpılır: taşan gölge yine sahne içinde kalır
  const e = fakeCtx();
  A.shadow(e.ctx, 2, 143, 40, 0.5, 'ground');
  for (const r of e.rec) assert.ok(inScene(r), 'kenar gölgesi taştı');
});

test('oda: yalnız geçerli hex renk, sahne içinde, sahte ctx ile hatasız', () => {
  const c = fakeCtx();
  A.drawRoom(c.ctx, COLORS);
  assert.ok(c.rec.length > 100);
  for (const r of c.rec) {
    assert.ok(inScene(r), `oda kutusu dışında: ${JSON.stringify(r)}`);
    assert.match(r.c, HEX_RE);
  }
  assert.doesNotThrow(() => A.drawRoom(fakeCtx().ctx, {}));
});

test('ortak sahne: HD yokken hatasız çizer, karakter çağrılmaz; eşyalar sahne içinde', () => {
  clearHd();
  const slots = { 'shelf-a': 'kitap', 'floor-a': 'gitar', 'wall-a': 'kilic' };
  const c = fakeCtx();
  assert.doesNotThrow(() => A.drawScene(c.ctx, {
    colors: COLORS, slots, tv: { on: true, ch: 'araba' }, cut: [{ s: 'papatya' }], skin: { k: 'klasik', c: 'klasik' }, t: 1.2,
  }));
  assert.ok(c.rec.length > 0);
  for (const r of c.rec) assert.ok(inScene(r), `sahne kutusu dışında: ${JSON.stringify(r)}`);
});

test('ortak sahne: DCSpritesHD varsa iki karakter alt-orta noktasında çizilir (gölgeyle)', () => {
  clearHd();
  const calls = [];
  globalThis.DCSpritesHD = { draw: (ctx, who, skin, x, y, o) => { calls.push({ who, skin, x, y, size: o.size }); } };
  try {
    const c = fakeCtx();
    A.drawScene(c.ctx, { colors: COLORS, slots: {}, tv: null, cut: [], skin: { k: 'altin', c: 'klasik' }, t: 0 });
    assert.equal(calls.length, 2);
    const kn = calls.find((x) => x.who === 'knight'), ch = calls.find((x) => x.who === 'chicken');
    assert.deepEqual([kn.x, kn.y, kn.skin, kn.size], [D.AVATAR_POS.knight.ax, D.AVATAR_POS.knight.ay, 'altin', 32]);
    assert.deepEqual([ch.x, ch.y, ch.skin], [D.AVATAR_POS.chicken.ax, D.AVATAR_POS.chicken.ay, 'klasik']);
    assert.ok(c.rec.some((r) => r.a < 1), 'karakter gölgesi yok');
  } finally { clearHd(); }
});

test('HD eşya tanımı varsa boyut ve çizim onu kullanır; yoksa katalog', () => {
  clearHd();
  const cat = A.propDims('kitap');
  // Çizim boyutu ölçeklidir (showroom-scale.js): doğal kutunun ölçekli karşılığı.
  const sk = SC.scaledDims(D.PROP_BY_ID.kitap.w, D.PROP_BY_ID.kitap.h, A.propScale('kitap'));
  assert.deepEqual({ w: cat.w, h: cat.h }, { w: sk.w, h: sk.h });
  let seen = null;
  globalThis.DCPropsHD = { defs: { kitap: { w: 40, h: 44, anim: false, draw: (ctx, x, y, t) => { seen = { x, y, t }; ctx.fillStyle = '#123456'; ctx.fillRect(x, y, 1, 1); } } } };
  try {
    const hk = SC.scaledDims(40, 44, A.propScale('kitap'));
    assert.deepEqual(A.propDims('kitap'), { w: hk.w, h: hk.h, anim: false });
    const c = fakeCtx();
    A.drawPropAt(c.ctx, 'kitap', 100, 90, 0.5);
    assert.deepEqual(seen, { x: 100, y: 90, t: 0.5 }, 'HD alt-orta noktası yanlış');
    // Sol-üst çizim: alt-orta = x + w/2, y + h
    A.drawProp(c.ctx, 'kitap', 10, 20, 0);
    assert.deepEqual(seen, { x: 10 + 20, y: 20 + 44, t: 0 });
    // Bozuk HD çizimi sahneyi düşürmez
    globalThis.DCPropsHD = { defs: { kitap: { w: 10, h: 10, draw() { throw new Error('bozuk'); } } } };
    assert.doesNotThrow(() => A.drawPropAt(fakeCtx().ctx, 'kitap', 50, 50, 0));
  } finally { clearHd(); }
  // HD yokken eski çizim geri döner
  assert.deepEqual(A.propDims('kitap'), cat);
  assert.doesNotThrow(() => A.drawPropAt(fakeCtx().ctx, 'kitap', 50, 50, 0));
});

test('bilinmeyen eşya ve yuva: çizim yok, hata yok', () => {
  clearHd();
  assert.equal(A.propDims('yok-boyle'), null);
  const c = fakeCtx();
  A.drawScene(c.ctx, { colors: COLORS, slots: { 'shelf-a': 'yok-boyle', 'nope': 'kitap' }, tv: null, cut: [], skin: null, t: 0 });
  assert.ok(c.rec.every(inScene));
});

test('kaynak: Math.random ve innerHTML yok (sahne dosyaları)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const f of ['src/ui/showroom/showroom-art.js', 'src/ui/showroom/showroom-ui.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.equal(src.includes('Math.random'), false, `${f}: Math.random`);
    // Yalnız kullanım yasak (açıklama yorumundaki kelime sayılmaz)
    assert.equal(/\.innerHTML\s*[+]?=|insertAdjacentHTML\s*\(/.test(src), false, `${f}: HTML enjeksiyonu`);
  }
});

// ---- TV sehpası ve gölgesi: gövde sehpanın üst yüzeyine değer, ayaklar zemin satırına (P.ay-1) iner,
// gölge ayakların altında (zemin hizası). Tüm modeller aynı zemin çizgisini kullanır.
function cellsOf(fn) {
  const c = fakeCtx();
  fn(c.ctx);
  const m = new Map();
  for (const r of c.rec) for (let j = r.y; j < r.y + r.h; j++) for (let i = r.x; i < r.x + r.w; i++) m.set(i + ',' + j, r.a);
  return m;
}
const TMM = require('../src/shared/showroom-tvmodels');
const TVX0 = () => D.TV_POS.ax - D.TV_POS.w / 2;
const TVY0 = () => D.TV_POS.ay - D.TV_POS.h;

test('TV modern: gövde (son satır y0+37) sehpa üst yüzeyine (y0+38) değer; boyun boşluğu yok', () => {
  const x0 = TVX0(), y0 = TVY0();
  const m = cellsOf((ctx) => A.drawTv(ctx, x0, y0, 'araba', 0.3, true));
  for (const i of [x0 + 6, x0 + 20, x0 + 32, x0 + 46, x0 + 56]) {
    assert.ok(m.has(i + ',' + (y0 + 37)), `x=${i}: gövde alt satırı boş`);
    assert.ok(m.has(i + ',' + (y0 + 38)), `x=${i}: sehpa üst yüzeyi boş (boşluk)`);
  }
});

test('TV: her model ayaklarını zemin satırına (P.ay-1) indirir; hiçbiri havada kalmaz', () => {
  const P = D.TV_POS;
  for (const id of [null, ...TMM.IDS]) {
    const f = id ? TMM.frame(id) : null;
    const m = cellsOf((ctx) => A.drawTv(ctx, TVX0(), TVY0(), 'araba', 0.3, true, undefined, f || undefined));
    let maxRow = -1;
    for (const k of m.keys()) maxRow = Math.max(maxRow, Number(k.split(',')[1]));
    assert.equal(maxRow, P.ay - 1, `${id || 'modern'}: en alt çizim satırı ${maxRow}, zemin ${P.ay - 1}`);
  }
});

test('TV gölgesi: ayakların altında (satır >= P.ay), gövde/sehpa ile örtüşmez; ışık lekesi yerinde', () => {
  const P = D.TV_POS;
  const c = fakeCtx();
  A.drawScene(c.ctx, { colors: COLORS, slots: {}, tv: { on: true, ch: 'araba', tm: 'modern' }, cut: [], skin: null, t: 0 });
  // Gölge rengi: yalnız gölge fonksiyonu bu rengi kullanır (#0a0812)
  const tvShadow = c.rec.filter((r) => r.c === '#0a0812' && r.x >= TVX0() - 2 && r.x + r.w <= TVX0() + P.w + 2 && r.y >= P.ay - 12 && r.y < P.ay + 4);
  assert.ok(tvShadow.length > 0, 'TV gölgesi yok');
  for (const r of tvShadow) assert.ok(r.y >= P.ay, `TV gölgesi ayakların arkasında/yanında: ${JSON.stringify(r)}`);
  // Ayakların altında gölge var. TV 54x45'e dilimlendi: ayak merkezleri 156 ve 196 (eski 151 ve 200).
  for (const x of [156, 196]) assert.ok(tvShadow.some((r) => x >= r.x && x < r.x + r.w), `x=${x} altında gölge yok`);
});

test('duvar yuvası wall-c: pencerenin (150..199, sill 146..203) sağında; diğer yuvalarla çakışmaz; yeni kimlik ek', () => {
  const wc = D.SLOT_BY_ID['wall-c'];
  assert.ok(wc, 'wall-c yok');
  assert.equal(wc.kind, 'wall');
  assert.equal(wc.ay, 48, 'duvar yuvası ay=48');
  assert.ok(wc.ax - 24 >= 204, 'kutu pencere/sill (≤203) ile çakışıyor');
  assert.ok(wc.ax + 24 <= W, 'sahne dışına taşıyor');
  for (const s of D.SLOTS) {
    if (s.id === 'wall-c') continue;
    const hw = s.kind === 'shelf' ? 22 : 24, hgt = s.kind === 'shelf' ? 34 : 48;
    const a = { x0: wc.ax - 24, x1: wc.ax + 24, y0: wc.ay - 48, y1: wc.ay };
    const b = { x0: s.ax - hw, x1: s.ax + hw, y0: s.ay - hgt, y1: s.ay };
    assert.equal(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1, false, `wall-c ${s.id} ile çakışıyor`);
  }
  // Mevcut yuva kimlikleri değişmedi; konum yalnız floor-b'de 232 -> 240 (atari kabini)
  for (const [id, ax, ay] of [['wall-a', 50, 48], ['wall-b', 120, 48], ['shelf-a', 30, 83], ['shelf-b', 74, 83], ['shelf-c', 118, 83], ['floor-a', 30, 140], ['floor-b', 240, 140]]) {
    assert.deepEqual([D.SLOT_BY_ID[id].ax, D.SLOT_BY_ID[id].ay], [ax, ay], `${id} değişti`);
  }
});

test('wall-c yuvası: duvar eşyası için serbest konum duvar bölgesinde kenetlenir (yuva türü wall)', () => {
  const L = require('../src/shared/showroom-layout');
  const wc = D.SLOT_BY_ID['wall-c'];
  const duvar = D.PROPS.find((p) => p.kind === 'wall');
  assert.ok(duvar, 'duvar eşyası yok');
  // Kutu sahne dışına ya da raf/zemin bölgesine taşarsa duvar sınırına kenetlenir
  const r = L.clampToRegion('wall', wc.ax, wc.ay, duvar.w, duvar.h);
  assert.ok(r, 'kenetleme başarısız');
  assert.ok(r.y >= duvar.h && r.y <= L.SK - 4, `duvar dışı y=${r.y}`);
  assert.ok(r.x - Math.floor(duvar.w / 2) >= 0 && r.x + Math.ceil(duvar.w / 2) <= L.W, 'yatay taşma');
});

// ---- Sahne TV'si küçük (54x45), kanal resmi 1:1; zemin teması; floor-b ile atari kabini ----
// Harmanlanmış nihai piksel ('r,g,b').
function blended(draw) {
  const buf = new Map();
  const c = fakeCtx();
  draw(c.ctx);
  const rgb = (h) => [1, 3, 5].map((i) => parseInt((h.length === 4 ? '#' + [...h.slice(1)].map((q) => q + q).join('') : h).slice(i, i + 2), 16));
  for (const r of c.rec) {
    const q = rgb(r.c);
    for (let j = r.y; j < r.y + r.h; j++) for (let i = r.x; i < r.x + r.w; i++) {
      const o = buf.get(i + ',' + j) || [0, 0, 0];
      buf.set(i + ',' + j, o.map((v, k) => v * (1 - r.a) + q[k] * r.a));
    }
  }
  return (x, y) => buf.get(x + ',' + y);
}
const tvScene = (tv, colors) => (ctx) => A.drawScene(ctx, { colors: colors || COLORS, slots: {}, tv, cut: [], skin: null, t: 0.3 });

test('sahne TV: yükseklik ~%20 az; kanal resmi doğal çizimle piksel piksel aynı (satır/sütun kaybı yok)', () => {
  const P = D.TV_POS, T = A.TV_BOX;
  assert.deepEqual({ ...T }, { x: 149, y: 89, w: 54, h: 45 });
  assert.equal(T.y + T.h, P.ay, 'zemin çizgisi aynı');
  assert.ok(Math.abs(T.h / P.h - 0.8) < 0.02);
  for (const ch of D.TV_CHANNELS) {
    const nat = blended((ctx) => A.drawTv(ctx, 0, 0, ch.id, 0.3, true));
    const sc = blended(tvScene({ on: true, ch: ch.id, tm: 'modern' }));
    for (let y = 0; y < 22; y++) for (let x = 0; x < 34; x++) {
      assert.deepEqual(sc(T.x + 9 + 1 + x, T.y + 4 + 1 + y), nat(9 + 6 + x, 4 + 4 + y), `${ch.id} ${x},${y}`);
    }
  }
});

test('sahne TV: cam katmanı ekranın üstüne harmanlanır, kanalı silmez (tüplü TV şerit hatası)', () => {
  const T = A.TV_BOX;
  const base = blended(tvScene({ on: true, ch: 'test', tm: 'modern' }));
  for (const tm of ['tup', 'plazma']) {
    const m = blended(tvScene({ on: true, ch: 'test', tm }));
    for (let y = 0; y < 22; y++) for (let x = 0; x < 34; x++) {
      const a = base(T.x + 10 + x, T.y + 5 + y), b = m(T.x + 10 + x, T.y + 5 + y);
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[k] - b[k]) <= 255 * 0.08 + 1, `${tm} ${x},${y}: ${a} -> ${b}`);
    }
  }
});

test('zemin teması: koyu zeminde zeminden açık halka, açık zeminde yalnız koyu gölge', () => {
  const luma = (q) => 0.299 * q[0] + 0.587 * q[1] + 0.114 * q[2];
  const run = (floor) => {
    const col = { ...COLORS, floor, floor2: floor };
    const plain = blended((ctx) => A.drawScene(ctx, { colors: col, slots: {}, tv: null, cut: [], skin: null, t: 0 }));
    const item = blended((ctx) => A.drawScene(ctx, { colors: col, slots: { 'floor-a': 'gitar' }, tv: null, cut: [], skin: null, t: 0 }));
    const s = D.SLOT_BY_ID['floor-a'];
    let up = 0, down = 0;
    for (let y = s.ay; y < H; y++) for (let x = s.ax - 24; x < s.ax + 24; x++) {
      const d = luma(item(x, y)) - luma(plain(x, y));
      if (d > 3) up++; else if (d < -3) down++;
    }
    return { up, down };
  };
  const dark = run('#231820'), light = run('#8a5a3a');
  assert.ok(dark.up > 0 && dark.down > 0, JSON.stringify(dark));
  assert.ok(light.up === 0 && light.down > 0, JSON.stringify(light));
});

test('floor-b: kimlik aynı; hiçbir zemin eşyası varsayılan yerinde atari kabinine (RECT) binmez', () => {
  const R = require('../src/ui/showroom/showroom-atari').RECT, s = D.SLOT_BY_ID['floor-b'];
  assert.equal(s.kind, 'floor');
  // HD boyutlar: B grubu modülü yalnız window'a kaydeder (Node'da geçici window).
  globalThis.window = globalThis;
  try {
    require('../src/ui/showroom/showroom-props-hd-a'); require('../src/ui/showroom/showroom-props-hd-b');
  } finally { delete globalThis.window; }
  try {
    for (const p of D.PROPS.filter((q) => q.kind === 'floor')) {
      const w = A.propDims(p.id).w, x0 = s.ax - Math.floor(w / 2);
      assert.ok(x0 >= R.x + R.w, `${p.id}: sol ${x0} < kabin sağı ${R.x + R.w}`);
      assert.ok(x0 + w <= W, `${p.id} sahne dışında`);
    }
  } finally { clearHd(); }
});
