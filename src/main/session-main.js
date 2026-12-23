'use strict';
/* Oturum sekmeleri + Token tasarrufu: ana süreç yöneticisi.
   - Sekme/grup/oturum ayarları userData\sessions.json içinde (sürümlü; saf doğrulama session-utils.js'te).
   - Açık oturumların yazışması ve ajan bağı session-live.js'te; bağlam sayaçları da orada saklanır (live).
   - Oturum başına: otomatik context temizleme, çok uzayınca yeni sohbet, paralel alt ajan yönergesi, rol yönergesi.
   - Temizleme model çağrısı yapmaz: yerel kısa özet (son istekler + son yanıtın sonu) bir sonraki ilk mesaja "veri" olarak eklenir.
   - .dc-beyin dosyalarına dokunmaz; ikinci beyin açıksa kendi özetini zaten ilk mesaja ekler. */
const { tr } = require('../shared/i18n');
const path = require('path');
const JS = require('./json-store');
const SU = require('../shared/session-utils');

const keyOf = (slot, sid) => (sid ? slot + '#' + sid : slot);
const okSid = (sid) => sid === '' || (typeof sid === 'string' && /^s[0-9]{1,6}$/.test(sid));

// Diskten gelen (ya da boş) konuşma sayaçları.
function cleanConvo(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, c = r.carry && typeof r.carry === 'object' ? r.carry : {};
  const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0), s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  return {
    chars: num(r.chars), turns: num(r.turns), pendingCarry: s(r.pendingCarry, 2000), dirHash: s(r.dirHash, 40),
    carry: { asks: (Array.isArray(c.asks) ? c.asks : []).filter((x) => typeof x === 'string').slice(-5).map((x) => x.slice(0, 160)), tail: s(c.tail, 400) },
  };
}

function createSessionMain(deps) {
  const { dir, send, live = null } = deps;
  const file = path.join(dir, 'sessions.json');
  let state = SU.sanitize(JS.readJson(file, null));
  state = Object.assign({}, state, { roles: SU.withNewPresets(state.roles) }); // eski kayıtlara 'Plan ajanı' rolü eklenir
  const convos = new Map(); // key -> { chars, turns, carry, pendingCarry, dirHash }

  const save = () => {
    try { JS.writeJsonAtomic(file, SU.persistable(state)); } catch (e) { console.error(tr('[oturum] yazılamadı:'), e && e.message); }
  };
  const convoOf = (slot, sid) => {
    const k = keyOf(slot, sid);
    if (!convos.has(k)) convos.set(k, cleanConvo(live && live.convoOf(slot, sid)));
    return convos.get(k);
  };
  const keepConvo = (slot, sid) => { if (live) live.setConvo(slot, sid, convoOf(slot, sid)); };
  const tabOf = (slot, sid) => {
    const sd = state.slots[slot];
    return sd ? sd.tabs.find((t) => t.id === sid) || null : null;
  };

  function get() { return { state, parallel: SU.PARALLEL_SUPPORT, presets: SU.ROLE_PRESETS }; }
  function setState(next) {
    state = SU.sanitize(next);
    save();
    return { ok: true, state };
  }
  function saverOf(slot, sid) {
    const t = tabOf(slot, sid);
    return t ? t.saver : SU.defaultSaver();
  }

  // Mesajın başına (yalnızca konuşmanın ilk mesajında ya da yönerge değişince) özet ve yönergeler eklenir.
  function decorate(slot, sid, message, isFirst, provider) {
    if (!SU.SLOTS.includes(slot) || !okSid(sid)) return message;
    const c = convoOf(slot, sid);
    if (isFirst) c.dirHash = '';
    let out = message;
    if (isFirst && c.pendingCarry) {
      out = tr('[Önceki bağlam özeti]\n') + c.pendingCarry + tr('\n[/Önceki bağlam özeti]\n\n') + out;
      c.pendingCarry = '';
    }
    const dirs = SU.composeDirectives(saverOf(slot, sid), provider, state.roles);
    const h = dirs ? SU.hashText(dirs) : '';
    if (dirs && (isFirst || c.dirHash !== h)) out = SU.applyDirectives(out, dirs);
    c.dirHash = h;
    keepConvo(slot, sid);
    return out;
  }

  // Tur bitince çağrılır. Dönüş: '' | 'clear' | 'new'. Eşik aşıldıysa özet hazırlanır ve sayaç sıfırlanır.
  function noteTurn(slot, sid, info) {
    if (!SU.SLOTS.includes(slot) || !okSid(sid)) return '';
    const c = convoOf(slot, sid);
    const i = info && typeof info === 'object' ? info : {};
    c.chars += (Number(i.promptChars) || 0) + String(i.reply || '').length;
    c.turns += 1;
    c.carry = SU.buildCarry(c.carry, i.userMsg, i.reply);
    const action = SU.decideAction(saverOf(slot, sid), c);
    if (!action) { keepConvo(slot, sid); return ''; }
    const tokens = SU.estimateTokens(c.chars);
    c.pendingCarry = SU.carryText(c.carry);
    c.chars = 0; c.turns = 0; c.carry = { asks: [], tail: '' }; c.dirHash = '';
    keepConvo(slot, sid);
    try { send('session:auto', { slot, sid, kind: action, tokens }); } catch (e) { /* pencere yoksa sessiz */ }
    return action;
  }
  // Ajan eski konuşmayı bulamadı: bir sonraki mesaj yeni konuşmayı kısa özetle açar.
  function lostConvo(slot, sid) {
    if (!SU.SLOTS.includes(slot) || !okSid(sid)) return;
    const c = convoOf(slot, sid);
    c.pendingCarry = SU.carryText(c.carry);
    c.chars = 0; c.turns = 0; c.dirHash = '';
    keepConvo(slot, sid);
  }
  // Elle "yeni sohbet": sayaçlar ve bekleyen özet sıfırlanır.
  function reset(slot, sid) {
    if (!SU.SLOTS.includes(slot) || !okSid(sid)) return;
    convos.delete(keyOf(slot, sid));
  }
  function usage(slot, sid) {
    const c = convoOf(slot, sid);
    return { tokens: SU.estimateTokens(c.chars), turns: c.turns };
  }
  const keepOpen = () => state.keep !== false;
  function stop() { save(); }

  const planOf = (slot, sid) => (SU.SLOTS.includes(slot) && okSid(sid) ? SU.sanitizeSaver(saverOf(slot, sid)).plan === true : false);
  // Etkin izin düzeyi (oturum seçimi > Ayarlar varsayılanı > default).
  const permOf = (slot, sid, provider) => (SU.SLOTS.includes(slot) && okSid(sid) ? SU.effectivePerm(saverOf(slot, sid), state.defaults, provider) : 'default');
  return { permOf, planOf, get, setState, saverOf, decorate, noteTurn, lostConvo, reset, usage, keepOpen, stop };
}

module.exports = { createSessionMain, keyOf, okSid };
