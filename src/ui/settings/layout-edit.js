'use strict';
// Animasyon durdurma arayüzü (tarayıcı): yalnızca Ayarlar penceresindeki "Animasyonları durdur" bölümü.
// Ekrana dağılmış göz düğmeleri ve düzen modu kaldırıldı; hepsi tek yerden yönetilir.
// Her katman için genel mod (Olduğu gibi / Durdur / Gizle) ve ayrıca SEKME bazında "Durdur" seçilebilir.
// Durum ve saf kurallar: DCLayout (layout-utils.js); kalıcılık: localStorage 'dc.layout.v1' (eski kayıtlar geçerli).
// Tema değişince (data-theme) ve ana sekme değişince yeniden çözülür. innerHTML kullanılmaz.
// Kendi kendini başlatır: index.html'de layout-utils.js, fx.js, mascots.js, gramophone.js ve settings-ui.js'ten sonra yüklenmeli.
(function (g) {
  'use strict';
  const L = g.DCLayout;
  if (!L) return;
  const doc = document;
  const STYLE_ID = 'dcLayoutStyle';
  const MODE_LABEL = { asis: tr('Olduğu gibi'), pause: tr('Durdur'), hide: tr('Gizle') };

  let state = load();
  let secRoot = null;          // Ayarlar > Animasyonları durdur bölümü
  let secRefs = null;          // { global, theme, themeLbl, selects: Map, tabBoxes: Map }
  let jsQueued = false;

  function load() {
    try {
      return L.sanitize(JSON.parse(localStorage.getItem(L.STORE_KEY) || 'null'));
    } catch (e) {
      return L.defaultState();
    }
  }
  function save() {
    try { localStorage.setItem(L.STORE_KEY, JSON.stringify(state)); } catch (e) { /* depolama yok: bu oturumda geçerli */ }
  }
  const themeId = () => doc.documentElement.dataset.theme || '';
  const activeTab = () => {
    const t = doc.querySelector('.tabs .tab[aria-selected="true"]') || doc.querySelector('.tabs .tab.active');
    return (t && t.dataset && t.dataset.tab) || 'console';
  };
  const currentMap = () => L.resolve(state, themeId(), activeTab());
  const baseMap = () => L.resolve(state, themeId());

  function setMode(key, mode) {
    state = L.setMode(state, themeId(), key, mode);
    save();
    apply();
  }
  function setTabMode(tab, key, mode) {
    state = L.setTabMode(state, tab, key, mode);
    save();
    apply();
  }

  // ---- CSS ve JS kancaları ----
  function applyCss(map) {
    let st = doc.getElementById(STYLE_ID);
    if (!st) {
      st = doc.createElement('style');
      st.id = STYLE_ID;
      doc.head.appendChild(st);
    }
    const css = L.cssFor(map);
    if (st.textContent !== css) st.textContent = css;
  }

  // Canvas (#fx) ve sahne (stage) katmanları. Donmuş sahne döngüde atlanır; yeniden kurulan öğeler için gözlemci çağırır.
  function applyJs(map) {
    if (g.FX && g.FX.setLayerPaused) g.FX.setLayerPaused(L.isFrozen(map, 'fx'));
    const M = g.Mascots;
    if (!M || !M.setHostPaused) return;
    for (const Ly of L.LAYERS) {
      if (Ly.kind !== 'stage') continue;
      const want = L.isFrozen(map, Ly.key);
      doc.querySelectorAll(Ly.sel).forEach((h) => {
        if (Ly.key === 'gramophone' && g.Gramophone && g.Gramophone.setHostPaused) g.Gramophone.setHostPaused(h, want);
        else M.setHostPaused(h, want);
      });
    }
  }

  function queueJs() {
    if (jsQueued) return;
    jsQueued = true;
    requestAnimationFrame(() => {
      jsQueued = false;
      applyJs(currentMap());
    });
  }

  function apply() {
    const map = currentMap();
    applyCss(map);
    applyJs(map);
    refreshSettings();
  }

  // ---- Ayarlar penceresinde "Animasyonları durdur" bölümü ----
  function el(tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function buildSettings() {
    const det = el('details', 'dc-layout-settings');
    det.id = 'dcLayoutSettings';
    det.appendChild(el('summary', null, tr('Animasyonları durdur')));
    det.appendChild(el('p', 'dc-layout-note', tr('Olduğu gibi: değişmez. Durdur: animasyon ya da çizim donar, katman görünür kalır. Gizle: katman kapanır ve işlemci harcamaz. Sekme sütunlarındaki kutular, o sekme açıkken katmanı ayrıca durdurur.')));

    const refs = { selects: new Map(), tabBoxes: new Map() };
    const scopeRow = el('div', 'dc-layout-row');
    scopeRow.appendChild(el('span', null, tr('Kapsam')));
    const scopeWrap = el('span', 'dc-layout-radios');
    const mkRadio = (value, text) => {
      const lab = el('label', null);
      const inp = doc.createElement('input');
      inp.type = 'radio';
      inp.name = 'dcLayoutScope';
      inp.value = value;
      inp.addEventListener('change', () => {
        if (!inp.checked) return;
        state = L.setScope(state, value);
        save();
        apply();
      });
      lab.appendChild(inp);
      lab.appendChild(doc.createTextNode(' ' + text));
      scopeWrap.appendChild(lab);
      return inp;
    };
    refs.global = mkRadio('global', tr('Tüm temalar'));
    refs.theme = mkRadio('theme', tr('Yalnız bu tema'));
    refs.themeLbl = refs.theme.parentNode;
    scopeRow.appendChild(scopeWrap);
    det.appendChild(scopeRow);

    // Başlık satırı: katman | genel | sekmeler
    const head = el('div', 'dc-layout-row dc-layout-headrow');
    head.appendChild(el('span', null, tr('Katman')));
    head.appendChild(el('span', 'dc-layout-colh', tr('Genel')));
    const tabHeads = el('span', 'dc-layout-tabs');
    for (const t of L.TAB_IDS) tabHeads.appendChild(el('span', 'dc-layout-colh', L.TAB_LABELS[t]));
    head.appendChild(tabHeads);
    det.appendChild(head);

    for (const Ly of L.LAYERS) {
      const row = el('div', 'dc-layout-row');
      row.appendChild(el('span', null, Ly.label));
      const sel = doc.createElement('select');
      sel.setAttribute('aria-label', Ly.label + tr(' durumu'));
      for (const m of L.allowedModes(Ly.key)) {
        const o = doc.createElement('option');
        o.value = m;
        o.textContent = MODE_LABEL[m];
        sel.appendChild(o);
      }
      const key = Ly.key;
      sel.addEventListener('change', () => setMode(key, sel.value));
      refs.selects.set(key, sel);
      row.appendChild(sel);
      const tabs = el('span', 'dc-layout-tabs');
      for (const t of L.TAB_IDS) {
        const cb = doc.createElement('input');
        cb.type = 'checkbox';
        cb.setAttribute('aria-label', Ly.label + ' — ' + L.TAB_LABELS[t] + tr(' sekmesinde durdur'));
        cb.title = L.TAB_LABELS[t] + tr(' sekmesinde durdur');
        cb.addEventListener('change', () => setTabMode(t, key, cb.checked ? 'pause' : 'asis'));
        refs.tabBoxes.set(t + '|' + key, cb);
        tabs.appendChild(cb);
      }
      row.appendChild(tabs);
      det.appendChild(row);
    }

    const resetBtn = el('button', 'btn sm ghost', tr('Varsayılana dön'));
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', () => {
      state = L.reset(state, themeId());
      save();
      apply();
    });
    const foot = el('div', 'dc-layout-foot');
    foot.appendChild(resetBtn);
    det.appendChild(foot);

    secRefs = refs;
    return det;
  }

  function ensureSettings() {
    const modal = doc.getElementById('settingsModal');
    if (!modal) return;
    const host = modal.querySelector('.settings-panel') || modal;
    if (secRoot && secRoot.isConnected && host.contains(secRoot)) return;
    secRoot = buildSettings();
    host.appendChild(secRoot);
    refreshSettings();
  }

  function refreshSettings() {
    if (!secRefs || !secRoot || !secRoot.isConnected) return;
    const s = L.sanitize(state);
    secRefs.global.checked = s.scope === 'global';
    secRefs.theme.checked = s.scope === 'theme';
    const lbl = secRefs.themeLbl.lastChild;
    if (lbl) lbl.textContent = tr(' Yalnız bu tema') + (themeId() ? ' (' + themeId() + ')' : '');
    const map = baseMap();
    for (const [key, sel] of secRefs.selects) {
      if (sel.value !== map[key]) sel.value = map[key];
    }
    for (const [id, cb] of secRefs.tabBoxes) {
      const [t, key] = id.split('|');
      const on = !!(s.tabs[t] && s.tabs[t][key] === 'pause');
      if (cb.checked !== on) cb.checked = on;
    }
  }

  // ---- Başlatma ----
  function init() {
    apply();
    // Maskot sahneleri yeniden kurulunca (boş ekran, sekme) dondurma yeniden uygulanır. DOM yazmaz: döngü oluşmaz.
    new MutationObserver(queueJs).observe(doc.body, { childList: true, subtree: true });
    // Tema değişimi: çözüm yeniden yapılır.
    new MutationObserver(() => apply()).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    // Ana sekme değişimi: sekme bazlı durdurma uygulanır.
    const nav = doc.querySelector('.tabs');
    if (nav) new MutationObserver(() => apply()).observe(nav, { attributes: true, attributeFilter: ['aria-selected', 'class'], subtree: true });
    const modal = doc.getElementById('settingsModal');
    if (modal) {
      new MutationObserver(() => ensureSettings()).observe(modal, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
    }
    ensureSettings();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
