'use strict';
// Ayarlar penceresi yerleşimi (tasarıma dokunmadan): tek kaydırma alanı + sabit üst/alt çubuk + "devamı var" ipucu.
// Başka modüller (Lobi, Düzen, Oturum izinleri) bölümlerini .settings-panel'e, alt çubuğun ARKASINA ekliyordu;
// bu yüzden "Kapat" ortada kalıyor, içerik kaydırma alanının dışına taşıyordu. Burada onlar gövdeye alınır.
(function (g) {
  // Saf karar: gövde taşıyor mu ve en altta değil mi? (1 px tolerans)
  function needsMore(scrollTop, clientHeight, scrollHeight) {
    if (![scrollTop, clientHeight, scrollHeight].every(Number.isFinite)) return false;
    if (scrollHeight <= clientHeight + 1) return false;
    return scrollTop + clientHeight < scrollHeight - 4;
  }
  // Panelin doğrudan çocuklarından hangileri gövdeye taşınmalı? (baş, gövde, alt çubuk ve ipucu kalır)
  function strays(children) {
    return children.filter((c) => !/\b(settings-head|settings-body|settings-foot|sl-more)\b/.test(c.className || ''));
  }

  function init(doc) {
    const modal = doc.getElementById('settingsModal');
    if (!modal) return null;
    let more = null;
    function fix() {
      const panel = modal.querySelector('.settings-panel');
      const body = panel && panel.querySelector(':scope > .settings-body');
      if (!panel || !body) return;
      for (const el of strays(Array.from(panel.children))) body.appendChild(el);
      if (!more || !panel.contains(more)) {
        more = doc.createElement('button');
        more.type = 'button';
        more.className = 'sl-more';
        more.textContent = tr('Devamı aşağıda ↓');
        more.hidden = true;
        more.setAttribute('aria-label', tr('Ayarların devamını göster'));
        more.addEventListener('click', () => body.scrollBy({ top: Math.max(80, body.clientHeight * 0.8), behavior: 'smooth' }));
        panel.insertBefore(more, panel.querySelector(':scope > .settings-foot'));
        body.addEventListener('scroll', paint, { passive: true });
      }
      paint();
    }
    function paint() {
      const panel = modal.querySelector('.settings-panel');
      const body = panel && panel.querySelector(':scope > .settings-body');
      if (!body || !more) return;
      const need = needsMore(body.scrollTop, body.clientHeight, body.scrollHeight);
      if (more.hidden === need) more.hidden = !need; // yalnız değişince yaz
      if (panel.classList.contains('has-more') !== need) panel.classList.toggle('has-more', need);
    }
    // Yalnız çocuk ekleme/çıkarma izlenir; kendi değişikliğimizi görmemek için çalışırken gözlemci durdurulur (sonsuz döngü yok).
    const opts = { childList: true, subtree: true };
    const mo = new g.MutationObserver(() => { mo.disconnect(); try { fix(); } finally { mo.takeRecords(); mo.observe(modal, opts); } });
    mo.observe(modal, opts);
    g.addEventListener('resize', paint);
    modal.addEventListener('toggle', paint, true); // <details> açılıp kapanınca yükseklik değişir
    fix();
    return { fix, paint };
  }

  const api = { needsMore, strays, init };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    g.DCSettingsLayout = api;
    const go = () => init(g.document);
    if (g.document.readyState === 'loading') g.document.addEventListener('DOMContentLoaded', go); else go();
  }
})(typeof window !== 'undefined' ? window : globalThis);
