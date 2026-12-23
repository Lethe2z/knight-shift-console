'use strict';
// Iki/uc istemcili entegrasyon (127.0.0.1, gercek sunucu sureci): vitrin paylasimi ve radyo komutu.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const childProcess = require('child_process');
const WebSocket = require('ws');
const { createChatManager } = require('../src/main/chat/chat-manager');
const { generateIdentity, sign, authMessage, vresMessage, digestOf } = require('../src/main/chat/chat-identity');
const V = require('../src/shared/showroom-utils');

const ROOT = path.join(__dirname, '..');
const PROC = path.join(ROOT, 'src/main/chat/chat-server-proc.js');
const TMP_ROOT = path.join(require('os').tmpdir(), 'dc-.tmp-chat-vitrin');
const managers = [];
let dirSeq = 0;
const mkTmp = () => {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const d = path.join(TMP_ROOT, 'd-' + (++dirSeq));
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const track = (m) => { managers.push(m); return m; };
const collector = () => { const evs = []; return { evs, emit: (e) => evs.push(e) }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(20); }
  return false;
}
const stateOf = async (m) => (await m.state()).state;
const waitPeer = (m, name) => waitFor(async () => (await stateOf(m)).client.peers.some((p) => p.name === name));
const realFork = () => childProcess.fork(PROC, [], {
  env: { ...process.env }, execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true,
});

function rawAuthed(url, name, pw, id) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { perMessageDeflate: false, followRedirects: false });
    const got = [];
    ws.on('message', (d) => {
      let m;
      try { m = JSON.parse(d.toString()); } catch { return; }
      got.push(m);
      if (m.t === 'hello') {
        ws.send(JSON.stringify({ t: 'auth', name, password: pw, pub: id.publicKey, sig: sign(id.privateJwk, authMessage(m.nonce, name)) }));
      } else if (m.t === 'welcome') resolve({ ws, key: m.key, welcome: m, got });
    });
    ws.on('error', () => {});
    ws.on('close', (code) => reject(new Error('kapandi ' + code)));
  });
}

after(async () => {
  for (const m of managers) { try { await m.shutdown(); } catch { /* temizlik */ } }
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch { /* temizlik */ }
});

function sampleSummary() {
  let s = V.defaultState();
  s = V.place(s, 'shelf-a', 'kitap', 1).state;
  s = V.place(s, 'floor-a', 'gitar', 6).state;
  return V.buildSummary(s, { level: 7, xp: 700, skin: { knight: 'klasik', chicken: 'klasik' }, tokensTotal: 24000, minutesTotal: 240 }, Date.now());
}

test('vitrin: varsayilan yalniz arkadaslar; gorunurluk acilinca imzali ozet dogrulanip gelir', async () => {
  const cH = collector(); const cA = collector(); const cB = collector();
  let visibility = 'friends';
  const summary = sampleSummary();
  assert.ok(summary);
  const host = track(createChatManager({
    emit: cH.emit, userDataDir: mkTmp(), forkServer: realFork, WebSocket, vitrinServeGapMs: 0,
    vitrinProvider: { visibility: () => visibility, summary: () => summary },
  }));
  assert.equal((await host.openChat({ name: 'Sunucu' })).ok, true);
  const hs = await stateOf(host);
  const A = track(createChatManager({ emit: cA.emit, userDataDir: mkTmp(), WebSocket }));
  const B = track(createChatManager({ emit: cB.emit, userDataDir: mkTmp(), WebSocket }));
  assert.equal((await A.join({ address: hs.server.localUrl, password: hs.server.password, name: 'Ayse' })).ok, true);
  assert.equal((await B.join({ address: hs.server.localUrl, password: hs.server.password, name: 'Mehmet' })).ok, true);
  assert.equal(await waitPeer(A, 'Sunucu'), true);
  assert.equal(await waitPeer(B, 'Sunucu'), true);
  assert.equal((await stateOf(A)).client.peers.find((p) => p.name === 'Sunucu').owner, true);

  // Arkadas degil + varsayilan 'friends': reddedilir (private)
  assert.equal((await A.vitrinGet('Sunucu')).ok, true);
  assert.equal(await waitFor(() => cA.evs.some((e) => e.type === 'vitrin')), true);
  const denied = cA.evs.find((e) => e.type === 'vitrin');
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, 'private');
  assert.equal(denied.summary, null);

  // Herkese acik: baska bir yabanci ozeti alir; icerik beyaz listeli ve ayni
  visibility = 'all';
  assert.equal((await B.vitrinGet('Sunucu')).ok, true);
  assert.equal(await waitFor(() => cB.evs.some((e) => e.type === 'vitrin')), true);
  const got = cB.evs.find((e) => e.type === 'vitrin');
  assert.equal(got.ok, true);
  assert.deepEqual(got.summary, summary);
  assert.equal(got.name, 'Sunucu');

  // Kapali: herkese 'private'
  visibility = 'off';
  await sleep(3100); // sunucu tarafi istek sogumasi (3 sn)
  assert.equal((await B.vitrinGet('Sunucu')).ok, true);
  assert.equal(await waitFor(() => cB.evs.filter((e) => e.type === 'vitrin').length === 2), true);
  assert.equal(cB.evs.filter((e) => e.type === 'vitrin')[1].ok, false);

  // Kendi vitrinini istemek reddedilir; bagli olmayan/bilinmeyen kisi reddedilir
  assert.equal((await B.vitrinGet('Mehmet')).ok, false);
  assert.equal((await B.vitrinGet('Yok')).ok, false);
  await A.leave(); await B.leave(); await host.shutdown();
});

test('vitrin: sahte/istenmemis cevap olay uretmez; gecersiz ozeti sunucu iletmez', async () => {
  const cH = collector(); const cB = collector();
  const host = track(createChatManager({ emit: cH.emit, userDataDir: mkTmp(), forkServer: realFork, WebSocket }));
  assert.equal((await host.openChat({ name: 'Ev' })).ok, true);
  const hs = await stateOf(host);
  const url = hs.server.localUrl; const pw = hs.server.password;
  const B = track(createChatManager({ emit: cB.emit, userDataDir: mkTmp(), WebSocket }));
  assert.equal((await B.join({ address: url, password: pw, name: 'Mehmet' })).ok, true);
  const fpB = (await stateOf(B)).identity.fp;

  const idD = generateIdentity();
  const D = await rawAuthed(url, 'Dedektor', pw, idD);
  const fpD = require('../src/main/chat/chat-identity').fingerprint(idD.publicKey);
  const good = sampleSummary();
  // Gecerli imzali ama B'nin istemedigi cevap: olay yok
  const ts = Date.now();
  const sig = sign(idD.privateJwk, vresMessage(fpD, fpB, ts, digestOf(V.canonical(good))));
  D.ws.send(JSON.stringify({ t: 'vres', k: D.key, to: 'Mehmet', ts, sig, v: good }));
  await sleep(300);
  assert.equal(cB.evs.some((e) => e.type === 'vitrin'), false);

  // Beyaz liste disi alan / HTML iceren kimlik / ayrilmis alan: sunucu reddeder (ihlal), B'ye ulasmaz
  const bads = [
    { ...good, evil: '<img src=x onerror=alert(1)>' },
    { ...good, sk: { k: '<script>', c: 'klasik' } },
    { ...good, sl: { 'shelf-a': 'gitar' } },           // prop turu yuvaya uymuyor
    { ...good, fl: [{ s: 'ayciceegi', st: 9, d: 0, cb: 0 }] },
    { ...good, ct: new Array(50).fill({ s: 'gul', cb: 1 }) },
  ];
  for (const b of bads) D.ws.send(JSON.stringify({ t: 'vres', k: D.key, to: 'Mehmet', ts: Date.now(), sig: 'A'.repeat(86), v: b }));
  await sleep(300);
  assert.equal(cB.evs.some((e) => e.type === 'vitrin'), false);
  assert.ok(D.got.filter((m) => m.t === 'err').length >= 2, 'sunucu ihlal bildirmeli');
  D.ws.close();
  await B.leave(); await host.shutdown();
});

test('radyo: yalniz oda sahibi yayinlar; dinleyici dogrulanmis komutu alir; gec katilan onbellekten alir', async () => {
  const cH = collector(); const cA = collector(); const cC = collector();
  const host = track(createChatManager({ emit: cH.emit, userDataDir: mkTmp(), forkServer: realFork, WebSocket }));
  assert.equal((await host.openChat({ name: 'Sahip' })).ok, true);
  const hs = await stateOf(host);
  const url = hs.server.localUrl; const pw = hs.server.password;
  assert.equal((await stateOf(host)).client.isOwner, true);
  const A = track(createChatManager({ emit: cA.emit, userDataDir: mkTmp(), WebSocket }));
  assert.equal((await A.join({ address: url, password: pw, name: 'Ayse' })).ok, true);
  assert.equal((await stateOf(A)).client.isOwner, false);

  // Dinleyici yayin yapamaz
  assert.equal((await A.radioPublish({ on: true, vid: 'dQw4w9WgXcQ', pos: 5, playing: true })).ok, false);
  // Gecersiz video kimligi (HTML/uzunluk) reddedilir
  assert.equal((await host.radioPublish({ on: true, vid: '<script>x</script>', pos: 5, playing: true })).ok, false);
  assert.equal((await host.radioPublish({ on: true, vid: 'dQw4w9WgXcQ', pos: -3, playing: true })).ok, false);

  // Sahip yayinlar
  assert.equal((await host.radioPublish({ on: true, vid: 'dQw4w9WgXcQ', pos: 12.34, playing: true })).ok, true);
  assert.equal(await waitFor(() => cA.evs.some((e) => e.type === 'radio')), true);
  const ev = cA.evs.find((e) => e.type === 'radio');
  assert.deepEqual({ on: ev.radio.on, vid: ev.radio.vid, pos: ev.radio.pos, playing: ev.radio.playing }, { on: true, vid: 'dQw4w9WgXcQ', pos: 12.3, playing: true });

  // Sahte yayinci (oda sahibi olmayan ham istemci): sunucu reddeder, kimseye ulasmaz
  const idX = generateIdentity();
  const X = await rawAuthed(url, 'Sahtekar', pw, idX);
  X.ws.send(JSON.stringify({ t: 'radio', k: X.key, ts: Date.now(), sig: 'A'.repeat(86), on: true, vid: 'AAAAAAAAAAA', pos: 1, playing: true, seq: 1 }));
  await sleep(300);
  assert.equal(cA.evs.filter((e) => e.type === 'radio').length, 1);
  assert.ok(X.got.some((m) => m.t === 'err'));
  X.ws.close();

  // Gec katilan: onbellekteki acik komutu 'age' ile alir
  const C = track(createChatManager({ emit: cC.emit, userDataDir: mkTmp(), WebSocket }));
  assert.equal((await C.join({ address: url, password: pw, name: 'Cem' })).ok, true);
  assert.equal(await waitFor(() => cC.evs.some((e) => e.type === 'radio')), true);
  const late = cC.evs.find((e) => e.type === 'radio');
  assert.equal(late.radio.vid, 'dQw4w9WgXcQ');
  assert.ok(late.age >= 0);

  // Kapatma komutu
  await sleep(2100); // sunucu radyo kovasi (2 sn'de 1 dolum)
  assert.equal((await host.radioPublish({ on: false })).ok, true);
  assert.equal(await waitFor(() => cA.evs.some((e) => e.type === 'radio' && e.radio.on === false)), true);
  await A.leave(); await C.leave(); await host.shutdown();
});
