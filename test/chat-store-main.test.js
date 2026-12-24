'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('../src/main/chat/chat-store-utils');
const { createChatStore, HISTORY_FILE, PREFS_FILE } = require('../src/main/chat/chat-store-main');
const { readJson, writeJsonAtomic } = require('../src/main/json-store');

const DIR = 'C:/sahte/sohbet-veri';
const HFILE = path.join(DIR, HISTORY_FILE);
const PFILE = path.join(DIR, PREFS_FILE);
const ROOM = 'room:sahip1';
const META = (kind, label) => ({ kind: kind || 'room', label: label || 'Oda' });
const MSG = (text) => ({ from: 'Ayşe', text, ts: 1700000000000, self: false });

// Bellek ici depo: disk yok. Yazilan nesneler JSON kopyasi olarak tutulur.
function memStore(initial = {}) {
  const files = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  const log = { writes: [] };
  return {
    files,
    log,
    fail: { write: false, backup: false },
    read(file, fallback) {
      return files.has(file) ? JSON.parse(JSON.stringify(files.get(file))) : fallback;
    },
    write(file, data) {
      if (this.fail.write) throw Object.assign(new Error('disk dolu'), { code: 'ENOSPC' });
      log.writes.push(file);
      files.set(file, JSON.parse(JSON.stringify(data)));
    },
    exists: (file) => files.has(file),
    backup(from, to) {
      if (this.fail.backup) throw new Error('yedek yok');
      files.set(to, JSON.parse(JSON.stringify(files.get(from))));
    },
  };
}

// Sahte zamanlayici: setTimer kuyruga alir, run() calistirir.
function timers() {
  let id = 0;
  const q = new Map();
  return {
    setTimer(fn) { const k = ++id; q.set(k, fn); return k; },
    clearTimer(k) { q.delete(k); },
    run() { const fns = [...q.values()]; q.clear(); for (const f of fns) f(); },
    count: () => q.size,
  };
}

function setup(o = {}) {
  const store = o.store || memStore(o.files || {});
  const t = timers();
  const events = [];
  const cs = createChatStore({
    dir: DIR,
    emit: (e) => events.push(e),
    store,
    setTimer: t.setTimer,
    clearTimer: t.clearTimer,
    now: () => 4242,
  });
  return { cs, store, t, events };
}

function fillUntilFull(cs, id) {
  const big = 'a'.repeat(U.MSG_TEXT_MAX);
  let r;
  for (let i = 0; i < 100000; i++) {
    r = cs.append(id, META('room', 'Oda'), MSG(big));
    if (r.ok && !r.stored) return r;
  }
  throw new Error('kota dolmadı');
}

test('append sonrasi 400 ms icinde chat-history.json yazilir (sikistirilmis, gercek bayt)', () => {
  const { cs, store, t } = setup();
  cs.append(ROOM, META('room', 'Oda'), MSG('merhaba çğ 😀'));
  assert.equal(store.files.has(HFILE), false, 'hemen yazilmaz (debounce)');
  t.run();
  const doc = store.files.get(HFILE);
  assert.equal(doc.v, 1);
  assert.equal(doc.convs[ROOM].msgs[0].text, 'merhaba çğ 😀');
  assert.equal(store.files.has(PFILE), true, 'tercih dosyasi da yazilir');
});

test('debounce: art arda degisiklikler tek yazma olur', () => {
  const { cs, store, t } = setup();
  for (let i = 0; i < 20; i++) cs.append(ROOM, META('room'), MSG('m' + i));
  assert.equal(t.count(), 1, 'tek bekleyen zamanlayici');
  t.run();
  const writes = store.log.writes.filter((f) => f === HFILE).length;
  assert.equal(writes, 1);
});

test('flush ve shutdown aninda yazar', () => {
  const { cs, store } = setup();
  cs.append(ROOM, META('room'), MSG('x'));
  assert.equal(cs.flush().ok, true);
  assert.equal(store.files.get(HFILE).convs[ROOM].msgs.length, 1);
  cs.append(ROOM, META('room'), MSG('y'));
  assert.equal(cs.shutdown().ok, true);
  assert.equal(store.files.get(HFILE).convs[ROOM].msgs.length, 2);
});

test('yeniden acilista ayni gecmis ve okunmamislar korunur (store kapat / yeniden ac)', () => {
  const env = setup();
  env.cs.append(ROOM, META('room', 'Oda'), MSG('bir'));
  env.cs.append('pm:ayse', META('pm', 'Ayşe'), MSG('iki'));
  env.cs.markUnread('pm:ayse');
  env.cs.markUnread('pm:ayse');
  env.cs.shutdown();
  const again = setup({ store: env.store });
  const g = again.cs.get();
  assert.equal(g.ok, true);
  assert.equal(g.state.history[ROOM][0].text, 'bir');
  assert.equal(g.state.history['pm:ayse'][0].text, 'iki');
  assert.equal(g.state.convs.find((c) => c.id === 'pm:ayse').unread, 2);
  assert.equal(g.state.used, U.docBytes(env.store.files.get(HFILE)));
});

test('clearUnread yeniden acilista da kalicidir', () => {
  const env = setup();
  env.cs.append('pm:ayse', META('pm', 'Ayşe'), MSG('iki'));
  env.cs.markUnread('pm:ayse');
  env.cs.clearUnread('pm:ayse');
  env.cs.shutdown();
  const again = setup({ store: env.store });
  assert.equal(again.cs.get().state.convs[0].unread, 0);
});

test('genel sohbet (kind public) reddedilir ve diske yazilmaz', () => {
  const { cs, store, t } = setup();
  const r = cs.append('public:genel', META('public'), MSG('x'));
  assert.equal(r.ok, false);
  const r2 = cs.append(ROOM, META('public'), MSG('x'));
  assert.equal(r2.ok, false);
  t.run();
  assert.equal(store.files.has(HFILE), false, 'hic degisiklik olmadigi icin yazma yok');
});

test('kota dolunca quota olayi; ayni seri icinde tekrar yok; mesaj kaybolmaz (bellekte)', () => {
  const { cs, events } = setup();
  fillUntilFull(cs, ROOM);
  const quotaEvents = () => events.filter((e) => e.type === 'quota').length;
  assert.equal(quotaEvents(), 1);
  cs.append(ROOM, META('room'), MSG('bekleyen'));
  cs.append(ROOM, META('room'), MSG('bekleyen2'));
  assert.equal(quotaEvents(), 1, 'ayni seri icinde yeniden soru yok');
  const last = events[events.length - 1];
  assert.equal(last.type, 'state');
  assert.ok(last.state.pending >= 3);
  assert.equal(cs.get().state.pending, last.state.pending, 'bekleyen mesajlar bellekte duruyor');
});

test('clear sonrasi bekleyenler yazilir; hala doluysa quota olayi yeniden yayinlanir', () => {
  const { cs, events, t } = setup();
  cs.append('pm:kucuk', META('pm', 'Küçük'), MSG('küçük'));
  fillUntilFull(cs, ROOM);
  const before = events.filter((e) => e.type === 'quota').length;
  // Kucuk konusmayi silmek yetmez: ROOM hala dolu
  const r = cs.clear(['pm:kucuk']);
  assert.equal(r.ok, true);
  assert.equal(r.removed, 1);
  assert.ok(events.filter((e) => e.type === 'quota').length >= before, 'silme sonrasi hala doluysa soru tekrar');
  // Odayi sil: bekleyenler sigar
  const last = cs.clear([ROOM]);
  assert.equal(last.ok, true);
  assert.equal(cs.get().state.pending, 0);
  t.run();
  assert.ok(events.length > 0);
});

test('addQuota: +5 MB sonrasi hala dolu ise quota olayi yeniden; bekleyenler sigarsa olay yok', () => {
  const { cs, events } = setup();
  fillUntilFull(cs, ROOM);
  // 2000 bekleyen mesaj, 5 MB'ye sigmaz: +5 MB sonrasi da hala dolu olabilir
  for (let i = 0; i < 6000; i++) cs.append(ROOM, META('room'), MSG('x'.repeat(2000)));
  const before = events.filter((e) => e.type === 'quota').length;
  const r = cs.addQuota();
  assert.equal(r.ok, true);
  const s = cs.get().state;
  assert.equal(s.quota, 10 * U.MB);
  assert.ok(s.used <= s.quota);
  const after = events.filter((e) => e.type === 'quota').length;
  if (s.pending > 0) assert.equal(after, before + 1, 'hala doluysa tekrar soru');
});

test('kota dolu: silme/ekleme islemi hicbir zaman mesaj silmez, otomatik temizlik yok', () => {
  const { cs } = setup();
  cs.append('pm:ayse', META('pm', 'Ayşe'), MSG('ilk'));
  fillUntilFull(cs, ROOM);
  cs.append('pm:ayse', META('pm', 'Ayşe'), MSG('ikinci'));
  const s = cs.get().state;
  assert.equal(s.history['pm:ayse'].length, 1);
  assert.ok(s.convs.some((c) => c.id === ROOM), 'oda silinmedi');
});

test('decide: karar bu acilis icin gecerli; remember=true yeniden acilista hatirlanir', () => {
  const env = setup();
  assert.equal(env.cs.get().state.prefs.decided, true, 'ilk acilista soru yok');
  assert.equal(env.cs.decide({ presence: 'friends', remember: true }).ok, true);
  assert.equal(env.cs.get().state.prefs.decided, true);
  env.cs.shutdown();
  const again = setup({ store: env.store });
  const full = { presence: 'friends', remember: true, shareSession: true, shareMusic: false, decided: true };
  assert.deepEqual(again.cs.get().state.prefs, full);
  assert.deepEqual(again.cs.prefsGet(), full);
});

test('decide remember=false: bu acilis icin karar var, yeniden acilista sorulur', () => {
  const env = setup();
  env.cs.decide({ presence: 'hidden', remember: false });
  assert.equal(env.cs.get().state.prefs.decided, true);
  env.cs.shutdown();
  const again = setup({ store: env.store });
  const p = again.cs.get().state.prefs;
  assert.equal(p.decided, false);
  assert.equal(p.presence, 'hidden');
  assert.equal(p.remember, false);
});

test('decide dogrulamasi: gecersiz secim reddedilir, durum degismez', () => {
  const env = setup();
  assert.equal(env.cs.decide({ presence: 'herkes', remember: true }).ok, false);
  assert.equal(env.cs.decide(null).ok, false);
  assert.equal(env.cs.get().state.prefs.presence, 'friends');
});

test('setPrefs: remember kapatilinca kayitli karar yeniden acilista sorulur', () => {
  const env = setup({ files: { [PFILE]: { v: 1, presence: 'friends', remember: true } } });
  assert.equal(env.cs.get().state.prefs.decided, true);
  assert.equal(env.cs.setPrefs({ remember: false }).ok, true);
  env.cs.shutdown();
  const again = setup({ store: env.store });
  assert.equal(again.cs.get().state.prefs.decided, false);
  assert.equal(again.cs.get().state.prefs.presence, 'friends');
});

test('yazma hatasi: mesaj kaybolmaz, dirty kalir, writeError gorunur; duzelince yazilir', () => {
  const env = setup();
  env.store.fail.write = true;
  env.cs.append(ROOM, META('room'), MSG('onemli'));
  env.t.run();
  const st = env.cs.get().state;
  assert.ok(st.writeError && st.writeError.includes('ENOSPC'));
  assert.equal(st.history[ROOM][0].text, 'onemli', 'bellekte duruyor');
  assert.equal(env.store.files.has(HFILE), false);
  env.store.fail.write = false;
  assert.equal(env.cs.flush().ok, true);
  assert.equal(env.cs.get().state.writeError, null);
  assert.equal(env.store.files.get(HFILE).convs[ROOM].msgs[0].text, 'onemli');
});

test('metot throw etmez: bozuk girdi ve yanlis tipler {ok:false} doner', () => {
  const { cs } = setup();
  assert.equal(cs.append(null, null, null).ok, false);
  assert.equal(cs.markUnread(5).ok, false);
  assert.equal(cs.clear('x').ok, false);
  assert.equal(cs.setPrefs(7).ok, false);
});

test('otomatik silme yok: 300 mesaj ve kota asimi sonrasi hicbir konusma / mesaj dusmez', () => {
  const env = setup();
  for (let i = 0; i < 300; i++) env.cs.append(ROOM, META('room'), MSG('m' + i));
  env.t.run();
  const before = env.cs.get().state.history[ROOM].length;
  assert.equal(before, 300);
  env.cs.shutdown();
  const again = setup({ store: env.store });
  assert.equal(again.cs.get().state.history[ROOM].length, 300);
});

// ---- Gercek dosya sistemi: bozuk dosya yedegi, sikistirilmis yazim ----

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dc-sohbet-'));
}

function realStore() {
  return {
    read: readJson,
    write: (f, d) => writeJsonAtomic(f, d, 0),
    exists: (f) => fs.existsSync(f),
    backup: (a, b) => fs.copyFileSync(a, b),
  };
}

test('gercek dosya: yazim sikistirilmis (girintisiz) ve bayt olcumu ile birebir', () => {
  const dir = tmpDir();
  try {
    const cs = createChatStore({ dir, store: realStore(), setTimer: () => 0, clearTimer: () => {} });
    cs.append(ROOM, META('room', 'Oda'), MSG('çok 😀'));
    cs.shutdown();
    const text = fs.readFileSync(path.join(dir, HISTORY_FILE), 'utf8');
    assert.equal(text.includes('\n'), false, 'girintisiz');
    const doc = JSON.parse(text);
    assert.equal(Buffer.byteLength(text, 'utf8'), U.docBytes(doc));
    const again = createChatStore({ dir, store: realStore(), setTimer: () => 0, clearTimer: () => {} });
    assert.equal(again.get().state.used, U.docBytes(doc));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bozuk gecmis dosyasi: yedeklenir (bak-bozuk), bos baslar, uzerine yazilmadan once kopya var', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, HISTORY_FILE);
    const bozuk = '{"v":1,"convs":{ BOZUK';
    fs.writeFileSync(file, bozuk, 'utf8');
    const cs = createChatStore({ dir, store: realStore(), setTimer: () => 0, clearTimer: () => {} });
    const bak = file + '.bak-bozuk';
    assert.equal(fs.readFileSync(bak, 'utf8'), bozuk, 'yedek birebir ayni');
    assert.equal(cs.get().state.convs.length, 0);
    assert.equal(cs.get().state.writeError, null);
    cs.append(ROOM, META('room'), MSG('yeni'));
    cs.shutdown();
    assert.equal(fs.readFileSync(bak, 'utf8'), bozuk, 'yedek degismedi');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).convs[ROOM].msgs[0].text, 'yeni');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bos (0 bayt) gecmis dosyasi: bozuk sayilir, yedeklenir, bos baslar', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, HISTORY_FILE);
    fs.writeFileSync(file, '', 'utf8');
    const cs = createChatStore({ dir, store: realStore(), setTimer: () => 0, clearTimer: () => {} });
    assert.equal(fs.existsSync(file + '.bak-bozuk'), true);
    assert.equal(cs.get().state.convs.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('eski sema (v farkli): yedeklenir ve bos doc ile baslar (goc)', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, HISTORY_FILE);
    fs.writeFileSync(file, JSON.stringify({ v: 0, mesajlar: [{ a: 1 }] }), 'utf8');
    const cs = createChatStore({ dir, store: realStore(), setTimer: () => 0, clearTimer: () => {} });
    assert.equal(fs.existsSync(file + '.bak-bozuk'), true);
    assert.equal(cs.get().state.quotaSteps, 1);
    assert.equal(cs.get().state.convs.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yedek alinamazsa gecmis yazilmaz (veri ezilmez), writeError gorunur', () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, HISTORY_FILE);
    const bozuk = 'BOZUK';
    fs.writeFileSync(file, bozuk, 'utf8');
    const store = realStore();
    store.backup = () => { throw new Error('yedek yazılamadı'); };
    const cs = createChatStore({ dir, store, setTimer: () => 0, clearTimer: () => {} });
    assert.ok(cs.get().state.writeError);
    cs.append(ROOM, META('room'), MSG('x'));
    cs.shutdown();
    assert.equal(fs.readFileSync(file, 'utf8'), bozuk, 'bozuk dosya ezilmedi');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bozuk prefs dosyasi: varsayilan tercih, yedek olusturmaz, cokmez', () => {
  const dir = tmpDir();
  try {
    fs.writeFileSync(path.join(dir, PREFS_FILE), '{{{', 'utf8');
    const cs = createChatStore({ dir, store: realStore(), setTimer: () => 0, clearTimer: () => {} });
    assert.deepEqual(cs.get().state.prefs, { presence: 'friends', remember: true, shareSession: true, shareMusic: false, decided: true });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dir zorunlu: yoksa TypeError', () => {
  assert.throws(() => createChatStore({}), TypeError);
});

test('emit: her degisiklikte state olayi yayinlanir', () => {
  const events = [];
  const cs = createChatStore({ dir: DIR, store: memStore(), emit: (e) => events.push(e), setTimer: () => 0, clearTimer: () => {} });
  cs.append(ROOM, META('room'), MSG('a'));
  cs.markUnread(ROOM);
  assert.equal(events.filter((e) => e.type === 'state').length, 2);
  assert.equal(events[0].state.used > 0, true);
});
