// Lobi skor tablosu cekirdegi: SAF (ag, Durable Object, saat ve rastgelelik disaridan gelir).
// Yalniz WebCrypto (crypto.subtle), TextEncoder, atob/btoa
// ve lobby-core.js kullanir: Node 20+ ve Cloudflare Workers'ta ayni kod.
// Sunucu tarafi sabitleri bilerek bagimsiz tutulur (istemci atari-game-utils.js ile paylasilmaz).
// Ad, anahtar ya da IP ASLA loglanmaz.
import { LIMITS, validName, isPublicKey, isSignature, isNonce, isFingerprint, fingerprint } from './lobby-core.js';

export const SCORE_MAX = 10000000;
export const DUR_MIN = 5;             // saniye
export const DUR_MAX = 7200;          // saniye
export const MAX_SCORE_PER_SEC = 60;  // makullak: score <= dur * 60 + 600
export const SCORE_BASE = 600;
export const BODY_MAX = 1024;         // bayt; istek govdesi siniri
export const TABLE_MAX = 5000;        // tablodaki en cok kayit (en dusuk skor atilir)
export const TOP_N = 50;              // herkese acik liste boyu
export const KEY_GAP_MS = 10000;      // anahtar basina iki gonderim arasi
export const KEY_HOURLY = 30;         // anahtar basina saatlik gonderim
export const IP_HOURLY = 60;          // IP karmasi basina saatlik gonderim
const HOUR_MS = 3600000;
const PRUNE_EVERY = 60000;            // limiter sayaclarini temizleme araligi
const TRACK_MAX = 20000;              // limiter'da izlenen en cok anahtar/IP (bellek siniri)

// Hata kodu -> HTTP durumu (worker bu tabloyu kullanir).
export const SCORE_STATUS = Object.freeze({
  format: 400,
  name: 400,
  range: 400,
  ts: 400,
  replay: 400,
  sig: 403,
  denied: 403,
  rate: 429,
  size: 413,
  storage: 500,
});

export function statusOf(code) {
  return SCORE_STATUS[code] || 400;
}

const enc = new TextEncoder();
const SCORE_KEYS = ['t', 'pk', 'name', 'score', 'dur', 'ts', 'nonce', 'sig'];
const DELETE_KEYS = ['t', 'pk', 'target', 'ts', 'nonce', 'sig'];

function isObj(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function nowOf(x) {
  if (typeof x === 'function') return x();
  return typeof x === 'number' ? x : Date.now();
}

// Tam anahtar kumesi: fazla ya da eksik alan reddedilir.
function exactKeys(o, keys) {
  const ks = Object.keys(o);
  return ks.length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(o, k));
}

function b64uToBytes(s) {
  const pad = (4 - (s.length % 4)) % 4;
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function ed25519Verify(pkB64, sigB64, message) {
  try {
    const subtle = globalThis.crypto.subtle;
    const key = await subtle.importKey('raw', b64uToBytes(pkB64), { name: 'Ed25519' }, false, ['verify']);
    const ok = await subtle.verify({ name: 'Ed25519' }, key, b64uToBytes(sigB64), enc.encode(message));
    return ok === true;
  } catch {
    return false;
  }
}

// Imzalama dizgesi: skor gonderimi.
export function scoreMessage(fp, ts, nonce, name, score, dur) {
  return `dc-lobi-v1|score|${fp}|${ts}|${nonce}|${name}|${score}|${dur}`;
}

// Imzalama dizgesi: skor silme (yalniz yonetici).
export function deleteMessage(adminFp, ts, nonce, targetFp) {
  return `dc-lobi-v1|sdel|${adminFp}|${ts}|${nonce}|${targetFp}`;
}

// Skor govdesini dogrular. Bozuk girdide asla throw etmez.
// Donus: {ok:true, fp, pk, name, score, dur, ts, nonce} | {ok:false, code}
// Kodlar: format | name | range | ts | sig
export async function verifyScoreBody(body, opts = {}) {
  const fail = (code) => ({ ok: false, code });
  try {
    if (!isObj(body) || body.t !== 'score' || !exactKeys(body, SCORE_KEYS)) return fail('format');
    const { pk, name, score, dur, ts, nonce, sig } = body;
    if (!isPublicKey(pk) || !isNonce(nonce) || !isSignature(sig)) return fail('format');
    if (!Number.isSafeInteger(ts) || ts <= 0) return fail('format');
    if (!Number.isSafeInteger(score) || !Number.isSafeInteger(dur)) return fail('format');
    if (!validName(name)) return fail('name');
    if (score < 0 || score > SCORE_MAX) return fail('range');
    if (dur < DUR_MIN || dur > DUR_MAX) return fail('range');
    if (score > dur * MAX_SCORE_PER_SEC + SCORE_BASE) return fail('range');
    if (Math.abs(nowOf(opts.now) - ts) > LIMITS.TS_WINDOW) return fail('ts');
    const fp = await fingerprint(pk);
    if (!(await ed25519Verify(pk, sig, scoreMessage(fp, ts, nonce, name, score, dur)))) return fail('sig');
    return { ok: true, fp, pk, name, score, dur, ts, nonce };
  } catch {
    return fail('format');
  }
}

// Skor silme govdesini dogrular: imzalayan, adminPk'nin anahtari olmali.
// Donus: {ok:true, fp, target, ts, nonce} | {ok:false, code}; kodlar: format | ts | denied | sig
export async function verifyDeleteBody(body, opts = {}) {
  const fail = (code) => ({ ok: false, code });
  try {
    if (!isObj(body) || body.t !== 'sdel' || !exactKeys(body, DELETE_KEYS)) return fail('format');
    const { pk, target, ts, nonce, sig } = body;
    if (!isPublicKey(pk) || !isFingerprint(target) || !isNonce(nonce) || !isSignature(sig)) return fail('format');
    if (!Number.isSafeInteger(ts) || ts <= 0) return fail('format');
    if (Math.abs(nowOf(opts.now) - ts) > LIMITS.TS_WINDOW) return fail('ts');
    const fp = await fingerprint(pk);
    if (!isPublicKey(opts.adminPk)) return fail('denied');
    const adminFp = await fingerprint(opts.adminPk);
    if (fp !== adminFp) return fail('denied');
    if (!(await ed25519Verify(pk, sig, deleteMessage(fp, ts, nonce, target)))) return fail('sig');
    return { ok: true, fp, target, ts, nonce };
  } catch {
    return fail('format');
  }
}

function validEntry(e) {
  return (
    isObj(e) &&
    isFingerprint(e.fp) &&
    validName(e.name) &&
    Number.isSafeInteger(e.score) && e.score >= 0 && e.score <= SCORE_MAX &&
    Number.isSafeInteger(e.ts) && e.ts >= 0
  );
}

// Sirali: skor azalan; esitlikte erken ts once; son olarak parmak izi (deterministik).
function cmpEntries(a, b) {
  if (a.score !== b.score) return b.score - a.score;
  if (a.ts !== b.ts) return a.ts - b.ts;
  return a.fp < b.fp ? -1 : a.fp > b.fp ? 1 : 0;
}

// Skor tablosu: anahtar (parmak izi) basina YALNIZ en yuksek skor.
export class ScoreBoard {
  constructor() {
    this.map = new Map(); // fp -> {name, score, ts}
    this.ord = null;      // siralanmis onbellek; degisimde sifirlanir
  }

  total() {
    return this.map.size;
  }

  get(fp) {
    const e = this.map.get(fp);
    return e ? { fp, name: e.name, score: e.score, ts: e.ts } : null;
  }

  // entry: {fp, name, score, ts}. Daha dusuk/esit skor kaydi degistirmez; daha yuksek skor ad ve ts'yi gunceller.
  // Donus: {ok:true, changed, kept} | {ok:false, code:'format'}
  submit(entry) {
    if (!validEntry(entry)) return { ok: false, code: 'format' };
    const prev = this.map.get(entry.fp);
    if (prev && entry.score <= prev.score) return { ok: true, changed: false, kept: true };
    this.map.set(entry.fp, { name: entry.name, score: entry.score, ts: entry.ts });
    this.ord = null;
    let changed = true;
    if (this.map.size > TABLE_MAX) {
      const victim = this._worst();
      this.map.delete(victim);
      if (victim === entry.fp) changed = false;
    }
    return { ok: true, changed, kept: this.map.has(entry.fp) };
  }

  // En dusuk skor; esitlikte en gec ts (ve parmak izi) atilir.
  _worst() {
    let worst = null;
    for (const [fp, e] of this.map) {
      const w = { fp, score: e.score, ts: e.ts };
      if (worst === null || cmpEntries(w, worst) > 0) worst = w;
    }
    return worst.fp;
  }

  _order() {
    if (this.ord === null) {
      this.ord = [...this.map].map(([fp, e]) => ({ fp, name: e.name, score: e.score, ts: e.ts })).sort(cmpEntries);
    }
    return this.ord;
  }

  // Ilk n kayit, rank (1'den) ile.
  top(n) {
    return this._order().slice(0, Math.max(0, n)).map((e, i) => ({ rank: i + 1, fp: e.fp, name: e.name, score: e.score, ts: e.ts }));
  }

  rankOf(fp) {
    if (!this.map.has(fp)) return null;
    const i = this._order().findIndex((e) => e.fp === fp);
    return i < 0 ? null : i + 1;
  }

  remove(fp) {
    const had = this.map.delete(fp);
    if (had) this.ord = null;
    return had;
  }

  // Kalici bicim: {v:1, items:[[fp, name, score, ts], ...]}
  toJSON() {
    return { v: 1, items: [...this.map].map(([fp, e]) => [fp, e.name, e.score, e.ts]) };
  }

  // Metin ya da nesne kabul eder; bozuk kayitlar sessizce atlanir (bozuk veri bos tabloya dusmez).
  static fromJSON(x) {
    const b = new ScoreBoard();
    let o = x;
    if (typeof x === 'string') {
      try {
        o = JSON.parse(x);
      } catch {
        return b;
      }
    }
    if (!isObj(o) || o.v !== 1 || !Array.isArray(o.items)) return b;
    for (const e of o.items.slice(0, TABLE_MAX)) {
      if (!Array.isArray(e)) continue;
      b.submit({ fp: e[0], name: e[1], score: e[2], ts: e[3] });
    }
    return b;
  }
}

// Herkese acik gorunum: ilk TOP_N kayit + (varsa) kendi siran. fp: 16 karakter parmak izi ya da null.
export function publicView(board, fp) {
  const items = board.top(TOP_N).map((e) => ({
    rank: e.rank,
    name: e.name,
    fp8: e.fp.slice(0, 8),
    score: e.score,
    ts: e.ts,
  }));
  let me = null;
  if (isFingerprint(fp)) {
    const rank = board.rankOf(fp);
    if (rank !== null) me = { rank, score: board.get(fp).score };
  }
  return { v: 1, items, me, total: board.total() };
}

// Gecici hiz siniri. Anahtar basina aralik + saatlik sinir; IP karmasi basina saatlik sinir.
// IP ham hali degil, yalniz worker'in tuzlu karmasidir ve yalnizca bellekte tutulur (kalici degil).
export class ScoreLimiter {
  constructor() {
    this.keys = new Map(); // fp -> {hits: [zaman]}
    this.ips = new Map();  // ipHash -> {hits: [zaman]}
    this.lastPrune = -Infinity;
  }

  // Basarida kaydeder ve {ok:true} doner. Basarisizlikta sayac degismez: {ok:false, retryMs}.
  take(fp, ipHash, now) {
    this.prune(now);
    const k = this._gate(this.keys, fp, now, KEY_HOURLY, KEY_GAP_MS);
    if (!k.ok) return k;
    const hasIp = typeof ipHash === 'string' && ipHash.length > 0;
    let ip = null;
    if (hasIp) {
      ip = this._gate(this.ips, ipHash, now, IP_HOURLY, 0);
      if (!ip.ok) return ip;
    }
    k.hits.push(now);
    this._put(this.keys, fp, k.hits);
    if (hasIp) {
      ip.hits.push(now);
      this._put(this.ips, ipHash, ip.hits);
    }
    return { ok: true };
  }

  _gate(map, id, now, hourly, gap) {
    const rec = map.get(id);
    const hits = rec ? rec.hits.filter((t) => now - t < HOUR_MS) : [];
    const last = hits.length ? hits[hits.length - 1] : -Infinity;
    if (gap > 0 && now - last < gap) return { ok: false, retryMs: Math.max(1, gap - (now - last)) };
    if (hits.length >= hourly) return { ok: false, retryMs: Math.max(1, HOUR_MS - (now - hits[0])) };
    return { ok: true, hits };
  }

  _put(map, id, hits) {
    map.delete(id);
    map.set(id, { hits });
    if (map.size > TRACK_MAX) map.delete(map.keys().next().value);
  }

  // Bellek temizligi (en fazla dakikada bir): bir saatten eski hicbir kaydi olmayan girdiler silinir.
  prune(now) {
    if (now - this.lastPrune < PRUNE_EVERY) return;
    this.lastPrune = now;
    for (const map of [this.keys, this.ips]) {
      for (const [id, rec] of map) {
        const hits = rec.hits.filter((t) => now - t < HOUR_MS);
        if (hits.length) rec.hits = hits;
        else map.delete(id);
      }
    }
  }
}
