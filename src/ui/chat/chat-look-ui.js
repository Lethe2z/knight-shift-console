'use strict';
// Sohbet panelinin görünüm ayarları: boyut, yazı, satır düzeni, kişi listesi. Yalnız bu bilgisayarda saklanır.
// Saf bölüm Node'da module.exports, tarayıcıda window.DCChatLook.
(function () {
  const KEY = 'dc.chat.look';
  const DEFAULTS = Object.freeze({
    width: 0, height: 0, // 0: ekrana göre kendiliğinden
    font: 15, lines: 'medium', users: 'right', time: true, colors: true, joins: true, sound: false, max: false,
  });
  const CHOICES = { lines: ['compact', 'medium', 'roomy'], users: ['right', 'left', 'off'] };
  const FONT = { min: 11, max: 22 };
  const SIZE = { width: { min: 280, keep: 320 }, height: { min: 200, keep: 160 } }; // keep: sohbetin yanında kalması gereken yer

  function clampSize(axis, value, room) {
    const { min, keep } = SIZE[axis];
    return Math.round(Math.max(min, Math.min(value, Math.max(min, room - keep))));
  }

  function sanitize(raw) {
    const o = raw && typeof raw === 'object' ? raw : {};
    const out = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS)) {
      const value = o[key];
      if (typeof DEFAULTS[key] === 'boolean') { if (typeof value === 'boolean') out[key] = value; }
      else if (CHOICES[key]) { if (CHOICES[key].includes(value)) out[key] = value; }
      else if (Number.isFinite(value) && value > 0) out[key] = Math.round(value);
    }
    out.font = Math.max(FONT.min, Math.min(FONT.max, out.font));
    return out;
  }

  const pure = { DEFAULTS, FONT, sanitize, clampSize };
  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  if (typeof window === 'undefined' || !window.document) return;

  function load() {
    try { return sanitize(JSON.parse(localStorage.getItem(KEY))); } catch (_) { return sanitize(null); }
  }

  let look = load();

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }

  // panel: .chat-panel. Dönen: ayar bölümü, boyut tutamağı ve büyütme düğmesi
  function create(panel) {
    const portrait = window.matchMedia('(orientation: portrait)');
    const painters = [];

    function apply() {
      const room = panel.parentElement.getBoundingClientRect();
      for (const axis of ['width', 'height']) {
        const name = axis === 'width' ? '--cp-w' : '--cp-h';
        if (look[axis]) panel.style.setProperty(name, clampSize(axis, look[axis], room[axis] || Infinity) + 'px');
        else panel.style.removeProperty(name);
      }
      panel.style.setProperty('--chat-font', look.font + 'px');
      panel.dataset.lines = look.lines;
      panel.dataset.users = look.users;
      panel.classList.toggle('no-time', !look.time);
      panel.classList.toggle('no-colors', !look.colors);
      panel.classList.toggle('no-joins', !look.joins);
      panel.classList.toggle('chat-max', look.max);
      for (const paint of painters) paint();
    }

    function set(patch) {
      look = sanitize({ ...look, ...patch });
      try { localStorage.setItem(KEY, JSON.stringify(look)); } catch (_) { /* saklanamazsa bu oturumda geçerli */ }
      apply();
    }

    function row(label, control, id) {
      const wrap = el('div', 'chat-lookrow');
      const text = el('label', '', label);
      text.htmlFor = id;
      control.id = id;
      if (control.type === 'checkbox') wrap.append(control, text); else wrap.append(text, control);
      return wrap;
    }

    function choice(key, label, options) {
      const select = el('select');
      for (const [value, text] of options) select.append(new Option(text, value));
      select.addEventListener('change', () => set({ [key]: select.value }));
      painters.push(() => { select.value = look[key]; });
      return row(label, select, 'chatLook-' + key);
    }

    function toggle(key, label) {
      const box = el('input');
      box.type = 'checkbox';
      box.addEventListener('change', () => set({ [key]: box.checked }));
      painters.push(() => { box.checked = look[key]; });
      return row(label, box, 'chatLook-' + key);
    }

    function fontRow() {
      const range = el('input');
      Object.assign(range, { type: 'range', min: FONT.min, max: FONT.max, step: 1 });
      range.addEventListener('input', () => set({ font: Number(range.value) }));
      painters.push(() => { range.value = look.font; range.title = look.font + ' px'; });
      return row(tr('Yazı boyutu'), range, 'chatLook-font');
    }

    function buildSection() {
      const section = el('section', 'chat-sec');
      const reset = el('button', 'btn sm ghost', tr('Görünümü sıfırla'));
      reset.type = 'button';
      reset.addEventListener('click', () => set({ ...DEFAULTS, max: look.max }));
      section.append(
        el('h3', 'chat-h', tr('Görünüm')),
        fontRow(),
        choice('lines', tr('Satırlar'), [['compact', tr('Sıkı')], ['medium', tr('Dengeli')], ['roomy', tr('Ferah')]]),
        choice('users', tr('Kişi listesi'), [['right', tr('Sağda')], ['left', tr('Solda')], ['off', tr('Gizli')]]),
        toggle('time', tr('Saati göster')),
        toggle('colors', tr('Renkli adlar')),
        toggle('joins', tr('Katılan ve ayrılanları göster')),
        toggle('sound', tr('Adım yazılınca ses çal')),
        el('p', 'chat-hint', tr('Panelin boyutunu kenarından sürükleyerek değiştirebilirsin; çift tıklama eski haline getirir.')),
        reset
      );
      return section;
    }

    function buildGrip() {
      const grip = el('div', 'chat-grip');
      grip.tabIndex = 0;
      grip.setAttribute('role', 'separator');
      grip.setAttribute('aria-label', tr('Sohbet panelinin boyutu'));
      grip.title = tr('Boyutu değiştirmek için sürükle');
      const axis = () => (portrait.matches ? 'height' : 'width');
      const size = () => panel.getBoundingClientRect()[axis()];
      const resize = (value) => set({ [axis()]: clampSize(axis(), value, panel.parentElement.getBoundingClientRect()[axis()]) });
      grip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        grip.setPointerCapture(e.pointerId);
        const at = (ev) => (portrait.matches ? ev.clientY : ev.clientX);
        const start = at(e);
        const from = size();
        const move = (ev) => resize(from + start - at(ev));
        const stop = () => { panel.classList.remove('sizing'); grip.removeEventListener('pointermove', move); };
        panel.classList.add('sizing');
        grip.addEventListener('pointermove', move);
        grip.addEventListener('lostpointercapture', stop, { once: true });
      });
      grip.addEventListener('dblclick', () => set({ width: 0, height: 0 }));
      grip.addEventListener('keydown', (e) => {
        const step = { ArrowLeft: 20, ArrowUp: 20, ArrowRight: -20, ArrowDown: -20 }[e.key];
        if (!step) return;
        e.preventDefault();
        resize((look[axis()] || size()) + step); // geçiş sürerken ölçülen boyut yanıltır
      });
      return grip;
    }

    function buildMaxButton() {
      const button = el('button', 'btn icon sm', '⤢');
      button.type = 'button';
      button.addEventListener('click', () => set({ max: !look.max }));
      painters.push(() => {
        button.title = look.max ? tr('Sohbeti küçült') : tr('Sohbeti büyüt');
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', String(look.max));
      });
      return button;
    }

    const parts = { section: buildSection(), grip: buildGrip(), maxButton: buildMaxButton() };
    window.addEventListener('resize', apply);
    apply();
    return parts;
  }

  window.DCChatLook = { ...pure, create, get: () => look };
})();
