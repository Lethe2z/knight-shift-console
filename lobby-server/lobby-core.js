// Lobi cekirdegi: SAF protokol ve oda mantigi (ag, Durable Object, saat ve rastgelelik disaridan gelir).
// Yalniz WebCrypto (crypto.subtle), TextEncoder, atob/btoa kullanir: Node 20+ ve Cloudflare Workers'ta ayni kod.
// Sir, anahtar ya da IP ASLA kaydedilmez ya da loglanmaz. Yonetici anahtari disaridan (ADMIN_PK) gelir; kodda sabit yok.

import { ChannelBook, CHANNEL_LIMITS } from './channel-core.js';

export const LIMITS = Object.freeze({
  MAX_FRAME: 2048,            // bayt; asilirsa baglanti kapanir (4009)
  MAX_TEXT: 500,              // karakter (kod noktasi)
  NAME_MIN: 2,
  NAME_MAX: 20,
  ROOM_MAX: 200,              // karakter
  MAX_CONNS: 200,             // es zamanli baglanti; asilirsa 'full'
  MAX_CONNS_PER_IP: 5,        // IP basina es zamanli baglanti
  IP_ATTEMPTS_PER_MIN: 20,    // IP basina dakikada baglanti denemesi
  HELLO_TIMEOUT: 5000,        // ms; ilk kare (hello) bu surede gelmezse kapat
  BEAT_GAP: 10000,            // ms; hello/beat: 10 sn'de 1
  PRESENCE_TTL: 60000,        // ms; beat gelmezse kisi listeden duser (baglanti kapanir)
  SWEEP_EVERY: 10000,         // ms; tick icinde sure dolumu ve sayac temizligi
  USERS_MIN_GAP: 2000,        // ms; kullanici listesi en cok 2 sn'de bir
  TS_WINDOW: 30000,           // ms; zaman damgasi +-30 sn
  NONCE_TTL: 120000,          // ms; ayni anahtar icin nonce tekrar yasagi
  NONCE_PER_KEY: 64,          // anahtar basina tutulan nonce sayisi
  INVALID_MAX: 5,             // ust uste gecersiz kare -> kapat
  CHAT_BURST: 5,              // mesaj kovasi: kapasite 5
  CHAT_PER_SEC: 0.5,          // sonra 2 sn'de 1
  CMD_BURST: 2,               // yonetici komut kovasi: 10 sn'de 2
  CMD_PER_SEC: 0.2,
  HISTORY_MAX: 50,            // genel oda gecmisi (RAM)
  BANS_MAX: 10000,            // kalici engel listesi ust siniri
  BANLIST_FRAME_MAX: 200,     // yoneticiye tek banlist karesinde en cok oge
});

// Kapanis kodlari (WebSocket: 1000 ya da 3000-4999; Workers'ta 1008/1013 gibi kodlar kabul edilmez).
export const CLOSE = Object.freeze({
  NORMAL: 1000,
  BANNED: 4003,
  POLICY: 4008,
  SIZE: 4009,
  KICKED: 4010,
  FULL: 4013,
  RATE: 4029,
});

export const STATUSES = Object.freeze(['online', 'away', 'busy']);

// Sunucunun gonderebilecegi hata kodlari (spesifikasyon bolum 2).
const ERR_CODES = new Set(['format', 'sig', 'ts', 'replay', 'name', 'rate', 'size', 'banned', 'denied', 'full', 'replaced', 'kicked']);
// Gecersiz kare sayacina giren kodlar (rate ve denied sayilmaz).
const INVALID = new Set(['format', 'sig', 'ts', 'replay', 'name', 'size']);
const MSG = Object.freeze({
  format: 'Gecersiz kare',
  sig: 'Imza dogrulanamadi',
  ts: 'Zaman damgasi kabul edilmedi',
  replay: 'Tekrar eden kare',
  name: 'Ad gecersiz ya da kullanimda',
  rate: 'Cok hizli',
  size: 'Kare ya da mesaj cok buyuk',
  banned: 'Erisim engellendi',
  denied: 'Bu islem icin yetkin yok',
  full: 'Lobi dolu',
  replaced: 'Baska bir baglantidan girildi',
  kicked: 'Lobiden cikarildin',
});

const enc = new TextEncoder();
const NAME_RE = /^[\p{L}\p{N}_.\-]{2,20}$/u;
const PK_RE = /^[A-Za-z0-9_-]{43}$/;      // 32 bayt Ed25519 (base64url)
const SIG_RE = /^[A-Za-z0-9_-]{86}$/;     // 64 bayt imza (base64url)
const NONCE_RE = /^[A-Za-z0-9_-]{16,32}$/;
const FP_RE = /^[0-9a-f]{16}$/;
const IPH_RE = /^[0-9a-f]{64}$/;          // sha256(ip + tuz) hex
const ROOM_RE = /^(https|wss):\/\/([a-z0-9.-]+)(?::([0-9]{1,5}))?$/;
// Kontrol karakterleri ve yon/gorunmez karakterler (metin sahteciligi icin) bosluga cevrilir.
const CTRL_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2028\u2029\u2066-\u2069\uFEFF]/g;

function isObj(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function clockOf(x) {
  return typeof x === 'function' ? x : Date.now;
}

function charLen(s) {
  return [...s].length;
}

function subtleOf() {
  const c = globalThis.crypto;
  if (!c || !c.subtle) throw new Error('WebCrypto yok');
  return c.subtle;
}

function b64uToBytes(s) {
  const pad = (4 - (s.length % 4)) % 4;
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64u(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function hexOf(bytes, n) {
  let s = '';
  for (let i = 0; i < n; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

// ---- dogrulayicilar (bozuk girdide asla exception atmaz) ----

export function validName(s) {
  return typeof s === 'string' && s === s.normalize('NFC') && NAME_RE.test(s);
}

// Buyuk-kucuk harf duyarsiz ad anahtari (ayni anda tek kisi).
export function nameKey(s) {
  return String(s).toLowerCase();
}

export function validStatus(s) {
  return typeof s === 'string' && STATUSES.includes(s);
}

// Oda adresi: yalniz https:// ya da wss:// + host[:port]; yol, sorgu, kimlik yok.
export function validRoom(s) {
  if (typeof s !== 'string' || s.length > LIMITS.ROOM_MAX) return false;
  const m = ROOM_RE.exec(s);
  if (!m) return false;
  if (m[3] !== undefined) {
    const port = Number(m[3]);
    if (port < 1 || port > 65535) return false;
  }
  return true;
}

export function isPublicKey(s) {
  if (typeof s !== 'string' || !PK_RE.test(s)) return false;
  try {
    const b = b64uToBytes(s);
    return b.length === 32 && bytesToB64u(b) === s;
  } catch {
    return false;
  }
}

export function isSignature(s) {
  if (typeof s !== 'string' || !SIG_RE.test(s)) return false;
  try {
    const b = b64uToBytes(s);
    return b.length === 64 && bytesToB64u(b) === s;
  } catch {
    return false;
  }
}

export function isNonce(s) {
  return typeof s === 'string' && NONCE_RE.test(s);
}

export function isFingerprint(s) {
  return typeof s === 'string' && FP_RE.test(s);
}

export function isIpHash(s) {
  return typeof s === 'string' && IPH_RE.test(s);
}

// Parmak izi: sha256(ham ortak anahtar) ilk 8 bayt, 16 kucuk hex (chat-identity.js fingerprint ile ayni).
export async function fingerprint(pk) {
  if (!isPublicKey(pk)) throw new TypeError('Gecersiz ortak anahtar');
  const d = new Uint8Array(await subtleOf().digest('SHA-256', b64uToBytes(pk)));
  return hexOf(d, 8);
}

// IP karmasi: sha256(ip + tuz) hex. Yalniz Worker'da cagrilir; ham IP disari cikmaz.
export async function ipHashOf(ip, salt) {
  const d = new Uint8Array(await subtleOf().digest('SHA-256', enc.encode(`${String(ip)}${String(salt)}`)));
  return hexOf(d, 32);
}

// Imzalama dizgesi (spesifikasyon bolum 1).
export function signingString(tip, fp, ts, nonce, yuk) {
  return `dc-lobi-v1|${tip}|${fp}|${ts}|${nonce}|${yuk}`;
}

// Tipe gore yuk (imzalanan kisim). Oda yoksa '-'. Chat yuku metnin kendisidir (son alan).
export function yukPresence(name, status, room) {
  return `${name}|${status}|${room === undefined || room === null ? '-' : room}`;
}

export function yukChat(text) {
  return text;
}

export function yukCmd(cmd, target) {
  return `${cmd}|${target}`;
}

async function ed25519Verify(pkB64, sigB64, message) {
  try {
    const subtle = subtleOf();
    const key = await subtle.importKey('raw', b64uToBytes(pkB64), { name: 'Ed25519' }, false, ['verify']);
    const ok = await subtle.verify({ name: 'Ed25519' }, key, b64uToBytes(sigB64), enc.encode(message));
    return ok === true;
  } catch {
    return false;
  }
}

const SIGNED_TIPS = ['hello', 'beat', 'chat', 'cmd', 'ch'];

// Imzali kareyi dogrular. frame.t tipi; hello icin anahtar frame.pk, digerleri icin opts.pk (baglantinin anahtari).
// yukOf(frame) -> imzalanan yuk metni (null/gecersiz ise 'format').
// Donus: {ok:true, fp, pk} | {ok:false, code: 'format'|'ts'|'sig'}
export async function verifyFrame(frame, yukOf, opts = {}) {
  const fail = (code) => ({ ok: false, code });
  try {
    if (!isObj(frame) || !SIGNED_TIPS.includes(frame.t)) return fail('format');
    const now = clockOf(opts.now);
    const pk = frame.t === 'hello' ? frame.pk : opts.pk;
    if (!isPublicKey(pk) || !isNonce(frame.nonce) || !isSignature(frame.sig)) return fail('format');
    if (!Number.isSafeInteger(frame.ts) || frame.ts <= 0) return fail('format');
    const yuk = yukOf(frame);
    if (typeof yuk !== 'string') return fail('format');
    if (Math.abs(now() - frame.ts) > LIMITS.TS_WINDOW) return fail('ts');
    const fp = await fingerprint(pk);
    const message = signingString(frame.t, fp, frame.ts, frame.nonce, yuk);
    if (!(await ed25519Verify(pk, frame.sig, message))) return fail('sig');
    return { ok: true, fp, pk };
  } catch {
    return fail('format');
  }
}

// Metin temizligi: kontrol/yon karakterleri bosluga, kirpma. Bos ya da > MAX_TEXT ise null.
export function cleanText(s) {
  if (typeof s !== 'string') return null;
  const t = s.replace(CTRL_RE, ' ').trim();
  if (t.length === 0) return null;
  if (charLen(t) > LIMITS.MAX_TEXT) return null;
  return t;
}

// Jeton kovasi. capacity: en fazla birikmis jeton; perSec: saniyede dolan jeton.
export class TokenBucket {
  constructor(capacity, perSec, now = Date.now) {
    this.cap = capacity;
    this.rate = perSec / 1000;
    this.now = now;
    this.tokens = capacity;
    this.last = now();
  }

  _refill() {
    const t = this.now();
    const dt = Math.max(0, t - this.last);
    this.tokens = Math.min(this.cap, this.tokens + dt * this.rate);
    this.last = t;
  }

  take() {
    this._refill();
    if (this.tokens >= 1 - 1e-9) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }

  retryMs() {
    this._refill();
    return Math.max(1, Math.ceil((1 - this.tokens) / this.rate));
  }
}

// Nonce tekrar korumasi (anahtar basina). check: taze ise kaydeder ve true; tekrarsa false.
// Kapasite dolarsa en eski nonce atilir: hiz siniri nedeniyle 64 nonce, en eskisi zaten replay penceresi disindadir.
export class ReplayGuard {
  constructor({ windowMs = LIMITS.NONCE_TTL, maxPerKey = LIMITS.NONCE_PER_KEY } = {}) {
    this.windowMs = windowMs;
    this.maxPerKey = maxPerKey;
    this.keys = new Map(); // anahtar -> Map(nonce -> zaman)
  }

  check(key, nonce, t) {
    let m = this.keys.get(key);
    if (!m) {
      m = new Map();
      this.keys.set(key, m);
    }
    for (const [n, at] of m) {
      if (t - at >= this.windowMs) m.delete(n);
    }
    if (m.has(nonce)) return false;
    if (m.size >= this.maxPerKey) {
      const oldest = m.keys().next().value;
      m.delete(oldest);
    }
    m.set(nonce, t);
    return true;
  }

  prune(t) {
    for (const [key, m] of this.keys) {
      for (const [n, at] of m) {
        if (t - at >= this.windowMs) m.delete(n);
      }
      if (m.size === 0) this.keys.delete(key);
    }
  }
}

// Cevrimici kisiler (yalniz kimligi dogrulanmis, beat ile canli tutulan).
export class PresenceTable {
  constructor() {
    this.map = new Map(); // fp -> {name, status, room, admin, since, seen}
  }

  get size() {
    return this.map.size;
  }

  // Ekler ya da gunceller. Listede gorunen bir alan degistiyse true.
  upsert(fp, d, t) {
    const prev = this.map.get(fp);
    const e = {
      name: d.name,
      status: d.status,
      room: d.room === undefined || d.room === null ? null : d.room,
      admin: d.admin === true,
      since: prev ? prev.since : t,
      seen: t,
    };
    const changed = !prev || prev.name !== e.name || prev.status !== e.status || prev.room !== e.room || prev.admin !== e.admin;
    this.map.set(fp, e);
    return changed;
  }

  touch(fp, t) {
    const e = this.map.get(fp);
    if (!e) return false;
    e.seen = t;
    return true;
  }

  get(fp) {
    const e = this.map.get(fp);
    return e ? this._view(fp, e) : null;
  }

  remove(fp) {
    return this.map.delete(fp);
  }

  // Ttl'den uzun sure beat gelmeyen parmak izlerini dondurur (silmez; cagiran kapatir).
  expire(t, ttl = LIMITS.PRESENCE_TTL) {
    const out = [];
    for (const [fp, e] of this.map) {
      if (t - e.seen > ttl) out.push(fp);
    }
    return out;
  }

  _view(fp, e) {
    const u = { fp, name: e.name, status: e.status, room: e.room, since: e.since };
    if (e.admin) u.admin = true;
    return u;
  }

  list() {
    const entries = [...this.map.entries()];
    entries.sort((a, b) => nameKey(a[1].name) < nameKey(b[1].name) ? -1 : nameKey(a[1].name) > nameKey(b[1].name) ? 1 : 0);
    return entries.map(([fp, e]) => this._view(fp, e));
  }
}

// Engel kaydindaki ad: metin temizligi, en cok 20 kod noktasi. Gecersizse null.
function banName(s) {
  const t = cleanText(s);
  if (t === null) return null;
  return Array.from(t).slice(0, 20).join('');
}

// Engel kaydindaki zaman: guvenli tamsayi (ms). Gecersizse null.
function banTs(x) {
  return Number.isSafeInteger(x) && x >= 0 ? x : null;
}

// Kalici engel listesi: anahtar (parmak izi) ve IP karmasi. Diske yalniz bu JSON yazilir.
// Her anahtar icin meta: {name, ts} (ad yoksa null, zaman yoksa 0). Ad ve zaman yalniz yonetici listesi icindir.
export class BanList {
  constructor() {
    this.keys = new Map(); // fp -> ipHash | null
    this.meta = new Map(); // fp -> {name, ts}
    this.ips = new Map();  // ipHash -> fp | null
  }

  // meta: {name, ts}. Yeni ad verilmezse (kurban cevrimdisi) onceki ad korunur.
  addKey(fp, ipHash = null, meta = {}) {
    if (!isFingerprint(fp)) return false;
    const ih = isIpHash(ipHash) ? ipHash : null;
    const m = meta && typeof meta === 'object' ? meta : {};
    const prev = this.meta.get(fp);
    const name = banName(m.name) ?? (prev ? prev.name : null);
    const ts = banTs(m.ts) ?? (prev ? prev.ts : 0);
    this.keys.set(fp, ih);
    this.meta.set(fp, { name, ts });
    if (ih) this.ips.set(ih, fp);
    return true;
  }

  // Yoneticiye gosterilen liste: en yeni engel once; en cok LIMITS.BANS_MAX.
  list() {
    const out = [...this.keys.keys()].map((fp) => {
      const m = this.meta.get(fp) || { name: null, ts: 0 };
      return { fp, name: m.name, ts: m.ts };
    });
    out.sort((a, b) => (b.ts - a.ts) || (a.fp < b.fp ? -1 : a.fp > b.fp ? 1 : 0));
    return out.slice(0, LIMITS.BANS_MAX);
  }

  addIp(ipHash, fp = null) {
    if (!isIpHash(ipHash)) return false;
    this.ips.set(ipHash, isFingerprint(fp) ? fp : null);
    return true;
  }

  hasKey(fp) {
    return this.keys.has(fp);
  }

  hasIp(ipHash) {
    return isIpHash(ipHash) && this.ips.has(ipHash);
  }

  remove(fp) {
    this.keys.delete(fp);
    this.meta.delete(fp);
    for (const [ih, f] of [...this.ips]) {
      if (f === fp) this.ips.delete(ih);
    }
    return true;
  }

  // Bicim: keys = [fp, ipHash, name, ts]; eski [fp, ipHash] kayitlari fromJSON'da da okunur.
  toJSON() {
    return {
      v: 1,
      keys: [...this.keys].map(([fp, ih]) => {
        const m = this.meta.get(fp) || { name: null, ts: 0 };
        return [fp, ih, m.name, m.ts];
      }),
      ips: [...this.ips].map(([ih, fp]) => [ih, fp]),
    };
  }

  // Metin ya da nesne kabul eder; bozuk veri sessizce yok sayilir (bos liste).
  static fromJSON(x) {
    const b = new BanList();
    let o = x;
    if (typeof x === 'string') {
      try {
        o = JSON.parse(x);
      } catch {
        return b;
      }
    }
    if (!isObj(o) || o.v !== 1) return b;
    if (Array.isArray(o.keys)) {
      for (const e of o.keys.slice(0, LIMITS.BANS_MAX)) {
        if (Array.isArray(e)) b.addKey(e[0], e[1], { name: e[2], ts: e[3] });
      }
    }
    if (Array.isArray(o.ips)) {
      for (const e of o.ips.slice(0, LIMITS.BANS_MAX)) {
        if (Array.isArray(e)) b.addIp(e[0], e[1]);
      }
    }
    return b;
  }

  static from(x) {
    return x instanceof BanList ? x : BanList.fromJSON(x);
  }
}

function errFrame(code, retry, msg) {
  const f = { t: 'err', code, msg: msg || MSG[code] || 'Hata' };
  if (retry !== undefined) f.retry = Math.max(1, Math.ceil(retry));
  return f;
}

function newRec(id, ipKey, ipHash, t, now) {
  return {
    id,
    ipKey,
    ipHash,
    joinedAt: t,
    authed: false,
    pending: false,
    invalid: 0,
    fp: null,
    pk: null,
    name: null,
    nameKey: null,
    admin: false,
    hb: new TokenBucket(1, 1000 / LIMITS.BEAT_GAP, now),
    chat: new TokenBucket(LIMITS.CHAT_BURST, LIMITS.CHAT_PER_SEC, now),
    cmd: new TokenBucket(LIMITS.CMD_BURST, LIMITS.CMD_PER_SEC, now),
    ch: new TokenBucket(CHANNEL_LIMITS.OP_BURST, CHANNEL_LIMITS.OP_PER_SEC, now),
    chunk: new TokenBucket(CHANNEL_LIMITS.CHUNK_BURST, CHANNEL_LIMITS.CHUNK_PER_SEC, now),
  };
}

// Saf oda mantigi. Eylem listesi dondurur; DO bunlari uygular:
//   {to: connId, frame}  -> kare gonder (genel mesaj/kullanici listesi icin 'all' yerine acik connId listesi uretilir)
//   {close: connId, code, reason} -> baglantiyi kapat (once ilgili err/bye kareleri gelir)
export class LobbyRoom {
  constructor(opts = {}) {
    this.now = clockOf(opts.now);
    this.adminPk = isPublicKey(opts.adminPk) ? opts.adminPk : null;
    this.adminFp = null;
    this.ready = this.adminPk
      ? fingerprint(this.adminPk).then(
          (fp) => {
            this.adminFp = fp;
          },
          () => {
            this.adminPk = null;
          }
        )
      : Promise.resolve();
    this.persist = typeof opts.persist === 'function' ? opts.persist : null;
    this.bans = BanList.from(opts.bans);
    this.conns = new Map();       // connId -> rec
    this.byFp = new Map();        // fp -> connId (yalniz dogrulanmis)
    this.byName = new Map();      // nameKey -> fp
    this.presence = new PresenceTable();
    this.history = [];
    this.ipCount = new Map();     // ipKey -> acik baglanti sayisi
    this.ipAttempts = new Map();  // ipKey -> [zaman]
    this.nonces = new ReplayGuard();
    this.channels = new ChannelBook({
      now: this.now,
      saved: opts.channels,
      persist: (json) => this._write(opts.persistChannels, json),
      conn: (fp) => this.conns.get(this.byFp.get(fp)) || null,
      nameOwner: (name) => this.byName.get(nameKey(name)),
      validName, nameKey, cleanText, isFingerprint, Bucket: TokenBucket,
    });
    this.dirty = false;
    this.lastUsersAt = -Infinity;
    this.lastSweep = this.now();
  }

  // ---- baglanti yasam dongusu ----

  async join(connId, meta = {}) {
    await this.ready;
    if (this.conns.has(connId)) return [];
    const t = this.now();
    const ipHash = isIpHash(meta && meta.ipHash) ? meta.ipHash : null;
    const ipKey = ipHash || '?';
    const att = (this.ipAttempts.get(ipKey) || []).filter((x) => t - x < 60000);
    att.push(t);
    this.ipAttempts.set(ipKey, att);
    if (ipHash !== null && this.bans.hasIp(ipHash)) return this._refuse(connId, 'banned');
    if (att.length > LIMITS.IP_ATTEMPTS_PER_MIN) return this._refuse(connId, 'rate');
    if ((this.ipCount.get(ipKey) || 0) >= LIMITS.MAX_CONNS_PER_IP) return this._refuse(connId, 'rate');
    if (this.conns.size >= LIMITS.MAX_CONNS) return this._refuse(connId, 'full');
    this.conns.set(connId, newRec(connId, ipKey, ipHash, t, this.now));
    this.ipCount.set(ipKey, (this.ipCount.get(ipKey) || 0) + 1);
    return [];
  }

  async onFrame(connId, raw) {
    const acts = await this._frame(connId, raw);
    return acts.concat(this.channels.flush());
  }

  async _frame(connId, raw) {
    try {
      await this.ready;
      const rec = this.conns.get(connId);
      if (!rec) return [];
      if (typeof raw !== 'string') return this._bad(rec, 'format', 'Metin kare bekleniyor');
      // Yalniz dogrulanmis baglantinin dosya parcasi buyuk olabilir
      const chunk = rec.authed && raw.startsWith('{"t":"chf",');
      if (enc.encode(raw).byteLength > (chunk ? CHANNEL_LIMITS.CHUNK_FRAME : LIMITS.MAX_FRAME)) return this._end(connId, 'size');
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return this._bad(rec, 'format', 'Gecersiz JSON');
      }
      if (!isObj(m) || typeof m.t !== 'string') return this._bad(rec, 'format', 'Kare nesnesinde "t" alani yok');
      switch (m.t) {
        case 'hello':
          return await this._hello(rec, m);
        case 'beat':
          return await this._beat(rec, m);
        case 'chat':
          return await this._chat(rec, m);
        case 'cmd':
          return await this._cmd(rec, m);
        case 'ch':
          return await this._channel(rec, m);
        case 'chf':
          return rec.authed ? this.channels.relayChunk(rec, m) : this._bad(rec, 'format', 'Once hello gerekli');
        case 'bye':
          this._drop(connId);
          return [{ close: connId, code: CLOSE.NORMAL, reason: 'bye' }];
        default:
          return this._bad(rec, 'format', 'Bilinmeyen kare');
      }
    } catch {
      // Beklenmeyen hata: baglantiyi kapat, sunucuyu dusurme, bilgi sizdirma.
      try {
        return this._end(connId, 'format');
      } catch {
        return [];
      }
    }
  }

  onClose(connId) {
    if (!this.conns.has(connId)) return [];
    this._drop(connId);
    return this._usersActs(this.now()).concat(this.channels.flush());
  }

  // Zamanlayici: el sikisma zaman asimi, listeden dusenler, sayac temizligi, kullanici listesi toplu gonderimi.
  tick(now = this.now()) {
    const acts = [];
    for (const rec of [...this.conns.values()]) {
      if (!rec.authed && !rec.pending && now - rec.joinedAt > LIMITS.HELLO_TIMEOUT) {
        acts.push(...this._end(rec.id, 'timeout'));
      }
    }
    if (now - this.lastSweep >= LIMITS.SWEEP_EVERY) {
      this.lastSweep = now;
      for (const fp of this.presence.expire(now, LIMITS.PRESENCE_TTL)) {
        const id = this.byFp.get(fp);
        if (id !== undefined) acts.push(...this._end(id, 'timeout'));
        else this.presence.remove(fp);
      }
      this.nonces.prune(now);
      this.channels.sweep(now);
      for (const [k, arr] of this.ipAttempts) {
        const left = arr.filter((x) => now - x < 60000);
        if (left.length) this.ipAttempts.set(k, left);
        else this.ipAttempts.delete(k);
      }
    }
    acts.push(...this._usersActs(now), ...this.channels.flush());
    return acts;
  }

  // ---- disari acik okuma (HTTP /lobi/list ve kendi kendine kontrol) ----

  users() {
    return this.presence.list();
  }

  // Ic durum; IP ya da ham anahtar icermez.
  snapshot() {
    return { conns: this.conns.size, users: this.users(), history: this.history.slice() };
  }

  // ---- isleyiciler ----

  async _hello(rec, m) {
    if (rec.authed || rec.pending) return this._bad(rec, 'format', 'Zaten baglandi');
    if (!validName(m.name)) return this._bad(rec, 'name', 'Ad gecersiz');
    if (!validStatus(m.status)) return this._bad(rec, 'format', 'Durum gecersiz');
    const room = this._roomOf(m);
    if (room === undefined) return this._bad(rec, 'format', 'Oda adresi gecersiz');
    if (!rec.hb.take()) return this._rate(rec, rec.hb.retryMs());
    const yuk = yukPresence(m.name, m.status, room);
    rec.pending = true;
    const v = await verifyFrame(m, () => yuk, { now: this.now });
    rec.pending = false;
    if (this.conns.get(rec.id) !== rec) return [];
    if (!v.ok) return this._bad(rec, v.code);
    const fp = v.fp;
    if (this.bans.hasKey(fp) || (rec.ipHash !== null && this.bans.hasIp(rec.ipHash))) return this._end(rec.id, 'banned');
    if (!this.nonces.check(fp, m.nonce, this.now())) return this._bad(rec, 'replay');
    const nk = nameKey(m.name);
    const owner = this.byName.get(nk);
    if (owner !== undefined && owner !== fp) return this._end(rec.id, 'name');
    const acts = [];
    const prevId = this.byFp.get(fp);
    if (prevId !== undefined && prevId !== rec.id) acts.push(...this._end(prevId, 'replaced'));
    const t = this.now();
    const admin = this.adminFp !== null && fp === this.adminFp;
    rec.authed = true;
    rec.fp = fp;
    rec.pk = v.pk;
    rec.name = m.name;
    rec.nameKey = nk;
    rec.admin = admin;
    this.byFp.set(fp, rec.id);
    this.byName.set(nk, fp);
    this.presence.upsert(fp, { name: m.name, status: m.status, room, admin }, t);
    this.dirty = true;
    this._good(rec);
    acts.push({
      to: rec.id,
      frame: { t: 'welcome', you: { fp, admin }, users: this.users(), history: this.history.slice(), now: t, channels: this.channels.idsOf(fp) },
    });
    acts.push(...this.channels.online(fp));
    acts.push(...this._usersActs(t));
    return acts;
  }

  async _beat(rec, m) {
    if (!rec.authed) return this._bad(rec, 'format', 'Once hello gerekli');
    if (m.name !== rec.name || !validStatus(m.status)) return this._bad(rec, 'format', 'Kare gecersiz');
    const room = this._roomOf(m);
    if (room === undefined) return this._bad(rec, 'format', 'Oda adresi gecersiz');
    if (!rec.hb.take()) return this._rate(rec, rec.hb.retryMs());
    const yuk = yukPresence(m.name, m.status, room);
    const v = await verifyFrame(m, () => yuk, { now: this.now, pk: rec.pk });
    if (this.conns.get(rec.id) !== rec || !rec.authed) return [];
    if (!v.ok) return this._bad(rec, v.code);
    if (v.fp !== rec.fp) return this._bad(rec, 'sig');
    const t = this.now();
    if (!this.nonces.check(rec.fp, m.nonce, t)) return this._bad(rec, 'replay');
    if (this.presence.upsert(rec.fp, { name: rec.name, status: m.status, room, admin: rec.admin }, t)) this.dirty = true;
    this._good(rec);
    return this._usersActs(t);
  }

  async _chat(rec, m) {
    if (!rec.authed) return this._bad(rec, 'format', 'Once hello gerekli');
    if (typeof m.text !== 'string') return this._bad(rec, 'format', 'Mesaj metin olmali');
    if (charLen(m.text) > LIMITS.MAX_TEXT) return this._bad(rec, 'size', 'Mesaj en fazla 500 karakter');
    const text = cleanText(m.text);
    if (text === null) return this._bad(rec, 'format', 'Mesaj bos olamaz');
    if (!rec.chat.take()) return this._rate(rec, rec.chat.retryMs());
    const v = await verifyFrame(m, () => yukChat(m.text), { now: this.now, pk: rec.pk });
    if (this.conns.get(rec.id) !== rec || !rec.authed) return [];
    if (!v.ok) return this._bad(rec, v.code);
    const t = this.now();
    if (!this.nonces.check(rec.fp, m.nonce, t)) return this._bad(rec, 'replay');
    const frame = { t: 'chat', from: { fp: rec.fp, name: rec.name }, text, ts: t };
    this.history.push(frame);
    if (this.history.length > LIMITS.HISTORY_MAX) this.history.splice(0, this.history.length - LIMITS.HISTORY_MAX);
    this._good(rec);
    return this._all(frame);
  }

  // Ozel kanal istegi (channel-core.js)
  async _channel(rec, m) {
    if (!rec.authed) return this._bad(rec, 'format', 'Once hello gerekli');
    const yuk = ChannelBook.payload(m);
    if (yuk === null) return this._bad(rec, 'format', 'Kanal istegi gecersiz');
    const v = await verifyFrame(m, () => yuk, { now: this.now, pk: rec.pk });
    if (this.conns.get(rec.id) !== rec || !rec.authed) return [];
    if (!v.ok) return this._bad(rec, v.code);
    if (!this.nonces.check(rec.fp, m.nonce, this.now())) return this._bad(rec, 'replay');
    this._good(rec);
    return this.channels.run(rec, m);
  }

  async _cmd(rec, m) {
    if (!rec.authed) return this._bad(rec, 'format', 'Once hello gerekli');
    // Yonetim kapali (ADMIN_PK yok) ya da yonetici degil: komut reddedilir.
    if (this.adminFp === null || rec.fp !== this.adminFp) return [{ to: rec.id, frame: errFrame('denied') }];
    const list = m.cmd === 'banlist';
    if (!list && m.cmd !== 'kick' && m.cmd !== 'ban' && m.cmd !== 'unban') return this._bad(rec, 'format', 'Komut gecersiz');
    if (!list) {
      if (!isFingerprint(m.target)) return this._bad(rec, 'format', 'Hedef gecersiz');
      if (m.target === this.adminFp) return [{ to: rec.id, frame: errFrame('denied') }];
    }
    if (!rec.cmd.take()) return this._rate(rec, rec.cmd.retryMs());
    // banlist hedefsizdir: imzalanan yuk 'banlist|-'.
    const yuk = list ? yukCmd('banlist', '-') : yukCmd(m.cmd, m.target);
    const v = await verifyFrame(m, () => yuk, { now: this.now, pk: rec.pk });
    if (this.conns.get(rec.id) !== rec || !rec.authed) return [];
    if (!v.ok) return this._bad(rec, v.code);
    if (v.fp !== this.adminFp) return [{ to: rec.id, frame: errFrame('denied') }];
    const t = this.now();
    if (!this.nonces.check(rec.fp, m.nonce, t)) return this._bad(rec, 'replay');
    if (list) {
      this._good(rec);
      return [{ to: rec.id, frame: this._banlistFrame() }];
    }
    return this._command(rec, m.cmd, m.target, t);
  }

  _command(rec, cmd, target, t) {
    const acts = [];
    const vid = this.byFp.get(target);
    const victim = vid !== undefined ? this.conns.get(vid) : undefined;
    if (cmd === 'unban') {
      this.bans.remove(target);
      this._persist();
    } else {
      if (cmd === 'ban') {
        // Ad: kurban cevrimiciyse adi; degilse null (onceki ad korunur).
        this.bans.addKey(target, victim ? victim.ipHash : null, {
          name: victim ? victim.name : null,
          ts: t,
        });
        this._persist();
      }
      if (victim) acts.push(...this._end(vid, cmd === 'ban' ? 'banned' : 'kicked'));
    }
    this._good(rec);
    // Guncel engel listesi yalniz komutu veren yoneticiye (ban ve unban sonrasi).
    if (cmd === 'ban' || cmd === 'unban') acts.push({ to: rec.id, frame: this._banlistFrame() });
    acts.push(...this._usersActs(t));
    return acts;
  }

  // Yonetici icin engel listesi karesi (en cok BANLIST_FRAME_MAX oge; istemci ayni siniri dogrular).
  _banlistFrame() {
    const items = this.bans.list().slice(0, LIMITS.BANLIST_FRAME_MAX).map((x) => ({ fp: x.fp, name: x.name, ts: x.ts }));
    return { t: 'banlist', items };
  }

  // ---- yardimcilar ----

  _roomOf(m) {
    if (m.room === undefined || m.room === null) return null;
    return validRoom(m.room) ? m.room : undefined;
  }

  _alive(rec) {
    return this.conns.get(rec.id) === rec;
  }

  _good(rec) {
    rec.invalid = 0;
  }

  _bad(rec, code, msg) {
    const acts = [{ to: rec.id, frame: errFrame(code, undefined, msg) }];
    if (INVALID.has(code)) {
      rec.invalid += 1;
      if (rec.invalid >= LIMITS.INVALID_MAX) {
        this._drop(rec.id);
        acts.push({ close: rec.id, code: CLOSE.POLICY, reason: 'invalid' });
      }
    }
    return acts;
  }

  _rate(rec, retryMs) {
    return [{ to: rec.id, frame: errFrame('rate', retryMs) }];
  }

  // Baglantiyi reddet: err + bye + kapat. Kayitli degilse yalniz kapanis.
  _end(connId, reason) {
    const acts = [];
    if (ERR_CODES.has(reason)) acts.push({ to: connId, frame: errFrame(reason) });
    acts.push({ to: connId, frame: { t: 'bye', reason } });
    const code = reason === 'banned' ? CLOSE.BANNED
      : reason === 'kicked' ? CLOSE.KICKED
      : reason === 'full' ? CLOSE.FULL
      : reason === 'rate' ? CLOSE.RATE
      : reason === 'size' ? CLOSE.SIZE
      : CLOSE.NORMAL;
    this._drop(connId);
    acts.push({ close: connId, code, reason });
    return acts;
  }

  _refuse(connId, code) {
    return [
      { to: connId, frame: errFrame(code) },
      { close: connId, code: code === 'banned' ? CLOSE.BANNED : code === 'full' ? CLOSE.FULL : CLOSE.RATE, reason: code },
    ];
  }

  _drop(connId) {
    const rec = this.conns.get(connId);
    if (!rec) return;
    this.conns.delete(connId);
    const left = (this.ipCount.get(rec.ipKey) || 1) - 1;
    if (left > 0) this.ipCount.set(rec.ipKey, left);
    else this.ipCount.delete(rec.ipKey);
    if (rec.authed && this.byFp.get(rec.fp) === connId) {
      this.byFp.delete(rec.fp);
      if (this.byName.get(rec.nameKey) === rec.fp) this.byName.delete(rec.nameKey);
      this.presence.remove(rec.fp);
      this.channels.offline(rec.fp);
      this.dirty = true;
    }
  }

  _all(frame) {
    const out = [];
    for (const rec of this.conns.values()) {
      if (rec.authed) out.push({ to: rec.id, frame });
    }
    return out;
  }

  _usersActs(t) {
    if (!this.dirty || t - this.lastUsersAt < LIMITS.USERS_MIN_GAP) return [];
    this.dirty = false;
    this.lastUsersAt = t;
    return this._all({ t: 'users', users: this.users() });
  }

  _persist() {
    this._write(this.persist, JSON.stringify(this.bans.toJSON()));
  }

  _write(persist, json) {
    if (typeof persist !== 'function') return;
    try {
      const r = persist(json);
      if (r && typeof r.catch === 'function') r.catch(() => {});
    } catch {
      /* kalici yazim hatasi: bellekteki kayit yine gecerli */
    }
  }
}
