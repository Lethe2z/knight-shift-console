'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');
const childProcess = require('child_process');
const WebSocket = require('ws');
const { createChatManager, extractTunnelUrl } = require('../src/main/chat/chat-manager');
const { generateIdentity, sign, authMessage, freqMessage, fingerprint } = require('../src/main/chat/chat-identity');

const ROOT = path.join(__dirname, '..');
const PROC = path.join(ROOT, 'src/main/chat/chat-server-proc.js');
const TMP_ROOT = path.join(require('os').tmpdir(), 'dc-.tmp-chat-friends');
const managers = [];
let dirSeq = 0;

function mkTmp() {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const d = path.join(TMP_ROOT, 'd-' + (++dirSeq));
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function track(m) {
  managers.push(m);
  return m;
}

function collector() {
  const evs = [];
  return { evs, emit: (e) => evs.push(e) };
}

async function waitFor(fn, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Kisinin (ad) yonetici tarafinda cevrimici gorunmesini bekler (join olayi gecikmeli gelir).
function waitPeer(m, name) {
  return waitFor(async () => (await stateOf(m)).client.peers.some((p) => p.name === name));
}

async function stateOf(m) {
  return (await m.state()).state;
}

// Gercek sohbet sunucusu surecleri (testte normal node ile fork)
function realFork() {
  return childProcess.fork(PROC, [], {
    env: { ...process.env },
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    windowsHide: true,
  });
}

// Sahte sunucu surecleri: kill() bayragi izlenir (kapanis temizligi testi)
const forks = [];
function trackedFork(port, pw) {
  return () => {
    const ch = new EventEmitter();
    ch.stderr = new EventEmitter();
    ch.killed = false;
    ch.send = (msg) => {
      if (msg && msg.type === 'start') {
        setImmediate(() => ch.emit('message', { type: 'ready', port, password: pw }));
      }
    };
    ch.kill = () => {
      ch.killed = true;
      setImmediate(() => ch.emit('exit', null, 'SIGTERM'));
    };
    forks.push(ch);
    return ch;
  };
}

function fakeSpawn(list) {
  return (file, args, opts) => {
    const ch = new EventEmitter();
    ch.stdout = new EventEmitter();
    ch.stderr = new EventEmitter();
    ch.killed = false;
    ch.kill = () => {
      ch.killed = true;
    };
    list.push({ file, args, opts, ch });
    return ch;
  };
}

// Ham istemci: hello -> auth (verilen kurucu ile) -> welcome. Donus: {ws, key, welcome}
function rawAuthed(url, name, pw, id) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { perMessageDeflate: false, followRedirects: false });
    ws.on('message', (d) => {
      let m;
      try {
        m = JSON.parse(d.toString());
      } catch {
        return;
      }
      if (m.t === 'hello') {
        ws.send(JSON.stringify({
          t: 'auth', name, password: pw, pub: id.publicKey,
          sig: sign(id.privateJwk, authMessage(m.nonce, name)),
        }));
      } else if (m.t === 'welcome') {
        resolve({ ws, key: m.key, welcome: m });
      }
    });
    ws.on('error', () => {});
    ws.on('close', (code) => reject(new Error('kapandi ' + code)));
  });
}

// Ham auth: hello gelince verilen kurucuyu gonderir; donen Promise kapanis kodunu verir.
function rawAuthCloseCode(url, buildAuth) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { perMessageDeflate: false, followRedirects: false });
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.t === 'hello') ws.send(JSON.stringify(buildAuth(m.nonce)));
    });
    ws.on('error', () => {});
    ws.on('close', (code) => resolve(code));
  });
}

after(async () => {
  for (const m of managers) {
    try {
      await m.shutdown();
    } catch {
      /* temizlik */
    }
  }
  try {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  } catch {
    /* temizlik */
  }
});

// ---------- arkadaslik akisi: gercek sunucu, uc yonetici ----------

test('arkadaslik: istek, kabul, varlik (online), ayrilinca cevrimdisi', async () => {
  const cH = collector();
  const cA = collector();
  const cB = collector();
  const host = track(createChatManager({ emit: cH.emit, userDataDir: mkTmp(), forkServer: realFork, WebSocket }));
  const opened = await host.openChat({ name: 'Sunucu', lan: false });
  assert.equal(opened.ok, true);
  const hs = await stateOf(host);
  const url = hs.server.localUrl;
  const pw = hs.server.password;

  const A = track(createChatManager({ emit: cA.emit, userDataDir: mkTmp(), WebSocket }));
  const B = track(createChatManager({ emit: cB.emit, userDataDir: mkTmp(), WebSocket }));
  assert.equal((await A.join({ address: url, password: pw, name: 'Ayse' })).ok, true);
  assert.equal((await B.join({ address: url, password: pw, name: 'Mehmet' })).ok, true);

  assert.equal(await waitPeer(A, 'Mehmet'), true);
  assert.equal(await waitPeer(B, 'Ayse'), true);
  const fpA = (await stateOf(A)).identity.fp;
  const fpB = (await stateOf(B)).identity.fp;
  assert.match(fpA, /^[0-9a-f]{16}$/);
  assert.notEqual(fpA, fpB);

  // A, B'ye istek gonderir: B olayi alir ve gelen kutusuna girer
  assert.equal((await A.friendRequest('Mehmet')).ok, true);
  assert.equal(await waitFor(() => cB.evs.some((e) => e.type === 'freq' && e.from.fp === fpA)), true);
  const bReq = await stateOf(B);
  assert.equal(bReq.requests.incoming.length, 1);
  assert.equal(bReq.requests.incoming[0].fp, fpA);
  assert.equal(bReq.requests.incoming[0].name, 'Ayse');
  assert.equal('pub' in bReq.requests.incoming[0], false);

  // Kendine ya da ayni kisiye ikinci istek: A tarafinda bekleyen giden var
  assert.equal((await A.friendRequest('Ayse')).ok, false);

  // B kabul eder: B arkadaslara ekler, A olayi alir ve arkadas olur
  assert.equal((await B.friendRespond(fpA, true)).ok, true);
  assert.equal((await stateOf(B)).friends.some((f) => f.fp === fpA), true);
  assert.equal(await waitFor(() => cA.evs.some((e) => e.type === 'fresp' && e.ok === true && e.from.fp === fpB)), true);
  const aState = await stateOf(A);
  assert.equal(aState.friends.some((f) => f.fp === fpB && f.online), true);
  assert.equal(aState.client.peers.find((p) => p.fp === fpB).friend, true);
  assert.equal(aState.requests.outgoing.length, 0);

  // B ayrilir: A tarafinda arkadas cevrimdisi gorunur
  await B.leave();
  assert.equal(await waitFor(async () => {
    const s = await stateOf(A);
    return s.friends.some((f) => f.fp === fpB && f.online === false);
  }), true);

  // Arkadas kaldirma
  assert.equal((await A.friendRemove(fpB)).ok, true);
  assert.equal((await stateOf(A)).friends.length, 0);
  assert.equal((await A.friendRemove(fpB)).ok, false);

  await A.leave();
  await host.shutdown();
});

// ---------- taklit, sahte imza, engel ----------

test('taklit: sifresiz/yanlis imzali auth reddedilir; sahte imzali istek olay uretmez', async () => {
  const cH = collector();
  const cB = collector();
  const host = track(createChatManager({ emit: cH.emit, userDataDir: mkTmp(), forkServer: realFork, WebSocket }));
  assert.equal((await host.openChat({ name: 'Ev' })).ok, true);
  const hs = await stateOf(host);
  const url = hs.server.localUrl;
  const pw = hs.server.password;

  const B = track(createChatManager({ emit: cB.emit, userDataDir: mkTmp(), WebSocket }));
  assert.equal((await B.join({ address: url, password: pw, name: 'Mehmet' })).ok, true);
  const fpB = (await stateOf(B)).identity.fp;

  // Imzasiz pub: 4003 (sifre hatasi gibi)
  const idX = generateIdentity();
  const c1 = await rawAuthCloseCode(url, () => ({ t: 'auth', name: 'Taklitci', password: pw, pub: idX.publicKey }));
  assert.equal(c1, 4003);

  // Baska adin imzasi (nonce + ad uyusmuyor): 4003
  const c2 = await rawAuthCloseCode(url, (nonce) => ({
    t: 'auth', name: 'Taklitci2', password: pw, pub: idX.publicKey,
    sig: sign(idX.privateJwk, authMessage(nonce, 'BaskaAd')),
  }));
  assert.equal(c2, 4003);

  // Gercek kimlikle dogru auth calisir; sahte imzali istek B'ye ulasmaz
  const idD = generateIdentity();
  const D = await rawAuthed(url, 'Dedektor', pw, idD);
  const forged = D.ws;
  forged.send(JSON.stringify({ t: 'freq', k: D.key, to: 'Mehmet', ts: Date.now(), sig: 'A'.repeat(86) }));
  await sleep(250);
  assert.equal(cB.evs.some((e) => e.type === 'freq'), false);

  // Suresi gecmis (11 dk) ama gecerli imza: yine olay yok
  const oldTs = Date.now() - 11 * 60 * 1000;
  const oldSig = sign(idD.privateJwk, freqMessage(fingerprint(idD.publicKey), fpB, oldTs));
  forged.send(JSON.stringify({ t: 'freq', k: D.key, to: 'Mehmet', ts: oldTs, sig: oldSig }));
  await sleep(250);
  assert.equal(cB.evs.some((e) => e.type === 'freq'), false);
  forged.close();

  // Pozitif kontrol: dogru imzali istek olay uretir (ayri gonderen: hiz siniri)
  const idE = generateIdentity();
  const E = await rawAuthed(url, 'Sahici', pw, idE);
  const ts = Date.now();
  const goodSig = sign(idE.privateJwk, freqMessage(fingerprint(idE.publicKey), fpB, ts));
  E.ws.send(JSON.stringify({ t: 'freq', k: E.key, to: 'Mehmet', ts, sig: goodSig }));
  assert.equal(await waitFor(() => cB.evs.some((e) => e.type === 'freq' && e.from.name === 'Sahici')), true);
  E.ws.close();
  await B.leave();
  await host.shutdown();
});

test('engel: engelli parmak izinin istegi dusurulur; engel kaliciligi ve kaldirma', async () => {
  const cH = collector();
  const cB = collector();
  const host = track(createChatManager({ emit: cH.emit, userDataDir: mkTmp(), forkServer: realFork, WebSocket }));
  assert.equal((await host.openChat({ name: 'Ana' })).ok, true);
  const hs = await stateOf(host);
  const url = hs.server.localUrl;
  const pw = hs.server.password;

  const dirB = mkTmp();
  const B = track(createChatManager({ emit: cB.emit, userDataDir: dirB, WebSocket }));
  assert.equal((await B.join({ address: url, password: pw, name: 'Mehmet' })).ok, true);
  const C = track(createChatManager({ emit: () => {}, userDataDir: mkTmp(), WebSocket }));
  assert.equal((await C.join({ address: url, password: pw, name: 'Deniz' })).ok, true);
  const fpC = (await stateOf(C)).identity.fp;
  assert.equal(await waitPeer(B, 'Deniz'), true);

  // B, Deniz'i engeller
  assert.equal((await B.friendBlock(fpC, true)).ok, true);
  let bs = await stateOf(B);
  assert.deepEqual(bs.blocked.map((b) => b.fp), [fpC]);
  assert.equal(bs.blocked[0].name, 'Deniz'); // engelleme aninda cevrimici ad kaydedilir

  // Deniz istek gonderir: B olay almaz
  await C.friendRequest('Mehmet');
  await sleep(300);
  assert.equal(cB.evs.some((e) => e.type === 'freq'), false);

  // Engeli kaldir: yeni istek olay uretir
  assert.equal((await B.friendBlock(fpC, false)).ok, true);
  assert.equal((await stateOf(B)).blocked.length, 0);

  // Kalicilik: ayni klasorde yeni yonetici engeli okur
  assert.equal((await B.friendBlock(fpC, true)).ok, true);
  await B.leave();
  const B2 = track(createChatManager({ emit: () => {}, userDataDir: dirB, WebSocket }));
  const b2s = await stateOf(B2);
  assert.deepEqual(b2s.blocked.map((b) => b.fp), [fpC]);

  // Kendini engelleyemez
  const fpB = b2s.identity.fp;
  assert.equal((await B2.friendBlock(fpB, true)).ok, false);

  await C.leave();
  await host.shutdown();
});

// ---------- kimlik ----------

test('kimlik: ilk acilista uretilir, sonra okunur; ozel anahtar state\'te yok', async () => {
  const dir = mkTmp();
  const m1 = track(createChatManager({ emit: () => {}, userDataDir: dir, WebSocket }));
  const s1 = await stateOf(m1);
  assert.equal(s1.identity.ready, true);
  assert.equal(fs.existsSync(path.join(dir, 'chat-identity.json')), true);
  const raw = fs.readFileSync(path.join(dir, 'chat-identity.json'), 'utf8');
  const priv = JSON.parse(raw).privateJwk.d;
  assert.equal(JSON.stringify(s1).includes(priv), false);

  const m2 = track(createChatManager({ emit: () => {}, userDataDir: dir, WebSocket }));
  assert.equal((await stateOf(m2)).identity.fp, s1.identity.fp);
  assert.equal(fs.readFileSync(path.join(dir, 'chat-identity.json'), 'utf8'), raw);
});

test('kimlik bozuksa yeniden uretilmez; sohbete girilemez', async () => {
  const dir = mkTmp();
  const file = path.join(dir, 'chat-identity.json');
  fs.writeFileSync(file, '{bozuk');
  const m = track(createChatManager({ emit: () => {}, userDataDir: dir, WebSocket }));
  const s = await stateOf(m);
  assert.equal(s.identity.ready, false);
  assert.match(s.identity.error, /bozuk/);
  const r = await m.join({ address: 'ws://127.0.0.1:9', password: 'x', name: 'Ali' });
  assert.equal(r.ok, false);
  assert.match(r.error, /bozuk/);
  assert.equal((await m.openChat({ name: 'Ali' })).ok, false);
  assert.equal(fs.readFileSync(file, 'utf8'), '{bozuk');
  assert.equal((await stateOf(m)).server.running, false);
});

test('bozuk arkadas dosyasi: degistirilmez, arkadaslik islemleri reddedilir', async () => {
  const dir = mkTmp();
  const file = path.join(dir, 'chat-friends.json');
  fs.writeFileSync(file, '{bozuk');
  const m = track(createChatManager({ emit: () => {}, userDataDir: dir, WebSocket }));
  const s = await stateOf(m);
  assert.match(s.friendsError, /bozuk/);
  assert.equal((await m.friendBlock(fingerprint(generateIdentity().publicKey), true)).ok, false);
  assert.equal((await m.friendRemove('0123456789abcdef')).ok, false);
  assert.equal(fs.readFileSync(file, 'utf8'), '{bozuk');
});

// ---------- tunel kurulumu, guven, adres ayrisimi ----------

function fakeInstaller(dir) {
  const destDir = path.join(dir, 'araclar', 'cloudflared-2026.12.2');
  const destFile = path.join(destDir, 'cloudflared-windows-amd64.exe');
  const inst = {
    destDir,
    destFile,
    calls: 0,
    lastSignal: null,
    hang: false,
    async info() {
      return {
        supported: true, version: '2026.12.2', asset: 'cloudflared-windows-amd64.exe',
        url: 'https://github.com/x', size: 3, sha256: 'x', destDir, destFile, installed: false,
        verifiedSource: 'test',
      };
    },
    async isTrustedBinary(file) {
      return file === destFile && fs.existsSync(file);
    },
    async install({ onProgress, signal } = {}) {
      inst.calls += 1;
      inst.lastSignal = signal;
      if (inst.hang) {
        await new Promise((r) => signal.addEventListener('abort', r));
        return { ok: false, error: 'İndirme iptal edildi' };
      }
      fs.mkdirSync(destDir, { recursive: true });
      fs.writeFileSync(destFile, 'abc');
      if (onProgress) onProgress({ received: 3, total: 3 });
      return { ok: true, path: destFile, sha256: 'x', version: '2026.12.2' };
    },
  };
  return inst;
}

test('tunel kurulumu: onay ve surum zorunlu; basarida kaydedilir ve guvenilir', async () => {
  const dir = mkTmp();
  const inst = fakeInstaller(dir);
  const m = track(createChatManager({ emit: () => {}, userDataDir: dir, installer: inst, WebSocket }));

  const info = await m.tunnelInstallInfo();
  assert.equal(info.ok, true);
  assert.equal(info.version, '2026.12.2');
  assert.equal(info.tunnel.found, false);

  assert.equal((await m.tunnelInstall({ confirm: false, version: '2026.12.2' })).ok, false);
  assert.equal((await m.tunnelInstall({ version: '2026.12.2' })).ok, false);
  assert.equal((await m.tunnelInstall({ confirm: true, version: '1.0.0' })).ok, false);
  assert.equal(inst.calls, 0);

  const r = await m.tunnelInstall({ confirm: true, version: '2026.12.2' });
  assert.equal(r.ok, true);
  assert.equal(inst.calls, 1);
  const s = await stateOf(m);
  assert.equal(s.install.phase, 'done');
  assert.equal(s.tunnel.path, inst.destFile);
  const ti = await m.tunnelInfo();
  assert.equal(ti.found, true);
  assert.equal(ti.trusted, true);

  // Guvenilir ikili: onaysiz baslar (sunucu acik olmali)
  const list = [];
  const m2 = track(createChatManager({
    emit: () => {}, userDataDir: dir, installer: inst, WebSocket,
    forkServer: trackedFork(40150, 'pw-trusted'),
    spawnTunnel: fakeSpawn(list),
  }));
  assert.equal((await m2.serverStart({ lan: false })).ok, true);
  assert.equal((await m2.tunnelStart()).ok, true);
  assert.equal(list.length, 1);
  await m2.tunnelStop();
});

test('tunel kurulumu: calisan indirme iptal edilir, kayit yapilmaz', async () => {
  const dir = mkTmp();
  const inst = fakeInstaller(dir);
  inst.hang = true;
  const m = track(createChatManager({ emit: () => {}, userDataDir: dir, installer: inst, WebSocket }));
  const pending = m.tunnelInstall({ confirm: true, version: '2026.12.2' });
  assert.equal(await waitFor(() => inst.calls === 1), true);
  // ikinci indirme ayni anda baslamaz
  assert.equal((await m.tunnelInstall({ confirm: true, version: '2026.12.2' })).ok, false);
  await m.shutdown();
  const r = await pending;
  assert.equal(r.ok, false);
  assert.equal(inst.lastSignal.aborted, true);
  assert.equal(fs.existsSync(inst.destFile), false);
});

test('tunel URL ayrisimi: yalniz tam trycloudflare adresi kabul edilir', () => {
  assert.equal(extractTunnelUrl('INF |  https://quick-a1.trycloudflare.com  |'), 'wss://quick-a1.trycloudflare.com');
  assert.equal(extractTunnelUrl('https://evil.com |'), null);
  assert.equal(extractTunnelUrl('http://a1.trycloudflare.com |'), null);
  assert.equal(extractTunnelUrl('https://a1.trycloudflare.com.evil.com |'), null);
  assert.equal(extractTunnelUrl('https://u@a1.trycloudflare.com |'), null);
  assert.equal(extractTunnelUrl('https://a1.trycloudflare.com/yol |'), null);
  assert.equal(extractTunnelUrl('https://a1.trycloudflare.com:8443 |'), null);
  assert.equal(extractTunnelUrl('https://a1.trycloudflare.com'), null); // ayirici yok: bekle
});

test('tunel: kotu adresler yoksayilir, gercek adres kabul edilir', async () => {
  const dir = mkTmp();
  const binDir = path.join(dir, 'cf');
  fs.mkdirSync(binDir, { recursive: true });
  const bin = path.join(binDir, 'cloudflared.exe');
  fs.writeFileSync(bin, 'zz');
  const list = [];
  const m = track(createChatManager({
    emit: () => {}, userDataDir: dir, WebSocket,
    forkServer: trackedFork(40151, 'pw-tun'),
    spawnTunnel: fakeSpawn(list),
    findOnPath: () => null,
  }));
  assert.equal((await m.serverStart({ lan: false })).ok, true);
  assert.equal((await m.tunnelSetPath(bin)).ok, true);
  assert.equal((await m.tunnelStart()).ok, false); // untrusted: onay gerekli
  assert.equal((await m.tunnelStart({ confirmUntrusted: true })).ok, true);
  const ch = list[0].ch;
  ch.stderr.emit('data', Buffer.from('https://evil.com |\nhttp://x.trycloudflare.com |\n'));
  ch.stderr.emit('data', Buffer.from('https://x.trycloudflare.com.evil.com |\n'));
  await sleep(50);
  assert.equal((await stateOf(m)).tunnel.status, 'starting');
  ch.stderr.emit('data', Buffer.from('INF |  https://good-one.trycloudflare.com  |\n'));
  const t = (await stateOf(m)).tunnel;
  assert.equal(t.status, 'up');
  assert.equal(t.url, 'wss://good-one.trycloudflare.com');
  await m.tunnelStop();
  await m.serverStop();
});

// ---------- kapanis temizligi, sohbet acma hatasi ----------

test('kapanis: tunel, sunucu sureci ve istemci kapanir', async () => {
  const dir = mkTmp();
  const binDir = path.join(dir, 'cf');
  fs.mkdirSync(binDir, { recursive: true });
  const bin = path.join(binDir, 'cloudflared.exe');
  fs.writeFileSync(bin, 'zz');
  const list = [];
  const before = forks.length;
  const m = track(createChatManager({
    emit: () => {}, userDataDir: dir, WebSocket,
    forkServer: trackedFork(40152, 'pw-kap'),
    spawnTunnel: fakeSpawn(list),
    findOnPath: () => null,
  }));
  assert.equal((await m.serverStart({ lan: false })).ok, true);
  assert.equal((await m.tunnelSetPath(bin)).ok, true);
  assert.equal((await m.tunnelStart({ confirmUntrusted: true })).ok, true);
  const serverProc = forks[before];
  const tunnelProc = list[0].ch;
  await m.shutdown();
  assert.equal(serverProc.killed, true);
  assert.equal(tunnelProc.killed, true);
  const s = await stateOf(m);
  assert.equal(s.server.running, false);
  assert.equal(s.tunnel.status, 'ready'); // dosya diskte: tunel yeniden hazir
});

test('openChat: katilim basarisizsa sunucu acik kalmaz', async () => {
  class FailingWS extends EventEmitter {
    constructor() {
      super();
      this.readyState = 0;
      setImmediate(() => {
        this.emit('error', new Error('baglanti yok'));
        this.emit('close', 1006);
      });
    }
    send() {}
    close() {}
    terminate() {}
  }
  const before = forks.length;
  const m = track(createChatManager({
    emit: () => {}, userDataDir: mkTmp(), WebSocket: FailingWS,
    forkServer: trackedFork(40153, 'pw-fail'),
  }));
  const r = await m.openChat({ name: 'Ali' });
  assert.equal(r.ok, false);
  assert.equal(forks[before].killed, true);
  assert.equal((await stateOf(m)).server.running, false);
});

test('openChat: gecersiz ad sunucu baslatmaz', async () => {
  const before = forks.length;
  const m = track(createChatManager({ emit: () => {}, userDataDir: mkTmp(), forkServer: trackedFork(40154, 'pw-x'), WebSocket }));
  const r = await m.openChat({ name: 'a b' });
  assert.equal(r.ok, false);
  assert.equal(forks.length, before);
});
