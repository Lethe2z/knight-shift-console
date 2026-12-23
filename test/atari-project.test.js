'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Tek izdüşüm sözleşmesi: tüm yatay/dikey konumlar project(ofs, e) üzerinden; kaçış noktası (80,44).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../src/ui/atari/atari-art');
const G = require('../src/ui/atari/atari-game-utils');

const ROOT = path.join(__dirname, '..');
const ART_SRC = fs.readFileSync(path.join(ROOT, 'src/ui/atari/atari-art.js'), 'utf8');
const VP = { x: 80, y: 44 };
const LANE_OFS = [-60, -45, -30, -15, 0, 15, 30, 45, 60];

test('proj: kaçış noktası (80,44) ve temas çizgisi e=0 için s=1, y=118', () => {
  assert.deepEqual(A.vanishingPoint, VP);
  const p = A.project(-45, 0);
  assert.equal(p.s, 1);
  assert.equal(p.y, 118);
  assert.equal(p.x, 35);
});

test('proj: her şerit çizgisi e büyüdükçe kaçış noktasına yakınsar', () => {
  for (const ofs of LANE_OFS) {
    let prev = Infinity;
    for (let e = 0; e <= 600; e += 3) {
      const p = A.project(ofs, e);
      const d = Math.hypot(p.x - VP.x, p.y - VP.y);
      assert.ok(d <= prev + 1e-9, `ofs=${ofs} e=${e}: kaçış noktasından uzaklaştı`);
      prev = d;
    }
    const far = A.project(ofs, 5000);
    assert.ok(Math.hypot(far.x - VP.x, far.y - VP.y) < 1, `ofs=${ofs}: uzakta kaçış noktasına yakın değil`);
  }
});

test('proj: farklı e değerlerinde her şerit çizgisinin noktaları aynı doğru üzerinde (kaçış noktasından geçer)', () => {
  for (const ofs of LANE_OFS) {
    for (let e = 0; e <= 150; e += 7) {
      const p = A.project(ofs, e);
      // Doğru: (x - 80) * (74) = ofs * (y - 44) (kaçış noktasına bağlı doğru)
      const lhs = (p.x - VP.x) * (A.projection.CONTACT_Y - VP.y);
      const rhs = ofs * (p.y - VP.y);
      assert.ok(Math.abs(lhs - rhs) < 1e-6, `ofs=${ofs} e=${e}: doğrusal değil (${lhs} vs ${rhs})`);
    }
    // Üç noktanın ardışık çarpımı sıfır (esdoğrusal)
    const a = A.project(ofs, 10);
    const b = A.project(ofs, 60);
    const c = A.project(ofs, 140);
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    assert.ok(Math.abs(cross) < 1e-6, `ofs=${ofs}: üç nokta esdoğrusal değil (${cross})`);
  }
});

test('proj: ölçek s ve ekran y monoton (e arttıkça s azalır, y yukarı çıkar)', () => {
  let prevS = Infinity;
  let prevY = Infinity;
  for (let e = 0; e <= 400; e += 1) {
    const p = A.project(0, e);
    assert.ok(p.s <= prevS + 1e-12, `e=${e}: s arttı`);
    assert.ok(p.y <= prevY + 1e-12, `e=${e}: y aşağı gitti`);
    assert.ok(p.y >= A.projection.HZ - 1e-9, `e=${e}: ufuk altında`);
    prevS = p.s;
    prevY = p.y;
  }
});

test('proj: yanal genişlik kaçış noktasına doğru daralır (yol kenarları yakınsar)', () => {
  let prev = Infinity;
  for (let e = 0; e <= 300; e += 5) {
    const w = A.project(60, e).x - A.project(-60, e).x;
    assert.ok(w <= prev + 1e-9, `e=${e}: yol genişledi`);
    prev = w;
  }
});

test('src: trafik, lamba, tabela, bariyer ve oyuncu konumu project kullanır (ikinci formül yok)', () => {
  const drawSrc = A.drawFrame.toString();
  assert.equal(/latF\(/.test(ART_SRC), false, 'latF kaldırılmalı (tek formül)');
  const section = (from, to) => {
    const i = drawSrc.indexOf(from);
    const j = drawSrc.indexOf(to, i + 1);
    assert.ok(i >= 0 && j > i, `bölüm bulunamadı: ${from}`);
    return drawSrc.slice(i, j);
  };
  assert.match(section("mark('lamps')", "mark('lampHalo')"), /project\(/);
  assert.match(section("mark('signs')", "mark('rain')"), /project\(/);
  assert.match(section("mark('traffic')", "mark('brakeGlow')"), /project\(/);
  assert.match(section("mark('player')", "mark('reflect')"), /project\(/);
  assert.match(section("mark('dashes')", "mark('lamps')"), /project\(/);
  assert.match(section("mark('barriers')", "mark('dashes')"), /project\(/);
});

// Gerekçe: görsel artık çarpışma kutusundan bağımsız (alçak ve geniş coupe). Kutu oyun modülünde 14x22 kalır;
// görsel kutudan geniş, şeritten dar olmalı ki yan şeritteki araçla üst üste binmesin.
test('proj: çarpışma kutusu 14x22 değişmedi; oyuncu görseli kutudan geniş, şeritten dar, alçak; plaka yok', () => {
  assert.equal(G.CAR_W, 14);
  assert.equal(G.CAR_H, 22);
  const w = A.PLAYER_ROWS[0].length;
  assert.ok(w >= G.CAR_W && w <= G.LANE_W - 6, `genişlik ${w}`);
  assert.ok(A.PLAYER_ROWS.length <= G.CAR_H && A.PLAYER_ROWS.length < w, 'coupe: genişlik yükseklikten büyük');
  for (const r of A.PLAYER_ROWS) {
    assert.equal(r.length, w, `satır uzunluğu: "${r}"`);
    assert.equal(r.replace(/G/g, 'V'), r.replace(/G/g, 'V').split('').reverse().join(''), 'cam parlaması dışında simetrik');
    assert.match(r, /^[obshgGprRkmxVCE.]+$/);
  }
  assert.ok(A.PLAYER_ROWS.some((r) => /[pr]/.test(r)), 'stop ışığı yok');
  assert.ok(A.PLAYER_ROWS.some((r) => /E/.test(r)), 'egzoz yok');
});

// Çizilen karede (yalnız dikdörtgenler) çizgilerin gerçekten kaçış noktasına gittiğini ölçer.
test('kare: yol kenarı, bariyer ve şerit kesikleri çizimde (80,44) noktasına yönelir; sahne x=80 eksenine simetrik', () => {
  const rec = [];
  const ctx = { fillStyle: '', fillRect(x, y, w, h) { rec.push({ x, y, w, h, c: this.fillStyle, l: layer }); } };
  let layer = '';
  for (const D of [0, 7, 15, 23]) {
    rec.length = 0;
    A.drawFrame(ctx, { theme: 'night', x: 65, roadOffset: D, cars: [] }, 0, { calm: true, onLayer: (n) => { layer = n; } });
    const dashes = rec.filter((r) => r.l === 'dashes');
    assert.ok(dashes.length > 20);
    for (const r of dashes) {
      const cy = r.y + r.h / 2;
      const cx = r.x + r.w / 2;
      const near = [-30, 0, 30].some((ofs) => Math.abs(cx - (80 + ofs * (cy - 44) / 74)) <= 1.3);
      assert.ok(near, `D=${D}: kesik kaçış doğrusunda değil ${JSON.stringify(r)}`);
      // Ufukta merkez kesik 1 px'tir; tek piksel iki sütun arasına ortalanamaz, bu yüzden yalnız o aynadan muaf.
      if (r.w === 1 && r.x === 80) { assert.ok(r.y < 70, 'yakında 1 px merkez kesik'); continue; }
      assert.ok(dashes.some((q) => q.y === r.y && q.w === r.w && q.x === 160 - r.x - r.w), 'kesik aynası yok');
    }
    // Bariyer rengi artık derinlik ve lamba ışığıyla değişir; renk yerine en alt satırdaki kesintisiz genişlik ölçülür.
    const foot = rec.filter((r) => r.l === 'barriers' && r.x < 40 && r.y <= 119 && r.y + r.h > 119 && r.h === 1).sort((a, b) => a.x - b.x);
    assert.ok(foot.length >= 2, 'bariyer ekranın alt kenarına ulaşmalı');
    for (let i = 1; i < foot.length; i++) assert.equal(foot[i].x, foot[i - 1].x + foot[i - 1].w, 'bariyer alt satırda delik');
    assert.ok(foot[foot.length - 1].x + foot[foot.length - 1].w - foot[0].x >= 12, 'bariyer alt satırda dar');
  }
});

test('proj: kaldırılan öğeler (kahverengi yol çizgisi) çizilmez; asfalt benekleri yalnız akan, silik ve calm modunda kapalı', () => {
  for (const theme of ['night', 'sunset']) {
    const th = A.THEMES[theme];
    assert.ok(!th.roadGlow, `${theme}: roadGlow kaldırılmalı`);
    // Eski sabit gri benek kaldırılmıştı; yeni benekler tasarım isteğiyle geldi: saydam, ayrı ve animasyonlu katmanda.
    const alpha = Number(/^rgba\(.*,\s*([\d.]+)\)$/.exec(th.speck)[1]);
    assert.ok(alpha <= 0.4, `${theme}: benek fazla belirgin`);
    const seen = new Set();
    const used = new Set();
    const ctx = { fillStyle: '', fillRect() { used.add(this.fillStyle); } };
    A.drawFrame(ctx, { theme, x: 65, roadOffset: 11, cars: [] }, 1, { calm: true, onLayer: (n) => seen.add(n) });
    assert.equal(seen.has('specks') || used.has(th.speck), false, `${theme}: calm iken benek çizildi`);
  }
});

function layerRects(layer, D) {
  const rec = [];
  let cur = '';
  const ctx = { fillStyle: '', fillRect(x, y, w, h) { if (cur === layer) rec.push({ x, y, w, h, c: this.fillStyle }); } };
  A.drawFrame(ctx, { theme: 'night', x: 65, roadOffset: D, cars: [] }, 0, { calm: true, onLayer: (n) => { cur = n; } });
  return rec;
}

test('kare: şerit kesikleri yamuk: aşağı indikçe genişler, uzakta 1 px, yakında en az 5 px', () => {
  for (const D of [0, 9, 18, 27]) {
    const rows = layerRects('dashes', D);
    for (const inLane of [(r) => r.x + r.w / 2 < 79, (r) => Math.abs(r.x + r.w / 2 - 80) <= 1]) {
      const lane = rows.filter(inLane).sort((a, b) => a.y - b.y);
      for (const r of lane.filter((q) => q.y < 54)) assert.equal(r.w, 1, 'ufukta 1 px');
      // Yuvarlama yan şeritte 1 px oynatabilir; daralma ondan büyük olamaz.
      for (let i = 1; i < lane.length; i++) assert.ok(lane[i].w >= lane[i - 1].w - 1, `D=${D}: yakında daraldı`);
    }
    const near = rows.filter((r) => r.y > 112);
    for (const r of near) assert.ok(r.w >= 5, `D=${D}: yakın kesik ince (${r.w})`);
  }
});

test('kare: bariyer dikmeleri kapağın üstüne çıkar ve uzaklaştıkça küçülür', () => {
  const heads = layerRects('barriers', 5).filter((r) => r.c === A.THEMES.night.postHi && r.x < 80).sort((a, b) => a.y - b.y);
  assert.ok(heads.length >= 3, 'en az üç dikme başlığı');
  for (let i = 1; i < heads.length; i++) {
    assert.ok(heads[i].w >= heads[i - 1].w && heads[i].x < heads[i - 1].x, 'yakın dikme daha geniş ve dışta');
    if (i > 1) assert.ok(heads[i].y - heads[i - 1].y > heads[i - 1].y - heads[i - 2].y, 'aralık yakında açılır');
  }
});

test('kare: orta kesik yan kesiklerle aynı satırlarda, x=80 simetrik ve ekranın alt kenarına kadar sürer', () => {
  for (const D of [0, 4, 9, 20, 27]) {
    const rows = layerRects('dashes', D);
    const cover = (inLane) => {
      const ys = new Set();
      for (const r of rows.filter(inLane)) for (let y = r.y; y < r.y + r.h; y++) ys.add(y);
      return [...ys].sort((a, b) => a - b);
    };
    const mid = cover((r) => Math.abs(r.x + r.w / 2 - 80) <= 1);
    assert.deepEqual(mid, cover((r) => r.x + r.w / 2 < 79), `D=${D}: orta ve sol kesik satırları farklı`);
    for (const r of rows.filter((q) => Math.abs(q.x + q.w / 2 - 80) <= 1 && q.w > 1)) assert.equal(r.x * 2 + r.w, 160);
    if (D === 4) assert.equal(mid[mid.length - 1], 119, 'kesik alt kenara ulaşmalı');
  }
});

test('kare: bariyer dikme ve reflektörleri yolla kayar, sokak lambası periyodunda (44) kendini yineler', () => {
  assert.deepEqual(layerRects('barriers', 5), layerRects('barriers', 49));
  for (let D = 5; D < 20; D += 1) assert.notDeepEqual(layerRects('barriers', D), layerRects('barriers', D + 1), `D=${D}: bariyer durdu`);
});

test('kare: oyuncunun stop yansıması yatay ince satırlardan oluşur (dikey alev şeridi yok) ve simetriktir', () => {
  const rec = [];
  let cur = '';
  const ctx = { fillStyle: '', fillRect(x, y, w, h) { if (cur === 'reflect') rec.push({ x, y, w, h }); } };
  A.drawFrame(ctx, { theme: 'night', x: 80, roadOffset: 5, cars: [] }, 0, { calm: false, onLayer: (n) => { cur = n; } });
  const ground = Math.round(A.project(0, 4).y);
  const wet = rec.filter((r) => r.y > ground);
  assert.ok(wet.length >= 8);
  for (const r of wet) {
    assert.equal(r.h, 1);
    assert.ok(wet.some((q) => q.y === r.y && q.w === r.w && q.x === 160 - r.x - r.w), 'yansıma aynası yok');
  }
});
