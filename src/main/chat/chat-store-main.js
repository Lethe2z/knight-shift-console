'use strict';
// Sohbet yerel deposu: ana surec katmani. Dosyalar: dir/chat-history.json ve dir/chat-prefs.json.
// Cekirdek (chat-store-utils.js) saf; burada dosya, debounce ve olay yayini var.
// Hicbir metot throw etmez: {ok,...} / {ok:false,error} doner.

const { tr } = require('../../shared/i18n');
const fs = require('fs');
const path = require('path');
const { readJson, writeJsonAtomic } = require('../json-store');
const U = require('./chat-store-utils');

const HISTORY_FILE = 'chat-history.json';
const PREFS_FILE = 'chat-prefs.json';
const BACKUP_SUFFIX = '.bak-bozuk';
const DEBOUNCE_MS = 400;
const MISSING = {}; // readJson fallback'i: dosya yok ya da okunamadi ayrimi icin

function defaultStore() {
  return {
    read: readJson,
    // Sikistirilmis yazim: diskteki bayt, kotanin olctugu JSON ile ayni.
    write: (file, data) => writeJsonAtomic(file, data, 0),
    exists: (file) => fs.existsSync(file),
    backup: (from, to) => fs.copyFileSync(from, to),
  };
}

function createChatStore(opts) {
  const o = opts || {};
  if (!o.dir || typeof o.dir !== 'string') throw new TypeError(tr('Sohbet veri klasörü gerekli'));
  const emit = typeof o.emit === 'function' ? o.emit : () => {};
  const store = { ...defaultStore(), ...(o.store || {}) };
  const now = typeof o.now === 'function' ? o.now : Date.now;
  const setTimer = typeof o.setTimer === 'function' ? o.setTimer : setTimeout;
  const clearTimer = typeof o.clearTimer === 'function' ? o.clearTimer : clearTimeout;
  const historyPath = path.join(o.dir, HISTORY_FILE);
  const prefsPath = path.join(o.dir, PREFS_FILE);
  const exists = (f) => store.exists(f);

  let writeError = null;
  let historyBlocked = false; // yedek alinamadiysa bozuk dosya ezilmez
  let timer = null;

  // Bozuk dosyayi yazmadan once kopyalar. Basarisizsa gecmis yazilmaz (veri korunur).
  function backupCorrupt() {
    let dest = historyPath + BACKUP_SUFFIX;
    try {
      if (exists(dest)) dest = historyPath + BACKUP_SUFFIX + '-' + now();
      store.backup(historyPath, dest);
      return true;
    } catch (e) {
      historyBlocked = true;
      writeError = tr('Bozuk geçmiş dosyası yedeklenemedi; geçmiş yazılmıyor');
      return false;
    }
  }

  function loadHistory() {
    const raw = store.read(historyPath, MISSING);
    if (raw === MISSING) {
      if (exists(historyPath)) backupCorrupt(); // var ama okunamadi
      return undefined;
    }
    if (!raw || typeof raw !== 'object' || raw.v !== 1) {
      backupCorrupt(); // bozuk ya da eski sema: veri yedekte kalir, bos baslar
    }
    return raw;
  }

  const rawPrefs = store.read(prefsPath, null);
  const core = U.createStoreCore({ doc: loadHistory(), prefs: rawPrefs, now });

  // Olaylar gecmis tasimaz (withHistory false); get() gecmisi dahil eder.
  function stateOut(withHistory) {
    return { ...core.state(withHistory === true), writeError };
  }

  // Kalici yazim: degisiklik yoksa hicbir sey yazmaz. Hata olursa degisiklik kalir (dirty), mesaj kaybolmaz.
  function writeNow() {
    if (!core.takeDirty()) return { ok: true, wrote: false };
    try {
      if (historyBlocked) {
        core.markDirty();
        return { ok: false, error: writeError };
      }
      store.write(historyPath, core.docForWrite());
      store.write(prefsPath, core.prefsForWrite());
      writeError = null;
      return { ok: true, wrote: true };
    } catch (e) {
      core.markDirty();
      writeError = tr('Sohbet kaydedilemedi: ') + String((e && e.code) || (e && e.message) || e);
      return { ok: false, error: writeError };
    }
  }

  function schedule() {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      writeNow();
      emit({ type: 'state', state: stateOut(false) });
    }, DEBOUNCE_MS);
  }

  function run(fn) {
    try {
      return fn();
    } catch (e) {
      return { ok: false, error: tr('Sohbet deposu hatası') };
    }
  }

  // Her degisiklikten sonra: yazmayi planla, state yayinla; kota sorusu gerekiyorsa quota olayi da yayinla.
  function changed(askQuota) {
    schedule();
    emit({ type: 'state', state: stateOut(false) });
    if (askQuota) emit({ type: 'quota', state: stateOut(false) });
  }

  function strip(r) {
    const { askQuota, ...rest } = r;
    return rest;
  }

  function apply(fn) {
    return run(() => {
      const r = fn();
      if (r.ok) changed(r.askQuota === true);
      return strip(r);
    });
  }

  return {
    get: () => run(() => ({ ok: true, state: stateOut(true) })),
    // Acilis icin dahili okuma (lobi kapisi). Gecmis kopyalanmaz.
    prefsGet: () => core.prefsState(),
    append: (id, meta, msg) => apply(() => core.append(id, meta, msg)),
    markUnread: (id) => apply(() => core.markUnread(id)),
    clearUnread: (id) => apply(() => core.clearUnread(id)),
    clear: (ids) => apply(() => core.clear(ids)),
    clearAll: () => apply(() => core.clearAll()),
    addQuota: () => apply(() => core.addQuota()),
    setPrefs: (p) => apply(() => core.setPrefs(p)),
    decide: (p) => apply(() => core.decide(p)),
    flush: () => run(() => {
      if (timer !== null) clearTimer(timer);
      timer = null;
      const r = writeNow();
      return { ok: r.ok, error: r.error || undefined, state: stateOut(false) };
    }),
    shutdown: () => run(() => {
      if (timer !== null) clearTimer(timer);
      timer = null;
      const r = writeNow();
      return { ok: r.ok, error: r.error || undefined };
    }),
  };
}

module.exports = { createChatStore, HISTORY_FILE, PREFS_FILE, DEBOUNCE_MS };
