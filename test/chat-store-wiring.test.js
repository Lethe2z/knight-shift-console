'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createLobiMain, CONFIG_FILE, IDENTITY_FILE } = require('../src/main/chat/lobby-main');
const { generateIdentity, fingerprint } = require('../src/main/chat/chat-identity');
const U = require('../src/main/chat/chat-store-utils');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const DIR = 'C:/sahte/lobi-veri';

// Baglanti sayaci: ag yok; kurulan baglanti kaydedilir.
class CountWS {
  constructor(url, opts) {
    this.url = url;
    this.opts = opts;
    this.readyState = 0;
    this.handlers = {};
    CountWS.instances.push(this);
  }
  on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  fire(ev, ...a) { for (const fn of this.handlers[ev] || []) fn(...a); }
  open() { this.readyState = 1; this.fire('open'); }
  send() {}
  close() { if (this.readyState === 3) return; this.readyState = 3; this.fire('close', 1000, ''); }
  terminate() { this.close(); }
}
CountWS.instances = [];

function identityFixture() {
  const g = generateIdentity();
  return { ok: true, publicKey: g.publicKey, privateJwk: g.privateJwk, fp: fingerprint(g.publicKey) };
}

// Yazma kaydi tutan bellek deposu.
function memStore(initial = {}) {
  const files = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  const writes = [];
  return {
    files,
    writes,
    read(file, fallback) { return files.has(file) ? JSON.parse(JSON.stringify(files.get(file))) : fallback; },
    write(file, data) { writes.push(file); files.set(file, JSON.parse(JSON.stringify(data))); },
    exists: (file) => files.has(file),
  };
}

function lobi(o = {}) {
  CountWS.instances.length = 0;
  const store = o.store || memStore(o.files || {});
  const gate = { allow: o.allow === undefined ? true : o.allow };
  const main = createLobiMain({
    dir: DIR,
    emit: () => {},
    store,
    identityLoader: () => identityFixture(),
    WebSocket: CountWS,
    setTimer: () => 1,
    clearTimer: () => {},
    allowConnect: o.noGate ? undefined : () => gate.allow,
  });
  return { main, store, gate };
}

const VISIBLE_CFG = { v: 1, url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true, shareRoom: false };

test('kapi kapaliyken gorunur olsa bile baglanti acilmaz; blocked true', () => {
  const env = lobi({ allow: false, files: { [path.join(DIR, CONFIG_FILE)]: VISIBLE_CFG } });
  assert.equal(CountWS.instances.length, 0);
  assert.equal(env.main.get().blocked, true);
  assert.equal(env.main.get().config.visible, true, 'gorunurluk ayari degismez');
});

test('setConfig visible:true kapi kapaliyken baglamaz', () => {
  const env = lobi({ allow: false });
  env.main.setConfig({ url: 'wss://lobi.example.dev', name: 'Ayşe' });
  env.main.setConfig({ visible: true });
  assert.equal(CountWS.instances.length, 0);
});

test('refresh: kapi acilinca baglanir; tekrar kapaninca baglanti kapanir', () => {
  const env = lobi({ allow: false });
  env.main.setConfig({ url: 'wss://lobi.example.dev', name: 'Ayşe' });
  env.main.setConfig({ visible: true });
  assert.equal(CountWS.instances.length, 0);
  env.gate.allow = true;
  assert.equal(env.main.refresh().ok, true);
  assert.equal(CountWS.instances.length, 1);
  assert.equal(env.main.get().blocked, false);
  CountWS.instances[0].open();
  env.gate.allow = false;
  env.main.refresh();
  assert.equal(env.main.get().state, 'off');
  assert.equal(env.main.get().blocked, true);
});

test('allowConnect yoksa varsayilan: eski davranis (visible true baglanir)', () => {
  const env = lobi({ noGate: true });
  env.main.setConfig({ visible: false });
  CountWS.instances.length = 0;
  env.main.setConfig({ url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true });
  assert.equal(CountWS.instances.length, 1);
  assert.equal(env.main.get().blocked, false);
});

test('allowConnect hata verirse baglanilmaz (guvenli varsayilan)', () => {
  CountWS.instances.length = 0;
  const main = createLobiMain({
    dir: DIR,
    store: memStore({ [path.join(DIR, CONFIG_FILE)]: VISIBLE_CFG }),
    identityLoader: () => identityFixture(),
    WebSocket: CountWS,
    setTimer: () => 1,
    clearTimer: () => {},
    allowConnect: () => { throw new Error('bozuk'); },
  });
  assert.equal(CountWS.instances.length, 0);
  assert.equal(main.get().blocked, true);
});

test('lobi-main hicbir zaman sohbet gecmisini diske yazmaz: yalniz config ve kimlik', () => {
  const env = lobi({ allow: true });
  env.main.setConfig({ url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true });
  CountWS.instances[0].open();
  // Sunucudan gecmis gelse bile (welcome) disk yazimi olmaz
  const ws = CountWS.instances[0];
  ws.fire('message', JSON.stringify({ t: 'welcome', history: [{ from: 'x', text: 'genel', ts: 1 }], users: [], you: { fp: 'x' } }));
  env.main.setConfig({ visible: false });
  env.main.refresh();
  const allowed = new Set([path.join(DIR, CONFIG_FILE), path.join(DIR, IDENTITY_FILE)]);
  for (const w of env.store.writes) assert.ok(allowed.has(w), 'beklenmeyen yazma: ' + w);
  for (const k of env.store.files.keys()) assert.ok(allowed.has(k) || k.includes('chat-'), k);
  assert.equal(env.store.files.has(path.join(DIR, 'chat-history.json')), false);
});

test('lobi-client ve lobi-ui genel oda sinirlari PUBLIC_MAX (200) altinda', () => {
  const client = read('src/main/chat/lobby-client.js');
  const m = client.match(/const MAX_LOG = (\d+);/);
  assert.ok(m, 'MAX_LOG bulunamadi');
  assert.ok(Number(m[1]) <= U.PUBLIC_MAX);
  const ui = read('src/ui/chat/lobby-ui.js');
  const u = ui.match(/log: (\d+)/);
  assert.ok(u, 'lobi-ui log siniri bulunamadi');
  assert.ok(Number(u[1]) <= U.PUBLIC_MAX);
});

test('main.js: chatStore IPC kanallari handleSecure ile tanimli', () => {
  const main = read('src/main/main.js');
  const names = ['get', 'append', 'markUnread', 'clearUnread', 'clear', 'clearAll', 'addQuota', 'setPrefs', 'decide'];
  for (const n of names) {
    assert.ok(main.includes(`handleSecure('chatStore:${n}'`), 'eksik IPC: chatStore:' + n);
  }
  assert.ok(main.includes("sendToWin('chatStore:event'"), 'olay kanali');
});

test('main.js: before-quit sohbet deposunu kapatir; lobi kapisi allowConnect ile baglanir', () => {
  const main = read('src/main/main.js');
  const quit = main.slice(main.indexOf("app.on('before-quit'"));
  assert.ok(quit.includes('chatStore.shutdown()'));
  assert.ok(/allowConnect:\s*\(\)\s*=>\s*lobiMayConnect\(\)/.test(main));
  assert.ok(main.includes("p.decided === true && p.presence === 'friends'"));
  assert.ok(main.includes('lobiMain.refresh()'));
});

test('preload.js: window.dc.chatStore tum metotlari ve olay kanalini sunar', () => {
  const pre = read('src/main/preload.js');
  const start = pre.indexOf('chatStore: (() => {');
  assert.ok(start > 0, 'chatStore blogu yok');
  const block = pre.slice(start, start + 2500);
  for (const n of ['get', 'append', 'markUnread', 'clearUnread', 'clear', 'clearAll', 'addQuota', 'setPrefs', 'decide', 'onEvent']) {
    assert.ok(block.includes(n + ':'), 'preload eksik: ' + n);
  }
  assert.ok(block.includes("'chatStore:event'"));
  assert.ok(block.includes("ipcRenderer.invoke('chatStore:decide'"));
});

test('.gitignore: sohbet ve lobi veri dosyalari depoya girmez', () => {
  const gi = read('.gitignore');
  for (const line of ['chat-friends.json', 'chat-history.json', 'chat-history.json.bak-*', 'chat-prefs.json', 'lobi-config.json']) {
    assert.ok(gi.split(/\r?\n/).includes(line), 'eksik: ' + line);
  }
});

test('sohbet deposu tarayici arayuzune yuklenmez (renderer ve index.html)', () => {
  for (const f of ['src/ui/index.html', 'src/ui/app/renderer.js', 'src/ui/chat/chat-ui.js', 'src/ui/chat/lobby-ui.js']) {
    assert.equal(read(f).includes('chat-store-utils'), false, f);
    assert.equal(read(f).includes('chat-store-main'), false, f);
  }
});
