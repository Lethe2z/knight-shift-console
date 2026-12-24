'use strict';
// Lobi ana surec katmani: ayar dosyasi (lobi-config.json), kimlik (chat-identity.json ile ayni bicim)
// ve lobi-client'i baglar. Arayuz (preload -> window.dc.lobi) bu API'yi kullanir.
// Ag, dosya ve kimlik disaridan enjekte edilebilir (test icin).

const { tr } = require('../../shared/i18n');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { readJson, writeJsonAtomic } = require('../json-store');
const { createLobiClient, normalizeLobiUrl, validRoom } = require('./lobby-client');
const { generateIdentity, fingerprint, fpDisplay, sign, verify } = require('./chat-identity');
const { isPublicKey, validateName } = require('./chat-protocol');

const CONFIG_VERSION = 2; // 2: acilista genel odaya otomatik baglanma
const CONFIG_FILE = 'lobi-config.json';
const IDENTITY_FILE = 'chat-identity.json';
// Herkesin ortak genel odası (lobby-server/). Ayarlar'daki Lobi adresi bunun yerine geçer.
const DEFAULT_URL = 'wss://lobi.lobi.workers.dev';

// Ayar dosyasini sinar. Bozuk alan KAPALI sayilir (visible false, shareRoom false).
function sanitizeConfig(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  let url = '';
  if (typeof o.url === 'string' && o.url) {
    const r = normalizeLobiUrl(o.url);
    if (r.ok) url = r.base;
  }
  let name = '';
  if (typeof o.name === 'string' && o.name) {
    const nm = validateName(o.name);
    if (nm.ok) name = nm.name;
  }
  return { v: CONFIG_VERSION, url, name, visible: o.visible === true, shareRoom: o.shareRoom === true };
}

// Ilk acilis: herkes ortak genel odada baslar; ad sonradan degistirilebilir. Baglanti yine allowConnect kapisindan gecer.
function firstConfig() {
  return { ...sanitizeConfig(null), name: tr('Şövalye') + '-' + crypto.randomInt(1000, 10000), visible: true };
}

// Kimlik dosyasini sinar ve kendini imzayla dogrular (chat-manager parseIdentity ile ayni kural).
function parseIdentity(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const j = raw.privateJwk;
  if (
    !isPublicKey(raw.publicKey) ||
    !j || typeof j !== 'object' ||
    j.kty !== 'OKP' || j.crv !== 'Ed25519' ||
    typeof j.d !== 'string' || j.x !== raw.publicKey
  ) {
    return null;
  }
  try {
    const probe = 'dc-lobi-selftest';
    const priv = { kty: 'OKP', crv: 'Ed25519', d: j.d, x: j.x };
    if (!verify(raw.publicKey, probe, sign(priv, probe))) return null;
    return { ok: true, publicKey: raw.publicKey, privateJwk: priv, fp: fingerprint(raw.publicKey) };
  } catch {
    return null;
  }
}

// Varsayilan kimlik: dir/chat-identity.json. Yoksa uretir; bozuksa YENIDEN URETMEZ.
function defaultIdentityLoader(dir, store) {
  try {
    const file = path.join(dir, IDENTITY_FILE);
    const exists = typeof store.exists === 'function' ? store.exists(file) : fs.existsSync(file);
    if (!exists) {
      const gen = generateIdentity();
      store.write(file, { publicKey: gen.publicKey, privateJwk: gen.privateJwk });
    }
    const id = parseIdentity(store.read(file, null));
    if (!id) return { ok: false, error: tr('Kimlik dosyası bozuk; Lobi kullanılamıyor') };
    return id;
  } catch {
    return { ok: false, error: tr('Kimlik dosyası okunamadı') };
  }
}

function createLobiMain(opts) {
  const o = opts || {};
  if (!o.dir || typeof o.dir !== 'string') throw new TypeError(tr('Lobi veri klasörü gerekli'));
  const emit = typeof o.emit === 'function' ? o.emit : () => {};
  const store = o.store || { read: readJson, write: writeJsonAtomic };
  const roomAddress = typeof o.roomAddress === 'function' ? o.roomAddress : async () => null;
  // Baglanma kapisi (sohbet tercihi): false iken gorunur olsa bile baglanilmaz. Varsayilan: her zaman izinli.
  const allowConnectFn = typeof o.allowConnect === 'function' ? o.allowConnect : () => true;
  function allowConnect() {
    try {
      return allowConnectFn() === true;
    } catch (e) {
      return false;
    }
  }
  const defaultUrl = typeof o.defaultUrl === 'string' ? o.defaultUrl : DEFAULT_URL;
  const configPath = path.join(o.dir, CONFIG_FILE);

  const saved = store.read(configPath, null);
  const isFirstRun = !saved && !(typeof store.exists === 'function' ? store.exists(configPath) : fs.existsSync(configPath));
  let cfg = isFirstRun ? firstConfig() : sanitizeConfig(saved);

  const identity = typeof o.identityLoader === 'function'
    ? o.identityLoader(o.dir)
    : defaultIdentityLoader(o.dir, store);

  let client = null;
  if (identity && identity.ok) {
    client = createLobiClient({
      identity,
      WebSocket: o.WebSocket,
      emit,
      now: o.now,
      setTimer: o.setTimer,
      clearTimer: o.clearTimer,
      rng: o.rng,
      // Oda adresi yalniz paylasim acikken ve her hello/beat aninda okunur.
      roomProvider: async () => (cfg.shareRoom ? validRoom(await roomAddress()) : null),
    });
  }
  const idError = identity && !identity.ok ? identity.error : tr('Kimlik yok');

  function fail(error) {
    return { ok: false, error };
  }

  function save() {
    store.write(configPath, cfg);
  }

  // Ayarin gerektirdigi baglanti durumunu uygular.
  function applyConfig() {
    if (!client) return;
    client.configure({ url: cfg.url || defaultUrl, name: cfg.name });
    if (cfg.visible && allowConnect()) client.connect();
    else client.disconnect();
  }

  if (client && (isFirstRun || (saved && saved.v !== CONFIG_VERSION))) {
    // Eski surumde odaya katilmis ama "Cevrimdisi gorun" secimi yuzunden hic baglanamamis olabilir: bir kez haber verilir.
    if (!isFirstRun && cfg.visible && typeof o.onLegacyJoin === 'function') o.onLegacyJoin();
    save();
  }
  if (client) applyConfig();

  // Kapi kosulu degisince (ornegin sohbet tercihi verildi) baglanti durumunu yeniden uygular.
  function refresh() {
    if (!client) return fail(idError);
    applyConfig();
    return { ok: true };
  }

  function get() {
    const s = client ? client.state() : { state: 'off', error: idError, users: [], history: [], bans: [], you: null, channels: { supported: false, list: [], invites: [] } };
    return {
      config: { ...cfg, url: cfg.url || defaultUrl },
      state: s.state,
      error: s.error,
      users: s.users,
      history: s.history,
      bans: s.bans || [],
      channels: s.channels,
      identity: client
        ? { fp: identity.fp, publicKey: identity.publicKey }
        : null,
      admin: !!(s.you && s.you.admin),
      blocked: !allowConnect(),
    };
  }

  // Ayar kismi guncellenir: url, name, visible, shareRoom. Gecersiz alan tum degisikligi reddeder.
  function setConfig(partial) {
    if (!partial || typeof partial !== 'object') return fail(tr('Geçersiz ayar'));
    const next = { ...cfg };
    if ('url' in partial) {
      if (partial.url === '' || partial.url === null) {
        next.url = '';
      } else {
        const r = normalizeLobiUrl(partial.url);
        if (!r.ok) return fail(r.error);
        next.url = r.base === defaultUrl ? '' : r.base; // varsayılan adres değişirse kullanıcı da onu izler
      }
    }
    if ('name' in partial) {
      if (partial.name === '' || partial.name === null) {
        next.name = '';
      } else {
        const nm = validateName(partial.name);
        if (!nm.ok) return fail(nm.error);
        next.name = nm.name;
      }
    }
    if ('visible' in partial) {
      if (typeof partial.visible !== 'boolean') return fail(tr('visible true/false olmalı'));
      next.visible = partial.visible;
    }
    if ('shareRoom' in partial) {
      if (typeof partial.shareRoom !== 'boolean') return fail(tr('shareRoom true/false olmalı'));
      next.shareRoom = partial.shareRoom;
    }
    if (!client) return fail(idError);
    const shareChanged = next.shareRoom !== cfg.shareRoom;
    cfg = { ...next, v: CONFIG_VERSION };
    save();
    applyConfig();
    if (shareChanged && cfg.visible && client) client.restart();
    return { ok: true, config: { ...cfg } };
  }

  function need() {
    return client ? null : fail(idError);
  }

  function send(text) {
    return need() || client.sendChat(text);
  }

  function kick(fp) {
    return need() || client.kick(fp);
  }

  function ban(fp) {
    return need() || client.ban(fp);
  }

  function unban(fp) {
    return need() || client.unban(fp);
  }

  // Engel listesini ister (yalniz yonetici). Yanit 'bans' olayi ve get().bans ile gelir.
  function banlist() {
    return need() || client.banlist();
  }

  // Ozel kanallar (channel-client.js): op create/join/leave/delete/invite/accept/decline/nick/msg
  async function channel(op, name, arg) {
    return need() || client.channel(op, name, arg);
  }

  async function channelFile(id, name, data) {
    return need() || client.channelFile(id, name, data);
  }

  function channelGetFile(id) {
    return need() || client.channelGetFile(id);
  }

  // Kimligim: parmak izi (goruntu bicimi dahil) ve GENEL anahtar. Ozel anahtar asla cikmaz.
  function me() {
    if (!client) return fail(idError);
    return { ok: true, fp: identity.fp, display: fpDisplay(identity.fp), publicKey: identity.publicKey };
  }

  function shutdown() {
    if (client) client.shutdown();
    return { ok: true };
  }

  return { get, setConfig, send, kick, ban, unban, banlist, me, refresh, shutdown, channel, channelFile, channelGetFile };
}

module.exports = { createLobiMain, sanitizeConfig, parseIdentity, defaultIdentityLoader, CONFIG_FILE, IDENTITY_FILE };
