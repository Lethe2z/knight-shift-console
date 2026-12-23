'use strict';
// Ayarlar penceresinin en üstündeki dil seçimi. Seçim iki sürece de kaydedilir, sonraki açılışta uygulanır.
(function () {
  const modal = document.getElementById('settingsModal');
  if (!modal || !window.dc || !window.dc.setLanguage) return;

  const select = document.createElement('select');
  select.className = 'input lang-sel';
  for (const [code, name] of Object.entries(DCI18n.LANGUAGES)) select.add(new Option(name, code));
  select.value = DCI18n.get();

  const title = document.createElement('span');
  title.textContent = tr('Dil / Language');
  const note = document.createElement('p');
  note.className = 'lang-note';
  note.setAttribute('role', 'status');

  const row = document.createElement('label');
  row.className = 'lang-row';
  row.append(title, select);
  const section = document.createElement('section');
  section.className = 'lang-set';
  section.append(row, note);

  select.addEventListener('change', async () => {
    if (!await window.dc.setLanguage(select.value)) return;
    localStorage.setItem(DCI18n.STORE_KEY, select.value);
    note.textContent = tr('Uygulama yeniden açılınca geçerli olur.');
  });

  function mount() {
    const body = modal.querySelector('.settings-body');
    if (body && !section.isConnected) body.prepend(section);
  }
  new MutationObserver(mount).observe(modal, { childList: true, subtree: true });
  mount();
})();
