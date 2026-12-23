'use strict';
/* Açık oturumların kalıcı hali (yalnız ana süreç): program ya da bilgisayar kapansa bile kalınan yerden sürer.
   userData\acik-oturumlar\ altında, oturum başına:
   - <yuva>-<sid>.jsonl : ekrandaki yazışma (kullanıcı mesajı, yanıt parçaları, ayraçlar)
   - <yuva>-<sid>.yarim : akan yanıtın o ana kadarki hali (ani kapanmada kaybolmasın diye birkaç saniyede bir yazılır)
   - durum.json         : ajan tarafındaki konuşma kimliği (--resume / thread) ve bağlam sayaçları
   Oturum elle kapatılınca ya da temizlenince dosyaları silinir. Hiçbir hata paneli bozmaz: yalnız konsola yazılır. */
const { tr } = require('../shared/i18n');
const fs = require('fs');
const path = require('path');
const JS = require('./json-store');

const LIMIT = { turns: 100, log: 1500000, file: 8 * 1024 * 1024, text: 400 * 1024, segs: 400, small: 4000 };
const PARTIAL_MS = 4000;
const STALE_MS = 7 * 24 * 3600 * 1000;
const KEY_RE = /^(left|right)-(s[0-9]{1,6})$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const PROVIDERS = ['claude', 'gemini', 'gpt'];
const KINDS = ['text', 'tool', 'err', 'raw', 'warn'];
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const cut = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const keyOf = (slot, sid) => { const k = slot + '-' + sid; return KEY_RE.test(k) ? k : ''; };

const AUTH_TEXT = tr('Giriş gerekli: bir terminalde ajanı çalıştırıp giriş yap (kod/şifreyi uygulamaya girme).');
const cutNote = (canResume) => (canResume
  ? tr('Uygulama kapandığı için bu yanıt yarıda kaldı. "devam et" yazarsan ajan kaldığı yerden sürdürür.')
  : tr('Uygulama kapandığı için bu yanıt yarıda kaldı. Mesajı yeniden gönder.'));

// CLI olayını yanıt parçalarına işler. renderer.js'teki olay akışıyla aynı sonucu verir. t: { segs, delta, text }
function applyEvent(t, ev) {
  const push = (s) => { if (t.segs.length < LIMIT.segs) t.segs.push(s); };
  const add = (text, sep) => {
    const last = t.segs[t.segs.length - 1];
    if (last && last.kind === 'text') last.text = cut(last.text + (sep ? '\n\n' : '') + text, LIMIT.text);
    else push({ kind: 'text', text: cut(text, LIMIT.text) });
    t.text = true;
  };
  switch (ev.type) {
    case 'text_delta': if (ev.text) { t.delta = true; add(ev.text, false); } break;
    case 'text': if (!t.delta && ev.text) add(ev.text, true); break;
    case 'tool': push({ kind: 'tool', name: cut(ev.name, 60), input: cut(typeof ev.input === 'string' ? ev.input : '', 160) }); break;
    case 'result':
      if (ev.isError) push({ kind: 'err', text: cut(ev.text || tr('Hata'), LIMIT.small) });
      else if (!t.text && ev.text) add(ev.text, false);
      break;
    case 'raw': push({ kind: 'raw', text: cut(ev.text, LIMIT.small) }); break;
    case 'stderr': if (ev.text && ev.text.trim()) push({ kind: 'err', text: cut(ev.text.trimEnd(), LIMIT.small) }); break;
    case 'auth': push({ kind: 'err', text: cut(ev.text || AUTH_TEXT, LIMIT.small) }); break;
    case 'error': push({ kind: 'err', text: cut(tr('Hata: ') + ev.text, LIMIT.small) }); break;
    case 'exit':
      if (ev.stopped) push({ kind: 'warn', text: tr('Durduruldu.') });
      else if (ev.code !== 0) push({ kind: 'err', text: cut(tr('Süreç kodu ') + ev.code + tr(' ile bitti') + (ev.detail ? '\n' + ev.detail : ''), LIMIT.small) });
      break;
    default: break;
  }
  return t;
}

function cleanItem(r) {
  if (!isObj(r)) return null;
  const provider = PROVIDERS.includes(r.provider) ? r.provider : '';
  if (r.t === 'sen') return { t: 'sen', provider, text: cut(r.text, LIMIT.text) };
  if (r.t === 'ayrac') return { t: 'ayrac', text: cut(r.text, 200) };
  if (r.t !== 'yanit') return null;
  const segs = (Array.isArray(r.segs) ? r.segs : []).slice(0, LIMIT.segs).filter((s) => isObj(s) && KINDS.includes(s.kind)).map((s) => (s.kind === 'tool'
    ? { kind: 'tool', name: cut(s.name, 60), input: cut(s.input, 160) } : { kind: s.kind, text: cut(s.text, LIMIT.text) }));
  return { t: 'yanit', provider, segs };
}
function cleanSession(s) {
  return isObj(s) && PROVIDERS.includes(s.provider) && typeof s.cwd === 'string' && s.cwd && typeof s.id === 'string' && ID_RE.test(s.id)
    ? { provider: s.provider, cwd: s.cwd, id: s.id } : null;
}

function createSessionLive({ dir, now = Date.now }) {
  const root = path.join(dir, 'acik-oturumlar');
  const stateFile = path.join(root, 'durum.json');
  const open = new Map(); // anahtar -> { provider, turn, at }
  let links = {};
  let closed = false;
  const guard = (fn, fallback) => { try { return fn(); } catch (e) { console.error('[acik-oturum]', e && e.message); return fallback; } };
  const fileOf = (k, ext) => path.join(root, k + ext);
  const rm = (f) => fs.rmSync(f, { force: true });

  guard(() => {
    if (!fs.existsSync(stateFile)) return;
    const raw = JS.readJson(stateFile, null);
    for (const k of Object.keys((raw && raw.links) || {})) if (KEY_RE.test(k) && isObj(raw.links[k])) links[k] = { session: cleanSession(raw.links[k].session), convo: isObj(raw.links[k].convo) ? raw.links[k].convo : null };
  });
  const saveLinks = () => guard(() => { fs.mkdirSync(root, { recursive: true }); JS.writeJsonAtomic(stateFile, { v: 1, links }); });
  const append = (k, item) => guard(() => { fs.mkdirSync(root, { recursive: true }); const fd = fs.openSync(fileOf(k, '.jsonl'), 'a'); // satır başı boşluk: önceki satır elektrik kesintisinde yarım kaldıysa yenisi bozulmaz
    try { fs.writeSync(fd, '\n' + JSON.stringify(item) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  });
  const linkOf = (k) => links[k] || (links[k] = { session: null, convo: null });

  function start(slot, sid, provider, message) {
    const k = keyOf(slot, sid);
    if (!k || closed) return;
    open.set(k, { provider, turn: { segs: [], delta: false, text: false }, at: now() });
    append(k, { t: 'sen', provider, text: cut(message, LIMIT.text), ts: now() });
  }
  function event(slot, sid, ev) {
    const k = keyOf(slot, sid), o = k && open.get(k);
    if (!o || closed) return;
    applyEvent(o.turn, ev);
    if (ev.type === 'exit') {
      open.delete(k);
      append(k, { t: 'yanit', provider: o.provider, segs: o.turn.segs });
      guard(() => rm(fileOf(k, '.yarim')));
    } else if (now() - o.at >= PARTIAL_MS) {
      o.at = now();
      guard(() => fs.writeFileSync(fileOf(k, '.yarim'), JSON.stringify({ t: 'yanit', provider: o.provider, segs: o.turn.segs }), 'utf8'));
    }
  }
  function setSession(slot, sid, session) {
    const k = keyOf(slot, sid);
    if (!k || closed) return;
    const next = cleanSession(session), l = linkOf(k);
    if (JSON.stringify(next) === JSON.stringify(l.session)) return;
    l.session = next;
    saveLinks();
  }
  const sessionOf = (slot, sid) => { const l = links[keyOf(slot, sid)]; return l && l.session ? { ...l.session } : null; };
  function setConvo(slot, sid, convo) { const k = keyOf(slot, sid); if (k && !closed) { linkOf(k).convo = convo; saveLinks(); } }
  const convoOf = (slot, sid) => { const l = links[keyOf(slot, sid)]; return l && l.convo ? JSON.parse(JSON.stringify(l.convo)) : null; };
  function divider(slot, sid, text) { const k = keyOf(slot, sid); if (k && !closed && text) append(k, { t: 'ayrac', text: cut(text, 200) }); }
  // Ekran temizlendi: yazışma silinir; konuşma bağı çağıranın kararıdır (setSession).
  function clearLog(slot, sid) {
    const k = keyOf(slot, sid);
    if (!k) return;
    open.delete(k);
    guard(() => { rm(fileOf(k, '.jsonl')); rm(fileOf(k, '.yarim')); });
  }
  // Oturum elle kapatıldı ya da temizlendi: her izi silinir.
  function drop(slot, sid) {
    clearLog(slot, sid);
    const k = keyOf(slot, sid);
    if (k && links[k]) { delete links[k]; saveLinks(); }
  }

  function readLog(k) {
    const f = fileOf(k, '.jsonl');
    if (!fs.existsSync(f)) return [];
    const items = [];
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const it = cleanItem(JSON.parse(line)); if (it) items.push(it); } catch (e) { /* yarım yazılmış satır atlanır */ }
    }
    return items;
  }
  // Sondan başlayarak tur ve boyut sınırına kadar.
  function tail(items) {
    let size = 0, turns = 0, i = items.length;
    while (i > 0 && turns < LIMIT.turns) {
      const it = items[i - 1];
      size += JSON.stringify(it).length;
      if (size > LIMIT.log && i < items.length) break;
      if (it.t === 'sen') turns++;
      i--;
    }
    return items.slice(i);
  }
  // Pencere yüklenince: kayıtlı sekmelerin yazışmaları. Yarıda kalan tur (son satır kullanıcı mesajıysa) nota bağlanır ve dosyaya işlenir.
  function load(state) {
    const logs = {}, keep = new Set();
    for (const slot of ['left', 'right']) for (const t of state.slots[slot].tabs) {
      const k = keyOf(slot, t.id);
      if (!k) continue;
      keep.add(k);
      guard(() => {
        let items = readLog(k);
        const last = items[items.length - 1];
        if (last && last.t === 'sen' && !open.has(k)) {
          let part = null;
          try { part = cleanItem(JSON.parse(fs.readFileSync(fileOf(k, '.yarim'), 'utf8'))); } catch (e) { /* yarım kayıt yok */ }
          const it = { t: 'yanit', provider: last.provider, segs: (part ? part.segs : []).concat({ kind: 'warn', text: cutNote(!!sessionOf(slot, t.id)) }) };
          append(k, it);
          items.push(it);
        }
        if (!open.has(k)) rm(fileOf(k, '.yarim'));
        items = tail(items);
        if (!open.has(k) && fs.existsSync(fileOf(k, '.jsonl')) && fs.statSync(fileOf(k, '.jsonl')).size > LIMIT.file) {
          fs.writeFileSync(fileOf(k, '.tmp'), items.map((x) => JSON.stringify(x) + '\n').join(''), 'utf8');
          fs.renameSync(fileOf(k, '.tmp'), fileOf(k, '.jsonl'));
        }
        if (items.length) logs[slot + '#' + t.id] = items;
      });
    }
    // Sekmesi kalmamış eski kayıtlar (ör. çökme): bir hafta beklenip silinir.
    guard(() => {
      if (!fs.existsSync(root)) return;
      for (const n of fs.readdirSync(root)) {
        const k = n.replace(/\.(jsonl|yarim|tmp)$/, '');
        if (!KEY_RE.test(k) || keep.has(k) || now() - fs.statSync(path.join(root, n)).mtimeMs < STALE_MS) continue;
        rm(path.join(root, n));
        delete links[k];
      }
    });
    return logs;
  }
  // Ayar kapalıyken: hiçbir oturum kalmaz. Yalnız kendi dosyalarımız silinir.
  function wipe() {
    links = {};
    open.clear();
    guard(() => {
      if (!fs.existsSync(root)) return;
      for (const n of fs.readdirSync(root)) if (KEY_RE.test(n.replace(/\.(jsonl|yarim|tmp)$/, '')) || /^durum\.json/.test(n)) rm(path.join(root, n));
    });
  }
  // Uygulama kapanıyor: süren yanıtlar yarım olarak saklanır; sonraki olaylar yok sayılır.
  function shutdown(keep) {
    if (closed) return;
    if (keep) {
      for (const [k, o] of open) {
        append(k, { t: 'yanit', provider: o.provider, segs: o.turn.segs.concat({ kind: 'warn', text: cutNote(!!(links[k] && links[k].session)) }) });
        guard(() => rm(fileOf(k, '.yarim')));
      }
      open.clear();
    } else wipe();
    closed = true;
  }
  return { start, event, setSession, sessionOf, setConvo, convoOf, divider, clearLog, drop, load, wipe, shutdown };
}

// Ajan eski konuşmayı bulamadı mı? (ör. CLI eski kayıtlarını silmiş) Bağ koparılır, sonraki mesaj özetle yeni konuşma açar.
const LOST_RE = /no conversation found|(conversation|session|thread|rollout)[^\n]{0,80}(not found|does not exist|could not be found)|no (rollout|session|thread) found/i;
const isLost = (text) => typeof text === 'string' && LOST_RE.test(text);
// Geçici hata (kota, ağ, giriş): konuşma bozulmadı, düzelince aynı yerden sürer.
const TEMP_RE = /(usage|session|weekly|rate|5-hour|hourly)[ -]?limit|hit your[^\n]{0,40}limit|limit reached|quota|overloaded|too many requests|unauthori[sz]ed|authenticat|log ?in|network|connection|timed? ?out|ECONN|ENOTFOUND|ETIMEDOUT|\b(401|429|5\d\d)\b/i;
const isTemporary = (text) => typeof text === 'string' && TEMP_RE.test(text) && !isLost(text);

module.exports = { createSessionLive, applyEvent, isLost, isTemporary, cutNote };
