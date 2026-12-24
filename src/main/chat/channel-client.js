'use strict';
// Özel kanallar (ana süreç): genel odanın açık bağlantısı üzerinden kanal kurma, katılma, davet, mesaj ve dosya.
// Bağlantı ve imza lobby-client.js'ten gelir. Gelen kareler denetlenip sade olaylara çevrilir.
const crypto = require('crypto');
const { promisify } = require('util');
const { tr } = require('../../shared/i18n');
const { validateName, cleanText, isFingerprint } = require('./chat-protocol');
const { cleanFileName, FILE_LIMITS } = require('./chat-files');

const scrypt = promisify(crypto.scrypt);
const REPLY_MS = 15 * 1000;
const CHUNK = 256 * 1024;
const PART_MS = 2 * 60 * 1000;   // yarım kalan dosya bu sürede tamamlanmazsa atılır
const MAX_HISTORY = 200;
const MAX_CHANNELS = 20;
const MAX_USERS = 50;
const OPS = ['create', 'join', 'leave', 'delete', 'invite', 'accept', 'decline', 'nick', 'msg'];

const CODE_TEXT = {
  taken: tr('Bu adda bir kanal var. Başka bir ad seç ya da kanala katıl.'),
  nochan: tr('Bu adda bir kanal yok.'),
  badpw: tr('Şifre yanlış.'),
  needpw: tr('Bu kanal şifreli; şifresini yaz.'),
  limit: tr('Kanal sınırına ulaştın; önce birinden ayrıl.'),
  full: tr('Kanal dolu.'),
  denied: tr('Bunu yalnız kanalın sahibi yapabilir.'),
  offline: tr('Bu kişi şu an çevrimiçi değil.'),
  member: tr('Bu kişi zaten kanalda.'),
  wait: tr('Bu kişiyi az önce davet ettin; biraz bekle.'),
  noinvite: tr('Davetin süresi dolmuş.'),
  name: tr('Bu ad kullanılamaz ya da kullanımda.'),
  rate: tr('Çok hızlı; biraz bekle.'),
  size: tr('Mesaj çok uzun (en fazla 500 karakter).'),
};

const channelKey = (name) => String(name).trim().replace(/^#/, '').toLowerCase();
const fail = (code, error) => ({ ok: false, code, error: error || CODE_TEXT[code] || tr('İşlem yapılamadı.') });

// Şifre bilgisayardan çıkmaz: kanal adına bağlı, tek yönlü bir özet gönderilir. Boş şifre boş kalır.
async function passwordProof(name, password) {
  if (!password) return '';
  const key = await scrypt(String(password).normalize('NFC'), 'dc-kanal|' + channelKey(name), 32);
  return key.toString('base64url');
}

// deps: { send(op, ch, a, r) -> {ok,error}, sendRaw(kare) -> {ok,error}, isReady() -> bool, emit, fp, setTimer, clearTimer, now }
function createChannels({ send, sendRaw, isReady, emit, fp, setTimer, clearTimer, now }) {
  const list = new Map();     // anahtar -> { id, name, owner, locked, users, history }
  const waiting = new Map();  // istek no -> { done, timer }
  const invites = new Map();  // anahtar -> { id, name, from, ts }
  const files = new Map();    // dosya no -> { ch, name, size, parts, have, data, at }
  let supported = false;
  let seq = 0;

  const view = (c) => ({ ...c, users: c.users.slice(), history: c.history.slice() });
  const changed = () => emit({ type: 'channels' });

  function cleanPerson(p) {
    if (!p || !isFingerprint(p.fp)) return null;
    const nm = validateName(p.name);
    return nm.ok ? { fp: p.fp, name: nm.name, owner: p.owner === true, self: p.fp === fp } : null;
  }
  const cleanUsers = (users) => (Array.isArray(users) ? users.slice(0, MAX_USERS).map(cleanPerson).filter(Boolean) : []);
  function cleanMsg(m) {
    const from = m && cleanPerson(m.from);
    const text = from && cleanText(m.text);
    return text && text.ok ? { fp: from.fp, name: from.name, text: text.text, ts: Number.isFinite(m.ts) ? m.ts : now(), self: from.self } : null;
  }
  function push(c, item) {
    c.history.push(item);
    if (c.history.length > MAX_HISTORY) c.history.shift();
  }

  function settle(r, result) {
    const w = waiting.get(r);
    if (!w) return;
    waiting.delete(r);
    clearTimer(w.timer);
    w.done(result);
  }

  function request(op, ch, a = '') {
    if (!isReady()) return Promise.resolve(fail('off', tr('Önce genel odaya bağlan.')));
    if (!supported) return Promise.resolve(fail('old', tr('Oda sunucusu henüz özel kanalları desteklemiyor.')));
    const r = String(++seq);
    return new Promise((done) => {
      waiting.set(r, { done, timer: setTimer(() => settle(r, fail('timeout', tr('Sunucu yanıt vermedi; yeniden dene.'))), REPLY_MS) });
      const sent = send(op, ch, a, r);
      if (!sent.ok) settle(r, fail('send', sent.error));
    });
  }

  async function run(op, name, arg) {
    if (!OPS.includes(op)) return fail('format');
    const ch = String(name == null ? '' : name).trim().replace(/^#/, '');
    if (op === 'create' || op === 'join') {
      const nm = validateName(ch);
      if (!nm.ok) return fail('name', tr('Kanal adı 2–20 karakter olmalı: harf, rakam, _ . -'));
      return request(op, nm.name, await passwordProof(nm.name, arg));
    }
    if (op === 'msg') {
      const text = cleanText(arg);
      if (!text.ok) return text.error === 'long' ? fail('size') : fail('format', tr('Mesaj boş olamaz'));
      return request(op, ch, text.text);
    }
    if (op === 'accept' || op === 'decline') {
      const res = await request(op, ch);
      if (res.ok || res.code === 'noinvite' || res.code === 'nochan') { invites.delete(channelKey(ch)); emit({ type: 'invites' }); }
      return res;
    }
    return request(op, ch, String(arg == null ? '' : arg));
  }

  // ---- gelen kareler ----

  function onFrame(m) {
    if (m.ev === 'res') return void settle(m.r, m.ok === true ? { ok: true, id: String(m.ch) } : fail(String(m.code)));
    if (m.ev === 'filefail') return emit({ type: 'channel-note', text: tr('Dosya aktarılamadı') });
    const id = typeof m.ch === 'string' ? m.ch.slice(0, 40) : '';
    if (m.ev === 'open') {
      const nm = validateName(m.name);
      if (!nm.ok || channelKey(nm.name) !== id || (!list.has(id) && list.size >= MAX_CHANNELS)) return;
      const old = list.get(id);
      const files_ = old ? old.history.filter((x) => x.file) : []; // yeniden bağlanınca dosya satırları kaybolmasın
      const history = (Array.isArray(m.history) ? m.history.map(cleanMsg).filter(Boolean) : []).concat(files_).sort((x, y) => x.ts - y.ts);
      list.set(id, { id, name: nm.name, owner: m.owner === true, locked: m.locked === true, users: cleanUsers(m.users), history });
      invites.delete(id);
      emit({ type: 'invites' });
      return changed();
    }
    if (m.ev === 'invite') {
      const nm = validateName(m.name);
      const from = cleanPerson(m.from);
      if (!nm.ok || !from || channelKey(nm.name) !== id || (!invites.has(id) && invites.size >= MAX_CHANNELS)) return;
      const invite = { id, name: nm.name, from: from.name, fp: from.fp, ts: now() };
      invites.set(id, invite);
      return emit({ type: 'invites', fresh: invite });
    }
    const c = list.get(id);
    if (!c) return;
    if (m.ev === 'users') { c.users = cleanUsers(m.users); return changed(); }
    if (m.ev === 'gone') { list.delete(id); emit({ type: 'channel-gone', id, name: c.name, reason: m.reason === 'deleted' && !c.owner ? 'deleted' : 'left' }); return changed(); }
    if (m.ev === 'declined') return emit({ type: 'channel-declined', id, name: String(m.name).slice(0, 20) });
    if (m.ev === 'msg') {
      const msg = cleanMsg(m.m);
      if (msg) { push(c, msg); emit({ type: 'channel-msg', id, msg }); }
      return;
    }
    if (m.ev === 'chunk') onChunk(c, m);
  }

  // ---- dosyalar: parçalar kanaldakilere doğrudan geçer, sunucuda kalmaz ----

  function keep(id, file) {
    let total = file.size;
    for (const f of files.values()) total += f.size;
    for (const [old, f] of files) {
      if (total <= FILE_LIMITS.TOTAL) break;
      files.delete(old);
      total -= f.size;
    }
    files.set(id, file);
  }

  function announce(c, id, file, from) {
    const item = { ...from, ts: now(), file: { id, name: file.name, size: file.size } };
    push(c, item);
    emit({ type: 'channel-msg', id: c.id, msg: item });
  }

  function onChunk(c, m) {
    const from = cleanPerson(m.from);
    if (!from || !/^[0-9a-f]{32}$/.test(m.id) || typeof m.data !== 'string') return;
    for (const [id, f] of files) if (!f.data && now() - f.at > PART_MS) files.delete(id);
    let f = files.get(m.id);
    if (!f) {
      if (!Number.isInteger(m.size) || m.size < 1 || m.size > FILE_LIMITS.FILE || m.n !== Math.ceil(m.size / CHUNK)) return;
      f = { ch: c.id, fp: from.fp, name: cleanFileName(m.name), size: m.size, parts: new Array(m.n), have: 0, data: null, at: now() };
      keep(m.id, f);
    }
    if (f.data || f.ch !== c.id || f.fp !== from.fp || !Number.isInteger(m.i) || m.i < 0 || m.i >= f.parts.length || f.parts[m.i]) return;
    f.parts[m.i] = Buffer.from(m.data, 'base64');
    f.have += 1;
    f.at = now();
    if (f.have < f.parts.length) return;
    const data = Buffer.concat(f.parts);
    if (data.length !== f.size) { files.delete(m.id); return; }
    f.data = data;
    f.parts = null;
    announce(c, m.id, f, { fp: from.fp, name: from.name, self: false });
  }

  async function sendFile(chId, name, data) {
    const c = list.get(channelKey(chId));
    if (!c || !isReady()) return fail('nochan', tr('Kanala bağlı değilsin.'));
    if (!Buffer.isBuffer(data) || !data.length) return fail('format', tr('Dosya boş'));
    if (data.length > FILE_LIMITS.FILE) return fail('size', tr('Dosya çok büyük (en fazla 10 MB)'));
    if (c.users.filter((u) => !u.self).length === 0) return fail('alone', tr('Kanalda senden başka kimse yok; dosya yalnız o an kanalda olanlara gider.'));
    const id = crypto.randomBytes(16).toString('hex');
    const clean = cleanFileName(name);
    const n = Math.ceil(data.length / CHUNK);
    for (let i = 0; i < n; i++) {
      const sent = sendRaw({ t: 'chf', ch: c.id, id, i, n, size: data.length, name: clean, data: data.subarray(i * CHUNK, (i + 1) * CHUNK).toString('base64') });
      if (!sent.ok) return fail('send', sent.error);
    }
    const file = { ch: c.id, fp, name: clean, size: data.length, parts: null, have: n, data, at: now() };
    keep(id, file);
    const me = c.users.find((u) => u.self);
    announce(c, id, file, { fp, name: me ? me.name : '', self: true });
    return { ok: true, id };
  }

  function getFile(id) {
    const f = files.get(id);
    return f && f.data ? { ok: true, name: f.name, data: f.data } : fail('nofile', tr('Dosya artık bellekte değil.'));
  }

  // ---- bağlantı durumu ----

  // Karşılama: üyesi olunan kanalların listesi (eski sunucuda yok). Listede olmayan kanal biz yokken silinmiştir.
  // Ardından sunucu her kanalı içeriğiyle ayrıca açar.
  function welcome(ids) {
    supported = Array.isArray(ids);
    for (const id of [...list.keys()]) if (!supported || !ids.includes(id)) list.delete(id);
    changed();
  }
  // Bağlantı koptu: kanallar ekranda kalır, kişi listesi boşalır; yeniden bağlanınca sunucu tazeler.
  function lost() {
    for (const r of [...waiting.keys()]) settle(r, fail('off', tr('Bağlantı koptu; yeniden dene.')));
    for (const c of list.values()) c.users = [];
    invites.clear();
    emit({ type: 'invites' });
    changed();
  }

  return {
    run, sendFile, getFile, onFrame, welcome, lost,
    state: () => ({ supported, list: [...list.values()].map(view), invites: [...invites.values()] }),
  };
}

module.exports = { createChannels, passwordProof, channelKey, OPS };
