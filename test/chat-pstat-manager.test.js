'use strict';
// Calistir: node --test test/chat-pstat-manager.test.js
// Yonetici: cevrimdisi kapisi, arkadaslara durum gonderme kosullari, zamanlayici, alma, eski sunucu.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { once } = require('events');
const childProcess = require('child_process');
const { WebSocket, WebSocketServer } = require('ws');
const { createChatManager } = require('../src/main/chat/chat-manager');
const { createChatServer } = require('../src/main/chat/chat-server');
const { generateIdentity, fingerprint, sign, verify, authMessage, pstatMessage } = require('../src/main/chat/chat-identity');
const { pstatPayload } = require('../src/main/chat/chat-protocol');

const ROOT = path.join(__dirname, '..');
const PROC = path.join(ROOT, 'src/main/chat/chat-server-proc.js');
const TMP_ROOT = path.join(require('os').tmpdir(), 'dc-.tmp-chat-pstat-mgr');
const PW = 'test-sifre-mgr-pstat-01';
const VID = 'dQw4w9WgXcQ';
const OFFLINE = 'Çevrimdışısın: Ayarlar > Sohbet’ten durumunu değiştir';
const THREE_MIN = 3 * 60 * 1000;

const managers = [];
const servers = [];
const wsServers = [];
let dirSeq = 0;

after(async () => {
  for (const m of managers) {
    try { await m.shutdown(); } catch { /* temizlik */ }
  }
  for (const s of servers) {
    try { await s.stop(); } catch { /* temizlik */ }
  }
  for (const w of wsServers) {
    try { await new Promise((r) => w.close(() => r())); } catch { /* temizlik */ }
  }
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch { /* temizlik */ }
});

function person(name) {
  const id = generateIdentity();
  return { name, id, fp: fingerprint(id.publicKey) };
}

function friendOf(p) {
  return { fp: p.fp, name: p.name, pub: p.id.publicKey };
}

// Kimlik ve arkadaslik dosyalari olan gecici veri klasoru
function mkDir(me, friends = []) {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const d = path.join(TMP_ROOT, 'd-' + (++dirSeq));
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'chat-identity.json'), JSON.stringify({ publicKey: me.id.publicKey, privateJwk: me.id.privateJwk }));
  fs.writeFileSync(path.join(d, 'chat-friends.json'), JSON.stringify({ friends: friends.map((f) => ({ ...f, since: 1 })), blocked: [] }));
  return d;
}

function makeA(dir, o = {}) {
  const m = createChatManager({
    emit: o.emit || (() => {}),
    userDataDir: dir,
    WebSocket,
    forkServer: o.forkServer,
    getPresence: o.getPresence || (() => 'friends'),
    getShare: o.getShare || (() => ({ session: true, music: false })),
    getSession: o.getSession || (() => ({ cur: 120, tot: 300 })),
    setTimer: o.setTimer,
    clearTimer: o.clearTimer,
  });
  managers.push(m);
  return m;
}

// Gercek sunucu (surec disi degil, ayni surec); port 0
async function startServer() {
  const srv = createChatServer({ password: PW, host: '127.0.0.1', port: 0 });
  const { port } = await srv.start();
  servers.push(srv);
  return { srv, url: `ws://127.0.0.1:${port}` };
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

function waitUntil(fn, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeout;
    (async function poll() {
      if (await fn()) return resolve(true);
      if (Date.now() > deadline) return reject(new Error('zaman asimi'));
      setTimeout(poll, 10);
    })();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ham istemci: kimlikli giris (welcome gelene kadar). Donus: {c, key, fp}
async function idLogin(url, who) {
  const ws = new WebSocket(url, { perMessageDeflate: false });
  const c = { ws, inbox: [], key: null };
  ws.on('error', () => {});
  ws.on('message', (d) => c.inbox.push(JSON.parse(d.toString('utf8'))));
  await once(ws, 'open');
  const h = await waitFor(c, (m) => m.t === 'hello', 'hello');
  send(c, { t: 'auth', name: who.name, password: PW, pub: who.id.publicKey, sig: sign(who.id.privateJwk, authMessage(h.nonce, who.name)) });
  const w = await waitFor(c, (m) => m.t === 'welcome', 'welcome');
  c.key = w.key;
  return { c, key: w.key, fp: w.fp };
}

// Sanal saat: Date.now ileri alinabilir, ama gercek zamanla akmaya devam eder (bekleme dongleri takilmaz).
function fakeClock(t) {
  const real = Date.now;
  let offset = 0;
  Date.now = () => real() + offset;
  t.after(() => { Date.now = real; });
  return { advance: (ms) => { offset += ms; } };
}

// Odada 'Ayse' (A, arkadaslari friends) ve isteğe bagli 'Mehmet' (B, ham istemci)
async function caseRun(o = {}) {
  const me = person('Ayse');
  const bob = person('Mehmet');
  const { srv, url } = await startServer();
  const evs = [];
  const friends = o.friends === undefined ? [bob] : o.friends;
  const B = o.noBob ? null : await idLogin(url, bob);
  const A = makeA(mkDir(me, friends.map(friendOf)), {
    emit: (e) => evs.push(e),
    getPresence: o.presence ? () => o.presence : undefined,
    getShare: o.share ? () => o.share : undefined,
    getSession: 'session' in o ? () => o.session : undefined,
    setTimer: o.setTimer,
    clearTimer: o.clearTimer,
  });
  const j = await A.join({ address: url, password: PW, name: 'Ayse' });
  assert.equal(j.ok, true, j.error);
  return { me, bob, srv, url, B, A, evs };
}

// ---------- cevrimdisi kapisi ----------

test('cevrimdisi: join/serverStart/tunnelStart/openChat reddedilir (ayni hata metni)', async () => {
  const me = person('Ayse');
  const m = makeA(mkDir(me), { getPresence: () => 'offline' });
  assert.equal((await m.join({ address: 'ws://127.0.0.1:1', password: 'x', name: 'Ayse' })).error, OFFLINE);
  assert.equal((await m.serverStart({ lan: false })).error, OFFLINE);
  assert.equal((await m.tunnelStart({})).error, OFFLINE);
  assert.equal((await m.openChat({ name: 'Ayse' })).error, OFFLINE);
  const st = (await m.state()).state;
  assert.equal(st.server.running, false);
  assert.equal(st.client.status, 'off');
});

test('applyPresence: cevrimdisi olunca acik istemci, sunucu ve tunel kapanir; degilse dokunmaz', async () => {
  const me = person('Ayse');
  let pres = 'friends';
  const evs = [];
  const m = makeA(mkDir(me), { emit: (e) => evs.push(e), getPresence: () => pres, forkServer: () => childProcess.fork(PROC, [], { env: { ...process.env }, execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true }) });
  const open = await m.openChat({ name: 'Ayse', lan: false });
  assert.equal(open.ok, true, open.error);
  assert.equal((await m.applyPresence()).closed, false, 'friends iken dokunmaz');
  assert.equal((await m.state()).state.server.running, true);
  pres = 'offline';
  const r = await m.applyPresence();
  assert.equal(r.ok, true);
  assert.equal(r.closed, true);
  const st = (await m.state()).state;
  assert.equal(st.server.running, false);
  assert.equal(st.client.status, 'off');
  assert.equal(evs.some((e) => e.type === 'sys'), true, 'bildirim olayi');
  assert.equal((await m.join({ address: 'ws://127.0.0.1:1', password: 'x', name: 'Ayse' })).error, OFFLINE);
});

// ---------- gonderme kosullari ----------

test('gonderme: friends + oturum paylasimi -> arkadas odada, imzali sess (np yok) alir', async () => {
  const r = await caseRun({});
  const f = await waitFor(r.B.c, (m) => m.t === 'pstat', 'pstat');
  assert.equal(f.from, 'Ayse');
  assert.equal(f.fp, r.me.fp);
  assert.deepEqual(f.sess, { cur: 120, tot: 300 });
  assert.equal('np' in f, false);
  assert.equal(verify(r.me.id.publicKey, pstatMessage(r.me.fp, r.bob.fp, f.ts, pstatPayload(f.sess, null)), f.sig), true);
});

test('gonderme: hidden iken hic gitmez (baglanti acik kalir)', async () => {
  const r = await caseRun({ presence: 'hidden', share: { session: true, music: true } });
  await r.A.setNowPlaying({ id: VID, name: 'Parca' });
  await sleep(200);
  assert.equal(r.B.c.inbox.some((m) => m.t === 'pstat'), false);
  assert.equal((await r.A.state()).state.client.status, 'on');
});

test('gonderme: paylasim kapaliyken (ikisi de) hic gitmez', async () => {
  const r = await caseRun({ share: { session: false, music: false } });
  await sleep(200);
  assert.equal(r.B.c.inbox.some((m) => m.t === 'pstat'), false);
});

test('gonderme: oturum paylasimi acik ama oturum yok (null) ise gitmez', async () => {
  const r = await caseRun({ share: { session: true, music: false }, session: null });
  await sleep(200);
  assert.equal(r.B.c.inbox.some((m) => m.t === 'pstat'), false);
});

test('gonderme: arkadas olmayan odadaki kisiye gitmez', async () => {
  const r = await caseRun({ friends: [] });
  await sleep(200);
  assert.equal(r.B.c.inbox.some((m) => m.t === 'pstat'), false);
});

test('gonderme: muzik paylasimi (np) yalniz acikken; yerel yol reddedilir ve np gitmez', async () => {
  const on = await caseRun({ share: { session: false, music: true }, session: null });
  const np = { id: VID, name: 'Parca', pos: 3 };
  assert.deepEqual(await on.A.setNowPlaying(np), { ok: true });
  const f = await waitFor(on.B.c, (m) => m.t === 'pstat' && m.np, 'np');
  assert.deepEqual(f.np, np);
  assert.equal('sess' in f, false, 'oturum paylasimi kapali');
  assert.equal(verify(on.me.id.publicKey, pstatMessage(on.me.fp, on.bob.fp, f.ts, pstatPayload(null, np)), f.sig), true);

  const off = await caseRun({ share: { session: false, music: false }, session: null });
  assert.deepEqual(await off.A.setNowPlaying(np), { ok: true }, 'kayit kabul, gonderim yok');
  await sleep(150);
  assert.equal(off.B.c.inbox.some((m) => m.t === 'pstat'), false);

  const leak = await caseRun({ share: { session: false, music: true }, session: null });
  const bad = await leak.A.setNowPlaying({ id: VID, name: 'C:\\Users\\deniz\\muzik.mp3' });
  assert.equal(bad.ok, false);
  await sleep(150);
  assert.equal(leak.B.c.inbox.some((m) => m.t === 'pstat' && m.np), false);
});

test('zamanlayici ve tekrar kurali: 60 sn; ayni icerik 5 sn icinde gitmez; parca degisince hemen; leave temizler', async (t) => {
  const clock = fakeClock(t);
  const timers = [];
  const r = await caseRun({
    share: { session: true, music: true },
    setTimer: (fn, ms) => {
      const h = { fn, ms, cleared: false };
      timers.push(h);
      return h;
    },
    clearTimer: (h) => {
      if (h) h.cleared = true;
    },
  });
  await waitFor(r.B.c, (m) => m.t === 'pstat', 'ilk');
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 60 * 1000);
  timers[0].fn();
  await sleep(150);
  assert.equal(r.B.c.inbox.some((m) => m.t === 'pstat'), false, 'ayni icerik 5 sn icinde gitmemeli');
  clock.advance(5001);
  timers[0].fn();
  await waitFor(r.B.c, (m) => m.t === 'pstat', 'sure sonrasi');
  const np = { id: VID, name: 'Parca' };
  assert.equal((await r.A.setNowPlaying(np)).ok, true);
  const f = await waitFor(r.B.c, (m) => m.t === 'pstat' && m.np, 'parca');
  assert.deepEqual(f.np, np);
  await r.A.leave();
  assert.equal(timers[0].cleared, true, 'leave zamanlayiciyi temizler');
});

test('odaya sonradan giren arkadasa durum gider', async () => {
  const r = await caseRun({ noBob: true });
  const bob = r.bob;
  const B = await idLogin(r.url, bob);
  const f = await waitFor(B.c, (m) => m.t === 'pstat', 'sonradan giren');
  assert.equal(f.from, 'Ayse');
  assert.deepEqual(f.sess, { cur: 120, tot: 300 });
});

// ---------- alma ----------

test('alma: arkadasin durumu dogrulanir, olay ve snapshot olur; pub/imza disari cikmaz; suresi dolunca ve ayrilinca silinir', async (t) => {
  const clock = fakeClock(t);
  const r = await caseRun({ share: { session: false, music: false } });
  const sess = { cur: 50, tot: 70 };
  const np = { id: VID, name: 'Parca', pos: 4 };
  const send1 = (ts, s, n, signer = r.bob, sigSess = s, sigNp = n) => {
    const canon = pstatPayload(sigSess, sigNp);
    const frame = { t: 'pstat', k: r.B.key, to: 'Ayse', ts, sig: sign(signer.id.privateJwk, pstatMessage(signer.fp, r.me.fp, ts, canon)) };
    if (s) frame.sess = s;
    if (n) frame.np = n;
    send(r.B.c, frame);
  };
  send1(Date.now(), sess, np);
  await waitUntil(() => r.evs.some((e) => e.type === 'pstat'));
  const ev = r.evs.find((e) => e.type === 'pstat');
  assert.equal(ev.fp, r.bob.fp);
  assert.equal(ev.name, 'Mehmet');
  assert.deepEqual(ev.sess, sess);
  assert.deepEqual(ev.np, np);
  let st = (await r.A.state()).state;
  assert.equal(st.friendStatus.length, 1);
  assert.deepEqual(st.friendStatus[0], { fp: r.bob.fp, name: 'Mehmet', sess, np });
  assert.equal('pub' in st.friendStatus[0], false);
  assert.equal('sig' in st.friendStatus[0], false);

  // Arkadas olmayan (Cem) gonderirse yok sayilir
  const cem = person('Cem');
  const cemB = await idLogin(r.url, cem);
  const ts2 = Date.now();
  send(cemB.c, { t: 'pstat', k: cemB.key, to: 'Ayse', ts: ts2, sig: sign(cem.id.privateJwk, pstatMessage(cem.fp, r.me.fp, ts2, pstatPayload({ cur: 1, tot: 1 }, null))), sess: { cur: 1, tot: 1 } });
  await sleep(150);
  st = (await r.A.state()).state;
  assert.equal(st.friendStatus.some((x) => x.name === 'Cem'), false, 'arkadas olmayan kabul edilmez');

  // Imzasi bozuk (icerik degistirilmis) cerceve: yok sayilir, eski durum kalir
  send1(Date.now(), { cur: 999, tot: 999 }, null, r.bob, { cur: 1, tot: 1 }, null);
  await sleep(150);
  st = (await r.A.state()).state;
  assert.deepEqual(st.friendStatus[0].sess, sess, 'bozuk imza kabul edilmez');

  // 3 dk gecince silinir
  clock.advance(THREE_MIN + 1000);
  st = (await r.A.state()).state;
  assert.equal(st.friendStatus.length, 0, 'suresi dolan durum silinir');

  // Arkadas odadan ayrilinca durum silinir
  send1(Date.now(), sess, null);
  await waitUntil(async () => (await r.A.state()).state.friendStatus.length === 1);
  r.B.c.ws.close();
  await waitUntil(async () => (await r.A.state()).state.friendStatus.length === 0);
});

// ---------- eski sunucu ('format' hatasi) ----------

// Sahte sunucu. mode 'old': pstat'a 'format' hatasi doner; 'new': hata donmez (pong yanit verir).
async function fakeServer(mode, peers, meFp) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  wsServers.push(wss);
  await once(wss, 'listening');
  const seen = [];
  wss.on('connection', (ws) => {
    ws.on('error', () => {});
    ws.send(JSON.stringify({ t: 'hello', nonce: crypto.randomBytes(24).toString('base64url') }));
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.t === 'auth') {
        ws.send(JSON.stringify({ t: 'welcome', key: 'k'.repeat(24), name: m.name, fp: meFp, users: [m.name], peers, owner: null, limits: { text: 500 } }));
      } else if (m.t === 'ping') {
        ws.send(JSON.stringify({ t: 'pong' }));
      } else if (m.t === 'pstat') {
        seen.push(m);
        if (mode === 'old') ws.send(JSON.stringify({ t: 'err', code: 'format', text: 'Bilinmeyen istek' }));
      }
    });
  });
  return { url: `ws://127.0.0.1:${wss.address().port}`, seen };
}

test('eski sunucu: pstat icin format hatasi gelince bu baglantida durum bir daha gonderilmez; hata olayi yok', async () => {
  const me = person('Ayse');
  const bob = person('Mehmet');
  const fake = await fakeServer('old', [{ name: 'Mehmet', fp: bob.fp }], me.fp);
  const evs = [];
  const timers = [];
  const A = makeA(mkDir(me, [friendOf(bob)]), {
    emit: (e) => evs.push(e),
    getShare: () => ({ session: true, music: true }),
    setTimer: (fn, ms) => {
      const h = { fn, ms };
      timers.push(h);
      return h;
    },
    clearTimer: () => {},
  });
  const j = await A.join({ address: fake.url, password: PW, name: 'Ayse' });
  assert.equal(j.ok, true, j.error);
  await sleep(150);
  assert.equal(fake.seen.length, 1, 'ilk cerceve');
  assert.equal(evs.some((e) => e.type === 'err'), false, 'format hatasi kullaniciya gosterilmez');
  // Parca degisimi, zamanlayici: bu baglantida yeniden gonderilmez
  await A.setNowPlaying({ id: VID, name: 'Parca' });
  timers[0].fn();
  await sleep(150);
  assert.equal(fake.seen.length, 1, 'eski sunucuya ikinci kez gonderilmemeli');
  assert.equal((await A.state()).state.client.status, 'on', 'baglanti kopmaz');
});

test('yeni sunucu: pong ile dogrulanir; birden cok arkadasa her biri bir kez gider', async () => {
  const me = person('Ayse');
  const bob = person('Mehmet');
  const cem = person('Cem');
  const fake = await fakeServer('new', [{ name: 'Mehmet', fp: bob.fp }, { name: 'Cem', fp: cem.fp }], me.fp);
  const A = makeA(mkDir(me, [friendOf(bob), friendOf(cem)]), { getShare: () => ({ session: true, music: false }) });
  const j = await A.join({ address: fake.url, password: PW, name: 'Ayse' });
  assert.equal(j.ok, true, j.error);
  await waitUntil(() => fake.seen.length === 2);
  await sleep(100);
  assert.deepEqual(fake.seen.map((m) => m.to).sort(), ['Cem', 'Mehmet']);
});
