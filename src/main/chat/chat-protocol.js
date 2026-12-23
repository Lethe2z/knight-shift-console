'use strict';
// Sohbet protokolu: saf dogrulama ve yardimcilar (ag/IO yok).
// Sunucu (chat-server.js) bu modulu kullanir.

const { tr } = require('../../shared/i18n');
const crypto = require('crypto');
const YT = require('../../shared/yt-utils');

const LIMITS = Object.freeze({
  MAX_FRAME: 4096,            // bayt; ws maxPayload ile ayni
  MAX_TEXT: 500,              // karakter (kod noktasi)
  NAME_MIN: 2,
  NAME_MAX: 20,
  AUTH_TIMEOUT: 5000,         // ms; ilk cerceve auth olmali
  MAX_CLIENTS_DEFAULT: 8,
  MAX_CLIENTS_CAP: 20,
  MSG_BURST: 5,               // mesaj kovasi (grup + pm): kapasite 5,
  MSG_PER_SEC: 1,             // saniyede 1 dolar
  FRAME_BURST: 20,            // cerceve kovasi: kapasite 20,
  FRAME_PER_SEC: 10,          // saniyede 10 (asilirsa 4008)
  NUDGE_COOLDOWN: 10000,      // ms; gonderen basina
  MUTE_MAX: 50,               // baglanti basina sessize alinan kisi sayisi
  VIOLATION_MAX: 3,           // key/format ihlali; asilirsa 4008
  IP_FAIL_WINDOW: 10 * 60 * 1000,
  IP_FAIL_MAX: 5,             // 10 dk icinde 5 hata ...
  IP_BLOCK: 5 * 60 * 1000,    // ... 5 dk engel (4029)
  GLOBAL_FAIL_WINDOW: 60 * 1000,
  GLOBAL_FAIL_MAX: 30,        // 60 sn'de 30 hata ...
  GLOBAL_LOCK: 60 * 1000,     // ... 60 sn herkese 'locked'
  HEARTBEAT_MS: 30 * 1000,    // ping/pong ile olu baglanti temizligi
  CF_HEADER_MAX: 64,          // cf-connecting-ip uzunluk ust siniri
  SIG_MAX: 100,               // karakter; Ed25519 imzasi base64url 86 karakter
  FREQ_COOLDOWN: 5000,        // ms; arkadaslik istegi, gonderen basina
  FREQ_PER_TARGET: 10,        // baglanti basina, ayni hedefe en cok istek (oturum)
  FRESP_BURST: 5,             // arkadaslik cevabi kovasi: kapasite 5,
  FRESP_PER_SEC: 1,           // saniyede 1
  BLOCK_MAX: 50,              // baglanti basina engellenen parmak izi sayisi
  VREQ_COOLDOWN: 3000,        // ms; vitrin istegi, gonderen basina (sunucu tarafi)
  VRES_BURST: 3,              // vitrin cevabi kovasi: kapasite 3,
  VRES_PER_SEC: 0.5,          // 2 saniyede 1
  RADIO_BURST: 3,             // radyo komutu kovasi (yalniz oda sahibi): kapasite 3,
  RADIO_PER_SEC: 0.5,         // 2 saniyede 1
  RADIO_MAX_AGE: 10 * 60 * 1000, // ms; imzali radyo komutunun en cok yasi
  PSTAT_BURST: 3,             // durum cercevesi kovasi (gonderen basina): kapasite 3,
  PSTAT_PER_SEC: 0.5,         // 2 saniyede 1 (asilirsa sessizce atilir)
  PSTAT_NAME_MAX: 100,        // karakter; calan parcanin adi
  PSTAT_POS_MAX: 86400,       // saniye; parca konumu
  PSTAT_CUR_MAX: 86400 * 7,   // saniye; oturum suresi (su anki)
  PSTAT_TOT_MAX: 600000,      // dakika; toplam cevrimici sure
});

const RESERVED_NAMES = Object.freeze(['sistem', 'server', 'admin']);

// Ad anahtari: buyuk-kucuk harf duyarsiz karsilastirma icin.
function nameKey(name) {
  return String(name).normalize('NFC').toLowerCase();
}

// Ad kurali: 2..20 karakter; Unicode harf/rakam, '_', '.', '-'. Bosluk/kontrol yok.
function validateName(s) {
  if (typeof s !== 'string') return { ok: false, error: tr('Ad metin olmali') };
  const name = s.normalize('NFC');
  const len = [...name].length;
  if (len < LIMITS.NAME_MIN || len > LIMITS.NAME_MAX) {
    return { ok: false, error: tr`Ad ${LIMITS.NAME_MIN}-${LIMITS.NAME_MAX} karakter olmali` };
  }
  if (!/^[\p{L}\p{N}_.\-]+$/u.test(name)) {
    return { ok: false, error: tr('Adda yalniz harf, rakam, _ . - kullanilabilir') };
  }
  if (RESERVED_NAMES.includes(nameKey(name))) {
    return { ok: false, error: tr('Bu ad ayrilmis') };
  }
  return { ok: true, name };
}

// Metni temizle: CR/LF ve kontrol karakterleri bosluga cevrilir, kirpilir,
// 1..MAX_TEXT karakter olmali.
function cleanText(s) {
  if (typeof s !== 'string') return { ok: false, error: 'type' };
  const t = s
    .replace(/\r\n|[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, ' ')
    .trim();
  const len = [...t].length;
  if (len === 0) return { ok: false, error: 'empty' };
  if (len > LIMITS.MAX_TEXT) return { ok: false, error: 'long' };
  return { ok: true, text: t };
}

// Ham cerceveyi ayristirir. Donus: {ok:true,msg} | {ok:false,code,error}
// code: 'size' (bayt siniri asildi) veya 'format' (gecersiz JSON / yapi).
function parseFrame(raw, maxBytes = LIMITS.MAX_FRAME) {
  let text;
  let bytes;
  if (Buffer.isBuffer(raw)) {
    bytes = raw.length;
    text = raw.toString('utf8');
  } else if (typeof raw === 'string') {
    bytes = Buffer.byteLength(raw, 'utf8');
    text = raw;
  } else {
    return { ok: false, code: 'format', error: tr('Cerceve metin degil') };
  }
  if (bytes > maxBytes) {
    return { ok: false, code: 'size', error: tr('Cerceve cok buyuk') };
  }
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, code: 'format', error: tr('Gecersiz JSON') };
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || typeof obj.t !== 'string') {
    return { ok: false, code: 'format', error: tr('Cerceve nesnesinde "t" alani yok') };
  }
  return { ok: true, msg: obj };
}

// Jeton kovasi. take(): bir jeton harcar, varsa true. retryMs(): sonraki jetona kadar ms.
class TokenBucket {
  constructor(capacity, perSec, now = Date.now) {
    this.cap = capacity;
    this.rate = perSec / 1000; // jeton / ms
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

// Oturum anahtari / sifre icin kriptografik rastgele metin (URL-guvenli, 32 karakter).
function generatePassword() {
  return crypto.randomBytes(24).toString('base64url');
}

// Sabit zamanli karsilastirma: iki tarafin SHA-256 ozeti timingSafeEqual ile.
// Uzunluklar farkli olsa da ozetler ayni boyda oldugu icin sure sabit kalir.
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Ozel ag / yerel adres mi? (ws:// yalniz bunlar icin)
function isPrivateHost(host) {
  let s = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!s) return false;
  if (s === 'localhost' || s.endsWith('.localhost')) return true;
  if (s === '::1') return true;
  if (/^fe80:/.test(s) || /^f[cd][0-9a-f]{2}:/.test(s)) return true; // link-local, ULA
  // IPv4-mapped IPv6: ::ffff:a.b.c.d (URL ayristirici genelde hex bicimine cevirir)
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(s);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    s = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) s = dotted[1];
  const p = s.split('.');
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return false;
  const [a, b] = p.map(Number);
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

// Istemci adresini dogrular ve normalize eder.
// Kurallar: ws:// yalniz ozel ag/loopback icin; uzak icin wss://;
// https://*.trycloudflare.com -> wss://; yol/sorgu/parca/kimlik bilgisi yok.
function normalizeAddress(input) {
  const fail = (error) => ({ ok: false, error });
  if (typeof input !== 'string') return fail(tr('Adres metin olmali'));
  const raw = input.trim();
  if (!raw) return fail(tr('Adres bos'));
  if (/\s/.test(raw)) return fail(tr('Adreste bosluk olamaz'));

  let u;
  try {
    u = new URL(raw);
  } catch {
    return fail(tr('Gecersiz adres'));
  }
  if (u.username || u.password) return fail(tr('Adreste kimlik bilgisi olamaz'));
  if ((u.pathname && u.pathname !== '/') || u.search || u.hash) {
    return fail(tr('Adreste yol, sorgu ya da parca olamaz'));
  }
  const bare = u.hostname.replace(/^\[|\]$/g, '');
  if (!bare) return fail(tr('Sunucu adi yok'));

  const isTunnel = /(^|\.)trycloudflare\.com$/i.test(bare);
  let scheme;
  if (u.protocol === 'wss:') {
    scheme = 'wss:';
  } else if (u.protocol === 'ws:') {
    if (!isPrivateHost(bare)) {
      return fail('ws:// yalniz yerel ya da ozel ag icin; uzak sunucu icin wss:// kullanin');
    }
    scheme = 'ws:';
  } else if (u.protocol === 'https:' && isTunnel) {
    scheme = 'wss:';
  } else {
    return fail(tr('Adres ws:// ya da wss:// ile baslamali'));
  }
  return { ok: true, url: `${scheme}//${u.host}` };
}

// Kimlik alanlari icin dogrulayicilar (ag/IO yok; hata mesaji bilgi sizdirmaz).
const FP_RE = /^[0-9a-f]{16}$/;
const PUB_RE = /^[A-Za-z0-9_-]{43}$/;
const SIG_RE = /^[A-Za-z0-9_-]+$/;

// Parmak izi: 16 kucuk harf hex (sha256 ilk 8 bayt).
function isFingerprint(s) {
  return typeof s === 'string' && FP_RE.test(s);
}

// Ortak anahtar: 32 bayt ham Ed25519, base64url (kanonik bicim, dolgu yok).
function isPublicKey(s) {
  if (typeof s !== 'string' || !PUB_RE.test(s)) return false;
  const b = Buffer.from(s, 'base64url');
  return b.length === 32 && b.toString('base64url') === s;
}

// Imza: base64url metin, en fazla SIG_MAX karakter.
function isSignature(s) {
  return typeof s === 'string' && s.length > 0 && s.length <= LIMITS.SIG_MAX && SIG_RE.test(s);
}

// Zaman damgasi: pozitif guvenli tamsayi (ms epoch). Ust sinir istemci tarafinda.
function isTimestamp(n) {
  return Number.isSafeInteger(n) && n > 0;
}

// Uzak adres loopback mi? (IPv4, IPv4-mapped IPv6, IPv6)
function isLoopbackAddress(addr) {
  const s = String(addr || '').toLowerCase().replace(/^::ffff:/, '');
  return s === '::1' || s === '127.0.0.1' || s.startsWith('127.');
}

// IP anahtari: uzak adres loopback ise (tunel) gecerli cf-connecting-ip basligi;
// degilse uzak adres. Basliga yalniz loopback'ten guvenilir.
function clientKey(remoteAddress, headers) {
  const ra = typeof remoteAddress === 'string' ? remoteAddress : '';
  const h = headers ? headers['cf-connecting-ip'] : undefined;
  const hv = typeof h === 'string' ? h.trim().slice(0, LIMITS.CF_HEADER_MAX) : '';
  if (hv && isLoopbackAddress(ra)) return hv;
  return ra || 'bilinmeyen';
}

// ---- Durum cercevesi (pstat) ----
// Icerik: sess {cur,tot} ve np {id|list, name, pos}. Yerel yol ve URL benzeri ad kabul edilmez.
const fail = (error) => ({ ok: false, error });
const PSTAT_TOP_KEYS = Object.freeze(['t', 'to', 'ts', 'sig', 'sess', 'np', 'k']); // k: oturum anahtari (sunucu denetler)
const PSTAT_IN_KEYS = Object.freeze(['t', 'from', 'fp', 'pub', 'ts', 'sig', 'sess', 'np']);
const PSTAT_NP_KEYS = Object.freeze(['id', 'list', 'name', 'pos']);
const PSTAT_SESS_KEYS = Object.freeze(['cur', 'tot']);
const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CTRL_RE = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/;
// Yerel yol, ters/duz egik cizgili yol ve URL kaliplari. Bunlardan biri varsa ad reddedilir.
const PATH_LIKE_RES = Object.freeze([
  /^\s*(https?|ftp|file|data|javascript):/i,
  /:\/\//,                              // her yerde sema ayraci
  /\\/,                                 // ters egik cizgi (Windows yolu, UNC)
  /(^|[\s"'(\[])[A-Za-z]:\//,           // C:/...
  /(^|[\s"'(\[])\/[^\s\/]+\//,          // /home/... benzeri kok yolu
  /(^|[\s"'(\[])~\//,                   // ~/...
  /(^|\s)www\./i,
]);

// Canonical {sess,np} metni: sabit anahtar sirasi, eksik alan null. Iki yan ayni fonksiyonu kullanir.
// Girdiler once cleanPstatSess/cleanPstatNp ile temizlenmis olmali.
function pstatPayload(sess, np) {
  const s = sess ? { cur: sess.cur, tot: sess.tot } : null;
  const n = np
    ? {
      id: np.id !== undefined ? np.id : null,
      list: np.list !== undefined ? np.list : null,
      name: np.name,
      pos: np.pos !== undefined ? np.pos : null,
    }
    : null;
  return JSON.stringify({ sess: s, np: n });
}

function hasOwnOnly(obj, allowed) {
  return Object.keys(obj).every((k) => allowed.includes(k));
}

// sess: {cur,tot} tamsayilar, sinir icinde; baska alan yok.
function cleanPstatSess(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return fail(tr('Oturum alani gecersiz'));
  if (!hasOwnOnly(s, PSTAT_SESS_KEYS) || !PSTAT_SESS_KEYS.every((k) => Object.prototype.hasOwnProperty.call(s, k))) {
    return fail(tr('Oturum alani gecersiz'));
  }
  if (!Number.isInteger(s.cur) || s.cur < 0 || s.cur > LIMITS.PSTAT_CUR_MAX) return fail(tr('Oturum alani gecersiz'));
  if (!Number.isInteger(s.tot) || s.tot < 0 || s.tot > LIMITS.PSTAT_TOT_MAX) return fail(tr('Oturum alani gecersiz'));
  return { ok: true, sess: { cur: s.cur, tot: s.tot } };
}

// Parca adi: metin, kirpilmis 1..PSTAT_NAME_MAX karakter, kontrol karakteri ve yol/URL kalibi yok.
function cleanPstatName(s) {
  if (typeof s !== 'string') return fail(tr('Parça adı metin olmalı'));
  const t = s.trim();
  const len = [...t].length;
  if (len === 0 || len > LIMITS.PSTAT_NAME_MAX) return fail(tr('Parça adı uzunluğu geçersiz'));
  if (CTRL_RE.test(t)) return fail(tr('Parça adı kontrol karakteri içeremez'));
  if (PATH_LIKE_RES.some((re) => re.test(t))) return fail(tr('Yerel yol ya da bağlantı paylaşılamaz'));
  return { ok: true, name: t };
}

// np: YouTube video kimligi (11) ya da liste kimligi (yt-utils), ad, konum. En az biri id/list.
function cleanPstatNp(n) {
  if (!n || typeof n !== 'object' || Array.isArray(n)) return fail(tr('Parça alanı gecersiz'));
  if (!hasOwnOnly(n, PSTAT_NP_KEYS)) return fail(tr('Parça alanı gecersiz'));
  const out = {};
  if (n.id !== undefined) {
    if (typeof n.id !== 'string' || !YT_ID_RE.test(n.id)) return fail(tr('Parça kimliği geçersiz'));
    out.id = n.id;
  }
  if (n.list !== undefined) {
    if (!YT.isListId(n.list)) return fail(tr('Liste kimliği geçersiz'));
    out.list = n.list;
  }
  if (out.id === undefined && out.list === undefined) return fail(tr('Parça kimliği yok'));
  const nm = cleanPstatName(n.name);
  if (!nm.ok) return nm;
  out.name = nm.name;
  if (n.pos !== undefined) {
    if (!Number.isInteger(n.pos) || n.pos < 0 || n.pos > LIMITS.PSTAT_POS_MAX) return fail(tr('Parça konumu geçersiz'));
    out.pos = n.pos;
  }
  return { ok: true, np: out };
}

// Sess/np icerigi (ikisi de opsiyonel, en az biri zorunlu). {ok, sess, np}
function cleanPstatContent(msg) {
  let sess = null;
  let np = null;
  if (msg.sess !== undefined) {
    const s = cleanPstatSess(msg.sess);
    if (!s.ok) return s;
    sess = s.sess;
  }
  if (msg.np !== undefined) {
    const n = cleanPstatNp(msg.np);
    if (!n.ok) return n;
    np = n.np;
  }
  if (sess === null && np === null) return fail(tr('Durum içeriği boş'));
  return { ok: true, sess, np };
}

// Istemci -> sunucu cercevesi. Donus: {ok, to, ts, sig, sess, np} | {ok:false,error}
function validatePstat(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return fail(tr('Durum çerçevesi gecersiz'));
  if (!hasOwnOnly(msg, PSTAT_TOP_KEYS)) return fail(tr('Durum çerçevesinde fazla alan var'));
  if (Buffer.byteLength(JSON.stringify(msg), 'utf8') > LIMITS.MAX_FRAME) return fail(tr('Durum çerçevesi çok büyük'));
  const nm = validateName(msg.to);
  if (!nm.ok) return fail(nm.error);
  if (!isTimestamp(msg.ts) || !isSignature(msg.sig)) return fail(tr('Durum imzası ya da zamanı geçersiz'));
  const c = cleanPstatContent(msg);
  if (!c.ok) return c;
  return { ok: true, to: nm.name, ts: msg.ts, sig: msg.sig, sess: c.sess, np: c.np };
}

// Sunucu -> alici cercevesi (sunucu from/fp/pub ekler). Donus: {ok, from, fp, pub, ts, sig, sess, np}
function validatePstatIn(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return fail(tr('Durum çerçevesi gecersiz'));
  if (!hasOwnOnly(msg, PSTAT_IN_KEYS)) return fail(tr('Durum çerçevesinde fazla alan var'));
  const nm = validateName(msg.from);
  if (!nm.ok) return fail(nm.error);
  if (!isFingerprint(msg.fp) || !isPublicKey(msg.pub)) return fail(tr('Kimlik geçersiz'));
  if (!isTimestamp(msg.ts) || !isSignature(msg.sig)) return fail(tr('Durum imzası ya da zamanı geçersiz'));
  const c = cleanPstatContent(msg);
  if (!c.ok) return c;
  return { ok: true, from: nm.name, fp: msg.fp, pub: msg.pub, ts: msg.ts, sig: msg.sig, sess: c.sess, np: c.np };
}

// Yalniz np icerigi (radyo/ayar tarafi): sess olmadan dogrular. {ok, np}
function validateNowPlaying(np) {
  const n = cleanPstatNp(np);
  return n.ok ? { ok: true, np: n.np } : n;
}

module.exports = {
  LIMITS,
  RESERVED_NAMES,
  nameKey,
  validateName,
  cleanText,
  parseFrame,
  TokenBucket,
  generatePassword,
  safeEqual,
  normalizeAddress,
  isPrivateHost,
  clientKey,
  isFingerprint,
  isPublicKey,
  isSignature,
  isTimestamp,
  pstatPayload,
  validatePstat,
  validatePstatIn,
  validateNowPlaying,
  cleanPstatSess,
  cleanPstatNp,
};
