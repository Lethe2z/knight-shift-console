'use strict';
// Calistir: node --test test/chat-server.test.js
// Gercek ws istemcileri, 127.0.0.1 uzerinde port 0. Zaman sahte saatle (now) yonetilir;
// zaman asimi/kalp atisi icin limits ile kisa degerler verilir.
const test = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const { createChatServer } = require('../src/main/chat/chat-server');
const { LIMITS } = require('../src/main/chat/chat-protocol');
const {
  generateIdentity,
  fingerprint,
  sign,
  verify,
  authMessage,
  freqMessage,
  frespMessage,
} = require('../src/main/chat/chat-identity');

const PW = 'test-sifre-0123456789';

// Kimlikli giris: hello'daki nonce'u imzalar. Donus: {c, key, fp, w}
async function idLogin(s, name, id) {
  const c = await s.open();
  const h = await waitFor(c, (m) => m.t === 'hello', 'hello');
  const sig = sign(id.privateJwk, authMessage(h.nonce, name));
  send(c, { t: 'auth', name, password: PW, pub: id.publicKey, sig });
  const w = await waitFor(c, (m) => m.t === 'welcome', 'welcome');
  return { c, key: w.key, fp: w.fp, w };
}

function makeClock() {
  let t = 1_000_000;
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
    },
  };
}

// Her test kendi sunucusunu alir; t.after hem istemcileri hem sunucuyu kapatir.
async function setup(t, extra = {}) {
  const clock = makeClock();
  const srv = createChatServer({
    password: PW,
    host: '127.0.0.1',
    port: 0,
    now: clock.now,
    ...extra,
  });
  const { port } = await srv.start();
  const url = `ws://127.0.0.1:${port}`;
  const sockets = [];
  t.after(async () => {
    for (const ws of sockets) ws.terminate();
    await srv.stop();
  });

  // Istemci: gelen tum mesajlar inbox'a; closed kapanis kodunu verir.
  function connect(headers, wsOpts) {
    const ws = new WebSocket(url, Object.assign({ headers: headers || {} }, wsOpts || {}));
    sockets.push(ws);
    const c = { ws, inbox: [] };
    c.opened = new Promise((res, rej) => {
      ws.once('open', res);
      ws.once('error', rej);
    });
    c.opened.catch(() => {});
    c.closed = new Promise((res) => {
      ws.once('close', (code) => res({ code }));
    });
    ws.on('error', () => {});
    ws.on('message', (data, isBinary) => {
      c.inbox.push(isBinary ? { t: '__bin' } : JSON.parse(data.toString('utf8')));
    });
    return c;
  }

  async function open(headers, wsOpts) {
    const c = connect(headers, wsOpts);
    await c.opened;
    return c;
  }

  async function login(c, name, pw = PW) {
    send(c, { t: 'auth', name, password: pw });
    return waitFor(c, (m) => m.t === 'welcome', 'welcome');
  }

  async function loggedIn(name, headers) {
    const c = await open(headers);
    const w = await login(c, name);
    assert.equal(w.t, 'welcome');
    return { c, key: w.key };
  }

  return { srv, url, clock, sockets, connect, open, login, loggedIn };
}

function send(c, obj) {
  c.ws.send(JSON.stringify(obj));
}

function waitFor(c, pred, label = 'mesaj', timeout = 3000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeout;
    (function poll() {
      const i = c.inbox.findIndex(pred);
      if (i >= 0) return resolve(c.inbox.splice(i, 1)[0]);
      if (Date.now() > deadline) {
        return reject(new Error(`zaman asimi: ${label} | gelen: ${JSON.stringify(c.inbox)}`));
      }
      setTimeout(poll, 5);
    })();
  });
}

// Sunucunun bu noktaya kadar gonderdiklerini islemesini bekler (pong ile senkron).
async function sync(c, key) {
  send(c, { t: 'ping', k: key });
  await waitFor(c, (m) => m.t === 'pong', 'pong');
}

test('yanlis sifre: err auth ve 4003 ile kapanir', async (t) => {
  const s = await setup(t);
  const c = await s.open();
  send(c, { t: 'auth', name: 'Ali', password: 'yanlis' });
  const e = await waitFor(c, (m) => m.t === 'err');
  assert.equal(e.code, 'auth');
  assert.equal((await c.closed).code, 4003);
});

test('dogru sifre: welcome (anahtar, ad, kullanicilar, limit) ve ping/pong', async (t) => {
  const s = await setup(t);
  const c = await s.open();
  const w = await s.login(c, 'Ali');
  assert.equal(w.name, 'Ali');
  assert.deepEqual(w.users, ['Ali']);
  assert.deepEqual(w.limits, { text: 500, file: 10 * 1024 * 1024 });
  assert.equal(typeof w.key, 'string');
  assert.ok(w.key.length >= 16);
  assert.ok(!JSON.stringify(w).includes(PW), 'welcome sifre icermemeli');
  await sync(c, w.key);
});

test('ilk cerceve auth degilse err auth ve 4008', async (t) => {
  const s = await setup(t);
  const c = await s.open();
  send(c, { t: 'msg', text: 'selam' });
  const e = await waitFor(c, (m) => m.t === 'err');
  assert.equal(e.code, 'auth');
  assert.equal((await c.closed).code, 4008);
});

test('auth zaman asimi: 4001 ile kapanir', async (t) => {
  const s = await setup(t, { limits: { AUTH_TIMEOUT: 100 } });
  const c = await s.open();
  assert.equal((await c.closed).code, 4001);
});

test('5 hatali denemeden sonra IP engellenir (4029); engel suresi gecince acilir', async (t) => {
  const s = await setup(t);
  for (let i = 0; i < LIMITS.IP_FAIL_MAX; i++) {
    const c = await s.open();
    send(c, { t: 'auth', name: `Deneme${i}`, password: 'yanlis' });
    assert.equal((await c.closed).code, 4003, `deneme ${i}`);
  }
  const c6 = await s.open();
  send(c6, { t: 'auth', name: 'Ali', password: PW }); // dogru sifre bile engelli
  const e = await waitFor(c6, (m) => m.t === 'err');
  assert.equal(e.code, 'blocked');
  assert.ok(e.retry > 0);
  assert.equal((await c6.closed).code, 4029);

  s.clock.advance(LIMITS.IP_BLOCK + 1);
  const c7 = await s.open();
  const w = await s.login(c7, 'Ali');
  assert.equal(w.name, 'Ali');
});

test('genel kilit: 30 hata (farkli IP) sonrasi herkese locked; sure gecince acilir', async (t) => {
  const s = await setup(t);
  for (let i = 0; i < LIMITS.GLOBAL_FAIL_MAX; i++) {
    const c = await s.open({ 'cf-connecting-ip': `203.0.113.${i + 1}` });
    send(c, { t: 'auth', name: `U${i}`, password: 'yanlis' });
    assert.equal((await c.closed).code, 4003, `hata ${i}`);
  }
  const c = await s.open({ 'cf-connecting-ip': '198.51.100.1' });
  send(c, { t: 'auth', name: 'Ali', password: PW });
  const e = await waitFor(c, (m) => m.t === 'err');
  assert.equal(e.code, 'locked');
  assert.ok(e.retry > 0);
  assert.equal((await c.closed).code, 1013);

  s.clock.advance(LIMITS.GLOBAL_LOCK + 1);
  const c2 = await s.open({ 'cf-connecting-ip': '198.51.100.2' });
  const w = await s.login(c2, 'Ali');
  assert.equal(w.name, 'Ali');
});

test('ayni ad (buyuk-kucuk harf duyarsiz) reddedilir: err name, 4009', async (t) => {
  const s = await setup(t);
  await s.loggedIn('Ali');
  const c = await s.open();
  send(c, { t: 'auth', name: 'ali', password: PW });
  const e = await waitFor(c, (m) => m.t === 'err');
  assert.equal(e.code, 'name');
  assert.equal((await c.closed).code, 4009);
});

test('gecersiz ad: err name, 4009', async (t) => {
  const s = await setup(t);
  const c = await s.open();
  send(c, { t: 'auth', name: 'a b', password: PW });
  assert.equal((await waitFor(c, (m) => m.t === 'err')).code, 'name');
  assert.equal((await c.closed).code, 4009);
});

test('oturum anahtari eksik/yanlis: err key; 3 ihlalden sonra 4008', async (t) => {
  const s = await setup(t);
  const { c } = await s.loggedIn('Ali');
  send(c, { t: 'ping' }); // anahtarsiz
  assert.equal((await waitFor(c, (m) => m.t === 'err')).code, 'key');
  send(c, { t: 'ping', k: 'yanlis' });
  assert.equal((await waitFor(c, (m) => m.t === 'err')).code, 'key');
  send(c, { t: 'ping', k: 'yanlis' });
  assert.equal((await waitFor(c, (m) => m.t === 'err')).code, 'key');
  assert.equal((await c.closed).code, 4008);
});

test('bozuk JSON: err format', async (t) => {
  const s = await setup(t);
  const { c } = await s.loggedIn('Ali');
  c.ws.send('{bozuk');
  assert.equal((await waitFor(c, (m) => m.t === 'err')).code, 'format');
});

test('ikili cerceve: err format (ihlal)', async (t) => {
  const s = await setup(t);
  const { c } = await s.loggedIn('Ali');
  c.ws.send(Buffer.from([1, 2, 3]), { binary: true });
  assert.equal((await waitFor(c, (m) => m.t === 'err')).code, 'format');
});

test('buyuk cerceve (4096 bayt ustu): baglanti kapanir, diger istemciler etkilenmez', async (t) => {
  const s = await setup(t);
  const { c: ali } = await s.loggedIn('Ali');
  const { c: bob, key: bobKey } = await s.loggedIn('Bob');
  ali.ws.send(JSON.stringify({ t: 'msg', text: 'a'.repeat(5000) }));
  const cl = await ali.closed;
  assert.equal(cl.code, 1009);
  await sync(bob, bobKey);
});

test('grup mesaji herkese (gondericiye dahil) gider; metin temizlenir', async (t) => {
  const s = await setup(t);
  const { c: ali, key: aliKey } = await s.loggedIn('Ali');
  const { c: bob } = await s.loggedIn('Bob');
  await waitFor(ali, (m) => m.t === 'join' && m.name === 'Bob', 'join Bob');
  send(ali, { t: 'msg', k: aliKey, text: 'merhaba\r\ndunya' });
  for (const c of [ali, bob]) {
    const m = await waitFor(c, (x) => x.t === 'msg', 'msg');
    assert.equal(m.from, 'Ali');
    assert.equal(m.text, 'merhaba dunya');
    assert.equal(typeof m.ts, 'number');
  }
});

test('ozel mesaj yalniz hedefe ve gondericiye gider; ucuncu istemci almaz', async (t) => {
  const s = await setup(t);
  const { c: ali, key: aliKey } = await s.loggedIn('Ali');
  const { c: bob } = await s.loggedIn('Bob');
  const { c: cem, key: cemKey } = await s.loggedIn('Cem');
  send(ali, { t: 'pm', k: aliKey, to: 'bob', text: 'gizli' });
  const toBob = await waitFor(bob, (m) => m.t === 'pm', 'pm Bob');
  assert.equal(toBob.from, 'Ali');
  assert.equal(toBob.to, 'Bob');
  assert.equal(toBob.text, 'gizli');
  const toAli = await waitFor(ali, (m) => m.t === 'pm', 'pm Ali');
  assert.equal(toAli.text, 'gizli');
  await sync(cem, cemKey);
  assert.equal(cem.inbox.some((m) => m.t === 'pm'), false, 'Cem pm almamali');
});

test('olmayan kullaniciya pm: err nouser', async (t) => {
  const s = await setup(t);
  const { c, key } = await s.loggedIn('Ali');
  send(c, { t: 'pm', k: key, to: 'Yok', text: 'merhaba' });
  assert.equal((await waitFor(c, (m) => m.t === 'err')).code, 'nouser');
});

test('mesaj hizi: 5 jeton, 6. mesaj err rate (retry ile)', async (t) => {
  const s = await setup(t);
  const { c, key } = await s.loggedIn('Ali');
  for (let i = 0; i < 6; i++) send(c, { t: 'msg', k: key, text: `m${i}` });
  await sync(c, key);
  const errs = c.inbox.filter((m) => m.t === 'err');
  assert.equal(errs.length, 1);
  assert.equal(errs[0].code, 'rate');
  assert.ok(errs[0].retry > 0);
  assert.equal(c.inbox.filter((m) => m.t === 'msg').length, 5);
});

test('nudge: hedefe gider; bekleme suresi icinde err cooldown; sure sonrasi tekrar', async (t) => {
  const s = await setup(t);
  const { c: ali, key: aliKey } = await s.loggedIn('Ali');
  const { c: bob } = await s.loggedIn('Bob');
  send(ali, { t: 'nudge', k: aliKey, to: 'Bob' });
  assert.equal((await waitFor(bob, (m) => m.t === 'nudge', 'nudge')).from, 'Ali');

  send(ali, { t: 'nudge', k: aliKey, to: 'Bob' });
  const e = await waitFor(ali, (m) => m.t === 'err');
  assert.equal(e.code, 'cooldown');
  assert.equal(e.retry, LIMITS.NUDGE_COOLDOWN);

  s.clock.advance(LIMITS.NUDGE_COOLDOWN);
  send(ali, { t: 'nudge', k: aliKey, to: 'Bob' });
  assert.equal((await waitFor(bob, (m) => m.t === 'nudge', 'ikinci nudge')).from, 'Ali');
});

test('mute: sessize alinan gonderenin titresimi dusurulur; mute kaldirilinca gelir', async (t) => {
  const s = await setup(t);
  const { c: ali, key: aliKey } = await s.loggedIn('Ali');
  const { c: bob, key: bobKey } = await s.loggedIn('Bob');
  send(bob, { t: 'mute', k: bobKey, name: 'Ali', on: true });
  send(ali, { t: 'nudge', k: aliKey, to: 'Bob' });
  await sync(bob, bobKey);
  assert.equal(bob.inbox.some((m) => m.t === 'nudge'), false, 'sessizdeyken nudge gelmemeli');

  send(bob, { t: 'mute', k: bobKey, name: 'Ali', on: false });
  s.clock.advance(LIMITS.NUDGE_COOLDOWN);
  send(ali, { t: 'nudge', k: aliKey, to: 'Bob' });
  assert.equal((await waitFor(bob, (m) => m.t === 'nudge', 'nudge sonrasi')).from, 'Ali');
});

test('cerceve hizi: kovanin ustu (flood) 4008 ile kapanir', async (t) => {
  const s = await setup(t);
  const { c, key } = await s.loggedIn('Ali');
  for (let i = 0; i < 25; i++) send(c, { t: 'ping', k: key });
  assert.equal((await c.closed).code, 4008);
});

test('max istemci: dolu sunucuda err full, 4013', async (t) => {
  const s = await setup(t, { maxClients: 1 });
  await s.loggedIn('Ali');
  const c = await s.open();
  send(c, { t: 'auth', name: 'Bob', password: PW });
  assert.equal((await waitFor(c, (m) => m.t === 'err')).code, 'full');
  assert.equal((await c.closed).code, 4013);
});

test('Origin basligi olan baglanti reddedilir (tarayici sayfasi)', async (t) => {
  const s = await setup(t);
  const c = s.connect({ Origin: 'http://evil.example' });
  await assert.rejects(c.opened);
});

test('katilma ve ayrilma bildirimleri', async (t) => {
  const s = await setup(t);
  const { c: ali } = await s.loggedIn('Ali');
  const { c: bob } = await s.loggedIn('Bob');
  assert.equal((await waitFor(ali, (m) => m.t === 'join')).name, 'Bob');
  bob.ws.close();
  assert.equal((await waitFor(ali, (m) => m.t === 'leave', 'leave')).name, 'Bob');
});

test('stop(): tum baglantilar kapanir, yeni baglanti kabul edilmez', async (t) => {
  const s = await setup(t);
  const { c: ali } = await s.loggedIn('Ali');
  const { c: bob } = await s.loggedIn('Bob');
  await s.srv.stop();
  await ali.closed;
  await bob.closed;
  assert.equal(s.srv.info().running, false);
  const c = s.connect();
  await assert.rejects(c.opened);
});

test('onStats: istemci sayisi degisince bildirilir', async (t) => {
  const counts = [];
  const s = await setup(t, { onStats: (n) => counts.push(n) });
  const { c: ali } = await s.loggedIn('Ali');
  const { c: bob } = await s.loggedIn('Bob');
  bob.ws.close();
  await waitFor(ali, (m) => m.t === 'leave', 'leave');
  assert.deepEqual(counts, [1, 2, 1]);
});

test('kalp atisi: pong vermeyen istemci terminate edilir', async (t) => {
  const s = await setup(t, { limits: { HEARTBEAT_MS: 50 } });
  const c = await s.open(undefined, { autoPong: false });
  assert.equal((await c.closed).code, 1006);
});

// ---- kimlik ve arkadaslik protokolu ----

test('baglanince hello {nonce} gelir (base64url, 24 bayt)', async (t) => {
  const s = await setup(t);
  const c = await s.open();
  const h = await waitFor(c, (m) => m.t === 'hello', 'hello');
  assert.match(h.nonce, /^[A-Za-z0-9_-]{32}$/);
  const c2 = await s.open();
  const h2 = await waitFor(c2, (m) => m.t === 'hello', 'hello 2');
  assert.notEqual(h.nonce, h2.nonce);
});

test('kimlikli giris: welcome fp/peers ve join fp icerir; misafir fp null', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const ali = await idLogin(s, 'Ali', A);
  assert.equal(ali.fp, fingerprint(A.publicKey));
  assert.equal(ali.w.fp, ali.fp);
  assert.deepEqual(ali.w.peers, [{ name: 'Ali', fp: ali.fp }]);
  const g = await s.open();
  await waitFor(g, (m) => m.t === 'hello');
  send(g, { t: 'auth', name: 'Gost', password: PW });
  const gw = await waitFor(g, (m) => m.t === 'welcome', 'misafir welcome');
  assert.equal(gw.fp, null);
  assert.deepEqual(gw.peers, [
    { name: 'Ali', fp: ali.fp },
    { name: 'Gost', fp: null },
  ]);
  const j = await waitFor(ali.c, (m) => m.t === 'join' && m.name === 'Gost', 'join Gost');
  assert.equal(j.fp, null);
});

test('taklit: imzasiz, baska anahtarla, eski nonce ile ya da bozuk pub ile auth reddedilir (4003)', async (t) => {
  const s = await setup(t);
  const V = generateIdentity(); // taklit edilen
  const X = generateIdentity(); // saldirgan
  const attempts = [
    (h) => ({ name: 'Ali', password: PW, pub: V.publicKey }), // imzasiz
    (h) => ({ name: 'Ali', password: PW, pub: V.publicKey, sig: sign(X.privateJwk, authMessage(h.nonce, 'Ali')) }),
    (h) => ({ name: 'Ali', password: PW, pub: V.publicKey, sig: sign(V.privateJwk, authMessage('eski-nonce', 'Ali')) }),
    (h) => ({ name: 'Ali', password: PW, pub: 'kisa', sig: sign(V.privateJwk, authMessage(h.nonce, 'Ali')) }),
  ];
  for (const mk of attempts) {
    const c = await s.open();
    const h = await waitFor(c, (m) => m.t === 'hello', 'hello');
    send(c, Object.assign({ t: 'auth' }, mk(h)));
    const e = await waitFor(c, (m) => m.t === 'err', 'err auth');
    assert.equal(e.code, 'auth');
    assert.equal(e.text, 'Kimlik dogrulanamadi');
    assert.equal((await c.closed).code, 4003);
  }
});

test('ayni kimlik ikinci baglantida reddedilir (4009), ad farkli olsa bile', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  await idLogin(s, 'Ali', A);
  const c = await s.open();
  const h = await waitFor(c, (m) => m.t === 'hello', 'hello');
  send(c, {
    t: 'auth',
    name: 'Ali2',
    password: PW,
    pub: A.publicKey,
    sig: sign(A.privateJwk, authMessage(h.nonce, 'Ali2')),
  });
  assert.equal((await waitFor(c, (m) => m.t === 'err')).code, 'name');
  assert.equal((await c.closed).code, 4009);
});

test('ayrilinca kimlik serbest kalir (ayni anahtarla yeniden girilir)', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const ali = await idLogin(s, 'Ali', A);
  const observer = await s.loggedIn('Gozlemci');
  ali.c.ws.close();
  assert.equal((await waitFor(observer.c, (m) => m.t === 'leave', 'leave')).name, 'Ali');
  const again = await idLogin(s, 'Ali', A);
  assert.equal(again.fp, ali.fp);
});

test('freq yalniz hedefe gider (from, fp, pub, ts, sig); ucuncu istemci almaz; imza istemcide dogrulanir', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const ali = await idLogin(s, 'Ali', A);
  const bob = await idLogin(s, 'Bob', B);
  const { c: cem, key: cemKey } = await s.loggedIn('Cem');
  const ts = s.clock.now();
  send(ali.c, {
    t: 'freq',
    k: ali.key,
    to: 'Bob',
    ts,
    sig: sign(A.privateJwk, freqMessage(ali.fp, bob.fp, ts)),
  });
  const f = await waitFor(bob.c, (m) => m.t === 'freq', 'freq');
  assert.equal(f.from, 'Ali');
  assert.equal(f.fp, ali.fp);
  assert.equal(f.pub, A.publicKey);
  assert.equal(f.ts, ts);
  assert.equal(f.k, undefined, 'oturum anahtari iletilmemeli');
  assert.equal(verify(f.pub, freqMessage(f.fp, bob.fp, f.ts), f.sig), true);
  await sync(cem, cemKey);
  assert.equal(cem.inbox.some((m) => m.t === 'freq'), false, 'Cem freq almamali');
  assert.equal(ali.c.inbox.some((m) => m.t === 'freq'), false, 'gonderen freq almamali');
});

test('freq: kimliksiz gonderen ve kimliksiz hedef reddedilir (format)', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const ali = await idLogin(s, 'Ali', A);
  const g = await s.loggedIn('Gost');
  const ts = s.clock.now();
  send(g.c, { t: 'freq', k: g.key, to: 'Ali', ts, sig: 'abc' });
  assert.equal((await waitFor(g.c, (m) => m.t === 'err', 'err gonderen')).code, 'format');
  send(ali.c, { t: 'freq', k: ali.key, to: 'Gost', ts, sig: 'abc' });
  assert.equal((await waitFor(ali.c, (m) => m.t === 'err', 'err hedef')).code, 'format');
});

test('freq: bozuk ts/sig ve hello istemciden -> err format (ihlal sayaci 3 dolmadan)', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const ali = await idLogin(s, 'Ali', A);
  const bob = await idLogin(s, 'Bob', B);
  const ts = s.clock.now();
  send(ali.c, { t: 'freq', k: ali.key, to: 'Bob', ts: 'x', sig: 'abc' });
  assert.equal((await waitFor(ali.c, (m) => m.t === 'err')).code, 'format');
  send(ali.c, { t: 'freq', k: ali.key, to: 'Bob', ts, sig: 'x'.repeat(101) });
  assert.equal((await waitFor(ali.c, (m) => m.t === 'err')).code, 'format');
  send(bob.c, { t: 'hello', k: bob.key });
  assert.equal((await waitFor(bob.c, (m) => m.t === 'err')).code, 'format');
  send(bob.c, { t: 'fresp', k: bob.key, to: 'Ali', ts, sig: 'abc', ok: 'evet' });
  assert.equal((await waitFor(bob.c, (m) => m.t === 'err')).code, 'format');
  await sync(bob.c, bob.key);
  assert.equal(bob.c.inbox.some((m) => m.t === 'freq' || m.t === 'fresp'), false);
});

test('freq hizi: 5 sn bekleme (cooldown + retry 5000); kisi basina 10 istek, 11. rate', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const ali = await idLogin(s, 'Ali', A);
  const bob = await idLogin(s, 'Bob', B);
  const mk = () => {
    const ts = s.clock.now();
    return { t: 'freq', k: ali.key, to: 'Bob', ts, sig: sign(A.privateJwk, freqMessage(ali.fp, bob.fp, ts)) };
  };
  send(ali.c, mk());
  await waitFor(bob.c, (m) => m.t === 'freq', 'freq 1');
  send(ali.c, mk());
  const cd = await waitFor(ali.c, (m) => m.t === 'err', 'cooldown');
  assert.equal(cd.code, 'cooldown');
  assert.equal(cd.retry, LIMITS.FREQ_COOLDOWN);
  for (let i = 1; i < LIMITS.FREQ_PER_TARGET; i++) {
    s.clock.advance(LIMITS.FREQ_COOLDOWN);
    send(ali.c, mk());
    await waitFor(bob.c, (m) => m.t === 'freq', `freq ${i + 1}`);
  }
  s.clock.advance(LIMITS.FREQ_COOLDOWN);
  send(ali.c, mk());
  const rt = await waitFor(ali.c, (m) => m.t === 'err', 'rate');
  assert.equal(rt.code, 'rate');
  assert.equal(rt.retry, undefined);
});

test('fresp: yalniz hedefe gider; kova kapasitesi 5, 6. yanit rate (retry ile)', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const ali = await idLogin(s, 'Ali', A);
  const bob = await idLogin(s, 'Bob', B);
  const { c: cem, key: cemKey } = await s.loggedIn('Cem');
  const ts = s.clock.now();
  const mk = (ok) => ({
    t: 'fresp',
    k: bob.key,
    to: 'Ali',
    ts,
    ok,
    sig: sign(B.privateJwk, frespMessage(bob.fp, ali.fp, ts, ok)),
  });
  for (let i = 0; i < 5; i++) send(bob.c, mk(true));
  await sync(bob.c, bob.key);
  send(bob.c, mk(false));
  const e = await waitFor(bob.c, (m) => m.t === 'err', 'rate fresp');
  assert.equal(e.code, 'rate');
  assert.ok(e.retry > 0);
  await sync(ali.c, ali.key);
  const rs = ali.c.inbox.filter((m) => m.t === 'fresp');
  assert.equal(rs.length, 5);
  assert.equal(rs[0].from, 'Bob');
  assert.equal(rs[0].fp, bob.fp);
  assert.equal(rs[0].pub, B.publicKey);
  assert.equal(rs[0].ok, true);
  assert.equal(verify(rs[0].pub, frespMessage(rs[0].fp, ali.fp, rs[0].ts, true), rs[0].sig), true);
  await sync(cem, cemKey);
  assert.equal(cem.inbox.some((m) => m.t === 'fresp'), false);
});

test('engel: engelleyen kisiye freq sessizce duser (gonderene hata yok); engel kalkinca gecer', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const ali = await idLogin(s, 'Ali', A);
  const bob = await idLogin(s, 'Bob', B);
  send(bob.c, { t: 'block', k: bob.key, name: 'Ali', on: true });
  await sync(bob.c, bob.key);
  const ts1 = s.clock.now();
  send(ali.c, { t: 'freq', k: ali.key, to: 'Bob', ts: ts1, sig: sign(A.privateJwk, freqMessage(ali.fp, bob.fp, ts1)) });
  await sync(ali.c, ali.key);
  await sync(bob.c, bob.key);
  assert.equal(bob.c.inbox.some((m) => m.t === 'freq'), false, 'engelliyken freq gelmemeli');
  assert.equal(ali.c.inbox.some((m) => m.t === 'err'), false, 'gondericiye hata donmemeli');

  send(bob.c, { t: 'block', k: bob.key, name: 'Ali', on: false });
  await sync(bob.c, bob.key);
  s.clock.advance(LIMITS.FREQ_COOLDOWN);
  const ts2 = s.clock.now();
  send(ali.c, { t: 'freq', k: ali.key, to: 'Bob', ts: ts2, sig: sign(A.privateJwk, freqMessage(ali.fp, bob.fp, ts2)) });
  assert.equal((await waitFor(bob.c, (m) => m.t === 'freq', 'freq sonrasi')).fp, ali.fp);
});

test('engel fp ile (cevrimdisi dahil): kendi fp engellenemez, misafir/bilinmeyen ad reddedilir, 50 sinir', async (t) => {
  // Cerceve kovasi bu testte yuksek: 51 engelleme istegi tek baglantidan gelir.
  const s = await setup(t, { limits: { FRAME_BURST: 1000, FRAME_PER_SEC: 1000 } });
  const B = generateIdentity();
  const bob = await idLogin(s, 'Bob', B);
  const hex = (i) => i.toString(16).padStart(16, '0');
  for (let i = 0; i < LIMITS.BLOCK_MAX; i++) {
    send(bob.c, { t: 'block', k: bob.key, fp: hex(i), on: true });
  }
  await sync(bob.c, bob.key);
  assert.equal(bob.c.inbox.some((m) => m.t === 'err'), false, '50 engel hatasiz kabul');

  send(bob.c, { t: 'block', k: bob.key, fp: hex(LIMITS.BLOCK_MAX), on: true });
  assert.equal((await waitFor(bob.c, (m) => m.t === 'err', 'liste dolu')).code, 'format');

  send(bob.c, { t: 'block', k: bob.key, fp: bob.fp, on: true });
  assert.equal((await waitFor(bob.c, (m) => m.t === 'err', 'kendi fp')).code, 'format');

  const g = await s.loggedIn('Gost');
  send(bob.c, { t: 'block', k: bob.key, name: 'Gost', on: true });
  assert.equal((await waitFor(bob.c, (m) => m.t === 'err', 'misafir')).code, 'format');
  send(bob.c, { t: 'block', k: bob.key, name: 'Yok', on: true });
  assert.equal((await waitFor(bob.c, (m) => m.t === 'err', 'yok')).code, 'nouser');
  await sync(g.c, g.key);

  // Kaldirma yer acar
  send(bob.c, { t: 'block', k: bob.key, fp: hex(0), on: false });
  send(bob.c, { t: 'block', k: bob.key, fp: hex(LIMITS.BLOCK_MAX), on: true });
  await sync(bob.c, bob.key);
  assert.equal(bob.c.inbox.some((m) => m.t === 'err'), false, 'kaldirdiktan sonra ekleme kabul');
});

test('engel: ayni baglantida fp engelliyken hedef fp ile freq dusurulur', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const ali = await idLogin(s, 'Ali', A);
  const bob = await idLogin(s, 'Bob', B);
  send(bob.c, { t: 'block', k: bob.key, fp: ali.fp, on: true });
  await sync(bob.c, bob.key);
  const ts = s.clock.now();
  send(ali.c, { t: 'freq', k: ali.key, to: 'Bob', ts, sig: sign(A.privateJwk, freqMessage(ali.fp, bob.fp, ts)) });
  await sync(ali.c, ali.key);
  await sync(bob.c, bob.key);
  assert.equal(bob.c.inbox.some((m) => m.t === 'freq'), false);
});
