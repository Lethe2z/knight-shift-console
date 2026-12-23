'use strict';
/* Panel sekmeleri (kurallar, notlar, hatırlatıcılar) ve panel bazlı İkinci Beyin: ana süreç yöneticisi.
   Veri userData\panel-data.json (sürümlü). Saf mantık panel-utils.js'te; burada zamanlayıcı, kalıcılık, dosya yazımı var.
   Dosya yazımı yalnızca .dc-beyin/ altına ve kural dosyalarının işaretli bloklarına yapılır. */
const { tr } = require('../shared/i18n');
const fs = require('fs');
const path = require('path');
const JS = require('./json-store');
const PU = require('../shared/panel-utils');
const RP = require('../shared/rule-presets');

const SLOTS = ['left', 'right'];
const TICK_MS = 20000;
const NOTE_MAX = 64 * 1024;

function createPanelMain(deps) {
  const { dir, send, notify, BU } = deps;
  const file = path.join(dir, 'panel-data.json');
  let data = PU.sanitize(JS.readJson(file, null));
  let timer = null;
  const ctxCache = { left: { cwd: '', provider: 'claude' }, right: { cwd: '', provider: 'gemini' } };

  const save = () => {
    try { JS.writeJsonAtomic(file, data); } catch (e) { console.error(tr('[panel] yazılamadı:'), e && e.message); }
  };
  const okSlot = (s) => SLOTS.includes(s);
  const okProv = (p) => Object.prototype.hasOwnProperty.call(BU.PROVIDER_FILES, p);

  // Renderer'ın bildirdiği bağlam (çalışma klasörü + sağlayıcı) doğrulanır; geçersizse eskisi kalır.
  function setCtx(slot, ctx) {
    if (!okSlot(slot) || !ctx || typeof ctx !== 'object') return;
    if (typeof ctx.cwd === 'string') ctxCache[slot].cwd = ctx.cwd.slice(0, 1024);
    if (okProv(ctx.provider)) ctxCache[slot].provider = ctx.provider;
  }

  // Bir yuvanın beyin klasörü: yuva bağlıysa kendi çalışma klasörü; değilse genel Beyin açıksa onun klasörü.
  function brainDirFor(slot) {
    const sl = data.slots[slot];
    if (sl.brain.connected) {
      const r = deps.resolveBeyinDir(ctxCache[slot].cwd);
      return r.error ? { error: r.error } : { dir: r.dir, mode: sl.brain.mode, via: 'slot' };
    }
    const g = deps.beyinCfg();
    if (g.enabled && g.dir) return { dir: g.dir, mode: g.mode, via: 'global' };
    return { error: tr('İkinci beyin kapalı. Ayarlar > İkinci Beyin ile aç ya da bu panele bağla.') };
  }
  function brainInfo(slot) {
    const b = brainDirFor(slot);
    const prov = ctxCache[slot].provider;
    const f = BU.PROVIDER_FILES[prov];
    let installed = false;
    if (b.dir) {
      try { installed = fs.statSync(path.join(b.dir, BU.BEYIN_DIR)).isDirectory(); } catch (e) { installed = false; }
    }
    return {
      cwd: ctxCache[slot].cwd, provider: prov, file: f, ready: !!b.dir && installed,
      reason: b.error || (installed ? '' : tr('Beyin klasörü (.dc-beyin) henüz kurulmamış. Ayarlar > İkinci Beyin > Kur.')),
      via: b.via || '', connected: data.slots[slot].brain.connected, mode: data.slots[slot].brain.mode,
    };
  }

  function get(ctx) {
    if (ctx) for (const s of SLOTS) setCtx(s, ctx[s]);
    const g = deps.beyinCfg();
    const slots = {};
    for (const s of SLOTS) slots[s] = brainInfo(s);
    return { data, brain: { enabled: g.enabled, dir: g.dir, usable: SLOTS.some((s) => slots[s].ready), slots } };
  }

  function savePart(slot, part, value) {
    if (!okSlot(slot)) return { ok: false };
    const cur = data.slots[slot];
    const next = JSON.parse(JSON.stringify(cur));
    if (part === 'rules' || part === 'notes') next[part] = value;
    else if (part === 'reminders') next.reminders = Array.isArray(value) ? value : [];
    else if (part === 'brainMark') next.brainMark = value === true;
    else return { ok: false };
    data = PU.sanitize({ v: data.v, slots: Object.assign({}, data.slots, { [slot]: next }) });
    save();
    if (part === 'rules') syncRulesToBrain(slot);
    return { ok: true, slot: data.slots[slot] };
  }

  // ---- Hatırlatıcılar ----
  function fire(slot, rem, missed) {
    if (rem.deliver === 'next') {
      const sl = data.slots[slot];
      const pend = sl.pendingNext.concat(rem.text.slice(0, 300)).slice(-5);
      data = PU.sanitize({ v: data.v, slots: Object.assign({}, data.slots, { [slot]: Object.assign({}, sl, { pendingNext: pend }) }) });
    }
    try { notify(tr('Hatırlatıcı'), rem.text); } catch (e) { /* bildirim yoksa panelde kart yine görünür */ }
    send('panel:reminder', { slot, reminder: { id: rem.id, text: rem.text, deliver: rem.deliver }, missed: !!missed });
  }
  function runDue(now, startup) {
    for (const slot of SLOTS) {
      const sl = data.slots[slot];
      const r = startup ? PU.reconcileOnStart(sl.reminders, now) : PU.dueReminders(sl.reminders, now);
      if (!r.due.length && !r.updated.length) continue;
      data = PU.sanitize({ v: data.v, slots: Object.assign({}, data.slots, { [slot]: Object.assign({}, data.slots[slot], { reminders: r.updated }) }) });
      for (const rem of r.due) fire(slot, rem, startup || rem.missed === true);
    }
    save();
  }
  function ack(slot, id, action) {
    if (!okSlot(slot) || typeof id !== 'string') return { ok: false };
    if (action === 'snooze') {
      const sl = data.slots[slot];
      const base = sl.reminders.find((r) => r.id === id);
      if (!base) return { ok: false };
      const clone = { id: 'r_z' + Date.now().toString(36), text: base.text, kind: 'once', at: Date.now() + 10 * 60000, everyMin: 0, time: '', deliver: base.deliver, enabled: true, created: Date.now(), lastFired: 0, missedCount: 0 };
      return savePart(slot, 'reminders', sl.reminders.concat(clone).slice(-PU.LIMITS.reminders));
    }
    return { ok: true };
  }
  function start() {
    runDue(Date.now(), true);
    timer = setInterval(() => runDue(Date.now(), false), TICK_MS);
    if (timer.unref) timer.unref();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; save(); }

  // ---- Beyne yazma / arama ----
  function brainSave(slot, kind, text, ctx) {
    if (!okSlot(slot)) return { ok: false, error: tr('Geçersiz panel') };
    setCtx(slot, ctx);
    const k = kind === 'kural' ? 'kural' : 'not';
    const b = brainDirFor(slot);
    if (b.error) return { ok: false, error: b.error };
    const info = brainInfo(slot);
    if (!info.ready) return { ok: false, error: info.reason };
    const tgt = PU.brainTarget(k);
    const abs = path.join(b.dir, BU.BEYIN_DIR, tgt.file);
    if (!deps.isInside(b.dir, BU.BEYIN_DIR + '/' + tgt.file)) return { ok: false, error: tr('Geçersiz yol') };
    const cur = deps.readIfExists(abs, NOTE_MAX);
    if (cur.conflict) return { ok: false, error: tr('Not dosyası okunamadı ya da çok büyük.') };
    const d = new Date();
    const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const r = PU.brainAppend(cur.text === null || cur.text === undefined ? '' : cur.text, k, String(text || ''), ds);
    if (r.action === 'secret') return { ok: false, secret: true, error: r.note || tr('Gizli veri gibi görünüyor; yazılmadı.') };
    if (r.action === 'full') return { ok: false, error: r.note || tr('Dosya dolu; önce özetle.') };
    try {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, r.text, 'utf8');
    } catch (e) {
      return { ok: false, error: tr('Yazılamadı') };
    }
    return { ok: true, file: tgt.file };
  }
  function search(slot, query, ctx) {
    if (!okSlot(slot)) return { ok: false, lines: [] };
    setCtx(slot, ctx);
    const b = brainDirFor(slot);
    if (b.error) return { ok: false, error: b.error, lines: [] };
    const rd = (n) => (deps.readIfExists(path.join(b.dir, BU.BEYIN_DIR, n), NOTE_MAX).text || '');
    const notes = { core: rd('Core.md'), kurallar: rd('Kurallar.md'), last: rd('Last-Session.md'), threads: rd('Threads.md'), journal: rd('Journal.md') };
    const out = BU.searchNotes(notes, String(query || '').slice(0, 100), 800);
    const text = typeof out === 'string' ? out : (out && out.text) || '';
    return { ok: true, lines: String(text).split('\n').filter(Boolean).slice(0, 5) };
  }

  // ---- Panel bazlı bağla / ayır ----
  function slotPlan(slot, action, ctx) {
    if (!okSlot(slot)) return { ok: false, error: tr('Geçersiz panel') };
    setCtx(slot, ctx);
    const r = deps.resolveBeyinDir(ctxCache[slot].cwd);
    if (r.error) return { ok: false, error: r.error };
    const prov = ctxCache[slot].provider;
    const f = BU.PROVIDER_FILES[prov];
    if (action === 'detach') {
      const cur = deps.readIfExists(path.join(r.dir, f), NOTE_MAX);
      if (cur.conflict) return { ok: false, error: f + tr(' okunamadı.') };
      if (cur.text === null || cur.text === undefined) return { ok: true, dir: r.dir, items: [{ path: f, action: 'none', preview: tr('Dosya yok; yapılacak bir şey yok.') }] };
      const rm = PU.removeBeyinBlock(cur.text);
      const note = rm.action === 'remove' ? tr('Yalnız Knight Shift beyin bloğu silinir; geri kalan metin aynı kalır.') : rm.action === 'conflict' ? tr('İşaretler eksik ya da çakışıyor; dokunulmaz.') : tr('Bizim bloğumuz bulunmuyor.');
      return { ok: true, dir: r.dir, items: [{ path: f, action: rm.action, preview: note }] };
    }
    const items = deps.computeBeyinPlan(r.dir)
      .filter((x) => x.path === f || x.path.startsWith(BU.BEYIN_DIR + '/'))
      .map((x) => ({ path: x.path, action: x.action, preview: x.preview, note: x.note }));
    return { ok: true, dir: r.dir, items };
  }
  function slotApply(slot, action, ctx) {
    const plan = slotPlan(slot, action, ctx);
    if (!plan.ok) return plan;
    const f = BU.PROVIDER_FILES[ctxCache[slot].provider];
    try {
      if (action === 'detach') {
        const abs = path.join(plan.dir, f);
        const cur = deps.readIfExists(abs, NOTE_MAX);
        if (cur.text !== null && cur.text !== undefined && !cur.conflict) {
          const rm = PU.removeBeyinBlock(cur.text);
          if (rm.action === 'remove') fs.writeFileSync(abs, rm.text, 'utf8');
          else if (rm.action === 'conflict') return { ok: false, error: tr('İşaretler çakışıyor; dosyaya dokunulmadı.') };
        }
        data = PU.sanitize(JSON.parse(JSON.stringify(Object.assign({}, data, { slots: Object.assign({}, data.slots, { [slot]: Object.assign({}, data.slots[slot], { brain: Object.assign({}, data.slots[slot].brain, { connected: false }) }) }) }))));
      } else {
        const full = deps.computeBeyinPlan(plan.dir);
        const written = [];
        for (const item of full) {
          if (!(item.path === f || item.path.startsWith(BU.BEYIN_DIR + '/'))) continue;
          if (!['create', 'append', 'update'].includes(item.action)) continue;
          if (!deps.isInside(plan.dir, item.path)) continue;
          const abs = path.resolve(plan.dir, ...item.path.split('/'));
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          if (item.action === 'create') fs.writeFileSync(abs, item.content, { encoding: 'utf8', flag: 'wx' });
          else fs.writeFileSync(abs, item.content, 'utf8');
          written.push(item.path);
        }
        data = PU.sanitize(JSON.parse(JSON.stringify(Object.assign({}, data, { slots: Object.assign({}, data.slots, { [slot]: Object.assign({}, data.slots[slot], { brain: Object.assign({}, data.slots[slot].brain, { connected: true }) }) }) }))));
        save();
        return { ok: true, written, connected: true };
      }
      save();
      return { ok: true, connected: false };
    } catch (e) {
      return { ok: false, error: tr('Yazılamadı: ') + String(e && e.code ? e.code : 'hata') };
    }
  }
  function setBrainMode(slot, mode) {
    if (!okSlot(slot)) return { ok: false };
    const m = BU.parseMode(mode);
    data = PU.sanitize(JSON.parse(JSON.stringify(Object.assign({}, data, { slots: Object.assign({}, data.slots, { [slot]: Object.assign({}, data.slots[slot], { brain: Object.assign({}, data.slots[slot].brain, { mode: m }) }) }) }))));
    save();
    return { ok: true, mode: m };
  }

  // cli:send için: bu yuvaya özgü beyin ayarı (bağlıysa kendi klasörü ve modu), yoksa null.
  function slotBrainOverride(slot, cwd) {
    if (!okSlot(slot) || !data.slots[slot].brain.connected) return null;
    const r = deps.resolveBeyinDir(cwd);
    return r.error ? null : { dir: r.dir, mode: data.slots[slot].brain.mode };
  }
  // Mesaja kurallar ve bekleyen hatırlatmalar eklenir. digestIncluded: beyin özeti zaten eklendiyse kural çift gitmesin.
  // "Her seferinde sor" yanıtı: renderer gönderimden hemen önce bildirir; tek seferliktir ve kısa sürede eskir.
  const overrides = { left: null, right: null };
  const OVERRIDE_TTL = 30000;
  function setSendOverride(slot, v) {
    if (!okSlot(slot)) return { ok: false };
    overrides[slot] = v === 'add' || v === 'skip' ? { v, at: Date.now() } : null;
    return { ok: true };
  }
  function takeOverride(slot) {
    const o = overrides[slot];
    overrides[slot] = null;
    return o && Date.now() - o.at <= OVERRIDE_TTL ? o.v : '';
  }
  function compose(slot, message, isFirst, digestIncluded) {
    if (!okSlot(slot)) return message;
    try {
      const r = PU.composePrompt(message, data.slots[slot], { isFirst: !!isFirst, beyinDigestIncluded: !!digestIncluded, override: takeOverride(slot) });
      if (r.usedPending > 0) {
        data = PU.sanitize({ v: data.v, slots: Object.assign({}, data.slots, { [slot]: PU.clearPending(data.slots[slot]) }) });
        save();
      }
      return r.text;
    } catch (e) {
      console.error(tr('[panel] compose hatası:'), e && e.message);
      return message;
    }
  }
  // 'ikinci beyne yaz' kuralı: Kurallar.md içindeki işaretli panel bloğunu günceller (kural metni değişince çağrılır).
  function syncRulesToBrain(slot) {
    const sl = data.slots[slot];
    if (!okSlot(slot)) return;
    const b = brainDirFor(slot);
    if (b.error || !brainInfo(slot).ready) return;
    const rel = BU.BEYIN_DIR + '/Kurallar.md';
    if (!deps.isInside(b.dir, rel)) return;
    const abs = path.join(b.dir, BU.BEYIN_DIR, 'Kurallar.md');
    const cur = deps.readIfExists(abs, NOTE_MAX);
    if (cur.conflict) return;
    const wantText = sl.rules.enabled && sl.rules.mode === 'brain' ? sl.rules.text : '';
    const r = PU.mergePanelRules(cur.text === null || cur.text === undefined ? '' : cur.text, slot, wantText);
    const next = typeof r === 'string' ? r : r && r.text;
    if (typeof next === 'string' && next !== cur.text) {
      try { fs.writeFileSync(abs, next, 'utf8'); } catch (e) { /* yazılamadı: sessiz */ }
    }
  }

  // Kayıtlı kurallar: uygulama geneli, panel-data.json'dan ayrı dosya (userData\kural-sablonlari.json).
  const presetFile = path.join(dir, 'kural-sablonlari.json');
  const presetsGet = () => RP.sanitize(JS.readJson(presetFile, null));
  function presetsSave(raw) {
    const clean = RP.sanitize(raw);
    try { JS.writeJsonAtomic(presetFile, clean); return { ok: true, state: clean }; } catch (e) { console.error(tr('[kural-sablonlari] yazılamadı:'), e && e.message); return { ok: false }; }
  }

  return {
    presetsGet, presetsSave, setSendOverride, get, savePart, ack, brainSave, search, slotPlan, slotApply, setBrainMode, start, stop,
    slotBrainOverride, compose, syncRulesToBrain, setCtx, runDue,
  };
}

module.exports = { createPanelMain };
