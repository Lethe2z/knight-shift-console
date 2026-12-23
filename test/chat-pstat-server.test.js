'use strict';
// Calistir: node --test test/chat-pstat-server.test.js
// Sunucu: pstat yalniz hedefe iletilir; hedef yok/kendi/engel/sessize alma sessizce atilir; hiz siniri.
const test = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const { createChatServer } = require('../src/main/chat/chat-server');
const { LIMITS, pstatPayload } = require('../src/main/chat/chat-protocol');
const { generateIdentity, fingerprint, sign, verify, authMessage, pstatMessage } = require('../src/main/chat/chat-identity');

const PW = 'test-sifre-pstat-0123';
const VID = 'dQw4w9WgXcQ';

function makeClock() {
  let t = 1_000_000;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

async function setup(t) {
  const clock = makeClock();
  const srv = createChatServer({ password: PW, host: '127.0.0.1', port: 0, now: clock.now });
  const { port } = await srv.start();
  const url = `ws://127.0.0.1:${port}`;
  const sockets = [];
  t.after(async () => {
    for (const ws of sockets) ws.terminate();
    await srv.stop();
  });

  function connect() {
    const ws = new WebSocket(url, { perMessageDeflate: false });
    sockets.push(ws);
    const c = { ws, inbox: [] };
    c.opened = new Promise((res, rej) => {
      ws.once('open', res);
      ws.once('error', rej);
    });
    c.opened.catch(() => {});
    ws.on('error', () => {});
    ws.on('message', (d) => c.inbox.push(JSON.parse(d.toString('utf8'))));
    return c;
  }

  // Kimlikli giris: welcome gelince {c, key, fp}
  async function idLogin(name, id) {
    const c = connect();
    await c.opened;
    const h = await waitFor(c, (m) => m.t === 'hello', 'hello');
    send(c, { t: 'auth', name, password: PW, pub: id.publicKey, sig: sign(id.privateJwk, authMessage(h.nonce, name)) });
    const w = await waitFor(c, (m) => m.t === 'welcome', 'welcome');
    c.key = w.key;
    return { c, key: w.key, fp: w.fp, id, name };
  }

  // Misafir (kimliksiz) giris
  async function guestLogin(name) {
    const c = connect();
    await c.opened;
    await waitFor(c, (m) => m.t === 'hello', 'hello');
    send(c, { t: 'auth', name, password: PW });
    const w = await waitFor(c, (m) => m.t === 'welcome', 'welcome');
    c.key = w.key;
    return { c, key: w.key, fp: null, name };
  }

  return { srv, clock, idLogin, guestLogin };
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
      if (Date.now() > deadline) return reject(new Error(`zaman asimi: ${label} | gelen: ${JSON.stringify(c.inbox)}`));
      setTimeout(poll, 5);
    })();
  });
}

// Sunucunun bu noktaya kadarki cerceveleri islemesini bekler (pong ile senkron).
async function sync(c) {
  send(c, { t: 'ping', k: c.key });
  await waitFor(c, (m) => m.t === 'pong', 'pong');
}

// Imzali pstat cercevesi (istemci tarafi gibi)
function pstatFrame(from, toName, ts, sess, np) {
  const canon = pstatPayload(sess || null, np || null);
  const f = { t: 'pstat', k: from.key, to: toName, ts, sig: sign(from.id.privateJwk, pstatMessage(from.fp, toFpOf(toName), ts, canon)) };
  if (sess) f.sess = sess;
  if (np) f.np = np;
  return f;
}
// Test yardimcisi: hedef fp'yi alici kaydindan almak icin global harita (her test kendi kaydini kurar)
const fpByName = new Map();
function toFpOf(name) {
  return fpByName.get(name);
}

test('pstat yalniz hedefe gider; alan dogrulanmis haliyle (from/fp/pub/ts/sig/sess/np); k iletilmez', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const C = generateIdentity();
  const ali = await s.idLogin('Ali', A);
  const bob = await s.idLogin('Bob', B);
  const cem = await s.idLogin('Cem', C);
  fpByName.set('Bob', bob.fp);
  const ts = s.clock.now();
  const sess = { cur: 600, tot: 900 };
  const np = { id: VID, name: 'Bir Parca', pos: 12 };
  send(ali.c, pstatFrame(ali, 'Bob', ts, sess, np));
  const f = await waitFor(bob.c, (m) => m.t === 'pstat', 'pstat');
  assert.equal(f.from, 'Ali');
  assert.equal(f.fp, ali.fp);
  assert.equal(f.pub, A.publicKey);
  assert.equal(f.ts, ts);
  assert.deepEqual(f.sess, sess);
  assert.deepEqual(f.np, np);
  assert.equal(f.k, undefined, 'oturum anahtari iletilmemeli');
  assert.equal(f.to, undefined, 'to iletilmemeli');
  assert.equal(verify(f.pub, pstatMessage(f.fp, bob.fp, f.ts, pstatPayload(f.sess, f.np)), f.sig), true, 'imza alicida dogrulanir');
  await sync(cem.c);
  assert.equal(cem.c.inbox.some((m) => m.t === 'pstat'), false, 'ucuncu kisi almaz');
  await sync(ali.c);
  assert.equal(ali.c.inbox.some((m) => m.t === 'pstat'), false, 'gonderen almaz');
});

test('pstat: sess tek basina; np yoksa iletilen cerceve np icermez', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const ali = await s.idLogin('Ali', A);
  const bob = await s.idLogin('Bob', B);
  fpByName.set('Bob', bob.fp);
  send(ali.c, pstatFrame(ali, 'Bob', s.clock.now(), { cur: 1, tot: 2 }, null));
  const f = await waitFor(bob.c, (m) => m.t === 'pstat', 'pstat');
  assert.deepEqual(f.sess, { cur: 1, tot: 2 });
  assert.equal('np' in f, false);
});

test('pstat: olmayan, kendi ya da kimliksiz hedef sessizce atilir (gonderene hata yok)', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const ali = await s.idLogin('Ali', A);
  const guest = await s.guestLogin('Gost');
  const ts = s.clock.now();
  const sess = { cur: 1, tot: 1 };
  fpByName.set('Yok', '0123456789abcdef');
  send(ali.c, pstatFrame(ali, 'Yok', ts, sess, null));
  send(ali.c, pstatFrame(ali, 'Ali', ts, sess, null));
  send(ali.c, pstatFrame(ali, 'Gost', ts, sess, null));
  await sync(ali.c);
  assert.equal(ali.c.inbox.some((m) => m.t === 'err'), false, 'hata uretilmemeli');
  assert.equal(guest.c.inbox.some((m) => m.t === 'pstat'), false);
});

test('pstat: kimliksiz gonderen ve bozuk cerceve format hatasi (ihlal); fazla alan reddedilir', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const ali = await s.idLogin('Ali', A);
  const bob = await s.idLogin('Bob', B);
  const guest = await s.guestLogin('Gost');
  fpByName.set('Bob', bob.fp);
  const ts = s.clock.now();
  send(guest.c, { t: 'pstat', k: guest.key, to: 'Ali', ts, sig: 'abc', sess: { cur: 1, tot: 1 } });
  assert.equal((await waitFor(guest.c, (m) => m.t === 'err', 'err misafir')).code, 'format');
  // Fazla alan (from) -> format ihlali
  send(ali.c, { ...pstatFrame(ali, 'Bob', ts, { cur: 1, tot: 1 }, null), from: 'Ali' });
  assert.equal((await waitFor(ali.c, (m) => m.t === 'err', 'err fazla alan')).code, 'format');
  // Yol sizintisi iceren ad -> format ihlali
  send(ali.c, pstatFrame(ali, 'Bob', ts, null, { id: VID, name: 'C:\\Users\\deniz\\x.mp3' }));
  assert.equal((await waitFor(ali.c, (m) => m.t === 'err', 'err yol')).code, 'format');
  await sync(bob.c);
  assert.equal(bob.c.inbox.some((m) => m.t === 'pstat'), false);
});

test('pstat hiz siniri: 3 jeton (burst), sonra sessizce atilir; sure gecince yeniden', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const ali = await s.idLogin('Ali', A);
  const bob = await s.idLogin('Bob', B);
  fpByName.set('Bob', bob.fp);
  const sess = { cur: 1, tot: 1 };
  const mk = () => pstatFrame(ali, 'Bob', s.clock.now(), sess, null);
  for (let i = 0; i < LIMITS.PSTAT_BURST + 2; i++) send(ali.c, mk());
  await sync(ali.c);
  const got = () => bob.c.inbox.filter((m) => m.t === 'pstat').length;
  await sync(bob.c);
  assert.equal(got(), LIMITS.PSTAT_BURST, `kova kapasitesi kadar iletilir (${got()})`);
  assert.equal(ali.c.inbox.some((m) => m.t === 'err'), false, 'sessiz: gonderene hata yok');
  // 2 sn sonra bir jeton daha
  s.clock.advance(2000);
  send(ali.c, mk());
  await sync(ali.c);
  await sync(bob.c);
  assert.equal(got(), LIMITS.PSTAT_BURST + 1);
});

test('pstat: hedef engellediyse (fp) ya da sessize aldiysa (ad) iletilmez', async (t) => {
  const s = await setup(t);
  const A = generateIdentity();
  const B = generateIdentity();
  const C = generateIdentity();
  const ali = await s.idLogin('Ali', A);
  const bob = await s.idLogin('Bob', B);
  const cem = await s.idLogin('Cem', C);
  fpByName.set('Bob', bob.fp);
  fpByName.set('Cem', cem.fp);
  const ts = s.clock.now();
  const sess = { cur: 1, tot: 1 };

  // Bob, Ali'yi parmak izi ile engeller
  send(bob.c, { t: 'block', k: bob.key, fp: ali.fp, on: true });
  // Cem, Ali'yi sessize alir
  send(cem.c, { t: 'mute', k: cem.key, name: 'Ali', on: true });
  await sync(bob.c);
  await sync(cem.c);

  send(ali.c, pstatFrame(ali, 'Bob', ts, sess, null));
  send(ali.c, pstatFrame(ali, 'Cem', ts, sess, null));
  await sync(ali.c);
  await sync(bob.c);
  await sync(cem.c);
  assert.equal(bob.c.inbox.some((m) => m.t === 'pstat'), false, 'engelleyen almaz');
  assert.equal(cem.c.inbox.some((m) => m.t === 'pstat'), false, 'sessize alan almaz');

  // Engel kalkinca gecer
  send(bob.c, { t: 'block', k: bob.key, fp: ali.fp, on: false });
  await sync(bob.c);
  s.clock.advance(2000); // hiz kovasi icin
  send(ali.c, pstatFrame(ali, 'Bob', s.clock.now(), sess, null));
  await waitFor(bob.c, (m) => m.t === 'pstat', 'engel kalkinca');
});
