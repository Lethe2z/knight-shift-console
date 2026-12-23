'use strict';
// Ayarlar penceresi (modal) ve İkinci Beyin ayarları.
// Tüm DOM createElement/textContent ile kurulur; innerHTML kullanılmaz.
// Bağımlılıklar: brain-utils.js (window.DCBeyin) ve preload köprüsü (window.dc.beyin).
(function () {
  const lib = window.DCBeyin;

  const KEY = Object.freeze({ enabled: 'dc.beyin.enabled', mode: 'dc.beyin.mode', dir: 'dc.beyin.dir' });
  // Sol/sağ yuvanın son çalışma klasörleri (renderer.js JSON olarak yazar).
  const LEFT_KEY = 'dc.left.cwd';
  const RIGHT_KEY = 'dc.right.cwd';
  const PREVIEW_MAX = 4000;
  const HIDE_DELAY_MS = 220;
  const WRITABLE = new Set(['create', 'append', 'update']);
  const ACTION_LABEL = Object.freeze({
    create: tr('oluşturulacak'),
    append: tr('sonuna eklenecek'),
    update: tr('güncellenecek'),
    skip: 'atlanacak',
    conflict: tr('çakışma'),
  });

  // Uygulama durumu. installed: yazılacak ya da çakışan dosya yok.
  const state = {
    enabled: false,
    mode: 'ekonomik',
    dir: '',
    installed: false,
    writable: 0,
    conflicts: 0,
    statusErr: '',
    plan: null,
  };
  // DOM referansları; buildDom doldurur.
  const ui = {};
  let hideTimer = 0;
  let downOnBackdrop = false;

  // Küçük DOM yardımcısı. Özel anahtarlar: text, class, on (olay dinleyicileri).
  // Boolean değerler özellik olarak (hidden, checked, disabled), diğerleri öznitelik olarak atanır.
  function h(tag, attrs, kids) {
    const node = document.createElement(tag);
    const a = attrs || {};
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k === 'on') {
        for (const ev of Object.keys(v)) node.addEventListener(ev, v[ev]);
      } else if (typeof v === 'boolean') node[k] = v;
      else node.setAttribute(k, v);
    }
    for (const c of kids || []) if (c) node.appendChild(c);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function beyinApi() {
    return window.dc && window.dc.beyin ? window.dc.beyin : null;
  }

  // Hata fırlatan çağrıyı {ok:false,error} biçimine çevirir.
  async function safeCall(fn) {
    try {
      return await fn();
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* yoksay */
    }
  }

  function loadStored() {
    state.enabled = readJson(KEY.enabled, false) === true;
    state.mode = lib.parseMode(readJson(KEY.mode, 'ekonomik'));
    const d = readJson(KEY.dir, '');
    state.dir = typeof d === 'string' ? d : '';
  }

  function saveStored() {
    writeJson(KEY.enabled, state.enabled);
    writeJson(KEY.mode, state.mode);
    writeJson(KEY.dir, state.dir);
  }

  function showMsg(text) {
    ui.msg.textContent = text || '';
    ui.msg.hidden = !text;
  }

  function truncate(s) {
    return s.length > PREVIEW_MAX ? s.slice(0, PREVIEW_MAX) + '…' : s;
  }

  // Sol/sağ yuvanın kayıtlı klasörleri; kendiliğinden seçilmez, yalnız önerilir.
  function candidates() {
    const out = [];
    const l = readJson(LEFT_KEY, '');
    const r = readJson(RIGHT_KEY, '');
    if (typeof l === 'string' && l) out.push({ label: tr('Sol yuvanın klasörünü kullan'), path: l });
    if (typeof r === 'string' && r && r !== l) out.push({ label: tr('Sağ yuvanın klasörünü kullan'), path: r });
    return out;
  }

  // Plandan kurulum durumunu çıkarır. Hiçbir şey yazmaz.
  function setSummary(plan) {
    const list = Array.isArray(plan) ? plan : [];
    state.writable = list.filter((x) => WRITABLE.has(x.action)).length;
    state.conflicts = list.filter((x) => x.action === 'conflict').length;
    state.installed = state.writable === 0 && state.conflicts === 0;
  }

  // Klasördeki kurulum durumunu yeniler (yalnız plan; yazma yok).
  async function refreshPlan() {
    state.statusErr = '';
    state.installed = false;
    state.writable = 0;
    state.conflicts = 0;
    if (!state.dir) {
      renderStatus();
      return;
    }
    const api = beyinApi();
    if (!api) {
      state.statusErr = tr('Beyin köprüsü yüklenemedi.');
      renderStatus();
      return;
    }
    const r = await safeCall(() => api.plan(state.dir));
    if (!r || !r.ok) {
      state.statusErr = tr('Durum okunamadı: ') + ((r && r.error) || tr('bilinmeyen hata'));
      renderStatus();
      return;
    }
    setSummary(r.plan);
    renderStatus();
  }

  function renderStatus() {
    let text;
    if (state.statusErr) text = state.statusErr;
    else if (!state.dir) text = tr('Klasör seçilmedi.');
    else if (state.conflicts > 0) text = tr('Kurulu değil: çakışma var. Dosyalar değiştirilmedi; elle düzeltin.');
    else if (state.installed) text = tr('Kurulu.');
    else text = tr('Kurulu değil: ') + state.writable + tr(' dosya yazılacak.');
    ui.status.textContent = text;
    // Balondaki "Kur" yalnız kurulu değilken görünür.
    ui.kurBtn.hidden = state.installed;
  }

  function renderSwitch() {
    ui.sw.setAttribute('aria-checked', state.enabled ? 'true' : 'false');
    ui.sw.classList.toggle('on', state.enabled);
  }

  function renderDir() {
    ui.dirText.textContent = state.dir || tr('seçilmedi');
  }

  function renderSuggest() {
    clear(ui.suggest);
    const cands = state.dir ? [] : candidates();
    ui.suggest.hidden = cands.length === 0;
    if (!cands.length) return;
    ui.suggest.appendChild(h('span', { class: 'beyin-suggest-t', text: tr('Kayıtlı bir çalışma klasörü bulundu.') }));
    for (const c of cands) {
      ui.suggest.appendChild(
        h('div', { class: 'beyin-suggest-row' }, [
          h('span', { class: 'beyin-path', text: c.path }),
          h('button', { type: 'button', class: 'btn sm', text: c.label, on: { click: () => chooseDir(c.path) } }),
        ]),
      );
    }
  }

  function renderModes() {
    for (const r of ui.modeRadios) r.input.checked = r.value === state.mode;
    const info = lib.MODE_INFO[state.mode];
    ui.modeTokens.textContent = tr('Token etkisi: ') + info.tokens;
  }

  function renderAll() {
    renderSwitch();
    renderDir();
    renderSuggest();
    renderModes();
    renderStatus();
  }

  // Yazılacak öğelerden yalnız işaretli olanlar.
  function checkedPaths() {
    return Array.from(ui.planList.querySelectorAll('input[type="checkbox"]'))
      .filter((c) => c.checked)
      .map((c) => c.getAttribute('data-path'));
  }

  function updateApply() {
    ui.apply.disabled = checkedPaths().length === 0;
  }

  function planItem(item, i) {
    const writable = WRITABLE.has(item.action);
    const rowKids = [];
    if (writable) {
      rowKids.push(
        h('input', { type: 'checkbox', id: 'beyin-chk-' + i, checked: true, 'data-path': item.path, on: { change: updateApply } }),
      );
    }
    rowKids.push(
      h('span', { class: 'beyin-plan-path', text: item.path }),
      h('span', { class: 'beyin-plan-act beyin-act-' + item.action, text: ACTION_LABEL[item.action] || item.action }),
    );
    const row = h(writable ? 'label' : 'div', { class: 'beyin-plan-row' }, rowKids);
    const li = h('li', { class: 'beyin-plan-item' }, [row, h('p', { class: 'beyin-plan-note', text: item.note || '' })]);
    const preview = String(item.preview || '');
    if (preview) {
      li.appendChild(
        h('details', { class: 'beyin-preview' }, [
          h('summary', { text: tr('Önizleme') }),
          h('pre', { class: 'beyin-pre', text: truncate(preview) }),
        ]),
      );
    }
    return li;
  }

  function renderPlan() {
    clear(ui.planList);
    const plan = state.plan || [];
    ui.installBox.hidden = !state.plan;
    for (let i = 0; i < plan.length; i++) ui.planList.appendChild(planItem(plan[i], i));
    if (!plan.length) ui.planList.appendChild(h('li', { text: tr('Yazılacak bir şey yok.') }));
    updateApply();
  }

  // Kurulum planını listeler. Hiçbir şey yazmaz; yazma yalnız "Onayla ve yaz" ile olur.
  async function runPlan() {
    ui.result.textContent = '';
    if (!state.dir) {
      showMsg(tr('Önce bir çalışma klasörü seç.'));
      return;
    }
    const api = beyinApi();
    if (!api) {
      showMsg(tr('Beyin köprüsü yüklenemedi.'));
      return;
    }
    const r = await safeCall(() => api.plan(state.dir));
    if (!r || !r.ok) {
      showMsg(tr('Kurulum planı çıkarılamadı: ') + ((r && r.error) || tr('bilinmeyen hata')));
      return;
    }
    showMsg('');
    state.plan = Array.isArray(r.plan) ? r.plan : [];
    setSummary(state.plan);
    renderPlan();
    renderStatus();
    const first = ui.planList.querySelector('input[type="checkbox"]:not(:disabled)');
    (first || ui.planList).focus();
  }

  // Onaylanan öğeleri yazar. Yalnız bu buton yazma yapar.
  async function applyPlan() {
    const paths = checkedPaths();
    if (!paths.length || !state.dir) return;
    const api = beyinApi();
    if (!api) {
      showMsg(tr('Beyin köprüsü yüklenemedi.'));
      return;
    }
    ui.apply.disabled = true;
    const r = await safeCall(() => api.apply(state.dir, paths));
    if (r && r.ok) {
      const written = Array.isArray(r.written) ? r.written : [];
      ui.result.textContent = tr('Yazıldı: ') + (written.length ? written.join(', ') : tr('yazılacak dosya yoktu')) + '.';
      state.plan = null;
      renderPlan();
    } else {
      ui.result.textContent = tr('Yazılamadı: ') + ((r && r.error) || tr('bilinmeyen hata'));
      updateApply();
    }
    await refreshPlan();
  }

  // Ayarı ana sürece gönderir ve kaydeder. Hata olursa anahtarı kapatır.
  async function commit() {
    saveStored();
    renderAll();
    const api = beyinApi();
    if (!api) {
      state.enabled = false;
      saveStored();
      renderAll();
      showMsg(tr('Beyin köprüsü yüklenemedi.'));
      return false;
    }
    const r = await safeCall(() => api.setConfig({ enabled: state.enabled, mode: state.mode, dir: state.dir }));
    if (!r || !r.ok) {
      state.enabled = false;
      saveStored();
      renderAll();
      showMsg(tr('Ayar kaydedilemedi: ') + ((r && r.error) || tr('bilinmeyen hata')));
      return false;
    }
    return true;
  }

  // Anahtar: açmak için klasör seçili ve kurulu olmalı.
  async function onSwitch() {
    if (state.enabled) {
      state.enabled = false;
      showMsg('');
      await commit();
      return;
    }
    if (!state.dir) {
      showMsg(tr('Önce bir çalışma klasörü seç.'));
      return;
    }
    await refreshPlan();
    if (!state.installed) {
      showMsg(tr('Önce kur: bu klasörde İkinci Beyin kurulu değil.'));
      await runPlan();
      return;
    }
    state.enabled = true;
    showMsg('');
    await commit();
  }

  async function onModeChange(m) {
    if (state.mode === m) return;
    state.mode = m;
    showMsg('');
    await commit();
  }

  // Klasör seçildiğinde (dosya diyaloğu ya da öneri) durumu yenileyip ayarı kaydeder.
  async function chooseDir(p) {
    state.dir = p;
    state.plan = null;
    renderPlan();
    await refreshPlan();
    if (state.enabled && !state.installed) {
      state.enabled = false;
      showMsg(tr('Bu klasör kurulu değil; anahtar kapatıldı. Önce kur.'));
    } else {
      showMsg('');
    }
    await commit();
  }

  async function onPick() {
    const api = beyinApi();
    if (!api) {
      showMsg(tr('Beyin köprüsü yüklenemedi.'));
      return;
    }
    const r = await safeCall(() => api.pickDir());
    if (typeof r === 'string' && r) await chooseDir(r);
    else if (r && r.ok === false) showMsg(tr('Klasör seçilemedi: ') + (r.error || tr('bilinmeyen hata')));
  }

  // Balon: fare, odak ya da tıklamayla açılır; kısa gecikmeyle kapanır.
  function showBalloon() {
    clearTimeout(hideTimer);
    ui.balloon.hidden = false;
    ui.help.setAttribute('aria-expanded', 'true');
  }

  function hideBalloon() {
    clearTimeout(hideTimer);
    ui.balloon.hidden = true;
    ui.help.setAttribute('aria-expanded', 'false');
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!ui.wrap.matches(':focus-within')) hideBalloon();
    }, HIDE_DELAY_MS);
  }

  async function onBalloonKur() {
    hideBalloon();
    if (!state.dir) {
      ui.help.focus();
      showMsg(tr('Önce bir çalışma klasörü seç.'));
      return;
    }
    await runPlan();
  }

  function infoBlock(title, items) {
    return h('div', { class: 'beyin-info-block' }, [
      h('h4', { text: title }),
      h('ul', {}, items.map((t) => h('li', { text: t }))),
    ]);
  }

  // Modal içeriğini bir kez kurar.
  function buildDom() {
    const modal = ui.modal;
    const help = h('button', {
      type: 'button',
      class: 'btn sm ghost beyin-help-btn',
      text: '?',
      'aria-label': tr('İkinci Beyin nedir'),
      'aria-describedby': 'beyinBalloon',
      'aria-expanded': 'false',
      on: { click: showBalloon },
    });
    const kurBtn = h('button', { type: 'button', class: 'btn sm primary', text: tr('Kur'), on: { click: onBalloonKur } });
    const balloon = h('div', { id: 'beyinBalloon', class: 'beyin-balloon', role: 'tooltip', hidden: true }, [
      h('p', { text: lib.BEYIN_HELP.balloon }),
      kurBtn,
    ]);
    const wrap = h('span', { class: 'beyin-help' }, [help, balloon]);
    wrap.addEventListener('mouseenter', showBalloon);
    wrap.addEventListener('mouseleave', scheduleHide);
    wrap.addEventListener('focusin', showBalloon);
    wrap.addEventListener('focusout', (e) => {
      if (!wrap.contains(e.relatedTarget)) hideBalloon();
    });
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !balloon.hidden) {
        e.stopPropagation();
        hideBalloon();
        help.focus();
      }
    });

    const sw = h('button', {
      type: 'button',
      id: 'beyinSwitch',
      class: 'beyin-switch',
      role: 'switch',
      'aria-checked': 'false',
      on: { click: onSwitch },
    }, [
      h('span', { class: 'beyin-track', 'aria-hidden': 'true' }, [h('span', { class: 'beyin-knob' })]),
      h('span', { class: 'beyin-switch-t', text: tr('İkinci Beyin') }),
    ]);
    const top = h('div', { class: 'beyin-row beyin-top' }, [sw, wrap]);

    const dirText = h('span', { id: 'beyinDir', class: 'beyin-dir' });
    const pick = h('button', { type: 'button', id: 'beyinPick', class: 'btn sm', text: tr('Seç'), on: { click: onPick } });
    const dirRow = h('div', { class: 'beyin-row' }, [
      h('span', { class: 'beyin-label', text: tr('Çalışma klasörü') }),
      dirText,
      pick,
    ]);
    const suggest = h('div', { id: 'beyinSuggest', class: 'beyin-suggest', hidden: true });

    const modeRadios = lib.MODES.map((m) => {
      const info = lib.MODE_INFO[m];
      const input = h('input', { type: 'radio', name: 'beyin-mode', value: m, on: { change: () => onModeChange(m) } });
      const node = h('label', { class: 'beyin-radio' }, [
        input,
        h('span', { class: 'beyin-radio-t', text: info.label }),
        h('span', { class: 'beyin-radio-s', text: info.summary }),
      ]);
      return { value: m, input, node };
    });
    const modeTokens = h('p', { id: 'beyinModeTokens', class: 'beyin-mode-tokens' });
    const modes = h('fieldset', { class: 'beyin-modes' }, [
      h('legend', { text: tr('Mod') }),
      ...modeRadios.map((r) => r.node),
      modeTokens,
    ]);

    const status = h('p', { id: 'beyinStatus', class: 'beyin-status', 'aria-live': 'polite' });
    const install = h('button', { type: 'button', id: 'beyinInstall', class: 'btn', text: tr('Kur / Güncelle'), on: { click: runPlan } });

    const planList = h('ul', { id: 'beyinPlanList', class: 'beyin-plan', tabindex: '-1' });
    const warn = h('p', {
      class: 'beyin-warn',
      text: tr('Yalnızca bu klasöre yazılır; var olan dosyaların üzerine yazılmaz; senin kendi genel CLAUDE.md dosyana dokunulmaz.'),
    });
    const apply = h('button', { type: 'button', id: 'beyinApply', class: 'btn primary', text: tr('Onayla ve yaz'), on: { click: applyPlan } });
    const installBox = h('div', { id: 'beyinInstallBox', class: 'beyin-install', hidden: true }, [
      planList,
      warn,
      h('div', { class: 'beyin-actions' }, [apply]),
    ]);
    const result = h('p', { id: 'beyinResult', class: 'beyin-result', role: 'status' });
    const msg = h('p', { id: 'beyinMsg', class: 'beyin-msg', role: 'alert', hidden: true });

    const info = h('details', { class: 'beyin-info' }, [
      h('summary', { text: tr('Nasıl kullanılır / mantığı ve token etkisi') }),
      infoBlock(tr('Nasıl kullanılır'), lib.BEYIN_HELP.how),
      infoBlock(tr('Mantığı'), lib.BEYIN_HELP.logic),
      infoBlock(tr('Token etkisi'), lib.BEYIN_HELP.tokens),
    ]);

    const sec = h('section', { class: 'settings-sec', 'aria-labelledby': 'beyinSecTitle' }, [
      h('h3', { id: 'beyinSecTitle', class: 'settings-sec-t', text: tr('İkinci Beyin') }),
      top,
      msg,
      dirRow,
      suggest,
      modes,
      status,
      h('div', { class: 'beyin-row' }, [install]),
      installBox,
      result,
      info,
    ]);

    const close = h('button', {
      type: 'button',
      class: 'btn sm ghost',
      text: '✕',
      'aria-label': tr('Kapat'),
      title: tr('Kapat (Esc)'),
      on: { click: closeModal },
    });
    const head = h('header', { class: 'settings-head' }, [
      h('h2', { id: 'settingsTitle', class: 'settings-title', text: tr('Ayarlar') }),
      close,
    ]);
    const body = h('div', { class: 'settings-body' }, [sec]);
    const foot = h('footer', { class: 'settings-foot' }, [
      h('button', { type: 'button', class: 'btn', text: tr('Kapat'), on: { click: closeModal } }),
    ]);
    clear(modal);
    modal.appendChild(h('div', { class: 'settings-panel' }, [head, body, foot]));

    Object.assign(ui, {
      wrap, help, balloon, kurBtn, sw, dirText, pick, suggest, modeRadios, modeTokens,
      status, install, installBox, planList, apply, result, msg,
    });
  }

  function openModal() {
    if (!ui.modal.hidden) return;
    ui.modal.hidden = false;
    renderAll();
    refreshPlan();
    ui.sw.focus();
  }

  function closeModal() {
    if (ui.modal.hidden) return;
    hideBalloon();
    ui.modal.hidden = true;
    ui.settingsBtn.focus();
  }

  // Odak tuzağı: Tab pencere içinde döner.
  function focusables() {
    return Array.from(
      ui.modal.querySelectorAll('button:not([disabled]), input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'),
    ).filter((el) => el.getClientRects().length > 0);
  }

  function trapTab(e) {
    const list = focusables();
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    const cur = document.activeElement;
    const inside = ui.modal.contains(cur);
    if (e.shiftKey) {
      if (!inside || cur === first) {
        e.preventDefault();
        last.focus();
      }
    } else if (!inside || cur === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function onKeydown(e) {
    if (ui.modal.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
      return;
    }
    if (e.key === 'Tab') trapTab(e);
  }

  // Açılışta kayıtlı ayarı okur, klasör kurulu değilse anahtarı kapatır ve bir kez ana sürece iletir.
  async function init() {
    loadStored();
    buildDom();
    renderAll();
    await refreshPlan();
    state.enabled = state.enabled && !!state.dir && state.installed;
    saveStored();
    renderAll();
    const api = beyinApi();
    if (!api) return;
    const r = await safeCall(() => api.setConfig({ enabled: state.enabled, mode: state.mode, dir: state.dir }));
    if (!r || !r.ok) {
      state.enabled = false;
      saveStored();
      renderAll();
    }
  }

  function setup() {
    if (!lib) {
      console.warn(tr('DCBeyin yüklenemedi; Ayarlar penceresi devre dışı.'));
      return;
    }
    const settingsBtn = document.getElementById('settingsBtn');
    const modal = document.getElementById('settingsModal');
    if (!settingsBtn || !modal) return;
    ui.settingsBtn = settingsBtn;
    ui.modal = modal;
    settingsBtn.addEventListener('click', openModal);
    // Dışarı tıklama: yalnız mousedown ve click ikisi de arka planda olursa kapanır.
    modal.addEventListener('mousedown', (e) => {
      downOnBackdrop = e.target === modal;
    });
    modal.addEventListener('click', (e) => {
      if (downOnBackdrop && e.target === modal) closeModal();
      downOnBackdrop = false;
    });
    document.addEventListener('keydown', onKeydown);
    init().catch((err) => console.error(tr('İkinci Beyin ayarları başlatılamadı:'), err));
  }

  setup();
})();
