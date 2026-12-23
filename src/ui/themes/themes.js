'use strict';
/* Tema seçici: CSS değişkenleri :root[data-theme] üzerinden; seçim localStorage'da. */
(function (g) {
  'use strict';
  const LIST = [
    { id: 'gece', name: tr('Gece Moru'), desc: tr('Varsayılan mor ve siyah'), sw: ['#07050d', '#8b5cf6', '#d946ef'] },
    { id: 'yilbasi', name: tr('Yılbaşı'), desc: tr('Kar, ışık zinciri, Noel şapkası'), badge: 'NEW YEAR', sw: ['#0b1a17', '#c8433b', '#d8a84a'] },
    { id: 'kizil', name: tr('Kızıl Gece'), desc: tr('Kor kırmızısı ve koyu kızıl'), sw: ['#0c0404', '#dc2626', '#7f1d1d'] },
    { id: 'buz', name: tr('Buz Mavisi'), desc: tr('Soğuk mavi tonlar'), sw: ['#040c14', '#38bdf8', '#0ea5e9'] },
    { id: 'orman', name: tr('Orman'), desc: tr('Yeşil ve doğal tonlar'), sw: ['#030b06', '#22c55e', '#15803d'] },
    { id: 'gunbatimi', name: tr('Gün Batımı'), desc: tr('Turuncu ve pembe'), sw: ['#0d0612', '#fb923c', '#ec4899'] },
    { id: 'doom', name: 'Hellish', desc: tr('Cehennem, kan ve demir'), badge: 'HELL', sw: ['#0a0505', '#ff4a1c', '#ffb000'] },
    { id: 'cthulhu', name: 'Cthulhu', desc: tr('Derin deniz, R\'lyeh ve dokunaçlar'), badge: 'R\'LYEH', sw: ['#050a0e', '#2affb2', '#b55cff'] },
    { id: 'steampunk', name: 'Steampunk', desc: tr('Pirinç, bakır ve buhar'), badge: 'STEAM', sw: ['#120d0a', '#ffb347', '#4ef2d2'] },
    { id: 'cyberpunk', name: 'Cyberpunk', desc: tr('Neon, grid ve glitch'), badge: 'CYBER', sw: ['#07060f', '#ff2a85', '#00f0ff'] },
    { id: 'ay', name: tr('Ay Işığı'), desc: tr('Sakin gümüş mavisi, yumuşak hatlar'), badge: tr('AY'), sw: ['#070a12', '#b8c7ea', '#7f9bd6'] },
    { id: 'sakura', name: 'Sakura', desc: tr('Pembe çiçekler, yaprak köşeler'), badge: 'SAKURA', sw: ['#120712', '#ff8fb8', '#ffc2da'] },
    { id: 'mercan', name: tr('Mercan Resifi'), desc: tr('Dalgalar, kabarcıklar, mercan ışığı'), badge: tr('MERCAN'), sw: ['#04121a', '#ff7a6b', '#2fd6c4'] },
    { id: 'vaha', name: tr('Çöl Vahası'), desc: tr('Kum, altın çizgi ve kemerler'), badge: tr('VAHA'), sw: ['#120d07', '#f0a63a', '#27c4b0'] },
    { id: 'terminal', name: 'Retro Terminal', desc: tr('Yeşil fosfor, tarama çizgisi'), badge: 'TTY', sw: ['#020804', '#39ff7a', '#00d9a0'] },
    { id: 'wukong', name: 'Wukong', desc: tr('Kızıl ve altın, bulut kıvrımları'), badge: 'WUKONG', sw: ['#130503', '#ffc53d', '#e8402b'] },
    { id: 'borealis', name: tr('Kutup Işığı'), desc: tr('Buzlu cam ve kayan aurora'), badge: 'AURORA', sw: ['#040b12', '#3dffb0', '#8f7bff'] },
    { id: 'murekkep', name: tr('Mürekkep'), desc: tr('Kâğıt, mürekkep ve kırmızı mühür'), badge: 'SUMI', sw: ['#0b0a09', '#d9382c', '#e9dcc0'] },
    { id: 'semavi', name: tr('Semavi'), desc: tr('Gece göğü, altın halo'), badge: tr('SEMAVI'), sw: ['#070b1e', '#f4c95d', '#8fd0ff'] },
    { id: 'kozmik', name: tr('Kozmik'), desc: tr('Yıldız tozu ve yörünge halkaları'), badge: tr('KOZMIK'), sw: ['#03030c', '#7aa2ff', '#c77dff'] },
    { id: 'col', name: tr('Çöl Gezegeni'), desc: tr('Kum fırtınası, iki ay'), badge: tr('COL'), sw: ['#1a0f07', '#e07a3c', '#f4cf7a'] },
    { id: 'galaksi', name: tr('Galaksi Savaşı'), desc: tr('Derin uzay, ışık çizgileri'), badge: tr('GALAKSI'), sw: ['#02040c', '#35c8ff', '#ffc53d'] },
    { id: 'ultima', name: tr('Ultima Diyarı'), desc: tr('Ortaçağ fantezi diyarı, parşömen ve altın'), badge: 'ULTIMA', sw: ['#1c110a', '#c9a04a', '#2f8f5b'] },
    { id: 'miami', name: 'Miami', desc: tr('Neon, palmiye, gün batımı ve gece yarısı'), badge: 'MIAMI', sw: ['#0b1026', '#ff4fd8', '#2bf0ff'] },
    { id: 'ortadunya', name: tr('Orta Dünya'), desc: tr('Yeşil vadi, eski orman, altın ve parşömen'), badge: tr('ORTA DÜNYA'), sw: ['#1F3026', '#D9A74A', '#F2E8CF'] },
    { id: 'ghetto', name: 'Ghetto', desc: tr('Alacakaranlıkta boyalı yamaç evleri ve varil ateşi'), badge: 'GHETTO', sw: ['#2c1d40', '#f08a38', '#3aa8a0'] },
    { id: 'despot', name: tr('Despot Labirenti'), desc: tr('Sırıtan ekranlar, etobur lahana, kaçışan insancıklar'), badge: 'DESPOT', sw: ['#1d1328', '#f0788a', '#5fd4d6'] },
    { id: 'okyanus', name: tr('Derin Okyanus'), desc: tr('Lacivertten turkuaza sade geçiş'), badge: 'SADE', sw: ['#06121f', '#22d3ee', '#3b82f6'] },
    { id: 'seftali', name: tr('Şeftali'), desc: tr('Şeftali, mercan ve gül kurusu'), badge: 'SADE', sw: ['#1d0f12', '#ffab76', '#ff6f91'] },
    { id: 'lavanta', name: tr('Lavanta Sisi'), desc: tr('Mor, leylak ve pembe sis'), badge: 'SADE', sw: ['#120f22', '#b79cff', '#ff9ad5'] },
    { id: 'zumrut', name: tr('Zümrüt'), desc: tr('Zümrüt yeşilinden limona'), badge: 'SADE', sw: ['#04140f', '#34e3a0', '#c6f36b'] },
    { id: 'kehribar', name: tr('Kehribar'), desc: tr('Sıcak amber ve bakır'), badge: 'SADE', sw: ['#160c04', '#ffb020', '#ff6a2b'] },
    { id: 'grafit', name: tr('Grafit'), desc: tr('Sakin gri ve buz mavisi vurgu'), badge: 'SADE', sw: ['#0e1013', '#7dd3fc', '#cbd5e1'] },
  ];
  const KEY = 'dc.theme';
  const root = document.documentElement;
  const btn = document.getElementById('themeBtn');
  const pop = document.getElementById('themePop');
  const listEl = document.getElementById('themeList') || pop; // üstündeki "Görünüm" bölümü: theme-look-ui.js
  const listeners = [];
  let current = 'gece';

  function isKnown(id) {
    return LIST.some((t) => t.id === id);
  }
  function readSaved() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY));
      return isKnown(v) ? v : 'gece';
    } catch (e) {
      return 'gece';
    }
  }
  function fxFor(id) {
    return id === 'yilbasi' ? 'snow'
      : id === 'doom' ? 'hell'
      : id === 'cthulhu' ? 'deep'
      : id === 'steampunk' ? 'steam'
      : id === 'cyberpunk' ? 'cyber'
      : id === 'ay' ? 'moon'
      : id === 'sakura' ? 'petals'
      : id === 'mercan' ? 'reef'
      : id === 'vaha' ? 'dust'
      : id === 'terminal' ? 'rain'
      : id === 'wukong' ? 'goldcloud'
      : id === 'borealis' ? 'stars'
      : id === 'semavi' ? 'cloud'
      : id === 'kozmik' ? 'cosmos'
      : id === 'col' ? 'sandstorm'
      : id === 'galaksi' ? 'hyperspace'
      : id === 'ultima' ? 'embers'
      : id === 'ortadunya' ? 'fireflies'
      : id === 'despot' ? 'fireflies'
      : id === 'miami' ? 'miamiglow'
      : id === 'ghetto' ? 'embersmoke'
      : 'none';
  }
  function renderPop() {
    listEl.innerHTML = LIST.map((t) => `
      <button class="th-card ${t.id === current ? 'on' : ''}" data-id="${t.id}" role="option" aria-selected="${t.id === current}">
        <span class="th-sw">${t.sw.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
        <span class="th-txt">
          <span class="th-name">${t.name}${t.badge ? ` <em class="th-badge">${t.badge}</em>` : ''}</span>
          <span class="th-desc">${t.desc}</span>
        </span>
        <span class="th-ring"></span>
      </button>`).join('');
  }
  // Tema değişikliğini uygular. silent=false ise seçimi kaydeder.
  function setTheme(id, silent) {
    current = id;
    root.dataset.theme = id;
    if (g.FX) g.FX.setMode(fxFor(id));
    if (!silent) {
      try { localStorage.setItem(KEY, JSON.stringify(id)); } catch (e) { /* yoksay */ }
    }
    renderPop();
    listeners.forEach((cb) => {
      try { cb(id); } catch (e) { console.error(e); }
    });
  }
  // Dışarıdan seçim: bilinmeyen id reddedilir (false).
  function apply(id) {
    if (!isKnown(id)) return false;
    setTheme(id, false);
    return true;
  }
  function openPop(v) {
    pop.hidden = !v;
    btn.setAttribute('aria-expanded', String(v));
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openPop(pop.hidden);
  });
  pop.addEventListener('click', (e) => {
    const card = e.target.closest('.th-card');
    if (!card) return;
    if (!apply(card.dataset.id)) return;
    openPop(false);
  });
  document.addEventListener('click', (e) => {
    if (!pop.hidden && !pop.contains(e.target)) openPop(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) openPop(false);
  });

  setTheme(readSaved(), true);
  g.Themes = {
    apply,
    current: () => current,
    onChange: (cb) => listeners.push(cb),
    list: LIST,
  };
})(window);
