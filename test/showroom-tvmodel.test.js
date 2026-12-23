'use strict';
// Çalıştır: node --test test/   (proje klasöründen)
// Vitrin TV modeli seçimi: show.tv.model kayıt ve doğrulama (eski dosya dahil), setTvModel, paylaşım özeti (tm: beyaz
// liste, modern'de yazılmaz, bozuk değer özeti reddetmez, eski imza aynı, boyut), drawScene (model çerçevesi önceliği,
// kaliteden bağımsızlık, kapalı TV'de overlay yok, modern = eski yol), kalıcı setTvModel (kilit + kayıt) ve IPC/UI grep.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const V = require('../src/shared/showroom-utils');
const A = require('../src/ui/showroom/showroom-art');
const D = require('../src/shared/showroom-data');
const TM = require('../src/shared/showroom-tvmodels');
const VARS = require('../src/ui/showroom/showroom-variants');
const R = require('../src/shared/showroom-rooms');
const VM = require('../src/main/showroom-main');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const T0 = Date.UTC(2026, 0, 1);
const PROG = { level: 4, xp: 100, skin: { knight: 'klasik', chicken: 'klasik' }, tokensTotal: 9000, minutesTotal: 120 };
const COLORS = { wall: '#3b4a6b', wall2: '#34425f', floor: '#8a5a3a', floor2: '#7a4e31', trim: '#2a1e18', shelf: '#6a4a2a', shadow: '#1b1a26' };
const MODEL_IDS = ['modern', 'tup', 'antenli', 'plazma', 'hologram'];

function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
  };
  return { ctx, rec };
}

// Genel değişkenleri geçici değiştirir; sonunda eski değerlere döner.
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

// Sahte TV modelleri: her model için çerçeve (draw/overlay) çağrıları kaydedilir.
function fakeModels(log) {
  return {
    IDS: MODEL_IDS,
    NAMES: TM.NAMES,
    has: (id) => MODEL_IDS.includes(id),
    frame(id) {
      if (id === 'modern' || !MODEL_IDS.includes(id)) return null;
      return {
        draw(ctx, x, y, w, h, t) { log.push({ kind: 'model', id, x, y, w, h, t }); },
        overlay(ctx, x, y, w, h, t) { log.push({ kind: 'overlay', id, x, y, w, h, t }); },
        extraH: 0,
      };
    },
  };
}

function fakeRooms(log) {
  return {
    IDS: R.IDS,
    has: (id) => R.IDS.includes(id),
    drawRoom(ctx, id, opts) { log.push({ kind: 'room', id, opts }); ctx.fillRect(0, 0, 1, 1); return true; },
  };
}

// Oda çerçevesi varyantı (hippi): modelsiz odada kullanılır; model seçiliyse ezilmeli.
function fakeVariants(log) {
  return {
    get: () => null,
    tvFrame: (room) => (room === 'hippi'
      ? { draw(ctx, x, y, w, h, t) { log.push({ kind: 'roomTv', x, y, w, h, t }); } }
      : null),
  };
}

const PROG_SUM = PROG;

// ---- Kayıt ve doğrulama ----

test('show.tv.model: geçerli kimlik korunur; bilinmeyen, bozuk ya da eksik model modern olur', () => {
  for (const id of MODEL_IDS) assert.equal(V.sanitize({ show: { tv: { model: id } } }).show.tv.model, id, id);
  for (const bad of ['yok', '__proto__', 5, null, '', ['tup']]) {
    assert.equal(V.sanitize({ show: { tv: { model: bad } } }).show.tv.model, 'modern', String(bad));
  }
  assert.equal(V.sanitize({ show: { tv: { on: true, channel: 'araba' } } }).show.tv.model, 'modern');
  assert.equal(V.sanitize(null).show.tv.model, 'modern');
  assert.equal(V.defaultState().show.tv.model, 'modern');
});

test('eski vitrin.json (model alanı yok) bozulmadan okunur; tv alanı ve kanal aynı kalır', () => {
  const old = { v: 1, show: { slots: { 'shelf-a': 'kitap' }, tv: { on: false, channel: 'uzay' }, room: 'hippi' } };
  const s = V.sanitize(old);
  assert.deepEqual(s.show.tv, { on: false, channel: 'uzay', model: 'modern' });
  assert.deepEqual(s.show.slots, { 'shelf-a': 'kitap' });
  assert.equal(s.show.room, 'hippi');
});

test('setTvModel: bilinen kimlik kabul edilir, girdi değişmez; bilinmeyen reddedilir (bad_model)', () => {
  const s0 = V.defaultState();
  const r = V.setTvModel(s0, 'hologram');
  assert.equal(r.ok, true);
  assert.equal(r.state.show.tv.model, 'hologram');
  assert.equal(r.state.show.tv.channel, s0.show.tv.channel); // kanal ve açık/kapalı korunur
  assert.equal(r.state.show.tv.on, s0.show.tv.on);
  assert.equal(s0.show.tv.model, 'modern'); // girdi değişmedi
  for (const bad of ['yok', '__proto__', '', 5, null, undefined, 'MODERN']) {
    const x = V.setTvModel(s0, bad);
    assert.equal(x.ok, false, String(bad));
    assert.equal(x.reason, 'bad_model');
    assert.equal(x.state, s0);
  }
  for (const id of MODEL_IDS) assert.equal(V.setTvModel(s0, id).ok, true, id);
});

test('setTvModel oda seçimini değiştirmez; setRoom model seçimini değiştirmez', () => {
  const s = V.setTvModel(V.setRoom(V.defaultState(), 'saray').state, 'plazma').state;
  assert.equal(s.show.room, 'saray');
  assert.equal(s.show.tv.model, 'plazma');
  const s2 = V.setRoom(s, 'hippi').state;
  assert.equal(s2.show.tv.model, 'plazma');
});

// ---- Paylaşım özeti: tm ----

test('özet: modern modelde tm yazılmaz; canonical eski imzayla aynı', () => {
  const sum = V.buildSummary(V.defaultState(), PROG_SUM, T0);
  assert.ok(sum.tv);
  assert.equal('tm' in sum.tv, false);
  assert.equal(V.canonical(sum).includes('"tm"'), false);
  assert.equal(V.canonical(sum).includes('"tv":{"on":true,"ch":"araba"}'), true);
});

test('özet: modern dışı model tm olarak yazılır, sığar ve imzaya girer', () => {
  const s = V.setTvModel(V.defaultState(), 'antenli').state;
  const sum = V.buildSummary(s, PROG_SUM, T0);
  assert.equal(sum.tv.tm, 'antenli');
  assert.ok(V.summaryFits(sum));
  assert.ok(V.canonical(sum).includes('"tv":{"on":true,"ch":"araba","tm":"antenli"}'));
});

test('özet: TV kilitliyken (seviye düşük) tv null, tm yok', () => {
  const s = V.setTvModel(V.defaultState(), 'tup').state;
  const sum = V.buildSummary(s, { level: 2, xp: 0, skin: {} }, T0);
  assert.equal(sum.tv, null);
});

test('doğrulayıcı tm: beyaz liste; bilinmeyen/bozuk tm özeti REDDETMEZ, alan düşer; modern yazılmaz', () => {
  const raw = { v: 1, lv: 4, xp: 0, sk: { k: 'klasik', c: 'klasik' }, sl: {}, tv: { on: true, ch: 'araba' }, fl: [], ct: [], ta: 0 };
  const ok = V.validateSummary({ ...raw, tv: { on: true, ch: 'araba', tm: 'tup' } });
  assert.equal(ok.ok, true);
  assert.equal(ok.summary.tv.tm, 'tup');
  for (const bad of ['yok', '<script>', '__proto__', 5, null, '', 'modern']) {
    const r = V.validateSummary({ ...raw, tv: { on: true, ch: 'araba', tm: bad } });
    assert.equal(r.ok, true, String(bad));
    assert.equal('tm' in r.summary.tv, false, String(bad));
  }
  // tv null iken tm sorunsuz yok sayılır (tv özeti yok)
  assert.equal(V.validateSummary({ ...raw, tv: null }).ok, true);
  // Bilinmeyen tv anahtarı (tm dışında) eskisi gibi düşürülür; özet reddedilmez
  assert.equal(V.validateSummary({ ...raw, tv: { on: true, ch: 'araba', tm: 'hologram', x: 1 } }).ok, true);
});

test('eski özet (tm yok) geçerli kalır ve imzası değişmez', () => {
  const raw = { v: 1, lv: 4, xp: 0, sk: { k: 'klasik', c: 'klasik' }, sl: {}, tv: { on: false, ch: 'araba' }, fl: [], ct: [], ta: 0 };
  const s = V.validateSummary(raw).summary;
  assert.equal(V.canonical(s), JSON.stringify({
    v: 1, lv: 4, xp: 0, sk: { k: 'klasik', c: 'klasik' }, sl: [], tv: { on: false, ch: 'araba' }, fl: [], ct: [], ta: 0,
  }));
});

test('en kötü durum + tm + rm: özet boyutu sınırın altında kalır', () => {
  const sl = {};
  const used = new Set();
  for (const slot of D.SLOTS) { const p = D.PROPS.find((x) => x.kind === slot.kind && !used.has(x.id)); used.add(p.id); sl[slot.id] = p.id; }
  const raw = { v: 1, lv: 30, xp: 999999999, sk: { k: 'a'.repeat(24), c: 'a'.repeat(24) }, sl,
    tv: { on: true, ch: 'ates', tm: 'hologram' }, fl: new Array(3).fill({ s: 'kozmik', st: 3, d: 3, cb: 99999 }),
    ct: new Array(4).fill({ s: 'gececicegi', cb: 99999 }), ta: 999999999, rm: 'ortacag' };
  const r = V.validateSummary(raw);
  assert.ok(r.ok);
  assert.ok(V.summaryBytes(r.summary) < V.MAX_SUMMARY_BYTES, String(V.summaryBytes(r.summary)));
});

// ---- drawScene: model çerçevesi ----

test('drawScene: seçili model çerçevesi çağrılır (draw + overlay), kutu TV_POS', () => {
  const log = [];
  withGlobals({ DCTvModels: fakeModels(log), DCRooms: undefined, DCVariants: undefined, DCGfx: undefined }, () => {
    A.drawScene(fakeCtx().ctx, { colors: COLORS, slots: {}, tv: { on: true, ch: 'araba', tm: 'tup' }, cut: [], skin: null, t: 1 });
    const P = D.TV_POS;
    const draw = log.find((e) => e.kind === 'model');
    assert.ok(draw, 'model çerçevesi çizilmeli');
    assert.equal(draw.id, 'tup');
    assert.equal(draw.x, P.ax - P.w / 2);
    assert.equal(draw.y, P.ay - P.h);
    assert.equal(draw.t, 1);
    assert.ok(log.find((e) => e.kind === 'overlay' && e.id === 'tup'), 'TV açıkken overlay çizilmeli');
  });
});

test('drawScene: model, yeni odanın TV çerçevesini (varyant) ezer', () => {
  const log = [];
  withGlobals({ DCTvModels: fakeModels(log), DCRooms: fakeRooms([]), DCVariants: fakeVariants(log), DCGfx: undefined }, () => {
    A.drawScene(fakeCtx().ctx, { colors: COLORS, room: 'hippi', slots: {}, tv: { on: true, ch: 'araba', tm: 'plazma' }, cut: [], skin: null, t: 0 });
    assert.ok(log.some((e) => e.kind === 'model' && e.id === 'plazma'));
    assert.equal(log.filter((e) => e.kind === 'roomTv').length, 0, 'oda çerçevesi çizilmemeli');
  });
});

test('drawScene: modern modelde oda TV çerçevesi (yeni oda, yüksek kalite) aynen kullanılır', () => {
  const log = [];
  withGlobals({ DCTvModels: fakeModels(log), DCRooms: fakeRooms([]), DCVariants: fakeVariants(log), DCGfx: undefined }, () => {
    A.drawScene(fakeCtx().ctx, { colors: COLORS, room: 'hippi', slots: {}, tv: { on: true, ch: 'araba', tm: 'modern' }, cut: [], skin: null, t: 0 });
    assert.equal(log.filter((e) => e.kind === 'model' || e.kind === 'overlay').length, 0);
    assert.equal(log.filter((e) => e.kind === 'roomTv').length, 1);
  });
});

test('drawScene: modern (tm yok ya da model alanı) eski çizimle birebir aynı', () => {
  withGlobals({ DCTvModels: TM, DCRooms: undefined, DCVariants: undefined, DCGfx: undefined }, () => {
    const base = { colors: COLORS, slots: { 'shelf-a': 'kitap' }, cut: [], skin: null, t: 0.5 };
    const ref = fakeCtx(); A.drawScene(ref.ctx, { ...base, tv: { on: true, ch: 'araba' } });
    const withM = fakeCtx(); A.drawScene(withM.ctx, { ...base, tv: { on: true, ch: 'araba', tm: 'modern' } });
    const withOld = fakeCtx(); A.drawScene(withOld.ctx, { ...base, tv: { on: true, ch: 'araba', model: 'modern' } });
    assert.deepEqual(withM.rec, ref.rec);
    assert.deepEqual(withOld.rec, ref.rec);
  });
});

test('drawScene: model alanı tm yoksa model alanından okunur (tm öncelikli)', () => {
  const log = [];
  withGlobals({ DCTvModels: fakeModels(log), DCRooms: undefined, DCVariants: undefined, DCGfx: undefined }, () => {
    A.drawScene(fakeCtx().ctx, { colors: COLORS, slots: {}, tv: { on: true, ch: 'araba', model: 'hologram' }, cut: [], skin: null, t: 0 });
    assert.ok(log.some((e) => e.kind === 'model' && e.id === 'hologram'));
    log.length = 0;
    A.drawScene(fakeCtx().ctx, { colors: COLORS, slots: {}, tv: { on: true, ch: 'araba', tm: 'tup', model: 'hologram' }, cut: [], skin: null, t: 0 });
    assert.ok(log.some((e) => e.kind === 'model' && e.id === 'tup'));
    assert.equal(log.some((e) => e.kind === 'model' && e.id === 'hologram'), false);
  });
});

test('drawScene: bilinmeyen model modern sayılır (model çizimi yok, eski yol)', () => {
  const log = [];
  withGlobals({ DCTvModels: fakeModels(log), DCRooms: undefined, DCVariants: undefined, DCGfx: undefined }, () => {
    const ref = fakeCtx(); A.drawScene(ref.ctx, { colors: COLORS, slots: {}, tv: { on: true, ch: 'araba' }, cut: [], skin: null, t: 0 });
    const bil = fakeCtx(); A.drawScene(bil.ctx, { colors: COLORS, slots: {}, tv: { on: true, ch: 'araba', tm: 'yok' }, cut: [], skin: null, t: 0 });
    assert.equal(log.length, 0);
    assert.deepEqual(bil.rec, ref.rec);
  });
});

test('drawScene: Düşük kalitede model yine çizilir; oda varyantı çizilmez', () => {
  const log = [];
  withGlobals({ DCTvModels: fakeModels(log), DCRooms: fakeRooms([]), DCVariants: fakeVariants(log), DCGfx: { isHigh: () => false } }, () => {
    const c = fakeCtx();
    A.drawScene(c.ctx, { colors: COLORS, room: 'hippi', slots: {}, tv: { on: true, ch: 'araba', tm: 'antenli' }, cut: [], skin: null, t: 0 });
    assert.ok(log.some((e) => e.kind === 'model' && e.id === 'antenli'), 'Düşük kalitede model çizilmeli');
    assert.equal(log.filter((e) => e.kind === 'roomTv').length, 0, 'Düşük kalitede oda varyantı çizilmemeli');
    assert.ok(c.rec.length > 0);
  });
});

test('drawScene: TV kapalıyken model govdesi çizilir, overlay çizilmez', () => {
  const log = [];
  withGlobals({ DCTvModels: fakeModels(log), DCRooms: undefined, DCVariants: undefined, DCGfx: undefined }, () => {
    A.drawScene(fakeCtx().ctx, { colors: COLORS, slots: {}, tv: { on: false, ch: 'araba', tm: 'hologram' }, cut: [], skin: null, t: 0 });
    assert.ok(log.some((e) => e.kind === 'model' && e.id === 'hologram'), 'gövde kapalıda da çizilmeli');
    assert.equal(log.filter((e) => e.kind === 'overlay').length, 0, 'overlay kapalıda çizilmemeli');
  });
});

test('drawScene: gerçek modüllerle her model kutu içinde çizer ve varsayılandan farklıdır', () => {
  withGlobals({ DCTvModels: TM, DCRooms: undefined, DCVariants: undefined, DCGfx: undefined }, () => {
    const W = D.SCENE.w, H = D.SCENE.h;
    const inScene = (r) => r.w > 0 && r.h > 0 && r.x >= -12 && r.y >= -12 && r.x + r.w <= W + 12 && r.y + r.h <= H + 12;
    const base = { colors: COLORS, slots: {}, cut: [], skin: null, t: 1.3 };
    const def = fakeCtx(); A.drawScene(def.ctx, { ...base, tv: { on: true, ch: 'uzay' } });
    for (const id of MODEL_IDS.slice(1)) {
      const c = fakeCtx();
      assert.doesNotThrow(() => A.drawScene(c.ctx, { ...base, tv: { on: true, ch: 'uzay', tm: id } }), id);
      assert.ok(c.rec.length > 0, id);
      assert.ok(c.rec.every((r) => inScene(r)), id + ' kutu dışına çizdi');
      assert.notDeepEqual(c.rec, def.rec, id + ' varsayılanla aynı');
    }
  });
});

test('drawTv: çerçeve verilince ultima gövdesi kullanılmaz; modern (çerçeve yok) ultima gövdesi kalır', () => {
  const ultimaNull = fakeCtx(); A.drawTv(ultimaNull.ctx, 0, 0, 'araba', 0, true, 'ultima', null);
  const ultimaModern = fakeCtx(); A.drawTv(ultimaModern.ctx, 0, 0, 'araba', 0, true, 'ultima', TM.frame('modern'));
  assert.deepEqual(ultimaModern.rec, ultimaNull.rec);
  const ultimaTup = fakeCtx(); A.drawTv(ultimaTup.ctx, 0, 0, 'araba', 0, true, 'ultima', TM.frame('tup'));
  assert.notDeepEqual(ultimaTup.rec, ultimaNull.rec);
});

test('TM.frame: modern null; diğer modeller draw/overlay sözleşmesini taşır', () => {
  assert.equal(TM.frame('modern'), null);
  assert.equal(TM.frame('yok'), null);
  for (const id of MODEL_IDS.slice(1)) {
    const f = TM.frame(id);
    assert.equal(typeof f.draw, 'function', id);
  }
  assert.equal(typeof TM.frame('hologram').overlay, 'function');
  assert.equal(typeof TM.frame('plazma').overlay, 'function');
  assert.equal(TM.frame('antenli').overlay, undefined);
});

// ---- Kalıcı setTvModel (vitrin-main) ----

test('vitrin-main setTvModel: TV kilitliyken reddedilir (locked); açıkken doğrulanır ve kaydedilir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-tvm-'));
  try {
    const sent = [];
    const locked = VM.createVitrin({ dir: path.join(dir, 'a'), send: (ch) => sent.push(ch) });
    fs.mkdirSync(path.join(dir, 'a'));
    locked.start();
    assert.equal(locked.setTvModel('tup').reason, 'locked');
    locked.stop();

    const vit = VM.createVitrin({ dir: path.join(dir, 'b'), send: (ch) => sent.push(ch), levelOverride: 5 });
    fs.mkdirSync(path.join(dir, 'b'));
    vit.start();
    const bad = vit.setTvModel('yok');
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'bad_model');
    const ok = vit.setTvModel('tup');
    assert.equal(ok.ok, true);
    assert.equal(vit.get().show.tv.model, 'tup');
    assert.ok(sent.includes('vitrin:update'));
    vit.stop();
    assert.equal(VM.loadState(path.join(dir, 'b', 'vitrin.json')).state.show.tv.model, 'tup');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- IPC ve arayüz bağlantısı (grep tabanlı) ----

test('IPC: vitrin:setTvModel main.js kaydında, preload köprüsünde ve vitrin-main\'de bağlı', () => {
  assert.match(read('src/main/main.js'), /handleSecure\('vitrin:setTvModel', \(_e, id\) => \(vitrin \? vitrin\.setTvModel\(String\(id\)\) : vFail\(\)\), vFail\);/);
  assert.match(read('src/main/preload.js'), /setTvModel: \(id\) => ipcRenderer\.invoke\('vitrin:setTvModel', String\(id\)\)/);
  assert.match(read('src/main/showroom-main.js'), /const r = V\.setTvModel\(state, String\(id\)\);/);
  assert.match(read('src/main/showroom-main.js'), /if \(!V\.tvUnlocked\(level\(\)\)\) return fail\('locked'\);/);
});

test('arayüz: TV modeli seçici yalnız textContent/createElement ile kurulur ve radyo grubudur', () => {
  const ui = read('src/ui/showroom/showroom-ui.js');
  const a = ui.indexOf('// ---- TV modeli seçici');
  const b = ui.indexOf('function renderShare()');
  assert.ok(a > 0 && b > a, 'TV modeli seçici bölümü bulunamadı');
  const seg = ui.slice(a, b);
  assert.doesNotMatch(seg, /innerHTML|insertAdjacentHTML/);
  assert.match(seg, /role: 'radiogroup', 'aria-label': tr\('TV modeli'\)/);
  assert.match(seg, /setAttribute\('aria-checked'/);
  assert.match(seg, /if \(e\.key === 'ArrowRight'/);
  assert.match(seg, /act\(VA\(\)\.setTvModel\(id\)\)/);
  assert.match(seg, /TV modeli bulunamadı|DCTvModels/);
  assert.doesNotMatch(ui, /Math\.random/);
});

test('arayüz: TV satırı kilitliyken gösterilmez (renderTv erken çıkış) ve model satırı TV bölümüne eklenir', () => {
  const ui = read('src/ui/showroom/showroom-ui.js');
  const a = ui.indexOf('function renderTv()');
  const b = ui.indexOf('// ---- TV modeli seçici');
  assert.ok(a > 0 && b > a);
  const seg = ui.slice(a, b);
  assert.match(seg, /if \(!v\.tvUnlocked\) \{[\s\S]*?return;\s*\}/);
  assert.match(seg, /if \(S\.modelWrap\) \{ el\.appendChild\(S\.modelWrap\); renderModels\(\); \}/);
});

test('arayüz: sahne girdisi TV modelini taşır (normModel tm, sceneOwn tm, özet tm)', () => {
  const ui = read('src/ui/showroom/showroom-ui.js');
  assert.match(ui, /tv: v\.tvUnlocked && sh\.tv \? \{ on: !!sh\.tv\.on, ch: sh\.tv\.channel, tm: sh\.tv\.model \} : null/);
  assert.match(ui, /tv = \{ on: src\.tv\.on === true, ch: ch\.id, tm \}/);
});

test('index.html: showroom-tvmodels.js, showroom-art.js den ÖNCE yüklenir', () => {
  const html = read('src/ui/index.html');
  const tm = html.indexOf('src="../shared/showroom-tvmodels.js"');
  const art = html.indexOf('src="showroom/showroom-art.js"');
  assert.ok(tm > 0 && art > tm, 'sıra yanlış');
});

test('showroom-art.js: model çerçevesi önceliği ve overlay çağrısı kaynakta var; Math.random yok', () => {
  const art = read('src/ui/showroom/showroom-art.js');
  assert.match(art, /modelFrame \|\| tvFrame/);
  assert.match(art, /frame\.overlay\(ctx, x, y, P\.w, P\.h, finiteT\(t\)\)/);
  assert.doesNotMatch(art, /Math\.random/);
  assert.doesNotMatch(read('src/shared/showroom-utils.js'), /Math\.random/);
});

test('oda kimlikleri ve varyant tablosu değişmedi (regresyon)', () => {
  assert.equal(R.IDS.length, 4);
  assert.ok(VARS.list().length > 0);
});
