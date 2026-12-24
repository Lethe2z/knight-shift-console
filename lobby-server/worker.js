// Lobi Worker: HTTP/WebSocket giris noktasi + tek Durable Object ('lobi').
// Kural: console.log YOK; ham IP yalniz bu dosyada, tuzlu karma olarak DO'ya gider; sir/anahtar loglanmaz.
import { LobbyRoom, ReplayGuard, ipHashOf, isIpHash, isNonce, isFingerprint, isPublicKey, fingerprint, validName } from './lobby-core.js';
import {
  BODY_MAX,
  ScoreBoard,
  ScoreLimiter,
  publicView,
  statusOf,
  verifyDeleteBody,
  verifyScoreBody,
} from './score-core.js';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

// BAN_SALT yoksa: izolat basina rastgele tuz (ban IP eslesmesi bu durumda kalici olmaz).
let ephemeralSalt = null;
function saltOf(env) {
  if (typeof env.BAN_SALT === 'string' && env.BAN_SALT.length > 0) return env.BAN_SALT;
  if (ephemeralSalt === null) {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    ephemeralSalt = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  return ephemeralSalt;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS });
}

function text(msg, status) {
  return new Response(msg, { status, headers: { 'Cache-Control': 'no-store' } });
}

function scoreErr(code, retry) {
  const o = { ok: false, code };
  if (retry !== undefined) o.retry = retry;
  return json(o, statusOf(code));
}

// Govdeyi en cok max bayt okur. Sinir asilirsa null doner (tum govde okunmadan kesilir).
async function readLimited(request, max) {
  const len = request.headers.get('content-length');
  if (len !== null && Number(len) > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      try {
        await reader.cancel();
      } catch {
        /* zaten kapanmis olabilir */
      }
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(buf);
}

// Durable Object'ten gelen yaniti JSON basliklariyla (no-store) yeniden sarar.
async function relay(p) {
  const r = await p;
  return new Response(r.body, { status: r.status, headers: JSON_HEADERS });
}

export default {
  async fetch(request, env) {
    // Tarayici kaynakli istekler (Origin basligi) reddedilir.
    if (request.headers.has('Origin')) return text('Forbidden', 403);
    const url = new URL(request.url);
    const stub = () => env.LOBI.get(env.LOBI.idFromName('lobi'));

    if (url.pathname === '/lobi/health') {
      if (request.method !== 'GET') return text('Method Not Allowed', 405);
      return json({ ok: true });
    }

    if (url.pathname === '/lobi/list') {
      if (request.method !== 'GET') return text('Method Not Allowed', 405);
      return stub().fetch(new Request('https://lobi.internal/list', { method: 'GET' }));
    }

    if (url.pathname === '/lobi/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return text('Upgrade Required', 426);
      const ip = request.headers.get('CF-Connecting-IP') || '';
      const ipHash = await ipHashOf(ip, saltOf(env));
      const headers = new Headers();
      headers.set('Upgrade', 'websocket');
      headers.set('x-lobi-iph', ipHash); // istemci gonderse bile burada yeniden yazilir
      return stub().fetch(new Request('https://lobi.internal/ws', { headers }));
    }

    // Skor tablosu: imza burada dogrulanir (durumsuz); hiz siniri ve kalici yazim DO'dadir.
    if (url.pathname === '/lobi/score') {
      if (request.method !== 'POST') return text('Method Not Allowed', 405);
      const raw = await readLimited(request, BODY_MAX);
      if (raw === null) return scoreErr('size');
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return scoreErr('format');
      }
      const v = await verifyScoreBody(body, { now: Date.now() });
      if (!v.ok) return scoreErr(v.code);
      const headers = { 'Content-Type': 'application/json' };
      const ip = request.headers.get('CF-Connecting-IP');
      if (ip) headers['x-lobi-iph'] = await ipHashOf(ip, saltOf(env)); // ham IP hicbir yere gitmez
      const payload = JSON.stringify({ fp: v.fp, name: v.name, score: v.score, dur: v.dur, ts: v.ts, nonce: v.nonce });
      return relay(stub().fetch(new Request('https://lobi.internal/score', { method: 'POST', headers, body: payload })));
    }

    if (url.pathname === '/lobi/scores') {
      if (request.method !== 'GET') return text('Method Not Allowed', 405);
      const q = url.searchParams.get('fp');
      let fp = '';
      if (q !== null) {
        if (!isPublicKey(q)) return scoreErr('format');
        fp = await fingerprint(q);
      }
      return relay(stub().fetch(new Request(`https://lobi.internal/scores?fp=${fp}`, { method: 'GET' })));
    }

    if (url.pathname === '/lobi/score/delete') {
      if (request.method !== 'POST') return text('Method Not Allowed', 405);
      const raw = await readLimited(request, BODY_MAX);
      if (raw === null) return scoreErr('size');
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return scoreErr('format');
      }
      const adminPk = typeof env.ADMIN_PK === 'string' && env.ADMIN_PK.length > 0 ? env.ADMIN_PK : null;
      const v = await verifyDeleteBody(body, { now: Date.now(), adminPk });
      if (!v.ok) return scoreErr(v.code);
      const payload = JSON.stringify({ adminFp: v.fp, target: v.target, ts: v.ts, nonce: v.nonce });
      return relay(
        stub().fetch(new Request('https://lobi.internal/score/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        }))
      );
    }

    return text('Not Found', 404);
  },
};

export class LobiRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sockets = new Map(); // connId -> WebSocket (sunucu ucu)
    this.nextId = 1;
    this.timer = null;
    this.room = null;
    this.board = new ScoreBoard();
    this.limiter = new ScoreLimiter();
    this.scoreNonces = new ReplayGuard();
    this.scoreSweepAt = -Infinity;
    this.ready = ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get('bans');
      const channels = await ctx.storage.get('channels');
      this.room = new LobbyRoom({
        adminPk: typeof env.ADMIN_PK === 'string' && env.ADMIN_PK.length > 0 ? env.ADMIN_PK : null,
        bans: typeof saved === 'string' ? saved : null,
        persist: (json) => ctx.storage.put('bans', json),
        channels,
        persistChannels: (json) => ctx.storage.put('channels', json),
        now: Date.now,
      });
      // Skor tablosu yuklemesi WebSocket yolunu bozmasin: hata olursa bos tabloyla devam.
      try {
        const scores = await ctx.storage.get('scores');
        this.board = ScoreBoard.fromJSON(typeof scores === 'string' ? scores : null);
      } catch {
        this.board = new ScoreBoard();
      }
    });
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (url.pathname === '/list') {
      return json({ users: this.room.users() });
    }
    if (url.pathname === '/score' && request.method === 'POST') {
      return this._scoreSubmit(request);
    }
    if (url.pathname === '/scores' && request.method === 'GET') {
      const q = url.searchParams.get('fp');
      return json(publicView(this.board, isFingerprint(q) ? q : null), 200);
    }
    if (url.pathname === '/score/delete' && request.method === 'POST') {
      return this._scoreDelete(request);
    }
    if (url.pathname !== '/ws' || request.headers.get('Upgrade') !== 'websocket') {
      return text('Not Found', 404);
    }
    const raw = request.headers.get('x-lobi-iph');
    const ipHash = isIpHash(raw) ? raw : null;

    const id = this.nextId++;
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    this.sockets.set(id, server);
    this._run(this.room.join(id, { ipHash }));
    this._ensureTimer();

    server.addEventListener('message', (ev) => {
      const data = typeof ev.data === 'string' ? ev.data : null;
      this._run(this.room.onFrame(id, data));
    });
    const gone = () => {
      if (!this.sockets.has(id)) return;
      this.sockets.delete(id);
      this._run(Promise.resolve(this.room.onClose(id)));
      this._stopTimerIfIdle();
    };
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);

    return new Response(null, { status: 101, webSocket: client });
  }

  // Dogrulanmis skor (worker'dan gelir): tekrar, hiz siniri, tabloya yazma, kalici kayit.
  async _scoreSubmit(request) {
    let b;
    try {
      b = await request.json();
    } catch {
      return json({ ok: false, code: 'format' }, 400);
    }
    if (
      b === null || typeof b !== 'object' ||
      !isFingerprint(b.fp) || !validName(b.name) || !isNonce(b.nonce) ||
      !Number.isSafeInteger(b.score) || !Number.isSafeInteger(b.ts)
    ) {
      return json({ ok: false, code: 'format' }, 400);
    }
    const now = Date.now();
    if (now - this.scoreSweepAt >= 60000) {
      this.scoreSweepAt = now;
      this.scoreNonces.prune(now);
    }
    if (!this.scoreNonces.check(b.fp, b.nonce, now)) return json({ ok: false, code: 'replay' }, 400);
    const ipHash = isIpHash(request.headers.get('x-lobi-iph')) ? request.headers.get('x-lobi-iph') : null;
    const lim = this.limiter.take(b.fp, ipHash, now);
    if (!lim.ok) return json({ ok: false, code: 'rate', retry: Math.max(1, Math.ceil(lim.retryMs / 1000)) }, 429);
    const r = this.board.submit({ fp: b.fp, name: b.name, score: b.score, ts: now });
    if (!r.ok) return json({ ok: false, code: 'format' }, 400);
    if (r.changed) {
      try {
        await this.ctx.storage.put('scores', JSON.stringify(this.board.toJSON()));
      } catch {
        return json({ ok: false, code: 'storage' }, 500);
      }
    }
    const best = this.board.get(b.fp);
    return json({ ok: true, rank: this.board.rankOf(b.fp), best: best ? best.score : null }, 200);
  }

  // Yonetici imzali silme (worker dogrulamis; DO yonetici kimligini kendi ADMIN_PK'sine karsi da kontrol eder).
  async _scoreDelete(request) {
    let b;
    try {
      b = await request.json();
    } catch {
      return json({ ok: false, code: 'format' }, 400);
    }
    if (b === null || typeof b !== 'object' || !isFingerprint(b.adminFp) || !isFingerprint(b.target) || !isNonce(b.nonce)) {
      return json({ ok: false, code: 'format' }, 400);
    }
    await this.room.ready;
    if (this.room.adminFp === null || b.adminFp !== this.room.adminFp) return json({ ok: false, code: 'denied' }, 403);
    const now = Date.now();
    if (!this.scoreNonces.check(`${b.adminFp}|sdel`, b.nonce, now)) return json({ ok: false, code: 'replay' }, 400);
    const removed = this.board.remove(b.target);
    if (removed) {
      try {
        await this.ctx.storage.put('scores', JSON.stringify(this.board.toJSON()));
      } catch {
        return json({ ok: false, code: 'storage' }, 500);
      }
    }
    return json({ ok: true, removed }, 200);
  }

  async _run(p) {
    let acts;
    try {
      acts = await p;
    } catch {
      return;
    }
    this._exec(acts);
  }

  _exec(acts) {
    if (!Array.isArray(acts)) return;
    for (const a of acts) {
      const s = this.sockets.get(a.to !== undefined ? a.to : a.close);
      if (!s) continue;
      try {
        if (a.close !== undefined) {
          s.close(a.code || 1000, String(a.reason || '').slice(0, 100));
        } else if (a.frame) {
          s.send(JSON.stringify(a.frame));
        }
      } catch {
        /* baglanti zaten kapanmis olabilir */
      }
    }
  }

  _ensureTimer() {
    if (this.timer !== null || this.sockets.size === 0) return;
    this.timer = setInterval(() => this._run(Promise.resolve(this.room.tick(Date.now()))), 1000);
  }

  _stopTimerIfIdle() {
    if (this.sockets.size === 0 && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
