'use strict';
// Kayıtlı kurallar arayüzü (Kurallar sekmesinin üstü). Mantık: DCRulePresets (rule-presets.js); depolama: dc.panel.presetsGet/Save.
// Tüm metin textContent ile; innerHTML yok. Uygulamak metin kutusunu doldurur, HİÇBİR ŞEY göndermez
// (kural yine yalnızca "kurallar etkin" davranışıyla mesaja eklenir). Çok kullanıcı/yuva: dosya ortak, uygulama genelinde.
(function (g) {
  const RP = g.DCRulePresets;
  if (!RP) return;
  const doc = document;
  const api = () => (g.dc && g.dc.panel) || null;

  function h(tag, attrs, kids) {
    const n = doc.createElement(tag);
    const a = attrs || {};
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'on') { for (const ev of Object.keys(v)) n.addEventListener(ev, v[ev]); }
      else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'value') n[k] = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids || []) if (c) n.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    return n;
  }
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };

  // Ortak durum (uygulama genelinde bir kez yüklenir; her sekme kendi görünümünü çizer).
  let shared = RP.empty();
  let loaded = false;
  const views = new Set();
  function repaintAll() { for (const v of views) v.paint(); }
  function load() {
    const a = api();
    if (!a || !a.presetsGet) { loaded = true; return Promise.resolve(); }
    return Promise.resolve(a.presetsGet()).then((st) => { shared = RP.sanitize(st); loaded = true; repaintAll(); }, () => { loaded = true; });
  }
  function commit(next) {
    shared = RP.sanitize(next);
    repaintAll();
    const a = api();
    if (a && a.presetsSave) Promise.resolve(a.presetsSave(shared)).catch(() => {});
  }

  // opts: { ta (kurallar metin kutusu), limit, onText(text, label), getText(), isEnabled(), setEnabled(bool) }
  function build(opts) {
    const sel = new Set();
    let search = '';
    let open = {};              // kural kimliği -> önizleme açık
    const msg = h('p', { class: 'rp-msg', role: 'status', 'aria-live': 'polite' });
    const form = h('div', { class: 'rp-form' });
    const list = h('div', { class: 'rp-list' });
    const selBar = h('div', { class: 'rp-selbar', hidden: true });
    const applied = h('p', { class: 'rp-applied', hidden: true });
    let appliedLabel = '';

    const say = (t, bad) => { msg.textContent = t || ''; msg.classList.toggle('is-bad', !!bad); };
    const res = (r) => { if (r && r.error) { say(r.error, true); return false; } say(''); commit(r && r.state ? r.state : r); return true; };
    const closeForm = () => clear(form);
    const field = (label, input) => h('label', { class: 'rp-field' }, [h('span', { text: label }), input]);

    function confirmBox(text, yesLabel, onYes) {
      clear(form);
      form.appendChild(h('div', { class: 'rp-box', role: 'alertdialog' }, [
        h('p', { text }),
        h('div', { class: 'rp-row' }, [
          h('button', { type: 'button', class: 'btn sm primary', text: yesLabel, on: { click: () => { closeForm(); onYes(); } } }),
          h('button', { type: 'button', class: 'btn sm', text: tr('Vazgeç'), on: { click: closeForm } }),
        ]),
      ]));
    }

    function editor(rule, defaults) {
      const d = rule || defaults || {};
      const name = h('input', { type: 'text', class: 'pt-in', maxlength: String(RP.LIMITS.name), value: d.name || '', 'aria-label': tr('Kural adı') });
      const dl = h('datalist', { id: 'rp-groups-' + Math.random().toString(36).slice(2, 7) }, shared.groups.map((x) => h('option', { value: x })));
      const grp = h('input', { type: 'text', class: 'pt-in', maxlength: String(RP.LIMITS.group), value: d.group || '', list: dl.id, 'aria-label': tr('Grup (boş = grupsuz)') });
      const autoB = h('input', { type: 'checkbox', checked: d.auto !== false, 'aria-label': tr('Otomatik gönder') });
      const askB = h('input', { type: 'checkbox', checked: d.ask === true, 'aria-label': tr('Her seferinde sor') });
      const text = h('textarea', { class: 'pt-text', rows: 6, maxlength: String(RP.LIMITS.text), 'aria-label': tr('Kural metni') });
      text.value = d.text || '';
      clear(form);
      form.appendChild(h('div', { class: 'rp-box' }, [
        h('strong', { text: rule ? tr('Kuralı düzenle') : tr('Yeni kayıtlı kural') }),
        field(tr('Ad'), name), field(tr('Grup'), grp), dl, field(tr('Metin'), text),
        h('label', { class: 'pt-switch' }, [autoB, h('span', { text: tr('Otomatik gönder (kapalıysa yalnızca kayıtlı kalır)') })]),
        h('label', { class: 'pt-switch' }, [askB, h('span', { text: tr('Her seferinde sor (otomatik kipten önce gelir)') })]),
        h('div', { class: 'rp-row' }, [
          h('button', { type: 'button', class: 'btn sm primary', text: tr('Kaydet'), on: { click: () => {
            const r = rule ? RP.updateRule(shared, rule.id, { name: name.value, group: grp.value, text: text.value, auto: autoB.checked, ask: askB.checked }) : RP.addRule(shared, { name: name.value, group: grp.value, text: text.value, auto: autoB.checked, ask: askB.checked });
            if (res(r)) closeForm();
          } } }),
          h('button', { type: 'button', class: 'btn sm', text: tr('Vazgeç'), on: { click: closeForm } }),
        ]),
      ]));
      name.focus();
    }

    function groupForm(oldName) {
      const inp = h('input', { type: 'text', class: 'pt-in', maxlength: String(RP.LIMITS.group), value: oldName || '', 'aria-label': tr('Grup adı') });
      clear(form);
      form.appendChild(h('div', { class: 'rp-box' }, [
        h('strong', { text: oldName ? tr('Grubu yeniden adlandır') : tr('Yeni grup') }),
        field(tr('Grup adı'), inp),
        h('div', { class: 'rp-row' }, [
          h('button', { type: 'button', class: 'btn sm primary', text: tr('Kaydet'), on: { click: () => { if (res(oldName ? RP.renameGroup(shared, oldName, inp.value) : RP.addGroup(shared, inp.value))) closeForm(); } } }),
          h('button', { type: 'button', class: 'btn sm', text: tr('Vazgeç'), on: { click: closeForm } }),
        ]),
      ]));
      inp.focus();
    }

    // Uygula: önizleme + (yerine koy | sonuna ekle) + onay. Hiçbir şey gönderilmez.
    function applyBox(rules) {
      const cur = opts.getText();
      let mode = cur.trim() ? 'append' : 'replace';
      const label = rules.map((r) => r.name).join(' + ');
      const prev = h('pre', { class: 'rp-prev' });
      const warn = h('p', { class: 'rp-warn', hidden: true });
      const repaint = () => {
        const r = RP.applyText(cur, rules, mode, opts.limit);
        prev.textContent = r.text;
        warn.hidden = !r.truncated;
        warn.textContent = r.truncated ? tr('Metin ') + opts.limit + tr(' karakter sınırını aşıyor; fazlası kırpılacak.') : '';
        return r;
      };
      const radios = [['append', tr('Var olan metnin sonuna ekle')], ['replace', tr('Var olan metnin yerine koy')]].map(([v, t]) => h('label', { class: 'pt-radio' }, [
        h('input', { type: 'radio', name: 'rp-mode-' + opts.slot, value: v, checked: mode === v, on: { change: () => { mode = v; repaint(); } } }),
        h('span', { text: t }),
      ]));
      clear(form);
      form.appendChild(h('div', { class: 'rp-box', role: 'alertdialog' }, [
        h('strong', { text: '"' + label + tr('" uygulansın mı?') }),
        h('p', { class: 'rp-note', text: tr('Gönderim kipi: ') + (rules.some((r) => r.ask) ? tr('her seferinde sorulur') : rules.every((r) => r.auto !== false) ? tr('otomatik gönderilir') : tr('otomatik gönderilmez (yalnızca kayıtlı)')) + '.' }),
        cur.trim() ? h('div', { class: 'rp-modes' }, radios) : h('p', { class: 'rp-note', text: tr('Kutu boş; kural olduğu gibi yerleşir.') }),
        h('p', { class: 'rp-note', text: tr('Sonuç önizlemesi (henüz uygulanmadı, hiçbir şey gönderilmez):') }),
        prev, warn,
        h('div', { class: 'rp-row' }, [
          h('button', { type: 'button', class: 'btn sm primary', text: tr('Uygula'), on: { click: () => {
            const r = repaint();
            closeForm();
            opts.ta.value = r.text;
            opts.onText(r.text);
            if (opts.setSend) opts.setSend(r.send.auto, r.send.ask);
            if (!opts.isEnabled()) opts.setEnabled(true);
            appliedLabel = r.label;
            sel.clear();
            paint();
            say(tr('Uygulandı: ') + r.label + (r.truncated ? tr(' (kırpıldı)') : '') + '. Kurallar bu ajanda etkin.');
          } } }),
          h('button', { type: 'button', class: 'btn sm', text: tr('Vazgeç'), on: { click: closeForm } }),
        ]),
      ]));
      repaint();
    }

    function ruleRow(r) {
      const prevOpen = !!open[r.id];
      const moveSel = h('select', { class: 'pt-tpl rp-move', 'aria-label': r.name + tr(' kuralını gruba taşı'), on: { change: () => { const v = moveSel.value; moveSel.value = '@'; if (v !== '@') res(RP.moveRule(shared, r.id, v === '' ? '' : v)); } } }, [
        h('option', { value: '@', text: tr('Taşı…') }), h('option', { value: '', text: tr('(grupsuz)') }),
        ...shared.groups.filter((x) => x !== r.group).map((x) => h('option', { value: x, text: x })),
      ]);
      const cb = h('input', { type: 'checkbox', checked: sel.has(r.id), 'aria-label': r.name + tr(' kuralını seç'), on: { change: () => { if (cb.checked) sel.add(r.id); else sel.delete(r.id); paintSel(); } } });
      return h('li', { class: 'rp-rule' }, [
        h('div', { class: 'rp-rline' }, [
          cb,
          h('button', { type: 'button', class: 'rp-name', 'aria-expanded': String(prevOpen), title: tr('Metni göster/gizle'), text: r.name + (r.ask ? tr(' · sorar') : r.auto === false ? tr(' · gönderilmez') : ''), on: { click: () => { open[r.id] = !open[r.id]; paint(); } } }),
          h('button', { type: 'button', class: 'btn sm primary', text: tr('Uygula'), on: { click: () => applyBox([r]) } }),
          h('button', { type: 'button', class: 'btn sm', text: tr('Düzenle'), on: { click: () => editor(r) } }),
          moveSel,
          h('button', { type: 'button', class: 'btn sm ghost', 'aria-label': r.name + tr(' kuralını sil'), title: tr('Sil'), text: '🗑', on: { click: () => confirmBox('"' + r.name + tr('" kaydı silinsin mi? Geri alınamaz.'), tr('Sil'), () => { sel.delete(r.id); res({ state: RP.removeRule(shared, r.id) }); }) } }),
        ]),
        prevOpen ? h('pre', { class: 'rp-prev' }, [r.text]) : null,
      ]);
    }

    function paintSel() {
      const n = sel.size;
      selBar.hidden = n === 0;
      clear(selBar);
      if (!n) return;
      selBar.appendChild(h('span', { text: n + tr(' kural seçili') }));
      selBar.appendChild(h('button', { type: 'button', class: 'btn sm primary', text: tr('Seçilenleri sırayla uygula'), on: { click: () => applyBox(shared.rules.filter((r) => sel.has(r.id))) } }));
      selBar.appendChild(h('button', { type: 'button', class: 'btn sm ghost', text: tr('Seçimi temizle'), on: { click: () => { sel.clear(); paint(); } } }));
    }

    function paint() {
      for (const id of Array.from(sel)) if (!shared.rules.some((r) => r.id === id)) sel.delete(id);
      clear(list);
      const groups = RP.grouped(shared, search);
      if (!shared.rules.length && !shared.groups.length) list.appendChild(h('p', { class: 'rp-empty', text: loaded ? tr('Henüz kayıtlı kural yok. "Yeni kural" ya da "Kutudakini kaydet" ile başla.') : tr('Yükleniyor…') }));
      else if (!groups.length) list.appendChild(h('p', { class: 'rp-empty', text: tr('Aramaya uyan kural yok.') }));
      for (const gr of groups) {
        const head = h('div', { class: 'rp-ghead' }, [h('strong', { text: gr.group || tr('Grupsuz') }), h('span', { class: 'rp-count', text: String(gr.rules.length) })]);
        if (gr.group) {
          head.appendChild(h('button', { type: 'button', class: 'btn sm ghost', text: tr('Adlandır'), 'aria-label': gr.group + tr(' grubunu yeniden adlandır'), on: { click: () => groupForm(gr.group) } }));
          head.appendChild(h('button', { type: 'button', class: 'btn sm ghost', text: tr('Grubu sil'), 'aria-label': gr.group + tr(' grubunu sil'), on: { click: () => confirmBox('"' + gr.group + tr('" grubu silinsin mi? İçindeki kurallar silinmez, grupsuz kalır.'), tr('Grubu sil'), () => res({ state: RP.removeGroup(shared, gr.group) })) } }));
        }
        list.appendChild(h('section', { class: 'rp-group' }, [head, gr.rules.length ? h('ul', { class: 'rp-rules' }, gr.rules.map(ruleRow)) : h('p', { class: 'rp-empty', text: tr('Bu grupta kural yok.') })]));
      }
      paintSel();
      applied.hidden = !appliedLabel;
      applied.textContent = appliedLabel ? tr('Uygulanan: ') + appliedLabel : '';
    }

    const searchIn = h('input', { type: 'search', class: 'pt-in rp-search', placeholder: tr('Kural ara…'), 'aria-label': tr('Kayıtlı kurallarda ara'), on: { input: () => { search = searchIn.value; paint(); } } });
    const head = h('div', { class: 'rp-head' }, [
      h('strong', { class: 'pt-h', text: tr('Kayıtlı kurallar') }),
      searchIn,
      h('button', { type: 'button', class: 'btn sm', text: tr('Yeni kural'), on: { click: () => editor(null) } }),
      h('button', { type: 'button', class: 'btn sm', text: tr('Yeni grup'), on: { click: () => groupForm('') } }),
      h('button', { type: 'button', class: 'btn sm', text: tr('Kutudakini kaydet'), title: tr('Aşağıdaki kurallar metnini kayıtlı kurallara ekle'), on: { click: () => {
        const t = opts.getText();
        if (!t.trim()) { say(tr('Kutu boş; kaydedilecek metin yok.'), true); return; }
        editor(null, { text: t });
      } } }),
    ]);
    const root = h('details', { class: 'rp', open: true }, [h('summary', { class: 'rp-sum', text: tr('Kayıtlı kurallar (ad, grup, seçip uygula)') }), head, form, selBar, list, msg]);
    root.open = true;
    const wrap = h('div', { class: 'rp-wrap' }, [root, applied]);
    const view = { paint, setApplied: (t) => { appliedLabel = t; paint(); } };
    views.add(view);
    paint();
    if (!loaded) load();
    return { el: wrap, markEdited: () => { if (appliedLabel && !/\(düzenlendi\)$/.test(appliedLabel)) { appliedLabel += tr(' (düzenlendi)'); paint(); } }, dispose: () => views.delete(view) };
  }

  g.DCRulePresetsUI = { build, _state: () => shared };
})(window);
