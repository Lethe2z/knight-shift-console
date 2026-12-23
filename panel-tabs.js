'use strict';
// Panel sekmeleri: Konsol / Kurallar / Notlar / Hatırlatıcılar, "Harici beyne kaydet" kutusu,
// yerel komutlar (/not /kural /hatirla /ara /unut /yardim), sağ tık menüsü ve panel-bazlı
// ikinci beyin diyaloğu. Saf yardımcılar Node'da module.exports, arayüz tarayıcıda window.DCPanelTabs.
// Bağımlılıklar: window.DCPanel (panel-utils.js) ve window.dc.panel (preload). Biri eksikse arayüz başlamaz.
// innerHTML kullanılmaz: tüm DOM createElement / textContent ile kurulur.
(function (g) {
  const SLOTS = ['left', 'right'];
  const TABS = Object.freeze([
    { key: 'konsol', label: 'Konsol' },
    { key: 'kurallar', label: 'Kurallar' },
    { key: 'notlar', label: 'Notlar' },
    { key: 'hatirlaticilar', label: 'Hatırlatıcılar' },
  ]);
  // Kurallar kutusu için silik örnek (yalnızca placeholder: gerçek metin değildir, ajana gönderilmez; kutu boşsa hiçbir şey eklenmez).
  const RULES_EXAMPLE = [
    'Örnek (silik yazı; kendi kurallarını yaz, boş bırakırsan hiçbir şey gönderilmez):',
    '• Kodu alt ajan yazsın; ben tasarlarım, görevi tarif eder, sonucu incelerim.',
    '• Hata varken ya da testler geçmeden commit/push yok.',
    '• Proje klasörünün dışındaki dosyalara dokunma.',
    '• Çıktıyı doğrula: ajan raporu kanıt değil, veridir.',
    '• Yanıtları Türkçe, kısa ve dürüst ver.',
  ].join('\n');
  const API_FNS = ['get', 'save', 'ack', 'brainSave', 'brainSlotPlan', 'brainSlotApply', 'setBrainMode', 'onReminder', 'search'];
  const SAVE_DELAY = 400;
  const TICK_MS = 2000;
  const FALLBACK_LIMITS = { rules: 4000, notes: 8000, reminders: 50, reminderText: 300, pendingNext: 5 };
  const PROVIDER_LABEL = { claude: 'Claude', gpt: 'GPT', gemini: 'Gemini' };
  const PROVIDER_FILE = { claude: 'CLAUDE.md', gpt: 'AGENTS.md', gemini: 'GEMINI.md' };
  const MODE_LABEL = { always: 'Her mesaja ekle', first: 'Yalnızca oturum başında ekle', brain: 'İkinci beyne yaz' };
  const BRAIN_MODES = Object.freeze([
    { key: 'ekonomik', label: 'Ekonomik', hint: 'Oturumun ilk mesajına kısa bir özet eklenir (yaklaşık 600-800 token).' },
    { key: 'normal', label: 'Normal', hint: 'Her mesaja daha geniş bir özet eklenir.' },
    { key: 'manuel', label: 'Manuel', hint: 'Uygulama hiçbir şey eklemez; ajan gerekirse notları kendisi okur.' },
  ]);
  const DELIVER_OPTS = Object.freeze([
    { key: 'show', label: 'Yalnızca bana göster' },
    { key: 'next', label: 'Sonraki mesajıma ekle (kısa metin)' },
    { key: 'now', label: 'Ajana hemen mesaj olarak gönder (token harcar!)' },
  ]);
  const KIND_OPTS = Object.freeze([
    { key: 'once', label: 'Bir kerelik' },
    { key: 'every', label: 'Tekrarlı' },
    { key: 'daily', label: 'Her gün' },
  ]);
  const RULE_WARN = 'İkinci beyin bu panel için açık; kurallar özetle de gider, çift eklenebilir. "İkinci beyne yaz" modunu seç.';

  // ---------- Saf yardımcılar (DOM yok) ----------

  // Dakikayı okunur birime çevirir: 300 -> '5 sa', 45 -> '45 dk', 1440 -> '1 g'.
  function fmtMinutes(n) {
    if (n % 1440 === 0) return (n / 1440) + ' g';
    if (n % 60 === 0) return (n / 60) + ' sa';
    return n + ' dk';
  }

  function repeatLabel(rem) {
    if (!rem) return '';
    if (rem.kind === 'every') return 'her ' + fmtMinutes(rem.everyMin || 0);
    if (rem.kind === 'daily') return 'her gün ' + (rem.time || '');
    return 'bir kez';
  }

  // Panel durumu metni 'boşta' ise panel boş (mesaj gönderilebilir) demektir.
  function statusIdle(text) {
    return String(text == null ? '' : text).trim() === 'boşta';
  }

  // Sekme klavye gezintisi: yeni indeks ya da -1 (işlem yok).
  function tabStep(index, key, count) {
    if (!(count > 0)) return -1;
    if (key === 'ArrowRight') return (index + 1) % count;
    if (key === 'ArrowLeft') return (index - 1 + count) % count;
    if (key === 'Home') return 0;
    if (key === 'End') return count - 1;
    return -1;
  }

  function clampText(text, max) {
    const s = String(text == null ? '' : text);
    return max > 0 ? s.slice(0, max) : s;
  }

  // "30dk su iç" -> { when:'30dk', rest:'su iç', parsed }. En uzun geçerli zaman öneki seçilir (en çok 3 kelime).
  function splitWhen(args, parse) {
    const words = String(args || '').trim().split(/\s+/).filter(Boolean);
    for (let n = Math.min(3, words.length); n >= 1; n--) {
      const head = words.slice(0, n).join(' ');
      const r = parse(head);
      if (r && r.ok) return { when: head, rest: words.slice(n).join(' '), parsed: r };
    }
    return null;
  }

  // parseWhen çıktısını { kind, at, everyMin, time } biçimine indirger.
  function normalizeWhen(parsed, now) {
    const out = { kind: parsed.kind, at: typeof parsed.at === 'number' ? parsed.at : now, everyMin: 0, time: '' };
    if (parsed.kind === 'every') {
      out.everyMin = Math.round(parsed.everyMin || 0);
      if (typeof parsed.at !== 'number') out.at = now + out.everyMin * 60000;
    }
    if (parsed.kind === 'daily') out.time = parsed.time || '';
    return out;
  }

  function makeReminder(w, text, deliver, now, id) {
    return {
      id,
      text: clampText(String(text || '').trim(), 300),
      kind: w.kind,
      at: w.at,
      everyMin: w.kind === 'every' ? w.everyMin : 0,
      time: w.kind === 'daily' ? w.time : '',
      deliver,
      enabled: true,
      created: now,
      lastFired: 0,
      missedCount: 0,
    };
  }

  // Formdan hatırlatıcı üretir. parse(str) -> parseWhen sonucu (now kapalı).
  function reminderFromForm(f, now, parse, id) {
    const text = String((f && f.text) || '').trim();
    if (!text) return { ok: false, reason: 'Metin boş olamaz.' };
    let w;
    if (f.kind === 'every') {
      const n = Math.round(Number(f.everyMin));
      if (!(n >= 1 && n <= 10080)) return { ok: false, reason: 'Tekrar aralığı 1 ile 10080 dakika arasında olmalı.' };
      w = { kind: 'every', everyMin: n, at: now + n * 60000, time: '' };
    } else if (f.kind === 'daily') {
      const r = parse('her gun ' + String(f.time || ''));
      if (!r || !r.ok || r.kind !== 'daily') return { ok: false, reason: 'Saat HH:MM biçiminde olmalı.' };
      w = normalizeWhen(r, now);
    } else {
      const r = parse(String(f.when || '').trim());
      if (!r || !r.ok || r.kind !== 'once') return { ok: false, reason: 'Ne zaman? Örn. 30dk, 2sa, 1g, 14:30.' };
      w = normalizeWhen(r, now);
    }
    const deliver = DELIVER_OPTS.some((o) => o.key === f.deliver) ? f.deliver : 'show';
    return { ok: true, reminder: makeReminder(w, text, deliver, now, id) };
  }

  // Kural maliyeti satırı. cost = DCPanel.describeRulesCost(...) çıktısı.
  function costText(cost) {
    if (!cost || !cost.tokens) return (cost && cost.note) || 'Ek token maliyeti yok.';
    const where = cost.perMessage ? 'her mesajda' : 'yalnızca oturum başında';
    return 'Yaklaşık ' + cost.tokens + ' token, ' + where + '.' + (cost.note ? ' ' + cost.note : '');
  }

  // Kurallar ikinci beyinle çakışıyorsa uyarı metni, yoksa ''.
  function ruleWarnText(rules, ready) {
    if (!ready || !rules || !rules.enabled) return '';
    if (rules.mode === 'brain') return '';
    return RULE_WARN;
  }

  // Arama sonucunu en çok max satır metne çevirir. Sonuç dizi ya da {results:[]} olabilir.
  function formatSearchLines(results, max) {
    const list = Array.isArray(results) ? results : (results && Array.isArray(results.results) ? results.results : []);
    const out = [];
    for (const item of list.slice(0, max || 5)) {
      let line = '';
      if (typeof item === 'string') line = item;
      else if (item && typeof item === 'object') {
        const place = item.file ? String(item.file) + ': ' : '';
        line = place + String(item.text || item.snippet || '').trim();
      }
      if (line.trim()) out.push(line.trim());
    }
    return out;
  }

  // ---------- Çalışma zamanı durumu ----------
  const views = {};
  const shared = { data: null, brain: null };
  let inited = false;
  let menuEl = null;
  let dlg = null;

  function P() { return g.DCPanel; }
  function panelApi() { return (typeof window !== 'undefined' && window.dc && window.dc.panel) || null; }
  function limits() { return Object.assign({}, FALLBACK_LIMITS, (P() && P().LIMITS) || {}); }

  const PROPS = { checked: 1, disabled: 1, hidden: 1, selected: 1, value: 1 };
  function h(tag, attrs, kids) {
    const n = document.createElement(tag);
    const a = attrs || {};
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (k === 'text') n.textContent = String(v);
      else if (k === 'class') n.className = v;
      else if (k === 'on') { for (const ev of Object.keys(v)) n.addEventListener(ev, v[ev]); }
      else if (PROPS[k] || typeof v === 'boolean') n[k] = v;
      else n.setAttribute(k, String(v));
    }
    for (const c of kids || []) {
      if (c == null || c === false) continue;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return n;
  }
  function clearChildren(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function stopEvent(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  function newId() { return 'r_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function fmtTime(ms) {
    if (!ms) return '-';
    const d = new Date(ms);
    if (isNaN(d.getTime())) return '-';
    try { return d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return d.toISOString(); }
  }

  function deliverShort(d) {
    if (d === 'now') return 'ajana hemen';
    if (d === 'next') return 'sonraki mesaja';
    return 'bana göster';
  }

  function slotData(slot) {
    if (!shared.data) shared.data = P().defaultData();
    if (!shared.data.slots) shared.data.slots = {};
    if (!shared.data.slots[slot]) shared.data.slots[slot] = P().defaultSlot();
    return shared.data.slots[slot];
  }

  function brainInfo(slot) {
    const b = shared.brain || {};
    const s = (b.slots && b.slots[slot]) || {};
    return {
      usable: !!b.usable,
      reason: b.reason || '',
      ready: !!s.ready,
      file: s.file || '',
      present: s.present,
      cwd: s.cwd || '',
      provider: s.provider || '',
    };
  }

  function setSaveMsg(view, text, bad) {
    const el = view.saveMsg;
    el.textContent = text;
    el.classList.toggle('bad', !!bad);
    clearTimeout(view.saveTimer);
    if (text) {
      view.saveTimer = setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 2000);
    }
  }

  // Kaydet: değer her çağrıda güncel veriden okunur. Başarısızsa false.
  function persist(view, part) {
    const sd = slotData(view.slot);
    let value;
    if (part === 'rules') value = sd.rules;
    else if (part === 'notes') value = sd.notes;
    else if (part === 'reminders') value = sd.reminders;
    else value = !!sd.brainMark;
    setSaveMsg(view, 'Kaydediliyor…');
    return Promise.resolve()
      .then(() => panelApi().save(view.slot, part, value))
      .then(() => { setSaveMsg(view, 'Kaydedildi'); return true; }, () => { setSaveMsg(view, 'Kaydedilemedi', true); return false; });
  }

  function queueSave(view, part) {
    clearTimeout(view.timers[part]);
    view.timers[part] = setTimeout(() => { view.timers[part] = 0; persist(view, part); }, SAVE_DELAY);
  }

  function flushSaves(view) {
    for (const part of Object.keys(view.timers)) {
      if (view.timers[part]) {
        clearTimeout(view.timers[part]);
        view.timers[part] = 0;
        persist(view, part);
      }
    }
  }

  async function brainSaveSafe(slot, kind, text) {
    const sc = P().secretCheck(text);
    if (!sc.ok) return { ok: false, reason: sc.reason || 'Sır gibi görünen bir metin; kaydedilmedi.' };
    const api = panelApi();
    if (!api) return { ok: false, reason: 'İkinci beyin köprüsü yok.' };
    try {
      const r = await api.brainSave({ slot, kind, text });
      if (r && r.ok) return { ok: true, note: r.note || '' };
      return { ok: false, reason: (r && (r.reason || r.note)) || 'Kaydedilemedi.' };
    } catch (err) {
      return { ok: false, reason: 'Hata: ' + (err && err.message ? err.message : err) };
    }
  }

  // ---------- Sekme çubuğu ve kimlikler ----------
  function storedTab(slot) {
    try {
      const v = g.localStorage.getItem('dc.pt.tab.' + slot);
      return TABS.some((t) => t.key === v) ? v : 'konsol';
    } catch (e) { return 'konsol'; }
  }
  function storeTab(slot, key) {
    try { g.localStorage.setItem('dc.pt.tab.' + slot, key); } catch (e) { /* yoksay */ }
  }

  function updateBadge(view) {
    const n = view.cards.length;
    view.badge.textContent = String(n);
    view.badge.hidden = n === 0;
  }

  function selectTab(view, key, focus) {
    if (view.tab !== key) flushSaves(view);
    view.tab = key;
    storeTab(view.slot, key);
    for (const t of TABS) {
      const b = view.tabBtns[t.key];
      const on = t.key === key;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      b.classList.toggle('pt-active', on);
    }
    const isConsole = key === 'konsol';
    view.host.classList.toggle('pt-on', !isConsole);
    if (isConsole) {
      view.pane.hidden = true;
      clearChildren(view.pane);
      view.ui = {};
    } else {
      view.pane.hidden = false;
      renderPane(view);
    }
    if (focus) view.tabBtns[key].focus();
  }

  function onTabKey(view, key, e) {
    const idx = TABS.findIndex((t) => t.key === key);
    const next = tabStep(idx, e.key, TABS.length);
    if (next >= 0) {
      e.preventDefault();
      selectTab(view, TABS[next].key, true);
    }
  }

  function renderPane(view) {
    clearChildren(view.pane);
    view.ui = {};
    view.pane.setAttribute('aria-labelledby', 'pt-' + view.slot + '-tab-' + view.tab);
    if (view.tab === 'kurallar') buildRules(view);
    else if (view.tab === 'notlar') buildNotes(view);
    else if (view.tab === 'hatirlaticilar') buildReminders(view);
  }

  function templateSelect(label, list, onPick) {
    const sel = h('select', {
      class: 'pt-tpl',
      'aria-label': label,
      on: {
        change: () => {
          const i = sel.value;
          sel.value = '';
          if (i === '') return;
          const t = list[Number(i)];
          if (t) onPick(t);
        },
      },
    });
    sel.appendChild(h('option', { value: '', text: 'Şablondan başlat…' }));
    list.forEach((t, i) => sel.appendChild(h('option', { value: String(i), text: t.name })));
    return sel;
  }

  // ---------- Kurallar sekmesi ----------
  function updateRuleHints(view) {
    const u = view.ui;
    if (!u || !u.cost) return;
    const r = slotData(view.slot).rules;
    const ready = brainInfo(view.slot).ready;
    const cost = P().describeRulesCost(r, { beyinActive: ready });
    u.cost.textContent = costText(cost) + ' (' + String(r.text || '').length + '/' + limits().rules + ' karakter)';
    const w = ruleWarnText(r, ready);
    u.warn.textContent = w;
    u.warn.hidden = !w;
  }

  function buildRules(view) {
    const slot = view.slot;
    if (view.presets && view.presets.dispose) view.presets.dispose();
    const LIM = limits().rules;
    const list = (P().TEMPLATES && P().TEMPLATES.rules) || [];
    const ta = h('textarea', { class: 'pt-text', rows: 9, maxlength: LIM, 'aria-label': 'Kurallar metni', placeholder: RULES_EXAMPLE });
    ta.value = slotData(slot).rules.text || '';
    const cost = h('p', { class: 'pt-cost', 'aria-live': 'polite' });
    const warn = h('p', { class: 'pt-rule-warn', role: 'status', hidden: true });
    const enabled = h('input', {
      type: 'checkbox',
      class: 'pt-enabled',
      checked: !!slotData(slot).rules.enabled,
      on: {
        change: () => {
          slotData(slot).rules.enabled = enabled.checked;
          queueSave(view, 'rules');
          updateRuleHints(view);
        },
      },
    });
    const tpl = templateSelect('Kural şablonu', list, (t) => {
      const cur = ta.value;
      ta.value = cur.trim() ? cur.replace(/\s+$/, '') + '\n\n' + t.text : t.text;
      ta.value = ta.value.slice(0, LIM);
      slotData(slot).rules.text = ta.value;
      queueSave(view, 'rules');
      updateRuleHints(view);
    });
    ta.addEventListener('input', () => {
      if (view.presets) view.presets.markEdited();
      slotData(slot).rules.text = ta.value.slice(0, LIM);
      queueSave(view, 'rules');
      updateRuleHints(view);
    });
    const modeName = 'pt-' + slot + '-mode';
    const modeBox = h('div', { class: 'pt-modes', role: 'radiogroup', 'aria-label': 'Kural modu' });
    for (const m of ['always', 'first', 'brain']) {
      modeBox.appendChild(h('label', { class: 'pt-radio' }, [
        h('input', {
          type: 'radio',
          name: modeName,
          value: m,
          checked: slotData(slot).rules.mode === m,
          on: {
            change: () => {
              slotData(slot).rules.mode = m;
              queueSave(view, 'rules');
              updateRuleHints(view);
            },
          },
        }),
        h('span', { text: MODE_LABEL[m] }),
      ]));
    }
    const autoBox = h('input', { type: 'checkbox', class: 'pt-auto', checked: slotData(slot).rules.auto !== false, on: { change: () => { slotData(slot).rules.auto = autoBox.checked; queueSave(view, 'rules'); updateRuleHints(view); } } });
    const askBox = h('input', { type: 'checkbox', class: 'pt-ask', checked: slotData(slot).rules.ask === true, on: { change: () => { slotData(slot).rules.ask = askBox.checked; queueSave(view, 'rules'); updateRuleHints(view); } } });
    const sendBox = h('div', { class: 'pt-modes', role: 'group', 'aria-label': 'Kural gönderim kipi' }, [
      h('label', { class: 'pt-switch' }, [autoBox, h('span', { text: 'Otomatik gönder (kapalıysa kural yalnızca kayıtlı kalır, mesaja eklenmez)' })]),
      h('label', { class: 'pt-switch' }, [askBox, h('span', { text: 'Her seferinde sor (işaretliyse otomatik kipten önce gelir)' })]),
    ]);
    view.ui = { ta, cost, warn, autoBox, askBox };
    // Kayıtlı kurallar (rule-presets-ui.js): uygulamak yalnızca bu kutuyu doldurur, hiçbir şey göndermez.
    view.presets = g.DCRulePresetsUI ? g.DCRulePresetsUI.build({
      slot, ta, limit: LIM,
      getText: () => ta.value,
      onText: (t) => { slotData(slot).rules.text = t.slice(0, LIM); queueSave(view, 'rules'); updateRuleHints(view); },
      isEnabled: () => !!slotData(slot).rules.enabled,
      setSend: (auto, ask) => { slotData(slot).rules.auto = auto !== false; slotData(slot).rules.ask = ask === true; autoBox.checked = auto !== false; askBox.checked = ask === true; queueSave(view, 'rules'); updateRuleHints(view); },
      setEnabled: (on) => { slotData(slot).rules.enabled = on; enabled.checked = on; queueSave(view, 'rules'); updateRuleHints(view); },
    }) : null;
    view.pane.appendChild(h('div', { class: 'pt-sec' }, [
      view.presets ? view.presets.el : null,
      h('div', { class: 'pt-row' }, [tpl, h('label', { class: 'pt-switch' }, [enabled, h('span', { text: 'Bu ajanda kurallar etkin' })])]),
      ta,
      h('p', { class: 'pt-h', text: 'Ne zaman eklensin?' }),
      modeBox,
      sendBox,
      cost,
      warn,
    ]));
    updateRuleHints(view);
  }

  // ---------- Notlar sekmesi ----------
  function buildNotes(view) {
    const slot = view.slot;
    const LIM = limits().notes;
    const list = (P().TEMPLATES && P().TEMPLATES.notes) || [];
    const ta = h('textarea', { class: 'pt-text', rows: 10, maxlength: LIM, 'aria-label': 'Notlar metni', placeholder: 'Notlarını yaz…' });
    ta.value = slotData(slot).notes.text || '';
    const res = h('p', { class: 'pt-dlg-res', role: 'status' });
    const sendBtn = h('button', { type: 'button', class: 'btn primary sm', text: 'İkinci beyne gönder' });
    sendBtn.addEventListener('click', async () => {
      const s = ta.selectionStart;
      const e = ta.selectionEnd;
      const text = (s !== e ? ta.value.slice(s, e) : ta.value).trim();
      if (!text) {
        res.textContent = 'Gönderilecek metin yok.';
        res.classList.add('bad');
        return;
      }
      sendBtn.disabled = true;
      const r = await brainSaveSafe(slot, 'not', text);
      sendBtn.disabled = false;
      res.textContent = r.ok ? 'İkinci beyne kaydedildi.' : 'Kaydedilmedi: ' + r.reason;
      res.classList.toggle('bad', !r.ok);
    });
    ta.addEventListener('input', () => {
      slotData(slot).notes.text = ta.value.slice(0, LIM);
      queueSave(view, 'notes');
    });
    const tpl = templateSelect('Not şablonu', list, (t) => {
      const cur = ta.value;
      ta.value = (cur.trim() ? cur.replace(/\s+$/, '') + '\n\n' : '') + t.text;
      ta.value = ta.value.slice(0, LIM);
      slotData(slot).notes.text = ta.value;
      queueSave(view, 'notes');
    });
    view.pane.appendChild(h('div', { class: 'pt-sec' }, [
      tpl,
      ta,
      h('p', { class: 'pt-cost', text: 'Seçili metin varsa yalnızca o gönderilir, yoksa tümü.' }),
      h('div', { class: 'pt-row' }, [sendBtn]),
      res,
    ]));
  }

  // ---------- Hatırlatıcılar sekmesi ----------
  function deliverNote(d) {
    if (d === 'now') return 'Ajana hemen gönderildi/gönderilecek';
    if (d === 'next') return 'Sonraki mesajına eklenecek';
    return 'Yalnızca gösterildi';
  }

  function renderDue(view) {
    const box = view.ui.dueBox;
    if (!box) return;
    clearChildren(box);
    if (!view.cards.length) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(h('p', { class: 'pt-h', text: 'Vadesi gelenler (' + view.cards.length + ')' }));
    for (const c of view.cards) {
      box.appendChild(h('div', { class: 'pt-card' + (c.missed ? ' missed' : ''), role: 'group', 'aria-label': 'Hatırlatıcı' }, [
        h('div', { class: 'pt-card-text', text: c.text }),
        h('div', { class: 'pt-card-meta', text: (c.missed ? 'Kaçırıldı · ' : '') + deliverNote(c.deliver) }),
        h('div', { class: 'pt-card-actions' }, [
          h('button', { type: 'button', class: 'btn sm primary', text: 'Tamam', on: { click: () => ackCard(view, c.id, 'done') } }),
          h('button', { type: 'button', class: 'btn sm ghost', text: 'Ertele 10 dk', on: { click: () => ackCard(view, c.id, 'snooze') } }),
        ]),
      ]));
    }
  }

  async function ackCard(view, id, action) {
    view.cards = view.cards.filter((c) => c.id !== id);
    updateBadge(view);
    renderDue(view);
    try {
      await panelApi().ack(view.slot, id, action);
    } catch (e) {
      setSaveMsg(view, 'Onay gönderilemedi', true);
    }
  }

  function nextLabel(r) {
    if (!r.enabled) return 'durdu';
    if (r.kind === 'once' && !r.at) return 'tamamlandı';
    return 'sonraki: ' + fmtTime(r.at);
  }

  function renderRemList(view) {
    const ul = view.ui.listBox;
    if (!ul) return;
    clearChildren(ul);
    const list = slotData(view.slot).reminders || [];
    if (!list.length) {
      ul.appendChild(h('li', { class: 'pt-empty', text: 'Henüz hatırlatıcı yok.' }));
      return;
    }
    for (const r of list) {
      const toggle = h('button', {
        type: 'button',
        class: 'btn sm ghost',
        'aria-pressed': r.enabled ? 'true' : 'false',
        text: r.enabled ? 'Açık' : 'Kapalı',
        on: {
          click: () => {
            r.enabled = !r.enabled;
            persist(view, 'reminders');
            renderRemList(view);
          },
        },
      });
      const del = h('button', {
        type: 'button',
        class: 'btn sm ghost',
        text: 'Sil',
        'aria-label': 'Hatırlatıcıyı sil: ' + r.text,
        on: {
          click: () => {
            const arr = slotData(view.slot).reminders;
            const k = arr.findIndex((x) => x.id === r.id);
            if (k >= 0) arr.splice(k, 1);
            persist(view, 'reminders');
            renderRemList(view);
          },
        },
      });
      ul.appendChild(h('li', { class: 'pt-rem' + (r.enabled ? '' : ' off') }, [
        h('div', { class: 'pt-rem-text', text: r.text }),
        h('div', { class: 'pt-rem-meta', text: repeatLabel(r) + ' · ' + nextLabel(r) + ' · ' + deliverShort(r.deliver) }),
        h('div', { class: 'pt-rem-actions' }, [toggle, del]),
      ]));
    }
  }

  function buildReminders(view) {
    const slot = view.slot;
    const dueBox = h('div', { class: 'pt-due', role: 'region', 'aria-label': 'Vadesi gelen hatırlatıcılar' });
    const listBox = h('ul', { class: 'pt-rem-list', 'aria-label': 'Hatırlatıcı listesi' });
    view.ui = { dueBox, listBox };
    view.pane.appendChild(dueBox);
    view.pane.appendChild(h('p', { class: 'pt-h', text: 'Hatırlatıcılar' }));
    view.pane.appendChild(listBox);
    renderDue(view);
    renderRemList(view);
    view.pane.appendChild(buildReminderForm(view));
  }

  function buildReminderForm(view) {
    const slot = view.slot;
    const tplList = (P().TEMPLATES && P().TEMPLATES.reminders) || [];
    const text = h('input', { type: 'text', class: 'pt-in', maxlength: 300, 'aria-label': 'Hatırlatıcı metni', placeholder: 'Ne hatırlatılsın?' });
    const kind = h('select', { class: 'pt-in', 'aria-label': 'Hatırlatıcı türü' }, KIND_OPTS.map((k) => h('option', { value: k.key, text: k.label })));
    const when = h('input', { type: 'text', class: 'pt-in', maxlength: 40, 'aria-label': 'Ne zaman', placeholder: '30dk, 2sa, 1g, 14:30, yarın 09:00' });
    const every = h('input', { type: 'number', class: 'pt-in', min: '1', max: '10080', step: '1', value: '60', 'aria-label': 'Kaç dakikada bir' });
    const daily = h('input', { type: 'time', class: 'pt-in', value: '09:00', 'aria-label': 'Saat' });
    const whenRow = h('label', { class: 'pt-field' }, [h('span', { text: 'Ne zaman' }), when]);
    const everyRow = h('label', { class: 'pt-field' }, [h('span', { text: 'Kaç dakikada bir (1-10080)' }), every]);
    const dailyRow = h('label', { class: 'pt-field' }, [h('span', { text: 'Her gün saat' }), daily]);
    const syncRows = () => {
      whenRow.hidden = kind.value !== 'once';
      everyRow.hidden = kind.value !== 'every';
      dailyRow.hidden = kind.value !== 'daily';
    };
    kind.addEventListener('change', syncRows);
    const deliverName = 'pt-' + slot + '-deliver';
    const deliverRadios = [];
    const deliverBox = h('div', { class: 'pt-modes', role: 'radiogroup', 'aria-label': 'İletim şekli' });
    for (const o of DELIVER_OPTS) {
      const inp = h('input', { type: 'radio', name: deliverName, value: o.key, checked: o.key === 'show' });
      deliverRadios.push(inp);
      deliverBox.appendChild(h('label', { class: 'pt-radio' }, [inp, h('span', { text: o.label })]));
    }
    const setDeliver = (v) => { for (const r of deliverRadios) r.checked = r.value === v; };
    const tpl = templateSelect('Hatırlatıcı şablonu', tplList, (t) => {
      text.value = t.text;
      kind.value = t.kind;
      if (t.kind === 'every') every.value = String(t.everyMin || 60);
      if (t.kind === 'daily') daily.value = t.time || '09:00';
      if (t.kind === 'once') when.value = '60dk';
      setDeliver(t.deliver || 'show');
      syncRows();
    });
    const err = h('p', { class: 'pt-form-err', role: 'alert', hidden: true });
    const addBtn = h('button', { type: 'button', class: 'btn primary sm', text: 'Hatırlatıcı ekle' });
    addBtn.addEventListener('click', () => {
      const now = Date.now();
      const deliver = (deliverRadios.find((r) => r.checked) || { value: 'show' }).value;
      const res = reminderFromForm({
        text: text.value, kind: kind.value, when: when.value, everyMin: every.value, time: daily.value, deliver,
      }, now, (s) => P().parseWhen(s, now), newId());
      if (!res.ok) { err.textContent = res.reason; err.hidden = false; return; }
      const arr = slotData(slot).reminders;
      if (arr.length >= limits().reminders) {
        err.textContent = 'En fazla ' + limits().reminders + ' hatırlatıcı kurabilirsin.';
        err.hidden = false;
        return;
      }
      err.hidden = true;
      arr.push(res.reminder);
      text.value = '';
      persist(view, 'reminders');
      renderRemList(view);
    });
    syncRows();
    return h('div', { class: 'pt-form' }, [
      h('p', { class: 'pt-h', text: 'Yeni hatırlatıcı' }),
      tpl,
      h('label', { class: 'pt-field' }, [h('span', { text: 'Metin' }), text]),
      h('label', { class: 'pt-field' }, [h('span', { text: 'Tür' }), kind]),
      whenRow,
      everyRow,
      dailyRow,
      h('p', { class: 'pt-field', text: 'İletim' }),
      deliverBox,
      err,
      h('div', { class: 'pt-row' }, [addBtn]),
    ]);
  }

  // ---------- Harici beyin kutusu (Harici beyne kaydet) ----------
  function updateMark(view) {
    const bi = brainInfo(view.slot);
    view.markBox.checked = !!slotData(view.slot).brainMark;
    view.markBox.disabled = !bi.usable;
    view.markHint.textContent = bi.usable
      ? 'Gönderdiğin mesaj ikinci beyne (Journal) de yazılır.'
      : 'Kullanılamıyor: ' + (bi.reason || 'ikinci beyin hazır değil.');
  }

  function showMarkWarn(view, text) {
    view.markWarn.textContent = text || '';
    view.markWarn.hidden = !text;
  }

  function markActive(view) {
    return !!slotData(view.slot).brainMark && brainInfo(view.slot).usable;
  }

  // Gönderimi renderer'a yeniden bırakır (bayrak: kendi dinleyicimiz bu tıklamayı yeniden işlemez).
  function fire(view) {
    view.internal = true;
    try { view.send.click(); } finally { view.internal = false; }
  }

  async function deliverMarked(view) {
    if (view.markBusy) return;
    view.markBusy = true;
    const r = await brainSaveSafe(view.slot, 'not', view.input.value.trim());
    view.markBusy = false;
    if (!r.ok) {
      showMarkWarn(view, 'İkinci beyne yazılamadı, mesaj gönderilmedi: ' + r.reason);
      return;
    }
    showMarkWarn(view, '');
    fire(view);
  }

  function showCmdOut(view, lines) {
    clearChildren(view.cmdout);
    for (const line of lines) view.cmdout.appendChild(h('div', { text: line }));
    view.cmdout.hidden = !lines.length;
  }

  function helpLines() {
    const cmds = (P() && P().COMMANDS) || [];
    return cmds.map((c) => c.usage + ' — ' + c.desc)
      .concat(['Komut sonuna " +" eklersen metin ajana da gider (/yardim hariç).']);
  }

  // Yerel komutu çalıştırır. Metin ajana gidecekse (+) sonucu sonra gönderir.
  async function runCommand(view, cmd) {
    const now = Date.now();
    const name = cmd.cmd;
    const args = String(cmd.args || '').trim();
    const lines = [];
    let forward = '';
    try {
      if (name === 'not' || name === 'kural') {
        if (!args) {
          lines.push('Kullanım: /' + name + ' <metin>');
        } else {
          const r = await brainSaveSafe(view.slot, name, args);
          lines.push(r.ok ? (name === 'not' ? 'İkinci beyne not yazıldı.' : 'Kural ikinci beyne yazıldı.') : 'Yazılamadı: ' + r.reason);
          forward = args;
        }
      } else if (name === 'hatirla') {
        const sp = splitWhen(args, (s) => P().parseWhen(s, now));
        const arr = slotData(view.slot).reminders;
        if (!sp) {
          lines.push('Zaman anlaşılamadı. Örnek: /hatirla 30dk su iç');
        } else if (!sp.rest.trim()) {
          lines.push('Hatırlatıcı metni eksik.');
        } else if (arr.length >= limits().reminders) {
          lines.push('En fazla ' + limits().reminders + ' hatırlatıcı kurabilirsin.');
        } else {
          const rest = sp.rest.trim();
          const rem = makeReminder(normalizeWhen(sp.parsed, now), rest, 'show', now, newId());
          arr.push(rem);
          persist(view, 'reminders');
          renderRemList(view);
          lines.push('Hatırlatıcı kuruldu: ' + rem.text + ' (' + repeatLabel(rem) + ')');
          forward = rest;
        }
      } else if (name === 'ara') {
        if (!args) {
          lines.push('Kullanım: /ara <kelime>');
        } else {
          const res = await panelApi().search(view.slot, args);
          const found = formatSearchLines(res, 5);
          lines.push(...(found.length ? found : ['Sonuç yok.']));
          forward = args;
        }
      } else if (name === 'unut') {
        const arr = slotData(view.slot).reminders;
        const n = parseInt(args, 10);
        if (!arr.length) {
          lines.push('Silinecek hatırlatıcı yok.');
        } else if (!(n >= 1 && n <= arr.length)) {
          lines.push('Geçersiz numara. 1 ile ' + arr.length + ' arasında yaz.');
        } else {
          const gone = arr.splice(n - 1, 1)[0];
          persist(view, 'reminders');
          renderRemList(view);
          lines.push('Silindi: ' + gone.text);
        }
      } else if (name === 'yardim') {
        lines.push(...helpLines());
      } else {
        lines.push('Bilinmeyen komut. /yardim yaz.');
      }
    } catch (err) {
      lines.push('Komut çalıştırılamadı: ' + (err && err.message ? err.message : err));
    }
    if (forward && cmd.forward) {
      if (!P().secretCheck(forward).ok) {
        lines.push('Sır gibi göründüğü için ajana gönderilmedi.');
        showCmdOut(view, lines);
        return;
      }
      showCmdOut(view, lines);
      view.input.value = forward;
      fire(view);
      return;
    }
    showCmdOut(view, lines);
  }

  // "Her seferinde sor": kural etkin, metni dolu ve soru açıkken gönderimden önce küçük onay penceresi.
  function needsRuleAsk(view) {
    const r = slotData(view.slot).rules;
    return !!(r && r.enabled && r.ask === true && String(r.text || '').trim() && r.mode !== 'brain');
  }
  function askRuleDialog(view, done) {
    const back = h('div', { class: 'rp-askback' });
    const prevFocus = g.document.activeElement;
    const close = (ans) => { back.remove(); g.document.removeEventListener('keydown', onKey, true); if (prevFocus && prevFocus.focus) prevFocus.focus(); done(ans); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(''); } };
    const first = h('button', { type: 'button', class: 'btn sm primary', text: 'Ekle ve gönder', on: { click: () => close('add') } });
    back.appendChild(h('div', { class: 'rp-askbox', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': 'Kural mesaja eklensin mi?' }, [
      h('p', { class: 'pt-h', text: 'Bu kural mesaja eklensin mi?' }),
      h('pre', { class: 'rp-prev', text: String(slotData(view.slot).rules.text || '').slice(0, 600) }),
      h('div', { class: 'rp-row' }, [
        first,
        h('button', { type: 'button', class: 'btn sm', text: 'Eklemeden gönder', on: { click: () => close('skip') } }),
        h('button', { type: 'button', class: 'btn sm ghost', text: 'İptal', on: { click: () => close('') } }),
      ]),
    ]));
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(''); });
    g.document.addEventListener('keydown', onKey, true);
    g.document.body.appendChild(back);
    first.focus();
  }

  // Gönderim (Enter / Gönder) yakalayıcısı. Kendi tetiklediğimiz tıklamalar bu yoldan geçmez.
  function onInputCapture(view, e, isKey) {
    if (view.internal) return;
    if (isKey && (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229)) return;
    if (!isKey && !view.send.contains(e.target)) return;
    const text = view.input.value;
    if (!text.trim()) return;
    const cmd = P().parseCommand(text);
    if (cmd) {
      stopEvent(e);
      view.input.value = '';
      runCommand(view, cmd);
      return;
    }
    const mk = markActive(view);
    if (!mk && !needsRuleAsk(view)) return;
    if (!statusIdle(view.status.textContent)) return; // meşgulse renderer zaten yok sayar
    stopEvent(e);
    const go = () => (mk ? deliverMarked(view) : fire(view));
    if (!needsRuleAsk(view)) { go(); return; }
    // Soru önceliklidir. İptal: hiçbir şey gönderilmez, yazılan metin yerinde kalır.
    askRuleDialog(view, async (ans) => {
      if (!ans) return;
      const api = panelApi();
      if (api && api.sendOverride) { try { await api.sendOverride(view.slot, ans); } catch (err) { /* yanıt iletilemezse kural eklenmez */ } }
      go();
    });
  }

  function onReminderEvt(ev) {
    if (!ev || !ev.reminder) return;
    const v = views[ev.slot];
    if (!v) return;
    const rem = ev.reminder;
    const id = String(rem.id || '');
    if (!v.cards.some((c) => c.id === id)) {
      v.cards.push({ id, text: String(rem.text || ''), deliver: rem.deliver || 'show', missed: !!ev.missed });
    }
    updateBadge(v);
    if (v.tab === 'hatirlaticilar') renderDue(v);
    if (rem.deliver === 'now') {
      v.nowQueue.push(String(rem.text || ''));
      tryNow(v);
    }
    refreshShared();
  }

  // 'şimdi' iletimi: panel boşsa ve giriş kutusu boşsa gönderir; değilse bekletir.
  function tryNow(v) {
    if (!v.nowQueue.length) return;
    if (!statusIdle(v.status.textContent) || v.send.disabled) return;
    if (v.input.value.trim()) return;
    const text = v.nowQueue.shift();
    v.input.value = text;
    fire(v);
  }

  function tick() {
    for (const s of SLOTS) if (views[s]) tryNow(views[s]);
  }

  function applyGet(res) {
    if (!res) return;
    if (res.data) shared.data = P().sanitize(res.data);
    shared.brain = res.brain || {};
    for (const s of SLOTS) {
      const v = views[s];
      if (!v) continue;
      updateBadge(v);
      updateMark(v);
      if (v.tab === 'konsol') continue;
      if (v.tab === 'kurallar') updateRuleHints(v);
      if (!v.pane.contains(g.document.activeElement)) renderPane(v);
    }
  }

  async function refreshShared() {
    const api = panelApi();
    if (!api) return;
    try { applyGet(await api.get()); } catch (e) { /* sessiz: bir sonraki yenilemede tekrar denenir */ }
  }

  // ---------- Sağ tık menüsü ----------
  function menuOutside(e) {
    if (menuEl && !menuEl.contains(e.target)) closeMenu();
  }

  function closeMenu() {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
    g.document.removeEventListener('pointerdown', menuOutside, true);
  }

  function openMenu(view, x, y) {
    closeMenu();
    const bi = brainInfo(view.slot);
    const prov = view.host.dataset.provider || bi.provider || 'claude';
    const items = [
      { label: 'İkinci beyin ayarları (' + (PROVIDER_LABEL[prov] || prov) + ')', run: () => openBrainDialog(view, null) },
      bi.ready
        ? { label: 'İkinci beyinden ayır', run: () => openBrainDialog(view, 'disconnect') }
        : { label: 'İkinci beyne bağla', run: () => openBrainDialog(view, 'connect') },
      ...((g.DCSessionTabs && g.DCSessionTabs.saverItems) ? g.DCSessionTabs.saverItems(view.slot, '') : []),
      { label: 'Kurallar sekmesi', run: () => selectTab(view, 'kurallar', false) },
      { label: 'Notlar sekmesi', run: () => selectTab(view, 'notlar', false) },
      { label: 'Hatırlatıcılar sekmesi', run: () => selectTab(view, 'hatirlaticilar', false) },
    ];
    const menu = h('div', { class: 'pt-menu', role: 'menu', 'aria-label': 'Panel menüsü' });
    const btns = items.map((it) => {
      const b = h('button', {
        type: 'button',
        class: 'pt-menu-item',
        role: 'menuitem',
        text: it.label,
        disabled: it.disabled === true,
        on: { click: () => { closeMenu(); it.run(); } },
      });
      menu.appendChild(b);
      return b;
    });
    menu.addEventListener('keydown', (e) => {
      const idx = btns.indexOf(g.document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
      if (e.key === 'Tab') { closeMenu(); return; }
      const next = tabStep(idx, e.key === 'ArrowDown' ? 'ArrowRight' : e.key === 'ArrowUp' ? 'ArrowLeft' : e.key, btns.length);
      if (next >= 0) { e.preventDefault(); btns[next].focus(); }
    });
    g.document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    const W = g.innerWidth || 800;
    const H = g.innerHeight || 600;
    menu.style.left = Math.max(4, Math.min(x, W - r.width - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, H - r.height - 4)) + 'px';
    menuEl = menu;
    btns[0].focus();
    g.document.addEventListener('pointerdown', menuOutside, true);
  }

  function onContext(view, e) {
    if (e.target && e.target.closest && e.target.closest('textarea, input, select, button, a, [contenteditable]')) return;
    const sel = g.getSelection ? String(g.getSelection()) : '';
    if (sel) return;
    e.preventDefault();
    openMenu(view, e.clientX, e.clientY);
  }

  // ---------- İkinci beyin diyaloğu (panel-bazlı) ----------
  function closeBrainDialog() {
    if (!dlg) return;
    const opener = dlg.opener;
    dlg.el.remove();
    dlg = null;
    if (opener && opener.focus && g.document.contains(opener)) opener.focus();
  }

  function trapTab(e, root) {
    const f = Array.from(root.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])'))
      .filter((x) => !x.disabled && x.getClientRects().length > 0);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && g.document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && g.document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function openGlobalSettings() {
    if (g.DCSettings && typeof g.DCSettings.open === 'function') g.DCSettings.open();
    else {
      const b = g.document.getElementById('settingsBtn');
      if (b) b.click();
    }
  }

  function openBrainDialog(view, preAction) {
    closeMenu();
    closeBrainDialog();
    const slot = view.slot;
    const api = panelApi();
    const opener = g.document.activeElement;
    const bi0 = brainInfo(slot);
    const prov = view.host.dataset.provider || bi0.provider || 'claude';
    const file = PROVIDER_FILE[prov] || bi0.file || 'CLAUDE.md';
    const titleId = 'pt-dlg-title-' + slot;
    const statusText = () => {
      const bi = brainInfo(slot);
      let t = 'Durum: ' + (bi.ready ? 'bağlı' : 'bağlı değil') + ' · Dosya: ' + file;
      if (typeof bi.present === 'boolean') t += bi.present ? ' (mevcut)' : ' (henüz yok)';
      return t;
    };
    const st = h('p', { class: 'pt-dlg-status', text: statusText() });
    const cwdLine = h('p', { class: 'pt-dlg-note', text: 'Çalışma klasörü: ' + (bi0.cwd || '(varsayılan)') });
    const note = h('p', {
      class: 'pt-dlg-note',
      text: 'Bağlayınca ' + file + ' dosyasına işaretli bir blok eklenir. Ayırınca yalnızca bu işaretli blok silinir; dosyanın geri kalanına dokunulmaz.',
    });
    const res = h('p', { class: 'pt-dlg-res', role: 'status' });
    const setResult = (text, bad) => { res.textContent = text; res.classList.toggle('bad', !!bad); };

    const modeBox = h('div', { class: 'pt-modes', role: 'radiogroup', 'aria-label': 'Özet modu' });
    const curMode = (slotData(slot).brain || {}).mode;
    for (const m of BRAIN_MODES) {
      modeBox.appendChild(h('label', { class: 'pt-radio', title: m.hint }, [
        h('input', {
          type: 'radio',
          name: 'pt-dlg-mode-' + slot,
          value: m.key,
          checked: curMode === m.key,
          on: {
            change: async () => {
              try {
                await api.setBrainMode(slot, m.key);
                slotData(slot).brain = Object.assign({}, slotData(slot).brain, { mode: m.key });
                setResult('Özet modu: ' + m.label + '. ' + m.hint);
              } catch (err) {
                setResult('Mod kaydedilemedi.', true);
              }
            },
          },
        }),
        h('span', { text: m.label }),
      ]));
    }

    const planArea = h('div', { class: 'pt-plan', hidden: true });
    const planList = h('ul', { class: 'pt-plan-files' });
    const planPre = h('pre', { class: 'pt-plan-pre' });
    const confirmBtn = h('button', { type: 'button', class: 'btn primary sm', text: 'Onayla ve uygula' });
    const cancelBtn = h('button', { type: 'button', class: 'btn ghost sm', text: 'Vazgeç' });
    planArea.appendChild(h('p', { class: 'pt-h', text: 'Değişecek dosyalar ve önizleme' }));
    planArea.appendChild(planList);
    planArea.appendChild(planPre);
    planArea.appendChild(h('div', { class: 'pt-dlg-actions' }, [confirmBtn, cancelBtn]));
    let pending = '';
    const hidePlan = () => { pending = ''; planArea.hidden = true; };

    const planFor = async (action) => {
      setResult('Plan hazırlanıyor…');
      try {
        const plan = await api.brainSlotPlan(slot, action);
        if (!plan || plan.ok === false) {
          setResult('Plan çıkarılamadı: ' + ((plan && plan.reason) || 'bilinmeyen hata'), true);
          return;
        }
        pending = action;
        clearChildren(planList);
        for (const f of (plan.files || [])) {
          const p = typeof f === 'string' ? f : (f && (f.path || f.file)) || '';
          const a = f && typeof f === 'object' && f.action ? ' (' + f.action + ')' : '';
          planList.appendChild(h('li', { text: p + a }));
        }
        planPre.textContent = String(plan.preview || '(önizleme yok)');
        confirmBtn.textContent = action === 'connect' ? 'Onayla ve bağla' : 'Onayla ve ayır';
        planArea.hidden = false;
        setResult('Önizlemeyi kontrol et; onaylarsan uygulanır.');
        confirmBtn.focus();
      } catch (err) {
        setResult('Plan hatası: ' + (err && err.message ? err.message : err), true);
      }
    };

    confirmBtn.addEventListener('click', async () => {
      if (!pending) return;
      const action = pending;
      confirmBtn.disabled = true;
      try {
        const r = await api.brainSlotApply(slot, action);
        if (r && r.ok === false) setResult('Uygulanamadı: ' + (r.reason || 'bilinmeyen hata'), true);
        else setResult((r && (r.message || r.note)) || 'Tamamlandı.');
        hidePlan();
        await refreshShared();
        st.textContent = statusText();
      } catch (err) {
        setResult('Uygulanamadı: ' + (err && err.message ? err.message : err), true);
      } finally {
        confirmBtn.disabled = false;
      }
    });
    cancelBtn.addEventListener('click', () => { hidePlan(); setResult(''); });

    const bindBtn = h('button', { type: 'button', class: 'btn primary sm', text: 'Bağla', disabled: bi0.ready, on: { click: () => planFor('connect') } });
    const unbindBtn = h('button', { type: 'button', class: 'btn ghost sm', text: 'Ayır', disabled: !bi0.ready, on: { click: () => planFor('disconnect') } });
    const allBtn = h('button', {
      type: 'button',
      class: 'pt-link',
      text: 'Tüm ikinci beyin ayarları…',
      on: { click: () => { closeBrainDialog(); openGlobalSettings(); } },
    });
    const closeBtn = h('button', { type: 'button', class: 'btn sm', text: 'Kapat', on: { click: () => closeBrainDialog() } });

    const el = h('div', {
      class: 'pt-dialog-back',
      on: {
        click: (e) => { if (e.target === el) closeBrainDialog(); },
        keydown: (e) => {
          if (e.key === 'Escape') { e.preventDefault(); closeBrainDialog(); }
          else if (e.key === 'Tab') trapTab(e, dialogEl);
        },
      },
    }, []);
    const dialogEl = h('div', { class: 'pt-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId }, [
      h('h2', { class: 'pt-dlg-title', id: titleId, text: 'İkinci beyin ayarları (' + (PROVIDER_LABEL[prov] || prov) + ')' }),
      st,
      cwdLine,
      note,
      h('p', { class: 'pt-h', text: 'Özet modu' }),
      modeBox,
      h('div', { class: 'pt-dlg-actions' }, [bindBtn, unbindBtn]),
      planArea,
      res,
      h('div', { class: 'pt-dlg-actions' }, [allBtn, closeBtn]),
    ]);
    el.appendChild(dialogEl);
    g.document.body.appendChild(el);
    dlg = { el, opener, view };
    if (preAction) planFor(preAction);
    else (bi0.ready ? unbindBtn : bindBtn).focus();
  }

  // ---------- Bağlama ve başlatma ----------
  function mountView(slot, host) {
    const row = host.querySelector('.input-row');
    const head = host.querySelector('.panel-head');
    const input = host.querySelector('textarea.input');
    const send = host.querySelector('button.send');
    const status = host.querySelector('.status');
    if (!row || !head || !input || !send || !status) return null;
    if (host.querySelector('.pt-bar')) return null;

    const view = {
      slot, host, row, input, send, status,
      tab: 'konsol', tabBtns: {}, badge: null, saveMsg: null, saveTimer: 0,
      pane: null, markBox: null, markHint: null, markWarn: null, cmdout: null,
      cards: [], nowQueue: [], timers: { rules: 0, notes: 0 },
      internal: false, markBusy: false, ui: {},
    };

    const bar = h('div', { class: 'pt-bar', role: 'tablist', 'aria-label': (slot === 'left' ? 'Sol' : 'Sağ') + ' panel sekmeleri' });
    for (const t of TABS) {
      const badge = h('span', { class: 'pt-badge', hidden: true, text: '0' });
      if (t.key === 'hatirlaticilar') view.badge = badge;
      const btn = h('button', {
        type: 'button',
        class: 'pt-tab',
        role: 'tab',
        id: 'pt-' + slot + '-tab-' + t.key,
        'aria-controls': 'pt-' + slot + '-pane',
        'aria-selected': 'false',
        tabindex: '-1',
        on: {
          click: () => selectTab(view, t.key, false),
          keydown: (e) => onTabKey(view, t.key, e),
        },
      }, [h('span', { text: t.label }), badge]);
      view.tabBtns[t.key] = btn;
      bar.appendChild(btn);
    }
    view.saveMsg = h('span', { class: 'pt-status', role: 'status', 'aria-live': 'polite' });
    bar.appendChild(view.saveMsg);
    host.insertBefore(bar, host.firstChild);

    view.pane = h('div', { class: 'pt-pane', role: 'tabpanel', id: 'pt-' + slot + '-pane', hidden: true });
    head.insertAdjacentElement('afterend', view.pane);

    view.markBox = h('input', { type: 'checkbox', class: 'pt-mark-box', on: { change: () => {
      slotData(slot).brainMark = !!view.markBox.checked;
      persist(view, 'brainMark');
    } } });
    view.markHint = h('span', { class: 'pt-mark-hint' });
    view.markWarn = h('div', { class: 'pt-mark-warn', role: 'alert', hidden: true });
    const markWrap = h('div', { class: 'pt-mark' }, [
      h('label', { class: 'pt-mark-label' }, [view.markBox, h('span', {}, [h('span', { class: 'ico-e', text: '🧠' }), ' Harici beyne kaydet'])]),
      view.markHint,
      view.markWarn,
    ]);
    row.parentNode.insertBefore(markWrap, row);

    view.cmdout = h('div', { class: 'pt-cmdout', role: 'status', hidden: true });
    row.insertAdjacentElement('afterend', view.cmdout);

    row.addEventListener('keydown', (e) => onInputCapture(view, e, true), true);
    row.addEventListener('click', (e) => onInputCapture(view, e, false), true);
    host.addEventListener('contextmenu', (e) => onContext(view, e));

    updateMark(view);
    selectTab(view, storedTab(slot), false);
    return view;
  }

  function init() {
    if (inited) return true;
    if (typeof document === 'undefined' || typeof window === 'undefined') return false;
    const api = panelApi();
    if (!api || !P()) return false;
    if (!API_FNS.every((f) => typeof api[f] === 'function')) return false;
    let mounted = 0;
    for (const slot of SLOTS) {
      const host = document.getElementById('panel-' + slot);
      if (!host) continue;
      const v = mountView(slot, host);
      if (v) { views[slot] = v; mounted++; }
    }
    if (!mounted) return false;
    inited = true;
    api.onReminder(onReminderEvt);
    setInterval(tick, TICK_MS);
    window.addEventListener('focus', () => { refreshShared(); });
    window.addEventListener('beforeunload', () => {
      for (const s of SLOTS) if (views[s]) flushSaves(views[s]);
    });
    refreshShared();
    return true;
  }

  const api = {
    init,
    fmtMinutes,
    repeatLabel,
    statusIdle,
    tabStep,
    clampText,
    splitWhen,
    normalizeWhen,
    makeReminder,
    reminderFromForm,
    costText,
    ruleWarnText,
    formatSearchLines,
    TABS,
    RULES_EXAMPLE,
    PROVIDER_FILE,
    BRAIN_MODES,
    DELIVER_OPTS,
    KIND_OPTS,
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { init(); });
    else init();
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCPanelTabs = api;
})(typeof window !== 'undefined' ? window : globalThis);
