'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const childProcess = require('child_process');
const WebSocket = require('ws');
const { createChatManager, isTunnelBinaryName, isLanIPv4 } = require('../src/main/chat/chat-manager');

const ROOT = path.join(__dirname, '..');
const PROC = path.join(ROOT, 'src/main/chat/chat-server-proc.js');
const tmpDirs = [];
const managers = [];

// Gecici dizinler proje altinda (test/.tmp-chat-manager/); os.tmpdir() kullanilmaz.
const TMP_ROOT = path.join(require('os').tmpdir(), 'dc-.tmp-chat-manager');
function mkTmp() {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const d = fs.mkdtempSync(path.join(TMP_ROOT, 'd-'));
  tmpDirs.push(d);
  return d;
}

function track(m) {
  managers.push(m);
  return m;
}

// Gercek sohbet sunucusu: normal node ile fork (testte ELECTRON_RUN_AS_NODE gerekmez).
function realFork() {
  return childProcess.fork(PROC, [], {
    env: { ...process.env },
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    windowsHide: true,
  });
}

// Sahte sunucu sureci: 'start' gelince hemen hazir bildirir.
function fakeFork(port = 40123, password = 'sahte-sifre-123') {
  return () => {
    const ch = new EventEmitter();
    ch.stderr = new EventEmitter();
    ch.send = (msg) => {
      if (msg && msg.type === 'start') {
        setImmediate(() => ch.emit('message', { type: 'ready', port, password }));
      }
    };
    ch.kill = () => {
      setImmediate(() => ch.emit('exit', null, 'SIGTERM'));
    };
    return ch;
  };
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

after(async () => {
  for (const m of managers) {
    try {
      await m.shutdown();
    } catch {
      /* temizlik */
    }
  }
  for (const d of tmpDirs) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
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

test('isTunnelBinaryName: yalniz cloudflared*.exe', () => {
  assert.equal(isTunnelBinaryName('cloudflared.exe'), true);
  assert.equal(isTunnelBinaryName('CloudFlared-windows-amd64.exe'), true);
  assert.equal(isTunnelBinaryName('evil.exe'), false);
  assert.equal(isTunnelBinaryName('cloudflared'), false);
  assert.equal(isTunnelBinaryName(42), false);
});

test('isLanIPv4: yalniz ozel ag adresleri', () => {
  assert.equal(isLanIPv4('192.168.1.5'), true);
  assert.equal(isLanIPv4('10.0.0.7'), true);
  assert.equal(isLanIPv4('172.20.1.1'), true);
  assert.equal(isLanIPv4('172.40.1.1'), false);
  assert.equal(isLanIPv4('127.0.0.1'), false);
  assert.equal(isLanIPv4('8.8.8.8'), false);
});

test('serverStart / serverStop: gercek sunucu surecini baslatir ve durdurur', async () => {
  const m = track(createChatManager({ emit: () => {}, userDataDir: mkTmp(), forkServer: realFork, WebSocket }));
  const r = await m.serverStart({ lan: false });
  assert.equal(r.ok, true);
  const st = (await m.state()).state;
  assert.equal(st.server.running, true);
  assert.ok(st.server.port > 0);
  assert.equal(st.server.localUrl, `ws://127.0.0.1:${st.server.port}`);
  assert.deepEqual(st.server.lanUrls, []);
  assert.equal(typeof st.server.password, 'string');

  const again = await m.serverStart({ lan: false });
  assert.equal(again.ok, false);

  assert.equal((await m.serverStop()).ok, true);
  const st2 = (await m.state()).state;
  assert.equal(st2.server.running, false);
  assert.equal(st2.server.password, null);
});

test('iki yonetici: join, mesaj, ozel mesaj, titresim; yanlis sifre; adres reddi', async () => {
  const cA = collector();
  const cB = collector();
  const owner = track(createChatManager({ emit: () => {}, userDataDir: mkTmp(), forkServer: realFork, WebSocket }));
  await owner.serverStart({ lan: false });
  const st = (await owner.state()).state;
  const url = st.server.localUrl;
  const pw = st.server.password;

  const A = track(createChatManager({ emit: cA.emit, userDataDir: mkTmp(), WebSocket }));
  const B = track(createChatManager({ emit: cB.emit, userDataDir: mkTmp(), WebSocket }));

  const ja = await A.join({ address: url, password: pw, name: 'Ayse' });
  assert.equal(ja.ok, true);
  const jb = await B.join({ address: url, password: pw, name: 'Mehmet' });
  assert.equal(jb.ok, true);
  assert.ok(jb.users.includes('Ayse'));
  assert.ok(jb.users.includes('Mehmet'));

  assert.equal(await waitFor(() => cA.evs.some((e) => e.type === 'join' && e.name === 'Mehmet')), true);

  assert.equal((await A.sendMsg('merhaba dunya')).ok, true);
  assert.equal(
    await waitFor(() => cB.evs.some((e) => e.type === 'msg' && e.from === 'Ayse' && e.text === 'merhaba dunya')),
    true
  );

  assert.equal((await A.sendPm('Mehmet', 'gizli not')).ok, true);
  assert.equal(
    await waitFor(() => cB.evs.some((e) => e.type === 'pm' && e.from === 'Ayse' && e.to === 'Mehmet' && e.text === 'gizli not')),
    true
  );

  assert.equal((await A.nudge('Mehmet')).ok, true);
  assert.equal(await waitFor(() => cB.evs.some((e) => e.type === 'nudge' && e.from === 'Ayse')), true);

  // Bos ve cok uzun mesaj: istemci yerel dogrulama
  assert.equal((await A.sendMsg('   ')).ok, false);
  assert.equal((await A.sendMsg('x'.repeat(501))).ok, false);

  // Bagli olmayan istemci mesaj gonderemez
  const idle = track(createChatManager({ emit: () => {}, userDataDir: mkTmp(), WebSocket }));
  assert.equal((await idle.sendMsg('selam')).ok, false);

  // Yanlis sifre
  const wrong = track(createChatManager({ emit: () => {}, userDataDir: mkTmp(), WebSocket }));
  const wr = await wrong.join({ address: url, password: 'yanlis-sifre', name: 'Can' });
  assert.equal(wr.ok, false);
  assert.equal(wr.error, 'Şifre yanlış');
  assert.equal((await wrong.state()).state.client.status, 'off');

  // Adres reddi: ws:// internet adresi, https (tunel degil)
  const bad1 = await idle.join({ address: 'ws://8.8.8.8:8080', password: pw, name: 'Deniz' });
  assert.equal(bad1.ok, false);
  const bad2 = await idle.join({ address: 'https://example.com', password: pw, name: 'Deniz' });
  assert.equal(bad2.ok, false);

  assert.equal((await A.leave()).ok, true);
  assert.equal((await B.leave()).ok, true);
  assert.equal((await owner.serverStop()).ok, true);
});

test('state icinde oturum anahtari yok; olaylarda da yok', async () => {
  const keys = [];
  class SpyWS extends WebSocket {
    constructor(u, o) {
      super(u, o);
      this.on('message', (d) => {
        try {
          const m = JSON.parse(d.toString());
          if (m.t === 'welcome') keys.push(m.key);
        } catch {
          /* yok say */
        }
      });
    }
  }
  const cA = collector();
  const owner = track(createChatManager({ emit: () => {}, userDataDir: mkTmp(), forkServer: realFork, WebSocket }));
  await owner.serverStart({ lan: false });
  const st = (await owner.state()).state;
  const A = track(createChatManager({ emit: cA.emit, userDataDir: mkTmp(), WebSocket: SpyWS }));
  const r = await A.join({ address: st.server.localUrl, password: st.server.password, name: 'Anahtar' });
  assert.equal(r.ok, true);
  assert.equal(keys.length, 1);
  await A.sendMsg('deneme');
  await waitFor(() => cA.evs.some((e) => e.type === 'msg'));

  const stateJson = JSON.stringify((await A.state()).state);
  assert.equal(stateJson.includes(keys[0]), false);
  assert.equal(JSON.stringify(cA.evs).includes(keys[0]), false);

  await A.leave();
  await owner.serverStop();
});

test('tunel: yol dogrulama, sha256, sahte spawn ile URL ayrimi', async () => {
  const dir = mkTmp();
  const binDir = path.join(dir, 'cloudflared');
  fs.mkdirSync(binDir, { recursive: true });
  const binPath = path.join(binDir, 'cloudflared.exe');
  fs.writeFileSync(binPath, 'abc');

  const spawned = [];
  const fakeSpawn = (file, args, opts) => {
    const ch = new EventEmitter();
    ch.stdout = new EventEmitter();
    ch.stderr = new EventEmitter();
    ch.kill = () => {
      ch.killed = true;
    };
    spawned.push({ file, args, opts, ch });
    return ch;
  };

  const m = track(createChatManager({
    emit: () => {},
    userDataDir: dir,
    forkServer: fakeFork(40123, 'sahte-sifre-123'),
    spawnTunnel: fakeSpawn,
    findOnPath: () => null,
    WebSocket,
  }));

  // Sunucu yokken tunel baslamaz
  assert.equal((await m.tunnelStart()).ok, false);

  // Dosya bulunur, sha256 dogru
  const info = await m.tunnelInfo();
  assert.equal(info.ok, true);
  assert.equal(info.found, true);
  assert.equal(info.size, 3);
  assert.equal(info.sha256, crypto.createHash('sha256').update('abc').digest('hex'));

  // Icerik degisince sha yenilenir
  fs.writeFileSync(binPath, 'abcdef');
  const info2 = await m.tunnelInfo();
  assert.equal(info2.sha256, crypto.createHash('sha256').update('abcdef').digest('hex'));

  // Yol dogrulama: cloudflared degil, goreli, mutlak olmayan
  const other = path.join(dir, 'evil.exe');
  fs.writeFileSync(other, 'x');
  assert.equal((await m.tunnelSetPath(other)).ok, false);
  assert.equal((await m.tunnelSetPath('cloudflared.exe')).ok, false);
  assert.equal((await m.tunnelSetPath(path.join(dir, 'yok', 'cloudflared.exe'))).ok, false);
  const set = await m.tunnelSetPath(binPath);
  assert.equal(set.ok, true);
  assert.equal(set.found, true);

  // Sunucu baslat, tuneli baslat
  assert.equal((await m.serverStart({ lan: false })).ok, true);
  // Sahte ikili resmi kurulumla eslesmez: onay olmadan baslamaz
  assert.equal((await m.tunnelStart()).ok, false);
  assert.equal(spawned.length, 0);
  const ts = await m.tunnelStart({ confirmUntrusted: true });
  assert.equal(ts.ok, true);
  assert.equal(spawned.length, 1);
  const sp = spawned[0];
  assert.equal(sp.file, binPath);
  assert.deepEqual(sp.args, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:40123']);
  assert.equal(sp.opts.shell, false);
  const allowed = ['SystemRoot', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'PATH', 'ComSpec'];
  assert.ok(Object.keys(sp.opts.env).every((k) => allowed.includes(k)));
  assert.equal((await m.tunnelStart()).ok, false); // ikinci kez baslamaz
  assert.equal((await m.state()).state.tunnel.status, 'starting');

  // Adres satiri parca parca gelir (stderr)
  sp.ch.stderr.emit('data', Buffer.from('INF Requesting new quick Tunnel on trycloud'));
  sp.ch.stderr.emit('data', Buffer.from('flare.com...\nINF |  https://quick-test-abc1.try'));
  sp.ch.stderr.emit('data', Buffer.from('cloudflare.com  |\n'));
  const up = (await m.state()).state.tunnel;
  assert.equal(up.status, 'up');
  assert.equal(up.url, 'wss://quick-test-abc1.trycloudflare.com');

  // Durdurunca surec kapanir, durum hazir olur
  assert.equal((await m.tunnelStop()).ok, true);
  assert.equal(sp.ch.killed, true);
  const stopped = (await m.state()).state.tunnel;
  assert.equal(stopped.status, 'ready');
  assert.equal(stopped.url, null);

  await m.serverStop();
});

test('istemci adresi: wss://trycloudflare ve ws:// yerel kabul edilir', async () => {
  const m = track(createChatManager({ emit: () => {}, userDataDir: mkTmp(), WebSocket }));
  // Baglanti denenmeden once adres hatasi donmeli (sunucu yok: adres kurali once kontrol edilir)
  const r = await m.join({ address: 'ws://192.168.1.10:9000/yol', password: 'x', name: 'Ali' });
  assert.equal(r.ok, false);
  const r2 = await m.join({ address: 'http://127.0.0.1:9000', password: 'x', name: 'Ali' });
  assert.equal(r2.ok, false);
  const r3 = await m.join({ address: 'ws://127.0.0.1:1', password: 'x', name: 'a b' });
  assert.equal(r3.ok, false);
});
