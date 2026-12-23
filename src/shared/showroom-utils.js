'use strict';
// Vitrin durumu: SAF mantık (kayıt şeması, yerleştirme, ortalama günlük token, paylaşım özeti ve DOĞRULAYICISI).
// Node'da (module.exports) ve tarayıcıda (window.DCVitrin) çalışır. Girdi durumunu DEĞİŞTİRMEZ.
// Güvenlik: uzaktan gelen özet YALNIZCA kimlik numaraları ve sayılar taşır; validateSummary beyaz listeyle yeniden
// kurar (yeni nesne döner), bilinmeyen alan varsa reddeder. Hiçbir alan HTML/URL/kod olarak yorumlanmaz.
(function (g) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const D = isNode ? require('./showroom-data') : g.DCVitrinData;
  const F = isNode ? require('./flower-utils') : g.DCFlower;
  // Serbest konum (sürükle-bırak) yardımcıları: showroom-layout.js (tarayıcıda window.DCVitrinLayout).
  const L = isNode ? require('./showroom-layout') : g.DCVitrinLayout;
  const R = D.RULES;
  // Profil pozları: node'da require, tarayıcıda window.DCProfile (profile-data.js vitrin-utils'ten SONRA yüklenir,
  // bu yüzden erişim çalışma zamanında yapılır).
  const PD = () => (isNode ? require('./profile-data') : g.DCProfile);
  const MAX_SUMMARY_BYTES = 1500;
  const ID_RE = /^[a-z0-9_-]{1,24}$/;
  const MAX_LEVEL = 30;
  const VISIBILITY = Object.freeze(['friends', 'all', 'off']);
  // Oda: 'varsayilan' mevcut (tema güdümlü) oda; diğerleri showroom-rooms.js DCRooms.IDS. Bilinmeyen kimlik 'varsayilan'a düşer.
  const DEFAULT_ROOM = 'varsayilan';
  // Node'da require (yoksa yalnız varsayılan); tarayıcıda window.DCRooms çağrı anında okunur (sıra bağımsız).
  let ROOMS_NODE = null;
  if (isNode) { try { ROOMS_NODE = require('./showroom-rooms'); } catch (e) { ROOMS_NODE = null; } }
  const roomIds = () => {
    const R = isNode ? ROOMS_NODE : g.DCRooms;
    return R && Array.isArray(R.IDS) ? R.IDS : [];
  };
  const isRoom = (id) => typeof id === 'string' && (id === DEFAULT_ROOM || roomIds().indexOf(id) >= 0);
  // TV modeli: 'modern' varsayılan (mevcut TV); diğerleri showroom-tvmodels.js DCTvModels.IDS. Bilinmeyen kimlik reddedilir.
  const TV_MODEL_DEFAULT = 'modern';
  let TVM_NODE = null;
  if (isNode) { try { TVM_NODE = require('./showroom-tvmodels'); } catch (e) { TVM_NODE = null; } }
  const tvModelIds = () => {
    const T = isNode ? TVM_NODE : g.DCTvModels;
    return T && Array.isArray(T.IDS) ? T.IDS : [];
  };
  const isTvModel = (id) => typeof id === 'string' && tvModelIds().indexOf(id) >= 0;

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const clampInt = (v, lo, hi, def) => (isNum(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : def);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  const unlockedProps = (level) => D.PROPS.filter((p) => p.level <= level);
  const unlockedChannels = (level) => (level >= D.TV_UNLOCK_LEVEL ? D.TV_CHANNELS.filter((c) => c.level <= level) : []);
  const tvUnlocked = (level) => level >= D.TV_UNLOCK_LEVEL;

  function defaultState() {
    return {
      v: 1,
      clock: { eff: 0 },
      usage: { days: 0, lastDay: '', tokens0: -1 },
      garden: F.defaultGarden(),
      cut: [],
      show: { slots: {}, tv: { on: true, channel: 'araba', model: TV_MODEL_DEFAULT }, room: DEFAULT_ROOM, pos: {} },
      share: { visibility: 'friends' },
      profile: { pose: PD().defaultPose(), look: { k: null, c: null } },
    };
  }

  // Serbest konum girdisi: sayı ve sahne sınırları içinde olmalı; tam sayıya yuvarlanır. Değilse null.
  function cleanPos(p) {
    if (!isPlain(p) || !isNum(p.x) || !isNum(p.y)) return null;
    if (p.x < 0 || p.x > D.SCENE.w || p.y < 0 || p.y > D.SCENE.h) return null;
    return { x: Math.round(p.x), y: Math.round(p.y) };
  }
  // Eşyanın bulunduğu yuva (yoksa null). show.slots: {yuva: eşya}.
  const slotOfProp = (slots, pid) => {
    for (const sid of Object.keys(slots)) if (slots[sid] === pid) return sid;
    return null;
  };

  function sanitizeShow(raw) {
    const out = { slots: {}, tv: { on: true, channel: 'araba', model: TV_MODEL_DEFAULT }, room: DEFAULT_ROOM, pos: {} };
    if (isPlain(raw) && isRoom(raw.room)) out.room = raw.room; // eski dosyada room yok: varsayılan
    if (!isPlain(raw)) return out;
    if (isPlain(raw.slots)) {
      const used = new Set();
      for (const sid of Object.keys(raw.slots)) {
        const slot = D.SLOT_BY_ID[sid];
        const prop = typeof raw.slots[sid] === 'string' ? D.PROP_BY_ID[raw.slots[sid]] : null;
        if (!slot || !prop || prop.kind !== slot.kind || used.has(prop.id)) continue;
        used.add(prop.id); // bir prop tek yuvada
        out.slots[sid] = prop.id;
      }
    }
    if (isPlain(raw.tv)) {
      out.tv.on = raw.tv.on !== false;
      if (typeof raw.tv.channel === 'string' && D.CHANNEL_BY_ID[raw.tv.channel]) out.tv.channel = raw.tv.channel;
      // Eski dosyada model yok ya da bilinmiyor: 'modern' (kayıt bozulmaz).
      if (isTvModel(raw.tv.model)) out.tv.model = raw.tv.model;
    }
    // Serbest konumlar (opsiyonel; eski dosyada yok): yalnız yerleşik eşyalar, bölge kısıtı kenetlenerek uygulanır.
    // Oda değişse de tüm odalar aynı geometriyi kullandığından konum kalır.
    if (isPlain(raw.pos)) {
      for (const pid of Object.keys(raw.pos)) {
        const sid = slotOfProp(out.slots, pid);
        const prop = sid ? D.PROP_BY_ID[pid] : null;
        const pt = prop ? cleanPos(raw.pos[pid]) : null;
        if (!pt) continue;
        const fixed = L.nearestValid(prop.kind, pt.x, pt.y, prop.w, prop.h);
        if (fixed) out.pos[pid] = fixed;
      }
    }
    return out;
  }

  function sanitize(raw) {
    const d = defaultState();
    if (!isPlain(raw)) return d;
    const u = isPlain(raw.usage) ? raw.usage : {};
    return {
      v: 1,
      clock: { eff: isNum(raw.clock && raw.clock.eff) && raw.clock.eff > 0 && raw.clock.eff <= 8.64e15 ? Math.floor(raw.clock.eff) : 0 },
      usage: {
        days: clampInt(u.days, 0, 1e5, 0),
        lastDay: typeof u.lastDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(u.lastDay) ? u.lastDay : '',
        tokens0: clampInt(u.tokens0, -1, 1e12, -1),
      },
      garden: F.sanitizeGarden(raw.garden),
      cut: F.sanitizeCut(raw.cut),
      show: sanitizeShow(raw.show),
      share: { visibility: VISIBILITY.includes(raw.share && raw.share.visibility) ? raw.share.visibility : 'friends' },
      profile: PD().sanitizeProfile(raw.profile), // eski kayıtta profile yok: varsayılan poz, görünüm boş
    };
  }

  // ---- Yerleştirme ----
  function place(state, slotId, propId, level) {
    const slot = D.SLOT_BY_ID[slotId];
    const prop = D.PROP_BY_ID[propId];
    if (!slot) return { ok: false, reason: 'bad_slot', state };
    if (!prop) return { ok: false, reason: 'bad_prop', state };
    if (prop.kind !== slot.kind) return { ok: false, reason: 'wrong_kind', state };
    if (prop.level > level) return { ok: false, reason: 'locked', state };
    const slots = { ...state.show.slots };
    for (const k of Object.keys(slots)) if (slots[k] === propId) delete slots[k]; // taşı
    slots[slotId] = propId;
    // Yeni yuvaya konan eşya yuva konumuna döner: serbest konumu silinir.
    const pos = { ...(state.show.pos || {}) };
    delete pos[propId];
    return { ok: true, state: { ...state, show: { ...state.show, slots, pos } } };
  }
  function unplace(state, slotId) {
    if (!D.SLOT_BY_ID[slotId]) return { ok: false, reason: 'bad_slot', state };
    const slots = { ...state.show.slots };
    const pid = slots[slotId];
    delete slots[slotId];
    const pos = { ...(state.show.pos || {}) };
    if (pid) delete pos[pid];
    return { ok: true, state: { ...state, show: { ...state.show, slots, pos } } };
  }
  // Yerleşik diğer eşyaların (aynı tür) güncel kutuları: serbest konum varsa o, yoksa yuva konumu.
  function placedBoxes(show, exceptId, kind) {
    const out = [];
    for (const sid of Object.keys(show.slots)) {
      const pid = show.slots[sid];
      const prop = D.PROP_BY_ID[pid];
      const slot = D.SLOT_BY_ID[sid];
      if (!prop || !slot || pid === exceptId || prop.kind !== kind) continue;
      const p = show.pos && show.pos[pid] ? show.pos[pid] : { x: slot.ax, y: slot.ay };
      out.push({ id: pid, x: p.x, y: p.y, w: prop.w, h: prop.h });
    }
    return out;
  }
  // Serbest konum: eşya yerleşik ve seviye kilidi açık olmalı; konum bölgeye kenetlenir, diğer eşyalarla çakışırsa
  // en yakın boş yere kayar; boş yer yoksa eski konum korunur (blocked: true). Girdi durumu değişmez.
  function setPos(state, propId, x, y, level) {
    const prop = D.PROP_BY_ID[propId];
    const sid = prop ? slotOfProp(state.show.slots, propId) : null;
    if (!prop || !sid) return { ok: false, reason: 'not_placed', state };
    if (level !== undefined && prop.level > level) return { ok: false, reason: 'locked', state };
    if (!isNum(x) || !isNum(y)) return { ok: false, reason: 'bad_pos', state };
    const slot = D.SLOT_BY_ID[sid];
    const old = state.show.pos && state.show.pos[propId] ? state.show.pos[propId] : { x: slot.ax, y: slot.ay };
    const want = L.nearestValid(prop.kind, x, y, prop.w, prop.h);
    const free = L.resolveOverlap(placedBoxes(state.show, propId, prop.kind),
      { id: propId, kind: prop.kind, x: want.x, y: want.y, w: prop.w, h: prop.h, from: old });
    const pos = { ...(state.show.pos || {}) };
    if (free) pos[propId] = { x: free.x, y: free.y };
    return { ok: true, blocked: !free, state: { ...state, show: { ...state.show, pos } } };
  }
  // Tüm serbest konumları temizler: her eşya kendi yuvasına döner.
  function resetPos(state) {
    return { ok: true, state: { ...state, show: { ...state.show, pos: {} } } };
  }
  function setTv(state, patch, level) {
    if (!tvUnlocked(level)) return { ok: false, reason: 'locked', state };
    const tv = { ...state.show.tv };
    if (patch && typeof patch.on === 'boolean') tv.on = patch.on;
    if (patch && patch.channel !== undefined) {
      const ch = D.CHANNEL_BY_ID[patch.channel];
      if (!ch) return { ok: false, reason: 'bad_channel', state };
      if (ch.level > level) return { ok: false, reason: 'locked', state };
      tv.channel = ch.id;
    }
    return { ok: true, state: { ...state, show: { ...state.show, tv } } };
  }
  // Kanal adımı (kadran / kumanda): açık kanallar listesinde (sıra korunur) bir ileri (dir>0) ya da geri (dir<0) geçer.
  // Sona gelince başa sarar. Liste boşsa ya da cur listede değilse: ileri = ilk, geri = son. Geçersiz kimlikler atlanır.
  function stepChannel(ids, cur, dir) {
    const list = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && !!D.CHANNEL_BY_ID[id]) : [];
    if (!list.length) return null;
    const i = list.indexOf(cur);
    if (i < 0) return dir < 0 ? list[list.length - 1] : list[0];
    const step = dir < 0 ? -1 : 1;
    return list[(i + step + list.length) % list.length];
  }
  function setVisibility(state, v) {
    if (!VISIBILITY.includes(v)) return { ok: false, reason: 'bad_value', state };
    return { ok: true, state: { ...state, share: { visibility: v } } };
  }
  // Oda seçimi: yalnız bilinen kimlik ('varsayilan' ya da DCRooms.IDS); bilinmeyen reddedilir.
  function setRoom(state, id) {
    if (!isRoom(id)) return { ok: false, reason: 'bad_room', state };
    return { ok: true, state: { ...state, show: { ...state.show, room: id } } };
  }
  // TV modeli: yalnız bilinen kimlik (DCTvModels.IDS); bilinmeyen reddedilir. Kilit kontrolü çağıranda (vitrin-main).
  function setTvModel(state, id) {
    if (!isTvModel(id)) return { ok: false, reason: 'bad_model', state };
    return { ok: true, state: { ...state, show: { ...state.show, tv: { ...state.show.tv, model: id } } } };
  }

  // ---- Profil pozu ve görünüm (sabit skin) ----
  // patch: {pose?: poz kimliği, look?: {k?, c?}} — look alanları kimlik ya da null (= seçili karakter).
  // Kilitli poz reddedilir (pose_locked). Dönüş: {ok, state} | {ok:false, reason, state}
  function setProfile(state, patch, level) {
    const pd = PD();
    const p = isPlain(patch) ? patch : {};
    const cur = state.profile || { pose: pd.defaultPose(), look: { k: null, c: null } };
    let pose = cur.pose;
    if (p.pose !== undefined) {
      const pp = pd.poseById(p.pose);
      if (!pp) return { ok: false, reason: 'bad_pose', state };
      if (!pd.poseUnlocked(pp.id, level)) return { ok: false, reason: 'pose_locked', state };
      pose = pp.id;
    }
    const look = { k: cur.look.k, c: cur.look.c };
    if (p.look !== undefined) {
      if (!isPlain(p.look)) return { ok: false, reason: 'bad_look', state };
      for (const w of ['k', 'c']) {
        if (p.look[w] === undefined) continue;
        const v = p.look[w];
        if (v !== null && !(typeof v === 'string' && ID_RE.test(v))) return { ok: false, reason: 'bad_look', state };
        look[w] = v;
      }
    }
    return { ok: true, state: { ...state, profile: { pose, look } } };
  }

  // ---- Kullanım günü ve ortalama günlük token ----
  // Her tur kaydında yeni takvim gününde days+1. tokens0: izleme başladığında progress.tokensTotal.
  function noteUsage(state, dayKey, tokensTotal) {
    const u = { ...state.usage };
    if (u.tokens0 < 0) u.tokens0 = clampInt(tokensTotal, 0, 1e12, 0);
    if (typeof dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dayKey) && u.lastDay !== dayKey) {
      u.lastDay = dayKey;
      u.days += 1;
    }
    return { ...state, usage: u };
  }
  // >= 3 gün izlendiyse izleme sonrası token / gün; değilse progress'teki toplamdan tahmin
  // (günde ~ASSUMED_ACTIVE_MIN_PER_DAY aktif dakika varsayımıyla).
  function avgDailyTokens(usage, progress) {
    const total = clampInt(progress && progress.tokensTotal, 0, 1e12, 0);
    const minutes = clampInt(progress && progress.minutesTotal, 0, 1e9, 0);
    if (usage && usage.days >= 3 && usage.tokens0 >= 0) {
      return Math.round(Math.max(0, total - usage.tokens0) / usage.days);
    }
    const days = Math.max(1, Math.ceil(minutes / R.ASSUMED_ACTIVE_MIN_PER_DAY));
    return Math.round(total / days);
  }

  // ---- Paylaşım özeti ----
  // Özet alanları: v, lv, xp, sk{k,c}, sl{yuva:prop}, tv{on,ch}|null, fl[{s,st,d,cb}], ct[{s,cb}], ta
  function buildSummary(state, progress, now) {
    const level = clampInt(progress && progress.level, 1, MAX_LEVEL, 1);
    const sl = {};
    for (const slot of D.SLOTS) {
      const pid = state.show.slots[slot.id];
      if (pid && D.PROP_BY_ID[pid] && D.PROP_BY_ID[pid].level <= level) sl[slot.id] = pid;
    }
    const fl = [];
    for (const p of state.garden.pots) {
      if (!p.species) continue;
      const v = F.potView(p, now);
      fl.push({ s: p.species, st: p.stage, d: v.decay, cb: p.combo });
    }
    const ct = state.cut.map((c) => ({ s: c.species, cb: c.combo }));
    const tv = tvUnlocked(level) && D.CHANNEL_BY_ID[state.show.tv.channel] && D.CHANNEL_BY_ID[state.show.tv.channel].level <= level
      ? { on: !!state.show.tv.on, ch: state.show.tv.channel } : null;
    // TV modeli yalnız 'modern' dışındaysa yazılır (varsayılanda özet eskisiyle birebir aynı).
    if (tv && state.show.tv.model !== TV_MODEL_DEFAULT && isTvModel(state.show.tv.model)) tv.tm = state.show.tv.model;
    const sk = (progress && progress.skin) || {};
    // Görünüm (profile.look) doluysa vitrin sabit görünümünü kullanır; boşsa seçili skin.
    const pl = state.profile || { pose: PD().defaultPose(), look: { k: null, c: null } };
    const pickSkin = (look, sel) => (look && ID_RE.test(look) ? look : (ID_RE.test(sel || '') ? sel : 'klasik'));
    const raw = {
      v: 1, lv: level, xp: clampInt(progress && progress.xp, 0, 1e9, 0),
      sk: { k: pickSkin(pl.look.k, sk.knight), c: pickSkin(pl.look.c, sk.chicken) },
      sl, tv, fl, ct, ta: avgDailyTokens(state.usage, progress),
    };
    // Poz yalnızca seviye kilidi açıksa paylaşılır (po alanı opsiyonel).
    if (PD().poseUnlocked(pl.pose, level)) raw.po = pl.pose;
    // Oda (rm) yalnız varsayılan dışındaysa gider: varsayılan odada özet eskisiyle birebir aynı kalır.
    if (state.show && isRoom(state.show.room) && state.show.room !== DEFAULT_ROOM) raw.rm = state.show.room;
    // Serbest konumlar (ps): yalnız yuva konumundan farklı ve görünür eşyalar; yoksa alan hiç yazılmaz.
    const ps = [];
    for (const slot of D.SLOTS) {
      const pid = sl[slot.id];
      const p = pid && state.show.pos ? state.show.pos[pid] : null;
      if (p && (p.x !== slot.ax || p.y !== slot.ay)) ps.push([slot.id, p.x, p.y]);
    }
    if (ps.length) raw.ps = ps;
    return validateSummary(raw).summary || null;
  }

  // Deterministik serileştirme: alanlar sabit sırada, yuvalar katalog sırasında.
  function canonical(s) {
    const slots = D.SLOTS.filter((x) => s.sl[x.id]).map((x) => [x.id, s.sl[x.id]]);
    const o = {
      v: s.v, lv: s.lv, xp: s.xp, sk: { k: s.sk.k, c: s.sk.c },
      sl: slots.map(([a, b]) => [a, b]),
      tv: s.tv ? (s.tv.tm ? { on: s.tv.on, ch: s.tv.ch, tm: s.tv.tm } : { on: s.tv.on, ch: s.tv.ch }) : null,
      fl: s.fl.map((f) => ({ s: f.s, st: f.st, d: f.d, cb: f.cb })),
      ct: s.ct.map((c) => ({ s: c.s, cb: c.cb })),
      ta: s.ta,
    };
    if (s.po) o.po = s.po;
    if (s.rm && s.rm !== DEFAULT_ROOM) o.rm = s.rm; // eski imzalar değişmesin: rm yalnız varsayılan dışında yazılır
    // ps yalnız varsa yazılır (eski imzalar değişmez); sıra yuva katalog sırasıdır.
    if (s.ps && s.ps.length) {
      const idx = (sid) => D.SLOTS.findIndex((x) => x.id === sid);
      o.ps = s.ps.slice().sort((a, b) => idx(a[0]) - idx(b[0])).map((t) => [t[0], t[1], t[2]]);
    }
    return JSON.stringify(o);
  }

  const TOP_KEYS = ['v', 'lv', 'xp', 'sk', 'sl', 'tv', 'fl', 'ct', 'ta', 'po', 'rm', 'ps'];
  // ps girdisi: [[yuvaId,x,y],...] ya da {yuvaId:[x,y]}. Yalnız bilinen ve özette yerleşik yuvalar; sayı aralığı ve
  // bölge kısıtı kenetlenerek uygulanır. Bozuk girdi ÖZETİ REDDETMEZ: ilgili girdi düşer. Sıra yuva katalog sırası.
  function cleanPs(raw, sl) {
    let list = [];
    if (Array.isArray(raw)) list = raw.filter((t) => Array.isArray(t) && t.length === 3).map((t) => [t[0], t[1], t[2]]);
    else if (isPlain(raw)) list = Object.keys(raw).filter((k) => Array.isArray(raw[k]) && raw[k].length === 2).map((k) => [k, raw[k][0], raw[k][1]]);
    const out = [];
    for (const sid of D.SLOTS.map((x) => x.id)) {
      const hit = list.find((t) => t[0] === sid);
      const pid = sl[sid];
      if (!hit || !pid) continue;
      const pt = cleanPos({ x: hit[1], y: hit[2] });
      const prop = D.PROP_BY_ID[pid];
      if (!pt || !prop) continue;
      const fixed = L.nearestValid(prop.kind, pt.x, pt.y, prop.w, prop.h);
      if (fixed) out.push([sid, fixed.x, fixed.y]);
    }
    return out;
  }
  // opts: { knightSkins:[id], chickenSkins:[id] } verilirse skin kimlikleri bu listelerle sınırlanır.
  // Dönüş: {ok:true, summary} (YENİ, temiz nesne) | {ok:false, reason}
  function validateSummary(raw, opts) {
    const o = opts || {};
    const bad = (reason) => ({ ok: false, reason });
    if (!isPlain(raw)) return bad('format');
    for (const k of Object.keys(raw)) if (!TOP_KEYS.includes(k)) return bad('unknown_field');
    if (raw.v !== 1) return bad('version');
    if (!Number.isInteger(raw.lv) || raw.lv < 1 || raw.lv > MAX_LEVEL) return bad('lv');
    if (!Number.isInteger(raw.xp) || raw.xp < 0 || raw.xp > 1e9) return bad('xp');
    if (!Number.isInteger(raw.ta) || raw.ta < 0 || raw.ta > 1e9) return bad('ta');
    if (!isPlain(raw.sk) || typeof raw.sk.k !== 'string' || typeof raw.sk.c !== 'string') return bad('sk');
    if (!ID_RE.test(raw.sk.k) || !ID_RE.test(raw.sk.c)) return bad('sk');
    if (Array.isArray(o.knightSkins) && !o.knightSkins.includes(raw.sk.k)) return bad('sk');
    if (Array.isArray(o.chickenSkins) && !o.chickenSkins.includes(raw.sk.c)) return bad('sk');
    if (!isPlain(raw.sl)) return bad('sl');
    const sl = {};
    for (const sid of Object.keys(raw.sl)) {
      const slot = D.SLOT_BY_ID[sid];
      const prop = typeof raw.sl[sid] === 'string' ? D.PROP_BY_ID[raw.sl[sid]] : null;
      if (!slot || !prop || prop.kind !== slot.kind || prop.level > raw.lv) return bad('sl');
      sl[sid] = prop.id;
    }
    if (new Set(Object.values(sl)).size !== Object.keys(sl).length) return bad('sl');
    let tv = null;
    if (raw.tv !== null) {
      if (!isPlain(raw.tv) || typeof raw.tv.on !== 'boolean' || typeof raw.tv.ch !== 'string') return bad('tv');
      const ch = D.CHANNEL_BY_ID[raw.tv.ch];
      if (!ch || ch.level > raw.lv || !tvUnlocked(raw.lv)) return bad('tv');
      tv = { on: raw.tv.on, ch: ch.id };
      // tm (opsiyonel): TV modeli. Bilinmeyen ya da bozuk değer özeti REDDETMEZ; alan düşer. 'modern' yazılmaz.
      if (typeof raw.tv.tm === 'string' && raw.tv.tm !== TV_MODEL_DEFAULT && isTvModel(raw.tv.tm)) tv.tm = raw.tv.tm;
    }
    if (!Array.isArray(raw.fl) || raw.fl.length > F.MAX_POTS) return bad('fl');
    const fl = [];
    for (const f of raw.fl) {
      if (!isPlain(f) || typeof f.s !== 'string' || !D.SPECIES_BY_ID[f.s]) return bad('fl');
      if (!Number.isInteger(f.st) || f.st < 0 || f.st > R.MAX_STAGE) return bad('fl');
      if (!Number.isInteger(f.d) || f.d < 0 || f.d > 3) return bad('fl');
      if (!Number.isInteger(f.cb) || f.cb < 0 || f.cb > 1e5) return bad('fl');
      fl.push({ s: f.s, st: f.st, d: f.d, cb: f.cb });
    }
    if (!Array.isArray(raw.ct) || raw.ct.length > R.MAX_CUT) return bad('ct');
    const ct = [];
    for (const c of raw.ct) {
      if (!isPlain(c) || typeof c.s !== 'string' || !D.SPECIES_BY_ID[c.s]) return bad('ct');
      if (!Number.isInteger(c.cb) || c.cb < 0 || c.cb > 1e5) return bad('ct');
      ct.push({ s: c.s, cb: c.cb });
    }
    // po (opsiyonel): bilinen poz kimliği ve seviye kilidi açık olmalı.
    let po = null;
    if (raw.po !== undefined) {
      const pp = PD().poseById(raw.po);
      if (!pp || !PD().poseUnlocked(pp.id, raw.lv)) return bad('po');
      po = pp.id;
    }
    // rm (opsiyonel): oda kimliği. Bilinmeyen ya da bozuk değer ÖZETİ REDDETMEZ; alan yok sayılır (varsayılan oda).
    const rm = typeof raw.rm === 'string' && raw.rm !== DEFAULT_ROOM && isRoom(raw.rm) ? raw.rm : null;
    const summary = { v: 1, lv: raw.lv, xp: raw.xp, sk: { k: raw.sk.k, c: raw.sk.c }, sl, tv, fl, ct, ta: raw.ta };
    if (po) summary.po = po;
    if (rm) summary.rm = rm;
    // ps (opsiyonel): bozuk girdi düşer; özet boyut sınırını aşarsa yalnız ps düşer (özet reddedilmez).
    const ps = raw.ps !== undefined ? cleanPs(raw.ps, sl) : [];
    if (ps.length) summary.ps = ps;
    if (summary.ps && !summaryFits(summary)) delete summary.ps;
    return { ok: true, summary };
  }

  // Tel biçimi: özet nesnesi doğrudan JSON olarak taşınır; boyut sınırı burada denetlenir.
  const summaryBytes = (s) => {
    try { return JSON.stringify(s).length; } catch (e) { return Infinity; }
  };
  const summaryFits = (s) => summaryBytes(s) <= MAX_SUMMARY_BYTES;

  const api = {
    MAX_SUMMARY_BYTES, VISIBILITY, ID_RE, unlockedProps, unlockedChannels, tvUnlocked,
    DEFAULT_ROOM, isRoom, setRoom,
    TV_MODEL_DEFAULT, isTvModel, setTvModel,
    defaultState, sanitize, place, unplace, setPos, resetPos, setTv, stepChannel, setVisibility, setProfile, noteUsage, avgDailyTokens,
    buildSummary, canonical, validateSummary, summaryBytes, summaryFits,
  };
  if (isNode) module.exports = api;
  else g.DCVitrin = api;
})(typeof window !== 'undefined' ? window : globalThis);
