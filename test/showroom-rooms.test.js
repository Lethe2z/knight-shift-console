'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Vitrin odaları (showroom-rooms.js): hata atmadan çizim, determinizm, animasyon bölgeleri, sınırlar,
// geometri (zemin ufku, raf tahtası), palet/yasak kelime ve Math.random yokluğu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../src/shared/showroom-rooms');

// Sahte ctx: fillStyle, globalAlpha ve fillRect; her çağrı {x,y,w,h,c,a} olarak kaydedilir.
function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
  };
  return { ctx, rec };
}
function draw(id, opts) {
  const { ctx, rec } = fakeCtx();
  const ok = R.drawRoom(ctx, id, opts);
  assert.equal(ok, true, `${id} çizilmedi`);
  return rec;
}
const key = (r) => JSON.stringify(r);
function inAnim(r, id) {
  return R.ANIM[id].some((b) => r.x >= b.x && r.y >= b.y && r.x + r.w <= b.x + b.w && r.y + r.h <= b.y + b.h);
}

const SRC = fs.readFileSync(path.join(__dirname, '..', 'src/shared/showroom-rooms.js'), 'utf8');

test('a) IDS ve NAMES tutarlı; has doğru; bilinmeyen id false ve hiçbir şey çizmez', () => {
  assert.deepEqual([...R.IDS], ['somine', 'hippi', 'ortacag', 'saray']);
  assert.deepEqual(Object.keys(R.NAMES).sort(), [...R.IDS].sort());
  for (const id of R.IDS) {
    assert.equal(typeof R.NAMES[id], 'string');
    assert.ok(R.NAMES[id].length > 0);
    assert.equal(R.has(id), true);
    assert.ok(R.ANIM[id] && R.ANIM[id].length > 0, `${id} animasyon kutusu yok`);
  }
  assert.equal(R.has('yok'), false);
  assert.equal(R.has('__proto__'), false);
  const { ctx, rec } = fakeCtx();
  assert.equal(R.drawRoom(ctx, 'yok', { t: 1 }), false);
  assert.equal(R.drawRoom(ctx, undefined, {}), false);
  assert.equal(rec.length, 0);
});

test('b) her oda hata atmadan çizer; tüm dikdörtgenler sahne içinde ve tamsayı', () => {
  for (const id of R.IDS) {
    for (const t of [0, 1.7, 13.2]) {
      const rec = draw(id, { t });
      assert.ok(rec.length > 50, `${id} t=${t} çok az çizdi`);
      for (const r of rec) {
        assert.ok(r.w > 0 && r.h > 0, `${id} boş dikdörtgen: ${key(r)}`);
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 256 && r.y + r.h <= 144, `${id} taşma: ${key(r)}`);
        assert.ok(Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.w) && Number.isInteger(r.h), `${id} tamsayı değil: ${key(r)}`);
        assert.ok(r.a >= 0 && r.a <= 1, `${id} globalAlpha aralık dışı: ${r.a}`);
      }
    }
  }
});

test('c) determinizm: aynı t ve seçenek -> aynı çağrı dizisi', () => {
  for (const id of R.IDS) {
    const a = draw(id, { t: 2.5 }).map(key);
    const b = draw(id, { t: 2.5 }).map(key);
    assert.deepEqual(a, b, `${id} deterministik değil`);
  }
});

test('d) t değişince yalnız animasyon bölgelerindeki çizimler değişir (ve bir değişiklik var)', () => {
  for (const id of R.IDS) {
    const a = draw(id, { t: 0 });
    const b = draw(id, { t: 1.3 });
    const sa = new Set(a.map(key)), sb = new Set(b.map(key));
    const diff = [...a.filter((r) => !sb.has(key(r))), ...b.filter((r) => !sa.has(key(r)))];
    assert.ok(diff.length > 0, `${id}: t değişince hiçbir şey değişmedi`);
    for (const r of diff) {
      assert.ok(inAnim(r, id), `${id}: animasyon dışında değişen çizim ${key(r)}`);
    }
  }
});

test('e) reduced=true: t değerinden bağımsız (sabit kare)', () => {
  for (const id of R.IDS) {
    const a = draw(id, { t: 0, reduced: true }).map(key);
    const b = draw(id, { t: 5.9, reduced: true }).map(key);
    const c = draw(id, { t: 37, reduced: true }).map(key);
    assert.deepEqual(a, b, `${id} reduced t'ye bağlı`);
    assert.deepEqual(a, c, `${id} reduced t'ye bağlı`);
  }
});

test('f) geometri: duvar-zemin sınırı (y=HZ) ve supürgelik, raf tahtası SHELF_Y civarında', () => {
  const { HZ, SK, SHELF_Y } = R.GEOM;
  for (const id of R.IDS) {
    const rec = draw(id, { t: 0 });
    assert.ok(rec.some((r) => r.y === HZ && r.w === 256), `${id}: zemin ufku (y=${HZ}) yok`);
    assert.ok(rec.some((r) => r.y === SK && r.w === 256), `${id}: supürgelik (y=${SK}) yok`);
    const shelf = rec.find((r) => r.y >= SHELF_Y - 2 && r.y <= SHELF_Y + 3 && r.w >= 100 && r.h === 1);
    assert.ok(shelf, `${id}: raf tahtası SHELF_Y=${SHELF_Y} civarında yok`);
    // Duvar bölgesi (0..SK) üstünde zemin rengi olmamalı: duvar çizgileri y<SK içinde kalır
    const wallBottom = rec.filter((r) => r.y < SK && r.h > 0);
    assert.ok(wallBottom.length > 0);
  }
});

test('g) renk değerleri #hex; colors ile yalnız geçerli hex üzerine yazılır', () => {
  const HEX = /^#[0-9a-fA-F]{6}$/;
  for (const id of R.IDS) {
    const rec = draw(id, { t: 0 });
    for (const r of rec) assert.ok(HEX.test(r.c), `${id} hex değil: ${r.c}`);
  }
  const base = draw('somine', { t: 0 });
  const over = draw('somine', { t: 0, colors: { wall: '#123456', floor: 'kırmızı' } });
  assert.equal(over.length, base.length);
  assert.ok(over.some((r) => r.c === '#123456'), 'geçerli hex üzerine yazılmadı');
  const bad = draw('somine', { t: 0, colors: { floor: 'kırmızı' } });
  assert.deepEqual(bad.map(key), base.map(key), 'geçersiz hex yoksayılmalı');
});

test('h) Math.random, gradyan, yay/elips ve yumuşatma API\'leri kullanılmıyor', () => {
  assert.equal(SRC.includes('Math.random'), false);
  for (const bad of ['createLinearGradient', 'createRadialGradient', 'createPattern', 'beginPath', '.arc(', '.ellipse(', 'imageSmoothing', 'filter =', 'shadowBlur']) {
    assert.equal(SRC.includes(bad), false, `yasak API: ${bad}`);
  }
});

test('i) yasak kelime yok (marka / telif adları)', () => {
  const low = SRC.toLowerCase();
  const banned = ['ultima', 'zelda', 'nintendo', 'disney', 'pokemon', 'pokémon', 'minecraft', 'ghibli', 'harry potter', 'mario', 'sega', 'pixar'];
  for (const w of banned) assert.equal(low.includes(w), false, `yasak kelime: ${w}`);
});

test('j) önizleme: DCArt/DCSpritesHD yokken yalnız oda çizilir (items true olsa bile)', () => {
  const { ctx: c1, rec: r1 } = fakeCtx();
  assert.equal(R.preview(c1, 'hippi', { t: 0.5, items: true }), true);
  const plain = draw('hippi', { t: 0.5 });
  assert.deepEqual(r1.map(key), plain.map(key));
  const { ctx: c2, rec: r2 } = fakeCtx();
  assert.equal(R.preview(c2, 'yok', { items: true }), false);
  assert.equal(r2.length, 0);
});

test('k) önizleme yardımcısı: DCArt sahtesi varken eşyaları ve karakterleri çağırır', () => {
  const calls = [];
  const fakeArt = {
    propDims: () => ({ w: 20, h: 20 }),
    shadow: (...a) => calls.push(['shadow', ...a.slice(0, 1)]),
    drawPropAt: (ctx, id, ax, ay) => calls.push(['prop', id, ax, ay]),
    drawTv: (ctx, x, y, ch, t, on) => calls.push(['tv', x, y, ch, on]),
  };
  const fakeSH = { draw: (ctx, who, skin, x, y) => calls.push(['sprite', who, skin, x, y]) };
  const { ctx } = fakeCtx();
  // Önizleme modülleri globalThis (node'da g) üzerinden okur: geçici olarak yerleştir
  globalThis.DCArt = fakeArt;
  globalThis.DCSpritesHD = fakeSH;
  try {
    assert.equal(R.preview(ctx, 'saray', { t: 0, items: true }), true);
  } finally {
    delete globalThis.DCArt;
    delete globalThis.DCSpritesHD;
  }
  const props = calls.filter((c) => c[0] === 'prop').map((c) => c[1]);
  assert.deepEqual(props.sort(), ['kilic', 'lamba', 'kristal', 'kitap', 'neon', 'robot-yardimci', 'teleskop'].sort());
  assert.ok(calls.some((c) => c[0] === 'tv' && c[3] === 'uzay'));
  assert.ok(calls.some((c) => c[0] === 'sprite' && c[1] === 'knight'));
  assert.ok(calls.some((c) => c[0] === 'sprite' && c[1] === 'chicken'));
});

test('l) raf-supürgelik arası duvar bandı: x=60, y=85..87 üzerinde raf tahtası yok; raf destek konsolları var', () => {
  const { SHELF_Y, SK } = R.GEOM;
  for (const id of R.IDS) {
    const rec = draw(id, { t: 0 });
    // Uzun ve ince bir raf tahtası bu bantta (x=60) çizilmemeli
    const boards = rec.filter((r) => r.w >= 100 && r.h <= 4 && r.y <= SHELF_Y + 2 && r.y + r.h > SHELF_Y + 2 && r.x <= 60 && r.x + r.w > 60);
    assert.equal(boards.length, 0, `${id}: raf tahtası duvar bandına taşıyor`);
    // Raf altındaki iki destek konsolu (rafı duvara bağlar): y=SHELF_Y+2..SK-1 aralığında
    const consoles = rec.filter((r) => r.y === SHELF_Y + 2 && r.h === 3 && r.w === 6);
    assert.equal(consoles.length, 2, `${id}: destek konsolu sayısı 2 değil`);
    assert.ok(consoles.every((r) => r.y + r.h <= SK), `${id}: konsol supürgeliğe taşıyor`);
  }
});

test('m) hippi: pencere/pano yok; neon duvar halısı HALI alanında; krem kâğıt yok', () => {
  const rec = draw('hippi', { t: 0 });
  const H = R.HALI;
  assert.ok(H && H.x === 152 && H.y === 4 && H.w === 50 && H.h === 42, 'halı alanı beklenenden farklı');
  assert.equal(rec.some((r) => r.x === 156 && r.y === 6 && r.w === 50 && r.h === 40), false, 'eski pano çerçevesi hâlâ var');
  assert.equal(rec.some((r) => r.c === '#f4e1b0' && r.w === 46 && r.h === 36), false, 'krem poster kâğıdı hâlâ var');
  const NEON = ['#ff2fd6', '#2ff6ff', '#b6ff2f', '#ffe62f'];
  const inHali = rec.filter((r) => r.x >= H.x - 1 && r.x + r.w <= H.x + H.w + 1 && r.y >= H.y - 1 && r.y + r.h <= H.y + H.h + 2);
  const neon = inHali.filter((r) => NEON.includes(r.c));
  assert.ok(neon.length > 150, `halıda neon piksel az: ${neon.length}`);
  // Minderler y<=138 içinde kalır
  const cush = rec.filter((r) => r.y >= 120 && r.y + r.h > 138 && r.x >= 50 && r.x < 220 && r.h > 1);
  assert.equal(cush.length, 0, 'minder alt sınırdan taşıyor');
});

// Son yazılan renk (üst üste çizimler dahil): halı alanındaki her pikselin nihai rengi.
function finalPixels(rec, box) {
  const m = new Map();
  for (const r of rec) {
    for (let j = r.y; j < r.y + r.h; j++) {
      for (let i = r.x; i < r.x + r.w; i++) {
        if (i >= box.x && i < box.x + box.w && j >= box.y && j < box.y + box.h) m.set(i + ',' + j, r);
      }
    }
  }
  return m;
}

test('m2) hippi halı: nihai piksel renkleri yalnız neon/mor/beyaz/çerçeve tonları (karışım yok)', () => {
  const H = R.HALI;
  const NEON = ['#ff2fd6', '#2ff6ff', '#b6ff2f', '#ffe62f'];
  const box = { x: H.x - 1, y: H.y - 1, w: H.w + 2, h: H.h + 2 };
  for (const t of [0, 0.7, 3.1]) {
    const px = finalPixels(draw('hippi', { t }), box);
    assert.ok(px.size > 0);
    for (const [k, r] of px) {
      const ok = NEON.includes(r.c) || ['#2a0f3a', '#ffffff', '#140a18'].includes(r.c);
      assert.ok(ok, `halıda beklenmeyen nihai renk ${r.c} @${k} (t=${t})`);
    }
  }
});

test('m3) hippi: parıltı ve nabız t ile değişir (wall alanında); reduced=true sabit kare', () => {
  const a = draw('hippi', { t: 0.2 }), b = draw('hippi', { t: 1.9 });
  const sb = new Set(b.map(key));
  assert.ok(a.some((r) => !sb.has(key(r))), 'parıltı/nabız t ile değişmiyor');
  const r1 = draw('hippi', { t: 0.2, reduced: true }), r2 = draw('hippi', { t: 9, reduced: true });
  assert.deepEqual(r1.map(key), r2.map(key), 'reduced=true iken kare sabit değil');
  // reduced iken de halı görünür (statik)
  assert.ok(r1.some((r) => r.c === '#ff2fd6' && r.x >= 152 && r.x < 202), 'hareket kapalıyken halı yok');
});

test('m4) hippi düşük grafik kalitesi: halı alanında yıldız ve nabız yok (statik); yüksekte animasyon var', () => {
  const H = R.HALI;
  const box = { x: H.x - 4, y: 0, w: H.w + 8, h: 52 };
  const rugOf = (rec) => finalPixels(rec, box);
  const same = (a, b) => {
    if (a.size !== b.size) return false;
    for (const [k, r] of a) { const q = b.get(k); if (!q || q.c !== r.c || q.a !== r.a) return false; }
    return true;
  };
  globalThis.DCGfx = { isHigh: () => false };
  try {
    assert.ok(same(rugOf(draw('hippi', { t: 0.2 })), rugOf(draw('hippi', { t: 1.9 }))), 'düşük kalitede halı bölgesi animasyonlu');
    assert.ok(draw('hippi', { t: 0.2 }).some((r) => r.c === '#ff2fd6'), 'düşük kalitede halı da yok');
  } finally {
    delete globalThis.DCGfx;
  }
  // Yüksek kalitede aynı bölge t ile değişir (yıldızlar/nabız)
  assert.equal(same(rugOf(draw('hippi', { t: 0.2 })), rugOf(draw('hippi', { t: 1.9 }))), false, 'yüksek kalitede animasyon yok');
});

test('m5) hippi ANIM kutusu duvarın tamamını kapsar (yıldızlar ve halka için); diğer odalar değişmedi', () => {
  const wall = R.ANIM.hippi.find((b) => b.x === 0 && b.y === 0 && b.w === 256 && b.h === 88);
  assert.ok(wall, 'hippi duvar animasyon kutusu yok');
  for (const id of ['somine', 'ortacag', 'saray']) assert.ok(R.ANIM[id].length > 0, id);
});

test('n) ortaçağ zemini: taş döşeme; 1x1 zemin noktaları (saman noktaları) yok, derz çizgileri var', () => {
  const { HZ } = R.GEOM;
  const rec = draw('ortacag', { t: 0 });
  // Zemin lekesinin (pencere ışığı, temasız gece rengi) 1x1 damaları saman noktası sayılmaz
  const light = require('../src/shared/showroom-window').beamColor('ortacag', null);
  const dots = rec.filter((r) => r.y >= HZ && r.w === 1 && r.h === 1 && r.c !== light);
  assert.equal(dots.length, 0, `zeminde ${dots.length} nokta var`);
  const joints = rec.filter((r) => r.y >= HZ && r.w === 1 && r.h >= 2);
  assert.ok(joints.length > 20, 'taş derz çizgileri yok');
});

test('o) saray avizesi wall-b kutusuyla (x 100..140, y 0..48) çakışmaz: altın/mum öğeleri y<=14 bandında', () => {
  const gold = ['#d6a646', '#8a6428', '#fff3e0', '#ffb347', '#fff7d6'];
  const rec = draw('saray', { t: 0 });
  const bad = rec.filter((r) => gold.includes(r.c) && r.x < 140 && r.x + r.w > 100 && r.y < 48 && r.y + r.h > 15);
  assert.equal(bad.length, 0, `avize wall-b kutusuna taşıyor: ${bad.map(key).slice(0, 3).join(' ')}`);
});

// Kılıç panosu (Şömine): x 156..193, y 10..40 içinde; wall-a (30..70) ve wall-b (100..140, y 0..48) dışında.
test('p) şömine kılıç dekoru: yalnız pano bölgesinde; wall-a/wall-b kutularını ortmaz', () => {
  const sword = ['#c9d2dc', '#eef3f7', '#7d8794', '#b08a3a', '#7a2e2e'];
  const rec = draw('somine', { t: 0 }).filter((r) => sword.includes(r.c));
  assert.ok(rec.length > 40, `kılıç/kalkan çizimi az: ${rec.length}`);
  for (const r of rec) {
    assert.ok(r.x >= 156 && r.x + r.w <= 200 && r.y >= 10 && r.y + r.h <= 46, `pano dışı: ${key(r)}`);
    const inA = r.x < 70 && r.x + r.w > 30 && r.y < 48 && r.y + r.h > 0;
    const inB = r.x < 140 && r.x + r.w > 100 && r.y < 48 && r.y + r.h > 0;
    assert.equal(inA || inB, false, `wall yuvasını ortuyor: ${key(r)}`);
  }
});

// Hippi duvar deseni: seyrek ve düşük kontrast; elmas rengi duvar-ikincil karışımı, tam ikincil ton yok.
test('q) hippi duvar deseni sakin: tam wall2 tonu yok, karışım elmas rengi var', () => {
  const rec = draw('hippi', { t: 0 });
  assert.equal(rec.some((r) => r.c === '#7d4a9a'), false, 'duvar deseninde tam wall2 tonu var');
  assert.ok(rec.some((r) => r.c === '#5a3272'), 'elmas karışım rengi yok');
});

// Ortaçağ meşale hale: üç kademe (farklı alfalar), kare tek blok yok.
test('r) ortaçağ meşale halesi basamaklı: en az üç alfa kademesi, kare blok yok', () => {
  const rec = draw('ortacag', { t: 0 });
  const halo = rec.filter((r) => r.c === '#ffb347' && r.a < 1 && r.x >= 137 && r.x < 163 && r.y >= 43 && r.y < 69);
  assert.ok(halo.length > 40, `hale az: ${halo.length}`);
  const alphas = new Set(halo.map((r) => r.a));
  assert.ok(alphas.size >= 3, `alfa kademesi ${alphas.size} < 3`);
  assert.equal(halo.some((r) => r.w >= 8 && r.h >= 8), false, 'kare tek blok var');
  // İç kademe dıştakinden dar: en geniş satır alfası düşük olan kademeden büyük olmamalı
  const widthAt = (a) => Math.max(...halo.filter((r) => r.a === a).map((r) => r.w));
  const as = [...alphas].sort((u, v) => u - v);
  assert.ok(widthAt(as[0]) >= widthAt(as[as.length - 1]), 'dış kademe iç kademeden dar');
});

// Önizleme varyant modu: opts.variants true ve DCVariants varsa lamba varyantla çizilir (drawPropAt çağrılmaz).
test('s) önizleme variants=true: shelf-b lambası DCVariants ile çizilir; false iken normal', () => {
  require('../src/ui/showroom/showroom-variants');
  const calls = [];
  const fakeArt = {
    propDims: () => ({ w: 20, h: 20 }),
    shadow: () => {},
    drawPropAt: (ctx, id) => calls.push(['prop', id]),
    drawTv: (ctx, x, y, ch, t, on) => calls.push(['tv', ch]),
  };
  globalThis.DCArt = fakeArt;
  try {
    const { ctx: c1 } = fakeCtx();
    R.preview(c1, 'saray', { t: 0, items: true, variants: true });
    const withVar = calls.filter((c) => c[0] === 'prop').map((c) => c[1]);
    assert.equal(withVar.includes('lamba'), false, 'varyantta lamba normal çizildi');
    assert.ok(withVar.includes('kristal'), 'varyantı olmayan kristal eksik');
    assert.equal(withVar.includes('kitap'), false, 'saray kitap varyantı kullanılmadı');
    calls.length = 0;
    const { ctx: c2 } = fakeCtx();
    R.preview(c2, 'saray', { t: 0, items: true });
    const plain = calls.filter((c) => c[0] === 'prop').map((c) => c[1]);
    assert.ok(plain.includes('lamba'), 'varsayılan modda lamba yok');
  } finally {
    delete globalThis.DCArt;
    delete globalThis.DCVariants;
  }
});

test('t) hippi halo: halı dışında kademeli magenta/cyan parıltı (6-10 px), uzaklaştıkça soluk; hareket azaltmada sabit', () => {
  const H = R.HALI, y = H.y + 20;
  const at = (rec, x) => rec.filter((r) => r.a < 1 && r.h === 1 && r.y === y && x >= r.x && x < r.x + r.w).pop();
  const rec = draw('hippi', { t: 0, reduced: true });
  const a = [2, 4, 6, 8, 10].map((d) => at(rec, H.x - 1 - d));
  assert.ok(a.every(Boolean), 'halo 10 px boyunca kesintisiz');
  for (let i = 1; i < a.length; i++) assert.ok(a[i].a < a[i - 1].a, 'alfa dışa doğru azalır');
  assert.equal(a[0].c, '#ff2fd6'); assert.equal(a[4].c, '#2ff6ff');
  assert.equal(at(rec, H.x - 14), undefined, 'halo sınırlı');
  assert.deepEqual(draw('hippi', { t: 7, reduced: true }).map(key), rec.map(key));
});
