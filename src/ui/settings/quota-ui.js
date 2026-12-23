'use strict';
// Ajan kotaları: her konsolun başında kısa gösterge, tıklayınca bütün ajanların kotası. Metinler textContent ile yazılır.
(function (g) {
  const api = g.dc && g.dc.quota, K = g.DCKota;
  if (!api || !K) return;
  const NAMES = [['claude', 'Claude'], ['gemini', 'Gemini'], ['gpt', 'GPT (Codex)']];
  const nameOf = (id) => (NAMES.find((n) => n[0] === id) || ['', id])[1];
  let st = {}, openBtn = null;
  const chips = [];

  function h(tag, attrs, kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'text') n.textContent = v;
      else if (k === 'click') n.addEventListener('click', v);
      else if (v !== null) n.setAttribute(k, v);
    }
    for (const c of kids || []) if (c) n.appendChild(c);
    return n;
  }
  const bar = (left, lv) => { const f = h('span'); f.style.width = Math.max(left > 0 ? 3 : 0, left) + '%'; return h('span', { class: 'kt-bar kt-' + lv, 'aria-hidden': 'true' }, [f]); };

  const pop = h('div', { class: 'kt-pop', id: 'kotaPop', role: 'dialog', 'aria-label': tr('Ajan kotaları'), hidden: '' });
  document.body.appendChild(pop);

  function row(w, now) {
    const old = K.stale(w, now), lv = old ? 'old' : K.level(w.left);
    return h('div', { class: 'kt-row' }, [
      h('span', { class: 'kt-name', text: w.label }),
      bar(old ? 0 : w.left, lv),
      h('strong', { class: 'kt-t-' + lv, text: old ? tr('yenilendi') : tr`%${K.shown(w.left)} kaldı` }),
      w.reset === null || old ? null : h('span', { class: 'kt-dim', text: tr('Yenilenme ') + K.clockText(w.reset, now) + ' (' + K.untilText(w.reset, now) + ')' }),
    ]);
  }
  function section(id, now) {
    const q = st[id] || {}, kids = [h('h4', { text: nameOf(id) })];
    let grp = '';
    // Hiç kullanılmamış ek grup tek satır: liste kısa kalsın.
    const full = (g) => g && q.windows.every((w) => w.group !== g || (w.left === 100 && !K.stale(w, now)));
    for (const w of q.windows || []) {
      if (full(w.group)) { if (w.group !== grp) { grp = w.group; kids.push(h('p', { class: 'kt-dim', text: grp + tr(': %100 kaldı') })); } continue; }
      if (w.group !== grp) { grp = w.group; kids.push(h('p', { class: 'kt-grp', text: grp })); }
      kids.push(row(w, now));
    }
    if (q.note) kids.push(h('p', { class: 'kt-dim', text: q.note }));
    if (q.state === 'missing') kids.push(h('p', { class: 'kt-dim', text: tr('Bu ajan bilgisayarda kurulu değil.') }));
    else if (q.state === 'error') kids.push(h('p', { class: 'kt-dim', text: q.windows ? tr('Şimdi okunamadı. Sayılar ') + K.clockText(q.good, now) + tr(' tarihli.') : tr('Kota okunamadı. Giriş yaptığından emin ol, sonra yenile.') }));
    else if (!q.windows) kids.push(h('p', { class: 'kt-dim', text: tr('Okunuyor…') }));
    return h('section', {}, kids);
  }
  function paintPop() {
    if (pop.hidden) return;
    const now = Date.now(), busy = NAMES.some(([id]) => st[id] && st[id].busy), had = pop.contains(document.activeElement);
    // Tıklanan konsolun ajanı başta.
    const cur = (chips.find((c) => c.btn === openBtn) || { host: { dataset: {} } }).host.dataset.provider;
    const order = NAMES.map((n) => n[0]).sort((a, b) => (b === cur) - (a === cur));
    const last = Math.max(0, ...NAMES.map(([id]) => (st[id] && st[id].good) || 0));
    const re = h('button', { type: 'button', class: 'btn sm', text: busy ? tr('Okunuyor…') : tr('Yenile'), 'aria-disabled': String(busy), click: () => { if (!busy) api.refresh().catch(() => {}); } });
    pop.replaceChildren(
      h('div', { class: 'kt-head' }, [h('strong', { text: tr('Ajan kotaları') }), re]),
      ...order.map((id) => section(id, now)),
      h('p', { class: 'kt-dim', text: (last ? tr('Son okuma: ') + K.clockText(last, now) + '. ' : '') + tr('Kotaya bakmak token harcamaz.') }));
    if (had) re.focus();
  }
  // Liste müzik çubuğunun (mini oynatıcı) üstünde biter; sığmazsa yukarı doğru yer açılır.
  function place() {
    if (!openBtn) return;
    const b = openBtn.getBoundingClientRect(), w = pop.offsetWidth, mp = document.getElementById('miniplayer');
    const limit = (mp ? mp.getBoundingClientRect().top : innerHeight) - 8;
    pop.style.maxHeight = '';
    const need = pop.offsetHeight;
    let top = Math.max(8, b.bottom + 6);
    if (top + need > limit) top = Math.max(8, limit - need);
    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, b.right - w)) + 'px';
    pop.style.top = top + 'px';
    pop.style.maxHeight = Math.max(120, limit - top) + 'px';
  }
  function show(btn) {
    const on = !!btn && openBtn !== btn, back = openBtn;
    openBtn = on ? btn : null;
    pop.hidden = !on;
    for (const c of chips) c.btn.setAttribute('aria-expanded', String(c.btn === openBtn));
    if (on) { paintPop(); place(); pop.querySelector('button').focus(); api.refresh().catch(() => {}); } else if (back && pop.contains(document.activeElement)) back.focus();
  }

  // Her sayının kendi çubuğu var: "5 sa [çubuk] %90   Hafta [çubuk] %18". Uyarı rengi yalnız düşük parçada.
  const partEl = (p) => h('span', { class: 'kt-part' + (p.level === 'ok' ? '' : ' kt-t-' + p.level) }, [h('span', { text: p.label }), bar(p.left, p.level), h('strong', { text: tr`%${p.shown}` })]);
  function paintChip(c) {
    const id = c.host.dataset.provider, q = st[id] || {}, now = Date.now(), v = K.chip(q, now);
    const txt = v ? v.text : q.state === 'missing' ? '' : q.state === 'error' ? tr('Kota okunamadı') : q.windows ? tr('Kota yenilendi') : tr('Kota…');
    c.btn.hidden = !txt;
    c.btn.className = 'btn ghost sm kt-chip';
    c.btn.replaceChildren(...(v ? K.parts(q, now).map(partEl) : [h('span', { text: txt })]));
    c.btn.title = nameOf(id) + tr(' kotası, kalan pay') + (v && v.level !== 'ok' ? tr(' (azaldı)') : '') + tr('. Hepsini görmek için tıkla');
    c.btn.setAttribute('aria-label', nameOf(id) + tr(' kalan kota: ') + txt);
  }
  function mount(host) {
    const c = { host, btn: h('button', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'kotaPop' }) };
    c.btn.addEventListener('click', () => show(openBtn === c.btn ? null : c.btn));
    const put = () => { const r = host.querySelector('.cwd-row'); if (r && c.btn.parentNode !== r) r.appendChild(c.btn); };
    new MutationObserver(() => { put(); paintChip(c); }).observe(host, { attributes: true, attributeFilter: ['data-provider'], childList: true });
    chips.push(c); put(); paintChip(c);
  }
  function paint() { chips.forEach(paintChip); paintPop(); place(); }

  for (const slot of ['left', 'right']) { const p = document.getElementById('panel-' + slot); if (p) mount(p); }
  document.addEventListener('pointerdown', (e) => { if (openBtn && !pop.contains(e.target) && !openBtn.contains(e.target)) show(null); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openBtn) { e.preventDefault(); e.stopPropagation(); const b = openBtn; show(null); b.focus(); } }, true);
  g.addEventListener('resize', place);
  api.onChanged((v) => { st = v || {}; paint(); });
  api.list().then((v) => { st = v || {}; paint(); }).catch(() => {});
  setInterval(paint, 60000); // geri sayım ve eskiyen pencereler
  g.DCKotaUI = { show, _state: () => st };
})(window);
