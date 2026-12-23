'use strict';
// Pencere şeridi: küçült / büyüt / kapat. Çizim window.css'te, işlem ana süreçte (win:minimize, win:toggleMaximize, win:close).
(function (g) {
  const doc = g.document, $ = (id) => doc.getElementById(id);
  const bar = $('pencereCubugu'), api = g.dc && g.dc.pencere;
  if (!bar) return;
  if (!api) { doc.documentElement.classList.add('pc-tam'); return; }
  const kutu = bar.querySelector('.pc-dugmeler'), buyut = $('pcBuyut'), ad = bar.querySelector('.pc-ad');
  const ISLEM = { pcKucult: () => api.kucult(), pcBuyut: () => api.buyut(), pcKapat: () => api.kapat() };
  // Düğmelerin arasındaki ve köşedeki boşluk en yakın düğmeye sayılır.
  function enYakin(x) {
    let iyi = null, d = Infinity;
    for (const b of kutu.querySelectorAll('.btn')) {
      const r = b.getBoundingClientRect(), u = Math.max(r.left - x, x - r.right, 0);
      if (u < d) { d = u; iyi = b; }
    }
    return iyi;
  }
  kutu.addEventListener('click', (e) => {
    const b = e.target.closest('.btn') || enYakin(e.clientX);
    if (b && ISLEM[b.id]) { ISLEM[b.id](); b.blur(); }
  });
  function setBuyuk(on) {
    bar.classList.toggle('pc-buyuk', on === true);
    buyut.title = on ? tr('Önceki boyut') : tr('Büyüt');
    buyut.setAttribute('aria-label', buyut.title);
  }
  const setTam = (on) => { doc.documentElement.classList.toggle('pc-tam', on === true); g.dispatchEvent(new Event('resize')); };
  api.onBuyuk(setBuyuk);
  api.buyukMu().then(setBuyuk).catch(() => {});
  g.dc.onFullscreen(setTam);
  g.dc.isFullscreen().then((on) => { if (on) setTam(true); }).catch(() => {});
  g.addEventListener('blur', () => bar.classList.toggle('pc-pasif', !doc.hasFocus()));
  g.addEventListener('focus', () => bar.classList.remove('pc-pasif'));
  // Solda etkin temanın adı
  const adYaz = () => { const t = g.Themes && g.Themes.list.find((x) => x.id === doc.documentElement.dataset.theme); ad.textContent = t ? t.name : 'Knight Shift'; };
  if (g.Themes) g.Themes.onChange(adYaz);
  adYaz();
})(window);
