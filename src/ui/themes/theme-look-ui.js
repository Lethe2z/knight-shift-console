'use strict';
// Temalar menüsünün üstündeki "Görünüm" bölümü: karakter hızı, arka plan bulanıklığı ve grafik kalitesi.
// Tema seçilirken aynı yerden ayarlanır; değerler anında uygulanır ve kaydedilir (DCAnimHiz, DCBgBlur, DCGfx).
// Tüm DOM createElement/textContent ile kurulur.
(function (g) {
  const host = document.getElementById('themeLook');
  if (!host) return;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  // Kaydırıcı satırı. api: { MIN, MAX, get, set, onChange }; normal: çift tık ya da ↺ ile dönülen değer.
  function kaydirici(o) {
    const api = o.api;
    if (!api) return;
    const row = el('div', 'tg-row');
    const input = el('input');
    Object.assign(input, { type: 'range', id: o.id, min: String(api.MIN), max: String(api.MAX), step: String(o.step) });
    input.setAttribute('aria-label', o.label);
    const out = el('span', 'tg-val');
    const back = el('button', 'btn sm ghost tg-back', '↺');
    back.type = 'button';
    back.title = o.label + ': ' + o.format(o.normal) + tr(' değerine dön');
    back.setAttribute('aria-label', back.title);
    const paint = () => {
      const n = api.get();
      input.value = String(n);
      input.setAttribute('aria-valuetext', o.format(n));
      out.textContent = o.format(n);
      back.disabled = n === o.normal;
    };
    input.addEventListener('input', () => api.set(input.value));
    back.addEventListener('click', () => { api.set(o.normal); input.focus(); });
    api.onChange(paint);
    row.append(el('span', 'tg-t', o.label), input, out, back);
    host.appendChild(row);
    paint();
  }

  host.appendChild(el('h4', 'tg-h', tr('Görünüm')));
  kaydirici({ api: g.DCAnimHiz, id: 'animHiz', label: tr('Karakter hızı'), step: 5, normal: 100, format: (n) => tr`%${n}` });
  kaydirici({ api: g.DCBgBlur, id: 'bgBlur', label: tr('Arka plan bulanıklığı'), step: 1, normal: (g.DCBgBlur || {}).START, format: (n) => n + ' px' });

  const gfx = g.DCGfx;
  if (gfx) {
    const AD = { high: tr('Yüksek'), low: tr('Düşük') };
    const row = el('div', 'tg-row');
    row.title = tr('Düşük: eski 16x16 piksel görünümü; daha az çizim');
    const seg = el('div', 'tg-seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', tr('Grafik kalitesi'));
    const radios = gfx.QUALITIES.map((q) => {
      const lab = el('label', 'tg-opt');
      const input = el('input');
      Object.assign(input, { type: 'radio', name: 'gfx-quality', value: q });
      input.addEventListener('change', () => gfx.set(q));
      lab.append(input, el('span', '', AD[q] || q));
      seg.appendChild(lab);
      return input;
    });
    const paint = () => { for (const r of radios) r.checked = r.value === gfx.get(); };
    gfx.onChange(paint);
    row.append(el('span', 'tg-t', tr('Grafik kalitesi')), seg);
    host.appendChild(row);
    paint();
  }
})(window);
