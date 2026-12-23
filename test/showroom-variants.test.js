'use strict';
// Çalıştır: node --test test/   (proje klasöründen)
// Vitrin oda varyantları (showroom-variants.js): tablo boyutları, kutu sınırı, sert piksel, determinizm,
// animasyon kuralı, bilinmeyen girdi, TV gövdesi (ekran penceresi dokunulmaz), Düşük kalite kapısı,
// yasak kelime, Math.random yokluğu ve index.html sıralaması.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const V = require('../src/ui/showroom/showroom-variants');
const D = require('../src/shared/showroom-data');
const HA = require('../src/ui/showroom/showroom-props-hd-a');
const HB = require('../src/ui/showroom/showroom-props-hd-b');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src/ui/showroom/showroom-variants.js'), 'utf8');
const NORMAL = Object.assign({}, HA.defs, HB.defs);
const SCR = { x: 9, y: 4, w: 46, h: 30 };

// Sahte ctx: fillStyle ve fillRect; her çağrı kaydedilir.
function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle }); },
  };
  return { ctx, rec };
}

// Tüm varyant girdileri: [propId, roomId, def].
function entries() {
  const out = [];
  for (const p of Object.keys(V.table)) {
    for (const r of Object.keys(V.table[p])) out.push([p, r, V.table[p][r]]);
  }
  return out;
}

// Eşya kutusu: (x,y) alt-orta; kutu x-floor(w/2)..x+ceil(w/2)-1, y-h..y-1.
function propRect(w, h, x, y) {
  const L = x - Math.floor(w / 2), T = y - h;
  return { x0: L, y0: T, x1: L + w, y1: T + h };
}

test('tablo girdileri normal HD eşyayla w/h/anim bakımından birebir aynı', () => {
  for (const [p, r, def] of entries()) {
    const n = NORMAL[p];
    assert.ok(n, `normal HD yok: ${p}`);
    assert.equal(def.w, n.w, `w uyuşmuyor: ${p}/${r}`);
    assert.equal(def.h, n.h, `h uyuşmuyor: ${p}/${r}`);
    const cat = D.PROPS.find((q) => q.id === p);
    assert.ok(cat, `vitrin-data'da yok: ${p}`);
    assert.equal(def.w, cat.w, `katalog w uyuşmuyor: ${p}/${r}`);
    assert.equal(def.h, cat.h, `katalog h uyuşmuyor: ${p}/${r}`);
    assert.equal(def.anim, cat.anim, `anim uyuşmuyor: ${p}/${r}`);
    assert.equal(typeof def.draw, 'function');
  }
});

test('her varyant hata atmadan çizer, boş değil, yalnız 1x1 sert piksel kullanır', () => {
  for (const [p, r, def] of entries()) {
    for (const t of [0, 1.3]) {
      const { ctx, rec } = fakeCtx();
      assert.doesNotThrow(() => def.draw(ctx, 100, 80, t), `çizim hatası: ${p}/${r}`);
      assert.ok(rec.length > 0, `boş çizim: ${p}/${r}`);
      for (const q of rec) assert.ok(q.w === 1 && q.h === 1, `sert piksel değil: ${p}/${r}`);
    }
  }
});

test('tüm fillRect kutu sınırları içinde (tasma yok)', () => {
  for (const [p, r, def] of entries()) {
    const { ctx, rec } = fakeCtx();
    const x = 100, y = 80;
    def.draw(ctx, x, y, 0.7);
    const b = propRect(def.w, def.h, x, y);
    for (const q of rec) {
      assert.ok(q.x >= b.x0 && q.x + q.w <= b.x1, `yatay tasma: ${p}/${r} x=${q.x}`);
      assert.ok(q.y >= b.y0 && q.y + q.h <= b.y1, `dikey tasma: ${p}/${r} y=${q.y}`);
    }
  }
});

test('determinizm: aynı girdi aynı çıktı', () => {
  for (const [p, r, def] of entries()) {
    const a = fakeCtx(), b = fakeCtx();
    def.draw(a.ctx, 60, 70, 2.5);
    def.draw(b.ctx, 60, 70, 2.5);
    assert.deepEqual(a.rec, b.rec, `determinizm bozuk: ${p}/${r}`);
  }
});

test('anim=true varyantlar t ile değişir; anim=false varyantlar sabit', () => {
  for (const [p, r, def] of entries()) {
    const a = fakeCtx(), b = fakeCtx();
    def.draw(a.ctx, 60, 70, 0);
    def.draw(b.ctx, 60, 70, 1.3);
    const same = JSON.stringify(a.rec) === JSON.stringify(b.rec);
    if (def.anim) assert.equal(same, false, `anim=true ama t ile değişmiyor: ${p}/${r}`);
    else assert.equal(same, true, `anim=false ama t ile değişiyor: ${p}/${r}`);
  }
});

test('bilinmeyen oda/eşya/girdi null; yasak oda ve eşya yok', () => {
  assert.equal(V.get('lamba', 'bilinmeyen'), null);
  assert.equal(V.get('bilinmeyen', 'hippi'), null);
  assert.equal(V.get('kitap', 'somine'), null);
  assert.equal(V.get('teleskop', 'hippi'), null);
  assert.equal(V.get('lamba'), null);
  assert.equal(V.get(), null);
  assert.equal(V.get(null, null), null);
  assert.equal(V.has('lamba', 'bilinmeyen'), false);
  assert.equal(V.has('lamba', 'hippi'), true);
  assert.equal(V.get('lamba', 'hippi'), V.table.lamba.hippi);
});

test('robot-yardimci, tavuk ve sovalye için varyant yok', () => {
  for (const p of ['robot-yardimci', 'tavuk', 'sovalye']) {
    for (const r of V.IDS) assert.equal(V.get(p, r), null, `${p}/${r} varyant olmamalı`);
    assert.equal(V.table[p], undefined, `${p} tabloda olmamalı`);
  }
});

test('list() tablodaki tüm çiftleri döner', () => {
  const l = V.list();
  assert.equal(l.length, entries().length);
  for (const { propId, roomId } of l) assert.ok(V.get(propId, roomId));
});

test('tvFrame: her oda için gövde; bilinmeyen oda null; kutu 64x56 içinde, ekran penceresi boş', () => {
  assert.equal(V.tvFrame('bilinmeyen'), null);
  assert.equal(V.tvFrame(), null);
  for (const r of V.IDS) {
    const f = V.tvFrame(r);
    assert.ok(f, `tvFrame yok: ${r}`);
    const x = 20, y = 30;
    const { ctx, rec } = fakeCtx();
    assert.doesNotThrow(() => f.draw(ctx, x, y, 64, 56, 0));
    assert.ok(rec.length > 0, `boş TV gövdesi: ${r}`);
    for (const q of rec) {
      assert.ok(q.w === 1 && q.h === 1, `sert piksel değil: TV/${r}`);
      assert.ok(q.x >= x && q.x < x + 64 && q.y >= y && q.y < y + 56, `TV kutu dışı: ${r}`);
      const li = q.x - x, lj = q.y - y;
      const inScr = li >= SCR.x && li < SCR.x + SCR.w && lj >= SCR.y && lj < SCR.y + SCR.h;
      assert.equal(inScr, false, `ekran penceresine çizim: ${r} (${li},${lj})`);
    }
    const again = fakeCtx();
    f.draw(again.ctx, x, y, 64, 56, 0);
    assert.deepEqual(again.rec, rec, `TV determinizm bozuk: ${r}`);
  }
});

test('Düşük kalite (DCGfx.isHigh=false): get ve tvFrame null; Yüksek kalitede varyant var', () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'DCGfx');
  const prev = globalThis.DCGfx;
  try {
    globalThis.DCGfx = { isHigh: () => false };
    assert.equal(V.get('lamba', 'hippi'), null);
    assert.equal(V.has('neon', 'saray'), false);
    for (const r of V.IDS) assert.equal(V.tvFrame(r), null);
    globalThis.DCGfx = { isHigh: () => true };
    assert.ok(V.get('lamba', 'hippi'));
    assert.ok(V.tvFrame('hippi'));
  } finally {
    if (had) globalThis.DCGfx = prev; else delete globalThis.DCGfx;
  }
});

test('strip önizlemesi hata atmadan çalışır (DCArt yoksa TV normal satırı atlanır)', () => {
  const { ctx, rec } = fakeCtx();
  const w = V.strip(ctx, 0, 0, { t: 0.5 });
  assert.equal(typeof w, 'number');
  assert.ok(w > 0);
  assert.ok(rec.length > 0);
});

test('yasak marka kelimesi ve Math.random yok', () => {
  const low = SRC.toLowerCase();
  for (const bad of ['ultima', 'nintendo', 'sega', 'sony', 'pokemon', 'disney', 'final fantasy', 'zelda', 'mario']) {
    assert.equal(low.includes(bad), false, `yasak kelime: ${bad}`);
  }
  assert.equal(SRC.includes('Math.random'), false);
  assert.equal(SRC.includes('createRadialGradient'), false);
  assert.equal(SRC.includes('createLinearGradient'), false);
});

test('index.html: showroom-variants.js satırı showroom-rooms.js sonrası, showroom-art.js öncesi', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/ui/index.html'), 'utf8');
  const lines = html.split(/\r?\n/);
  const iv = lines.findIndex((l) => l.includes('src="showroom/showroom-variants.js"'));
  const ir = lines.findIndex((l) => l.includes('src="../shared/showroom-rooms.js"'));
  const ia = lines.findIndex((l) => l.includes('src="showroom/showroom-art.js"'));
  assert.ok(iv >= 0, 'showroom-variants.js script satırı yok');
  assert.equal(lines[iv].trim(), '<script src="showroom/showroom-variants.js"></script>');
  assert.ok(ir >= 0 && iv > ir, 'vitrin-variants vitrin-rooms sonrasında olmalı');
  assert.ok(ia >= 0 && iv < ia, 'vitrin-variants vitrin-art öncesinde olmalı');
});

// Hippi plak yığını: 28x20 (normal kitapla aynı), kutu içinde; siyah ağırlıklı, renkli etiket ve kenar vurgusu var.
test('hippi kitap varyantı: plak yığını, w/h aynı, kutu içinde, siyah disk ve pembe etiket', () => {
  const def = V.table.kitap.hippi;
  assert.equal(def.w, 28);
  assert.equal(def.h, 20);
  const x = 100, y = 80;
  const { ctx, rec } = fakeCtx();
  def.draw(ctx, x, y, 0);
  const b = propRect(28, 20, x, y);
  for (const q of rec) {
    assert.ok(q.x >= b.x0 && q.x + q.w <= b.x1 && q.y >= b.y0 && q.y + q.h <= b.y1, `kutu dışı: ${q.x},${q.y}`);
  }
  const blacks = rec.filter((q) => q.c === '#15151c' || q.c === '#101016').length;
  assert.ok(blacks > rec.length * 0.5, `siyah plak ağırlığı az: ${blacks}/${rec.length}`);
  assert.ok(rec.some((q) => q.c === '#ff4fa3'), 'pembe etiket yok');
  assert.ok(rec.some((q) => q.c === '#3a3a44'), 'yiv halkaları yok');
});

// Saray lamba (kristal avize): 28x44, altın gövde ve açık mavi kristal damlalar, sert kontur.
test('saray lamba varyantı: w/h 28x44, altın gövde ve kristal renkleri var', () => {
  const def = V.table.lamba.saray;
  assert.equal(def.w, 28);
  assert.equal(def.h, 44);
  const { ctx, rec } = fakeCtx();
  def.draw(ctx, 100, 80, 0.4);
  const colors = new Set(rec.map((q) => q.c));
  assert.ok(colors.has('#bfe6fa'), 'kristal gövde rengi yok');
  assert.ok(colors.has('#3a9fd0'), 'kristal kontur rengi yok');
  assert.ok(colors.has('#ffffff'), 'sert beyaz vurgu yok');
  assert.ok(colors.has('#d4a83a'), 'altın ton yok');
});
