'use strict';
// Uc durumlu tercih (friends | hidden | offline) ve paylasim ayarlari (shareSession, shareMusic, remember).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const U = require('../src/main/chat/chat-store-utils');
const { createChatStore, PREFS_FILE } = require('../src/main/chat/chat-store-main');
const { createLobiMain, CONFIG_FILE } = require('../src/main/chat/lobby-main');
const { generateIdentity, fingerprint } = require('../src/main/chat/chat-identity');

const DIR = 'C:/sahte/tercih-veri';
const PFILE = path.join(DIR, PREFS_FILE);

function memStore(initial = {}) {
  const files = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  return {
    files,
    read(file, fallback) { return files.has(file) ? JSON.parse(JSON.stringify(files.get(file))) : fallback; },
    write(file, data) { files.set(file, JSON.parse(JSON.stringify(data))); },
    exists: (file) => files.has(file),
    backup() {},
  };
}

function store(initial) {
  return createChatStore({
    dir: DIR,
    store: memStore(initial),
    setTimer: () => 0,
    clearTimer: () => {},
  });
}

test('eski chat-prefs.json (yalniz presence+remember) bozulmadan okunur; yeni alanlar varsayilan', () => {
  const cs = store({ [PFILE]: { v: 1, presence: 'friends', remember: true } });
  const p = cs.prefsGet();
  assert.equal(p.presence, 'friends');
  assert.equal(p.remember, true);
  assert.equal(p.decided, true);
  assert.equal(p.shareSession, true, 'shareSession varsayilan TRUE');
  assert.equal(p.shareMusic, false, 'shareMusic varsayilan FALSE');
});

test('varsayilanlar: tercih yok -> sorulmadan cevrimici, shareSession true, shareMusic false', () => {
  const cs = store({});
  assert.deepEqual(cs.prefsGet(), { presence: 'friends', remember: true, shareSession: true, shareMusic: false, decided: true });
});

test('gecersiz presence (ornek: public) secim yok sayilir; paylasim alanlari varsayilanda kalir', () => {
  const cs = store({ [PFILE]: { v: 1, presence: 'public', remember: true, shareSession: 'evet', shareMusic: 'evet' } });
  const p = cs.prefsGet();
  assert.equal(p.presence, 'friends');
  assert.equal(p.decided, true);
  assert.equal(p.shareSession, true, 'boolean olmayan shareSession varsayilana doner');
  assert.equal(p.shareMusic, false, 'yalniz acik true shareMusic acar');
});

test('presence uc durum da kabul edilir: friends, hidden, offline', () => {
  const c = U.createStoreCore({});
  for (const pr of ['friends', 'hidden', 'offline']) {
    assert.equal(c.setPrefs({ presence: pr }).ok, true, pr);
    assert.equal(c.state().prefs.presence, pr);
  }
  assert.equal(c.setPrefs({ presence: 'herkes' }).ok, false);
  assert.equal(c.state().prefs.presence, 'offline', 'gecersiz deger oncekini bozmaz');
});

test('setPrefs ve decide shareSession/shareMusic alanlarini alir ve dondurur', () => {
  const c = U.createStoreCore({});
  assert.equal(c.setPrefs({ shareSession: false }).ok, true);
  assert.equal(c.setPrefs({ shareMusic: true }).ok, true);
  assert.equal(c.setPrefs({ shareMusic: 'evet' }).ok, false);
  assert.equal(c.setPrefs({ shareSession: 1 }).ok, false);
  const r = c.setPrefs({ presence: 'friends' });
  assert.deepEqual(r.prefs, { presence: 'friends', remember: true, shareSession: false, shareMusic: true, decided: true });
  const d = c.decide({ presence: 'hidden', remember: true });
  assert.equal(d.ok, true);
  assert.equal(d.prefs.shareSession, false, 'decide paylasim verilmezse mevcudu korur');
  assert.equal(d.prefs.shareMusic, true);
  const d2 = c.decide({ presence: 'friends', remember: true, shareMusic: false });
  assert.equal(d2.prefs.shareMusic, false);
  assert.equal(d2.prefs.shareSession, false);
  assert.equal(c.decide({ presence: 'friends', remember: true, shareSession: 'x' }).ok, false);
});

test('prefsForWrite yeni alanlari yazar; kayit tekrar okununca korunur', () => {
  const c = U.createStoreCore({});
  c.decide({ presence: 'offline', remember: true });
  c.setPrefs({ shareSession: false, shareMusic: true });
  assert.deepEqual(c.prefsForWrite(), { v: 1, presence: 'offline', remember: true, shareSession: false, shareMusic: true });
  const back = U.createStoreCore({ prefs: c.prefsForWrite() });
  assert.deepEqual(back.state().prefs, { presence: 'offline', remember: true, shareSession: false, shareMusic: true, decided: true });
});

test('kalici kayit: paylasim degisikligi chat-prefs.json dosyasina yazilir', () => {
  const ms = memStore({});
  const cs = createChatStore({ dir: DIR, store: ms, setTimer: () => 0, clearTimer: () => {} });
  cs.decide({ presence: 'friends', remember: true });
  cs.setPrefs({ shareMusic: true });
  cs.flush();
  assert.deepEqual(ms.files.get(PFILE), { v: 1, presence: 'friends', remember: true, shareSession: true, shareMusic: true });
});

// Lobi kapisi: main.js lobiMayConnect ile ayni kural (presence friends VE decided). Uc durum.
function lobiGate(core) {
  const p = core.prefsState();
  return p.decided === true && p.presence === 'friends';
}

class CountWS {
  constructor() { CountWS.instances.push(this); this.readyState = 0; this.handlers = {}; }
  on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  send() {}
  close() { this.readyState = 3; }
  terminate() { this.close(); }
}
CountWS.instances = [];

function identityFixture() {
  const g = generateIdentity();
  return { ok: true, publicKey: g.publicKey, privateJwk: g.privateJwk, fp: fingerprint(g.publicKey) };
}

function lobiWithPrefs(prefsInit) {
  CountWS.instances.length = 0;
  const core = U.createStoreCore({ prefs: prefsInit });
  const files = memStore({
    [path.join(DIR, CONFIG_FILE)]: { v: 1, url: 'wss://lobi.example.dev', name: 'Ayşe', visible: true, shareRoom: false },
  });
  createLobiMain({
    dir: DIR,
    emit: () => {},
    store: files,
    identityLoader: () => identityFixture(),
    WebSocket: CountWS,
    setTimer: () => 1,
    clearTimer: () => {},
    allowConnect: () => lobiGate(core),
  });
  return CountWS.instances.length;
}

test('Lobi kapisi: friends + karar verilmis -> baglanir', () => {
  assert.equal(lobiWithPrefs({ presence: 'friends', remember: true }), 1);
});

test('Lobi kapisi: hidden -> baglanmaz (karar verilmis olsa bile)', () => {
  assert.equal(lobiWithPrefs({ presence: 'hidden', remember: true }), 0);
});

test('Lobi kapisi: offline -> baglanmaz (karar verilmis olsa bile)', () => {
  assert.equal(lobiWithPrefs({ presence: 'offline', remember: true }), 0);
});

test('Lobi kapisi: friends ama karar verilmemis (acilista sorulur) -> baglanmaz', () => {
  assert.equal(lobiWithPrefs({ presence: 'friends', remember: false }), 0);
});
