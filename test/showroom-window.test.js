'use strict';
// Çalıştır: node --test test/showroom-window.test.js
// Pencere dış manzarası (showroom-window.js): manzara YALNIZ camın içinde oynar; çerçeve ve cam dışı sabit.
// Bağlı oda çizimleri (showroom-rooms.js, showroom-art.js) da aynı kuralı uygular.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../src/shared/showroom-window');
const R = require('../src/shared/showroom-rooms');
const A = require('../src/ui/showroom/showroom-art');
// Tarayıcıdaki gibi: showroom-art.js ve showroom-rooms.js global DCPencere üzerinden çağırır.
globalThis.DCPencere = P;

// Sahte ctx: fillStyle/globalAlpha/fillRect; her dikdörtgen {x,y,w,h,c,a} olarak kaydedilir.
function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
  };
  return { ctx, rec };
}
const k = (r) => JSON.stringify(r);
const inBox = (b, r) => r.x >= b.x && r.y >= b.y && r.x + r.w <= b.x + b.w && r.y + r.h <= b.y + b.h;

// Manzara çağrıları: her piksel ve her koşu (x,y,w,h,c) ayrı kaydedilir.
function skyCalls(key, theme, t, reduced) {
  const px = [], runs = [];
  P.drawSky((x, y, c) => px.push({ x, y, w: 1, h: 1, c }), key, theme, t, reduced, (x, y, w, h, c) => runs.push({ x, y, w, h, c }));
  return { px, runs, all: px.concat(runs) };
}
const WINDOWED = ['varsayilan', 'ultima', 'ortacag', 'saray'];
const THEMES = ['gece', 'yilbasi', 'cyberpunk', 'orman', 'gunbatimi'];
// Tema güdümlü pencereler (varsayılan, ortaçağ, saray) tema listesiyle; ultima sabit manzara (tema yok).
const THEMED = ['varsayilan', 'ortacag', 'saray'];
const themesFor = (key) => (THEMED.includes(key) ? THEMES : [null]);
const TS = [0, 0.5, 2.7, 6.1, 9.4, 33.3];

test('a) pencereli oda listesi: varsayilan, ultima, ortacag, saray; somine/hippi pencere yok', () => {
  assert.deepEqual([...P.KEYS].sort(), [...WINDOWED].sort());
  assert.equal(P.drawSky(() => {}, 'somine', null, 0, false), false);
  assert.equal(P.drawSky(() => {}, 'hippi', null, 0, false), false);
  assert.equal(P.drawSky(null, 'saray', null, 0, false), false);
});

test('b) her cam manzarası t ile kare kare değişir (t=0 ve t=1.3 farklı; yeterli piksel)', () => {
  for (const key of WINDOWED) {
    for (const th of themesFor(key)) {
      const a = skyCalls(key, th, 0, false).all.map(k);
      const b = skyCalls(key, th, 1.3, false).all.map(k);
      assert.ok(a.length >= 40, `${key}/${th} çok az çizim: ${a.length}`);
      assert.notDeepEqual(a, b, `${key}/${th} t ile değişmiyor`);
    }
  }
});

test('c) her piksel ve koşu cam içinde; çerçeve/cam dışına asla taşmaz (tamsayı, sahne sınırında)', () => {
  for (const key of WINDOWED) {
    for (const th of themesFor(key)) {
      for (const t of TS) {
        for (const r of skyCalls(key, th, t, false).all) {
          assert.ok(Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.w) && Number.isInteger(r.h), `${key} tamsayı değil ${k(r)}`);
          for (let x = r.x; x < r.x + r.w; x++) {
            assert.ok(P.glassContains(key, x, r.y), `${key}/${th} t=${t} cam dışına taştı: ${k(r)}`);
          }
        }
      }
    }
  }
});

test('d) cam tamamen boyanır: t=0 çağrılarıyla camdaki her piksel kapsanır (boşluk yok)', () => {
  for (const key of WINDOWED) {
    const box = P.glassBox(key);
    const covered = new Set();
    for (const r of skyCalls(key, themesFor(key)[0], 0, false).all) {
      for (let x = r.x; x < r.x + r.w; x++) for (let y = r.y; y < r.y + r.h; y++) covered.add(x + ',' + y);
    }
    for (let y = box.y; y < box.y + box.h; y++) {
      for (let x = box.x; x < box.x + box.w; x++) {
        if (P.glassContains(key, x, y)) assert.ok(covered.has(x + ',' + y), `${key} camda boş piksel: ${x},${y}`);
      }
    }
  }
});

test('e) reduced=true: t değerinden bağımsız sabit kare; Düşük grafik (DCGfx.isHigh=false) da sabit', () => {
  for (const key of WINDOWED) {
    const th = themesFor(key)[0];
    assert.deepEqual(skyCalls(key, th, 0, true).all, skyCalls(key, th, 7.7, true).all, `${key} reduced sabit değil`);
  }
  const prev = globalThis.DCGfx;
  globalThis.DCGfx = { isHigh: () => false };
  try {
    for (const key of WINDOWED) {
      const th = themesFor(key)[0];
      assert.deepEqual(skyCalls(key, th, 0, false).all, skyCalls(key, th, 5.5, false).all, `${key} düşük grafikte sabit değil`);
    }
  } finally {
    if (prev === undefined) delete globalThis.DCGfx; else globalThis.DCGfx = prev;
  }
});

test('f) tema -> tür; bilinmeyen tema gece; oda -> tür; huzme rengi manzaraya uyumlu', () => {
  assert.equal(P.kindFor('varsayilan', 'gece'), 'gece');
  assert.equal(P.kindFor('varsayilan', 'cyberpunk'), 'yagmur');
  assert.equal(P.kindFor('varsayilan', 'yilbasi'), 'kar');
  assert.equal(P.kindFor('varsayilan', 'orman'), 'kus');
  assert.equal(P.kindFor('varsayilan', 'gunbatimi'), 'gunbatimi');
  assert.equal(P.kindFor('varsayilan', 'yok-boyle-tema'), 'gece');
  // Ortaçağ ve saray artık varsayılanla aynı tema eşlemesini izler; temasız (null) gece.
  assert.equal(P.kindFor('ortacag', null), 'gece', 'temasız ortaçağ gece olmalı');
  assert.equal(P.kindFor('saray', null), 'gece', 'temasız saray gece olmalı');
  assert.equal(P.kindFor('ortacag', 'cyberpunk'), 'yagmur');
  assert.equal(P.kindFor('saray', 'orman'), 'kus');
  assert.equal(P.kindFor('saray', 'yok-boyle-tema'), 'gece');
  assert.equal(P.kindFor('ultima', null), 'gunbatimi');
  assert.equal(P.kindFor('ultima', 'gece'), 'gunbatimi', 'ultima odası tema değerinden bağımsız');
  assert.equal(P.kindFor('ortacag', 'ultima'), 'gunbatimi', 'ultima teması ortaçağ penceresinde gün batımı');
  assert.equal(P.beamColor('varsayilan', 'gece'), '#9fa8ff', 'gece huzmesi ay ışığı (soğuk mavi-mor) olmalı');
  assert.equal(P.beamStyle('varsayilan', 'doom').k, 0.5, 'yağmur huzmesi yarı yoğunlukta');
  assert.equal(P.beamStyle('varsayilan', 'gunbatimi').dir, -1, 'gün batımında güneş sağda: leke sola kayar');
  assert.equal(P.beamColor('varsayilan', 'gunbatimi'), '#ffc07a', 'gün batımı huzmesi sıcak olmalı');
});

test('g) gece manzarası: yıldız kırpışır, hilal ay ve yanan pencereler var', () => {
  const a = skyCalls('varsayilan', 'gece', 0, false).all;
  const b = skyCalls('varsayilan', 'gece', 2.2, false).all;
  const moon = a.filter((r) => r.c === P.MOON_COLOR);
  const want = P.MOON.join('').split('#').length - 1;
  assert.equal(moon.length, want, 'ay 7x7 elle yazılmış hilal değil');
  for (const r of moon) assert.ok(P.glassContains('varsayilan', r.x, r.y), 'ay cam dışında');
  const stars = (list) => list.filter((r) => r.c === '#fff7d6').length;
  assert.ok(stars(a) > 0 && stars(b) > 0, 'parlayan yıldız yok');
  assert.notEqual(stars(a), stars(b), 'yıldız kırpışması yok');
  assert.ok(a.some((r) => r.c === '#b8c4e0'), 'şehirde yanan pencere yok');
});

test('h) glassContains: çerçeve/çerçeve dışı false; kemer içi true; kemer köşesi false', () => {
  assert.equal(P.glassContains('varsayilan', 150, 20), false);
  assert.equal(P.glassContains('varsayilan', 152, 8), true);
  assert.equal(P.glassContains('varsayilan', 197, 43), true);
  assert.equal(P.glassContains('varsayilan', 198, 43), false);
  assert.equal(P.glassContains('ultima', 175, 11), true);
  assert.equal(P.glassContains('ultima', 170, 11), false);
  assert.equal(P.glassContains('ultima', 175, 47), false);
});

test('i) ortaçağ ve saray: oda çizimi yalnız camın içinde değişir; çerçeve ve duvar sabit', () => {
  for (const id of ['ortacag', 'saray']) {
    const frames = [0, 1.9].map((t) => {
      const { ctx, rec } = fakeCtx();
      assert.equal(R.drawRoom(ctx, id, { t }), true);
      return rec;
    });
    const setA = new Set(frames[0].map(k));
    const setB = new Set(frames[1].map(k));
    const diff = frames[1].filter((r) => !setA.has(k(r))).concat(frames[0].filter((r) => !setB.has(k(r))));
    assert.ok(diff.length > 0, `${id} t ile değişmedi`);
    // Değişimler: camın içi (yeni manzara) ya da odanın mevcut animasyon kutuları (meşale, avize).
    const box = P.glassBox(id);
    for (const r of diff) {
      const ok = inBox(box, r) || R.ANIM[id].some((b) => inBox(b, r));
      assert.ok(ok, `${id} cam ve animasyon kutuları dışında değişti: ${k(r)}`);
    }
  }
});

test('j) default oda: iki kare arasında değişen her şey camın içinde; çerçeve ve duvar sabit', () => {
  const box = P.glassBox('varsayilan');
  const frame = (t) => {
    const { ctx, rec } = fakeCtx();
    A.drawRoom(ctx, {}, { theme: 'gece', t });
    return rec;
  };
  const f0 = frame(0), f1 = frame(1.3);
  const s0 = new Set(f0.map(k)), s1 = new Set(f1.map(k));
  const changed = f1.filter((r) => !s0.has(k(r))).concat(f0.filter((r) => !s1.has(k(r))));
  assert.ok(changed.length > 0, 'varsayılan oda t ile değişmiyor');
  for (const r of changed) assert.ok(inBox(box, r), `cam dışı değişti: ${k(r)}`);
});

test('k) default oda: duvarda huzme yok; zemin lekesi ufuktan 9 px aşağıda başlar; gece rengi serin', () => {
  const { ctx, rec } = fakeCtx();
  A.drawRoom(ctx, {}, { theme: 'gece', t: 0, reduced: true });
  const beam = P.beamColor('varsayilan', 'gece');
  const wall = rec.filter((r) => r.c === beam && r.y >= 49 && r.y <= 87);
  assert.equal(wall.length, 0, 'duvarda huzme kaldırılmalı');
  const floor = rec.filter((r) => r.c === beam);
  assert.ok(floor.length > 0, 'zemin lekesi yok');
  const minY = Math.min(...floor.map((r) => r.y));
  assert.equal(minY, 92 + 9, `zemin lekesi ufuktan ${minY - 92} px sonra başlıyor (9 bekleniyor)`);
  for (const r of floor) assert.ok(r.x >= 0 && r.x + r.w <= 256 && r.y + r.h <= 144, `leke sahne dışına taştı: ${k(r)}`);
});

test('m) zemin lekesi: 4 cam (2x2), ara satırda ışık yok, duvarda koyu renk yok; ultima zemin lekesi görünür', () => {
  const { ctx, rec } = fakeCtx();
  A.drawRoom(ctx, {}, { theme: 'gece', t: 0, reduced: true });
  const beam = P.beamColor('varsayilan', 'gece');
  const gap = rec.filter((r) => r.c === beam && r.y === 112 && r.x <= 175 && r.x + r.w > 175);
  assert.equal(gap.length, 0, 'ara gölge satırında ışık var');
  const floor = rec.filter((r) => r.c === beam && r.y >= 101 && r.y <= 124);
  assert.ok(floor.length > 40, 'zemin lekesi yok');
  const dark = rec.filter((r) => r.y >= 49 && r.y < 88 && r.c !== beam && r.c.startsWith('#0'));
  assert.ok(dark.length === 0 || dark.every((r) => r.x < 150 || r.x > 200), 'duvar huzmesinde koyu dither bandı var');
  const { ctx: c2, rec: r2 } = fakeCtx();
  A.drawRoom(c2, {}, { theme: 'ultima', t: 0, reduced: true });
  const ul = r2.filter((r) => r.y >= 101 && r.y <= 124 && r.x <= 200 && r.x + r.w > 150);
  assert.ok(ul.length > 40, 'ultima zemin lekesi çizilmiyor (ölü kod?)');
});

test('n) ghetto, miami, ortadunya: kendi manzarası (alacakaranlık, deniz gün batımı, dağ-kule); hepsi camın içinde ve animasyonlu', () => {
  const want = { ghetto: 'alacakaranlik', miami: 'denizgunbatimi', ortadunya: 'dagkule' };
  for (const th of Object.keys(want)) {
    assert.equal(P.kindFor('varsayilan', th), want[th], `${th} türü`);
    const a = skyCalls('varsayilan', th, 0, false).all;
    const b = skyCalls('varsayilan', th, 2.2, false).all;
    assert.ok(a.length > 0, `${th} manzara çizmiyor`);
    const box = P.glassBox('varsayilan');
    for (const r of a.concat(b)) assert.ok(inBox(box, r), `${th} cam dışına taştı: ${k(r)}`);
    const sa = new Set(a.map(k)), sb = new Set(b.map(k));
    assert.ok(b.some((r) => !sa.has(k(r))) || a.some((r) => !sb.has(k(r))), `${th} animasyonsuz`);
  }
});

// ---- Ortaçağ ve saray zemin lekesi (varsayılan odayla aynı kurallar, pencereye hizalı) ----

test('o) zemin geometrisi: pencere ortası ve yarı genişliği (varsayılan 175/23, ultima 175/21, ortaçağ 176/10, saray 184/10)', () => {
  assert.deepEqual(P.zeminGeometri('varsayilan'), { CX: 175, hw0: 23 });
  assert.deepEqual(P.zeminGeometri('ultima'), { CX: 175, hw0: 21 });
  assert.deepEqual(P.zeminGeometri('ortacag'), { CX: 176, hw0: 10 });
  assert.deepEqual(P.zeminGeometri('saray'), { CX: 184, hw0: 10 });
  assert.equal(P.zeminGeometri('somine'), null);
});

test('p) zemin lekesi: ufuktan 9 px aşağıda başlar, ara satır boş, sahne içinde; ortaçağ ve saray dahil', () => {
  for (const id of ['ortacag', 'saray']) {
    const { ctx, rec } = fakeCtx();
    assert.equal(R.drawRoom(ctx, id, { t: 0, reduced: true, theme: 'gece' }), true);
    const beam = P.beamColor(id, 'gece');
    const floor = rec.filter((r) => r.c === beam && r.y >= 92);
    assert.ok(floor.length > 40, `${id} zemin lekesi yok`);
    assert.equal(Math.min(...floor.map((r) => r.y)), 92 + 9, `${id} leke ufuktan 9 px sonra başlamıyor`);
    assert.equal(rec.filter((r) => r.c === beam && r.y === 92 + 9 + 11).length, 0, `${id} ara gölge satırında ışık var`);
    for (const r of floor) assert.ok(r.x >= 0 && r.x + r.w <= 256 && r.y + r.h <= 144, `${id} leke sahne dışına taştı: ${k(r)}`);
    // Duvarda huzme yok: zemin ufkundan (HZ) yukarıdaki huzme rengi yalnız pencere camında olabilir
    const wall = rec.filter((r) => r.c === beam && r.y < 92);
    for (const r of wall) assert.ok(P.glassContains(id, r.x, r.y), `${id} duvarda huzme: ${k(r)}`);
  }
});

test('q) zemin lekesi pencereye hizalı: ilk satır (y=101) pencere ortasından simetrik; ortaçağ 158..194, saray 166..202', () => {
  for (const id of ['ortacag', 'saray']) {
    const geo = P.zeminGeometri(id);
    const { ctx, rec } = fakeCtx();
    R.drawRoom(ctx, id, { t: 0, reduced: true, theme: 'gece' });
    const beam = P.beamColor(id, 'gece');
    const top = rec.filter((r) => r.c === beam && r.y === 101);
    const lo = Math.min(...top.map((r) => r.x)), hi = Math.max(...top.map((r) => r.x + r.w - 1));
    // Dama deseni dış sütunu her satırda boyamaz: kenar beklenen sınırdan en fazla 2 px içeride olabilir
    const want = geo.hw0 + 8;
    assert.ok(lo >= geo.CX - want && lo <= geo.CX - want + 2, `${id} sol kenar ${lo}`);
    assert.ok(hi <= geo.CX + want && hi >= geo.CX + want - 2, `${id} sağ kenar ${hi}`);
    // Haç (dikme) sütunu boş: pencere ortasındaki 2 px ayrım korunur
    assert.equal(top.filter((r) => r.x <= geo.CX && r.x + r.w - 1 >= geo.CX - 1).length, 0, `${id} dikme altında ışık`);
  }
});

test('r) zemin lekesi rengi ve yoğunluğu seçili temayı izler (gün batımı sıcak, temasız gece soğuk)', () => {
  const colorsOf = (id, theme) => {
    const { ctx, rec } = fakeCtx();
    R.drawRoom(ctx, id, { t: 0, reduced: true, theme });
    return new Set(rec.filter((r) => r.y >= 101 && r.y <= 124).map((r) => r.c));
  };
  for (const id of ['ortacag', 'saray']) {
    assert.ok(colorsOf(id, 'gunbatimi').has('#ffc07a'), `${id} gün batımı huzmesi yok`);
    assert.ok(colorsOf(id, null).has('#9fa8ff'), `${id} temasız gece huzmesi yok`);
    assert.ok(!colorsOf(id, 'gunbatimi').has('#9fa8ff'), `${id} gün batımında gece rengi kalmış`);
  }
});

test('s) tema yalnız pencereyi ve zemin lekesini değiştirir: duvar, eşya ve zemin aynı kalır', () => {
  for (const id of ['ortacag', 'saray']) {
    const box = P.glassBox(id);
    const geo = P.zeminGeometri(id);
    const sets = ['gece', 'gunbatimi', null].map((theme) => {
      const { ctx, rec } = fakeCtx();
      R.drawRoom(ctx, id, { t: 0, reduced: true, theme });
      const beams = new Set(['gece', 'gunbatimi'].map((th) => P.beamColor(id, th)));
      return rec.filter((r) => !inBox(box, r) && !(r.y >= 101 && beams.has(r.c))).map(k);
    });
    assert.ok(sets[0].length > 100, `${id} oda çizimi çok küçük`);
    assert.deepEqual(sets[1], sets[0], `${id} tema duvar/eşyayı değiştiriyor`);
    assert.deepEqual(sets[2], sets[0], `${id} temasız duvar/eşyayı değiştiriyor`);
    assert.ok(geo, `${id} geometri yok`);
  }
});

test('l) kaynak: Math.random, gradyan, yay ve innerHTML yok (pencere modülü)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/shared/showroom-window.js'), 'utf8');
  for (const bad of ['Math.random', 'createLinearGradient', 'createRadialGradient', '.arc(', 'innerHTML']) {
    assert.ok(!src.includes(bad), `yasak API: ${bad}`);
  }
});
