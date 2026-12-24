// Ozel kanallar: genel odanin acik baglantisi uzerinden yurur; ayri sunucu ya da tunel gerekmez.
// SAF mantik: ag, saat ve kalici yazim disaridan gelir. Eylem bicimi lobby-core.js ile aynidir.
// Kalici olan yalniz kanal kaydidir (ad, sahip, sifre ozeti, uyeler). Mesajlar RAM'de durur, dosyalar hic tutulmaz.

export const CHANNEL_LIMITS = Object.freeze({
  TOTAL: 500,                 // sunucudaki kanal sayisi
  OWNED: 5,                   // kisi basina sahip olunan
  JOINED: 15,                 // kisi basina uyelik
  MEMBERS: 50,
  HISTORY: 50,                // kanal basina son mesaj (RAM)
  UNUSED_MS: 60 * 86400000,   // bu sure kimse girmezse kanal silinir
  INVITE_TTL: 60 * 60000,
  INVITE_GAP: 30000,          // ayni kisiye ayni kanaldan yeniden davet
  INVITE_DECLINED_GAP: 10 * 60000, // reddedene yeniden davet
  PW_TRIES: 8,                // IP basina sifre denemesi; sonra 10 sn'de 1
  PW_PER_SEC: 0.1,
  OP_BURST: 12,               // kanal islemi kovasi
  OP_PER_SEC: 0.5,
  FILE: 10 * 1024 * 1024,
  CHUNK: 256 * 1024,          // ham bayt; base64 hali CHUNK_FRAME'e sigar
  CHUNK_FRAME: 360 * 1024,
  CHUNK_BURST: 45,
  CHUNK_PER_SEC: 1,
});

const DAY = 86400000;
const PROOF_RE = /^[A-Za-z0-9_-]{43}$/;   // istemcide sifreden turetilen 32 bayt; ham sifre sunucuya gelmez
const REQ_RE = /^[A-Za-z0-9_-]{1,16}$/;
const FILE_ID_RE = /^[0-9a-f]{32}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const RESERVED = new Set(['genel', 'general']);
const OPS = new Set(['create', 'join', 'leave', 'delete', 'invite', 'accept', 'decline', 'nick', 'msg']);

const charLen = (s) => [...s].length;

async function digest(salt, proof) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${proof}`)));
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
}

function randomHex(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

// deps: { now, conn(fp) -> rec|null, nameOwner(ad) -> fp|undefined, validName, nameKey, cleanText, isFingerprint, Bucket, persist, saved }
export class ChannelBook {
  constructor(deps) {
    this.d = deps;
    this.map = new Map();      // anahtar (kucuk harf ad) -> kanal
    this.pwTries = new Map();  // ipKey -> kova
    this.changed = new Set();  // kisi listesi gonderilecek kanallar
    this._load(deps.saved);
  }

  // ---- kalicilik ----

  _load(saved) {
    let o = saved;
    if (typeof saved === 'string') { try { o = JSON.parse(saved); } catch { return; } }
    if (!o || o.v !== 1 || !Array.isArray(o.list)) return;
    const { validName, nameKey, isFingerprint, now } = this.d;
    for (const c of o.list.slice(0, CHANNEL_LIMITS.TOTAL)) {
      if (!c || !validName(c.name) || !isFingerprint(c.owner) || !Array.isArray(c.members)) continue;
      if (now() - (Number(c.used) || 0) > CHANNEL_LIMITS.UNUSED_MS) continue;
      const members = new Map();
      for (const m of c.members.slice(0, CHANNEL_LIMITS.MEMBERS)) {
        if (Array.isArray(m) && isFingerprint(m[0])) members.set(m[0], validName(m[1]) ? m[1] : null);
      }
      members.set(c.owner, members.get(c.owner) || null);
      this.map.set(nameKey(c.name), this._new(c.name, c.owner, String(c.salt), typeof c.hash === 'string' ? c.hash : null, Number(c.used), members));
    }
  }

  _new(name, owner, salt, hash, used, members) {
    return { name, owner, salt, hash, used, members, history: [], invites: new Map(), cool: new Map() };
  }

  _save() {
    const list = [...this.map.values()].map((c) => ({ name: c.name, owner: c.owner, salt: c.salt, hash: c.hash, used: c.used, members: [...c.members] }));
    this.d.persist(JSON.stringify({ v: 1, list }));
  }

  // ---- gorunum ----

  _nick(c, fp) {
    const rec = this.d.conn(fp);
    return c.members.get(fp) || (rec ? rec.name : null);
  }

  _users(c) {
    const out = [];
    for (const fp of c.members.keys()) {
      if (this.d.conn(fp)) out.push({ fp, name: this._nick(c, fp), owner: fp === c.owner });
    }
    return out;
  }

  _to(fp, frame) {
    const rec = this.d.conn(fp);
    return rec ? [{ to: rec.id, frame: { t: 'ch', ...frame } }] : [];
  }

  _all(c, frame, except) {
    return [...c.members.keys()].filter((fp) => fp !== except).flatMap((fp) => this._to(fp, frame));
  }

  _open(c, key, fp) {
    return this._to(fp, { ev: 'open', ch: key, name: c.name, owner: c.owner === fp, locked: c.hash !== null, users: this._users(c), history: c.history });
  }

  // ---- baglanti olaylari ----

  idsOf(fp) {
    return [...this.map].filter(([, c]) => c.members.has(fp)).map(([key]) => key);
  }

  online(fp) {
    const acts = [];
    for (const [key, c] of this.map) {
      if (!c.members.has(fp)) {
        if ((c.invites.get(fp) || 0) > this.d.now()) acts.push(...this._inviteFrame(c, key, fp));
        continue;
      }
      acts.push(...this._open(c, key, fp));
      this.changed.add(key);
      if (this.d.now() - c.used > DAY) { c.used = this.d.now(); this._save(); }
    }
    return acts;
  }

  offline(fp) {
    for (const [key, c] of this.map) if (c.members.has(fp)) this.changed.add(key);
  }

  flush() {
    const acts = [];
    for (const key of this.changed) {
      const c = this.map.get(key);
      if (c) acts.push(...this._all(c, { ev: 'users', ch: key, users: this._users(c) }));
    }
    this.changed.clear();
    return acts;
  }

  sweep(t) {
    for (const [ip, b] of this.pwTries) if (t - b.last > 600000) this.pwTries.delete(ip);
    let gone = false;
    for (const [key, c] of this.map) {
      for (const m of [c.invites, c.cool]) for (const [fp, until] of m) if (until <= t) m.delete(fp);
      if (t - c.used > CHANNEL_LIMITS.UNUSED_MS && !this._users(c).length) { this.map.delete(key); gone = true; }
    }
    if (gone) this._save();
  }

  // ---- islemler ----

  // Imzalanan yuk; bicim bozuksa null.
  static payload(m) {
    if (!OPS.has(m.op) || typeof m.ch !== 'string' || typeof m.a !== 'string' || !REQ_RE.test(m.r)) return null;
    return JSON.stringify([m.op, m.ch, m.a, m.r]);
  }

  // Imzasi dogrulanmis istek. Yanit her zaman istegi yapana 'res' karesiyle gider.
  async run(rec, m) {
    const key = this.d.nameKey(m.ch);
    const res = (code, ch = key) => this._to(rec.fp, { ev: 'res', r: m.r, ok: !code, ch, ...(code ? { code } : {}) });
    if (!(m.op === 'msg' ? rec.chat : rec.ch).take()) return res('rate');
    const c = this.map.get(key);
    if (m.op === 'create') return this._create(rec, m, key, res);
    if (!c) return res('nochan');
    if (m.op === 'join') return this._join(rec, m, c, key, res);
    if (m.op === 'accept' || m.op === 'decline') return this._answer(rec, m, c, key, res);
    if (!c.members.has(rec.fp)) return res('nochan');
    if (m.op === 'msg') return this._msg(rec, m, c, key, res);
    if (m.op === 'nick') return this._rename(rec, m, c, key, res);
    if (m.op === 'leave') {
      if (rec.fp === c.owner) return res('denied');
      c.members.delete(rec.fp);
      this.changed.add(key);
      this._save();
      return [...res(), ...this._to(rec.fp, { ev: 'gone', ch: key, reason: 'left' })];
    }
    if (rec.fp !== c.owner) return res('denied');
    if (m.op === 'invite') return this._invite(rec, m, c, key, res);
    const bye = this._all(c, { ev: 'gone', ch: key, reason: 'deleted' });
    this.map.delete(key);
    this._save();
    return [...res(), ...bye];
  }

  _joinedCount(fp) {
    let n = 0;
    for (const c of this.map.values()) if (c.members.has(fp)) n += 1;
    return n;
  }

  _enter(rec, c, key) {
    if (!c.members.has(rec.fp)) {
      if (c.members.size >= CHANNEL_LIMITS.MEMBERS) return 'full';
      if (this._joinedCount(rec.fp) >= CHANNEL_LIMITS.JOINED) return 'limit';
      c.members.set(rec.fp, null);
    }
    c.invites.delete(rec.fp);
    c.used = this.d.now();
    this.changed.add(key);
    this._save();
    return null;
  }

  async _create(rec, m, key, res) {
    if (!this.d.validName(m.ch) || RESERVED.has(key)) return res('name');
    if (m.a !== '' && !PROOF_RE.test(m.a)) return res('format');
    const salt = randomHex(16);
    const hash = m.a ? await digest(salt, m.a) : null;
    if (this.d.conn(rec.fp) !== rec) return [];
    if (this.map.has(key)) return res('taken');
    const owned = [...this.map.values()].filter((c) => c.owner === rec.fp).length;
    if (owned >= CHANNEL_LIMITS.OWNED || this._joinedCount(rec.fp) >= CHANNEL_LIMITS.JOINED) return res('limit');
    if (this.map.size >= CHANNEL_LIMITS.TOTAL) return res('full');
    const c = this._new(m.ch, rec.fp, salt, hash, this.d.now(), new Map([[rec.fp, null]]));
    this.map.set(key, c);
    this._save();
    return [...this._open(c, key, rec.fp), ...res()];
  }

  async _join(rec, m, c, key, res) {
    if (c.hash !== null && !c.members.has(rec.fp)) {
      if (m.a === '') return res('needpw');
      if (!PROOF_RE.test(m.a)) return res('format');
      let tries = this.pwTries.get(rec.ipKey);
      if (!tries) this.pwTries.set(rec.ipKey, tries = new this.d.Bucket(CHANNEL_LIMITS.PW_TRIES, CHANNEL_LIMITS.PW_PER_SEC, this.d.now));
      if (!tries.take()) return res('rate');
      const got = await digest(c.salt, m.a);
      if (this.d.conn(rec.fp) !== rec || this.map.get(key) !== c) return [];
      if (got !== c.hash) return res('badpw');
    }
    const err = this._enter(rec, c, key);
    return err ? res(err) : [...this._open(c, key, rec.fp), ...res()];
  }

  _invite(rec, m, c, key, res) {
    const t = this.d.now();
    if (!this.d.isFingerprint(m.a) || !this.d.conn(m.a)) return res('offline');
    if (c.members.has(m.a)) return res('member');
    if ((c.cool.get(m.a) || 0) > t) return res('wait');
    c.cool.set(m.a, t + CHANNEL_LIMITS.INVITE_GAP);
    c.invites.set(m.a, t + CHANNEL_LIMITS.INVITE_TTL);
    return [...this._inviteFrame(c, key, m.a), ...res()];
  }

  _inviteFrame(c, key, fp) {
    const name = this._nick(c, c.owner);
    return name ? this._to(fp, { ev: 'invite', ch: key, name: c.name, from: { fp: c.owner, name } }) : [];
  }

  _answer(rec, m, c, key, res) {
    if ((c.invites.get(rec.fp) || 0) <= this.d.now()) return res('noinvite');
    if (m.op === 'accept') {
      const err = this._enter(rec, c, key);
      return err ? res(err) : [...this._open(c, key, rec.fp), ...res()];
    }
    c.invites.delete(rec.fp);
    c.cool.set(rec.fp, this.d.now() + CHANNEL_LIMITS.INVITE_DECLINED_GAP);
    return [...res(), ...this._to(c.owner, { ev: 'declined', ch: key, name: rec.name })];
  }

  // Kanaldaki ad. Bos: genel odadaki ada doner. Baskasinin kanaldaki ya da genel odadaki adi alinamaz.
  _rename(rec, m, c, key, res) {
    const { nameKey, validName, nameOwner } = this.d;
    if (m.a !== '') {
      if (!validName(m.a)) return res('name');
      const want = nameKey(m.a);
      const holder = nameOwner(m.a);
      if (holder !== undefined && holder !== rec.fp) return res('name');
      for (const fp of c.members.keys()) {
        const nick = fp === rec.fp ? null : this._nick(c, fp);
        if (nick && nameKey(nick) === want) return res('name');
      }
    }
    c.members.set(rec.fp, m.a || null);
    this.changed.add(key);
    this._save();
    return res();
  }

  _msg(rec, m, c, key, res) {
    if (charLen(m.a) > 500) return res('size');
    const text = this.d.cleanText(m.a);
    if (text === null) return res('format');
    const msg = { from: { fp: rec.fp, name: this._nick(c, rec.fp) }, text, ts: this.d.now() };
    c.history.push(msg);
    if (c.history.length > CHANNEL_LIMITS.HISTORY) c.history.shift();
    return [...this._all(c, { ev: 'msg', ch: key, m: msg }), ...res()];
  }

  // Dosya parcasi: denetlenir ve o an kanalda olanlara aktarilir; sunucuda tutulmaz.
  relayChunk(rec, m) {
    const key = typeof m.ch === 'string' ? this.d.nameKey(m.ch) : '';
    const c = this.map.get(key);
    const stop = (code) => this._to(rec.fp, { ev: 'filefail', id: String(m.id).slice(0, 32), code });
    if (!c || !c.members.has(rec.fp)) return stop('nochan');
    const max = Math.ceil(CHANNEL_LIMITS.FILE / CHANNEL_LIMITS.CHUNK);
    if (!FILE_ID_RE.test(m.id) || !Number.isInteger(m.n) || !Number.isInteger(m.i) || m.n < 1 || m.n > max || m.i < 0 || m.i >= m.n ||
      !Number.isInteger(m.size) || m.size < 1 || m.size > CHANNEL_LIMITS.FILE ||
      typeof m.name !== 'string' || !m.name || charLen(m.name) > 100 || typeof m.data !== 'string' || !B64_RE.test(m.data)) return stop('format');
    if (!rec.chunk.take()) return stop('rate');
    const frame = { ev: 'chunk', ch: key, id: m.id, i: m.i, n: m.n, size: m.size, name: m.name, data: m.data, from: { fp: rec.fp, name: this._nick(c, rec.fp) }, ts: this.d.now() };
    return this._all(c, frame, rec.fp);
  }
}
