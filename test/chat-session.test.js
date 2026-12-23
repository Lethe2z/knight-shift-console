'use strict';
// Oturum suresi: fmtDuration sinirlari, saf sayac (online/offline, bosluk), ana surec izleyicisi (kayit, bozuk dosya yedegi).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const S = require('../src/main/chat/chat-session-utils');
const { createSessionTracker, SESSION_FILE } = require('../src/main/chat/chat-session-main');

const MIN = 60000;
const SEC = 1000;
const HOUR = 60 * MIN;

test('fmtDuration sinir degerleri', () => {
  assert.equal(S.fmtDuration(0), '<1 dk');
  assert.equal(S.fmtDuration(59 * SEC), '<1 dk');
  assert.equal(S.fmtDuration(MIN), '1 dk');
  assert.equal(S.fmtDuration(35 * MIN), '35 dk');
  assert.equal(S.fmtDuration(59 * MIN + 59 * SEC), '59 dk');
  assert.equal(S.fmtDuration(HOUR), '1 sa', 'dk 0 ve saat > 0 ise yalniz sa');
  assert.equal(S.fmtDuration(2 * HOUR), '2 sa');
  assert.equal(S.fmtDuration(12 * HOUR + 40 * MIN), '12 sa 40 dk');
  assert.equal(S.fmtDuration(HOUR + MIN), '1 sa 1 dk');
});

test('fmtDuration gecersiz girdi: 0 gibi davranir', () => {
  assert.equal(S.fmtDuration(-5), '<1 dk');
  assert.equal(S.fmtDuration(NaN), '<1 dk');
  assert.equal(S.fmtDuration(undefined), '<1 dk');
});

test('sayac: ilk online tick baslangictir; sonraki tickler araligi toplar', () => {
  let t = 1000;
  const c = S.createSessionCore({ totalMs: 0, now: () => t });
  c.tick(true);
  assert.deepEqual(c.get(), { totalMs: 0, currentMs: 0, online: true });
  t += 30 * SEC;
  c.tick(true);
  t += 30 * SEC;
  c.tick(true);
  assert.equal(c.get().totalMs, 60 * SEC);
  assert.equal(c.get().currentMs, 60 * SEC);
});

test('sayac: offline iken gecen sure sayilmaz; offline tick oturumu sifirlar', () => {
  let t = 0;
  const c = S.createSessionCore({ totalMs: 5 * MIN, now: () => t });
  c.tick(true);
  t += 30 * SEC;
  c.tick(true);
  assert.equal(c.get().totalMs, 5 * MIN + 30 * SEC);
  t += 30 * SEC;
  c.tick(false);
  assert.deepEqual(c.get(), { totalMs: 5 * MIN + 30 * SEC, currentMs: 0, online: false });
  t += 10 * MIN; // cevrimdisi uzun sure
  c.tick(false);
  assert.equal(c.get().totalMs, 5 * MIN + 30 * SEC, 'cevrimdisi sure eklenmez');
  c.tick(true); // yeniden cevrimici: ilk tick baslangic
  assert.equal(c.get().totalMs, 5 * MIN + 30 * SEC);
  t += 30 * SEC;
  c.tick(true);
  assert.equal(c.get().totalMs, 6 * MIN, 'yeni oturum yalniz cevrimici tick sonrasi sayilir');
  assert.equal(c.get().currentMs, 30 * SEC);
});

test('sayac: 90 sn ustu bosluk (uyku/askida) eklenmez ve currentMs sifirlanir', () => {
  let t = 0;
  const c = S.createSessionCore({ totalMs: 0, now: () => t });
  c.tick(true);
  t += 30 * SEC;
  c.tick(true);
  assert.equal(c.get().currentMs, 30 * SEC);
  t += 5 * HOUR; // uyku
  c.tick(true);
  assert.equal(c.get().totalMs, 30 * SEC, 'uyku suresi eklenmez');
  assert.equal(c.get().currentMs, 0, 'oturum yeniden baslar');
  t += 30 * SEC;
  c.tick(true);
  assert.equal(c.get().totalMs, 60 * SEC);
  assert.equal(c.get().currentMs, 30 * SEC);
});

test('sayac: tam 90 sn bosluk hala sayilir; 90 sn ustu sayilmaz', () => {
  let t = 0;
  const c = S.createSessionCore({ totalMs: 0, now: () => t });
  c.tick(true);
  t += 90 * SEC;
  c.tick(true);
  assert.equal(c.get().totalMs, 90 * SEC);
  t += 90 * SEC + 1;
  c.tick(true);
  assert.equal(c.get().totalMs, 90 * SEC, '90 sn + 1 ms bosluk sayilmaz');
});

test('sayac: gecersiz baslangic toplami 0 kabul edilir', () => {
  const c = S.createSessionCore({ totalMs: -10, now: () => 0 });
  assert.equal(c.get().totalMs, 0);
});

// Bellek deposu: yazmalar ve yedekler kayit altina alinir.
function fakeEnv(initial) {
  const files = new Map(Object.entries(initial || {}).map(([k, v]) => [k, v]));
  const log = { writes: [], backups: [], emits: [] };
  const timers = [];
  const store = {
    read(file, fb) { return files.has(file) ? JSON.parse(JSON.stringify(files.get(file))) : fb; },
    write(file, data) { log.writes.push({ file, data: JSON.parse(JSON.stringify(data)) }); files.set(file, JSON.parse(JSON.stringify(data))); },
    exists: (file) => files.has(file),
    backup(from, to) {
      if (log.failBackup) throw new Error('yedek yok');
      log.backups.push({ from, to });
      files.set(to, files.get(from));
    },
  };
  let t = 0;
  return {
    files,
    log,
    timers,
    advance(ms) { t += ms; },
    now: () => t,
    store,
    setTimer: (fn, ms) => { const h = { fn, ms }; timers.push(h); return h; },
    clearTimer: (h) => { const i = timers.indexOf(h); if (i >= 0) timers.splice(i, 1); },
    // Bekleyen tickleri (30 sn) bir kez calistirir.
    runTick() {
      const hs = timers.splice(0, timers.length);
      for (const h of hs) h.fn();
    },
  };
}

const DIR = 'C:/sahte/oturum-veri';
const SFILE = path.join(DIR, SESSION_FILE);

test('izleyici: online iken sure birikir; 60 sn dolunca yazar; kapanista yazar', () => {
  const env = fakeEnv();
  let online = true;
  const tr = createSessionTracker({ dir: DIR, store: env.store, now: env.now, setTimer: env.setTimer, clearTimer: env.clearTimer, emit: (e) => env.log.emits.push(e), isOnline: () => online });
  env.runTick(); // t=0: baslangic (ilk tick sure eklemez)
  env.advance(30 * SEC);
  env.runTick(); // 30 sn
  assert.equal(tr.get().totalMs, 30 * SEC);
  assert.equal(env.log.writes.length, 0, '60 sn dolmadan yazilmaz');
  env.advance(30 * SEC);
  env.runTick(); // 60 sn: yazar
  assert.equal(env.log.writes.length, 1);
  assert.deepEqual(env.files.get(SFILE), { v: 1, totalMs: 60 * SEC });
  env.advance(30 * SEC);
  env.runTick();
  assert.equal(tr.get().totalMs, 90 * SEC);
  const r = tr.shutdown();
  assert.equal(r.ok, true);
  assert.deepEqual(env.files.get(SFILE), { v: 1, totalMs: 90 * SEC }, 'kapanista son sure yazilir');
  online = false;
});

test('izleyici: offline (hidden/offline) iken sure sayilmaz', () => {
  const env = fakeEnv();
  let online = false;
  const tr = createSessionTracker({ dir: DIR, store: env.store, now: env.now, setTimer: env.setTimer, clearTimer: env.clearTimer, isOnline: () => online });
  for (let i = 0; i < 5; i++) { env.advance(30 * SEC); env.runTick(); }
  assert.equal(tr.get().totalMs, 0);
  online = true;
  env.advance(30 * SEC); env.runTick(); // baslangic
  env.advance(30 * SEC); env.runTick();
  assert.equal(tr.get().totalMs, 30 * SEC, 'yalniz cevrimici tick sonrasi sayilir');
  tr.shutdown();
});

test('izleyici: sure yazimi sadece degisince yapilir (degisiklik yoksa yazmaz)', () => {
  const env = fakeEnv();
  const tr = createSessionTracker({ dir: DIR, store: env.store, now: env.now, setTimer: env.setTimer, clearTimer: env.clearTimer, isOnline: () => false });
  env.advance(60 * SEC); env.runTick();
  env.advance(60 * SEC); env.runTick();
  assert.equal(env.log.writes.length, 0);
  assert.deepEqual(tr.shutdown(), { ok: true, error: undefined });
  assert.equal(env.log.writes.length, 0);
});

test('izleyici: bozuk dosya .bak-bozuk olarak yedeklenir, sayac sifirdan baslar', () => {
  const env = fakeEnv({ [SFILE]: '{{{ bozuk' });
  // Dosya metin olarak saklandi; okuma bozuk nesne doner.
  env.files.set(SFILE, 'not-json-object');
  const tr = createSessionTracker({ dir: DIR, store: env.store, now: env.now, setTimer: env.setTimer, clearTimer: env.clearTimer, isOnline: () => false });
  assert.equal(tr.get().totalMs, 0);
  assert.equal(env.log.backups.length, 1);
  assert.equal(env.log.backups[0].to, SFILE + '.bak-bozuk');
  tr.shutdown();
});

test('izleyici: gecerli dosya okunur, bozuk yedekleme yapilmaz', () => {
  const env = fakeEnv({ [SFILE]: { v: 1, totalMs: 7 * HOUR } });
  const tr = createSessionTracker({ dir: DIR, store: env.store, now: env.now, setTimer: env.setTimer, clearTimer: env.clearTimer, isOnline: () => false });
  assert.equal(tr.get().totalMs, 7 * HOUR);
  assert.equal(env.log.backups.length, 0);
  assert.equal(S.fmtDuration(tr.get().totalMs), '7 sa');
  tr.shutdown();
});

test('izleyici: yedek alinamazsa sure yazilmaz (veri korunur), throw etmez', () => {
  const env = fakeEnv({ [SFILE]: 'bozuk' });
  env.log.failBackup = true;
  const tr = createSessionTracker({ dir: DIR, store: env.store, now: env.now, setTimer: env.setTimer, clearTimer: env.clearTimer, isOnline: () => true });
  env.runTick();
  env.advance(30 * SEC); env.runTick();
  const r = tr.shutdown();
  assert.equal(r.ok, false);
  assert.equal(env.log.writes.length, 0, 'bozuk dosya ezilmez');
  assert.equal(env.files.get(SFILE), 'bozuk');
});

test('izleyici: dakika degisince emit({type:"session"}) yayinlanir', () => {
  const env = fakeEnv();
  const events = [];
  const tr = createSessionTracker({ dir: DIR, store: env.store, now: env.now, setTimer: env.setTimer, clearTimer: env.clearTimer, emit: (e) => events.push(e), isOnline: () => true });
  env.runTick(); // baslangic: online degisti -> olay
  const n0 = events.length;
  for (let i = 0; i < 4; i++) { env.advance(30 * SEC); env.runTick(); } // 120 sn: dakika 1'e gelir
  assert.equal(events.length > n0, true, 'dakika degisimi olay uretir');
  const last = events[events.length - 1];
  assert.equal(last.type, 'session');
  assert.equal(last.state.online, true);
  assert.equal(last.state.totalMs, 120 * SEC);
  tr.shutdown();
});
