'use strict';
const { tr } = require('../shared/i18n');
// Masaüstü bildirimi metinleri. Saf fonksiyonlar: main.js (node) kullanır, testler node'da çalışır.
// Tarayıcıda (gerekirse) window.DCNotify olarak da açılır.
(function (g) {
  // Metni tek satıra indirir; max karakteri aşarsa (max-1) karakter + '…' döner.
  function snippet(text, max) {
    const limit = typeof max === 'number' && max > 1 ? Math.floor(max) : 100;
    const s = String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
    if (s.length <= limit) return s;
    return s.slice(0, limit - 1) + '…';
  }

  // Olaydan bildirim içeriği üretir. Bildirim gerekmiyorsa null.
  //  - exit (kullanıcı durdurmadı): kod 0 -> "bitti"; diğer kodlar -> "hata verdi".
  //  - stall: uzun süre çıktı yok (süreç öldürülmez, yalnızca haber verilir).
  //  - error, stopped exit ve bilinmeyen olaylar: bildirim yok.
  function buildNotice(panelLabel, ev, snip) {
    if (!ev || typeof ev !== 'object') return null;
    const label = String(panelLabel === null || panelLabel === undefined ? '' : panelLabel);
    const body = snippet(snip, 100);

    if (ev.type === 'exit') {
      if (ev.stopped) return null;
      if (ev.code === 0) {
        return { title: tr`${label} bitti`, body: body || tr('Yanıt tamamlandı') };
      }
      const detail = ev.detail ? snippet(ev.detail, 100) : '';
      return {
        title: tr`${label} hata verdi`,
        body: detail || body || tr('Süreç kodu ') + ev.code,
      };
    }

    if (ev.type === 'stall') {
      return {
        title: tr`${label} uzun süredir sessiz`,
        body: tr`${ev.minutes} dakikadır çıktı yok; süreç hâlâ çalışıyor.`,
      };
    }

    return null;
  }

  const api = { snippet, buildNotice };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCNotify = api;
})(typeof window !== 'undefined' ? window : globalThis);
