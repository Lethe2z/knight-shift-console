'use strict';
// Oturum suresi: ana surec katmani. Dosya: dir/chat-session.json {v:1,totalMs}.
// Cekirdek (chat-session-utils.js) saf; burada dosya, zamanlayici ve olay yayini var.
// Hicbir metot throw etmez.

const { tr } = require('../../shared/i18n');
const fs = require('fs');
const path = require('path');
const { readJson, writeJsonAtomic } = require('../json-store');
const S = require('./chat-session-utils');

const SESSION_FILE = 'chat-session.json';
const BACKUP_SUFFIX = '.bak-bozuk';
const TICK_MS = 30 * 1000;
const WRITE_MS = 60 * 1000;
const MISSING = {}; // readJson fallback'i: dosya yok ya da okunamadi ayrimi icin

function defaultStore() {
  return {
    read: readJson,
    write: (file, data) => writeJsonAtomic(file, data),
    exists: (file) => fs.existsSync(file),
    backup: (from, to) => fs.copyFileSync(from, to),
  };
}

function createSessionTracker(opts) {
  const o = opts || {};
  if (!o.dir || typeof o.dir !== 'string') throw new TypeError(tr('Oturum veri klasörü gerekli'));
  const emit = typeof o.emit === 'function' ? o.emit : () => {};
  const store = { ...defaultStore(), ...(o.store || {}) };
  const now = typeof o.now === 'function' ? o.now : Date.now;
  const setTimer = typeof o.setTimer === 'function' ? o.setTimer : setTimeout;
  const clearTimer = typeof o.clearTimer === 'function' ? o.clearTimer : clearTimeout;
  const isOnline = typeof o.isOnline === 'function' ? o.isOnline : () => false;
  const file = path.join(o.dir, SESSION_FILE);

  let writeError = null;
  let blocked = false; // yedek alinamadiysa bozuk dosya ezilmez
  let dirty = false;
  let lastWrite = now();
  let timer = null;
  let stopped = false;

  // Bozuk dosyayi yazmadan once kopyalar. Basarisizsa sure yazilmaz (veri korunur).
  function backupCorrupt() {
    let dest = file + BACKUP_SUFFIX;
    try {
      if (store.exists(dest)) dest = file + BACKUP_SUFFIX + '-' + now();
      store.backup(file, dest);
      return true;
    } catch (e) {
      blocked = true;
      writeError = tr('Bozuk oturum dosyası yedeklenemedi; süre yazılmıyor');
      return false;
    }
  }

  function load() {
    const raw = store.read(file, MISSING);
    if (raw === MISSING) {
      if (store.exists(file)) backupCorrupt(); // var ama okunamadi
      return 0;
    }
    if (!raw || typeof raw !== 'object' || raw.v !== 1 || !Number.isFinite(raw.totalMs) || raw.totalMs < 0) {
      backupCorrupt(); // bozuk ya da eski sema: veri yedekte kalir, sifirdan baslar
      return 0;
    }
    return raw.totalMs;
  }

  const core = S.createSessionCore({ totalMs: load(), now });

  // Olay anahtari: dakika ya da cevrimici durumu degisince olay yayinlanir.
  function keyOf(s) {
    return Math.floor(s.totalMs / 60000) + ':' + Math.floor(s.currentMs / 60000) + ':' + (s.online ? 1 : 0);
  }
  let lastKey = keyOf(core.get());

  // Kalici yazim: en az WRITE_MS aralikla (force ise hemen). Hata olursa degisiklik kalir ve sonraki tick yeniden dener.
  function writeNow(force) {
    if (!dirty) return { ok: true, wrote: false };
    if (!force && now() - lastWrite < WRITE_MS) return { ok: true, wrote: false };
    if (blocked) return { ok: false, error: writeError };
    try {
      store.write(file, { v: 1, totalMs: core.get().totalMs });
      dirty = false;
      lastWrite = now();
      writeError = null;
      return { ok: true, wrote: true };
    } catch (e) {
      writeError = tr('Oturum süresi kaydedilemedi: ') + String((e && e.code) || (e && e.message) || e);
      return { ok: false, error: writeError };
    }
  }

  function step() {
    let online = false;
    try {
      online = isOnline() === true;
    } catch (e) {
      online = false;
    }
    const before = core.get().totalMs;
    core.tick(online);
    const s = core.get();
    if (s.totalMs !== before) dirty = true;
    writeNow(false);
    const k = keyOf(s);
    if (k !== lastKey) {
      lastKey = k;
      emit({ type: 'session', state: s });
    }
  }

  function schedule() {
    timer = setTimer(() => {
      timer = null;
      if (stopped) return;
      step();
      schedule();
    }, TICK_MS);
    // Zamanlayici, uygulamanin kapanmasini engellemesin (Electron ana surecinde zaten acik).
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  // Disaridan tetikleme (ornegin tercih degisimi oncesi/sonrasi): durum o anda okunur.
  function tick() {
    if (stopped) return { ok: false, error: tr('Oturum izleyicisi kapalı') };
    step();
    return { ok: true };
  }

  function get() {
    return core.get();
  }

  // Kapanista son tick + zorla yazim. Hata olursa sure kaybolmaz gibi raporlanir; throw etmez.
  function shutdown() {
    try {
      if (timer !== null) clearTimer(timer);
      timer = null;
      if (!stopped) step();
      const r = writeNow(true);
      stopped = true;
      return { ok: r.ok, error: r.error || undefined };
    } catch (e) {
      stopped = true;
      return { ok: false, error: tr('Oturum süresi kapanışta kaydedilemedi') };
    }
  }

  schedule();

  return { get, tick, shutdown };
}

module.exports = { createSessionTracker, SESSION_FILE, BACKUP_SUFFIX, TICK_MS, WRITE_MS };
