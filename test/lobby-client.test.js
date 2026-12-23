'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createLobiClient,
  normalizeLobiUrl,
  validRoom,
  TERMINAL,
} = require('../src/main/chat/lobby-client');
const { generateIdentity, fingerprint, verify } = require('../src/main/chat/chat-identity');

const flush = () => new Promise((r) => setImmediate(r));

// Sahte saat ve zamanlayici. advance() suresi dolan zamanlayicilari sirayla calistirir.
function makeClock(start = 1700000000000) {
  let t = start;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => t,
    setTimer(fn, ms) {
      const id = ++seq;
      timers.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    pending: () => timers.size,
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        let best = null;
        for (const [id, tm] of timers) {
          if (tm.at <= end && (best === null || tm.at < timers.get(best).at)) best = id;
        }
        if (best === null) break;
        const tm = timers.get(best);
        timers.delete(best);
        t = tm.at;
        tm.fn();
        await flush();
      }
      t = end;
      await flush();
    },
  };
}

// Sahte WebSocket. Sunucu (FakeWS.server) atandiysa kareler ona gider; yoksa sessiz.
class FakeWS {
  constructor(url, opts) {
    this.url = url;
    this.opts = opts;
    this.readyState = 0;
    this.handlers = {};
    this.sentRaw = [];
    this.server = FakeWS.server;
    FakeWS.instances.push(this);
  }
  on(ev, fn) {
    (this.handlers[ev] = this.handlers[ev] || []).push(fn);
  }
  fire(ev, ...args) {
    for (const fn of this.handlers[ev] || []) fn(...args);
  }
  open() {
    this.readyState = 1;
    this.fire('open');
  }
  send(s) {
    if (this.readyState !== 1) throw new Error('baglanti kapali');
    this.sentRaw.push(s);
    if (this.server) this.server.onFrame(this, JSON.parse(s));
  }
  deliver(obj) {
    if (this.readyState === 1) this.fire('message', JSON.stringify(obj), false);
  }
  close(code = 1000) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    if (this.server) this.server.onClose(this);
    this.fire('close', code, '');
  }
  terminate() {
    this.close(1006);
  }
  sentFrames(type) {
    return this.sentRaw.map((s) => JSON.parse(s)).filter((f) => f.t === type);
  }
}
FakeWS.instances = [];
FakeWS.server = null;

// Sunucu. Imzayi bu dosyada BAGIMSIZ olarak kurar (istemcinin kurdugundan ayri) ve dogrular.
function makeServer({ clock, adminFp = null }) {
  const sessions = new Map(); // ws -> oturum
  const seen = new Set();
  const history = [];
  const accepted = { cmds: [] };

  const presenceList = () =>
    [...sessions.values()].map((s) => ({
      fp: s.fp, name: s.name, status: s.status, room: s.room, since: s.since, admin: s.admin,
    }));

  const broadcast = (obj) => {
    for (const ws of sessions.keys()) ws.deliver(obj);
  };
  const broadcastUsers = () => broadcast({ t: 'users', users: presenceList() });
  const reply = (ws, code, msg = 'hata') => ws.deliver({ t: 'err', code, msg });

  const srv = {
    sessions,
    history,
    accepted,
    bans: [], // banlist yanitinda gonderilen engel listesi (test icin ayarlanir)
    onFrame(ws, f) {
      if (!f || typeof f !== 'object' || typeof f.t !== 'string') return reply(ws, 'format');
      const sess = sessions.get(ws);
      if (f.t === 'bye') {
        this.onClose(ws);
        return undefined;
      }
      if (!sess && f.t !== 'hello') return reply(ws, 'format', 'once hello');
      if (sess && f.t === 'hello') return undefined;
      if (!['hello', 'beat', 'chat', 'cmd'].includes(f.t)) return reply(ws, 'format');
      const now = clock.now();
      if (!Number.isSafeInteger(f.ts) || Math.abs(f.ts - now) > 30000) return reply(ws, 'ts');
      if (typeof f.nonce !== 'string' || !/^[A-Za-z0-9_-]{16,32}$/.test(f.nonce)) return reply(ws, 'format');
      if (typeof f.sig !== 'string') return reply(ws, 'sig');
      const pk = f.t === 'hello' ? f.pk : sess.pk;
      let fp;
      try {
        fp = fingerprint(pk);
      } catch {
        return reply(ws, 'format');
      }
      let msg;
      if (f.t === 'hello' || f.t === 'beat') {
        const room = f.room || '-';
        msg = `dc-lobi-v1|${f.t}|${fp}|${f.ts}|${f.nonce}|${f.name}|${f.status}|${room}`;
      } else if (f.t === 'chat') {
        msg = `dc-lobi-v1|chat|${fp}|${f.ts}|${f.nonce}|${f.text}`;
      } else {
        // banlist hedefsizdir: imzali yuk 'banlist|-'.
        msg = `dc-lobi-v1|cmd|${fp}|${f.ts}|${f.nonce}|${f.cmd}|${f.cmd === 'banlist' ? '-' : f.target}`;
      }
      if (!verify(pk, msg, f.sig)) return reply(ws, 'sig');
      const rk = `${fp}|${f.nonce}`;
      if (seen.has(rk)) return reply(ws, 'replay');
      seen.add(rk);

      if (f.t === 'hello') {
        sessions.set(ws, {
          pk, fp, name: f.name, status: f.status, room: f.room || null, since: now, admin: fp === adminFp,
          ws,
        });
        ws.deliver({
          t: 'welcome',
          you: { fp, admin: fp === adminFp },
          users: presenceList(),
          history: history.slice(-50),
          now,
        });
        broadcastUsers();
        return undefined;
      }
      if (f.t === 'beat') {
        Object.assign(sess, { name: f.name, status: f.status, room: f.room || null });
        broadcastUsers();
        return undefined;
      }
      if (f.t === 'chat') {
        const from = { fp, name: sess.name };
        const m = { from, text: f.text, ts: f.ts };
        history.push(m);
        broadcast({ t: 'chat', ...m });
        return undefined;
      }
      // cmd: yalniz yonetici
      if (!sess.admin) return reply(ws, 'denied', 'yetkisiz');
      if (f.cmd === 'banlist') {
        ws.deliver({ t: 'banlist', items: srv.bans.slice() });
        return undefined;
      }
      accepted.cmds.push({ cmd: f.cmd, target: f.target });
      return undefined;
    },
    onClose(ws) {
      if (sessions.delete(ws)) broadcastUsers();
    },
    // Test yardimcilari: hedef oturuma bye/err gonderir ve kapatir.
    forceBye(fp, reason) {
      for (const [ws, s] of sessions) {
        if (s.fp === fp) {
          ws.deliver({ t: 'bye', reason });
          ws.close(1000);
        }
      }
    },
    forceErr(fp, code) {
      for (const [ws, s] of sessions) if (s.fp === fp) reply(ws, code, 'test');
    },
    injectChat(fromFp, name, text, ts) {
      const m = { from: { fp: fromFp, name }, text, ts };
      history.push(m);
      broadcast({ t: 'chat', ...m });
    },
  };
  return srv;
}

function setup(o = {}) {
  const clock = makeClock();
  const gen = generateIdentity();
  const identity = { publicKey: gen.publicKey, privateJwk: gen.privateJwk };
  const fp = fingerprint(identity.publicKey);
  const server = makeServer({ clock, adminFp: o.admin ? fp : null });
  FakeWS.instances.length = 0;
  FakeWS.server = o.noServer ? null : server;
  const events = [];
  const client = createLobiClient({
    identity,
    WebSocket: FakeWS,
    emit: (e) => events.push(e),
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    rng: o.rng,
    roomProvider: o.roomProvider,
  });
  return { clock, server, client, events, fp, identity };
}

// Baglanir, sunucu el sikismasini tamamlar, cevrimici olana kadar bekler.
async function goOnline(env, name = 'Ayşe') {
  env.client.configure({ url: 'wss://lobi.example.dev', name });
  assert.equal(env.client.connect().ok, true);
  const ws = FakeWS.instances[FakeWS.instances.length - 1];
  ws.open();
  await flush();
  assert.equal(env.client.state().state, 'online');
  return ws;
}

test('normalizeLobiUrl: wss ve https kabul, uzak ws ve yol/kimlik reddedilir', () => {
  assert.deepEqual(normalizeLobiUrl('wss://lobi.example.dev'), { ok: true, base: 'wss://lobi.example.dev' });
  assert.deepEqual(normalizeLobiUrl('https://lobi.example.dev/'), { ok: true, base: 'wss://lobi.example.dev' });
  assert.deepEqual(normalizeLobiUrl('wss://lobi.example.dev/lobi/ws'), { ok: true, base: 'wss://lobi.example.dev' });
  assert.deepEqual(normalizeLobiUrl('ws://127.0.0.1:8787'), { ok: true, base: 'ws://127.0.0.1:8787' });
  assert.deepEqual(normalizeLobiUrl('ws://localhost:8787'), { ok: true, base: 'ws://localhost:8787' });
  for (const bad of [
    '', '   ', 'ws://evil.example.com', 'ws://192.168.1.5', 'http://lobi.example.dev', 'javascript:alert(1)',
    'wss://u:p@lobi.example.dev', 'wss://lobi.example.dev/yol', 'wss://lobi.example.dev?x=1',
    'wss://lobi.example.dev#x', 'wss://a b.dev', 42, null, 'wss://',
  ]) {
    assert.equal(normalizeLobiUrl(bad).ok, false, `kabul edilmemeli: ${String(bad)}`);
  }
});

test('validRoom: yalniz https/wss host, yol yok, 200 karakter ust sinir', () => {
  assert.equal(validRoom('https://abc-1.trycloudflare.com'), 'https://abc-1.trycloudflare.com');
  assert.equal(validRoom('WSS://Abc.Example.dev:8443'), 'wss://abc.example.dev:8443');
  assert.equal(validRoom('https://a.dev/yol'), null);
  assert.equal(validRoom('http://a.dev'), null);
  assert.equal(validRoom('javascript:1'), null);
  assert.equal(validRoom('https://' + 'a'.repeat(200) + '.dev'), null);
  assert.equal(validRoom(5), null);
});

test('ad yoksa baglanti acilmaz ve gecersiz ayar reddedilir', () => {
  const env = setup();
  env.client.configure({ url: 'wss://lobi.example.dev' });
  const r = env.client.connect();
  assert.equal(r.ok, false);
  assert.equal(FakeWS.instances.length, 0);
  assert.equal(env.client.state().state, 'error');
  assert.equal(env.client.configure({ url: 'ws://evil.example.com' }).ok, false);
  assert.equal(env.client.configure({ name: 'a' }).ok, false);
  assert.equal(env.client.state().url, 'wss://lobi.example.dev');
});

test('hello imzali kabul: cevrimici, welcome ve kullanici listesi, dogru uc nokta', async () => {
  const env = setup();
  const ws = await goOnline(env);
  assert.equal(ws.url, 'wss://lobi.example.dev/lobi/ws');
  assert.equal(ws.opts.perMessageDeflate, false);
  const hello = ws.sentFrames('hello')[0];
  assert.ok(hello, 'hello gonderilmeli');
  assert.equal(hello.pk, env.identity.publicKey);
  assert.equal(hello.name, 'Ayşe');
  assert.equal(hello.room, undefined);
  const s = env.client.state();
  assert.deepEqual(s.you, { fp: env.fp, admin: false });
  assert.equal(s.users.length, 1);
  assert.equal(s.users[0].fp, env.fp);
  assert.ok(env.events.some((e) => e.type === 'users'));
  assert.ok(env.events.some((e) => e.type === 'state' && e.state === 'online'));
});

test('beat 25 sn aralikla gider ve sunucu imzasini kabul eder', async () => {
  const env = setup();
  const ws = await goOnline(env);
  await env.clock.advance(24999);
  assert.equal(ws.sentFrames('beat').length, 0);
  await env.clock.advance(1);
  assert.equal(ws.sentFrames('beat').length, 1);
  await env.clock.advance(25000);
  assert.equal(ws.sentFrames('beat').length, 2);
  assert.equal(env.client.state().state, 'online');
  assert.equal(env.events.filter((e) => e.type === 'err').length, 0);
});

test('sohbet: metin temizlenir, kendi mesajim self=true, baskasininki false', async () => {
  const env = setup();
  await goOnline(env);
  assert.equal(env.client.sendChat('merhaba\ndünya').ok, true);
  await flush();
  const mine = env.events.filter((e) => e.type === 'chat');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].msg.text, 'merhaba dünya');
  assert.equal(mine[0].msg.self, true);
  assert.equal(mine[0].msg.fp, env.fp);
  env.server.injectChat('0123456789abcdef', 'Ali', 'selam', 5);
  const all = env.events.filter((e) => e.type === 'chat');
  assert.equal(all.length, 2);
  assert.equal(all[1].msg.self, false);
  assert.equal(all[1].msg.name, 'Ali');
});

test('sohbet sinirlari: bos ve 500 karakteri asan mesaj gonderilmez', async () => {
  const env = setup();
  await goOnline(env);
  assert.equal(env.client.sendChat('   \n\t ').ok, false);
  assert.equal(env.client.sendChat('a'.repeat(501)).ok, false);
  assert.equal(env.client.sendChat('a'.repeat(500)).ok, true);
});

test('sohbet: cevrimdisiyken gonderilemez', () => {
  const env = setup({ noServer: true });
  assert.equal(env.client.sendChat('merhaba').ok, false);
  assert.equal(env.client.kick('0123456789abcdef').ok, false);
});

test('tekrar eden nonce sunucuda reddedilir, baglanti acik kalir', async () => {
  const env = setup({ rng: () => 'nonce-sabit-0000001' });
  await goOnline(env);
  await env.clock.advance(25000);
  const errs = env.events.filter((e) => e.type === 'err');
  assert.equal(errs.length, 1);
  assert.equal(errs[0].code, 'replay');
  assert.equal(env.client.state().state, 'online');
});

test('kopunca yeniden baglanir: ilk deneme 2 sn sonra', async () => {
  const env = setup();
  const ws1 = await goOnline(env);
  ws1.close(1006);
  assert.equal(env.client.state().state, 'error');
  await env.clock.advance(1999);
  assert.equal(FakeWS.instances.length, 1);
  await env.clock.advance(1);
  assert.equal(FakeWS.instances.length, 2);
  FakeWS.instances[1].open();
  await flush();
  assert.equal(env.client.state().state, 'online');
});

test('baglanamama geri cekilmesi 2, 4, 8 sn; 60 sn ustune cikmaz', async () => {
  const env = setup({ noServer: true });
  env.client.configure({ url: 'wss://lobi.example.dev', name: 'Ayşe' });
  env.client.connect();
  for (const step of [2000, 4000, 8000, 16000, 32000, 60000, 60000]) {
    const last = FakeWS.instances[FakeWS.instances.length - 1];
    last.close(1006);
    const before = FakeWS.instances.length;
    await env.clock.advance(step - 1);
    assert.equal(FakeWS.instances.length, before, `beklemeden yeni deneme: ${step}`);
    await env.clock.advance(1);
    assert.equal(FakeWS.instances.length, before + 1, `deneme gecikmesi: ${step}`);
  }
});

test('welcome gelmezse 15 sn sonra dusurulur ve yeniden denenir', async () => {
  const env = setup({ noServer: true });
  env.client.configure({ url: 'wss://lobi.example.dev', name: 'Ayşe' });
  env.client.connect();
  FakeWS.instances[0].open();
  await env.clock.advance(14999);
  assert.equal(FakeWS.instances[0].readyState, 1);
  await env.clock.advance(1);
  assert.equal(FakeWS.instances[0].readyState, 3);
  await env.clock.advance(2000);
  assert.equal(FakeWS.instances.length, 2);
});

test('kick/ban/kicked: yeniden baglanma yok, Turkce neden gorunur', async () => {
  for (const reason of ['kicked', 'banned', 'replaced']) {
    const env = setup();
    await goOnline(env);
    env.server.forceBye(env.fp, reason);
    await flush();
    const s = env.client.state();
    assert.equal(s.state, 'error', reason);
    assert.equal(s.error, TERMINAL[reason], reason);
    const count = FakeWS.instances.length;
    await env.clock.advance(300000);
    assert.equal(FakeWS.instances.length, count, `yeniden baglanmamali: ${reason}`);
  }
});

test('ad cakismasi (err name) terminal: yeniden baglanma yok', async () => {
  const env = setup();
  await goOnline(env);
  env.server.forceErr(env.fp, 'name');
  await flush();
  assert.equal(env.client.state().state, 'error');
  assert.equal(env.client.state().error, TERMINAL.name);
  const count = FakeWS.instances.length;
  await env.clock.advance(300000);
  assert.equal(FakeWS.instances.length, count);
});

test('full hatasi terminal degil: yeniden denenir', async () => {
  const env = setup();
  await goOnline(env);
  env.server.forceErr(env.fp, 'full');
  await flush();
  assert.equal(env.client.state().state, 'online');
});

test('bozuk sunucu verisi cokertmez: gecersiz kayitlar elenir', async () => {
  const env = setup({ noServer: true });
  env.client.configure({ url: 'wss://lobi.example.dev', name: 'Ayşe' });
  env.client.connect();
  const ws = FakeWS.instances[0];
  ws.open();
  await flush();
  ws.deliver({
    t: 'welcome',
    you: { fp: env.fp, admin: false },
    users: [
      { fp: env.fp, name: 'Ayşe', status: 'online', room: null, since: 1 },
      { fp: 'kotu', name: 'X', status: 'online' },
      { fp: '0123456789abcdef', name: 'a b', status: 'online' },
      { fp: '0123456789abcdef', name: 'Ali', status: 'yok' },
      null,
    ],
    history: [
      { from: { fp: '0123456789abcdef', name: 'Ali' }, text: 'hi\u0000', ts: 1 },
      { from: { fp: '0123456789abcdef', name: 'Ali' }, text: 5, ts: 2 },
      'metin',
    ],
    now: 0,
  });
  assert.equal(env.client.state().state, 'online');
  assert.equal(env.client.state().users.length, 1);
  assert.equal(env.client.state().history.length, 1);
  assert.equal(env.client.state().history[0].text, 'hi');
  ws.deliver('bu JSON degil {');
  ws.deliver('[]');
  ws.deliver({ t: 'chat', from: null, text: 'x', ts: 1 });
  ws.deliver({ t: 'bilinmeyen' });
  assert.equal(env.client.state().state, 'online');
  assert.equal(env.events.filter((e) => e.type === 'chat').length, 0);
});

test('welcome kimligim degilse baglanti dusurulur', async () => {
  const env = setup({ noServer: true });
  env.client.configure({ url: 'wss://lobi.example.dev', name: 'Ayşe' });
  env.client.connect();
  const ws = FakeWS.instances[0];
  ws.open();
  await flush();
  ws.deliver({ t: 'welcome', you: { fp: '0123456789abcdef', admin: false }, users: [], history: [] });
  assert.equal(env.client.state().state, 'error');
  assert.ok(env.events.some((e) => e.type === 'err' && e.code === 'format'));
});

test('disconnect: bye gonderir, durum off, yeniden baglanma yok', async () => {
  const env = setup();
  const ws = await goOnline(env);
  env.client.disconnect();
  assert.equal(ws.sentFrames('bye').length, 1);
  assert.equal(env.client.state().state, 'off');
  const count = FakeWS.instances.length;
  await env.clock.advance(300000);
  assert.equal(FakeWS.instances.length, count);
});

test('yonetici: kick imzali gider; yonetici degilse reddedilir', async () => {
  const target = '0123456789abcdef';
  const env = setup({ admin: true });
  await goOnline(env);
  assert.equal(env.client.state().you.admin, true);
  assert.equal(env.client.kick(target).ok, true);
  assert.equal(env.client.ban(target).ok, true);
  assert.equal(env.client.unban(target).ok, true);
  assert.equal(env.client.kick(env.fp).ok, false);
  assert.equal(env.client.kick('kotu').ok, false);
  await flush();
  assert.deepEqual(env.server.accepted.cmds, [
    { cmd: 'kick', target }, { cmd: 'ban', target }, { cmd: 'unban', target },
  ]);

  const normal = setup();
  await goOnline(normal);
  const r = normal.client.kick(target);
  assert.equal(r.ok, false);
  assert.match(r.error, /yönetici/);
});

test('roomProvider: oda adresi hello ve beat imzasina girer; gecersiz oda dusurulur', async () => {
  const env = setup({ roomProvider: async () => 'https://abc-1.trycloudflare.com' });
  const ws = await goOnline(env);
  assert.equal(ws.sentFrames('hello')[0].room, 'https://abc-1.trycloudflare.com');
  assert.equal(env.client.state().users[0].room, 'https://abc-1.trycloudflare.com');
  await env.clock.advance(25000);
  assert.equal(ws.sentFrames('beat')[0].room, 'https://abc-1.trycloudflare.com');
  assert.equal(env.events.filter((e) => e.type === 'err').length, 0);

  const bad = setup({ roomProvider: async () => 'javascript:1' });
  const ws2 = await goOnline(bad);
  assert.equal(ws2.sentFrames('hello')[0].room, undefined);
  assert.equal(bad.client.state().users[0].room, null);
});

test('roomProvider hata verirse oda olmadan devam eder', async () => {
  const env = setup({ roomProvider: async () => { throw new Error('tunel yok'); } });
  const ws = await goOnline(env);
  assert.equal(ws.sentFrames('hello')[0].room, undefined);
});

test('configure: url degisince bagli iken yeniden baglanir', async () => {
  const env = setup();
  await goOnline(env);
  const before = FakeWS.instances.length;
  env.client.configure({ url: 'wss://baska.example.dev' });
  await flush();
  assert.equal(FakeWS.instances.length, before + 1);
  assert.equal(FakeWS.instances[before].url, 'wss://baska.example.dev/lobi/ws');
});

test('shutdown sonrasi baglanti acilmaz', () => {
  const env = setup();
  env.client.configure({ url: 'wss://lobi.example.dev', name: 'Ayşe' });
  env.client.shutdown();
  assert.equal(env.client.connect().ok, false);
  assert.equal(FakeWS.instances.length, 0);
});

test('createLobiClient: bozuk kimlik hata firlatir', () => {
  assert.throws(() => createLobiClient({ identity: { publicKey: 'kisa', privateJwk: {} } }), TypeError);
});

test('banlist(): yonetici imzali hedefsiz kareyi gonderir; sunucu yaniti state().bans e yazilir ve olay yayilir', async () => {
  const env = setup({ admin: true });
  env.server.bans = [{ fp: '0123456789abcdef', name: 'Ali', ts: 1700000000000 }];
  const ws = await goOnline(env);
  // Welcome sonrasi otomatik istek de gider; once onu temizleyip bu cagriyi olculebilir yapalim.
  ws.sentRaw.length = 0;
  assert.equal(env.client.banlist().ok, true);
  await flush();
  const sent = ws.sentFrames('cmd');
  assert.equal(sent.length, 1);
  const f = sent[0];
  assert.equal(f.cmd, 'banlist');
  assert.equal('target' in f, false, 'hedef alani olmamali');
  const msg = `dc-lobi-v1|cmd|${env.fp}|${f.ts}|${f.nonce}|banlist|-`;
  assert.equal(verify(env.identity.publicKey, msg, f.sig), true, 'imza banlist|- yukunu dogrulamali');

  assert.deepEqual(env.client.state().bans, [{ fp: '0123456789abcdef', name: 'Ali', ts: 1700000000000 }]);
  assert.ok(env.events.some((e) => e.type === 'bans' && e.bans.length === 1), 'bans olayi yayilmali');
});

test('welcome sonrasi yonetici engel listesini otomatik ister', async () => {
  const env = setup({ admin: true });
  env.server.bans = [{ fp: 'fedcba9876543210', name: null, ts: 5 }];
  await goOnline(env);
  assert.deepEqual(env.client.state().bans, [{ fp: 'fedcba9876543210', name: null, ts: 5 }]);
});

test('banlist(): yonetici olmayan reddedilir, kare gitmez; admin olmayan banlist karesini kabul etmez', async () => {
  const normal = setup();
  const ws = await goOnline(normal);
  const r = normal.client.banlist();
  assert.equal(r.ok, false);
  assert.match(r.error, /yönetici/);
  assert.equal(ws.sentFrames('cmd').length, 0);
  ws.deliver({ t: 'banlist', items: [{ fp: '0123456789abcdef', name: 'Ali', ts: 1 }] });
  assert.deepEqual(normal.client.state().bans, [], 'yonetici olmayana liste yazilmaz');
  assert.equal(normal.events.some((e) => e.type === 'bans'), false);
});

test('banlist(): bagli degilken reddedilir', () => {
  const env = setup({ admin: true });
  assert.equal(env.client.banlist().ok, false);
});

test('gelen banlist: bozuk ogeler elenir, en cok 200 oge, ad <= 20 ya da null, ts sayi', async () => {
  const env = setup({ admin: true });
  const ws = await goOnline(env);
  const long = Array.from({ length: 250 }, (_, i) => ({ fp: i.toString(16).padStart(16, '0'), name: null, ts: i }));
  ws.deliver({
    t: 'banlist',
    items: [
      { fp: '0123456789abcdef', name: 'Ali', ts: 5 },
      { fp: 'bozuk', name: 'Veli', ts: 1 },
      { fp: 'fedcba9876543210', name: 'a'.repeat(21), ts: 2 },
      { fp: 'fedcba9876543211', name: null, ts: 'x' },
      { fp: 'aaaaaaaaaaaaaaaa', name: 7, ts: 1 },
      null,
      { fp: 'bbbbbbbbbbbbbbbb', name: null, ts: 0 },
    ],
  });
  assert.deepEqual(env.client.state().bans, [
    { fp: '0123456789abcdef', name: 'Ali', ts: 5 },
    { fp: 'bbbbbbbbbbbbbbbb', name: null, ts: 0 },
  ]);
  ws.deliver({ t: 'banlist', items: long });
  assert.equal(env.client.state().bans.length, 200);
});

test('baglanti kopunca engel listesi bosalir', async () => {
  const env = setup({ admin: true });
  env.server.bans = [{ fp: '0123456789abcdef', name: 'Ali', ts: 1 }];
  const ws = await goOnline(env);
  assert.equal(env.client.state().bans.length, 1);
  ws.close(1006);
  assert.deepEqual(env.client.state().bans, []);
});
