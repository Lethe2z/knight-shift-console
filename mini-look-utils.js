'use strict';
/* Üst çubuk ve yuva mini kovalamacası (16 px, klasik çizim): tema kostümü kuralı.
   Konsol sahnesiyle aynı kural: kostüm yalnız Yüksek grafik kalitesinde uygulanır (Düşük = klasik, kostümsüz).
   Doom ve yılbaşı klasik çizimde zaten ele alınır; bu modül yalnız tema kostümlerini seçer. Saf mantık; tarayıcıda window.DCMiniLook. */
(function (g) {
  'use strict';

  // Kostümü olan temalar (sprites-hd.js TEMA_KOSTUM / mascots.js TEMA_ZEMIN ile aynı kimlikler).
  const TEMA_MINI = Object.freeze(['ultima', 'ortadunya', 'miami', 'ghetto', 'despot']);

  // theme: data-theme değeri. quality: 'high' | 'low' | null (null = DCGfx yok => Yüksek varsayılır).
  // Dönüş: uygulanacak tema kostümünün kimliği ya da null.
  function miniCostume(theme, quality) {
    if (quality === 'low') return null;
    return TEMA_MINI.indexOf(theme) !== -1 ? theme : null;
  }

  const api = { TEMA_MINI, miniCostume };
  g.DCMiniLook = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
