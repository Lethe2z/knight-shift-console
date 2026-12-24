'use strict';
const { tr } = require('../../shared/i18n');
// Sohbet yerel deposu: SAF cekirdek. Dosya, zamanlayici ve IPC yok; ana surec (chat-store-main.js) ve testler kullanir.
// Tarayicida yuklenmez.
//
// Boyut olcumu GERCEK bayt: Buffer.byteLength(JSON.stringify(...)). Ekleme/silme farklari (delta) tam olarak
// hesaplanir; her mesajda tum belge yeniden serilestirilmez. Bu yuzden her degisiklikten sonra used() == docBytes(doc) olmalidir.

const MB = 1048576;
const QUOTA_STEP = 5 * MB;
const PUBLIC_MAX = 200;        // Genel oda gecmisi ust siniri (lobi-client MAX_LOG ile ayni tutulur; diske yazilmaz)
const PENDING_MAX = 5000;      // Kota dolunca bellekte bekleyen mesaj ust siniri (asilirsa mesaj yine tutulur, overflow artar)
const MSG_TEXT_MAX = 2000;     // Tek mesajin metin ust siniri (UTF-16 birimi; yarim surrogate birakilmaz)
const UNREAD_MAX = 9999;
const QUOTA_STEPS_MAX = 1000;
const ID_RE = /^(room|pm):[^\s]{1,70}$/;
const KINDS = ['room', 'pm'];
const PRESENCE = ['friends', 'hidden', 'offline'];

function docBytes(doc) {
  return Buffer.byteLength(JSON.stringify(doc), 'utf8');
}

function jsonBytes(v) {
  return Buffer.byteLength(JSON.stringify(v), 'utf8');
}

// Metni en cok max birim kirpar; sonda yalniz kalmis yuksek surrogate kaldirilir (emoji bolunmez).
function clip(s, max) {
  if (typeof s !== 'string') return '';
  if (s.length <= max) return s;
  let t = s.slice(0, max);
  const c = t.charCodeAt(t.length - 1);
  if (c >= 0xd800 && c <= 0xdbff) t = t.slice(0, -1);
  return t;
}

// Eski dosya (yalniz presence + remember) bozulmadan okunur; eksik paylasim alanlari varsayilanla dolar.
// shareSession varsayilan TRUE (yalniz acik false kapatir); shareMusic varsayilan FALSE (yalniz acik true acar).
function sanitizePrefs(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    presence: PRESENCE.includes(o.presence) ? o.presence : null,
    remember: o.remember === true,
    shareSession: typeof o.shareSession === 'boolean' ? o.shareSession : true,
    shareMusic: o.shareMusic === true,
  };
}

// Mesaj: from en cok 40, text en cok MSG_TEXT_MAX, ts sayi (degilse now), self boolean.
// strict=true ise gecersiz mesaj null doner (ekleme); false ise sessizce atilir (yukleme).
function cleanMsg(m, now) {
  if (!m || typeof m !== 'object' || typeof m.text !== 'string') return null;
  const ts = Number.isFinite(m.ts) ? m.ts : now();
  return {
    from: clip(typeof m.from === 'string' ? m.from : '', 40),
    text: clip(m.text, MSG_TEXT_MAX),
    ts,
    self: m.self === true,
  };
}

// Konusma kaydi. Anahtar sirasi sabit (delta hesabi bu sirayla uyumlu).
function mkConv(kind, label, msgs, unread) {
  return { kind, label, msgs, unread };
}

function kindOf(id) {
  return id.slice(0, id.indexOf(':'));
}

// Bozuk/eksik girdiyi sinar: gecersiz konusma ve mesajlar atilir; hicbir alan zorunlu degildir.
function sanitizeDoc(raw, now) {
  const clock = typeof now === 'function' ? now : Date.now;
  const out = { v: 1, convs: {}, meta: { quotaSteps: 1 } };
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return out;
  const qs = raw.meta && typeof raw.meta === 'object' ? raw.meta.quotaSteps : undefined;
  if (Number.isInteger(qs) && qs >= 1 && qs <= QUOTA_STEPS_MAX) out.meta.quotaSteps = qs;
  const convs = raw.convs && typeof raw.convs === 'object' && !Array.isArray(raw.convs) ? raw.convs : {};
  for (const id of Object.keys(convs)) {
    if (!ID_RE.test(id)) continue;
    const c = convs[id];
    if (!c || typeof c !== 'object') continue;
    const kind = kindOf(id);
    if (c.kind !== kind || !KINDS.includes(kind)) continue;
    const msgs = Array.isArray(c.msgs) ? c.msgs.map((m) => cleanMsg(m, clock)).filter(Boolean) : [];
    const unread = Number.isInteger(c.unread) && c.unread > 0 ? Math.min(c.unread, UNREAD_MAX) : 0;
    out.convs[id] = mkConv(kind, clip(typeof c.label === 'string' ? c.label : '', 40), msgs, unread);
  }
  return out;
}

function createStoreCore(opts) {
  const o = opts || {};
  const now = typeof o.now === 'function' ? o.now : Date.now;
  let doc = sanitizeDoc(o.doc, now);
  let prefs = sanitizePrefs(o.prefs);
  // Kayitli secim yoksa sorulmaz: herkes cevrimici ve ortak genel odada baslar.
  if (prefs.presence === null) prefs = { ...prefs, presence: 'friends', remember: true };
  // Acilista yalniz "Her acilista sor" secilmisse sorulur.
  let decided = prefs.remember;
  let dirty = false;
  let pending = [];      // { id, kind, label, msg } - yalniz bellekte, sirali
  let overflow = 0;
  let cache = null;      // docBytes(doc) onbellegi; null = yeniden hesaplanmali
  const convCache = new Map(); // konusma basina JSON bayt onbellegi (her degisimde delta ile guncellenir)

  const quota = () => QUOTA_STEP * doc.meta.quotaSteps;

  function used() {
    if (cache === null) cache = docBytes(doc);
    return cache;
  }

  function commit(d) {
    if (cache !== null) cache += d;
  }

  function bumpConv(id, d) {
    if (convCache.has(id)) convCache.set(id, convCache.get(id) + d);
  }

  function fits(d) {
    return used() + d <= quota();
  }

  // Mesaj eklenince belge baytindaki tam fark.
  function deltaFor(id, kind, label, msg) {
    const c = doc.convs[id];
    if (!c) {
      const hasConvs = Object.keys(doc.convs).length > 0 ? 1 : 0;
      return jsonBytes(id) + 1 + jsonBytes(mkConv(kind, label, [msg], 0)) + hasConvs;
    }
    const lbl = label || c.label;
    let d = jsonBytes(msg) + (c.msgs.length ? 1 : 0);
    if (lbl !== c.label) d += jsonBytes(lbl) - jsonBytes(c.label);
    return d;
  }

  function insert(id, kind, label, msg) {
    const c = doc.convs[id];
    if (!c) {
      doc.convs[id] = mkConv(kind, label, [msg], 0);
      return;
    }
    c.msgs.push(msg);
    if (label) c.label = label;
  }

  // Tek mesaj ekler; belge (d) ve konusma onbellegi tam farkla guncellenir.
  function applyAdd(id, kind, label, msg, d) {
    const cd = doc.convs[id] ? d : jsonBytes(mkConv(kind, label, [msg], 0));
    insert(id, kind, label, msg);
    commit(d);
    bumpConv(id, cd);
  }

  // Yeni bos konusma kaydi (yalniz bekleyen mesajı olan konusma icin okunmamis sayaci).
  function ensureConv(id, kind, label) {
    if (doc.convs[id]) return doc.convs[id];
    const d = jsonBytes(id) + 1 + jsonBytes(mkConv(kind, label, [], 0)) + (Object.keys(doc.convs).length > 0 ? 1 : 0);
    doc.convs[id] = mkConv(kind, label, [], 0);
    commit(d);
    return doc.convs[id];
  }

  function fullNow() {
    if (pending.length === 0) return false;
    const p = pending[0];
    return !fits(deltaFor(p.id, p.kind, p.label, p.msg));
  }

  function flushPending() {
    let n = 0;
    while (pending.length) {
      const p = pending[0];
      const d = deltaFor(p.id, p.kind, p.label, p.msg);
      if (!fits(d)) break;
      applyAdd(p.id, p.kind, p.label, p.msg, d);
      pending.shift();
      n++;
    }
    if (n) dirty = true;
    if (pending.length === 0) overflow = 0;
    return n;
  }

  function append(id, meta, msg) {
    const m = meta && typeof meta === 'object' ? meta : {};
    if (m.kind === 'public') return { ok: false, stored: false, error: tr('Genel sohbet diske yazılmaz') };
    if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, stored: false, error: tr('Geçersiz konuşma') };
    const kind = kindOf(id);
    if (!KINDS.includes(kind) || m.kind !== kind) return { ok: false, stored: false, error: tr('Geçersiz konuşma türü') };
    const cm = cleanMsg(msg, now);
    if (!cm) return { ok: false, stored: false, error: tr('Geçersiz mesaj') };
    const existing = doc.convs[id];
    const label = clip(typeof m.label === 'string' ? m.label : '', 40) || (existing ? existing.label : '');
    // Sirada bekleyen mesaj varsa yenisi de sirayi bozmamak icin oraya girer.
    if (pending.length === 0) {
      const d = deltaFor(id, kind, label, cm);
      if (fits(d)) {
        applyAdd(id, kind, label, cm, d);
        dirty = true;
        return { ok: true, stored: true, askQuota: false, pending: 0 };
      }
    }
    const askQuota = pending.length === 0;
    if (pending.length >= PENDING_MAX) overflow++;
    pending.push({ id, kind, label, msg: cm });
    return { ok: true, stored: false, askQuota, pending: pending.length };
  }

  function markUnread(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, error: tr('Geçersiz konuşma') };
    let c = doc.convs[id];
    if (!c) {
      const p = pending.find((x) => x.id === id);
      if (!p) return { ok: false, error: tr('Konuşma yok') };
      c = ensureConv(id, p.kind, p.label);
      dirty = true;
    }
    const next = Math.min(c.unread + 1, UNREAD_MAX);
    if (next !== c.unread) {
      const du = jsonBytes(next) - jsonBytes(c.unread);
      commit(du);
      bumpConv(id, du);
      c.unread = next;
      dirty = true;
    }
    return { ok: true, unread: c.unread };
  }

  function clearUnread(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, error: tr('Geçersiz konuşma') };
    const c = doc.convs[id];
    if (c && c.unread !== 0) {
      const du = jsonBytes(0) - jsonBytes(c.unread);
      commit(du);
      bumpConv(id, du);
      c.unread = 0;
      dirty = true;
    }
    return { ok: true, unread: 0 };
  }

  // ids: silinecek konusmalar; bekleyen mesajlari da gider. Sonra bekleyenler sigdigi kadar yazilir.
  function clear(ids) {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100) return { ok: false, error: tr('Geçersiz liste') };
    const set = new Set(ids.filter((x) => typeof x === 'string' && ID_RE.test(x)));
    let removed = 0;
    for (const id of set) {
      if (doc.convs[id]) {
        delete doc.convs[id];
        convCache.delete(id);
        removed++;
      }
    }
    pending = pending.filter((p) => !set.has(p.id));
    cache = null;
    dirty = true;
    flushPending();
    return { ok: true, removed, askQuota: fullNow() };
  }

  function clearAll() {
    doc.convs = {};
    convCache.clear();
    pending = [];
    overflow = 0;
    cache = null;
    dirty = true;
    return { ok: true, askQuota: false };
  }

  function addQuota() {
    if (doc.meta.quotaSteps >= QUOTA_STEPS_MAX) return { ok: false, error: tr('Kota üst sınırına ulaştı') };
    doc.meta.quotaSteps++;
    cache = null;
    dirty = true;
    flushPending();
    return { ok: true, askQuota: fullNow() };
  }

  function setPrefs(p) {
    if (!p || typeof p !== 'object') return { ok: false, error: tr('Geçersiz tercih') };
    const next = { ...prefs };
    if ('presence' in p) {
      if (p.presence !== null && !PRESENCE.includes(p.presence)) return { ok: false, error: tr('Geçersiz tercih') };
      next.presence = p.presence;
    }
    if ('remember' in p) {
      if (typeof p.remember !== 'boolean') return { ok: false, error: tr('Geçersiz tercih') };
      next.remember = p.remember;
    }
    if ('shareSession' in p) {
      if (typeof p.shareSession !== 'boolean') return { ok: false, error: tr('Geçersiz tercih') };
      next.shareSession = p.shareSession;
    }
    if ('shareMusic' in p) {
      if (typeof p.shareMusic !== 'boolean') return { ok: false, error: tr('Geçersiz tercih') };
      next.shareMusic = p.shareMusic;
    }
    prefs = next;
    dirty = true;
    return { ok: true, prefs: prefsState() };
  }

  // Acilis karari: secim bu acilis icin gecerli (decided) ve remember ile kalici olur.
  // Paylasim alanlari verilmezse mevcut degerleri korunur.
  function decide(p) {
    if (!p || typeof p !== 'object' || !PRESENCE.includes(p.presence) || typeof p.remember !== 'boolean') {
      return { ok: false, error: tr('Geçersiz seçim') };
    }
    if ('shareSession' in p && typeof p.shareSession !== 'boolean') return { ok: false, error: tr('Geçersiz seçim') };
    if ('shareMusic' in p && typeof p.shareMusic !== 'boolean') return { ok: false, error: tr('Geçersiz seçim') };
    prefs = {
      presence: p.presence,
      remember: p.remember,
      shareSession: 'shareSession' in p ? p.shareSession : prefs.shareSession,
      shareMusic: 'shareMusic' in p ? p.shareMusic : prefs.shareMusic,
    };
    decided = true;
    dirty = true;
    return { ok: true, prefs: prefsState() };
  }

  function prefsState() {
    return {
      presence: prefs.presence,
      remember: prefs.remember,
      shareSession: prefs.shareSession,
      shareMusic: prefs.shareMusic,
      decided,
    };
  }

  // withHistory=false: olaylar icin (gecmis tasinmaz). Varsayilan: gecmis dahil.
  function state(withHistory) {
    const full = withHistory !== false;
    const history = {};
    const convs = Object.keys(doc.convs).map((id) => {
      const c = doc.convs[id];
      if (!convCache.has(id)) convCache.set(id, jsonBytes(c));
      if (full) history[id] = c.msgs.slice();
      return { id, kind: c.kind, label: c.label, bytes: convCache.get(id), count: c.msgs.length, unread: c.unread };
    });
    const out = {
      convs,
      used: used(),
      quota: quota(),
      quotaSteps: doc.meta.quotaSteps,
      pending: pending.length,
      overflow,
      prefs: prefsState(),
    };
    if (full) out.history = history;
    return out;
  }

  return {
    append,
    markUnread,
    clearUnread,
    clear,
    clearAll,
    addQuota,
    flushPending,
    setPrefs,
    decide,
    state,
    used,
    quota,
    full: fullNow,
    takeDirty() {
      const d = dirty;
      dirty = false;
      return d;
    },
    markDirty() {
      dirty = true;
    },
    docForWrite() {
      return doc;
    },
    prefsForWrite() {
      return {
        v: 1,
        presence: prefs.presence,
        remember: prefs.remember,
        shareSession: prefs.shareSession,
        shareMusic: prefs.shareMusic,
      };
    },
    prefsState,
  };
}

module.exports = {
  MB,
  QUOTA_STEP,
  PUBLIC_MAX,
  PENDING_MAX,
  MSG_TEXT_MAX,
  UNREAD_MAX,
  QUOTA_STEPS_MAX,
  ID_RE,
  docBytes,
  sanitizeDoc,
  sanitizePrefs,
  createStoreCore,
};
