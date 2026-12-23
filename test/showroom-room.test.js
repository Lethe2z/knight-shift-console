'use strict';
// Çalıştır: node --test test/   (proje klasöründen)
// Vitrin odaları: show.room kayıt ve doğrulama, setRoom, paylaşım özeti (rm: beyaz liste, eski özet, imza),
// drawScene oda yolu (yeni oda / varsayılan / bilinmeyen / varyant / TV çerçevesi / Düşük kalite / tema yok sayımı),
// kalıcı setRoom (vitrin-main) ve IPC bağlantısı (grep tabanlı).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const V = require('../src/shared/showroom-utils');
const A = require('../src/ui/showroom/showroom-art');
const D = require('../src/shared/showroom-data');
const R = require('../src/shared/showroom-rooms');
const VARS = require('../src/ui/showroom/showroom-variants');
const VM = require('../src/main/showroom-main');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const T0 = Date.UTC(2026, 0, 1);
const PROG = { level: 4, xp: 100, skin: { knight: 'klasik', chicken: 'klasik' }, tokensTotal: 9000, minutesTotal: 120 };
const COLORS = { wall: '#3b4a6b', wall2: '#34425f', floor: '#8a5a3a', floor2: '#7a4e31', trim: '#2a1e18', shelf: '#6a4a2a', shadow: '#1b1a26' };
const ROOM_IDS = ['somine', 'hippi', 'ortacag', 'saray'];

function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
  };
  return { ctx, rec };
}

// Genel değişkenleri (DCRooms, DCVariants, DCGfx) geçici olarak değiştirir; sonunda eski değerlere döner.
function withGlobals(patch, fn) {
  const keys = Object.keys(patch);
  const saved = {};
  for (const k of keys) saved[k] = Object.prototype.hasOwnProperty.call(globalThis, k) ? { v: globalThis[k] } : null;
  try {
    for (const k of keys) {
      if (patch[k] === undefined) delete globalThis[k];
      else globalThis[k] = patch[k];
    }
    return fn();
  } finally {
    for (const k of keys) {
      if (saved[k]) globalThis[k] = saved[k].v;
      else delete globalThis[k];
    }
  }
}

function fakeRooms(log) {
  return {
    IDS: ROOM_IDS,
    has: (id) => ROOM_IDS.includes(id),
    drawRoom(ctx, id, opts) { log.push({ id, opts }); ctx.fillRect(0, 0, 1, 1); return true; },
  };
}

function fakeVariants(log) {
  return {
    get: (prop, room) => (prop === 'kitap' && room === 'hippi'
      ? { w: 8, h: 8, anim: false, draw(ctx, x, y, t) { log.push({ kind: 'item', prop, x, y, t }); } }
      : null),
    tvFrame: (room) => (room === 'hippi'
      ? { draw(ctx, x, y, w, h, t) { log.push({ kind: 'tv', x, y, w, h, t }); } }
      : null),
  };
}

const slotAx = (id) => D.SLOTS.find((s) => s.id === id).ax;
const slotAy = (id) => D.SLOTS.find((s) => s.id === id).ay;

// ---- Kayıt ve doğrulama ----

test('show.room: geçerli oda korunur; bilinmeyen, bozuk ya da eksik room varsayılana düşer', () => {
  assert.equal(V.sanitize({ show: { room: 'hippi' } }).show.room, 'hippi');
  assert.equal(V.sanitize({ show: { room: 'yok' } }).show.room, 'varsayilan');
  assert.equal(V.sanitize({ show: { room: 5 } }).show.room, 'varsayilan');
  assert.equal(V.sanitize({ show: { room: '__proto__' } }).show.room, 'varsayilan');
  assert.equal(V.sanitize(null).show.room, 'varsayilan');
  assert.equal(V.defaultState().show.room, 'varsayilan');
});

test('eski vitrin.json (room alanı yok) bozulmadan okunur', () => {
  const old = { v: 1, show: { slots: { 'shelf-a': 'kitap' }, tv: { on: false, channel: 'uzay' } } };
  const s = V.sanitize(old);
  assert.deepEqual(s.show.slots, { 'shelf-a': 'kitap' });
  assert.deepEqual(s.show.tv, { on: false, channel: 'uzay', model: 'modern' }); // eski dosya: model yok -> modern
  assert.equal(s.show.room, 'varsayilan');
});

test('setRoom: bilinen kimlik kabul edilir, girdi değişmez; bilinmeyen reddedilir', () => {
  const s0 = V.defaultState();
  const r = V.setRoom(s0, 'saray');
  assert.equal(r.ok, true);
  assert.equal(r.state.show.room, 'saray');
  assert.equal(s0.show.room, 'varsayilan'); // girdi değişmedi
  assert.equal(V.setRoom(r.state, 'varsayilan').state.show.room, 'varsayilan');
  for (const bad of ['yok', '__proto__', '', 5, null, undefined]) {
    const x = V.setRoom(s0, bad);
    assert.equal(x.ok, false, String(bad));
    assert.equal(x.reason, 'bad_room');
    assert.equal(x.state, s0);
  }
  for (const id of ROOM_IDS) assert.equal(V.setRoom(s0, id).ok, true, id);
});

// ---- Paylaşım özeti: rm ----

test('özet: varsayılan odada rm yazılmaz (özet eskisiyle aynı)', () => {
  const sum = V.buildSummary(V.defaultState(), PROG, T0);
  assert.equal('rm' in sum, false);
  assert.equal(V.canonical(sum).includes('"rm"'), false);
});

test('özet: varsayılan dışında rm yazılır ve sığar', () => {
  const s = V.setRoom(V.defaultState(), 'hippi').state;
  const sum = V.buildSummary(s, PROG, T0);
  assert.equal(sum.rm, 'hippi');
  assert.ok(V.summaryFits(sum));
  assert.ok(V.canonical(sum).endsWith(',"rm":"hippi"}'));
});

test('özet doğrulayıcı: rm beyaz listesi; bilinmeyen/bozuk rm özeti reddetmez, alanı düşürür', () => {
  const raw = { v: 1, lv: 4, xp: 0, sk: { k: 'klasik', c: 'klasik' }, sl: {}, tv: null, fl: [], ct: [], ta: 0 };
  const eski = V.validateSummary(raw);
  assert.equal(eski.ok, true);
  assert.equal('rm' in eski.summary, false);
  for (const bad of ['yok', '<script>', '__proto__', 5, null, 'varsayilan']) {
    const r = V.validateSummary({ ...raw, rm: bad });
    assert.equal(r.ok, true, String(bad));
    assert.equal('rm' in r.summary, false, String(bad));
  }
  const ok = V.validateSummary({ ...raw, rm: 'ortacag' });
  assert.equal(ok.ok, true);
  assert.equal(ok.summary.rm, 'ortacag');
  // Bilinmeyen alan hâlâ reddedilir (rm dışındaki alanlar sıkı kalır).
  assert.equal(V.validateSummary({ ...raw, rm: 'saray', foo: 1 }).ok, false);
});

test('imza: varsayılan oda canonical çıktısı eski biçimle birebir aynı', () => {
  const raw = { v: 1, lv: 4, xp: 0, sk: { k: 'klasik', c: 'klasik' }, sl: {}, tv: null, fl: [], ct: [], ta: 0 };
  const s = V.validateSummary(raw).summary;
  assert.equal(V.canonical(s), JSON.stringify({
    v: 1, lv: 4, xp: 0, sk: { k: 'klasik', c: 'klasik' }, sl: [], tv: null, fl: [], ct: [], ta: 0,
  }));
  // rm yalnız varsayılan dışında imzaya girer
  const withRm = V.validateSummary({ ...raw, rm: 'saray' }).summary;
  assert.notEqual(V.canonical(withRm), V.canonical(s));
});

test('en kötü durum + rm: özet boyutu sınırın altında kalır', () => {
  const sl = {};
  const used = new Set();
  for (const slot of D.SLOTS) { const p = D.PROPS.find((x) => x.kind === slot.kind && !used.has(x.id)); used.add(p.id); sl[slot.id] = p.id; }
  const raw = { v: 1, lv: 30, xp: 999999999, sk: { k: 'a'.repeat(24), c: 'a'.repeat(24) }, sl,
    tv: { on: true, ch: 'ates' }, fl: new Array(3).fill({ s: 'kozmik', st: 3, d: 3, cb: 99999 }),
    ct: new Array(4).fill({ s: 'gececicegi', cb: 99999 }), ta: 999999999, rm: 'ortacag' };
  const r = V.validateSummary(raw);
  assert.ok(r.ok);
  assert.ok(V.summaryBytes(r.summary) < V.MAX_SUMMARY_BYTES, String(V.summaryBytes(r.summary)));
});

// ---- drawScene: oda yolu ----

test('drawScene: yeni oda DCRooms.drawRoom ile çizilir; kendi paleti (colors yok); tema yalnız pencereye geçer', () => {
  const log = [];
  withGlobals({ DCRooms: fakeRooms(log) }, () => {
    const c = fakeCtx();
    A.drawScene(c.ctx, { colors: COLORS, room: 'hippi', slots: {}, tv: null, cut: [], skin: null, t: 1.5, reduced: false, theme: 'ultima' });
    assert.equal(log.length, 1);
    assert.equal(log[0].id, 'hippi');
    assert.equal(log[0].opts.t, 1.5);
    assert.equal(log[0].opts.reduced, false);
    assert.equal(log[0].opts.colors, undefined);
    // Tema oda çizimine yalnız pencere manzarası ve zemin lekesi için iletilir (duvar/eşya temadan bağımsız)
    assert.equal(log[0].opts.theme, 'ultima');
  });
});

test('drawScene: varsayılan ve bilinmeyen oda DCRooms.drawRoom çağırmaz; eski çizimle aynı', () => {
  const log = [];
  withGlobals({ DCRooms: fakeRooms(log) }, () => {
    const base = { colors: COLORS, slots: { 'shelf-a': 'kitap' }, tv: { on: true, ch: 'araba' }, cut: [], skin: null, t: 0, theme: 'ultima' };
    const ref = fakeCtx(); A.drawScene(ref.ctx, base);
    const dv = fakeCtx(); A.drawScene(dv.ctx, { ...base, room: 'varsayilan' });
    const bil = fakeCtx(); A.drawScene(bil.ctx, { ...base, room: 'yok' });
    assert.equal(log.length, 0);
    assert.deepEqual(dv.rec, ref.rec);
    assert.deepEqual(bil.rec, ref.rec);
  });
});

test('drawScene: yeni odada tema (ultima) eşya ve TV\'yi değiştirmez: yalnız oda çağrısına iletilir', () => {
  const log = [];
  withGlobals({ DCRooms: fakeRooms(log) }, () => {
    const base = { colors: COLORS, room: 'saray', slots: { 'shelf-a': 'kitap', 'floor-a': 'gitar' }, tv: { on: true, ch: 'araba' }, cut: [], skin: null, t: 0 };
    const a = fakeCtx(); A.drawScene(a.ctx, base);
    const b = fakeCtx(); A.drawScene(b.ctx, { ...base, theme: 'ultima' });
    assert.deepEqual(b.rec, a.rec);
  });
});

test('drawScene: varyant tablosundaki eşya yeni odada varyant çizimiyle çizilir (w/h aynı konum)', () => {
  const log = [];
  withGlobals({ DCRooms: fakeRooms(log), DCVariants: fakeVariants(log), DCGfx: undefined }, () => {
    const c = fakeCtx();
    A.drawScene(c.ctx, { colors: COLORS, room: 'hippi', slots: { 'shelf-a': 'kitap' }, tv: null, cut: [], skin: null, t: 2 });
    const item = log.find((e) => e.kind === 'item');
    assert.ok(item, 'varyant çizimi çağrılmalı');
    assert.equal(item.x, slotAx('shelf-a'));
    assert.equal(item.y, slotAy('shelf-a'));
    assert.equal(item.t, 2);
  });
});

test('drawScene: TV çerçevesi varyantı yeni odada kullanılır (kutu TV_POS)', () => {
  const log = [];
  withGlobals({ DCRooms: fakeRooms(log), DCVariants: fakeVariants(log), DCGfx: undefined }, () => {
    const c = fakeCtx();
    A.drawScene(c.ctx, { colors: COLORS, room: 'hippi', slots: {}, tv: { on: true, ch: 'araba' }, cut: [], skin: null, t: 0 });
    const tv = log.find((e) => e.kind === 'tv');
    assert.ok(tv, 'TV çerçevesi çağrılmalı');
    const P = D.TV_POS;
    assert.equal(tv.x, P.ax - P.w / 2);
    assert.equal(tv.y, P.ay - P.h);
    assert.equal(tv.w, P.w);
    assert.equal(tv.h, P.h);
  });
});

test('drawScene: varyant yalnız yeni odada; varsayılan ve bilinmeyen odada yok', () => {
  const log = [];
  withGlobals({ DCRooms: fakeRooms(log), DCVariants: fakeVariants(log), DCGfx: undefined }, () => {
    for (const room of ['varsayilan', 'yok', undefined]) {
      A.drawScene(fakeCtx().ctx, { colors: COLORS, room, slots: { 'shelf-a': 'kitap' }, tv: { on: true, ch: 'araba' }, cut: [], skin: null, t: 0 });
    }
    assert.equal(log.length, 0);
  });
});

test('drawScene: Düşük kalitede varyant yok (DCGfx.isHigh false): normal eşya ve TV', () => {
  const log = [];
  withGlobals({ DCRooms: fakeRooms(log), DCVariants: fakeVariants(log), DCGfx: { isHigh: () => false } }, () => {
    const c = fakeCtx();
    A.drawScene(c.ctx, { colors: COLORS, room: 'hippi', slots: { 'shelf-a': 'kitap' }, tv: { on: true, ch: 'araba' }, cut: [], skin: null, t: 0 });
    assert.equal(log.filter((e) => e.kind === 'item' || e.kind === 'tv').length, 0);
    assert.ok(c.rec.length > 0);
  });
});

test('drawScene: gerçek oda ve varyant modülleriyle 4 oda da kutu içinde çizer', () => {
  withGlobals({ DCRooms: R, DCVariants: VARS, DCGfx: undefined }, () => {
    const W = D.SCENE.w, H = D.SCENE.h;
    const inScene = (r) => r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H;
    const base = { colors: COLORS, slots: { 'wall-a': 'kilic', 'shelf-a': 'kitap', 'floor-a': 'teleskop' }, tv: { on: true, ch: 'uzay' }, cut: [], skin: null, t: 1 };
    const def = fakeCtx(); A.drawScene(def.ctx, base);
    for (const id of ROOM_IDS) {
      const c = fakeCtx();
      assert.doesNotThrow(() => A.drawScene(c.ctx, { ...base, room: id }), id);
      assert.ok(c.rec.length > 0, id);
      assert.ok(c.rec.every((r) => inScene(r)), id + ' kutu dışına çizdi');
      assert.notDeepEqual(c.rec, def.rec, id + ' varsayılanla aynı');
    }
  });
});

test('drawScene: window.DCRooms tanımsızken de çökmez (node: modül yedeği kullanılır)', () => {
  withGlobals({ DCRooms: undefined }, () => {
    assert.doesNotThrow(() => A.drawScene(fakeCtx().ctx, { colors: COLORS, room: 'hippi', slots: {}, tv: null, cut: [], skin: null, t: 0 }));
  });
});

// ---- Kalıcı setRoom (vitrin-main) ----

test('vitrin-main setRoom: doğrulanır, yayınlanır ve kalıcı yazılır', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-room-'));
  try {
    const sent = [];
    const vit = VM.createVitrin({ dir, send: (ch) => sent.push(ch) });
    vit.start();
    const bad = vit.setRoom('yok');
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'bad_room');
    const ok = vit.setRoom('hippi');
    assert.equal(ok.ok, true);
    assert.equal(vit.get().show.room, 'hippi');
    assert.ok(sent.includes('vitrin:update'));
    vit.stop();
    assert.equal(VM.loadState(path.join(dir, 'vitrin.json')).state.show.room, 'hippi');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- IPC ve arayüz bağlantısı (grep tabanlı) ----

test('IPC: vitrin:setRoom main.js kaydında, preload köprüsünde ve vitrin-main\'de bağlı', () => {
  assert.match(read('src/main/main.js'), /handleSecure\('vitrin:setRoom', \(_e, id\) => \(vitrin \? vitrin\.setRoom\(String\(id\)\) : vFail\(\)\), vFail\);/);
  assert.match(read('src/main/preload.js'), /setRoom: \(id\) => ipcRenderer\.invoke\('vitrin:setRoom', String\(id\)\)/);
  assert.match(read('src/main/showroom-main.js'), /const r = V\.setRoom\(state, String\(id\)\);/);
});

test('arayüz: oda seçici yalnız textContent/createElement ile kurulur (innerHTML yok) ve radyo grubudur', () => {
  const ui = read('src/ui/showroom/showroom-ui.js');
  const a = ui.indexOf('// ---- Oda seçici');
  const b = ui.indexOf('function renderShare()');
  assert.ok(a > 0 && b > a, 'oda seçici bölümü bulunamadı');
  const seg = ui.slice(a, b);
  assert.doesNotMatch(seg, /innerHTML/);
  assert.match(ui, /role: 'radiogroup', 'aria-label': tr\('Vitrin odası'\)/);
  assert.match(seg, /setAttribute\('aria-checked'/);
  assert.match(seg, /if \(e\.key === 'ArrowRight'/);
});

test('oda kimlikleri vitrin-rooms ile birebir aynı (4 oda + varsayılan)', () => {
  assert.deepEqual([...R.IDS], ROOM_IDS);
  assert.ok(VARS.list().length > 0);
  for (const id of ROOM_IDS) assert.equal(V.isRoom(id), true, id);
  assert.equal(V.isRoom('varsayilan'), true);
});
