'use strict';
// Uygulama içi yüzen pencereler (Windows çubuğu yok, renkler tema değişkenlerinden), dosya gezgini ve ön izleme.
// Dosyalara yalnızca bildirim kimliği + sıra numarasıyla ulaşılır (window.dc.notes). Tüm metin textContent; innerHTML yok.
(function (g) {
  const U = g.DCNotes;
  if (!U || typeof document === 'undefined') return;
  const api = () => (g.dc && g.dc.notes) || null;
  const ICON = { image: '🖼', audio: '🎵', video: '🎬', doc: '📄', text: '📝', code: '📜', other: '📦' };
  const THUMBS = 60;
  // Piksel temalarda simge için veri-px işareti (metin yerine maske çizilir; metin yine DOM'da kalır).
  const px = (b, k) => { b.dataset.px = k; return b; };

  function h(tag, attrs, kids) {
    const n = document.createElement(tag);
    const a = attrs || {};
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k === 'on') for (const ev of Object.keys(v)) n.addEventListener(ev, v[ev]);
      else if (k === 'disabled' || k === 'hidden') n[k] = !!v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids || []) if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return n;
  }
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const btn = (text, title, click, cls) => h('button', { type: 'button', class: 'btn sm ' + (cls || ''), title, 'aria-label': title, text, on: { click } });

  // ---------- Pencere yöneticisi ----------
  const wins = []; // sondaki en üstte
  let seq = 0;
  const HEAD = 44; // pencere tamamen dışarı kaçmasın: başlık hep tutulabilir kalır
  // Pencere şeridinin (window.css) altı: uygulama içi pencere onun altına girmez.
  const ustSinir = () => { const b = document.getElementById('pencereCubugu'); return (b && b.offsetHeight) || 0; };
  const clampBox = (b) => {
    const W = g.innerWidth; const H = g.innerHeight; const U = ustSinir();
    const w = Math.min(Math.max(b.w, 320), W - 16); const ht = Math.min(Math.max(b.h, 220), H - 16 - U);
    return { w, h: ht, x: Math.min(Math.max(b.x, 80 - w), W - 80), y: Math.min(Math.max(b.y, U), H - HEAD) };
  };
  function front(win) {
    const i = wins.indexOf(win);
    if (i >= 0) { wins.splice(i, 1); wins.push(win); }
    wins.forEach((w, k) => { w.el.style.zIndex = String(500 + k); w.el.classList.toggle('dw-top', k === wins.length - 1); });
  }
  function openWin(o) {
    const same = wins.find((w) => w.key === o.key);
    if (same) { front(same); same.el.focus(); return same; }
    const prevFocus = document.activeElement;
    const off = (seq++ % 6) * 26;
    const win = { key: o.key, max: false, dead: false };
    let box = clampBox({ w: o.w, h: o.h, x: (g.innerWidth - Math.min(o.w, g.innerWidth)) / 2 + off, y: Math.max(56, (g.innerHeight - o.h) / 2) + off });
    const title = h('span', { class: 'dw-title', text: o.title });
    const esc = h('button', { type: 'button', class: 'btn sm dw-esc', title: tr('Kapat (Esc)'), on: { click: () => win.close() } }, [h('kbd', { text: 'Esc' }), tr(' Kapatmak için bas')]);
    const maxB = btn('⛶', tr('Büyüt'), () => win.toggleMax(), 'dw-ctl');
    // Sıra: dosya adı solda; Esc ipucu sağdaki denetimlerin (büyüt, kapat) yanında.
    const closeX = px(btn('✕', tr('Kapat'), () => win.close(), 'dw-ctl dw-x'), 'close');
    const head = h('div', { class: 'dw-head' }, [h('span', { class: 'dw-ico', text: o.icon || '📁', 'data-px': o.px || 'folder', 'aria-hidden': 'true' }), title, h('span', { class: 'dw-gap' }), esc, maxB, closeX]);
    win.body = h('div', { class: 'dw-body' });
    win.foot = h('div', { class: 'dw-foot', hidden: true });
    const grip = h('div', { class: 'dw-grip', 'aria-hidden': 'true' });
    win.el = h('section', { class: 'dw ' + (o.cls || ''), role: 'dialog', 'aria-label': o.title, tabindex: '-1' }, [head, win.body, win.foot, grip]);
    const place = () => { const s = win.el.style; if (win.max) { s.left = s.top = s.width = s.height = ''; return; } s.left = box.x + 'px'; s.top = box.y + 'px'; s.width = box.w + 'px'; s.height = box.h + 'px'; };
    win.setTitle = (t, ico, px) => { title.textContent = t; win.el.setAttribute('aria-label', t); if (ico) { const e = head.querySelector('.dw-ico'); e.textContent = ico; e.dataset.px = px; } };
    win.toggleMax = (f) => {
      win.max = typeof f === 'boolean' ? f : !win.max;
      win.el.classList.toggle('dw-max', win.max);
      maxB.textContent = win.max ? '❐' : '⛶'; maxB.title = win.max ? tr('Küçült') : tr('Büyüt'); maxB.setAttribute('aria-label', maxB.title);
      place();
    };
    win.relayout = () => { box = clampBox(box); place(); };
    win.close = () => {
      if (win.dead) return;
      win.dead = true;
      win.el.querySelectorAll('audio,video').forEach((m) => { try { m.pause(); } catch (e) { /* yoksay */ } m.removeAttribute('src'); });
      win.el.remove();
      wins.splice(wins.indexOf(win), 1);
      if (o.onClose) o.onClose();
      const top = wins[wins.length - 1];
      if (top) { front(top); top.el.focus(); } else if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus();
    };
    const drag = (el, move) => el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || win.max || (e.target.closest && e.target.closest('button'))) return;
      e.preventDefault();
      win.el.focus({ preventScroll: true });
      const s = { x: e.clientX, y: e.clientY, b: Object.assign({}, box) };
      el.setPointerCapture(e.pointerId);
      const mv = (ev) => { box = clampBox(move(s.b, ev.clientX - s.x, ev.clientY - s.y)); place(); };
      const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
    drag(head, (b, dx, dy) => ({ w: b.w, h: b.h, x: b.x + dx, y: b.y + dy }));
    drag(grip, (b, dx, dy) => ({ x: b.x, y: b.y, w: b.w + dx, h: b.h + dy }));
    head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) win.toggleMax(); });
    win.el.addEventListener('pointerdown', () => front(win), true);
    document.body.appendChild(win.el);
    wins.push(win);
    place(); front(win);
    win.el.focus();
    return win;
  }
  g.addEventListener('resize', () => wins.forEach((w) => w.relayout()));
  // Esc: büyütülmüş pencerede her zaman, küçük pencerede odak içindeyse en üsttekini kapatır.
  g.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !wins.length) return;
    const top = wins[wins.length - 1];
    if (!top.max && !top.el.contains(document.activeElement)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    top.close();
  }, true);

  // ---------- Sağ tık menüsü ----------
  let menu = null;
  function closeMenu() { if (menu) { const m = menu; menu = null; m.el.remove(); if (m.back && m.back.isConnected) m.back.focus(); } }
  // items: [{label, run, danger, keep}] ; keep: menü kapanmadan yeni içerik gösterilir (silme onayı)
  function openMenu(x, y, items, title) {
    const back = menu ? menu.back : document.activeElement;
    if (menu) menu.el.remove();
    const el = h('div', { class: 'dw-menu', role: 'menu', 'aria-label': title || tr('Dosya işlemleri') }, [title ? h('p', { class: 'dw-dim', text: title }) : null].concat(items.map((it) => h('button', {
      type: 'button', role: 'menuitem', class: 'dw-mi' + (it.danger ? ' bad' : ''), text: it.label, on: { click: () => { if (!it.keep) closeMenu(); it.run(); } } }))));
    document.body.appendChild(el);
    el.style.left = Math.max(4, Math.min(x, g.innerWidth - el.offsetWidth - 4)) + 'px';
    el.style.top = Math.max(ustSinir() + 4, Math.min(y, g.innerHeight - el.offsetHeight - 4)) + 'px';
    el.addEventListener('keydown', (e) => {
      const b = Array.from(el.querySelectorAll('.dw-mi'));
      const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      b[(b.indexOf(document.activeElement) + d + b.length) % b.length].focus();
    });
    menu = { el, back };
    el.querySelector('.dw-mi').focus();
  }
  document.addEventListener('pointerdown', (e) => { if (menu && !menu.el.contains(e.target)) closeMenu(); }, true);
  g.addEventListener('blur', () => closeMenu());
  g.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu) { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); } }, true);

  // Silme: dosyalar Geri Dönüşüm Kutusu'na gider; birden fazlaysa önce onay istenir.
  async function trash(win, note, list) {
    // Çift tık koruması: silinince aynı yere sıradaki dosya gelir, ikinci tık onu silmesin.
    if (Date.now() - (win.delAt || 0) < 700) return;
    win.delAt = Date.now();
    const r = await api().trash(note.id, list).catch(() => null);
    win.delAt = Date.now();
    if (win.dead) return;
    if (!r || !r.ok) say(win, (r && r.error) || tr('Silinemedi.'), true);
    else say(win, (list.length > 1 ? list.length + tr(' dosya') : tr('Dosya')) + tr(' Geri Dönüşüm Kutusu\'na taşındı.'));
  }
  function askTrash(win, note, list, x, y) {
    if (list.length < 2) { closeMenu(); trash(win, note, list); return; }
    openMenu(x, y, [{ label: list.length + tr(' dosyayı sil'), danger: true, run: () => trash(win, note, list) }, { label: tr('Vazgeç'), run: () => {} }], list.length + tr(' dosya Geri Dönüşüm Kutusu\'na taşınacak.'));
  }
  const TRASH = tr('Sil (Geri Dönüşüm Kutusu)');
  // Fareyle açılınca imlecin, klavyeyle (menü tuşu) açılınca öğenin yanında.
  const spot = (e) => { const r = e.currentTarget.getBoundingClientRect(); return e.clientX || e.clientY ? [e.clientX, e.clientY] : [r.left + 16, r.top + 16]; };

  // ---------- Ön izleme ----------
  const say = (win, text, bad) => { const m = win.foot.querySelector('.dw-msg'); if (m) { m.textContent = text || ''; m.classList.toggle('bad', !!bad); } };
  async function act(win, name, note, i) {
    const r = await api()[name](note.id, i).catch(() => null);
    if (!r || !r.ok) say(win, (r && r.error) || tr('İşlem yapılamadı.'), true);
    else if (name === 'run') say(win, tr('Çalıştırıldı.'));
  }
  function openPreview(note, index) {
    const sorted = () => note.files.slice().sort((a, b) => a.rel.localeCompare(b.rel, 'tr', { numeric: true }));
    let list = sorted();
    const win = openWin({ key: 'dosya:' + note.id + ':' + index, title: tr('Dosya'), icon: '📄', w: 780, h: 560, cls: 'dw-prev' });
    if (win.show) return win;
    let token = 0;
    win.show = async (i) => {
      const f = note.files.find((x) => x.index === i);
      if (!f) return;
      win.at = i;
      const my = ++token;
      win.key = 'dosya:' + note.id + ':' + i;
      const kind = U.fileKind(f.rel);
      const name = f.rel.split(/[\\/]/).pop();
      win.setTitle(name, ICON[kind], kind);
      win.body.querySelectorAll('audio,video').forEach((m) => m.pause());
      const r = await api().file(note.id, i).catch(() => null);
      if (my !== token || win.dead) return;
      clear(win.body); clear(win.foot);
      win.body.scrollTop = 0;
      const pos = list.findIndex((x) => x.index === i);
      const go = (d) => win.show(list[(pos + d + list.length) % list.length].index);
      win.go = list.length > 1 ? go : null;
      win.foot.hidden = false;
      const ok = !!(r && r.ok);
      const dims = h('span', { class: 'dw-dim' });
      const pxBtn = (sym, k, text, title, click, cls) => { const b = btn(text, title, click, cls); b.prepend(h('span', { class: 'an-pxi', 'data-px': k, text: sym, 'aria-hidden': 'true' }), ' '); return b; };
      for (const c of [
        list.length > 1 ? px(btn('‹', tr('Önceki dosya'), () => go(-1), 'dw-nav'), 'prev') : null,
        list.length > 1 ? h('span', { class: 'dw-dim', text: (pos + 1) + ' / ' + list.length }) : null,
        list.length > 1 ? px(btn('›', tr('Sonraki dosya'), () => go(1), 'dw-nav'), 'next') : null,
        h('span', { class: 'dw-dim', text: U.KIND_NAME[kind] + (ok ? ', ' + U.sizeText(r.size) : '') }),
        ok && r.mode === 'image' ? dims : null,
        h('span', { class: 'dw-msg', role: 'status' }), h('span', { class: 'dw-gap' }),
        ok && r.canRun ? pxBtn('▶', 'play', tr('Çalıştır'), tr('Bu programı ya da betiği şimdi çalıştır'), () => act(win, 'run', note, i), 'primary') : null,
        ok && r.canOpen ? btn(tr('Programla aç'), tr('Bilgisayardaki varsayılan programla aç'), () => act(win, 'open', note, i)) : null,
        ok ? btn(tr('Klasörde göster'), tr('Dosyayı Windows Gezgini içinde göster'), () => act(win, 'reveal', note, i)) : null,
        ok ? btn(tr('Sil'), tr('Dosyayı Geri Dönüşüm Kutusu\'na taşı (Delete)'), () => trash(win, note, [i]), 'dw-del') : null,
      ]) if (c) win.foot.appendChild(c);
      const none = (t) => win.body.appendChild(h('div', { class: 'dw-none' }, [h('span', { class: 'dw-big', text: ICON[kind], 'data-px': kind, 'aria-hidden': 'true' }), h('p', { text: t })]));
      win.body.className = 'dw-body dw-' + (ok ? r.mode : 'none');
      if (!ok) return none((r && r.error) || tr('Dosya açılamadı.'));
      const fail = () => { clear(win.body); win.body.className = 'dw-body dw-none-b'; none(tr('Bu dosya burada gösterilemiyor.') + (r.canOpen ? tr(' "Programla aç" ile deneyebilirsin.') : '')); };
      if (r.mode === 'image') {
        const im = h('img', { class: 'dw-img', src: r.url, alt: name, title: tr('Gerçek boyut için tıkla'), draggable: 'false', on: { error: fail, load: () => { im.classList.toggle('dw-small', im.naturalWidth > 0 && im.naturalWidth <= 960); dims.textContent = im.naturalWidth + ' × ' + im.naturalHeight + ' px'; }, click: () => win.body.classList.toggle('dw-real') } });
        win.body.appendChild(im);
      } else if (r.mode === 'audio') {
        win.body.appendChild(h('div', { class: 'dw-none' }, [h('span', { class: 'dw-big', text: '🎵', 'data-px': 'audio', 'aria-hidden': 'true' }), h('p', { text: name }), h('audio', { controls: true, src: r.url, on: { error: fail } })]));
      } else if (r.mode === 'video') win.body.appendChild(h('video', { controls: true, src: r.url, on: { error: fail } }));
      else if (r.mode === 'text') {
        win.body.appendChild(h('pre', { class: 'dw-text', tabindex: '0', text: r.text || tr('(dosya boş)') }));
        if (r.cut) say(win, tr('Dosya büyük; yalnız ilk 512 KB gösteriliyor.'));
      } else none(tr('Bu tür dosyanın ön izlemesi yok.') + (r.canRun ? tr(' "Çalıştır" ile başlatabilirsin.') : r.canOpen ? tr(' "Programla aç" ile açabilirsin.') : ''));
    };
    win.noteId = note.id;
    // Gösterilen dosya silindiyse sıradakine geçilir; dosya kalmadıysa pencere kapanır.
    win.sync = (n) => {
      const pos = list.findIndex((x) => x.index === win.at);
      const had = list.length;
      note = n || Object.assign({}, note, { files: [] });
      list = sorted();
      if (!list.length) win.close();
      else if (!list.some((x) => x.index === win.at)) win.show(list[Math.min(Math.max(pos, 0), list.length - 1)].index);
      else if (list.length !== had) win.show(win.at);
    };
    win.body.addEventListener('contextmenu', (e) => {
      if (String(g.getSelection() || '')) return; // seçili metinde kopyalama engellenmesin
      e.preventDefault();
      const i = win.at; const at = spot(e);
      openMenu(at[0], at[1], [{ label: tr('Klasörde göster'), run: () => act(win, 'reveal', note, i) }, { label: TRASH, danger: true, run: () => trash(win, note, [i]) }]);
    });
    win.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Delete' || e.repeat || !win.foot.querySelector('.dw-del')) return;
      e.preventDefault();
      trash(win, note, [win.at]);
    });
    win.el.addEventListener('keydown', (e) => {
      if (!win.go || /^(AUDIO|VIDEO|INPUT|PRE)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') win.go(-1); else if (e.key === 'ArrowRight') win.go(1); else return;
      e.preventDefault();
    });
    win.show(index);
    return win;
  }

  // ---------- Dosya gezgini ----------
  let mode = 'grid';
  try { mode = localStorage.getItem('dosya.gorunum') === 'list' ? 'list' : 'grid'; } catch (e) { /* yoksay */ }
  const when = (t) => (t ? new Date(t).toLocaleString(DCI18n.locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  function openFolder(note) {
    const root = (note.cwd || '').split(/[\\/]/).filter(Boolean).pop() || tr('Dosyalar');
    const win = openWin({ key: 'klasor:' + note.id, title: tr('Hazırlanan dosyalar'), icon: '📁', w: 720, h: 480, cls: 'dw-folder' });
    if (win.paint) return win;
    let dir = U.startFolder(note.files);
    win.noteId = note.id;
    win.sync = (n) => {
      if (n && n.files.length === note.files.length) { note = n; return; }
      note = n || Object.assign({}, note, { files: [] });
      if (!note.files.length) { win.close(); return; }
      while (dir) { const v = U.listFolder(note.files, dir); if (v.files.length || v.folders.length) break; dir = dir.split('/').slice(0, -1).join('/'); }
      const items = Array.from(win.body.querySelectorAll('.dw-item'));
      const at = items.indexOf(document.activeElement);
      win.paint();
      const now = win.body.querySelectorAll('.dw-item');
      if (at >= 0 && now.length) now[Math.min(Math.max(at, 0), now.length - 1)].focus();
    };
    const under = (d) => note.files.filter((f) => f.rel.replace(/\\/g, '/').startsWith(d + '/')).map((f) => f.index);
    // Sağ tık ve Delete tuşu: dosyada ve klasörde aynı işlem.
    const withMenu = (it, items, list) => {
      it.addEventListener('contextmenu', (e) => {
        e.preventDefault(); e.stopPropagation();
        const at = spot(e);
        it.focus();
        openMenu(at[0], at[1], items.concat({ label: list.length > 1 ? list.length + tr(' dosyayı sil…') : TRASH, danger: true, keep: true, run: () => askTrash(win, note, list, at[0], at[1]) }));
      });
      it.addEventListener('keydown', (e) => {
        if (e.key !== 'Delete') return;
        e.preventDefault();
        const r = it.getBoundingClientRect();
        askTrash(win, note, list, r.left + 16, r.top + 16);
      });
      return it;
    };
    const goto = (d) => { dir = d; win.paint(); const f = win.body.querySelector('.dw-item'); if (f) f.focus(); };
    win.paint = () => {
      clear(win.body); clear(win.foot);
      win.body.className = 'dw-body dw-files';
      const parts = dir ? dir.split('/') : [];
      const crumbs = h('nav', { class: 'dw-crumbs', 'aria-label': tr('Klasör yolu') }, [h('button', { type: 'button', class: 'dw-crumb', text: root, disabled: !parts.length, on: { click: () => goto('') } })]);
      parts.forEach((p, i) => { crumbs.appendChild(h('span', { text: '›', 'aria-hidden': 'true' })); crumbs.appendChild(h('button', { type: 'button', class: 'dw-crumb', text: p, disabled: i === parts.length - 1, on: { click: () => goto(parts.slice(0, i + 1).join('/')) } })); });
      const setMode = (m) => { mode = m; try { localStorage.setItem('dosya.gorunum', m); } catch (e) { /* yoksay */ } win.paint(); };
      const mb = (m, t) => h('button', { type: 'button', class: 'btn sm' + (mode === m ? ' primary' : ''), 'aria-pressed': String(mode === m), text: t, on: { click: () => setMode(m) } });
      const up = px(btn('↑', tr('Üst klasör'), () => goto(parts.slice(0, -1).join('/'))), 'up');
      up.disabled = !parts.length;
      win.body.appendChild(h('div', { class: 'dw-bar' }, [up, crumbs, h('span', { class: 'dw-gap' }), mb('grid', tr('Simgeler')), mb('list', tr('Liste'))]));
      const v = U.listFolder(note.files, dir);
      const box = h('div', { class: 'dw-items dw-as-' + mode });
      for (const f of v.folders) {
        box.appendChild(withMenu(h('button', { type: 'button', class: 'dw-item', title: f.name, on: { click: () => goto(f.dir) } }, [
          h('span', { class: 'dw-th', text: '📁', 'data-px': 'folder', 'aria-hidden': 'true' }), h('span', { class: 'dw-name', text: f.name }), h('span', { class: 'dw-dim', text: f.count + tr(' dosya') })]), [{ label: tr('Aç'), run: () => goto(f.dir) }], under(f.dir)));
      }
      let left = THUMBS;
      for (const f of v.files) {
        const kind = U.fileKind(f.rel);
        const th = h('span', { class: 'dw-th', text: ICON[kind], 'data-px': kind, 'aria-hidden': 'true' });
        const it = h('button', { type: 'button', class: 'dw-item', title: f.name, on: { click: () => openPreview(note, f.index) } }, [th, h('span', { class: 'dw-name', text: f.name }),
          h('span', { class: 'dw-dim', text: mode === 'list' ? U.KIND_NAME[kind] : U.sizeText(f.size) }),
          mode === 'list' ? h('span', { class: 'dw-dim', text: U.sizeText(f.size) }) : null, mode === 'list' ? h('span', { class: 'dw-dim', text: when(f.mtime) }) : null]);
        box.appendChild(withMenu(it, [{ label: tr('Aç'), run: () => openPreview(note, f.index) }, { label: tr('Klasörde göster'), run: () => act(win, 'reveal', note, f.index) }], [f.index]));
        if (kind === 'image' && mode === 'grid' && left-- > 0) {
          api().file(note.id, f.index).then((r) => {
            if (!r || !r.ok || !r.url || !th.isConnected) return;
            const im = h('img', { src: r.url, alt: '', draggable: 'false', on: { load: () => { th.textContent = ''; th.removeAttribute('data-px'); th.appendChild(im); } } });
          }).catch(() => {});
        }
      }
      win.body.appendChild(box);
      win.foot.hidden = false;
      const first = v.files[0] || note.files[0];
      // İki sayı: bu klasörde kaç öğe var, bütün bildirimde kaç dosya var.
      const items = v.folders.length + v.files.length;
      win.foot.appendChild(h('span', { class: 'dw-dim', text: items + tr(' öğe, toplam ') + note.files.length + tr(' dosya') + (note.files.length >= U.LIMITS.files ? tr(' (ilk ') + U.LIMITS.files + ')' : '') }));
      win.foot.appendChild(h('span', { class: 'dw-msg', role: 'status' }));
      win.foot.appendChild(h('span', { class: 'dw-gap' }));
      if (first) win.foot.appendChild(btn(tr('Klasörde göster'), tr('Klasörü Windows Gezgini içinde göster'), () => act(win, 'reveal', note, first.index)));
    };
    // Ok tuşlarıyla gezinme (satırlar gerçek yerleşimden okunur).
    win.body.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[e.key];
      const items = Array.from(win.body.querySelectorAll('.dw-item'));
      const i = items.indexOf(document.activeElement);
      if (!d || i < 0) return;
      const top = items[0].offsetTop;
      const cols = Math.max(1, items.filter((x) => x.offsetTop === top).length);
      const t = items[i + (Math.abs(d) === 2 ? Math.sign(d) * cols : d)];
      if (t) { e.preventDefault(); t.focus(); }
    });
    win.paint();
    return win;
  }

  const openFiles = (note) => (note.files.length === 1 ? openPreview(note, note.files[0].index) : note.files.length ? openFolder(note) : null);
  // Bildirimler değişince (ör. dosya silindi) açık pencereler güncellenir.
  const sync = (notes) => { for (const w of wins.slice()) if (w.sync && w.noteId) w.sync(notes.find((n) => n.id === w.noteId)); };
  g.DCWin = { sync, openWin, openFolder, openPreview, openFiles, h, clear, _wins: wins };
})(window);
