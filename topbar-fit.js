'use strict';
// Üst çubuk sığdırma: tema yazı tipi/harf aralığı/rozet genişliği değişince sekmeler ve sağ düğmeler
// üst üste binmesin diye, sığana kadar kademeli olarak etiketleri gizler (data-fit = 0..4).
// Saf kısım (pickLevel) Node'da test edilir; DOM kısmı yalnızca tarayıcıda çalışır.
(function (g) {
  const MAX_LEVEL = 4;

  // fits(level) -> bool. Sığan en düşük kademeyi döner; hiçbiri sığmazsa en yüksek kademe.
  function pickLevel(fits, maxLevel) {
    const max = Number.isInteger(maxLevel) && maxLevel > 0 ? maxLevel : MAX_LEVEL;
    for (let l = 0; l <= max; l++) {
      let ok = false;
      try { ok = fits(l) === true; } catch (e) { ok = false; }
      if (ok) return l;
    }
    return max;
  }

  function init(doc) {
    const bar = doc.getElementById('topbar');
    if (!bar) return null;
    const kids = () => Array.from(bar.children).filter((c) => c.offsetParent !== null || c.offsetWidth > 0);
    // Çocuk genişlikleri + boşluklar çubuk içine sığıyor mu (taşma = üst üste binme)?
    function fitsAt(level) {
      bar.setAttribute('data-fit', String(level));
      const cs = doc.defaultView.getComputedStyle(bar);
      const gap = parseFloat(cs.columnGap || cs.gap) || 0;
      const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const list = kids();
      const total = list.reduce((s, c) => s + c.getBoundingClientRect().width, 0) + gap * Math.max(0, list.length - 1) + pad;
      return total <= bar.clientWidth - 12; // 12 px pay: animasyonlu temalarda küçük oynamalar taşma yapmasın
    }
    let queued = 0;
    function fit() {
      queued = 0;
      // Ölçüm sırasında geçişler kapalı: tema değişiminde ara genişlikler yanlış sonuç vermesin.
      bar.classList.add('fit-measure');
      const lvl = pickLevel(fitsAt, MAX_LEVEL);
      bar.setAttribute('data-fit', String(lvl));
      void bar.offsetWidth;
      bar.classList.remove('fit-measure');
    }
    function schedule() {
      if (queued) return;
      queued = doc.defaultView.requestAnimationFrame(fit);
    }
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(schedule);
      ro.observe(bar);
      // İçerik genişliği (tema yazı tipi, seviye rozeti vb.) değişince de yeniden ölç.
      Array.from(bar.children).forEach((c) => ro.observe(c));
    }
    doc.defaultView.addEventListener('resize', schedule);
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(schedule);
    if (g.Themes && g.Themes.onChange) g.Themes.onChange(() => { schedule(); setTimeout(schedule, 220); });
    fit();
    return { fit, schedule };
  }

  const api = { MAX_LEVEL, pickLevel, init };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined' && g === window) {
    g.DCTopbarFit = api;
    if (g.document) init(g.document);
  }
})(typeof window !== 'undefined' ? window : globalThis);
