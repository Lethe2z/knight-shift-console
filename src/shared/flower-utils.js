'use strict';
// Çiçek sistemi: SAF mantık (durum makinesi, çürüme, kombo, saat koruması). Girdi durumunu DEĞİŞTİRMEZ.
// Node'da (module.exports) ve tarayıcıda (window.DCFlower) çalışır. Sayılar showroom-data.js RULES tablosunda.
// Zaman: tüm hesaplar "etkin saat" (createClock) ile yapılır; saat geri alınırsa ya da ileri sıçrarsa
// çiçekler haksız yere çürümez/canlanmaz.
(function (g) {
  const D = (typeof module !== 'undefined' && module.exports) ? require('./showroom-data') : g.DCVitrinData;
  const R = D.RULES;
  const MAX_TS = 8.64e15;
  const MAX_POTS = 3;

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const clampInt = (v, lo, hi, def) => (isNum(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : def);
  const clampTs = (v) => (isNum(v) && v >= 0 && v <= MAX_TS ? Math.floor(v) : 0);

  // ---- Saat koruması ----
  function monoDefault() {
    if (typeof performance !== 'undefined' && performance.now) return performance.now();
    return Number(process.hrtime.bigint()) / 1e6;
  }
  // wall: duvar saati (ms epoch), mono: tek yönlü saat (ms), persisted: son kaydedilen etkin zaman.
  // now() hiçbir zaman geriye gitmez. Çalışırken adım: duvar farkı makulse o; saat geri alındıysa gerçek geçen süre;
  // ileri sıçramada en çok (gerçek süre + SLEEP_CAP_MS). Açılışta kapalı kalma süresi MAX_OFFLINE_MS ile sınırlı.
  function createClock(opts) {
    const o = opts || {};
    const wall = typeof o.wall === 'function' ? o.wall : Date.now;
    const mono = typeof o.mono === 'function' ? o.mono : monoDefault;
    let lastWall = wall();
    let lastMono = mono();
    let eff;
    const p = o.persisted;
    if (!(isNum(p) && p > 0)) {
      eff = lastWall;
    } else {
      const gap = lastWall - p;
      if (gap < 0) eff = p - lastWall > R.MAX_OFFLINE_MS ? lastWall : p; // saat geri alınmış: dondur (aşırıysa sıfırla)
      else eff = p + Math.min(gap, R.MAX_OFFLINE_MS);
    }
    return {
      now() {
        const w = wall();
        const m = mono();
        const dW = w - lastWall;
        const dM = Math.max(0, m - lastMono);
        lastWall = w;
        lastMono = m;
        let d;
        if (dW < 0) d = dM;
        else if (dW <= dM + R.CLOCK_TOLERANCE_MS) d = dW;
        else d = Math.min(dW, dM + R.SLEEP_CAP_MS);
        eff += Math.max(0, d);
        return eff;
      },
      snapshot: () => eff,
    };
  }

  // ---- Zaman yardımcıları ----
  const windowIndex = (ts) => Math.floor(ts / R.WINDOW_MS);
  const nextWindowAt = (ts) => (windowIndex(ts) + 1) * R.WINDOW_MS;
  const rotMs = (speciesId) => {
    const sp = D.SPECIES_BY_ID[speciesId];
    return (sp ? D.HABITS[sp.habit].rotHours : 48) * 3600 * 1000;
  };
  // Çürüme oranı: (şimdi - son sulama) / çürüme süresi (0 = taze, >=1 = çürük)
  function rotRatio(pot, now) {
    if (!pot || !pot.species) return 0;
    if (pot.dead) return 1.2;
    const e = Math.max(0, now - pot.lastWaterAt);
    return Math.min(1.2, e / rotMs(pot.species));
  }
  // 0 canlı, 1 solgun, 2 kuru, 3 çürük
  function decayStage(ratio) {
    if (ratio < R.DECAY_ALIVE) return 0;
    if (ratio < R.DECAY_WILT) return 1;
    if (ratio < R.DECAY_DRY) return 2;
    return 3;
  }

  // ---- Durum ----
  const emptyPot = (id) => ({
    id, species: null, stage: 0, plantedAt: 0, lastWaterAt: 0, lastWaterWin: -1,
    combo: 0, streak: 0, best: 0, waterings: 0, dead: false, seenRot: 0,
  });
  function defaultGarden() {
    return { pots: [emptyPot('p1'), emptyPot('p2'), emptyPot('p3')] };
  }
  function sanitizePot(raw, id) {
    const p = emptyPot(id);
    if (!raw || typeof raw !== 'object') return p;
    if (typeof raw.species === 'string' && D.SPECIES_BY_ID[raw.species]) {
      p.species = raw.species;
      p.stage = clampInt(raw.stage, 0, R.MAX_STAGE, 0);
      p.plantedAt = clampTs(raw.plantedAt);
      p.lastWaterAt = clampTs(raw.lastWaterAt);
      p.lastWaterWin = clampInt(raw.lastWaterWin, -1, 1e9, -1);
      p.combo = clampInt(raw.combo, 0, 1e6, 0);
      p.streak = clampInt(raw.streak, 0, 1e6, 0);
      p.best = Math.max(p.combo, clampInt(raw.best, 0, 1e6, 0));
      p.waterings = clampInt(raw.waterings, 0, 1e7, 0);
      p.dead = raw.dead === true;
      p.seenRot = isNum(raw.seenRot) ? Math.min(1.2, Math.max(0, raw.seenRot)) : 0;
    }
    return p;
  }
  function sanitizeGarden(raw) {
    const out = defaultGarden();
    if (raw && Array.isArray(raw.pots)) {
      out.pots = out.pots.map((d, i) => sanitizePot(raw.pots[i], d.id));
    }
    return out;
  }
  function sanitizeCut(raw) {
    const out = [];
    if (!Array.isArray(raw)) return out;
    for (const c of raw) {
      if (!c || typeof c !== 'object' || typeof c.species !== 'string' || !D.SPECIES_BY_ID[c.species]) continue;
      const id = typeof c.id === 'string' && /^[a-z0-9-]{1,24}$/.test(c.id) ? c.id : 'c' + out.length;
      if (out.some((x) => x.id === id)) continue;
      out.push({ id, species: c.species, combo: clampInt(c.combo, 0, 1e6, 0), cutAt: clampTs(c.cutAt) });
      if (out.length >= R.MAX_CUT) break;
    }
    return out;
  }

  const potsAllowed = (level) => {
    let n = 1;
    for (const [lv, c] of R.POTS_BY_LEVEL) if (level >= lv) n = c;
    return Math.min(MAX_POTS, n);
  };
  const speciesAvailable = (level) => D.SPECIES.filter((s) => s.level <= level);
  const clone = (garden) => ({ pots: garden.pots.map((p) => ({ ...p })) });
  const mult = (streak) => Math.min(R.COMBO_MULT_CAP, Math.pow(2, Math.floor(streak / R.COMBO_STEP)));

  // Çürümüş (>=1) çiçekleri kalıcı olarak öldü işaretler (geri alınan saat onları diriltemesin).
  function refresh(garden, now) {
    const gd = clone(garden);
    for (const p of gd.pots) {
      if (p.species && !p.dead && rotRatio(p, now) >= R.DECAY_DRY) p.dead = true;
    }
    return gd;
  }

  function plant(garden, potId, speciesId, level, now) {
    const gd = refresh(garden, now);
    const i = gd.pots.findIndex((p) => p.id === potId);
    if (i < 0) return { ok: false, reason: 'bad_pot', garden };
    if (i >= potsAllowed(level)) return { ok: false, reason: 'pot_locked', garden };
    const sp = D.SPECIES_BY_ID[speciesId];
    if (!sp) return { ok: false, reason: 'bad_species', garden };
    if (sp.level > level) return { ok: false, reason: 'species_locked', garden };
    if (gd.pots[i].species) return { ok: false, reason: 'occupied', garden };
    gd.pots[i] = { ...emptyPot(potId), species: speciesId, plantedAt: now, lastWaterAt: now };
    return { ok: true, garden: gd };
  }

  // level şimdilik yalnızca imza tutarlılığı için (saksı kilidi plant'te denetlenir).
  // eslint-disable-next-line no-unused-vars
  function water(garden, potId, level, now) {
    const gd = refresh(garden, now);
    const i = gd.pots.findIndex((p) => p.id === potId);
    if (i < 0) return { ok: false, reason: 'bad_pot', garden };
    const p = gd.pots[i];
    if (!p.species) return { ok: false, reason: 'empty', garden };
    if (p.dead) return { ok: false, reason: 'dead', garden };
    const win = windowIndex(now);
    if (p.lastWaterWin >= win) return { ok: false, reason: 'already', retryAt: nextWindowAt(now), garden };
    const onTime = decayStage(rotRatio(p, now)) < 2;
    const next = { ...p };
    next.lastWaterAt = now;
    next.lastWaterWin = win;
    next.waterings += 1;
    next.combo = onTime ? p.combo + 1 : 1;
    next.best = Math.max(p.best, next.combo);
    next.seenRot = 0;
    let xp;
    let m = 1;
    let grew = false;
    if (p.stage < R.MAX_STAGE) {
      next.stage = p.stage + 1;
      next.streak = 0;
      xp = R.WATER_XP;
      grew = true;
    } else {
      const before = onTime ? p.streak : 0;
      m = mult(before);
      xp = R.COMBO_BASE_XP * m;
      next.streak = before + 1;
    }
    gd.pots[i] = next;
    return { ok: true, garden: gd, xp, mult: m, grew, stage: next.stage, combo: next.combo };
  }

  function cut(garden, cuts, potId, now) {
    const gd = refresh(garden, now);
    const i = gd.pots.findIndex((p) => p.id === potId);
    if (i < 0) return { ok: false, reason: 'bad_pot', garden, cuts };
    const p = gd.pots[i];
    if (!p.species) return { ok: false, reason: 'empty', garden, cuts };
    if (p.dead || p.stage < R.MAX_STAGE) return { ok: false, reason: 'not_ready', garden, cuts };
    if (decayStage(rotRatio(p, now)) > 1) return { ok: false, reason: 'not_ready', garden, cuts };
    if (cuts.length >= R.MAX_CUT) return { ok: false, reason: 'cut_full', garden, cuts };
    let n = cuts.length;
    let id = 'c' + now.toString(36) + '-' + n;
    while (cuts.some((c) => c.id === id)) id = 'c' + now.toString(36) + '-' + (++n);
    id = id.slice(0, 24);
    const item = { id, species: p.species, combo: p.combo, cutAt: now };
    gd.pots[i] = emptyPot(p.id);
    return { ok: true, garden: gd, cuts: cuts.concat([item]), item, xp: R.CUT_XP };
  }

  function removeCut(cuts, id) {
    return cuts.filter((c) => c.id !== id);
  }
  // Çürümüş çiçeği saksıdan kaldırır (XP yok).
  function clearPot(garden, potId, now) {
    const gd = refresh(garden, now);
    const i = gd.pots.findIndex((p) => p.id === potId);
    if (i < 0) return { ok: false, reason: 'bad_pot', garden };
    if (!gd.pots[i].species) return { ok: false, reason: 'empty', garden };
    if (!gd.pots[i].dead) return { ok: false, reason: 'alive', garden };
    gd.pots[i] = emptyPot(potId);
    return { ok: true, garden: gd };
  }
  // Arayüzün gördüğü çürüme animasyonu konumunu kaydeder (yalnızca ileri gider).
  function markSeen(garden, potId, ratio) {
    const gd = clone(garden);
    const p = gd.pots.find((x) => x.id === potId);
    if (p && p.species && isNum(ratio)) p.seenRot = Math.min(1.2, Math.max(p.seenRot, ratio));
    return gd;
  }

  function comboLabel(windows) {
    const w = clampInt(windows, 0, 1e6, 0);
    const days = Math.round((w * R.WINDOW_MS) / (24 * 3600 * 1000) * 10) / 10;
    return { windows: w, days, text: w + ' pencere (~' + days + ' gün)' };
  }
  // Ortalama günlük tokene göre önerilen tür sınıfı
  function suggestHabit(avgDailyTokens) {
    const t = isNum(avgDailyTokens) ? avgDailyTokens : 0;
    if (t >= R.HABIT_FREQUENT_TOKENS) return 'sik';
    if (t >= R.HABIT_NORMAL_TOKENS) return 'orta';
    return 'seyrek';
  }

  // Arayüz için saksı görünümü
  function potView(p, now) {
    const ratio = rotRatio(p, now);
    const win = windowIndex(now);
    return {
      id: p.id, species: p.species, stage: p.stage, dead: !!p.dead || (p.species ? decayStage(ratio) >= 3 : false),
      rot: ratio, decay: p.species ? (p.dead ? 3 : decayStage(ratio)) : 0,
      combo: p.combo, streak: p.streak, best: p.best, waterings: p.waterings, seenRot: p.seenRot,
      canWater: !!p.species && !p.dead && decayStage(ratio) < 3 && p.lastWaterWin < win,
      nextWaterAt: p.lastWaterWin >= win ? nextWindowAt(now) : now,
      comboMult: p.species && p.stage >= R.MAX_STAGE ? mult(decayStage(ratio) === 2 ? 0 : p.streak) : 1,
      canCut: !!p.species && !p.dead && p.stage >= R.MAX_STAGE && decayStage(ratio) <= 1,
    };
  }

  const api = {
    MAX_POTS, createClock, windowIndex, nextWindowAt, rotMs, rotRatio, decayStage,
    emptyPot, defaultGarden, sanitizeGarden, sanitizeCut, potsAllowed, speciesAvailable,
    refresh, plant, water, cut, removeCut, clearPot, markSeen, comboLabel, suggestHabit, potView, comboMultiplier: mult,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCFlower = api;
})(typeof window !== 'undefined' ? window : globalThis);
