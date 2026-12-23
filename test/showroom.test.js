'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const V = require('../src/shared/showroom-utils');
const D = require('../src/shared/showroom-data');
const F = require('../src/shared/flower-utils');
const P = require('../src/shared/progress-utils');
const { createVitrin, loadState, localDayKey } = require('../src/main/showroom-main');

const H = 3600 * 1000;
const T0 = Date.UTC(2026, 0, 5, 3, 0, 0);

test('yerlestirme: tur ve seviye denetimi, tasima, kaldirma, saf', () => {
  const s0 = V.defaultState();
  const snap = JSON.stringify(s0);
  assert.equal(V.place(s0, 'shelf-a', 'gitar', 30).reason, 'wrong_kind');
  assert.equal(V.place(s0, 'floor-a', 'gitar', 5).reason, 'locked');
  assert.equal(V.place(s0, 'yok', 'kitap', 5).reason, 'bad_slot');
  assert.equal(V.place(s0, 'shelf-a', 'yok', 5).reason, 'bad_prop');
  let s = V.place(s0, 'shelf-a', 'kitap', 1).state;
  s = V.place(s, 'shelf-b', 'kitap', 1).state; // ayni prop tasinir
  assert.deepEqual(s.show.slots, { 'shelf-b': 'kitap' });
  s = V.unplace(s, 'shelf-b').state;
  assert.deepEqual(s.show.slots, {});
  assert.equal(JSON.stringify(s0), snap);
});

test('TV: seviye 3 acar; kanal seviyesi; acik/kapali', () => {
  const s = V.defaultState();
  assert.equal(V.setTv(s, { on: false }, 2).reason, 'locked');
  assert.equal(V.setTv(s, { channel: 'uzay' }, 5).reason, 'locked');
  assert.equal(V.setTv(s, { channel: 'yok' }, 30).reason, 'bad_channel');
  const r = V.setTv(s, { channel: 'uzay', on: false }, 10);
  assert.ok(r.ok); assert.deepEqual(r.state.show.tv, { on: false, channel: 'uzay', model: 'modern' });
  assert.deepEqual(V.unlockedChannels(2), []);
  assert.deepEqual(V.unlockedChannels(3).map((c) => c.id), ['araba']);
  assert.ok(D.TV_CHANNELS.length >= 5);
});

test('gorunurluk: varsayilan yalniz arkadaslar; gecersiz deger reddedilir', () => {
  const s = V.defaultState();
  assert.equal(s.share.visibility, 'friends');
  assert.equal(V.setVisibility(s, 'all').state.share.visibility, 'all');
  assert.equal(V.setVisibility(s, 'herkes!').ok, false);
  assert.equal(V.sanitize({ share: { visibility: 'x' } }).share.visibility, 'friends');
});

test('ortalama gunluk token: izleme >=3 gun ise izleme sonrasi, degilse toplamdan tahmin', () => {
  let s = V.defaultState();
  s = V.noteUsage(s, '2026-01-01', 5000);
  s = V.noteUsage(s, '2026-01-01', 6000); // ayni gun: sayilmaz
  assert.equal(s.usage.days, 1); assert.equal(s.usage.tokens0, 5000);
  s = V.noteUsage(s, '2026-01-02', 7000); s = V.noteUsage(s, '2026-01-03', 8000);
  assert.equal(s.usage.days, 3);
  assert.equal(V.avgDailyTokens(s.usage, { tokensTotal: 35000, minutesTotal: 100 }), 10000);
  // Az izleme: tahmin = toplam / ceil(dakika/120)
  assert.equal(V.avgDailyTokens({ days: 1, tokens0: 0 }, { tokensTotal: 24000, minutesTotal: 480 }), 6000);
  assert.equal(V.avgDailyTokens({ days: 0, tokens0: -1 }, { tokensTotal: 0, minutesTotal: 0 }), 0);
  assert.equal(V.noteUsage(s, 'bozuk', 1).usage.days, 3);
});

function validRaw() {
  return { v: 1, lv: 12, xp: 900, sk: { k: 'klasik', c: 'klasik' }, sl: { 'shelf-a': 'kitap', 'floor-a': 'gitar', 'wall-a': 'kilic' },
    tv: { on: true, ch: 'uzay' }, fl: [{ s: 'papatya', st: 3, d: 0, cb: 4 }], ct: [{ s: 'gul', cb: 9 }], ta: 12345 };
}

test('ozet dogrulayici: gecerli ozeti yeni temiz nesne olarak doner', () => {
  const raw = validRaw();
  const r = V.validateSummary(raw);
  assert.ok(r.ok);
  assert.notEqual(r.summary, raw);
  assert.deepEqual(r.summary, raw);
  assert.ok(V.summaryFits(r.summary));
  assert.equal(V.canonical(r.summary), V.canonical(V.validateSummary(JSON.parse(JSON.stringify(raw))).summary));
});

test('ozet dogrulayici: beyaz liste disi / zararli / sinir asan her sey reddedilir', () => {
  const mut = (f) => { const r = validRaw(); f(r); return V.validateSummary(r); };
  const cases = {
    unknown: (r) => { r.html = '<b>x</b>'; },
    version: (r) => { r.v = 2; },
    lv: (r) => { r.lv = 31; }, lv0: (r) => { r.lv = 0; }, lvf: (r) => { r.lv = 1.5; },
    xp: (r) => { r.xp = -1; }, ta: (r) => { r.ta = 'cok'; },
    skHtml: (r) => { r.sk.k = '<script>alert(1)</script>'; },
    skLong: (r) => { r.sk.c = 'a'.repeat(100); },
    slBadSlot: (r) => { r.sl['__proto__x'] = 'kitap'; },
    slKind: (r) => { r.sl['shelf-b'] = 'gitar'; },
    slLevel: (r) => { r.lv = 3; },
    slDup: (r) => { r.sl['shelf-b'] = 'kitap'; },
    slType: (r) => { r.sl['shelf-b'] = { x: 1 }; },
    tvCh: (r) => { r.tv.ch = 'yok'; }, tvLevel: (r) => { r.tv.ch = 'ates'; }, tvOn: (r) => { r.tv.on = 'evet'; },
    flMany: (r) => { r.fl = [r.fl[0], r.fl[0], r.fl[0], r.fl[0]]; },
    flSpecies: (r) => { r.fl[0].s = 'olmayan'; }, flStage: (r) => { r.fl[0].st = 4; }, flDecay: (r) => { r.fl[0].d = -1; },
    flCombo: (r) => { r.fl[0].cb = 1e9; },
    ctMany: (r) => { r.ct = new Array(5).fill({ s: 'gul', cb: 1 }); }, ctSpecies: (r) => { r.ct[0].s = 'x'; },
    notArray: (r) => { r.fl = { 0: 1 }; },
  };
  for (const [name, f] of Object.entries(cases)) assert.equal(mut(f).ok, false, name);
  for (const bad of [null, undefined, 5, 'x', [], [1]]) assert.equal(V.validateSummary(bad).ok, false);
  // skin beyaz listesi
  assert.equal(V.validateSummary(validRaw(), { knightSkins: ['x'], chickenSkins: ['klasik'] }).ok, false);
  assert.equal(V.validateSummary(validRaw(), { knightSkins: ['klasik'], chickenSkins: ['klasik'] }).ok, true);
  // __proto__ anahtari ham JSON'dan gelirse reddedilir
  assert.equal(V.validateSummary(JSON.parse('{"__proto__":{"x":1},"v":1}')).ok, false);
});

test('ozet insasi: kilitli prop/kanal dahil edilmez; olu cicek evresi; kesilmis cicek kombosu', () => {
  let s = V.defaultState();
  s = { ...s, show: { slots: { 'floor-a': 'gitar', 'shelf-a': 'kitap' }, tv: { on: true, channel: 'ates' } } };
  let g = F.plant(F.defaultGarden(), 'p1', 'ayciceegi', 1, T0).garden;
  s = { ...s, garden: g, cut: [{ id: 'c1', species: 'gul', combo: 6, cutAt: 1 }] };
  const sum = V.buildSummary(s, { level: 4, xp: 100, skin: { knight: 'klasik', chicken: 'klasik' }, tokensTotal: 9000, minutesTotal: 120 }, T0 + 30 * H);
  assert.deepEqual(sum.sl, { 'shelf-a': 'kitap' }); // gitar seviye 6
  assert.equal(sum.tv, null); // ates kanali seviye 26
  assert.equal(sum.fl[0].d, 3); // 24 saatlik tur 30 saatte curuk
  assert.deepEqual(sum.ct, [{ s: 'gul', cb: 6 }]);
  assert.equal(sum.ta, 9000 / 1);
  assert.ok(V.summaryBytes(sum) < V.MAX_SUMMARY_BYTES);
});

test('en kotu durum ozet boyutu sinirin altinda', () => {
  const sl = {};
  const used = new Set();
  for (const slot of D.SLOTS) { const p = D.PROPS.find((x) => x.kind === slot.kind && !used.has(x.id)); used.add(p.id); sl[slot.id] = p.id; }
  const raw = { v: 1, lv: 30, xp: 999999999, sk: { k: 'x'.repeat(24).replace(/x/g, 'a'), c: 'a'.repeat(24) }, sl,
    tv: { on: true, ch: 'ates' }, fl: new Array(3).fill({ s: 'kozmik', st: 3, d: 3, cb: 99999 }), ct: new Array(4).fill({ s: 'gececicegi', cb: 99999 }), ta: 999999999 };
  const r = V.validateSummary(raw);
  assert.ok(r.ok);
  assert.ok(V.summaryBytes(r.summary) < V.MAX_SUMMARY_BYTES, String(V.summaryBytes(r.summary)));
});

// ---- vitrin-main (kalicilik, XP, curume, yedekleme) ----
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dc-vitrin-')); }
function fakeProgress(level) {
  const st = { level, xp: 0, tokensTotal: 0, minutesTotal: 0, skin: { knight: 'klasik', chicken: 'klasik' } };
  return { st, get: () => ({ state: st }), addBonusXp: (n) => { st.xp += n; return n; } };
}
function clk(start) {
  const c = { w: start, m: 10 };
  return { c, wall: () => c.w, mono: () => c.m, adv(ms) { c.w += ms; c.m += ms; } };
}

test('vitrin-main: sulama XP verir, kaydeder, yeniden acilinca ayni durum ve kapaliyken curume', () => {
  const dir = tmpDir();
  const prog = fakeProgress(10);
  const k = clk(T0);
  const sent = [];
  const v1 = createVitrin({ dir, progress: prog, send: (ch, p) => sent.push([ch, p]), wall: k.wall, mono: k.mono });
  assert.equal(v1.plant('p1', 'ayciceegi').ok, true);
  k.adv(5 * H + 1);
  const w = v1.water('p1');
  assert.equal(w.ok, true); assert.equal(w.xp, D.RULES.WATER_XP); assert.equal(prog.st.xp, D.RULES.WATER_XP);
  assert.equal(v1.water('p1').reason, 'already');
  assert.equal(v1.place('shelf-a', 'kitap').ok, true);
  assert.equal(v1.place('floor-a', 'gitar').ok, true);
  assert.equal(v1.setTv({ channel: 'uzay' }).ok, true);
  assert.equal(v1.setVisibility('all').ok, true);
  assert.ok(sent.some(([ch]) => ch === 'vitrin:update'));
  v1.stop();
  assert.ok(fs.existsSync(path.join(dir, 'vitrin.json')));

  // Uygulama 30 saat kapali kaldi (24 saatlik tur): acilista curumus
  k.adv(30 * H);
  const v2 = createVitrin({ dir, progress: prog, send: () => {}, wall: k.wall, mono: k.mono });
  const view = v2.get();
  assert.equal(view.pots[0].species, 'ayciceegi');
  assert.equal(view.pots[0].decay, 3);
  assert.equal(view.pots[0].stage, 1);
  assert.equal(view.show.slots['shelf-a'], 'kitap');
  assert.equal(view.show.tv.channel, 'uzay');
  assert.equal(view.share.visibility, 'all');
  assert.equal(v2.water('p1').reason, 'dead');
  assert.equal(v2.clearPot('p1').ok, true);
  v2.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('vitrin-main: bozuk dosya ezilmez, yedeklenir; kullanim gunu ve ozet', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'vitrin.json');
  fs.writeFileSync(file, '{bozuk json', 'utf8');
  const prog = fakeProgress(8);
  const k = clk(T0);
  const v = createVitrin({ dir, progress: prog, send: () => {}, wall: k.wall, mono: k.mono });
  const baks = fs.readdirSync(dir).filter((f) => f.startsWith('vitrin.json.bozuk-'));
  assert.equal(baks.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, baks[0]), 'utf8'), '{bozuk json');
  assert.equal(v.get().backedUp !== null, true);
  v.noteTurn();
  const sum = v.summary();
  assert.ok(sum && sum.lv === 8 && sum.ta >= 0);
  assert.equal(v.setVisibility('kimse').ok, false);
  assert.equal(v.place('wall-a', 'gitar').ok, false);
  assert.equal(v.cut('p1').reason, 'empty');
  assert.equal(v.setTv({ channel: 'ates' }).reason, 'locked');
  v.stop();
  assert.equal(loadState(file).backedUp, null); // simdi gecerli dosya
  assert.match(localDayKey(T0), /^\d{4}-\d{2}-\d{2}$/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('progress.addXp: tam deger ekler, seviye atlatir, negatif/NaN etkisiz', () => {
  const s = P.defaultState();
  const a = P.addXp(s, 100);
  assert.equal(a.xp, 100); assert.equal(s.xp, 0);
  assert.equal(P.addXp(s, -5).xp, 0); assert.equal(P.addXp(s, NaN).xp, 0);
  assert.equal(P.addXp(s, P.xpForLevel(5)).level, 5);
});
