'use strict';
// Oturum sekmeleri (her yuvada birden çok ajan oturumu), gruplar, sağ tık menüsü ve "Token tasarrufu" penceresi.
// renderer.js yalnızca attach / forEvent / anyBusy / onActivity kancalarını çağırır; yuva paneli bir vekil (Proxy) ile
// "etkin oturum" üzerinde çalışır, böylece panel kodunun geri kalanı değişmeden kalır.
// Kullanıcı metinleri textContent ile yazılır; innerHTML kullanılmaz. Bağımlılık: window.DCSession (session-utils.js).
(function (g) {
  const SU = g.DCSession;
  if (!SU || typeof document === 'undefined') return;
  const SLOT_NAME = { left: tr('Sol'), right: tr('Sağ') };
  const PROV_NAME = { claude: 'Claude', gemini: 'Gemini', gpt: 'GPT' };
  // Oturuma özgü alanlar; geri kalan her şey (mini maskot, düğmeler) yuvanın ortak nesnesinden okunur.
  const SESSION_FIELDS = ['sid', 'provider', 'label', 'model', 'effort', 'cwd', 'busy', 'turn', 'big', 'el', 'draft'];
  const SAVE_DELAY = 500;

  let state = SU.emptyState();
  const slots = {}; // slot -> { slot, p0, hooks, recs, views, activeSid, handle, bar }
  let saveTimer = 0;
  let lastSnap = '';
  let ready = false;
  let menuEl = null;

  const api = () => (g.dc && g.dc.session) || null;

  // ---------- küçük DOM yardımcıları ----------
  function h(tag, attrs, kids) {
    const el = document.createElement(tag);
    const a = attrs || {};
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'on') { for (const ev of Object.keys(v)) el.addEventListener(ev, v[ev]); }
      else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'value') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids || []) if (c) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return el;
  }
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };

  // ---------- vekil: etkin oturum üzerinde çalışan yuva nesnesi ----------
  function makeView(S, getRec, inactive) {
    return new Proxy({}, {
      get(_, k) {
        if (k === 'inactive') return inactive;
        if (k === 'sessionId') return getRec().sid;
        const r = getRec();
        return SESSION_FIELDS.includes(k) ? r[k] : S.p0[k];
      },
      set(_, k, v) {
        const r = getRec();
        if (SESSION_FIELDS.includes(k)) r[k] = v; else S.p0[k] = v;
        return true;
      },
      has(_, k) { return SESSION_FIELDS.includes(k) || k in S.p0; },
    });
  }
  const viewFor = (S, sid) => {
    if (sid === S.activeSid) return S.handle;
    if (!S.views[sid]) S.views[sid] = makeView(S, () => S.recs[sid], true);
    return S.views[sid];
  };

  function makeRec(S, tab) {
    const base = S.p0.el.msgs;
    const msgs = h('div', { class: base.className, role: 'log', 'aria-live': 'polite', hidden: true });
    msgs.setAttribute('aria-label', base.getAttribute('aria-label') || '');
    const el = Object.assign(Object.create(S.p0.el), { msgs });
    const act = S.recs[S.activeSid];
    (act ? act.el.msgs : base).after(msgs);
    const prov = tab.provider || S.p0.provider;
    const rec = { sid: tab.id, provider: prov, label: S.hooks.provLabel(prov), model: tab.model, effort: tab.effort, cwd: tab.cwd || '', busy: false, turn: null, big: null, el, draft: tab.draft || '' };
    S.recs[tab.id] = rec;
    return rec;
  }

  // ---------- durum ----------
  function tabsOf(slot) { return state.slots[slot].tabs; }
  function snapshot() {
    // Çalışma anı alanlarını (sağlayıcı/model/efor/klasör) duruma yansıt.
    for (const slot of Object.keys(slots)) {
      const S = slots[slot];
      for (const t of tabsOf(slot)) {
        const r = S.recs[t.id];
        if (!r) continue;
        t.provider = r.provider; t.model = r.model || ''; t.effort = r.effort || ''; t.cwd = r.cwd || '';
        t.draft = String((r.sid === S.activeSid ? S.p0.el.input.value : r.draft) || '').slice(0, SU.LIMITS.draft);
      }
    }
  }
  function scheduleSave() {
    if (!ready) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, SAVE_DELAY);
  }
  function flush() {
    clearTimeout(saveTimer);
    if (!ready || !api()) return;
    snapshot();
    lastSnap = JSON.stringify(state);
    api().save(state).catch(() => {});
  }
  function commit(next) {
    state = next;
    renderAll();
    scheduleSave();
  }

  // ---------- sekme çubuğu ----------
  function busyOf(S, sid) { const r = S.recs[sid]; return !!(r && r.busy); }
  function tabButton(S, t, inGroup) {
    const active = S.activeSid === t.id;
    const b = h('button', {
      type: 'button', class: 'st-tab' + (active ? ' st-active' : '') + (inGroup ? ' st-in-group' : ''), role: 'tab',
      'aria-selected': active ? 'true' : 'false', title: (PROV_NAME[(S.recs[t.id] || {}).provider] || '') + ' · ' + t.name,
      on: {
        click: () => activate(S, t.id),
        auxclick: (e) => { if (e.button === 1) { e.preventDefault(); closeSession(S, t.id); } },
        contextmenu: (e) => { e.preventDefault(); e.stopPropagation(); tabMenu(S, t, e.clientX, e.clientY); },
      },
    }, [
      h('span', { class: 'st-dot' + (busyOf(S, t.id) ? ' busy' : ''), 'aria-hidden': 'true' }),
      h('span', { class: 'st-name', text: t.name }),
      t.saver.plan ? h('span', { class: 'st-flag', text: '📝', title: tr('Plan modu açık') }) : null,
      effPermOf(S.slot, t.id) === 'full' ? h('span', { class: 'st-flag', text: '🔓', title: tr('Tam yetki') }) : null,
      t.saver.autoClear.on || t.saver.autoNew.on || t.saver.parallel || t.saver.role ? h('span', { class: 'st-flag', text: '⚡', title: tr('Token tasarrufu ayarları açık') }) : null,
    ]);
    const x = h('span', {
      class: 'st-x', role: 'button', 'aria-label': t.name + tr(' oturumunu kapat'), title: tr('Kapat'), text: '×',
      on: { click: (e) => { e.stopPropagation(); closeSession(S, t.id); } },
    });
    b.appendChild(x);
    return b;
  }
  function renderBar(S) {
    const sd = state.slots[S.slot];
    if (S.planBtn) {
      const at = sd.tabs.find((t) => t.id === S.activeSid);
      const pon = !!(at && SU.sanitizeSaver(at.saver).plan);
      S.planBtn.setAttribute('aria-pressed', String(pon));
      S.planBtn.classList.toggle('st-on', pon);
    }
    const strip = S.strip;
    clear(strip);
    for (const it of SU.barModel(sd)) {
      if (it.type === 'tab') { strip.appendChild(tabButton(S, it.tab, false)); continue; }
      const hasActive = it.tabs.some((t) => t.id === S.activeSid);
      const wrap = h('div', { class: 'st-group' + (hasActive ? ' st-active' : '') });
      const gb = h('button', {
        type: 'button', class: 'st-gtab' + (hasActive ? ' st-active' : ''), 'aria-haspopup': 'true',
        title: tr('Grup: ') + it.group.name + tr(' (üzerine gel)'),
        on: {
          click: () => { if (it.tabs[0] && !hasActive) activate(S, it.tabs[0].id); wrap.classList.toggle('st-open'); },
          contextmenu: (e) => { e.preventDefault(); e.stopPropagation(); groupMenu(S, it.group, it.tabs, e.clientX, e.clientY); },
        },
      }, [
        h('span', { class: 'st-gico', 'aria-hidden': 'true', text: '▣' }),
        h('span', { class: 'st-name', text: it.group.name }),
        h('span', { class: 'st-count', text: String(it.tabs.length) }),
        h('span', { class: 'st-caret', 'aria-hidden': 'true', text: '▾' }),
      ]);
      const drop = h('div', { class: 'st-drop', role: 'tablist', 'aria-label': it.group.name + tr(' oturumları') });
      if (!it.tabs.length) drop.appendChild(h('div', { class: 'st-empty', text: tr('Boş grup: oturuma sağ tıkla > Gruba ekle') }));
      for (const t of it.tabs) drop.appendChild(tabButton(S, t, true));
      wrap.addEventListener('mouseleave', () => wrap.classList.remove('st-open'));
      wrap.appendChild(gb);
      wrap.appendChild(drop);
      strip.appendChild(wrap);
    }
  }
  function renderAll() { for (const slot of Object.keys(slots)) { renderBar(slots[slot]); renderPlanBar(slots[slot]); } }

  // ---------- Plan modu ----------
  function tabOfSid(slot, sid) { const sd = state.slots[slot]; return sd ? sd.tabs.find((t) => t.id === sid) || null : null; }
  function patchSaver(slot, sid, patch) {
    const tab = tabOfSid(slot, sid);
    if (!tab) return;
    const cur = SU.sanitizeSaver(tab.saver);
    commit(SU.updateTab(state, slot, sid, { saver: SU.sanitizeSaver({ ...cur, ...patch }) }));
    flush();
  }
  function planSupportText(provider) {
    const m = SU.PLAN_SUPPORT[provider];
    if (m === 'flag') return tr('Claude: --permission-mode plan ile salt plan.');
    if (m === 'sandbox') return tr('Codex: salt-okunur sandbox + plan yönergesi.');
    return tr('Gemini (agy): --mode plan bayrağı ve plan yönergesi.');
  }
  // Plan turu bitince (busy → boşta) onay çubuğu çıkar. Onay: plan modu kapanır, "uygula" mesajı gider.
  function trackPlan() {
    for (const slot of Object.keys(slots)) {
      const S = slots[slot];
      for (const sid of Object.keys(S.recs)) {
        const rec = S.recs[sid];
        const tab = tabOfSid(slot, sid);
        if (rec.busy) rec.planWait = false;
        else if (rec._wasBusy && tab && SU.sanitizeSaver(tab.saver).plan) rec.planWait = true;
        rec._wasBusy = rec.busy;
      }
    }
  }
  function renderPlanBar(S) {
    if (!S.planBar) return;
    clear(S.planBar);
    const rec = S.recs[S.activeSid];
    const tab = tabOfSid(S.slot, S.activeSid);
    const on = !!(tab && SU.sanitizeSaver(tab.saver).plan);
    S.planBar.hidden = !(on && rec && rec.planWait);
    if (S.planBar.hidden) return;
    S.planBar.appendChild(h('span', { class: 'st-plan-t', text: tr('📝 Plan hazır. Beğendiysen onayla; değiştirmek için yaz.') }));
    S.planBar.appendChild(h('button', { type: 'button', class: 'btn sm primary', text: tr('Onayla ve uygula'), on: { click: () => approvePlan(S) } }));
    S.planBar.appendChild(h('button', { type: 'button', class: 'btn sm', text: tr('Planı değiştir'), on: { click: () => { rec.planWait = false; renderPlanBar(S); S.p0.el.input.focus(); } } }));
  }
  function approvePlan(S) {
    const sid = S.activeSid;
    const rec = S.recs[sid];
    if (!rec || rec.busy) return;
    rec.planWait = false;
    patchSaver(S.slot, sid, { plan: false });
    S.p0.el.input.value = SU.PLAN_APPROVE_TEXT;
    S.p0.el.send.click();
  }
  function togglePlan(slot) {
    const S = slots[slot];
    const tab = S && tabOfSid(slot, S.activeSid);
    if (!tab) return;
    patchSaver(slot, tab.id, { plan: !SU.sanitizeSaver(tab.saver).plan });
  }

  function buildBar(S) {
    S.strip = h('div', { class: 'st-strip', role: 'tablist', 'aria-label': SLOT_NAME[S.slot] + tr(' pencere oturumları') });
    const add = h('button', { type: 'button', class: 'st-add', title: tr('Yeni oturum'), 'aria-label': tr('Yeni oturum'), text: '+', on: { click: () => newSession(S) } });
    const more = h('button', {
      type: 'button', class: 'st-more', title: tr('Oturum ayarları, Token tasarrufu, Beceriler'), 'aria-label': tr('Oturum ayarları'), text: '⚡',
      on: { click: () => openDialog(S.slot, S.activeSid, 'saver') },
    });
    const skills = h('button', {
      type: 'button', class: 'st-more st-skills', title: tr('Beceriler (Skill): ortak depoya beceri gönder, yardım için ?'), 'aria-label': tr('Beceriler (Skill)'), text: '🧩',
      on: { click: () => openDialog(S.slot, S.activeSid, 'skills') },
    });
    S.planBtn = h('button', { type: 'button', class: 'st-more st-planbtn', title: tr('Plan modu: ajan önce plan üretir, sen onaylayınca uygular'), 'aria-label': tr('Plan modu'), 'aria-pressed': 'false', text: '📝', on: { click: () => togglePlan(S.slot) } });
    S.planBar = h('div', { class: 'st-planbar', role: 'status', hidden: true });
    S.bar = h('div', { class: 'st-bar', 'aria-label': SLOT_NAME[S.slot] + tr(' oturum çubuğu') }, [S.strip, add, S.planBtn, skills, more]);
    S.bar.addEventListener('contextmenu', (e) => {
      if (e.target !== S.bar && e.target !== S.strip) return;
      e.preventDefault(); e.stopPropagation();
      barMenu(S, e.clientX, e.clientY);
    });
    const head = S.p0.el.panel.querySelector('.panel-head');
    if (head) head.parentNode.insertBefore(S.bar, head); else S.p0.el.panel.insertBefore(S.bar, S.p0.el.panel.firstChild);
    S.bar.insertAdjacentElement('afterend', S.planBar);
  }

  // ---------- oturum işlemleri ----------
  // Önceki açılıştan kalan yazışma, sekme ilk gösterildiğinde (ya da oturuma ilk olay geldiğinde) çizilir.
  function hydrate(S, rec) {
    const log = rec.log;
    rec.log = null;
    if (!log || !log.length || !S.hooks.renderLog) return false;
    S.hooks.disposeBig(rec);
    clear(rec.el.msgs);
    S.hooks.renderLog(rec.el.msgs, log);
    return true;
  }
  function activate(S, sid) {
    if (!S.recs[sid] || S.activeSid === sid) { renderBar(S); return; }
    const prev = S.recs[S.activeSid];
    if (prev) {
      prev.draft = S.p0.el.input.value;
      prev.el.msgs.hidden = true;
      if (prev.el.msgs.querySelector('.empty')) S.hooks.disposeBig(prev);
    }
    S.activeSid = sid;
    const rec = S.recs[sid];
    rec.el.msgs.hidden = false;
    const hv = S.handle;
    const panel = S.p0.el.panel;
    S.p0.el.input.value = rec.draft || '';
    panel.dataset.provider = rec.provider;
    const fresh = hydrate(S, rec);
    if (!rec.el.msgs.querySelector('.msg')) S.hooks.mountEmpty(hv);
    if (fresh) rec.el.msgs.scrollTop = rec.el.msgs.scrollHeight;
    panel.classList.toggle('has-msgs', !rec.el.msgs.querySelector('.empty'));
    panel.classList.toggle('is-streaming', !!rec.turn);
    S.hooks.syncPanelLabels(hv);
    S.hooks.renderControls(hv);
    S.hooks.renderCwd(hv);
    S.hooks.renderStatus(hv);
    S.hooks.updateActivity();
    state = SU.setActive(state, S.slot, sid);
    renderBar(S);
    scheduleSave();
  }
  function toast(S, msg) { try { S.hooks.toast(S.handle, msg); } catch (e) { /* yoksay */ } }

  function newSession(S, extra) {
    const act = S.recs[S.activeSid] || S.p0;
    const r = SU.addTab(state, S.slot, { provider: act.provider, model: act.model, effort: act.effort, cwd: act.cwd, ...(extra || {}) });
    if (!r.tab) { toast(S, r.error || tr('Oturum açılamadı.')); return null; }
    state = r.state;
    makeRec(S, r.tab);
    activate(S, r.tab.id);
    return r.tab;
  }

  async function closeSession(S, sid, quiet) {
    const rec = S.recs[sid];
    if (!rec) return;
    if (rec.busy && g.dc) { try { await g.dc.cliStop(S.slot, sid); } catch (e) { /* süreç zaten bitmiş olabilir */ } }
    try { if (g.dc) g.dc.cliClear(S.slot, sid); } catch (e) { /* yoksay */ }
    if (Object.keys(S.recs).length <= 1) newSession(S, { provider: rec.provider, model: rec.model, effort: rec.effort, cwd: rec.cwd });
    const next = SU.removeTab(state, S.slot, sid);
    if (S.activeSid === sid) activate(S, next.slots[S.slot].active);
    S.hooks.disposeBig(rec);
    if (rec.el.msgs === S.p0.el.msgs) { clear(rec.el.msgs); rec.el.msgs.hidden = true; } else rec.el.msgs.remove();
    delete S.recs[sid];
    delete S.views[sid];
    state = SU.removeTab(state, S.slot, sid);
    renderAll();
    S.hooks.updateActivity();
    scheduleSave();
    if (!quiet) S.p0.el.input.focus();
  }
  async function closeAll(S) {
    for (const sid of Object.keys(S.recs)) await closeSession(S, sid, true);
  }

  // ---------- küçük metin sorusu (Electron'da prompt() yoktur) ----------
  // Uygulama içi onay (Electron'da confirm() yok). Tam yetki gibi geri alınması zor seçimlerde kullanılır.
  function confirmBox(title, text, yesLabel, onYes) {
    closeMenu();
    const back = h('div', { class: 'st-back st-back-top' });
    const close = () => back.remove();
    const yes = h('button', { type: 'button', class: 'btn sm primary', text: yesLabel, on: { click: () => { close(); onYes(); } } });
    back.appendChild(h('div', { class: 'st-ask', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title }, [
      h('p', { class: 'pt-h', text: title }), h('p', { class: 'pt-cost', text }),
      h('div', { class: 'st-row' }, [yes, h('button', { type: 'button', class: 'btn sm ghost', text: tr('Vazgeç'), on: { click: close } })]),
    ]));
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    document.body.appendChild(back);
    yes.focus();
  }
  const FULL_WARN = tr('Tam yetkide ajan onay sormadan dosya silebilir/değiştirebilir ve komut çalıştırabilir. Yalnızca güvendiğin klasörde kullan.');
  const permName = (p, v) => (v === 'default' ? tr('Varsayılan') : v === 'edits' ? tr('Düzenleme serbest') : v === 'readonly' ? tr('Salt okunur') : v === 'full' ? tr('Tam yetki') : '?') + (p ? '' : '');
  const defaultsNow = () => (state && state.defaults) || SU.sanitizeDefaults(null);
  function effPermOf(slot, sid) {
    const S = slots[slot];
    const tab = tabOfSid(slot, sid);
    const prov = ((S && S.recs[sid]) || (S && S.p0) || {}).provider;
    return tab ? SU.effectivePerm(tab.saver, defaultsNow(), prov) : 'default';
  }
  function askText(title, initial, max, onOk) {
    closeMenu();
    const input = h('input', { type: 'text', class: 'pt-in', maxlength: max, value: initial || '', 'aria-label': title });
    const back = h('div', { class: 'st-back' });
    const close = () => back.remove();
    const ok = () => { const v = input.value.trim(); if (v) { close(); onOk(v); } };
    const box = h('div', { class: 'st-ask', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
      h('p', { class: 'pt-h', text: title }),
      input,
      h('div', { class: 'st-row' }, [
        h('button', { type: 'button', class: 'btn sm primary', text: tr('Tamam'), on: { click: ok } }),
        h('button', { type: 'button', class: 'btn sm ghost', text: tr('Vazgeç'), on: { click: close } }),
      ]),
    ]);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') close(); });
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    back.appendChild(box);
    document.body.appendChild(back);
    input.focus();
    input.select();
  }

  // ---------- menüler (panel-tabs.css'teki .pt-menu görünümü) ----------
  function menuOutside(e) { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }
  function closeMenu() {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
    document.removeEventListener('pointerdown', menuOutside, true);
  }
  function openMenu(x, y, items) {
    closeMenu();
    const menu = h('div', { class: 'pt-menu', role: 'menu', 'aria-label': tr('Oturum menüsü') });
    const btns = [];
    for (const it of items) {
      if (it.sep) { menu.appendChild(h('div', { class: 'st-sep', role: 'separator' })); continue; }
      const b = h('button', { type: 'button', class: 'pt-menu-item', role: 'menuitem', text: it.label, disabled: it.disabled === true, on: { click: () => { closeMenu(); it.run(); } } });
      btns.push(b);
      menu.appendChild(b);
    }
    menu.addEventListener('keydown', (e) => {
      const i = btns.indexOf(document.activeElement);
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    });
    document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, (g.innerWidth || 800) - r.width - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, (g.innerHeight || 600) - r.height - 4)) + 'px';
    menuEl = menu;
    if (btns[0]) btns[0].focus();
    document.addEventListener('pointerdown', menuOutside, true);
  }
  // Hızlı Token tasarrufu anahtarları: menü maddesi olarak (☑/☐) ve ayar penceresine kısayol.
  function saverItems(slot, sid) {
    const S = slots[slot];
    const sd = state.slots[slot];
    if (!S || !sd) return [];
    const tab = sd.tabs.find((t) => t.id === sid) || sd.tabs.find((t) => t.id === S.activeSid) || sd.tabs[0];
    if (!tab) return [];
    const sv = SU.sanitizeSaver(tab.saver);
    const rec = S.recs[tab.id];
    const prov0 = (rec || S.p0).provider;
    const supported = SU.PARALLEL_SUPPORT[prov0] === true;
    const flip = (patch) => {
      const cur = SU.sanitizeSaver(tab.saver);
      const merged = SU.sanitizeSaver({ ...cur, ...patch, autoClear: { ...cur.autoClear, ...(patch.autoClear || {}) }, autoNew: { ...cur.autoNew, ...(patch.autoNew || {}) } });
      commit(SU.updateTab(state, slot, tab.id, { saver: merged }));
      flush();
    };
    const box = (on) => (on ? '☑ ' : '☐ ');
    return [
      { label: box(sv.autoClear.on) + tr('Otomatik context temizleme (') + sv.autoClear.maxTokens.toLocaleString(DCI18n.locale()) + tr(' token)'), run: () => flip({ autoClear: { on: !sv.autoClear.on } }) },
      { label: box(sv.autoNew.on) + tr('Uzayınca yeni sohbet (') + sv.autoNew.maxTokens.toLocaleString(DCI18n.locale()) + tr(' token)'), run: () => flip({ autoNew: { on: !sv.autoNew.on } }) },
      { label: box(sv.parallel && supported) + tr('Paralel alt ajan yönergesi') + (supported ? '' : tr(' (bu CLI desteklemiyor)')), disabled: !supported, run: () => flip({ parallel: !sv.parallel }) },
      { label: box(sv.plan) + tr('Plan modu (önce plan, onayla, sonra uygula)'), run: () => flip({ plan: !sv.plan }) },
      { label: tr('İzin: ') + permName(prov0, effPermOf(slot, tab.id)) + '…', run: () => openDialog(slot, tab.id, 'saver') },
      { label: tr('Roller…'), run: () => openDialog(slot, tab.id, 'roles') },
      { label: tr('Token tasarrufu ayarları…'), run: () => openDialog(slot, tab.id, 'saver') },
    ];
  }
  function tabMenu(S, t, x, y) {
    const sd = state.slots[S.slot];
    const items = [
      ...saverItems(S.slot, t.id),
      { sep: true },
      { label: tr('Yeniden adlandır…'), run: () => askText(tr('Oturum adı'), t.name, SU.LIMITS.name, (v) => commit(SU.updateTab(state, S.slot, t.id, { name: v }))) },
      { sep: true },
    ];
    for (const grp of sd.groups) {
      if (grp.id !== t.group) items.push({ label: tr('Gruba ekle: ') + grp.name, run: () => commit(SU.setTabGroup(state, S.slot, t.id, grp.id)) });
    }
    items.push({ label: tr('Yeni gruba ekle…'), run: () => askText(tr('Grup adı'), '', SU.LIMITS.name, (v) => {
      const r = SU.addGroup(state, S.slot, v);
      if (!r.group) { toast(S, r.error || tr('Grup açılamadı.')); return; }
      commit(SU.setTabGroup(r.state, S.slot, t.id, r.group.id));
    }) });
    if (t.group) items.push({ label: tr('Gruptan çıkar'), run: () => commit(SU.setTabGroup(state, S.slot, t.id, '')) });
    items.push({ sep: true }, { label: tr('Kapat'), run: () => closeSession(S, t.id) });
    openMenu(x, y, items);
  }
  function groupMenu(S, grp, tabs, x, y) {
    openMenu(x, y, [
      { label: tr('Grubu yeniden adlandır…'), run: () => askText(tr('Grup adı'), grp.name, SU.LIMITS.name, (v) => commit(SU.renameGroup(state, S.slot, grp.id, v))) },
      { label: tr('Grubu kaldır (oturumlar kalır)'), run: () => commit(SU.removeGroup(state, S.slot, grp.id)) },
      { label: tr('Gruptaki oturumları kapat'), run: async () => { for (const t of tabs) await closeSession(S, t.id, true); commit(SU.removeGroup(state, S.slot, grp.id)); } },
    ]);
  }
  function barMenu(S, x, y) {
    openMenu(x, y, [
      { label: tr('Yeni oturum'), run: () => newSession(S) },
      { label: tr('Yeni grup…'), run: () => askText(tr('Grup adı'), '', SU.LIMITS.name, (v) => { const r = SU.addGroup(state, S.slot, v); if (r.group) commit(r.state); else toast(S, r.error); }) },
      ...saverItems(S.slot, S.activeSid),
      { sep: true },
      { label: tr('Tüm oturumları kapat'), run: () => closeAll(S) },
    ]);
  }

  // ---------- Token tasarrufu penceresi ----------
  let dlg = null;
  function closeDialog() {
    if (!dlg) return;
    dlg.back.remove();
    flush();
    document.removeEventListener('keydown', dlg.onKey, true);
    const prev = dlg.prevFocus;
    dlg = null;
    if (prev && prev.focus) prev.focus();
  }
  function openDialog(slot, sid, tab) {
    closeMenu();
    if (dlg) closeDialog();
    const S = slots[slot];
    if (!S) return;
    const d = { slot, sid: S.recs[sid] ? sid : S.activeSid, tab: tab || 'saver', prevFocus: document.activeElement, body: null, tabs: {}, back: null };
    const title = h('h2', { class: 'st-title', text: tr('Oturum ayarları · ') + SLOT_NAME[slot] + tr(' pencere') });
    const bar = h('div', { class: 'st-dtabs', role: 'tablist' });
    const defs = [['saver', tr('Token tasarrufu')], ['roles', tr('Roller')], ['skills', tr('Beceriler (Skill)')], ['window', tr('Pencere')]];
    for (const [key, label] of defs) {
      const b = h('button', { type: 'button', class: 'st-dtab', role: 'tab', text: label, on: { click: () => { d.tab = key; paintDialog(d); } } });
      d.tabs[key] = b;
      bar.appendChild(b);
    }
    d.body = h('div', { class: 'st-dbody', role: 'tabpanel' });
    const x = h('button', { type: 'button', class: 'st-dx', 'aria-label': tr('Kapat'), title: tr('Kapat'), text: '×', on: { click: closeDialog } });
    const box = h('div', { class: 'st-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('Oturum ayarları') }, [h('div', { class: 'st-dhead' }, [title, x]), bar, d.body]);
    d.back = h('div', { class: 'st-back' }, [box]);
    d.back.addEventListener('pointerdown', (e) => { if (e.target === d.back) closeDialog(); });
    d.onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeDialog(); } };
    document.addEventListener('keydown', d.onKey, true);
    document.body.appendChild(d.back);
    dlg = d;
    paintDialog(d);
    d.tabs[d.tab].focus();
  }
  function paintDialog(d) {
    for (const k of Object.keys(d.tabs)) {
      d.tabs[k].setAttribute('aria-selected', k === d.tab ? 'true' : 'false');
      d.tabs[k].classList.toggle('st-on', k === d.tab);
    }
    clear(d.body);
    if (d.tab === 'saver') paintSaver(d);
    else if (d.tab === 'roles') paintRoles(d);
    else if (d.tab === 'skills') { if (g.DCSkillUI) g.DCSkillUI.build(d.body); else d.body.appendChild(h('p', { class: 'pt-empty', text: tr('Beceriler arayüzü yüklenemedi.') })); }
    else paintWindow(d);
  }

  function field(label, input, note) {
    return h('label', { class: 'pt-field' }, [h('span', { text: label }), input, note ? h('span', { class: 'pt-cost', text: note }) : null]);
  }
  function numInput(value, min, max, onChange) {
    const i = h('input', { type: 'number', class: 'pt-in st-num', min, max, value: String(value) });
    i.addEventListener('change', () => onChange(Number(i.value)));
    return i;
  }
  function card(title, desc, kids) {
    return h('section', { class: 'st-card' }, [h('h3', { class: 'pt-h', text: title }), desc ? h('p', { class: 'pt-cost', text: desc }) : null, ...kids]);
  }
  function toggle(text, checked, onChange, disabled) {
    const c = h('input', { type: 'checkbox', checked: !!checked, disabled: !!disabled });
    c.addEventListener('change', () => onChange(c.checked));
    return h('label', { class: 'pt-switch' }, [c, h('span', { text })]);
  }

  function paintSaver(d) {
    const S = slots[d.slot];
    const sd = state.slots[d.slot];
    const tab = sd.tabs.find((t) => t.id === d.sid) || sd.tabs[0];
    if (!tab) return;
    const rec = S.recs[tab.id];
    const set = (patch) => {
      const cur = SU.sanitizeSaver(tab.saver);
      const merged = SU.sanitizeSaver({ ...cur, ...patch, autoClear: { ...cur.autoClear, ...(patch.autoClear || {}) }, autoNew: { ...cur.autoNew, ...(patch.autoNew || {}) } });
      commit(SU.updateTab(state, d.slot, tab.id, { saver: merged }));
      flush(); // ayar hemen ana sürece gitsin: ardından gelen mesaj yeni ayarla işlenir
      paintDialog(d);
    };
    const sel = h('select', { class: 'pt-tpl', 'aria-label': tr('Ayarı değiştirilecek oturum') });
    for (const t of sd.tabs) sel.appendChild(h('option', { value: t.id, text: t.name + ' (' + (PROV_NAME[(S.recs[t.id] || {}).provider] || '?') + ')' }));
    sel.value = tab.id;
    sel.addEventListener('change', () => { d.sid = sel.value; paintDialog(d); });
    const sv = SU.sanitizeSaver(tab.saver);
    const usage = h('p', { class: 'pt-cost', role: 'status', text: tr('Bağlam kullanımı okunuyor…') });
    if (api()) api().usage(d.slot, tab.id).then((u) => { usage.textContent = tr('Bu konuşmada tahmini bağlam: ≈ ') + (u.tokens || 0).toLocaleString(DCI18n.locale()) + tr(' token, ') + (u.turns || 0) + tr(' tur (tahmindir; metin uzunluğundan hesaplanır).'); }).catch(() => { usage.textContent = ''; });
    const roles = state.roles;
    const roleSel = h('select', { class: 'pt-tpl', 'aria-label': tr('Oturumun rolü') }, [h('option', { value: '', text: tr('(rol yok)') }), ...roles.map((r) => h('option', { value: r.id, text: r.label }))]);
    roleSel.value = roles.some((r) => r.id === sv.role) ? sv.role : '';
    roleSel.addEventListener('change', () => set({ role: roleSel.value }));
    const curRole = roles.find((r) => r.id === sv.role);
    const supported = SU.PARALLEL_SUPPORT[(rec || S.p0).provider] === true;

    d.body.appendChild(h('p', { class: 'pt-cost', text: tr('Bu ayarlar oturum başınadır; seçtiğin oturuma uygulanır. Sekmeye ya da ajan paneline sağ tıklayarak da buraya gelebilirsin.') }));
    d.body.appendChild(field(tr('Oturum'), sel));
    d.body.appendChild(usage);
    d.body.appendChild(card(tr('1 · Otomatik context temizleme'), tr('Eşik aşılınca ajanın bağlamı sıfırlanır ve kısa bir özet bir sonraki mesaja eklenir. Ekrandaki yazışma kalır. Model çağrısı yapılmaz.'), [
      toggle(tr('Açık'), sv.autoClear.on, (v) => set({ autoClear: { on: v } })),
      h('div', { class: 'st-row' }, [
        field(tr('Token sınırı (tahmini)'), numInput(sv.autoClear.maxTokens, 2000, 2000000, (n) => set({ autoClear: { maxTokens: n } }))),
        field(tr('Tur sınırı (0 = kapalı)'), numInput(sv.autoClear.maxTurns, 0, 500, (n) => set({ autoClear: { maxTurns: n } }))),
      ]),
    ]));
    d.body.appendChild(card(tr('2 · Çok uzayınca otomatik yeni sohbet'), tr('Varsayılan kapalı. Eşik aşılınca ekran da temizlenir, özet yeni sohbete taşınır.'), [
      toggle(tr('Açık'), sv.autoNew.on, (v) => set({ autoNew: { on: v } })),
      field(tr('Token eşiği (tahmini)'), numInput(sv.autoNew.maxTokens, 5000, 4000000, (n) => set({ autoNew: { maxTokens: n } }))),
    ]));
    d.body.appendChild(card(tr('3 · Her işi ajan tek tek yapsın, paralel çalışsın'), tr('Ajana, bağımsız alt işleri alt ajanlara paralel vermesini söyleyen bir yönerge ekler. Yalnızca alt ajanı destekleyen CLI\'larda etkilidir (şu an Claude).'), [
      toggle(tr('Paralel alt ajan yönergesi'), sv.parallel, (v) => set({ parallel: v }), !supported),
      !supported ? h('p', { class: 'pt-cost', text: tr('Bu oturumun sağlayıcısı (') + (PROV_NAME[(rec || S.p0).provider] || '?') + tr(') alt ajan paralelliğini desteklemiyor; yönerge eklenmez.') }) : null,
    ]));
    d.body.appendChild(card(tr('3b · Plan modu'), tr('Açıkken ajan önce plan üretir; sen onaylayınca uygular. ') + planSupportText((rec || S.p0).provider), [
      toggle(tr('Plan modu'), sv.plan, (v) => set({ plan: v })),
    ]));
    {
      const prov = (rec || S.p0).provider;
      const levels = SU.PERM_LEVELS[prov] || ['default'];
      const defLevel = SU.sanitizeDefaults(state.defaults).perm[prov];
      const psel = h('select', { class: 'pt-tpl', 'aria-label': tr('İzin düzeyi') });
      psel.appendChild(h('option', { value: '', text: tr('Ayarlar varsayılanı (') + permName(prov, defLevel) + ')' }));
      for (const lv of levels) psel.appendChild(h('option', { value: lv, text: SU.PERM_LABELS[lv] }));
      psel.value = SU.sanitizeSaver(tab.saver).perm && levels.includes(SU.sanitizeSaver(tab.saver).perm) ? SU.sanitizeSaver(tab.saver).perm : '';
      psel.addEventListener('change', () => {
        const v = psel.value;
        if (v === 'full') confirmBox(tr('Tam yetki verilsin mi?'), FULL_WARN, tr('Tam yetki ver'), () => set({ perm: 'full' }));
        else set({ perm: v });
        psel.value = SU.sanitizeSaver(tab.saver).perm || '';
      });
      const eff = effPermOf(d.slot, tab.id);
      const hint = prov === 'claude' ? tr('Claude: Düzenleme = --permission-mode acceptEdits, Tam = bypassPermissions.')
        : prov === 'gpt' ? tr('Codex: Salt okunur = read-only, Varsayılan = workspace-write (yalnızca seçili klasör), Tam = danger-full-access.')
          : tr('Gemini (agy): Düzenleme = --mode accept-edits, Tam = --mode auto.');
      d.body.appendChild(card(tr('3c · İzin düzeyi (bu oturum)'), tr('Ajanın ne yapabileceğini bu oturum için ayarla. Plan modu açıksa plan kazanır. ') + hint, [
        field(tr('Düzey'), psel, tr('Etkin: ') + permName(prov, eff)),
        eff === 'full' ? h('p', { class: 'pt-cost', role: 'alert', text: '🔓 ' + FULL_WARN }) : null,
        h('p', { class: 'pt-cost', text: tr('Değişiklik bir sonraki mesajla geçerli olur; sürmekte olan yanıtı değiştirmez.') }),
      ]));
    }
    d.body.appendChild(card(tr('4 · Ajan görevlendirme (rol)'), tr('Rol, ajanın konuşmanın başında okuyacağı kısa bir yönergedir. Rolleri "Roller" sekmesinden değiştirebilirsin.'), [
      field(tr('Rol'), roleSel, curRole ? curRole.hint : ''),
      curRole && curRole.suggest && curRole.suggest.provider ? h('button', { type: 'button', class: 'btn sm', text: tr('Önerilen sağlayıcı ve modeli bu oturuma uygula'), on: { click: () => applySuggest(S, tab.id, curRole.suggest, d) } }) : null,
    ]));
    d.body.appendChild(h('p', { class: 'pt-cost', text: tr('Not: Rol ve paralel yönergesi bir sonraki mesajla gider; sürmekte olan bir yanıtı değiştirmez.') }));
  }

  function applySuggest(S, sid, sug, d) {
    activate(S, sid);
    const el = S.p0.el;
    if (sug.provider && sug.provider !== S.handle.provider) {
      el.provSel.value = sug.provider;
      el.provSel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (sug.model) {
      const b = el.models.querySelector('button[data-v="' + sug.model.replace(/"/g, '') + '"]');
      const s = el.models.querySelector('select.model-sel');
      if (b) b.click();
      else if (s && Array.from(s.options).some((o) => o.value === sug.model)) { s.value = sug.model; s.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    scheduleSave();
    paintDialog(d);
  }

  function paintRoles(d) {
    let roles = state.roles.map((r) => ({ ...r, suggest: { ...r.suggest } }));
    const save = () => { state = SU.setRoles(state, roles); flush(); };
    d.body.appendChild(h('p', { class: 'pt-cost', text: tr('Roller sabit değildir: adı, yönergeyi ve önerilen sağlayıcı/modeli değiştir, sil ya da yenisini ekle. Başlangıç dağılımı: gözden geçirme ve test → Neon (Gemini), son kullanıcı → Opus, iş dağıtan → Haiku, kod yazan → Astra (GPT).') }));
    const list = h('div', { class: 'st-roles' });
    const draw = () => {
      clear(list);
      roles.forEach((r, i) => {
        const label = h('input', { type: 'text', class: 'pt-in', maxlength: SU.LIMITS.roleLabel, value: r.label, 'aria-label': tr('Rol adı') });
        label.addEventListener('change', () => { r.label = label.value.trim() || r.label; save(); });
        const dir = h('textarea', { class: 'pt-text st-dir', rows: 3, maxlength: SU.LIMITS.roleText, 'aria-label': r.label + tr(' yönergesi') });
        dir.value = r.directive;
        dir.addEventListener('change', () => { r.directive = dir.value; save(); });
        const prov = h('select', { class: 'pt-tpl', 'aria-label': tr('Önerilen sağlayıcı') }, [h('option', { value: '', text: tr('(öneri yok)') }), ...SU.PROVIDERS.map((p) => h('option', { value: p, text: PROV_NAME[p] }))]);
        prov.value = r.suggest.provider || '';
        prov.addEventListener('change', () => { r.suggest.provider = prov.value; save(); });
        const model = h('input', { type: 'text', class: 'pt-in', maxlength: SU.LIMITS.model, value: r.suggest.model || '', placeholder: tr('model (örn. opus)'), 'aria-label': tr('Önerilen model') });
        model.addEventListener('change', () => { r.suggest.model = model.value.trim(); save(); });
        const del = h('button', { type: 'button', class: 'btn sm ghost', text: tr('Sil'), on: { click: () => { roles.splice(i, 1); save(); draw(); } } });
        list.appendChild(h('div', { class: 'st-card' }, [label, dir, h('div', { class: 'st-row' }, [prov, model, del])]));
      });
    };
    draw();
    d.body.appendChild(list);
    d.body.appendChild(h('div', { class: 'st-row' }, [
      h('button', { type: 'button', class: 'btn sm', text: tr('Rol ekle'), on: { click: () => {
        if (roles.length >= SU.LIMITS.roles) return;
        roles.push({ id: 'r' + Date.now().toString(36).slice(-6), label: tr('Yeni rol'), hint: '', directive: '', suggest: { provider: '', model: '' } });
        save(); draw();
      } } }),
      h('button', { type: 'button', class: 'btn sm ghost', text: tr('Başlangıç rollerine dön'), on: { click: () => { roles = SU.sanitizeRoles(null); save(); draw(); } } }),
    ]));
  }

  // Oturumları açık tut: iki yuva için tek ayar (Ayarlar'da ve oturum penceresinde aynı anahtar).
  const KEEP_TEXT = tr('Açıkken: program ya da bilgisayar kapansa bile elle kapatmadığın oturumlar yazışmalarıyla geri gelir ve ajan aynı konuşmadan devam eder. Kapalıyken: program kapanınca bütün oturumlar kapanır. Yazışmalar yalnız bu bilgisayarda durur; oturumu kapatınca silinir.');
  function keepToggle(after) {
    return toggle(tr('Oturumları açık tut'), state.keep !== false, (v) => { commit(SU.setKeep(state, v)); flush(); if (after) after(); });
  }
  function paintWindow(d) {
    const S = slots[d.slot];
    d.body.appendChild(card(tr('Program kapanınca'), KEEP_TEXT, [keepToggle(() => paintDialog(d))]));
    d.body.appendChild(card(tr('Şimdi'), '', [
      h('div', { class: 'st-row' }, [
        h('button', { type: 'button', class: 'btn sm', text: tr('Tüm oturumları kapat'), on: { click: async () => { await closeAll(S); paintDialog(d); } } }),
        h('button', { type: 'button', class: 'btn sm', text: tr('Yeni grup…'), on: { click: () => askText(tr('Grup adı'), '', SU.LIMITS.name, (v) => { const r = SU.addGroup(state, d.slot, v); if (r.group) commit(r.state); }) } }),
      ]),
    ]));
  }

  // ---------- renderer kancaları ----------
  function attach(p0, hooks) {
    const slot = p0.id;
    const S = { slot, p0, hooks, recs: {}, views: {}, activeSid: '', handle: null, bar: null, strip: null };
    slots[slot] = S;
    // Geçici ilk oturum: ana süreçten kayıtlı durum gelene kadar. Kimliği 's0' (gerçek kimlik gelince değişir).
    p0.sid = 's0';
    p0.draft = '';
    S.recs.s0 = p0;
    S.activeSid = 's0';
    S.handle = makeView(S, () => S.recs[S.activeSid], false);
    state.slots[slot].tabs = [{ id: 's0', name: tr('Oturum 1'), group: '', provider: p0.provider, model: p0.model || '', effort: p0.effort || '', cwd: p0.cwd || '', saver: SU.defaultSaver() }];
    state.slots[slot].active = 's0';
    buildBar(S);
    renderBar(S);
    if (slots.left && slots.right) setTimeout(init, 0); // iki yuva da bağlandıktan sonra kayıtlı durum yüklenir
    return S.handle;
  }

  // Kayıtlı durum geldiğinde: ilk sekme p0'a bağlanır, kalanlar için kayıt açılır.
  function restore(saved, logs) {
    let next = SU.sanitize(saved);
    const logOf = (slot, sid) => (logs && Array.isArray(logs[slot + '#' + sid]) ? logs[slot + '#' + sid] : null);
    for (const slot of Object.keys(slots)) {
      const S = slots[slot];
      const first = S.recs.s0;
      delete S.recs.s0;
      if (!next.slots[slot].tabs.length) {
        next = SU.addTab(next, slot, { provider: first.provider, model: first.model, effort: first.effort, cwd: first.cwd, name: tr('Oturum 1') }).state;
      }
      const tabs = next.slots[slot].tabs;
      first.sid = tabs[0].id;
      S.recs[first.sid] = first;
      S.activeSid = first.sid;
      // Kayıtlı sağlayıcı/model/efor/klasör ilk oturuma uygulanır (geçerliyse).
      applyTabToRec(S, first, tabs[0]);
      first.log = logOf(slot, first.sid);
      first.draft = tabs[0].draft || '';
      for (const t of tabs.slice(1)) { const r = makeRec(S, t); applyTabToRec(S, r, t); r.log = logOf(slot, t.id); }
      const wantActive = next.slots[slot].active && S.recs[next.slots[slot].active] ? next.slots[slot].active : first.sid;
      S.activeSid = first.sid;
      state = next;
      if (first.draft && !S.p0.el.input.value) S.p0.el.input.value = first.draft; // sekme değişirse buradan geri alınır
      if (wantActive !== first.sid) activate(S, wantActive);
      else {
        if (hydrate(S, first)) { S.p0.el.panel.classList.add('has-msgs'); first.el.msgs.scrollTop = first.el.msgs.scrollHeight; }
        S.hooks.syncPanelLabels(S.handle); S.hooks.renderControls(S.handle); S.hooks.renderCwd(S.handle); }
    }
    state = next;
    renderAll();
  }
  function applyTabToRec(S, rec, t) {
    if (t.provider && SU.PROVIDERS.includes(t.provider)) {
      const c = S.hooks.validChoice(t.provider, t.model, t.effort);
      rec.provider = t.provider; rec.label = S.hooks.provLabel(t.provider); rec.model = c.model; rec.effort = c.effort;
    }
    if (typeof t.cwd === 'string') rec.cwd = t.cwd;
    if (rec === S.p0 || S.activeSid === rec.sid) S.p0.el.panel.dataset.provider = rec.provider;
  }

  // Ana süreçten otomatik eylem: 'clear' bağlam temizlendi; 'new' ekran da temizlenir.
  function onAuto(ev) {
    const S = slots[ev && ev.slot];
    const rec = S && S.recs[ev.sid];
    if (!rec) return;
    const view = viewFor(S, ev.sid);
    const note = h('div', { class: 'prov-divider', role: 'separator', text: ev.kind === 'new'
      ? tr('— uzun sohbet: yeni sohbet başladı, kısa özet taşınacak —')
      : tr('— bağlam otomatik temizlendi (kısa özet bir sonraki mesaja eklenecek) —') });
    if (ev.kind === 'new' && !rec.busy) {
      S.hooks.disposeBig(rec);
      clear(rec.el.msgs);
      rec.turn = null;
      if (rec.sid === S.activeSid) { S.hooks.mountEmpty(view); }
      else rec.el.msgs.appendChild(h('div', { class: 'empty' }, [h('p', { text: tr('Bir şey yaz…') })]));
    }
    rec.el.msgs.appendChild(note);
    if (ev.kind === 'new') { /* özet ana süreçte tutulur */ }
  }

  function forEvent(handle, ev) {
    const S = slots[ev && ev.panel];
    if (!S) return handle;
    const sid = typeof ev.sid === 'string' ? ev.sid : '';
    if (!sid) return S.handle;
    if (!S.recs[sid]) return null; // kapatılmış oturumun geç gelen olayı
    if (S.recs[sid].log) hydrate(S, S.recs[sid]);
    return viewFor(S, sid);
  }
  function anyBusy() {
    return Object.keys(slots).some((s) => Object.keys(slots[s].recs).some((sid) => slots[s].recs[sid].busy));
  }
  function onActivity() {
    trackPlan();
    renderAll(); // sekmelerdeki "çalışıyor" noktaları yenilenir
  }
  function openSaver(slot) { openDialog(slot, slots[slot] ? slots[slot].activeSid : '', 'saver'); }
  function openSkills(slot) { openDialog(slot, slots[slot] ? slots[slot].activeSid : '', 'skills'); }

  // ---------- Ayarlar penceresi: yeni oturumların varsayılan izin düzeyi ----------
  let setRoot = null;
  function paintSettings() {
    if (!setRoot) return;
    clear(setRoot);
    const defs = SU.sanitizeDefaults(state.defaults);
    setRoot.appendChild(h('summary', { text: tr('Oturum izinleri (varsayılan)') }));
    setRoot.appendChild(h('p', { class: 'pt-cost', text: tr('Oturum kendi izin düzeyini seçmediyse buradaki değer geçerlidir. Her oturumun kendi ayarı (sekmeye sağ tık > Token tasarrufu ayarları) bunu ezer. Başlangıçta hepsi Varsayılan: CLI\'nın şimdiki davranışı.') }));
    for (const p of ['claude', 'gemini', 'gpt']) {
      const sel = h('select', { class: 'pt-tpl', 'aria-label': PROV_NAME[p] + tr(' varsayılan izin düzeyi') });
      for (const lv of SU.PERM_LEVELS[p]) sel.appendChild(h('option', { value: lv, text: SU.PERM_LABELS[lv] }));
      sel.value = defs.perm[p];
      sel.addEventListener('change', () => {
        const v = sel.value;
        const apply = () => { commit({ ...state, defaults: SU.sanitizeDefaults({ perm: { ...defs.perm, [p]: v } }) }); flush(); paintSettings(); };
        if (v === 'full') confirmBox(PROV_NAME[p] + tr(' için varsayılan: tam yetki?'), FULL_WARN + tr(' Bu, ayarını değiştirmemiş tüm ') + PROV_NAME[p] + tr(' oturumlarını etkiler.'), tr('Tam yetki ver'), apply);
        else apply();
        sel.value = defs.perm[p];
      });
      setRoot.appendChild(h('label', { class: 'pt-field' }, [h('span', { text: PROV_NAME[p] }), sel]));
    }
  }
  let keepRoot = null;
  function paintKeep() {
    if (!keepRoot) return;
    clear(keepRoot);
    keepRoot.appendChild(h('strong', { text: tr('Oturumlar') }));
    keepRoot.appendChild(keepToggle(null));
    keepRoot.appendChild(h('p', { class: 'pt-cost', text: KEEP_TEXT }));
  }
  function ensureSettings() {
    const modal = document.getElementById('settingsModal');
    if (!modal) return;
    const host = modal.querySelector('.settings-panel') || modal;
    if (setRoot && setRoot.isConnected && host.contains(setRoot)) return;
    setRoot = h('details', { class: 'st-setperm', open: true });
    keepRoot = h('section', { class: 'st-setkeep', 'aria-label': tr('Oturumlar') });
    host.appendChild(keepRoot);
    host.appendChild(setRoot);
    paintKeep();
    paintSettings();
  }
  function initSettings() {
    ensureSettings();
    const modal = document.getElementById('settingsModal');
    if (modal) new MutationObserver(() => { if (!modal.hidden) { ensureSettings(); paintKeep(); } }).observe(modal, { attributes: true, attributeFilter: ['hidden'], childList: true });
  }

  function init() {
    initSettings();
    const a = api();
    if (!a) { ready = true; return; }
    a.get().then((res) => {
      if (res && res.state) restore(res.state, res.logs);
      ready = true;
      lastSnap = JSON.stringify(state);
      flush();
    }).catch(() => { ready = true; });
    a.onAuto(onAuto);
    setInterval(() => {
      if (!ready) return;
      snapshot();
      const now = JSON.stringify(state);
      if (now !== lastSnap) scheduleSave();
    }, 3000);
    g.addEventListener('beforeunload', () => { if (ready && api()) { snapshot(); api().save(state); } });
    g.addEventListener('blur', () => { if (ready) flush(); });
  }

  // ---------- Bildirimler için: oturuma git, oturuma yaz, oturumun adı ----------
  const recOf = (slot, sid) => { const S = slots[slot]; return S && S.recs[sid] ? S : null; };
  function focusSession(slot, sid) {
    const S = sid ? recOf(slot, sid) : slots[slot];
    if (!S) return false;
    if (sid) activate(S, sid);
    S.p0.el.input.focus();
    return true;
  }
  // Oturum kapalıysa ya da meşgulse göndermez; nedeni döner.
  async function sendToSession(slot, sid, text, permOnce) {
    const S = sid ? recOf(slot, sid) : slots[slot];
    if (!S || !S.hooks.send) return { ok: false, error: tr('Bu oturum kapatılmış; cevap gönderilemedi.') };
    if (sid && S.recs[sid].log) hydrate(S, S.recs[sid]);
    const p = sid ? viewFor(S, sid) : S.handle;
    if (p.busy) return { ok: false, error: tr('Oturum şu an çalışıyor; bitince tekrar dene.') };
    return (await S.hooks.send(p, text, permOnce)) ? { ok: true } : { ok: false, error: tr('Gönderilemedi; ayrıntı oturumun içinde.') };
  }
  // Yetki bildirimi: izni verir ve işi sürdürür. keep: oturumun izin ayarına yazılır; değilse yalnız bu mesajda geçerlidir.
  async function grantPerm(slot, sid, provider, level, keep, text) {
    const S = recOf(slot, sid);
    if (!S) return { ok: false, error: tr('Bu oturum kapatılmış.') };
    if (S.recs[sid].provider !== provider) return { ok: false, error: tr('Bu oturumun ajanı değişmiş; izin verilmedi.') };
    if (!SU.permOk(provider, level)) return { ok: false, error: tr('Geçersiz izin.') };
    if (S.recs[sid].busy) return { ok: false, error: tr('Oturum şu an çalışıyor; bitince tekrar dene.') };
    if (keep) patchSaver(slot, sid, { perm: level });
    return sendToSession(slot, sid, text, level);
  }
  function sessionName(slot, sid) { const t = recOf(slot, sid) && tabOfSid(slot, sid); return (t && t.name) || ''; }

  const pub = { focusSession, sendToSession, grantPerm, sessionName, attach, forEvent, anyBusy, onActivity, openSaver, openSkills, saverItems, init, _state: () => state };
  g.DCSessionTabs = pub;
})(window);
