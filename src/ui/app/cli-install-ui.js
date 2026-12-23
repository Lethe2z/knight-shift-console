'use strict';
// Eksik CLI için İndir / Kur düğmeleri. Aynı denetim üç yerde görünür: panel uyarısı, bildirimler ve Hesaplar yardımcısı;
// durum ana süreçten gelir (cli-installer.js), ekrandaki bütün kopyalar birlikte güncellenir.
(function (g) {
  const api = g.dc && g.dc.cliInstall;
  if (!api) return;
  const NAMES = { claude: 'Claude Code', gemini: 'Antigravity (agy)', gpt: 'Codex' };
  let states = {};

  const button = (text, click, cls) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sm ' + cls;
    b.textContent = text;
    b.addEventListener('click', (e) => { e.stopPropagation(); click(); });
    return b;
  };

  const TEXT = {
    downloading: (s) => tr`İndiriliyor… %${s.percent}`,
    ready: () => tr('İndirildi, kuruluma hazır.'),
    installing: () => tr('Kuruluyor…'),
    done: () => tr('Kuruldu. Şimdi giriş yapabilirsin.'),
    error: (s) => tr`Olmadı: ${s.error}`,
  };

  function buttonsFor(id, phase) {
    const cancel = (text) => button(text, () => api.dismiss(id), 'ghost');
    if (phase === 'downloading') return [cancel(tr('İptal'))];
    if (phase === 'ready') return [button(tr('Kur'), () => api.install(id), 'primary'), cancel(tr('Vazgeç'))];
    if (phase === 'installing') return [];
    if (phase === 'done') return [button(tr('Hesapları aç'), () => g.DCAccountsUI.open(), 'primary'), cancel(tr('Kapat'))];
    return [button(phase === 'error' ? tr('Yeniden dene') : tr('İndir'), () => api.download(id), 'primary')];
  }

  function paint(box) {
    const id = box.dataset.cliInstall;
    const state = states[id];
    const phase = state ? state.phase : '';
    // Aynı aşamada yalnız yüzde değişir; düğmeler yeniden kurulmaz (odak kaybolmasın).
    if (box.dataset.phase !== phase) {
      box.dataset.phase = phase;
      const text = document.createElement('span');
      text.className = 'ci-text';
      const bar = document.createElement('progress');
      bar.max = 100;
      bar.hidden = phase !== 'downloading';
      bar.setAttribute('aria-label', tr`${NAMES[id]} indiriliyor`);
      box.replaceChildren(text, bar, ...buttonsFor(id, phase));
    }
    box.querySelector('.ci-text').textContent = state ? TEXT[phase](state) : '';
    if (state && phase === 'downloading') box.querySelector('progress').value = state.percent;
  }

  function controls(id) {
    const box = document.createElement('div');
    box.className = 'ci-box';
    box.dataset.cliInstall = id;
    paint(box);
    return box;
  }

  function card(id) {
    const root = document.createElement('article');
    root.className = 'an-card ci-card unread';
    const icon = document.createElement('span');
    icon.className = 'an-ico';
    icon.textContent = '⬇';
    icon.setAttribute('aria-hidden', 'true');
    const main = document.createElement('div');
    main.className = 'an-main';
    const title = document.createElement('strong');
    title.textContent = NAMES[id];
    main.append(title, controls(id));
    root.append(icon, main);
    return root;
  }

  function update(next) {
    const changed = Object.keys({ ...states, ...next }).filter((id) => (states[id] || {}).phase !== (next[id] || {}).phase);
    states = next;
    document.querySelectorAll('[data-cli-install]').forEach(paint);
    if (!changed.length) return;
    if (g.DCNotesUI) g.DCNotesUI.installsChanged(changed);
    if (changed.some((id) => next[id] && next[id].phase === 'done')) g.dispatchEvent(new Event('dc:cli-installed'));
  }

  g.DCCliInstall = { controls, card, active: () => Object.keys(states), waiting: () => Object.values(states).filter((s) => s.phase === 'ready').length };
  api.onChanged(update);
  api.states().then(update, () => {});
})(window);
