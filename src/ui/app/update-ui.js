'use strict';
// Güncelleme: üst çubukta kırmızı neon düğme (yeni sürüm yoksa gizli), soru kartı ve indirme bitene dek duran bekleme ekranı.
// Program kapandıktan sonraki bekleme penceresini update-swap.js açar.
(function () {
  const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
  const DONE_MS = 10000;
  const LAST_KEY = 'dc.lastVersion';
  const button = document.getElementById('updateBtn');
  const api = window.dc && window.dc.update;
  if (!button || !api) return;
  let version = '';

  function el(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function action(text, primary, onClick) {
    const b = el('button', 'btn' + (primary ? ' primary' : ''), text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  const screen = el('dialog', 'upd-screen');
  const title = el('h2', 'upd-title');
  title.id = 'updTitle';
  screen.setAttribute('aria-labelledby', title.id);
  const text = el('p', 'upd-text');
  const bar = el('progress', 'upd-bar');
  bar.max = 100;
  const actions = el('div', 'upd-actions');
  screen.append(title, text, bar, actions);
  document.body.append(screen);
  let busy = false;
  screen.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  // İki kez Esc tarayıcıda 'cancel' engelini aşar; indirme sürerken ekran kapanmasın.
  screen.addEventListener('keydown', (e) => { if (busy && e.key === 'Escape') e.preventDefault(); });

  function show(heading, body, buttons) {
    title.textContent = heading;
    text.textContent = body;
    bar.hidden = !busy;
    actions.replaceChildren(...buttons);
    if (!screen.open) screen.showModal();
    if (buttons.length) buttons[0].focus();
  }
  const close = () => screen.close();

  function ask() {
    show(tr`Sürüm ${version} hazır`, tr('Program yeni sürümü indirir, kapanır ve kendiliğinden yeniden açılır. Oturumların ve ayarların kalır.'),
      [action(tr('Şimdi güncelle'), true, install), action(tr('Sonra'), false, close)]);
  }

  async function install() {
    busy = true;
    bar.removeAttribute('value');
    show(tr`Sürüm ${version} indiriliyor…`, tr('Programı kapatma. İndirme bitince kendisi yeniden açılacak.'), []);
    const result = await api.install().catch(() => null);
    if (result && result.ok && !result.page) return; // program kapanıyor; ekran kalsın
    busy = false;
    if (result && result.ok) { close(); return; }
    show(tr('Güncellenemedi'), tr('Eski sürüm olduğu gibi duruyor. İnternetini denetleyip yeniden dene.'),
      [action(tr('Yeniden dene'), true, install), action(tr('Kapat'), false, close)]);
  }

  api.onProgress((percent) => {
    if (!busy) return;
    if (percent < 100) { bar.value = percent; text.textContent = tr`%${percent} · Programı kapatma. İndirme bitince kendisi yeniden açılacak.`; return; }
    bar.removeAttribute('value');
    title.textContent = tr('Kuruluyor…');
    text.textContent = tr('Program birazdan kapanıp yeniden açılacak.');
  });

  async function check() {
    const release = await api.check().catch(() => null);
    if (busy) return;
    button.hidden = !release;
    if (!release) return;
    version = release.version;
    button.title = tr`Yeni sürüm: ${version}`;
  }

  // Güncellemeden sonraki ilk açılışta neyin değiştiği belli olsun.
  async function announce() {
    const current = await api.current().catch(() => '');
    if (!current) return;
    const last = localStorage.getItem(LAST_KEY);
    localStorage.setItem(LAST_KEY, current);
    if (!last || last === current) return;
    const note = el('div', 'upd-done', tr`✓ Güncellendi: artık ${current} sürümündesin`);
    note.setAttribute('role', 'status');
    document.body.append(note);
    setTimeout(() => note.remove(), DONE_MS);
  }

  button.addEventListener('click', ask);
  announce();
  check();
  setInterval(check, CHECK_EVERY_MS);
})();
