'use strict';
// Karakter XP / seviye / yemek ilerlemesi. Saf fonksiyonlar: hiçbiri girdi durumunu DEĞİŞTİRMEZ,
// her zaman yeni bir durum nesnesi döner. Node'da (module.exports) ve tarayıcıda (window.DCProgress) çalışır.
// Not: Bu modül skin listelerini bilmez; grantUnlocks skin id listelerini dışarıdan alır.
(function (g) {
  const MAX_LEVEL = 30;
  // Temalar seviye istemez, hepsi baştan açıktır. Bu liste yalnız eski sürümün kaydını (unlocked.themes) korumak içindir:
  // kullanıcı eski sürüme dönerse açtığı temalar kaybolmasın.
  const SAVED_THEME_IDS = ['ay', 'sakura', 'mercan', 'vaha', 'terminal', 'wukong', 'borealis', 'murekkep', 'semavi', 'kozmik',
    'col', 'galaksi', 'ultima', 'miami', 'ortadunya', 'ghetto', 'despot'];
  const FEED_XP = 4;
  const FEED_SATIETY = 20;
  const VOMIT_XP = 25;
  const VOMIT_SATIETY = 35;
  const STOCK_MAX = 30;
  const DEFAULT_SATIETY = 70;
  const MAX_SATIETY = 100;
  const TOKENS_PER_XP = 1000;
  const TOKEN_XP_CAP_PER_TURN = 200; // tur başına en çok XP
  const SATIETY_DROP_MINUTES = 3;    // her 3 aktif dakikada 1 tokluk düşer
  const FOOD_MINUTES = 15;           // her 15 aktif dakikada +1 yemek
  const WHO = ['knight', 'chicken'];
  const DEFAULT_SKIN = 'klasik';
  const MAX_COUNT = 1e12;

  // Seviye L'ye ulaşmak için gereken toplam XP. L=1 -> 0.
  function xpForLevel(L) {
    const lv = Math.floor(Number(L));
    if (!(lv > 1)) return 0;
    return Math.round(45 * Math.pow(lv - 1, 1.7));
  }

  // XP'den seviye bilgisi. MAX seviyede nextXp ve need null, pct 1.
  function levelInfo(xp) {
    const x = Number.isFinite(Number(xp)) && Number(xp) > 0 ? Math.floor(Number(xp)) : 0;
    let level = 1;
    while (level < MAX_LEVEL && xpForLevel(level + 1) <= x) level++;
    const floorXp = xpForLevel(level);
    if (level >= MAX_LEVEL) {
      return { level, floorXp, nextXp: null, into: x - floorXp, need: null, pct: 1 };
    }
    const nextXp = xpForLevel(level + 1);
    const need = nextXp - floorXp;
    const into = x - floorXp;
    return { level, floorXp, nextXp, into, need, pct: Math.min(1, Math.max(0, into / need)) };
  }

  function defaultState() {
    return {
      v: 1,
      xp: 0,
      level: 1,
      satiety: { knight: DEFAULT_SATIETY, chicken: DEFAULT_SATIETY },
      food: 3,
      minutesTotal: 0,
      tokensTotal: 0,
      feeds: 0,
      vomits: 0,
      skin: { knight: DEFAULT_SKIN, chicken: DEFAULT_SKIN },
      unlocked: { themes: [], knightSkins: [DEFAULT_SKIN], chickenSkins: [DEFAULT_SKIN] },
      carry: { minutes: 0, tokens: 0 },
    };
  }

  function num(v, min, max, def) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return def;
    return Math.min(max, Math.max(min, v));
  }

  function strList(v, allowed) {
    if (!Array.isArray(v)) return [];
    const out = [];
    for (const item of v) {
      if (typeof item !== 'string' || out.includes(item)) continue;
      if (allowed && !allowed.includes(item)) continue;
      out.push(item);
    }
    return out;
  }

  // Bozuk/eksik girdiyi güvenli duruma çevirir. Bilinmeyen alanlar atılır.
  function sanitize(raw) {
    const d = defaultState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return d;

    const rawSat = raw.satiety && typeof raw.satiety === 'object' ? raw.satiety : {};
    const satiety = {
      knight: Math.floor(num(rawSat.knight, 0, MAX_SATIETY, DEFAULT_SATIETY)),
      chicken: Math.floor(num(rawSat.chicken, 0, MAX_SATIETY, DEFAULT_SATIETY)),
    };

    // Seviye ve XP: xp en az mevcut seviyenin tabanı kadar olmalı; seviye xp'den türetilir.
    const level0 = Math.floor(num(raw.level, 1, MAX_LEVEL, 1));
    const xp0 = Math.floor(num(raw.xp, 0, MAX_COUNT, 0));
    const xp = Math.max(xp0, xpForLevel(level0));
    const level = levelInfo(xp).level;

    const unlocked = raw.unlocked && typeof raw.unlocked === 'object' ? raw.unlocked : {};
    const knightSkins = strList(unlocked.knightSkins);
    const chickenSkins = strList(unlocked.chickenSkins);
    if (!knightSkins.includes(DEFAULT_SKIN)) knightSkins.unshift(DEFAULT_SKIN);
    if (!chickenSkins.includes(DEFAULT_SKIN)) chickenSkins.unshift(DEFAULT_SKIN);

    const rawSkin = raw.skin && typeof raw.skin === 'object' ? raw.skin : {};
    const skin = {
      knight: knightSkins.includes(rawSkin.knight) ? rawSkin.knight : DEFAULT_SKIN,
      chicken: chickenSkins.includes(rawSkin.chicken) ? rawSkin.chicken : DEFAULT_SKIN,
    };

    const rawCarry = raw.carry && typeof raw.carry === 'object' ? raw.carry : {};
    const carryMin = num(rawCarry.minutes, 0, 0.999999, 0);
    const carryTok = Math.floor(num(rawCarry.tokens, 0, TOKENS_PER_XP - 1, 0));

    return {
      v: 1,
      xp,
      level,
      satiety,
      food: Math.floor(num(raw.food, 0, STOCK_MAX, 3)),
      minutesTotal: Math.floor(num(raw.minutesTotal, 0, MAX_COUNT, 0)),
      tokensTotal: Math.floor(num(raw.tokensTotal, 0, MAX_COUNT, 0)),
      feeds: Math.floor(num(raw.feeds, 0, MAX_COUNT, 0)),
      vomits: Math.floor(num(raw.vomits, 0, MAX_COUNT, 0)),
      skin,
      unlocked: {
        themes: strList(unlocked.themes, SAVED_THEME_IDS),
        knightSkins,
        chickenSkins,
      },
      carry: { minutes: carryMin, tokens: carryTok },
    };
  }

  // Tokluğa göre XP çarpanı (iki karakterin ortalaması).
  function moodMultiplier(state) {
    const s = sanitize(state);
    const avg = (s.satiety.knight + s.satiety.chicken) / 2;
    if (avg >= 70) return 1.25;
    if (avg >= 30) return 1.0;
    if (avg >= 10) return 0.6;
    return 0.3;
  }

  // Tokluk etiketi (tek karakter değeri).
  function moodLabel(satiety) {
    const s = Number(satiety);
    if (!Number.isFinite(s)) return tr('çok aç');
    if (s >= 80) return 'tok';
    if (s >= 40) return 'iyi';
    if (s >= 15) return tr('aç');
    return tr('çok aç');
  }

  // Aktif dakika ekler. n: tam dakika (negatif/geçersiz ise 0).
  // XP = n * çarpan (kesirler carry.minutes'ta birikir). Her 3 dakikada iki karakterin tokluğu -1,
  // her 15 dakikada +1 yemek (en çok STOCK_MAX). Çarpan, bu çağrının başındaki tokluğa göre alınır.
  function addActiveMinutes(state, n) {
    const s = sanitize(state);
    const raw = typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : 1;
    const mins = Math.max(0, raw);
    if (mins === 0) return s;

    const mult = moodMultiplier(s);
    const pending = s.carry.minutes + mins * mult;
    const gained = Math.floor(pending + 1e-9);
    const carryMin = Math.round((pending - gained) * 1e6) / 1e6;
    const xp = Math.min(MAX_COUNT, s.xp + gained);

    const oldTotal = s.minutesTotal;
    const newTotal = oldTotal + mins;
    const drops = Math.floor(newTotal / SATIETY_DROP_MINUTES) - Math.floor(oldTotal / SATIETY_DROP_MINUTES);
    const foodGain = Math.floor(newTotal / FOOD_MINUTES) - Math.floor(oldTotal / FOOD_MINUTES);

    const satiety = {
      knight: Math.max(0, s.satiety.knight - drops),
      chicken: Math.max(0, s.satiety.chicken - drops),
    };

    return sanitize({
      ...s,
      xp,
      level: levelInfo(xp).level,
      satiety,
      food: Math.min(STOCK_MAX, s.food + foodGain),
      minutesTotal: newTotal,
      carry: { minutes: carryMin, tokens: s.carry.tokens },
    });
  }

  // Harcanan token ekler (tur başına). 1000 token = 1 XP * çarpan, tur başına en çok 200 XP.
  // Her çağrı bir tamamlanmış tur sayılır: +1 yemek (en çok STOCK_MAX).
  function addTokens(state, tokens) {
    const s = sanitize(state);
    const t = typeof tokens === 'number' && Number.isFinite(tokens) ? Math.max(0, Math.floor(tokens)) : 0;
    const total = s.carry.tokens + t;
    const base = Math.floor(total / TOKENS_PER_XP);
    const carryTok = total % TOKENS_PER_XP;
    const xpGain = Math.min(TOKEN_XP_CAP_PER_TURN, Math.floor(base * moodMultiplier(s)));
    const xp = Math.min(MAX_COUNT, s.xp + xpGain);

    return sanitize({
      ...s,
      xp,
      level: levelInfo(xp).level,
      food: Math.min(STOCK_MAX, s.food + 1),
      tokensTotal: Math.min(MAX_COUNT, s.tokensTotal + t),
      carry: { minutes: s.carry.minutes, tokens: carryTok },
    });
  }

  // Karaktere yemek yedirir. who: 'knight' | 'chicken'.
  // - yemek yoksa: ok:false, reason 'no_food'
  // - tokluk+20 > 100 ve confirmed !== true: ok:false, reason 'would_vomit' (hiçbir şey değişmez)
  // - confirmed ile: karakter KUSAR: tokluk 35, XP -25 (mevcut seviyenin tabanının altına inmez; seviye düşmez)
  // - normal: tokluk +20 (en çok 100), +4 XP
  function feed(state, who, opts) {
    const s = sanitize(state);
    if (!WHO.includes(who)) return { state: s, ok: false, reason: 'bad_target' };
    if (s.food < 1) return { state: s, ok: false, reason: 'no_food' };

    const confirmed = !!opts && opts.confirmed === true;
    const current = s.satiety[who];
    const wouldVomit = current + FEED_SATIETY > MAX_SATIETY;

    if (wouldVomit && !confirmed) return { state: s, ok: false, reason: 'would_vomit' };

    const satiety = { ...s.satiety };
    const base = { ...s, food: s.food - 1, feeds: Math.min(MAX_COUNT, s.feeds + 1), satiety };

    if (wouldVomit) {
      const floorXp = levelInfo(s.xp).floorXp;
      const newXp = Math.max(floorXp, s.xp - VOMIT_XP);
      const xpLost = s.xp - newXp;
      satiety[who] = VOMIT_SATIETY;
      const next = sanitize({
        ...base,
        xp: newXp,
        level: levelInfo(newXp).level,
        vomits: Math.min(MAX_COUNT, s.vomits + 1),
      });
      return { state: next, ok: true, vomited: true, xpGained: 0, xpLost };
    }

    satiety[who] = Math.min(MAX_SATIETY, current + FEED_SATIETY);
    const xp = Math.min(MAX_COUNT, s.xp + FEED_XP);
    const next = sanitize({ ...base, xp, level: levelInfo(xp).level });
    return { state: next, ok: true, vomited: false, xpGained: FEED_XP, xpLost: 0 };
  }

  // Seviyeye göre kalıcı kilitleri açar. skinLists: { knight: [id...], chicken: [id...] };
  // n. id n. seviyede açılır (1. skin = seviye 1).
  function grantUnlocks(state, skinLists) {
    const s = sanitize(state);
    const lists = skinLists && typeof skinLists === 'object' ? skinLists : {};
    const level = s.level;

    const addSkins = (existing, ids) => {
      const out = existing.slice();
      const added = [];
      const src = Array.isArray(ids) ? ids : [];
      src.forEach((id, i) => {
        if (typeof id !== 'string' || !id) return;
        if (i + 1 > level) return;
        if (out.includes(id)) return;
        out.push(id);
        added.push(id);
      });
      return { list: out, added };
    };

    const k = addSkins(s.unlocked.knightSkins, lists.knight);
    const c = addSkins(s.unlocked.chickenSkins, lists.chicken);

    const next = sanitize({
      ...s,
      unlocked: { themes: s.unlocked.themes, knightSkins: k.list, chickenSkins: c.list },
    });
    return {
      state: next,
      newKnightSkins: k.added,
      newChickenSkins: c.added,
    };
  }

  // Skin seçer. Açık değilse reddeder.
  function setSkin(state, who, id) {
    const s = sanitize(state);
    if (!WHO.includes(who)) return { state: s, ok: false, reason: 'bad_target' };
    const list = who === 'knight' ? s.unlocked.knightSkins : s.unlocked.chickenSkins;
    if (typeof id !== 'string' || !list.includes(id)) return { state: s, ok: false, reason: 'locked' };
    return { state: sanitize({ ...s, skin: { ...s.skin, [who]: id } }), ok: true };
  }

  // Doğrudan XP ekler (çiçek sulama/kombo gibi etkinlik ödülleri). Tokluk çarpanı UYGULANMAZ; negatif/geçersiz = 0.
  function addXp(state, n) {
    const s = sanitize(state);
    const add = typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(Math.min(n, 1e6)) : 0;
    if (!add) return s;
    const xp = Math.min(MAX_COUNT, s.xp + add);
    return sanitize({ ...s, xp, level: levelInfo(xp).level });
  }

  // Mevcut temalar her zaman açık; yeni temalar kalıcı listeden okunur.
  // Şüpheli sıfırlanma: belirgin bir XP/seviye birikimi, tek yazımda ~0'a ya da %10'un altına düşerse.
  // Oyun kurallarında XP düşüşü yalnızca kusma (VOMIT_XP, küçük adım) ile olur; bu eşiğe ulaşmaz.
  const SUSPECT_MIN_XP = 200;
  const SUSPECT_MIN_LEVEL = 2;
  function isSuspectReset(prevXp, nextXp) {
    const prev = Number(prevXp);
    const next = Number(nextXp);
    if (!Number.isFinite(prev) || !Number.isFinite(next)) return false;
    const significant = prev >= SUSPECT_MIN_XP || levelInfo(prev).level >= SUSPECT_MIN_LEVEL;
    if (!significant) return false;
    return next === 0 || next < prev * 0.1;
  }

  // Yedek metni doğrular: geçerli JSON nesnesi ve sayısal xp alanı. {ok, state} ya da {ok:false, reason}.
  function parseBackupState(text) {
    if (typeof text !== 'string' || text.trim() === '' || text.indexOf('\u0000') >= 0) return { ok: false, reason: 'bos' };
    let raw;
    try { raw = JSON.parse(text); } catch (e) { return { ok: false, reason: 'gecersiz_json' }; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'nesne_degil' };
    if (typeof raw.xp !== 'number' || !Number.isFinite(raw.xp) || raw.xp < 0) return { ok: false, reason: 'xp_yok' };
    return { ok: true, state: sanitize(raw) };
  }

  const api = {
    SUSPECT_MIN_XP,
    isSuspectReset,
    parseBackupState,
    MAX_LEVEL,
    FEED_XP,
    FEED_SATIETY,
    VOMIT_XP,
    VOMIT_SATIETY,
    STOCK_MAX,
    TOKEN_XP_CAP_PER_TURN,
    xpForLevel,
    levelInfo,
    defaultState,
    sanitize,
    addActiveMinutes,
    addTokens,
    addXp,
    feed,
    grantUnlocks,
    setSkin,
    moodMultiplier,
    moodLabel,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCProgress = api;
})(typeof window !== 'undefined' ? window : globalThis);
