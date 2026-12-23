'use strict';
// Düzen (katman durdurma / gizleme): saf mantık, DOM yok. Node'da module.exports, tarayıcıda window.DCLayout.
// Katman türleri: canvas (#fx), stage (piksel maskot sahnesi: host elemanı), css (CSS animasyon grubu).
// Modlar: asis (olduğu gibi) | pause (animasyon/çizim donar, katman görünür kalır) | hide (gizle).
// css grubları yalnız asis|pause alır; gizleme canvas/stage için geçerlidir.
(function (g) {
  const VERSION = 1;
  const MODES = Object.freeze(['asis', 'pause', 'hide']);
  const CSS_MODES = Object.freeze(['asis', 'pause']);
  const SCOPES = Object.freeze(['global', 'theme']);
  const KINDS = Object.freeze(['canvas', 'stage', 'css']);
  const STORE_KEY = 'dc.layout.v1';
  const THEME_RE = /^[a-z0-9_-]{1,40}$/i;
  const RESERVED = Object.freeze(['__proto__', 'constructor', 'prototype']);

  // Envanter: mevcut kodda gerçekten bulunan animasyonlu/döngülü katmanlar.
  // canvas/stage: sel = tek CSS seçici dizgesi (index.html ya da JS'te karşılığı olmalı).
  // css: rules = [{ sel, anim }]; sel = CSS seçici, anim = @keyframes adı (CSS dosyalarında olmalı).
  function flat(l) { return Object.freeze(l); }
  function cv(key, label, group, kind, sel) { return flat({ key, label, group, kind, sel }); }
  function css(key, label, group, rules) {
    return flat({ key, label, group, kind: 'css', sel: flat(rules.map((r) => r.sel)), rules: flat(rules.map((r) => flat({ sel: r.sel, anim: r.anim }))) });
  }
  const LAYERS = flat([
    cv('fx', tr('Tema parçacık efekti (#fx)'), tr('Arka plan'), 'canvas', '#fx'),
    cv('mascot-top', tr('Üst çubuk kovalamacası'), tr('Maskotlar'), 'stage', '#miniChase'),
    cv('mascot-left', tr('Sol panel maskotu'), tr('Maskotlar'), 'stage', '#panel-left .mini-slot'),
    cv('mascot-right', tr('Sağ panel maskotu'), tr('Maskotlar'), 'stage', '#panel-right .mini-slot'),
    cv('empty-left', tr('Sol boş ekran sahnesi'), tr('Maskotlar'), 'stage', '#panel-left .slot-big'),
    cv('empty-right', tr('Sağ boş ekran sahnesi'), tr('Maskotlar'), 'stage', '#panel-right .slot-big'),
    cv('dance', tr('Müzik dans sahnesi'), tr('Müzik'), 'stage', '#danceWrap'),
    cv('gramophone', tr('Piksel gramofon'), tr('Müzik'), 'stage', '#gramoWrap'),
    cv('home-scene', tr('Tarayıcı boş sayfa sahnesi'), tr('Tarayıcı'), 'stage', '#brHomeScene'),
    css('css-theme', tr('Tema süslemeleri (CSS)'), tr('Tema süsleri (CSS)'), [
      { sel: '#aurora', anim: 'aurora' },
      { sel: ':root[data-theme="borealis"] #aurora', anim: 'bor-drift' },
      { sel: '#topbar::after', anim: 'stripe' },
      { sel: '.lights i', anim: 'bulb' },
      { sel: '.alert', anim: 'alertBlink' },
      { sel: ':root[data-theme="semavi"] .br-tab.on', anim: 'sem-halo' },
      { sel: ':root[data-theme="cthulhu"] .br-tab.on', anim: 'cth-flicker' },
      { sel: ':root[data-theme="steampunk"] .br-tab.on', anim: 'stm-lamp' },
      { sel: ':root[data-theme="cyberpunk"] .br-tab.on', anim: 'cyb-glitch' },
      { sel: ':root[data-theme="terminal"] .brand-t::after', anim: 'tty-blink' },
      { sel: ':root[data-theme="ultima"] .brand-t', anim: 'ultima-torch' },
      { sel: ':root[data-theme="miami"] body::after', anim: 'miami-night' },
    ]),
    css('css-status', tr('Durum göstergeleri (CSS)'), tr('Durum göstergeleri'), [
      { sel: '.dot.busy', anim: 'pulse' },
      { sel: '.fav.spin', anim: 'pulse' },
      { sel: '.typing i', anim: 'blink' },
      { sel: '.mini-rec', anim: 'spin' },
    ]),
  ]);

  // Bilerek envanter dışı animasyon adları (test ve açıklama için).
  const EXCLUDED = flat({
    'hist-in': tr('Geçmiş çekmecesi tek seferlik açılış animasyonu (döngü değil)'),
    'dc-nudge-shake': tr('Sohbet titreşimi: kullanıcı tetikler, döngü değil'),
  });

  const BY_KEY = Object.freeze(LAYERS.reduce((m, l) => { m[l.key] = l; return m; }, {}));
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const layerByKey = (k) => (typeof k === 'string' && hasOwn(BY_KEY, k) ? BY_KEY[k] : null);
  const allowedModes = (key) => {
    const L = layerByKey(key);
    if (!L) return [];
    return L.kind === 'css' ? CSS_MODES : MODES;
  };

  // Sekme bazında durdurma: hangi ana sekmede (Konsol, Müzik, ...) hangi katman donsun.
  // Yalnız 'pause' saklanır; temel kayıt (genel/tema) yine geçerlidir, sekme ayrıca dondurur.
  const TAB_IDS = Object.freeze(['console', 'music', 'browser', 'vitrin', 'profil']);
  const TAB_LABELS = Object.freeze({ console: tr('Konsol'), music: tr('Müzik'), browser: tr('Tarayıcı'), vitrin: tr('Vitrin'), profil: tr('Profil') });

  function defaultState() {
    return { v: VERSION, scope: 'global', global: {}, themes: {}, tabs: {} };
  }

  function cleanTabs(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const t of TAB_IDS) {
      if (!hasOwn(raw, t)) continue;
      const m = {};
      const src = raw[t];
      if (src && typeof src === 'object') for (const k of Object.keys(src)) if (layerByKey(k) && src[k] === 'pause') m[k] = 'pause';
      if (Object.keys(m).length) out[t] = m;
    }
    return out;
  }

  // Yalnız bilinen katman anahtarları ve izinli modlar; 'asis' saklanmaz (yer tutmaz).
  function cleanMap(m) {
    const out = {};
    if (!m || typeof m !== 'object') return out;
    for (const k of Object.keys(m)) {
      const v = m[k];
      if (layerByKey(k) && v !== 'asis' && allowedModes(k).includes(v)) out[k] = v;
    }
    return out;
  }

  function sanitize(raw) {
    const out = defaultState();
    if (!raw || typeof raw !== 'object' || raw.v !== VERSION) return out;
    if (SCOPES.includes(raw.scope)) out.scope = raw.scope;
    out.global = cleanMap(raw.global);
    if (raw.themes && typeof raw.themes === 'object') {
      for (const id of Object.keys(raw.themes)) {
        if (!THEME_RE.test(id) || RESERVED.includes(id)) continue;
        const m = cleanMap(raw.themes[id]);
        out.themes[id] = m;
      }
    }
    out.tabs = cleanTabs(raw.tabs);
    return out;
  }

  // Etkin mod haritası: her katman için bir mod (eksikler 'asis').
  // scope 'theme' ve bu temanın kaydı varsa o kayıt; yoksa genel kayıt.
  // tabId verilirse o sekmede ayrıca 'pause' seçilmiş katmanlar da donar (gizleme etkilenmez).
  function resolve(state, themeId, tabId) {
    const s = sanitize(state);
    const src = s.scope === 'theme' && themeId && hasOwn(s.themes, themeId) ? s.themes[themeId] : s.global;
    const map = {};
    const tm = tabId && hasOwn(s.tabs, tabId) ? s.tabs[tabId] : null;
    for (const L of LAYERS) {
      const base = src[L.key] || 'asis';
      map[L.key] = base === 'asis' && tm && tm[L.key] === 'pause' ? 'pause' : base;
    }
    return map;
  }

  // Yeni durum nesnesi döner (girdi değişmez). scope 'theme' iken ilk yazımda genel kayıt kopyalanır.
  function setMode(state, themeId, key, mode) {
    const s = sanitize(state);
    if (!layerByKey(key) || !allowedModes(key).includes(mode)) return s;
    if (s.scope === 'theme') {
      if (!themeId || !THEME_RE.test(themeId) || RESERVED.includes(themeId)) return s;
      const base = hasOwn(s.themes, themeId) ? s.themes[themeId] : s.global;
      const next = Object.assign({}, base);
      if (mode === 'asis') delete next[key];
      else next[key] = mode;
      return Object.assign({}, s, { themes: Object.assign({}, s.themes, { [themeId]: next }) });
    }
    const next = Object.assign({}, s.global);
    if (mode === 'asis') delete next[key];
    else next[key] = mode;
    return Object.assign({}, s, { global: next });
  }

  // Sekme bazında durdur/aç ('pause' | 'asis'). Yeni durum döner.
  function setTabMode(state, tabId, key, mode) {
    const s = sanitize(state);
    if (!TAB_IDS.includes(tabId) || !layerByKey(key) || (mode !== 'pause' && mode !== 'asis')) return s;
    const cur = Object.assign({}, s.tabs[tabId] || {});
    if (mode === 'pause') cur[key] = 'pause';
    else delete cur[key];
    const tabs = Object.assign({}, s.tabs);
    if (Object.keys(cur).length) tabs[tabId] = cur;
    else delete tabs[tabId];
    return Object.assign({}, s, { tabs });
  }

  function setScope(state, scope) {
    const s = sanitize(state);
    if (!SCOPES.includes(scope)) return s;
    return Object.assign({}, s, { scope });
  }

  // Varsayılana dön: scope 'theme' ise yalnız bu temanın kaydını siler (genel kayda düşer); 'global' ise genel kaydı boşaltır.
  function reset(state, themeId) {
    const s = sanitize(state);
    if (s.scope === 'theme') {
      if (!themeId || !hasOwn(s.themes, themeId)) return s;
      const themes = Object.assign({}, s.themes);
      delete themes[themeId];
      return Object.assign({}, s, { themes, tabs: {} });
    }
    return Object.assign({}, s, { global: {}, tabs: {} });
  }

  function isFrozen(modeMap, key) {
    const m = modeMap && modeMap[key];
    return m === 'pause' || m === 'hide';
  }

  // Yalnız CSS kuralları üretir. canvas/stage 'pause' JS tarafında (FX/Mascots) uygulanır.
  function cssFor(modeMap) {
    let out = '';
    for (const L of LAYERS) {
      const m = modeMap && modeMap[L.key];
      if (!m || m === 'asis') continue;
      if (L.kind === 'css') {
        if (m === 'pause') for (const r of L.rules) out += r.sel + '{animation-play-state:paused !important}\n';
      } else if (m === 'hide') {
        out += L.sel + '{display:none !important}\n';
      }
    }
    return out;
  }

  const api = {
    VERSION, MODES, CSS_MODES, SCOPES, KINDS, STORE_KEY, LAYERS, EXCLUDED,
    TAB_IDS, TAB_LABELS, setTabMode, layerByKey, allowedModes, defaultState, sanitize, resolve, setMode, setScope, reset, isFrozen, cssFor,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCLayout = api;
})(typeof window !== 'undefined' ? window : globalThis);
