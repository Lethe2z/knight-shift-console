'use strict';
// Çalıştır: node --test test/   (proje klasöründen)
// Vitrin serbest yerleşim (sürükle-bırak): showroom-layout.js saf yardımcıları (snap, bölge kenetleme, çakışma, sıra),
// show.pos kayıt/doğrulama (eski dosya dahil), setPos/resetPos/place/unplace, paylaşım özeti ps (beyaz liste, eski imza),
// drawScene (serbest konum, yuva sırası, raf gölgesi), IPC ve arayüz kontrolleri (grep).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const LY = require('../src/shared/showroom-layout');
const V = require('../src/shared/showroom-utils');
const A = require('../src/ui/showroom/showroom-art');
const D = require('../src/shared/showroom-data');
const VM = require('../src/main/showroom-main');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const T0 = Date.UTC(2026, 0, 1);
const PROG = { level: 30, xp: 100, skin: { knight: 'klasik', chicken: 'klasik' }, tokensTotal: 9000, minutesTotal: 120 };
const COLORS = { wall: '#3b4a6b', wall2: '#34425f', floor: '#8a5a3a', floor2: '#7a4e31', trim: '#2a1e18', shelf: '#6a4a2a', shadow: '#1b1a26' };
const SHADOW_C = '#0a0812';

function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
  };
  return { ctx, rec };
}

// Durum kurucu: verilen yuva->eşya yerleşimini kurar (kilit kontrolü için seviye 30).
function stateWith(placements) {
  let s = V.defaultState();
  for (const [sid, pid] of Object.entries(placements)) {
    const r = V.place(s, sid, pid, 30);
    assert.equal(r.ok, true, 'yerleştirme: ' + sid + ' ' + pid);
    s = r.state;
  }
  return s;
}

// ---- 1) snap ----
test('snap: tam sayıya yuvarlar; sayı olmayan girdi null', () => {
  assert.deepEqual(LY.snap(10.4, 20.6), { x: 10, y: 21 });
  assert.deepEqual(LY.snap(-0.4, 143.5), { x: 0, y: 144 });
  assert.equal(LY.snap(NaN, 3), null);
  assert.equal(LY.snap(3, Infinity), null);
  assert.equal(LY.snap('5', 3), null);
});

// ---- 2) clampToRegion / nearestValid ----
test('clampToRegion duvar: kutu duvar alanında (üst >= 0, alt <= 84), yatay 0..256', () => {
  // kılıç 40x48: ay en az 48 (üst 0), en çok 84
  assert.deepEqual(LY.clampToRegion('wall', 60, 10, 40, 48), { x: 60, y: 48 });
  assert.deepEqual(LY.clampToRegion('wall', 60, 200, 40, 48), { x: 60, y: 84 });
  assert.deepEqual(LY.clampToRegion('wall', -50, 60, 40, 48), { x: 20, y: 60 }); // sol kenar: 20 = w/2
  assert.deepEqual(LY.clampToRegion('wall', 999, 60, 40, 48), { x: 236, y: 60 }); // sağ kenar: 256-20
});
test('clampToRegion raf: y sabit 83, x raf tahtasında (4..143)', () => {
  // kitap 28x20: l=14, r=14 -> x 18..129
  assert.deepEqual(LY.clampToRegion('shelf', 0, 0, 28, 20), { x: 18, y: 83 });
  assert.deepEqual(LY.clampToRegion('shelf', 500, 120, 28, 20), { x: 129, y: 83 });
  assert.deepEqual(LY.clampToRegion('shelf', 60, 83, 28, 20), { x: 60, y: 83 });
  // kutunun sağ kenarı raf sonunu (143) aşmaz
  const c = LY.clampToRegion('shelf', 200, 83, 28, 20);
  assert.ok(c.x + 14 <= LY.SHELF_X1, 'sağ kenar raf içinde');
});
test('clampToRegion zemin: ayak 98..140, x 0..256', () => {
  assert.deepEqual(LY.clampToRegion('floor', 30, 10, 24, 48), { x: 30, y: 98 });
  assert.deepEqual(LY.clampToRegion('floor', 30, 300, 24, 48), { x: 30, y: 140 });
  assert.deepEqual(LY.clampToRegion('floor', -5, 120, 24, 48), { x: 12, y: 120 });
});
test('clampToRegion: bilinmeyen tür ya da sayı olmayan girdi null', () => {
  assert.equal(LY.clampToRegion('tavan', 10, 10, 8, 8), null);
  assert.equal(LY.clampToRegion('wall', NaN, 10, 8, 8), null);
  assert.equal(LY.clampToRegion('wall', 10, 10, 0, 8), null);
});
test('nearestValid: eşya kendi türünün bölgesinde kalır (yanlış bölgeye bırakılan en yakın geçerli noktaya oturur)', () => {
  // duvar eşyası zemine bırakıldı -> duvarın alt kenarı
  assert.deepEqual(LY.nearestValid('wall', 100, 130, 40, 48), { x: 100, y: 84 });
  // zemin eşyası duvara bırakıldı -> zeminin derinlik üst sınırı
  assert.deepEqual(LY.nearestValid('floor', 100, 20, 24, 48), { x: 100, y: 98 });
  // raf eşyası yukarıya bırakıldı -> raf tahtası y'si
  assert.deepEqual(LY.nearestValid('shelf', 90, 20, 28, 20), { x: 90, y: 83 });
  // geçerli nokta değişmez
  assert.deepEqual(LY.nearestValid('floor', 100, 120, 24, 48), { x: 100, y: 120 });
});

// ---- 3) regionAt ----
test('regionAt: nokta hangi bölgede; boşluk (85..97) bölge değil', () => {
  assert.equal(LY.regionAt(60, 83), 'shelf');
  assert.equal(LY.regionAt(60, 40), 'wall');
  assert.equal(LY.regionAt(60, 120), 'floor');
  assert.equal(LY.regionAt(60, 90), null);
  assert.equal(LY.regionAt(200, 83), 'wall'); // raf x aralığı dışında: duvar
  assert.equal(LY.regionAt(NaN, 3), null);
});

// ---- 4) resolveOverlap ----
test('resolveOverlap: çakışma yoksa kenetlenmiş nokta aynen döner', () => {
  const items = [{ id: 'a', x: 30, y: 83, w: 28, h: 20 }];
  assert.deepEqual(LY.resolveOverlap(items, { id: 'b', kind: 'shelf', x: 100, y: 83, w: 28, h: 20 }), { x: 100, y: 83 });
});
test('resolveOverlap: çakışırsa x ekseninde en yakın boş yer (önce sağ), deterministik', () => {
  const items = [{ id: 'a', x: 74, y: 83, w: 28, h: 20 }]; // kutu 60..88
  const mv = { id: 'b', kind: 'shelf', x: 74, y: 83, w: 28, h: 20 };
  const r1 = LY.resolveOverlap(items, mv);
  const r2 = LY.resolveOverlap(items, mv);
  assert.deepEqual(r1, r2, 'aynı girdi aynı çıktı');
  assert.deepEqual(r1, { x: 102, y: 83 }); // sağa 28 px: kutu 88..116
});
test('resolveOverlap: taşınan kendi kimliğiyle çakışmaz', () => {
  const items = [{ id: 'b', x: 74, y: 83, w: 28, h: 20 }];
  assert.deepEqual(LY.resolveOverlap(items, { id: 'b', kind: 'shelf', x: 74, y: 83, w: 28, h: 20 }), { x: 74, y: 83 });
});
test('resolveOverlap: boş yer yoksa eski geçerli konum (from) döner; from de yoksa null', () => {
  const full = [{ id: 'a', x: 128, y: 83, w: 300, h: 300 }];
  const mv = { id: 'b', kind: 'shelf', x: 60, y: 83, w: 28, h: 20, from: { x: 40, y: 83 } };
  assert.deepEqual(LY.resolveOverlap(full, mv), { x: 40, y: 83 });
  assert.equal(LY.resolveOverlap(full, { id: 'b', kind: 'shelf', x: 60, y: 83, w: 28, h: 20 }), null);
});
test('boxOf/overlaps: kenar teması çakışma sayılmaz', () => {
  const a = LY.boxOf(30, 50, 20, 20); // 20..40
  const b = LY.boxOf(40, 50, 20, 20); // 30..50 (kesişir)
  const c = LY.boxOf(50, 50, 20, 20); // 40..60 (yalnız kenar)
  assert.equal(LY.overlaps(a, b), true);
  assert.equal(LY.overlaps(a, c), false);
});

// ---- 5) zOrder ----
test('zOrder: y\'ye göre kararlı sıra; eşit y\'de kimlik sırası; girdi değişmez', () => {
  const items = [{ id: 'c', y: 140 }, { id: 'a', y: 98 }, { id: 'b', y: 140 }, { id: 'd', y: 98 }];
  const before = JSON.stringify(items);
  const out = LY.zOrder(items).map((x) => x.id);
  assert.deepEqual(out, ['a', 'd', 'b', 'c']);
  assert.equal(JSON.stringify(items), before);
  assert.deepEqual(LY.zOrder(items).map((x) => x.id), out, 'tekrarlanabilir');
});

// ---- 6) defaultPos / toSlotOrFree ----
test('defaultPos: yuva ax,ay; bilinmeyen yuva null', () => {
  assert.deepEqual(LY.defaultPos('shelf-b'), { x: 74, y: 83 });
  assert.equal(LY.defaultPos('yok'), null);
});
test('toSlotOrFree: serbest konum varsa o, yoksa yuva; katalog sırası', () => {
  const out = LY.toSlotOrFree({ 'floor-b': 'robot-yardimci', 'shelf-a': 'kitap' }, { kitap: { x: 40, y: 83 } });
  assert.equal(out.length, 2);
  assert.equal(out[0].slotId, 'shelf-a');
  assert.equal(out[0].free, true);
  assert.equal(out[0].x, 40);
  assert.equal(out[1].slotId, 'floor-b');
  assert.equal(out[1].free, false);
  assert.equal(out[1].x, D.SLOT_BY_ID['floor-b'].ax);
});

// ---- 7) show.pos sanitize (eski dosya dahil) ----
test('eski vitrin.json (pos yok) bozulmadan okunur; pos alanı boş', () => {
  const s = V.sanitize({ v: 1, show: { slots: { 'shelf-a': 'kitap' }, tv: { on: true, channel: 'araba' } } });
  assert.deepEqual(s.show.pos, {});
  assert.equal(s.show.slots['shelf-a'], 'kitap');
  assert.deepEqual(V.defaultState().show.pos, {});
});
test('sanitize pos: bilinmeyen eşya, yerleşik olmayan eşya, string/NaN/aralık dışı atılır', () => {
  const raw = {
    show: {
      slots: { 'shelf-a': 'kitap', 'wall-a': 'kilic' },
      pos: {
        yok: { x: 10, y: 10 },           // bilinmeyen eşya
        lamba: { x: 50, y: 83 },         // yerleşik değil
        kitap: { x: '50', y: 83 },       // string
        kilic: { x: NaN, y: 50 },        // NaN
      },
    },
  };
  const s = V.sanitize(raw);
  assert.deepEqual(s.show.pos, {});
  const raw2 = { show: { slots: { 'shelf-a': 'kitap' }, pos: { kitap: { x: 300, y: 83 } } } };
  assert.deepEqual(V.sanitize(raw2).show.pos, {}); // aralık dışı (x > 256)
});
test('sanitize pos: geçerli konum tam sayı yapılır; bölge kısıtı kenetlenir', () => {
  const raw = {
    show: {
      slots: { 'shelf-a': 'kitap', 'floor-a': 'gitar', 'wall-a': 'kilic' },
      pos: {
        kitap: { x: 200.6, y: 20 },      // raf: x 129, y 83
        gitar: { x: 5, y: 130 },         // zemin: x 12 (24/2), y 130 (98..140 içinde kalır)
        kilic: { x: 60, y: 40 },         // duvar: y 48 (alt yarısı)
      },
    },
  };
  const s = V.sanitize(raw);
  assert.deepEqual(s.show.pos.kitap, { x: 129, y: 83 });
  assert.deepEqual(s.show.pos.gitar, { x: 12, y: 130 });
  assert.deepEqual(s.show.pos.kilic, { x: 60, y: 48 });
});
test('sanitize: oda değişince konumlar kalır (tüm odalar aynı geometri)', () => {
  const raw = { show: { room: 'somine', slots: { 'shelf-a': 'kitap' }, pos: { kitap: { x: 60, y: 83 } } } };
  const s = V.sanitize(raw);
  assert.deepEqual(s.show.pos.kitap, { x: 60, y: 83 });
});

// ---- 8) place / unplace / setPos / resetPos ----
test('place: yeni yuvaya konan eşyanın serbest konumu silinir', () => {
  let s = stateWith({ 'shelf-a': 'kitap' });
  s = { ...s, show: { ...s.show, pos: { kitap: { x: 60, y: 83 } } } };
  const r = V.place(s, 'shelf-b', 'kitap', 30);
  assert.equal(r.ok, true);
  assert.equal(r.state.show.pos.kitap, undefined);
  assert.equal(r.state.show.slots['shelf-b'], 'kitap');
});
test('unplace: kaldırılan eşyanın serbest konumu da silinir', () => {
  let s = stateWith({ 'shelf-a': 'kitap', 'shelf-b': 'saksi' });
  s = { ...s, show: { ...s.show, pos: { kitap: { x: 60, y: 83 }, saksi: { x: 100, y: 83 } } } };
  const r = V.unplace(s, 'shelf-a');
  assert.equal(r.state.show.pos.kitap, undefined);
  assert.deepEqual(r.state.show.pos.saksi, { x: 100, y: 83 });
});
test('setPos: yerleşik eşya; bölgeye kenetler; girdi durumu değişmez', () => {
  const s = stateWith({ 'floor-a': 'gitar' });
  const before = JSON.stringify(s);
  const r = V.setPos(s, 'gitar', 50, 300, 30);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.show.pos.gitar, { x: 50, y: 140 });
  assert.equal(JSON.stringify(s), before);
});
test('setPos: yerleşik değil / kilitli / sayı değil reddedilir', () => {
  const s = stateWith({ 'floor-a': 'gitar' });
  assert.equal(V.setPos(s, 'kitap', 50, 83, 30).reason, 'not_placed');
  assert.equal(V.setPos(s, 'gitar', NaN, 100, 30).reason, 'bad_pos');
  assert.equal(V.setPos(s, 'gitar', 50, 100, 1).reason, 'locked'); // gitar seviye 6 ister
});
test('setPos: çakışan konum en yakın boş yere kayar; yer yoksa eski konum korunur', () => {
  let s = stateWith({ 'shelf-a': 'kitap', 'shelf-b': 'saksi' });
  const r = V.setPos(s, 'kitap', 74, 83, 30); // saksi 74'te: kutu 60..88
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.show.pos.kitap, { x: 102, y: 83 });
  // raf dolu: tüm raf x aralığı kaplı (kitap başka eşya ile) -> eski konum
  s = { ...s, show: { ...s.show, pos: { kitap: { x: 60, y: 83 } } } };
  const full = { ...s, show: { ...s.show, slots: { 'shelf-a': 'kitap', 'shelf-b': 'saksi' } } };
  const r2 = V.setPos(full, 'kitap', 60, 83, 30);
  assert.equal(r2.ok, true);
  assert.ok(r2.state.show.pos.kitap);
});
test('resetPos: tüm serbest konumlar temizlenir, yuvalar kalır', () => {
  let s = stateWith({ 'shelf-a': 'kitap', 'floor-a': 'gitar' });
  s = V.setPos(s, 'gitar', 50, 300, 30).state;
  const r = V.resetPos(s);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.show.pos, {});
  assert.equal(r.state.show.slots['floor-a'], 'gitar');
});

// ---- 9) paylaşım özeti ps ----
test('buildSummary: serbest konum ps olarak yazılır (yuva katalog sırası); konum yoksa ps yok', () => {
  let s = stateWith({ 'shelf-a': 'kitap', 'floor-a': 'gitar' });
  const plain = V.buildSummary(s, PROG, T0);
  assert.equal(plain.ps, undefined);
  s = V.setPos(s, 'gitar', 50, 300, 30).state;
  s = V.setPos(s, 'kitap', 40, 83, 30).state;
  const sum = V.buildSummary(s, PROG, T0);
  assert.deepEqual(sum.ps, [['shelf-a', 40, 83], ['floor-a', 50, 140]]);
  assert.equal(V.validateSummary(sum).ok, true);
});
test('canonical: pos yokken eski imza aynı (ps anahtarı yok); ps varsa sabit sırada', () => {
  const s = stateWith({ 'shelf-a': 'kitap' });
  const sum = V.buildSummary(s, PROG, T0);
  assert.equal(V.canonical(sum).indexOf('"ps"'), -1);
  const withPs = { ...sum, ps: [['floor-a', 50, 140], ['shelf-a', 40, 83]] };
  const c = V.canonical(withPs);
  assert.ok(c.indexOf('"ps":[["shelf-a",40,83],["floor-a",50,140]]') >= 0, c);
});
test('validateSummary ps: iki biçim (dizi ve nesne); bilinmeyen/bozuk girdi düşer, özet reddedilmez', () => {
  const base = V.buildSummary(stateWith({ 'shelf-a': 'kitap', 'floor-a': 'gitar' }), PROG, T0);
  const raw = { ...base, ps: [['shelf-a', 40, 83], ['nope', 1, 1], ['wall-a', 10, 10], ['floor-a', 999, 140], ['shelf-a', 50, 83]] };
  const r = V.validateSummary(raw);
  assert.equal(r.ok, true);
  assert.deepEqual(r.summary.ps, [['shelf-a', 40, 83]]); // nope yok; wall-a yerleşik değil; ikinci shelf-a dup; x 999 aralık dışı
  const obj = V.validateSummary({ ...base, ps: { 'floor-a': [60, 130], 'shelf-a': [1, 2, 3] } });
  assert.equal(obj.ok, true);
  assert.deepEqual(obj.summary.ps, [['floor-a', 60, 130]]); // nesne biçimi; bozuk shelf girdisi düşer
  const junk = V.validateSummary({ ...base, ps: 'x' });
  assert.equal(junk.ok, true);
  assert.equal(junk.summary.ps, undefined);
});
test('validateSummary ps: bölge kısıtı kenetlenir (raf y sabit)', () => {
  const base = V.buildSummary(stateWith({ 'shelf-a': 'kitap' }), PROG, T0);
  const r = V.validateSummary({ ...base, ps: [['shelf-a', 100, 20]] });
  assert.deepEqual(r.summary.ps, [['shelf-a', 100, 83]]);
});
test('özet boyutu: en kötü durum (7 eşya, hepsi serbest, oda ve TV modeli) sınıra sığar ya da yalnız ps düşer', () => {
  const placements = { 'wall-a': 'kilic', 'wall-b': 'neon', 'shelf-a': 'kitap', 'shelf-b': 'lamba', 'shelf-c': 'kristal', 'floor-a': 'teleskop', 'floor-b': 'robot-yardimci' };
  let s = stateWith(placements);
  for (const [sid, pid] of Object.entries(placements)) {
    const slot = D.SLOT_BY_ID[sid];
    const p = D.PROP_BY_ID[pid];
    const r = V.setPos(s, pid, slot.ax + (slot.kind === 'floor' ? 0 : 1), slot.kind === 'wall' ? 30 : (slot.kind === 'floor' ? 120 : 83), 30);
    if (r.ok) s = r.state;
    assert.ok(p);
  }
  s = { ...s, show: { ...s.show, room: 'hippi', tv: { on: true, channel: 'sehir', model: 'hologram' } } };
  const sum = V.buildSummary(s, PROG, T0);
  assert.ok(sum, 'özet üretildi');
  assert.ok(V.summaryFits(sum), 'sınır içinde');
});
test('paylaşım özeti eski imzayla uyumlu: pos yokken buildSummary değişmez', () => {
  const s = stateWith({ 'shelf-a': 'kitap' });
  const sum = V.buildSummary(s, PROG, T0);
  assert.equal(Object.keys(sum).indexOf('ps'), -1);
  assert.deepEqual(V.validateSummary(sum).summary, sum);
});

// ---- 10) drawScene: serbest konum, yuva sırası, gölgeler ----
const legacyBox = (id, ax, ay) => { const p = D.PROP_BY_ID[id]; return { x0: ax - Math.floor(p.w / 2), x1: ax - Math.floor(p.w / 2) + p.w, y0: ay - p.h, y1: ay }; };
test('drawScene: serbest konumdaki zemin eşyası yeni yerde çizilir, yuva yerinde çizim eklenmez', () => {
  const slots = { 'floor-a': 'gitar' };
  const d = (pos) => { const f = fakeCtx(); A.drawScene(f.ctx, { colors: COLORS, slots, pos, t: 0, room: 'varsayilan' }); return f.rec; };
  const plain = d(undefined);
  const moved = d({ gitar: { x: 150, y: 120 } });
  const key = (r) => [r.x, r.y, r.w, r.h, r.c, r.a].join(',');
  const pk = new Set(plain.map(key));
  const mk = new Set(moved.map(key));
  const added = moved.filter((r) => !pk.has(key(r)));
  const removed = plain.filter((r) => !mk.has(key(r)));
  assert.ok(added.length > 0, 'yeni konumda çizim var');
  const nb = legacyBox('gitar', 150, 120);
  // Eklenen kayıtların hepsi yeni kutunun (gölge payı dahil) yakınında
  for (const r of added) {
    assert.ok(r.x >= nb.x0 - 12 && r.x + r.w <= nb.x1 + 12, 'x yakın: ' + JSON.stringify(r));
    assert.ok(r.y >= nb.y0 - 2 && r.y + r.h <= nb.y1 + 5, 'y yakın: ' + JSON.stringify(r));
  }
  assert.ok(removed.length > 0, 'yuva yerindeki çizim kalkar');
});
test('drawScene: duvar eşyası serbest konumdaysa duvarda ince gölge (varsayılanda yok)', () => {
  const d = (pos) => { const f = fakeCtx(); A.drawScene(f.ctx, { colors: COLORS, slots: { 'wall-a': 'kilic' }, pos, t: 0, room: 'varsayilan' }); return f.rec; };
  const isWallShadow = (r) => r.c === SHADOW_C && r.h === 1 && r.a === 0.25 && r.y === 49;
  assert.equal(d(undefined).filter(isWallShadow).length, 0);
  const moved = d({ kilic: { x: 100, y: 60 } });
  const sh = moved.filter((r) => r.c === SHADOW_C && r.h === 1 && r.a === 0.25);
  assert.ok(sh.length > 0, 'gölge çizgisi var');
  assert.ok(sh.every((r) => r.y === 61), 'gölge birakilan yerin alt kenarında');
});
test('drawScene: raf eşyasının gölgesi raf tahtasının y\'sinde (83) çizilir, serbest y\'de değil', () => {
  const f = fakeCtx();
  A.drawScene(f.ctx, { colors: COLORS, slots: { 'shelf-a': 'kitap' }, pos: { kitap: { x: 60, y: 70 } }, t: 0, room: 'varsayilan' });
  const sh = f.rec.filter((r) => r.c === SHADOW_C && r.a === 0.5 && r.h === 1);
  assert.ok(sh.length > 0);
  assert.ok(sh.every((r) => r.y === 83), 'raf gölgesi y=83');
  assert.ok(!f.rec.some((r) => r.c === SHADOW_C && r.y === 70), 'serbest y\'de gölge yok');
});
test('drawScene: varsayılan yerleşim (pos yok) önceki çizimle aynı kayıtları üretir (yuva sırası)', () => {
  const slots = { 'wall-a': 'kilic', 'shelf-a': 'kitap', 'floor-a': 'gitar' };
  const f1 = fakeCtx();
  A.drawScene(f1.ctx, { colors: COLORS, slots, t: 0, room: 'varsayilan' });
  const f2 = fakeCtx();
  A.drawScene(f2.ctx, { colors: COLORS, slots, pos: {}, t: 0, room: 'varsayilan' });
  assert.deepEqual(f2.rec, f1.rec);
});
test('drawScene: kaldırılan (lift) eşya 2 px yukarıda çizilir ve gölgesi daha saydam', () => {
  const f = fakeCtx();
  A.drawScene(f.ctx, { colors: COLORS, slots: { 'floor-a': 'gitar' }, pos: { gitar: { x: 60, y: 120 } }, lift: 'gitar', t: 0, room: 'varsayilan' });
  const g1 = fakeCtx();
  A.drawScene(g1.ctx, { colors: COLORS, slots: { 'floor-a': 'gitar' }, pos: { gitar: { x: 60, y: 120 } }, t: 0, room: 'varsayilan' });
  // Zemin gölgesi kademeli; en koyu kademe kaldırılınca belirgin biçimde saydamlaşır, gölge genişler.
  const sh = (rec) => rec.filter((r) => r.c === SHADOW_C && r.a < 1 && r.y >= 120);
  const maxA = (l) => Math.max(...l.map((r) => r.a)), maxW = (l) => Math.max(...l.map((r) => r.w));
  assert.ok(sh(f.rec).length > 0 && sh(g1.rec).length > 0, 'gölge var');
  assert.ok(maxA(sh(f.rec)) <= maxA(sh(g1.rec)) * 0.6, 'kaldırılmış gölge daha saydam');
  assert.ok(maxW(sh(f.rec)) > maxW(sh(g1.rec)), 'kaldırılmış gölge daha geniş');
  assert.ok(g1.rec.some((r) => r.c !== SHADOW_C), 'karşılaştırma kaydı');
});
test('drawScene: y\'ye göre sıralama için LY.zOrder kullanılır (kod kontrolü)', () => {
  assert.match(read('src/ui/showroom/showroom-art.js'), /LY\.zOrder\(items\)/);
});

// ---- 11) IPC doğrulama (ana süreç yöneticisi) ----
test('vitrin-main setPos: sayı olmayan x,y ve bilinmeyen/yerleşik olmayan eşya reddedilir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-layout-'));
  try {
    const vit = VM.createVitrin({ dir, progress: { get: () => ({ state: PROG }) }, send: () => {}, wall: () => T0, mono: () => 0 });
    assert.equal(vit.setPos('kitap', NaN, 3).ok, false);
    assert.equal(vit.setPos('kitap', '5', 3).reason, 'bad_pos');
    assert.equal(vit.setPos('kitap', 10, 83).reason, 'not_placed');
    assert.equal(vit.setPos('yok', 10, 83).reason, 'not_placed');
    assert.equal(vit.resetPos().ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- 12) grep: IPC, preload, arayüz ----
test('IPC kayıtları: main.js handleSecure setPos/resetPos; preload.js köprüsü', () => {
  const main = read('src/main/main.js');
  assert.match(main, /handleSecure\('vitrin:setPos', \(_e, prop, x, y\) =>/);
  assert.match(main, /handleSecure\('vitrin:resetPos'/);
  const pre = read('src/main/preload.js');
  assert.match(pre, /setPos: \(prop, x, y\) => ipcRenderer\.invoke\('vitrin:setPos'/);
  assert.match(pre, /resetPos: \(\) => ipcRenderer\.invoke\('vitrin:resetPos'\)/);
});
test('index.html: showroom-layout.js, showroom-utils.js\'ten önce yüklenir', () => {
  const html = read('src/ui/index.html');
  const iL = html.indexOf('src="../shared/showroom-layout.js"');
  const iU = html.indexOf('src="../shared/showroom-utils.js"');
  assert.ok(iL > 0 && iU > 0 && iL < iU);
});
test('arayüz: innerHTML yok; klavye (tabIndex, Enter/Escape), aria-live, pointer olayları, Bitti/sıfırla', () => {
  const ui = read('src/ui/showroom/showroom-ui.js');
  assert.equal(/\.innerHTML\s*[+=]|insertAdjacentHTML\(/.test(ui), false);
  assert.match(ui, /tabIndex = /);
  assert.match(ui, /'aria-live': 'polite'/);
  assert.match(ui, /addEventListener\('pointerdown'/);
  assert.match(ui, /addEventListener\('pointermove'/);
  assert.match(ui, /addEventListener\('pointerup'/);
  assert.match(ui, /e\.key === 'Enter'|key === 'Enter'/);
  assert.match(ui, /'Escape'/);
  assert.match(ui, /tr\('Bitti'\) : tr\('Düzenle'\)/);
  assert.match(ui, /Yuvalara sıfırla/);
});
test('showroom-layout.js: innerHTML/Math.random yok; window ve module.exports', () => {
  const src = read('src/shared/showroom-layout.js');
  assert.equal(/\.innerHTML\s*[+=]|Math\.random/.test(src), false);
  assert.match(src, /window\.DCVitrinLayout|g\.DCVitrinLayout = api/);
  assert.match(src, /module\.exports = api/);
});
