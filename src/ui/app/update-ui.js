'use strict';
// Üst çubuktaki Güncelle düğmesi: GitHub'da yeni sürüm yayınlanana kadar gizlidir. İlk tıklama sorar, ikincisi kurar.
(function () {
  const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
  const CONFIRM_MS = 5000;
  const button = document.getElementById('updateBtn');
  const api = window.dc && window.dc.update;
  if (!button || !api) return;
  const label = button.querySelector('.lbl');
  let confirmTimer = 0;

  function show(text) {
    label.textContent = text;
    button.setAttribute('aria-label', text);
  }

  function reset() {
    confirmTimer = 0;
    button.disabled = false;
    show(tr('Güncelle'));
  }

  async function check() {
    const release = await api.check().catch(() => null);
    if (button.disabled) return;
    button.hidden = !release;
    if (release) button.title = tr`Yeni sürüm: ${release.version}`;
  }

  async function install() {
    button.disabled = true;
    show(tr('İndiriliyor…'));
    const result = await api.install().catch(() => null);
    if (result && result.ok) return;
    show(tr('Güncellenemedi'));
    setTimeout(reset, CONFIRM_MS);
  }

  button.addEventListener('click', () => {
    if (confirmTimer) {
      clearTimeout(confirmTimer);
      install();
      return;
    }
    show(tr('Kapanıp güncellensin mi?'));
    confirmTimer = setTimeout(reset, CONFIRM_MS);
  });

  check();
  setInterval(check, CHECK_EVERY_MS);
})();
