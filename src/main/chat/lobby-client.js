'use strict';
// Lobi istemcisi (ana surec): Lobi sunucusuna (wss://<worker>/lobi/ws) WebSocket ile baglanir,
// kimlikle imzali kare yollar, gelen kareleri dogrulayip olaya cevirir.
// lobby-server/lobby-core.js BURADA require EDILMEZ (ESM, sunucu tarafi);
// protokol dizgeleri bu dosyada kendi icinde kurulur. Ag, saat, zamanlayici ve rastgelelik disaridan
// enjekte edilir; boylece testte sahte sunucuyla calisir.

const { tr } = require('../../shared/i18n');
const crypto = require('crypto');
const { sign, fingerprint } = require('./chat-identity');
const {
  validateName,
  cleanText,
  isFingerprint,
  isPublicKey,
} = require('./chat-protocol');
const { createChannels } = require('./channel-client');

const LOBI_PATH = '/lobi/ws';
const BEAT_MS = 25 * 1000;            // tasarim: 25 sn'de bir beat (sunucu: >= 10 sn aralik)
const CONNECT_TIMEOUT_MS = 15 * 1000; // baglanti + welcome icin ust sinir
const RECONNECT_STEPS_MS = [2000, 4000, 8000, 16000, 32000, 60000];
const STATUSES = ['online', 'away', 'busy'];
const MAX_TEXT = 500;
const MAX_FRAME_OUT = 2048;           // sunucunun istemci -> sunucu kare siniri (bayt)
const MAX_FRAME_IN = 512 * 1024;      // sunucudan gelen kare ust siniri (welcome gecmisi ve dosya parcasi dahil)
const MAX_USERS = 1000;
const MAX_HISTORY = 50;
const MAX_LOG = 200;                  // genel oda gecmisi (yalniz bellek, diske yazilmaz); ust sinir chat-store-utils PUBLIC_MAX ile ayni (200)
const MAX_BANS = 200;                 // yonetici engel listesi: en cok 200 oge (sunucu da ayni siniri kullanir)
const ERR_UNREACHABLE = tr('Lobi erişilemiyor; adresi kontrol et ya da sonra tekrar dene');

// Yeniden baglanmayi durduran sunucu nedenleri (kick/ban/replaced sonrasi yeniden baglanma YOK).
const TERMINAL = Object.freeze({
  banned: tr('Bu anahtar Lobi tarafından engellendi'),
  kicked: tr('Lobiden çıkarıldın'),
  replaced: tr('Bu anahtar başka bir yerden bağlandı'),
  name: tr('Bu ad şu an başka biri tarafından kullanılıyor'),
});

const ROOM_RE = /^(https|wss):\/\/[a-z0-9.-]+(:\d{1,5})?$/;

function defaultNonce() {
  return crypto.randomBytes(16).toString('base64url');
}

// Oda adresi: yalniz https:// ya da wss:// + host[:port]; yol/sorgu yok; <= 200 karakter.
function validRoom(s) {
  if (typeof s !== 'string') return null;
  const v = s.trim().toLowerCase();
  if (!v || v.length > 200 || !ROOM_RE.test(v)) return null;
  return v;
}

// Kullanicinin girdigi Lobi adresini dogrular. Donus: {ok, base} (base = 'wss://host[:port]').
// wss:// kabul; https:// -> wss://; ws:// yalniz 127.0.0.1 / localhost (test icin). Yol: '' ya da /lobi/ws.
function normalizeLobiUrl(input) {
  const fail = (error) => ({ ok: false, error });
  if (typeof input !== 'string') return fail(tr('Lobi adresi metin olmalı'));
  const raw = input.trim();
  if (!raw) return fail(tr('Lobi adresi boş'));
  if (raw.length > 300 || /\s/.test(raw)) return fail(tr('Geçersiz adres'));
  let u;
  try {
    u = new URL(raw);
  } catch {
    return fail(tr('Geçersiz adres'));
  }
  if (u.username || u.password || u.search || u.hash) {
    return fail(tr('Adreste kimlik bilgisi, sorgu ya da parça olamaz'));
  }
  const p = u.pathname.replace(/\/+$/, '');
  if (p !== '' && p !== LOBI_PATH) return fail(tr('Adreste yol olamaz (örnek: wss://ad.workers.dev)'));
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host) return fail(tr('Sunucu adı yok'));
  let scheme;
  if (u.protocol === 'wss:' || u.protocol === 'https:') {
    scheme = 'wss:';
  } else if (u.protocol === 'ws:') {
    if (host !== 'localhost' && host !== '127.0.0.1') {
      return fail(tr('ws:// yalnız yerel adres için; uzak sunucu için wss:// kullan'));
    }
    scheme = 'ws:';
  } else {
    return fail(tr('Adres wss:// ile başlamalı'));
  }
  return { ok: true, base: `${scheme}//${u.host}` };
}

// Sunucudan gelen kullanici kaydini temizler. Gecersizse null.
function cleanUser(u, now) {
  if (!u || typeof u !== 'object') return null;
  if (!isFingerprint(u.fp)) return null;
  const nm = validateName(u.name);
  if (!nm.ok) return null;
  if (!STATUSES.includes(u.status)) return null;
  return {
    fp: u.fp,
    name: nm.name,
    status: u.status,
    room: typeof u.room === 'string' ? validRoom(u.room) : null,
    since: Number.isFinite(u.since) ? u.since : now(),
    admin: u.admin === true,
  };
}

// Engel listesi ogesi (sunucu: {fp, name, ts}). name: metin <= 20 ya da null; ts: sayi. Gecersizse null.
function cleanBan(b) {
  if (!b || typeof b !== 'object') return null;
  if (!isFingerprint(b.fp)) return null;
  let name = null;
  if (b.name !== null && b.name !== undefined) {
    if (typeof b.name !== 'string' || Array.from(b.name).length > 20) return null;
    name = b.name;
  }
  if (!Number.isFinite(b.ts) || b.ts < 0) return null;
  return { fp: b.fp, name, ts: b.ts };
}

// Sohbet kaydi (sunucu Chat: {from:{fp,name}, text, ts}) -> {fp, name, text, ts}. Gecersizse null.
function cleanChat(m, now) {
  if (!m || typeof m !== 'object' || !m.from || typeof m.from !== 'object') return null;
  if (!isFingerprint(m.from.fp)) return null;
  const nm = validateName(m.from.name);
  if (!nm.ok) return null;
  const t = cleanText(m.text);
  if (!t.ok) return null;
  return {
    fp: m.from.fp,
    name: nm.name,
    text: t.text,
    ts: Number.isFinite(m.ts) ? m.ts : now(),
  };
}

function createLobiClient(opts) {
  const o = opts || {};
  const id = o.identity;
  if (!id || !isPublicKey(id.publicKey) || !id.privateJwk || typeof id.privateJwk !== 'object') {
    throw new TypeError(tr('Lobi kimliği geçersiz'));
  }
  const fp = fingerprint(id.publicKey);
  const priv = id.privateJwk;
  const pub = id.publicKey;
  const WS = o.WebSocket || require('ws');
  const emit = typeof o.emit === 'function' ? o.emit : () => {};
  const now = typeof o.now === 'function' ? o.now : Date.now;
  const setTimer = o.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer || ((h) => clearTimeout(h));
  const rng = typeof o.rng === 'function' ? o.rng : defaultNonce;
  const roomProvider = typeof o.roomProvider === 'function' ? o.roomProvider : null;

  // Ayar (configure ile degisir) ve calisma durumu.
  const cfg = { url: '', name: '', room: null, status: 'online' };
  const st = { state: 'off', error: null, you: null, users: [], history: [], bans: [] };
  let wantOn = false;
  let down = false;
  let conn = null;       // aktif baglanti nesnesi
  let attempts = 0;
  let retryTimer = null;

  function fail(error) {
    return { ok: false, error };
  }

  const channels = createChannels({
    emit, fp, now, setTimer, clearTimer,
    isReady: () => wsOpen(conn) && conn.welcomed,
    send(op, ch, a, r) {
      const ts = now();
      const nonce = rng();
      const sig = sign(priv, `dc-lobi-v1|ch|${fp}|${ts}|${nonce}|${JSON.stringify([op, ch, a, r])}`);
      return safeSend(conn, { t: 'ch', op, ch, a, r, ts, nonce, sig });
    },
    sendRaw(frame) {
      try { conn.ws.send(JSON.stringify(frame)); } catch { return fail(tr('Bağlantı koptu; yeniden dene.')); }
      return { ok: true };
    },
  });

  function setState(state, error) {
    st.state = state;
    st.error = error || null;
    emit({ type: 'state', state, error: st.error });
  }

  function clearRetry() {
    if (retryTimer !== null) {
      clearTimer(retryTimer);
      retryTimer = null;
    }
  }

  function wsOpen(c) {
    return !!c && !c.dead && c.ws && c.ws.readyState === 1;
  }

  function safeSend(c, obj) {
    const s = JSON.stringify(obj);
    if (Buffer.byteLength(s, 'utf8') > MAX_FRAME_OUT) return fail(tr('Mesaj çok uzun'));
    try {
      c.ws.send(s);
    } catch {
      /* baglanti zaten kapaniyor; close olayi temizler */
    }
    return { ok: true };
  }

  // Imzali hello/beat karesi. Dizge: dc-lobi-v1|<tip>|<fp>|<ts>|<nonce>|<ad>|<durum>|<oda>
  function signedPresence(type, room) {
    const ts = now();
    const nonce = rng();
    const roomTxt = room || '-';
    const sig = sign(priv, `dc-lobi-v1|${type}|${fp}|${ts}|${nonce}|${cfg.name}|${cfg.status}|${roomTxt}`);
    const f = { t: type };
    if (type === 'hello') f.pk = pub;
    f.name = cfg.name;
    f.status = cfg.status;
    if (room) f.room = room;
    f.ts = ts;
    f.nonce = nonce;
    f.sig = sig;
    return f;
  }

  async function currentRoom() {
    if (!roomProvider) return cfg.room;
    try {
      return validRoom(await roomProvider());
    } catch {
      return null;
    }
  }

  async function sendPresence(c, type) {
    const room = await currentRoom();
    if (!wsOpen(c)) return;
    safeSend(c, signedPresence(type, room));
  }

  function scheduleBeat(c) {
    c.beatTimer = setTimer(async () => {
      c.beatTimer = null;
      if (conn !== c || c.dead) return;
      await sendPresence(c, 'beat');
      if (conn === c && !c.dead) scheduleBeat(c);
    }, BEAT_MS);
  }

  function cleanupConn(c) {
    if (c.welcomed && !c.dead) channels.lost();
    c.dead = true;
    if (c.connTimer) clearTimer(c.connTimer);
    if (c.beatTimer) clearTimer(c.beatTimer);
    c.connTimer = null;
    c.beatTimer = null;
  }

  // Baglanti kapandi (ya da dusurulduu). Yeniden baglanma ya da durma kararini verir.
  function onClose(c) {
    if (c.dead && c.closed) return;
    cleanupConn(c);
    c.closed = true;
    if (conn === c) {
      conn = null;
      clearBans();
    }
    if (!wantOn || down) {
      setState('off', null);
      return;
    }
    if (c.terminal) {
      wantOn = false;
      setState('error', c.terminal);
      return;
    }
    const delay = RECONNECT_STEPS_MS[Math.min(attempts, RECONNECT_STEPS_MS.length - 1)];
    attempts += 1;
    setState('error', `${ERR_UNREACHABLE}. ${Math.round(delay / 1000)} sn sonra yeniden denenecek`);
    clearRetry();
    retryTimer = setTimer(() => {
      retryTimer = null;
      if (wantOn && !down && !conn) open();
    }, delay);
  }

  function dropConn(c) {
    if (c.dead) return;
    try {
      c.ws.terminate();
    } catch {
      /* zaten kapali */
    }
    onClose(c);
  }

  function onWelcome(c, msg) {
    if (c.welcomed) return;
    const you = msg.you;
    if (!you || typeof you !== 'object' || you.fp !== fp) {
      emit({ type: 'err', code: 'format', msg: tr('Sunucu yanıtı geçersiz') });
      dropConn(c);
      return;
    }
    c.welcomed = true;
    attempts = 0;
    if (c.connTimer) clearTimer(c.connTimer);
    c.connTimer = null;
    st.you = { fp, admin: you.admin === true };
    st.users = Array.isArray(msg.users)
      ? msg.users.slice(0, MAX_USERS).map((u) => cleanUser(u, now)).filter(Boolean)
      : [];
    st.history = Array.isArray(msg.history)
      ? msg.history.slice(-MAX_HISTORY).map((m) => cleanChat(m, now)).filter(Boolean)
      : [];
    setState('online', null);
    emit({ type: 'users', users: st.users.slice() });
    channels.welcome(msg.channels);
    scheduleBeat(c);
    // Yonetici ise engel listesini hemen ister (yalniz kendi baglantisina).
    if (st.you.admin) requestBans(c);
  }

  // Engel listesi istegi (yalniz yonetici; sunucu da yetkiyi denetler). Imza yuku: 'banlist|-'.
  function requestBans(c) {
    if (!wsOpen(c) || !c.welcomed) return fail(tr('Lobiye bağlı değilsin'));
    if (!st.you || !st.you.admin) return fail(tr('Bu işlem yalnız yönetici içindir'));
    const ts = now();
    const nonce = rng();
    const sig = sign(priv, `dc-lobi-v1|cmd|${fp}|${ts}|${nonce}|banlist|-`);
    return safeSend(c, { t: 'cmd', cmd: 'banlist', ts, nonce, sig });
  }

  function onBanlist(c, msg) {
    if (!c.welcomed || !st.you || !st.you.admin) return;
    const raw = Array.isArray(msg.items) ? msg.items.slice(0, MAX_BANS) : [];
    st.bans = raw.map(cleanBan).filter(Boolean);
    emit({ type: 'bans', bans: st.bans.slice() });
  }

  function clearBans() {
    st.bans = [];
  }

  function onChat(msg) {
    const m = cleanChat(msg, now);
    if (!m) return;
    const out = { fp: m.fp, name: m.name, text: m.text, ts: m.ts, self: m.fp === fp };
    st.history.push(out);
    if (st.history.length > MAX_LOG) st.history.splice(0, st.history.length - MAX_LOG);
    emit({ type: 'chat', msg: out });
  }

  function onErr(c, msg) {
    const code = typeof msg.code === 'string' ? msg.code.slice(0, 20) : 'format';
    const text = typeof msg.msg === 'string' ? msg.msg.slice(0, 200) : tr('Sunucu hatası');
    emit({ type: 'err', code, msg: text });
    if (Object.prototype.hasOwnProperty.call(TERMINAL, code)) {
      c.terminal = TERMINAL[code];
      dropConn(c);
    }
  }

  function onMessage(c, data) {
    if (c.dead || conn !== c) return;
    let text;
    if (typeof data === 'string') {
      text = data;
      if (Buffer.byteLength(text, 'utf8') > MAX_FRAME_IN) return;
    } else if (Buffer.isBuffer(data)) {
      if (data.length > MAX_FRAME_IN) return;
      text = data.toString('utf8');
    } else {
      return;
    }
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.t !== 'string') return;
    switch (msg.t) {
      case 'welcome':
        onWelcome(c, msg);
        break;
      case 'users':
        if (!c.welcomed) return;
        st.users = Array.isArray(msg.users)
          ? msg.users.slice(0, MAX_USERS).map((u) => cleanUser(u, now)).filter(Boolean)
          : st.users;
        emit({ type: 'users', users: st.users.slice() });
        break;
      case 'chat':
        if (c.welcomed) onChat(msg);
        break;
      case 'ch':
        if (c.welcomed) channels.onFrame(msg);
        break;
      case 'banlist':
        onBanlist(c, msg);
        break;
      case 'err':
        onErr(c, msg);
        break;
      case 'bye':
        if (typeof msg.reason === 'string' && Object.prototype.hasOwnProperty.call(TERMINAL, msg.reason)) {
          c.terminal = TERMINAL[msg.reason];
          dropConn(c);
        }
        break;
      default:
        break;
    }
  }

  function open() {
    const c = { ws: null, welcomed: false, dead: false, closed: false, terminal: null, connTimer: null, beatTimer: null };
    conn = c;
    setState('connecting', null);
    let ws;
    try {
      ws = new WS(cfg.url + LOBI_PATH, {
        maxPayload: MAX_FRAME_IN,
        handshakeTimeout: CONNECT_TIMEOUT_MS,
        perMessageDeflate: false,
        followRedirects: false,
      });
    } catch {
      conn = null;
      c.dead = true;
      c.closed = true;
      setState('error', ERR_UNREACHABLE);
      return;
    }
    c.ws = ws;
    c.connTimer = setTimer(() => dropConn(c), CONNECT_TIMEOUT_MS);
    ws.on('open', () => {
      if (conn !== c || c.dead) return;
      // Ilk kare hello; sunucu 5 sn icinde almazsa baglanti kapanir.
      sendPresence(c, 'hello');
    });
    ws.on('message', (data) => onMessage(c, data));
    ws.on('error', () => {
      /* hata 'close' olayiyla gelir; burada dinleyici olmasi yeterli */
    });
    ws.on('close', () => onClose(c));
  }

  // Bagli degilse baglanir. Gecersiz ayarda {ok:false,error} doner.
  function connect() {
    if (down) return fail(tr('Lobi kapatıldı'));
    if (!cfg.url) {
      setState('error', tr('Lobi adresi girilmedi'));
      return fail(tr('Lobi adresi girilmedi'));
    }
    if (!cfg.name) {
      setState('error', tr('Takma ad gerekli'));
      return fail(tr('Takma ad gerekli'));
    }
    wantOn = true;
    if (conn) return { ok: true };
    clearRetry();
    attempts = 0;
    open();
    return { ok: true };
  }

  // Mevcut baglantiyi nazikce kapatir (bye) ve temizler. Durum degistirmez.
  function closeConn() {
    const c = conn;
    if (!c) return;
    conn = null;
    clearBans();
    if (!c.dead) {
      if (c.welcomed && wsOpen(c)) safeSend(c, { t: 'bye' });
      cleanupConn(c);
      c.closed = true;
      try {
        if (c.ws.readyState === 1) c.ws.close(1000, 'bye');
        else c.ws.terminate();
      } catch {
        /* zaten kapali */
      }
    }
  }

  function disconnect() {
    wantOn = false;
    clearRetry();
    closeConn();
    setState('off', null);
    return { ok: true };
  }

  function restart() {
    if (!wantOn || down) return { ok: true };
    closeConn();
    clearRetry();
    attempts = 0;
    open();
    return { ok: true };
  }

  // Ayar: yalniz verilen alanlar degisir. Baglantida bir sey degisirse yeniden baglanir.
  function configure(p) {
    if (!p || typeof p !== 'object') return fail(tr('Geçersiz ayar'));
    const next = { ...cfg };
    if ('url' in p) {
      if (p.url === '' || p.url === null) {
        next.url = '';
      } else {
        const r = normalizeLobiUrl(p.url);
        if (!r.ok) return fail(r.error);
        next.url = r.base;
      }
    }
    if ('name' in p) {
      if (p.name === '' || p.name === null) {
        next.name = '';
      } else {
        const nm = validateName(p.name);
        if (!nm.ok) return fail(nm.error);
        next.name = nm.name;
      }
    }
    if ('room' in p) {
      if (p.room === '' || p.room === null) {
        next.room = null;
      } else {
        const r = validRoom(p.room);
        if (!r) return fail(tr('Oda adresi yalnız https:// ya da wss:// olabilir'));
        next.room = r;
      }
    }
    if ('status' in p) {
      if (!STATUSES.includes(p.status)) return fail(tr('Geçersiz durum'));
      next.status = p.status;
    }
    const changed = next.url !== cfg.url || next.name !== cfg.name || next.room !== cfg.room || next.status !== cfg.status;
    Object.assign(cfg, next);
    if (changed && conn) restart();
    return { ok: true };
  }

  function sendChat(text) {
    const c = conn;
    if (!wsOpen(c) || !c.welcomed) return fail(tr('Genel odaya bağlı değilsin'));
    const t = cleanText(text);
    if (!t.ok) {
      return fail(t.error === 'long' ? tr`Mesaj en çok ${MAX_TEXT} karakter olabilir` : tr('Mesaj boş olamaz'));
    }
    const ts = now();
    const nonce = rng();
    const sig = sign(priv, `dc-lobi-v1|chat|${fp}|${ts}|${nonce}|${t.text}`);
    return safeSend(c, { t: 'chat', text: t.text, ts, nonce, sig });
  }

  // Yonetici komutu (kick/ban/unban). Sunucu da denetler; burada yalniz on kontrol.
  function command(cmd, target) {
    const c = conn;
    if (!wsOpen(c) || !c.welcomed) return fail(tr('Lobiye bağlı değilsin'));
    if (!st.you || !st.you.admin) return fail(tr('Bu işlem yalnız yönetici içindir'));
    if (!isFingerprint(target)) return fail(tr('Geçersiz hedef'));
    if (target === fp) return fail(tr('Kendine bu işlemi uygulayamazsın'));
    const ts = now();
    const nonce = rng();
    const sig = sign(priv, `dc-lobi-v1|cmd|${fp}|${ts}|${nonce}|${cmd}|${target}`);
    return safeSend(c, { t: 'cmd', cmd, target, ts, nonce, sig });
  }

  // Engel listesi istegi (yalniz yonetici). Hedef yok; sunucu yanit olarak banlist karesi gonderir.
  function banlist() {
    const c = conn;
    if (!wsOpen(c) || !c.welcomed) return fail(tr('Lobiye bağlı değilsin'));
    if (!st.you || !st.you.admin) return fail(tr('Bu işlem yalnız yönetici içindir'));
    return requestBans(c);
  }

  function state() {
    return {
      state: st.state,
      error: st.error,
      url: cfg.url,
      name: cfg.name,
      room: cfg.room,
      status: cfg.status,
      you: st.you ? { ...st.you } : null,
      users: st.users.slice(),
      history: st.history.slice(),
      bans: st.bans.slice(),
      channels: channels.state(),
    };
  }

  function shutdown() {
    disconnect();
    down = true;
    return { ok: true };
  }

  return {
    configure,
    connect,
    disconnect,
    restart,
    sendChat,
    kick: (target) => command('kick', target),
    ban: (target) => command('ban', target),
    unban: (target) => command('unban', target),
    banlist,
    channel: channels.run,
    channelFile: channels.sendFile,
    channelGetFile: channels.getFile,
    state,
    shutdown,
    // Test ve ust katman icin: ayni fp'yi ve genel anahtari dondurur.
    me: () => ({ fp, publicKey: pub }),
  };
}

module.exports = {
  createLobiClient,
  normalizeLobiUrl,
  validRoom,
  cleanUser,
  cleanChat,
  LOBI_PATH,
  BEAT_MS,
  CONNECT_TIMEOUT_MS,
  RECONNECT_STEPS_MS,
  TERMINAL,
};
