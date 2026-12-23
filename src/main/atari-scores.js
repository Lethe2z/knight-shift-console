'use strict';
// Atari skor istemcisi (ana surec).
// Yerel en iyi skor HER ZAMAN userData/atari.json'a yazilir. Ag YALNIZ su uc kosulun hepsi saglanirsa kullanilir:
//   riza === true, lobi adresi var (https ya da localhost), presence !== 'offline'.
// Bunlardan biri yoksa fetch HIC cagrilmaz. Ozel anahtar disari cikmaz; imza chat-identity.sign ile atilir.
// Hicbir metot throw etmez: her sonuc {ok, ...} doner.

const { tr } = require('../shared/i18n');
const crypto = require('crypto');
const path = require('path');
const { readJson, writeJsonAtomic } = require('./json-store');
const { sign } = require('./chat/chat-identity');

const FILE = 'atari.json';
const SCORE_MAX = 10000000;
const DUR_MIN = 5;
const DUR_MAX = 7200;
const TIMEOUT_MS = 10000;
// lobby-server/lobby-core.js validName ile ayni kural (ESM oldugu icin burada yinelenir; test ile esitligi kanitlanir).
const NAME_RE = /^[\p{L}\p{N}_.\-]{2,20}$/u;

function validName(s) {
  return typeof s === 'string' && s === s.normalize('NFC') && NAME_RE.test(s);
}

function isScore(x) {
  return Number.isSafeInteger(x) && x >= 0 && x <= SCORE_MAX;
}

function isDur(x) {
  return Number.isSafeInteger(x) && x >= DUR_MIN && x <= DUR_MAX;
}

// Lobi adresi -> HTTP tabani. wss->https, ws->http (yalniz localhost). Yol/sorgu/kimlik kabul edilmez.
function toHttpBase(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password || u.search || u.hash) return null;
  if (u.pathname !== '/' && u.pathname !== '') return null;
  let proto;
  if (u.protocol === 'wss:' || u.protocol === 'https:') proto = 'https:';
  else if ((u.protocol === 'ws:' || u.protocol === 'http:') && u.hostname === 'localhost') proto = 'http:';
  else return null;
  return `${proto}//${u.host}`;
}

function sanitize(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    v: 1,
    best: isScore(o.best) ? o.best : 0,
    consent: o.consent === true || o.consent === false ? o.consent : null,
    name: validName(o.name) ? o.name : '',
  };
}

// Zaman asimli istek. fetchImpl sinyali yok sayarsa bile yaris (race) ile sure kesilir.
async function withTimeout(fetchImpl, url, init, ms) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  const timeout = new Promise((_, rej) => {
    timer = setTimeout(() => {
      if (ctl) ctl.abort();
      rej(new Error('timeout'));
    }, ms);
  });
  try {
    const run = (async () => {
      const res = await fetchImpl(url, ctl ? Object.assign({}, init, { signal: ctl.signal }) : init);
      let body = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      return { status: res.status, ok: res.ok === true, body };
    })();
    run.catch(() => {});
    return await Promise.race([run, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// Sunucu liste yanitini sikica dogrular; bozuksa null.
function parseList(b) {
  if (!b || typeof b !== 'object' || !Array.isArray(b.items)) return null;
  const items = [];
  for (const it of b.items) {
    if (
      !it || typeof it !== 'object' ||
      !Number.isSafeInteger(it.rank) || it.rank < 1 ||
      typeof it.name !== 'string' ||
      typeof it.fp8 !== 'string' ||
      !isScore(it.score) ||
      !Number.isSafeInteger(it.ts) || it.ts < 0
    ) {
      return null;
    }
    items.push({ rank: it.rank, name: it.name, fp8: it.fp8, score: it.score, ts: it.ts });
  }
  let me = null;
  if (b.me && typeof b.me === 'object') {
    if (!Number.isSafeInteger(b.me.rank) || b.me.rank < 1 || !isScore(b.me.score)) return null;
    me = { rank: b.me.rank, score: b.me.score };
  }
  const total = Number.isSafeInteger(b.total) && b.total >= 0 ? b.total : items.length;
  return { items, me, total };
}

// opts: {dir, store, identityLoader, getLobiUrl, getPresence, fetchImpl, now, rng, timeoutMs}
function createAtariData(opts = {}) {
  const dir = opts.dir;
  if (typeof dir !== 'string' || dir.length === 0) throw new TypeError(tr('Atari veri klasoru gerekli'));
  const store = opts.store || { read: readJson, write: writeJsonAtomic };
  const file = path.join(dir, FILE);
  const identityLoader = typeof opts.identityLoader === 'function'
    ? opts.identityLoader
    : (d) => require('./chat/lobby-main').defaultIdentityLoader(d, store);
  const getLobiUrl = typeof opts.getLobiUrl === 'function' ? opts.getLobiUrl : () => '';
  const getPresence = typeof opts.getPresence === 'function' ? opts.getPresence : () => null;
  const fetchImpl = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : globalThis.fetch;
  const now = typeof opts.now === 'function' ? opts.now : Date.now;
  const rng = typeof opts.rng === 'function' ? opts.rng : (n) => crypto.randomBytes(n);
  const timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : TIMEOUT_MS;

  let state;
  try {
    state = sanitize(store.read(file, null));
  } catch {
    state = sanitize(null);
  }

  function save() {
    try {
      store.write(file, state);
      return true;
    } catch {
      return false;
    }
  }

  function safeCall(fn, fallback) {
    try {
      return fn();
    } catch {
      return fallback;
    }
  }

  function lobiBase() {
    return toHttpBase(safeCall(getLobiUrl, ''));
  }

  // Ag izni (riza HARIC): adres var ve cevrimdisi degil.
  function networkAllowed() {
    return lobiBase() !== null && safeCall(getPresence, null) !== 'offline';
  }

  function identityOf() {
    const id = safeCall(() => identityLoader(dir), null);
    return id && id.ok === true ? id : null;
  }

  function get() {
    return {
      ok: true,
      best: state.best,
      consent: state.consent,
      name: state.name,
      configured: lobiBase() !== null,
      networkAllowed: networkAllowed(),
    };
  }

  function setConsent(b) {
    if (b !== true && b !== false) return { ok: false, error: 'input' };
    state.consent = b;
    if (!save()) return { ok: false, error: 'write', consent: b };
    return { ok: true, consent: b };
  }

  // Bos ad: adi temizler. Aksi halde 2..20 karakter (validName).
  function setName(s) {
    if (s !== '' && !validName(s)) return { ok: false, error: 'name' };
    state.name = s;
    if (!save()) return { ok: false, error: 'write', name: s };
    return { ok: true, name: s };
  }

  // Yerel en iyi skor: riza ve ag fark etmez.
  function recordLocal(score) {
    if (!isScore(score)) return { ok: false, error: 'input' };
    const isNewBest = score > state.best;
    if (isNewBest) {
      state.best = score;
      if (!save()) return { ok: false, error: 'write', best: state.best, isNewBest };
    }
    return { ok: true, best: state.best, isNewBest };
  }

  async function submit(input) {
    try {
      const inp = input && typeof input === 'object' ? input : {};
      if (!isScore(inp.score) || !isDur(inp.dur)) return { ok: false, error: 'input' };
      recordLocal(inp.score);
      if (state.consent !== true) return { ok: true, sent: false, reason: 'consent' };
      const base = lobiBase();
      if (base === null) return { ok: true, sent: false, reason: 'unconfigured' };
      if (safeCall(getPresence, null) === 'offline') return { ok: true, sent: false, reason: 'offline' };
      if (state.name === '') return { ok: true, sent: false, reason: 'name' };
      const id = identityOf();
      if (!id) return { ok: true, sent: false, reason: 'noidentity' };
      const ts = now();
      const nonce = Buffer.from(rng(24)).toString('base64url');
      const message = `dc-lobi-v1|score|${id.fp}|${ts}|${nonce}|${state.name}|${inp.score}|${inp.dur}`;
      const sig = sign(id.privateJwk, message);
      const body = {
        t: 'score',
        pk: id.publicKey,
        name: state.name,
        score: inp.score,
        dur: inp.dur,
        ts,
        nonce,
        sig,
      };
      const r = await httpSafe(() => withTimeout(fetchImpl, `${base}/lobi/score`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }, timeoutMs));
      if (r.ok && r.body && r.body.ok === true && Number.isSafeInteger(r.body.rank) && isScore(r.body.best)) {
        return { ok: true, sent: true, rank: r.body.rank, best: r.body.best };
      }
      return { ok: false, error: errorOf(r) };
    } catch {
      return { ok: false, error: 'failed' };
    }
  }

  // fetch yoksa ya da hata firlatirsa {ok:false, error} doner.
  async function httpSafe(fn) {
    if (typeof fetchImpl !== 'function') return { ok: false, status: 0, body: null, error: 'nofetch' };
    try {
      return await fn();
    } catch (e) {
      return { ok: false, status: 0, body: null, error: e && e.message === 'timeout' ? 'timeout' : 'network' };
    }
  }

  function errorOf(r) {
    if (r.error) return r.error;
    if (r.body && typeof r.body.code === 'string') return r.body.code;
    return 'http';
  }

  function localList() {
    const items = state.best > 0 ? [{ rank: 1, name: tr('Sen'), fp8: '', score: state.best, ts: null }] : [];
    return {
      ok: true,
      source: 'local',
      items,
      me: items.length ? { rank: 1, score: state.best } : null,
      total: items.length,
    };
  }

  async function list() {
    try {
      if (state.consent === true && networkAllowed()) {
        const base = lobiBase();
        const id = identityOf();
        const url = id ? `${base}/lobi/scores?fp=${encodeURIComponent(id.publicKey)}` : `${base}/lobi/scores`;
        const r = await httpSafe(() => withTimeout(fetchImpl, url, { method: 'GET' }, timeoutMs));
        const v = r.ok && r.status === 200 ? parseList(r.body) : null;
        if (v) return { ok: true, source: 'remote', ...v };
      }
    } catch {
      /* uzak hata: yerel listeye dus */
    }
    return localList();
  }

  return { get, setConsent, setName, recordLocal, submit, list };
}

module.exports = { createAtariData, validName, toHttpBase, parseList, SCORE_MAX, DUR_MIN, DUR_MAX, TIMEOUT_MS };
