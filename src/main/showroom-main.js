'use strict';
/* Vitrin / çiçek bahçesi: ana süreç yöneticisi. Durum userData\vitrin.json (kendi uygulama alanımız).
   Saf mantık flower-utils.js ve showroom-utils.js'te; burada yalnızca saat, kalıcılık, XP bağlantısı ve olaylar var.
   Bozuk dosya sessizce EZİLMEZ: yedeklenir (vitrin.json.bozuk-<zaman>). */
const path = require('path');
const JS = require('./json-store');
const F = require('../shared/flower-utils');
const V = require('../shared/showroom-utils');
const D = require('../shared/showroom-data');

const TICK_MS = 30 * 1000;
const SAVE_MIN_MS = 5000;

// Dosyayı json-store üzerinden okur. Yoksa varsayılan. Bozuksa json-store son iyi kopyadan geri yükler
// (yoksa varsayılan); bozuk dosyanın kanıt kopyası backedUp olarak döner.
function loadState(file) {
  const r = JS.readJsonEx(file, null);
  if (r.status === 'missing' || r.status === 'error') return { state: V.defaultState(), backedUp: null };
  if (r.status === 'reset') return { state: V.defaultState(), backedUp: r.backup };
  try {
    return { state: V.sanitize(r.data), backedUp: r.backup };
  } catch (e) {
    return { state: V.defaultState(), backedUp: r.backup };
  }
}

function localDayKey(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

// opts: { dir, progress:{get(), addBonusXp(n)}, send(channel, payload), wall?, mono? (sınama için sahte saat) }
function createVitrin(opts) {
  const file = path.join(opts.dir, 'vitrin.json');
  const send = opts.send || (() => {});
  const progress = opts.progress;
  const loaded = loadState(file);
  let state = loaded.state;
  const clock = F.createClock({ wall: opts.wall, mono: opts.mono, persisted: state.clock.eff });
  let now = clock.now();
  let lastSave = 0;
  let timer = null;
  let lastSig = '';

  const pstate = () => {
    const p = progress && progress.get ? progress.get() : null;
    return p && p.state ? p.state : { level: 1, xp: 0, tokensTotal: 0, minutesTotal: 0, skin: {} };
  };
  const level = () => (opts.levelOverride > 0 ? opts.levelOverride : pstate().level); // levelOverride: yalnız ekran görüntüsü aracı

  function save(force) {
    const t = Date.now();
    if (!force && t - lastSave < SAVE_MIN_MS) return;
    lastSave = t;
    state = { ...state, clock: { eff: Math.floor(now) } };
    try { JS.writeJsonAtomic(file, state); } catch (e) { console.error('[vitrin] yazilamadi:', e && e.message); }
  }

  function view() {
    const lv = level();
    const ps = pstate();
    const avg = V.avgDailyTokens(state.usage, ps);
    return {
      now,
      level: lv,
      pots: state.garden.pots.map((p, i) => ({ ...F.potView(p, now), locked: i >= F.potsAllowed(lv) })),
      potsAllowed: F.potsAllowed(lv),
      cut: state.cut.map((c) => ({ ...c, label: F.comboLabel(c.combo) })),
      show: state.show,
      share: state.share,
      profile: state.profile,
      unlockedProps: V.unlockedProps(lv).map((p) => p.id),
      unlockedChannels: V.unlockedChannels(lv).map((c) => c.id),
      tvUnlocked: V.tvUnlocked(lv),
      species: F.speciesAvailable(lv).map((s) => s.id),
      avgDailyTokens: avg,
      suggestedHabit: F.suggestHabit(avg),
      windowMs: D.RULES.WINDOW_MS,
      backedUp: loaded.backedUp,
    };
  }
  const decaySig = () => state.garden.pots.map((p) => p.species + ':' + F.potView(p, now).decay + ':' + (F.potView(p, now).canWater ? 1 : 0)).join('|');
  function emit() { lastSig = decaySig(); send('vitrin:update', view()); }

  function tick() {
    now = clock.now();
    const before = state.garden;
    state = { ...state, garden: F.refresh(state.garden, now) };
    const sig = decaySig();
    if (sig !== lastSig || before !== state.garden) { save(false); emit(); }
  }

  function start() {
    tick();
    save(true);
    timer = setInterval(tick, TICK_MS);
    if (timer.unref) timer.unref();
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    now = clock.now();
    save(true);
  }

  // ---- Eylemler (hepsi {ok, ...} döner, throw etmez) ----
  const done = (extra) => { save(false); emit(); return Object.assign({ ok: true }, extra || {}); };
  const fail = (reason) => ({ ok: false, reason });
  const touch = () => { now = clock.now(); };

  function plant(potId, speciesId) {
    touch();
    const r = F.plant(state.garden, String(potId), String(speciesId), level(), now);
    if (!r.ok) return fail(r.reason);
    state = { ...state, garden: r.garden };
    return done();
  }
  function water(potId) {
    touch();
    const r = F.water(state.garden, String(potId), level(), now);
    if (!r.ok) return Object.assign(fail(r.reason), { retryAt: r.retryAt });
    state = { ...state, garden: r.garden };
    const xp = progress && progress.addBonusXp ? progress.addBonusXp(r.xp) : r.xp;
    return done({ xp, mult: r.mult, grew: r.grew, combo: r.combo, stage: r.stage });
  }
  function cut(potId) {
    touch();
    const r = F.cut(state.garden, state.cut, String(potId), now);
    if (!r.ok) return fail(r.reason);
    state = { ...state, garden: r.garden, cut: r.cuts };
    const xp = progress && progress.addBonusXp ? progress.addBonusXp(r.xp) : r.xp;
    return done({ xp, item: r.item });
  }
  function clearPot(potId) {
    touch();
    const r = F.clearPot(state.garden, String(potId), now);
    if (!r.ok) return fail(r.reason);
    state = { ...state, garden: r.garden };
    return done();
  }
  function removeCut(id) {
    state = { ...state, cut: F.removeCut(state.cut, String(id)) };
    return done();
  }
  function markSeen(potId, ratio) {
    state = { ...state, garden: F.markSeen(state.garden, String(potId), Number(ratio)) };
    save(false);
    return { ok: true };
  }
  function place(slotId, propId) {
    const r = V.place(state, String(slotId), String(propId), level());
    if (!r.ok) return fail(r.reason);
    state = r.state;
    return done();
  }
  function unplace(slotId) {
    const r = V.unplace(state, String(slotId));
    if (!r.ok) return fail(r.reason);
    state = r.state;
    return done();
  }
  // Serbest konum (sürükle-bırak): x,y sayı değilse reddedilir; bölge/çakışma/kilit V.setPos'ta.
  function setPos(propId, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return fail('bad_pos');
    const r = V.setPos(state, String(propId), x, y, level());
    if (!r.ok) return fail(r.reason);
    state = r.state;
    return done({ blocked: !!r.blocked });
  }
  // Yuvalara sıfırla: tüm serbest konumlar silinir (geri alınamaz; arayüz açıklar).
  function resetPos() {
    state = V.resetPos(state).state;
    return done();
  }
  function setTv(patch) {
    const p = patch && typeof patch === 'object' ? patch : {};
    const r = V.setTv(state, { on: typeof p.on === 'boolean' ? p.on : undefined, channel: typeof p.channel === 'string' ? p.channel : undefined }, level());
    if (!r.ok) return fail(r.reason);
    state = r.state;
    return done();
  }
  function setVisibility(v) {
    const r = V.setVisibility(state, String(v));
    if (!r.ok) return fail(r.reason);
    state = r.state;
    return done();
  }
  // TV modeli: kilit (seviye) denetimi burada; kimlik doğrulaması V.setTvModel'de. Model yalnız TV açıldıktan sonra seçilir.
  function setTvModel(id) {
    if (!V.tvUnlocked(level())) return fail('locked');
    const r = V.setTvModel(state, String(id));
    if (!r.ok) return fail(r.reason);
    state = r.state;
    return done();
  }
  // Vitrin odası: kimlik doğrulanır (V.setRoom); bilinmeyen kimlik reddedilir.
  function setRoom(id) {
    const r = V.setRoom(state, String(id));
    if (!r.ok) return fail(r.reason);
    state = r.state;
    return done();
  }
  // Profil pozu ve görünüm. patch: {pose?, look?:{k?,c?}}; doğrulama V.setProfile'da (kilitli poz: pose_locked).
  function setProfile(patch) {
    const r = V.setProfile(state, patch, level());
    if (!r.ok) return fail(r.reason);
    state = r.state;
    return done();
  }
  // Bir tur tamamlandığında (main.js addTurn yanında) çağrılır: kullanım günü sayacı.
  function noteTurn() {
    state = V.noteUsage(state, localDayKey(Date.now()), pstate().tokensTotal);
    save(false);
  }
  // Paylaşım için temiz özet (null = paylaşılamaz)
  function summary() {
    touch();
    return V.buildSummary(state, pstate(), now);
  }

  return {
    start, stop, get: () => { touch(); return view(); }, plant, water, cut, clearPot, removeCut, markSeen,
    place, unplace, setPos, resetPos, setTv, setTvModel, setVisibility, setRoom, setProfile, noteTurn, summary, visibility: () => state.share.visibility,
  };
}

module.exports = { createVitrin, loadState, localDayKey };
