'use strict';
// Karakter ekranı: XP çubuğu, seviye, tokluk/yemek, skin seçimi. Tüm DOM createElement/textContent ile kurulur.
// Bağımlılıklar: window.dc.progress (köprü), window.Mascots (preview/setSkins), window.Themes, window.DCSkins.
(function () {
  if (!window.dc || !window.dc.progress) return;
  const API = window.dc.progress;
  let data = null;      // { state, info, skinIds }
  let modal = null;
  let previews = [];
  let toastTimer = 0;

  function h(tag, attrs, kids) {
    const n = document.createElement(tag);
    const a = attrs || {};
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k === 'on') for (const ev of Object.keys(v)) n.addEventListener(ev, v[ev]);
      else if (typeof v === 'boolean') n[k] = v;
      else n.setAttribute(k, v);
    }
    for (const c of kids || []) if (c) n.appendChild(c);
    return n;
  }
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const WHO = [
    { id: 'knight', name: tr('Şövalye'), list: 'knightSkins' },
    { id: 'chicken', name: tr('Tavuk'), list: 'chickenSkins' },
  ];
  const skinList = (who) => (window.DCSkins && window.DCSkins[who]) || [];
  const mood = (s) => (s >= 70 ? 'tok' : s >= 30 ? 'iyi' : s >= 10 ? tr('aç') : tr('çok aç'));

  function toast(text, bad) {
    let t = document.getElementById('progToast');
    if (!t) { t = h('div', { id: 'progToast', class: 'prog-toast', role: 'status' }); document.body.appendChild(t); }
    t.textContent = text;
    t.classList.toggle('bad', !!bad);
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 4200);
  }

  function applyEverywhere() {
    if (!data) return;
    const st = data.state;
    if (window.Mascots && window.Mascots.setSkins) window.Mascots.setSkins(st.skin);
    const b = document.getElementById('charBtnLv');
    if (b) b.textContent = tr('Sv ') + st.level;
  }

  function freshText(f) {
    const p = [];
    const sk = (f.knightSkins || []).length + (f.chickenSkins || []).length;
    if (sk) p.push(sk + tr(' yeni skin'));
    return p.join(', ');
  }

  function onUpdate(p, silent) {
    if (!p) return;
    const prevLevel = data ? data.state.level : p.state.level;
    data = p;
    applyEverywhere();
    if (!silent && p.state.level > prevLevel) toast(tr('Seviye ') + p.state.level + '!' + (p.fresh ? ' ' + freshText(p.fresh) + tr(' açıldı.') : ''));
    else if (!silent && p.fresh) toast(freshText(p.fresh) + tr(' açıldı!'));
    if (modal && !modal.hidden) render();
  }

  function bar(pct, cls) {
    const fill = h('i', { class: 'prog-fill' });
    fill.style.width = Math.round(Math.max(0, Math.min(1, pct)) * 100) + '%';
    return h('div', { class: 'prog-bar ' + (cls || '') }, [fill]);
  }

  function feed(who, confirmed) {
    API.feed(who, confirmed).then((r) => {
      if (!r || !r.ok) {
        if (r && r.reason === 'no_food') toast(tr('Yemek kalmadı. Çalıştıkça yemek kazanırsın.'), true);
        return;
      }
      if (r.vomited) toast(tr('Kustu! -') + r.xpLost + ' XP', true);
      else toast(tr('Afiyet olsun! +') + r.xpGained + ' XP');
    });
  }

  function charCard(w) {
    const st = data.state;
    const sat = st.satiety[w.id];
    const full = sat > 80;
    const stage = h('div', { class: 'prog-stage' });
    previews.push({ host: stage, who: w.id, id: st.skin[w.id] });
    const actions = [h('button', {
      class: 'btn sm', type: 'button', text: full ? tr('Tok') : tr('Besle (') + st.food + ')', disabled: full || st.food < 1,
      on: { click: () => feed(w.id, false) },
    })];
    if (full && st.food >= 1) {
      actions.push(h('button', {
        class: 'btn sm prog-risk', type: 'button', text: tr('Yine de yedir (kusar, -25 XP)'),
        on: { click: () => { if (window.confirm(tr('Karakter doyduğu için kusacak ve XP kaybedeceksin. Yine de yedirilsin mi?'))) feed(w.id, true); } },
      }));
    }
    return h('div', { class: 'prog-card' }, [
      stage,
      h('div', { class: 'prog-name', text: w.name + ' · ' + mood(sat) }),
      h('div', { class: 'prog-sat-row' }, [h('span', { text: tr('Tokluk') }), bar(sat / 100, sat < 30 ? 'low' : '')]),
      h('div', { class: 'prog-actions' }, actions),
    ]);
  }

  function skinGrid(w) {
    const st = data.state;
    const owned = new Set(st.unlocked[w.list] || ['klasik']);
    const grid = h('div', { class: 'prog-skins', role: 'listbox', 'aria-label': w.name + tr(' görünümleri') });
    for (const s of skinList(w.id)) {
      const open = owned.has(s.id);
      const cell = h('button', {
        type: 'button', class: 'prog-skin' + (st.skin[w.id] === s.id ? ' sel' : '') + (open ? '' : ' locked'),
        title: open ? s.name + ' — ' + s.desc : tr('🔒 Seviye ') + s.level + ' (' + s.name + ')',
        'aria-label': open ? s.name : tr('Kilitli, seviye ') + s.level,
        on: { click: () => { if (open) API.setSkin(w.id, s.id); } },
      }, [h('span', { class: 'prog-skin-lv', text: open ? s.name : '🔒 ' + s.level })]);
      const holder = h('span', { class: 'prog-skin-art' });
      cell.insertBefore(holder, cell.firstChild);
      previews.push({ host: holder, who: w.id, id: s.id, locked: !open, small: true });
      grid.appendChild(cell);
    }
    return h('div', { class: 'prog-skin-sec' }, [h('h4', { class: 'prog-h', text: w.name + tr(' görünümleri') }), grid]);
  }

  function render() {
    for (const p of previews) if (p.handle && p.handle.dispose) p.handle.dispose();
    previews = [];
    const body = modal.querySelector('.settings-body');
    clear(body);
    const st = data.state, inf = data.info;
    const maxed = inf.nextXp == null;
    body.appendChild(h('div', { class: 'prog-level' }, [
      h('div', { class: 'prog-lv-num', text: tr('Seviye ') + st.level }),
      bar(inf.pct),
      h('div', { class: 'prog-xp-text', text: maxed ? tr('En üst seviye') : inf.into + ' / ' + inf.need + ' XP' }),
    ]));
    body.appendChild(h('p', { class: 'prog-hint', text: tr('XP: geçirdiğin süre, harcanan token ve yemek yedirmek. Aç karakter az XP getirir; doyunca yedirirsen kusar ve XP kaybedersin. Açılanlar kalıcıdır.') }));
    body.appendChild(h('div', { class: 'prog-cards' }, WHO.map(charCard)));
    for (const w of WHO) body.appendChild(skinGrid(w));
    for (const p of previews) {
      if (!window.Mascots || !window.Mascots.preview) continue;
      p.handle = window.Mascots.preview(p.host, p.who, p.id, { scale: p.small ? 3 : 6, pose: 'idle', locked: !!p.locked });
    }
  }

  function close() {
    if (!modal) return;
    for (const p of previews) if (p.handle && p.handle.dispose) p.handle.dispose();
    previews = [];
    modal.hidden = true;
  }
  async function open() {
    if (!modal) {
      const head = h('div', { class: 'settings-head' }, [
        h('h2', { class: 'settings-title', id: 'charTitle', text: tr('Karakterler') }),
        h('button', { class: 'btn sm', type: 'button', 'aria-label': tr('Kapat'), text: '✕', on: { click: close } }),
      ]);
      modal = h('div', { id: 'charModal', class: 'settings-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'charTitle', hidden: true },
        [h('div', { class: 'settings-panel prog-panel' }, [head, h('div', { class: 'settings-body' })])]);
      modal.addEventListener('mousedown', (e) => { if (e.target === modal) close(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
      document.body.appendChild(modal);
    }
    const p = await API.get();
    if (p) onUpdate(p, true);
    if (!data) return;
    modal.hidden = false;
    render();
  }

  function mountButton() {
    const anchor = document.getElementById('settingsBtn');
    if (!anchor || document.getElementById('charBtn')) return;
    const b = h('button', { id: 'charBtn', class: 'btn sm', type: 'button', title: tr('Karakterler, XP ve yemek'), 'aria-label': tr('Karakterler'), 'aria-haspopup': 'dialog', on: { click: open } },
      [h('span', { text: '🐔 ' }), h('span', { class: 'lbl', text: tr('Karakter ') }), h('span', { id: 'charBtnLv', class: 'prog-lv', text: tr('Sv 1') })]);
    anchor.parentNode.insertBefore(b, anchor);
  }

  // Şüpheli sıfırlanma şeridi: metin textContent ile yazılır. Yedek varsa "Geri yükle" sunulur.
  let resetHost = null;
  function hideXpReset() { if (resetHost) clear(resetHost); }
  function showXpReset(n) {
    if (!n || typeof n !== 'object') return;
    if (!resetHost || !resetHost.isConnected) {
      resetHost = h('div', { class: 'prog-reset-host', role: 'alert' });
      document.body.appendChild(resetHost);
    }
    clear(resetHost);
    const text = n.yedekAdi
      ? tr("XP birden 0'a düştü. Eski kayıt saklandı. Geri yükle?")
      : tr("XP birden 0'a düştü. Eski kayıt saklanamadı.");
    const kids = [h('span', { class: 'prog-reset-text', text })];
    if (n.yedekAdi) {
      kids.push(h('button', {
        class: 'btn sm', type: 'button', text: tr('Geri yükle'),
        on: { click: () => {
          API.restoreBackup().then((r) => {
            if (r && r.ok) { hideXpReset(); toast(tr('Eski XP geri yüklendi.')); return; }
            toast(tr('Geri yüklenemedi') + (r && r.reason ? ' (' + r.reason + ')' : '') + '.', true);
          });
        } },
      }));
    }
    kids.push(h('button', { class: 'btn sm', type: 'button', 'aria-label': tr('Kapat'), text: '✕', on: { click: hideXpReset } }));
    for (const k of kids) resetHost.appendChild(k);
  }

  mountButton();
  if (typeof API.onXpReset === 'function') API.onXpReset(showXpReset);
  API.onUpdate((p) => onUpdate(p, false));
  API.get().then((p) => { if (p) onUpdate(p, true); });
  window.DCProgressUI = { open, close };
})();
