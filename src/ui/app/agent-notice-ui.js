'use strict';
// Ajan bildirimleri: üst çubuktaki zilin listesi ve sağ üstte beliren kartlar.
// Seçenek düğmeleri cevabı doğrudan ilgili oturuma yazar; seçenekler yerelde bulunduğu için düğme çıkarmak token harcamaz.
(function (g) {
  const U = g.DCNotes;
  const W = g.DCWin;
  const bell = document.getElementById('inboxBtn');
  const api = (g.dc && g.dc.notes) || null;
  if (!U || !W || !bell || !api) return;
  const { h, clear } = W;
  const PROV = { claude: 'Claude', gemini: 'Gemini', gpt: 'GPT' };
  const ICON = { content: '🎁', done: '✅', question: '❓', error: '⚠', perm: '🔒' };
  const TOAST_MS = 9000;
  const TOAST_LONG_MS = 25000;
  const TOAST_MAX = 3;
  let notes = [];
  let allowRun = false; // ana süreçten okunur; asıl denetim orada
  const errs = {}; // bildirim kimliği -> cevap gönderilemedi iletisi
  const sending = new Set();
  const drafts = {}; // bildirim kimliği -> yazılmakta olan cevap { opt, text }; yeniden çizimde kaybolmaz
  const badge = bell.querySelector('.soc-badge');
  const installs = () => (g.DCCliInstall ? g.DCCliInstall.active() : []); // indirilen/kurulan CLI'lar
  const extras = new Map(); // başka parçaların kartları (ör. kanal daveti): kimlik -> kart kuran işlev
  const soc = () => g.DCSocialUI || {};
  const social = () => (soc().inbox ? soc().inbox() : []);

  // Liste paneli: üst kısım (başlık) sabit, liste kendi içinde kayar; alttaki ipucu yalnız devamı varken görünür.
  const panel = h('div', { class: 'an-panel', role: 'region', 'aria-label': tr('Bildirimler'), hidden: true });
  const head = h('div', { class: 'an-head' });
  const body = h('div', { class: 'an-body' });
  panel.append(head, body, h('div', { class: 'an-fade', 'aria-hidden': 'true' }));
  const toasts = h('div', { class: 'an-toasts', role: 'status', 'aria-live': 'polite' });
  document.body.append(panel, toasts);
  // Devamı var mı: altta karartma yalnız kaydırılacak içerik kaldığında görünür.
  const hint = () => panel.classList.toggle('an-more', body.scrollHeight - body.scrollTop - body.clientHeight > 4);
  body.addEventListener('scroll', hint, { passive: true });

  function ago(ts) {
    const m = Math.floor((Date.now() - ts) / 60000);
    if (m < 1) return tr('şimdi');
    if (m < 60) return m + tr(' dk önce');
    if (m < 1440) return Math.floor(m / 60) + tr(' sa önce');
    return new Date(ts).toLocaleDateString(DCI18n.locale(), { day: 'numeric', month: 'short' });
  }
  const who = (n) => (PROV[n.provider] || n.title || tr('Ajan')) + ' · ' + ((g.DCSessionTabs && g.DCSessionTabs.sessionName(n.slot, n.sid)) || (n.slot === 'right' ? tr('sağ') : tr('sol')));
  function snippet(n) {
    if (n.kind === 'question' && n.question) return n.question.q;
    if (n.kind === 'perm') return n.perm.what.join(' · ') || tr('Bu işi yapmak için izni yok.');
    const lines = String(n.text || '').replace(/```[\s\S]*?(```|$)/g, ' ').split(/\r?\n/).map((l) => U.plain(l.replace(/^\s*(#+|[-*•]|\d+[.)])\s+/, ''))).filter(Boolean);
    return (lines.slice(0, 4).join(' ') || tr('Yanıt tamamlandı.')).slice(0, 260);
  }

  // Cevap bekleyen kart: soru ya da yetki isteği.
  const waiting = (n) => !n.read && (n.kind === 'perm' ? !n.perm.answered : n.kind === 'question');
  function openChat(n) {
    document.getElementById('tab-console').click();
    const ok = g.DCSessionTabs && g.DCSessionTabs.focusSession(n.slot, n.sid);
    if (!ok) { errs[n.id] = tr('Bu oturum kapatılmış.'); paint(); }
    return ok;
  }
  // Karta tıklama: dosya varsa dosyalar, yoksa sohbet. Düğmeli soru cevaplanana kadar okunmamış kalır.
  function activate(n) {
    dropToast(n.id);
    if (n.kind !== 'question' && n.kind !== 'perm' && n.files.length) { api.read(n.id, true); toggle(false); W.openFiles(n); return; }
    if (openChat(n)) toggle(false);
    if (!(n.kind === 'perm' && waiting(n)) && !(n.kind === 'question' && n.question && n.question.options.length)) api.read(n.id, true);
  }
  // Yetki ver: izin yerelde değişir (token harcamaz); ardından ajana tek bir "devam et" mesajı gider.
  async function grant(n, keep) {
    if (sending.has(n.id)) return;
    sending.add(n.id); delete errs[n.id]; paint();
    let r;
    try { r = await g.DCSessionTabs.grantPerm(n.slot, n.sid, n.provider, n.perm.level, keep, U.PERM_CONTINUE); } catch (e) { r = { ok: false, error: tr('İzin verilemedi.') }; }
    sending.delete(n.id);
    if (r.ok) { dropToast(n.id); await api.answer(n.id, keep ? tr('Yetki verildi, bu oturumda kalıcı') : tr('Yetki verildi, bir kez')); } else { errs[n.id] = r.error; paint(); }
  }
  async function answer(n, opt) {
    if (sending.has(n.id)) return;
    sending.add(n.id); delete errs[n.id]; paint();
    let r;
    try { r = g.DCSessionTabs ? await g.DCSessionTabs.sendToSession(n.slot, n.sid, opt.send) : { ok: false, error: tr('Oturum bulunamadı.') }; } catch (e) { r = { ok: false, error: tr('Gönderilemedi.') }; }
    sending.delete(n.id);
    if (r.ok) { delete drafts[n.id]; dropToast(n.id); await api.answer(n.id, opt.label); } else { errs[n.id] = r.error; paint(); }
  }

  // ---------- Kendi cevabını yazma ----------
  function openDraft(n, opt, from) {
    drafts[n.id] = { opt, text: (drafts[n.id] || {}).text || '' };
    const host = from.closest('.an-toast, .an-panel');
    paint();
    const c = host && Array.from(host.querySelectorAll('.an-card')).find((x) => x.dataset.id === n.id);
    const ta = c && c.querySelector('.an-own textarea');
    if (ta) ta.focus();
  }
  function closeDraft(n) { delete drafts[n.id]; delete errs[n.id]; paint(); }
  function ownForm(n) {
    const d = drafts[n.id];
    const busy = sending.has(n.id);
    const ta = h('textarea', { class: 'an-ta', rows: '2', maxlength: String(U.LIMITS.answer), placeholder: tr('Cevabını yaz…'), 'aria-label': tr('Kendi cevabın') });
    ta.value = d.text;
    ta.readOnly = busy;
    const go = h('button', { type: 'submit', class: 'btn sm primary', text: busy ? tr('Gönderiliyor…') : tr('Gönder') });
    const check = () => { go.disabled = busy || !ta.value.trim(); };
    ta.addEventListener('input', () => { d.text = ta.value; check(); });
    const submit = () => {
      const send = U.ownSend(d.opt, d.text);
      if (send) answer(n, { label: d.text.trim().slice(0, U.LIMITS.answer), send });
    };
    ta.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeDraft(n); } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    });
    check();
    return h('form', { class: 'an-own', on: { submit: (e) => { e.preventDefault(); submit(); } } }, [ta, h('div', { class: 'an-acts' }, [
      go, h('button', { type: 'button', class: 'btn sm ghost', text: tr('Vazgeç'), on: { click: () => closeDraft(n) } })])]);
  }
  // Kartlar yeniden kurulurken yazı kutusunun odağı ve imleci korunur.
  function keepFocus(fn) {
    const a = document.activeElement;
    const own = a && a.matches && a.matches('.an-own textarea') ? a : null;
    const at = own && { id: own.closest('.an-card').dataset.id, host: own.closest('.an-toast') ? toasts : panel, s: own.selectionStart, e: own.selectionEnd };
    fn();
    if (!at) return;
    const c = Array.from(at.host.querySelectorAll('.an-card')).find((x) => x.dataset.id === at.id);
    const ta = c && c.querySelector('.an-own textarea');
    if (ta) { ta.focus({ preventScroll: true }); ta.setSelectionRange(at.s, at.e); }
  }

  async function runFile(n, i) {
    delete errs[n.id];
    const res = await api.run(n.id, i).catch(() => null);
    if (res && res.ok) { dropToast(n.id); if (n.kind !== 'question') api.read(n.id, true); } else { errs[n.id] = (res && res.error) || tr('Çalıştırılamadı.'); paint(); }
  }

  function card(n, inToast) {
    const act = (text, title, click, cls) => h('button', { type: 'button', class: 'btn sm ' + (cls || 'ghost'), title, 'aria-label': title, text, on: { click: (e) => { e.stopPropagation(); click(); } } });
    const closeBtn = (b) => { b.dataset.px = 'close'; return b; };
    const q = n.kind === 'question' ? n.question : null;
    const open = q && !q.answered && !n.read;
    const acts = [];
    const opts = [];
    const writing = open && !!drafts[n.id];
    if (open) {
      const own = (text, opt, cls) => { const b = act(text, tr('Kendi cevabını yaz'), () => openDraft(n, opt, b), cls); return b; };
      for (const o of q.options) opts.push(U.isOwn(o.label) ? own(o.label + ' ✎', o, 'primary an-opt') : act(o.label, tr('Cevap olarak gönder: ') + o.label, () => answer(n, o), 'primary an-opt'));
      if (!writing && !q.options.some((o) => U.isOwn(o.label))) opts.push(own(tr('Kendi cevabını yaz ✎'), null, 'ghost an-opt'));
      for (const b of opts) b.disabled = sending.has(n.id);
    }
    const ask = n.kind === 'perm' && waiting(n);
    if (ask) {
      opts.push(act(tr('Yetkilendir'), tr('Yalnız bu iş için izin ver ve devam ettir'), () => grant(n, false), 'primary an-opt'),
        act(tr('Yetkilendir ve böyle kalsın'), tr('Bu oturumda izin hep açık kalsın ve devam etsin'), () => grant(n, true), 'an-opt'),
        act(tr('İzin verme'), tr('İzin verme, bildirimi okundu say'), () => { dropToast(n.id); api.read(n.id, true); }, 'ghost an-opt'));
      for (const b of opts) b.disabled = sending.has(n.id);
    }
    if (n.files.length) acts.push(act(n.files.length > 1 ? tr('Dosyaları aç (') + n.files.length + ')' : tr('Dosyayı aç'), tr('Hazırlanan dosyaları aç'), () => { dropToast(n.id); if (!q && !ask) api.read(n.id, true); toggle(false); W.openFiles(n); }, q || ask ? '' : 'primary'));
    const prog = n.files.filter((f) => U.runPlan(f.rel));
    // Tek program/betik üretildiyse karttan da çalıştırılır; birden fazlaysa dosyanın kendi penceresinden seçilir.
    if (allowRun && prog.length === 1) {
      const run = act(tr('Çalıştır'), prog[0].rel + tr(' dosyasını çalıştır'), () => runFile(n, prog[0].index), 'an-run');
      run.prepend(h('span', { class: 'an-pxi', 'data-px': 'play', text: '▶', 'aria-hidden': 'true' }), ' ');
      acts.push(run);
    }
    if (q || n.files.length || n.kind === 'error' || n.kind === 'perm') acts.push(act(open && !q.options.length ? tr('Sohbette cevapla') : tr('Sohbeti aç'), tr('İlgili oturumu aç'), () => { dropToast(n.id); if (openChat(n)) toggle(false); if (!ask && !(open && q.options.length)) api.read(n.id, true); }, open && !q.options.length ? 'primary' : 'ghost'));
    const pin = act('📌', n.pinned ? tr('Sabitlemeyi kaldır') : tr('Okunanların en üstüne sabitle'), () => api.pin(n.id, !n.pinned), n.pinned ? 'an-pin on' : 'ghost an-pin');
    pin.dataset.px = 'pin';
    pin.setAttribute('aria-pressed', String(n.pinned));
    return h('article', { class: 'an-card an-' + n.kind + (n.read ? '' : ' unread') + (n.pinned ? ' pinned' : ''), 'data-id': n.id }, [
      h('span', { class: 'an-ico', text: ICON[n.kind], 'data-px': n.kind, 'aria-hidden': 'true' }),
      h('div', { class: 'an-main' }, [
        h('button', { type: 'button', class: 'an-hit', on: { click: () => activate(n) } }, [
          h('span', { class: 'an-top' }, [h('strong', { text: U.headline(n.kind, n.files) }), h('span', { class: 'an-dim', text: ago(n.ts) })]),
          h('span', { class: 'an-dim an-who', text: who(n) }),
          h('span', { class: 'an-snip', text: snippet(n) }),
        ]),
        q && q.answered ? h('p', { class: 'an-ans', text: tr('Cevabın: ') + q.answered }) : null,
        n.kind === 'perm' && n.perm.answered ? h('p', { class: 'an-ans', text: n.perm.answered + '.' }) : null,
        ask ? h('p', { class: 'an-ans', text: U.PERM_LEVEL_TEXT[n.perm.level] + tr(' Kalıcı izni sekmeye sağ tıklayıp İzin satırından geri alırsın.') }) : null,
        opts.length ? h('div', { class: 'an-acts an-opts', role: 'group', 'aria-label': tr('Cevap seçenekleri') }, opts) : null,
        writing ? ownForm(n) : null,
        acts.length ? h('div', { class: 'an-acts' }, acts) : null,
        errs[n.id] ? h('p', { class: 'an-err', role: 'alert', text: errs[n.id] }) : null,
      ]),
      h('div', { class: 'an-side' }, inToast ? [closeBtn(act('✕', tr('Kartı kapat (listede kalır)'), () => dropToast(n.id)))] : [
        pin,
        closeBtn(act('✕', tr('Bildirimi sil'), () => api.remove(n.id))),
      ]),
    ]);
  }

  function paintBell() {
    const q = notes.filter((n) => !n.read && (n.kind === 'question' || n.kind === 'perm')).length;
    const c = U.unreadCount(notes) + social().filter((n) => !n.read).length + (g.DCCliInstall ? g.DCCliInstall.waiting() : 0) + extras.size;
    badge.textContent = c > 99 ? '99+' : String(c);
    badge.hidden = c === 0;
    bell.classList.toggle('an-wait', q > 0);
    bell.title = tr('Bildirimler (') + c + tr(' okunmamış') + (q ? ', ' + q + tr(' bildirim cevap bekliyor') : '') + ')';
    bell.setAttribute('aria-label', bell.title);
  }
  function paintPanel() {
    if (panel.hidden) return;
    const keep = body.scrollTop;
    clear(head); clear(body);
    const other = social();
    const gr = U.groups(notes);
    const hb = (text, title, click) => h('button', { type: 'button', class: 'btn sm ghost', text, title, on: { click } });
    head.append(...[h('strong', { text: tr('Bildirimler') }), h('span', { class: 'dw-gap' }),
      gr.unread.length || other.some((n) => !n.read) ? hb(tr('Tümünü okundu yap'), tr('Hepsini okundu say'), () => { api.readAll(); if (soc().readAllInbox) soc().readAllInbox(); }) : null,
      gr.read.length ? hb(tr('Okunanları temizle'), tr('Sabitlenmemiş okunmuş bildirimleri sil'), () => api.clearRead()) : null].filter(Boolean)); // append(null) "null" yazar
    for (const make of extras.values()) body.appendChild(make());
    for (const id of installs()) body.appendChild(g.DCCliInstall.card(id));
    if (!notes.length && !other.length && !installs().length && !extras.size) body.appendChild(h('p', { class: 'an-empty', text: tr('Bildirim yok. Bir ajan işini bitirince ya da sana soru sorunca burada görünür.') }));
    const sec = (title, list) => { if (list.length) { body.appendChild(h('h4', { class: 'an-h', text: title })); for (const n of list) body.appendChild(card(n)); } };
    sec(tr('Yeni'), gr.unread);
    sec(tr('Sabitlenenler'), gr.pinned);
    sec(tr('Okunanlar'), gr.read);
    if (other.length) {
      body.appendChild(h('h4', { class: 'an-h', text: tr('Projeler ve arkadaşlar') }));
      for (const n of other) body.appendChild(h('button', { type: 'button', class: 'soc-inote' + (n.read ? '' : ' unread'), text: n.text, on: { click: () => soc().readInbox && soc().readInbox(n.id) } }));
    }
    body.scrollTop = keep;
    hint();
  }
  function paint() { keepFocus(paintAll); }
  function paintAll() {
    paintBell(); paintPanel();
    for (const t of Array.from(toasts.children)) {
      if (t.dataset.install) continue; // kendi kendini günceller (cli-install-ui.js)
      const n = notes.find((x) => x.id === t.dataset.id);
      if (!n || n.read) { dropToast(t.dataset.id); continue; }
      t.replaceChildren(card(n, true));
    }
  }
  function toggle(force) {
    const open = typeof force === 'boolean' ? force : panel.hidden;
    if (panel.hidden === !open) return;
    panel.hidden = !open;
    bell.setAttribute('aria-expanded', String(open));
    if (open) { clear(toasts); paintPanel(); body.scrollTop = 0; hint(); }
  }

  // ---------- Sağ üst kartlar ----------
  function dropToast(id) { const t = Array.from(toasts.children).find((x) => x.dataset.id === id); if (t) { clearTimeout(t._t); t.remove(); } }
  function toast(n) {
    if (!panel.hidden) return;
    const t = h('div', { class: 'an-toast', 'data-id': n.id }, [card(n, true)]);
    const ms = n.kind === 'question' || n.kind === 'perm' || n.kind === 'content' ? TOAST_LONG_MS : TOAST_MS;
    showToast(t, ms, () => drafts[n.id] || sending.has(n.id)); // yazarken kart kapanmaz
  }
  function showToast(t, ms, busy) {
    const arm = () => { clearTimeout(t._t); t._t = setTimeout(() => { if (busy && busy()) arm(); else t.remove(); }, ms); };
    t.addEventListener('pointerenter', () => clearTimeout(t._t));
    t.addEventListener('pointerleave', arm);
    t.addEventListener('focusin', () => clearTimeout(t._t));
    t.addEventListener('focusout', arm);
    toasts.prepend(t);
    while (toasts.children.length > TOAST_MAX) toasts.lastChild.remove();
    arm();
  }
  // CLI indirme/kurma aşaması değişti: kart yeniden gösterilir, liste ve sayaç yenilenir.
  function installsChanged(ids) {
    paint();
    for (const id of ids) {
      for (const t of Array.from(toasts.children)) if (t.dataset.install === id) { clearTimeout(t._t); t.remove(); }
      if (panel.hidden && installs().includes(id)) showToast(h('div', { class: 'an-toast', 'data-install': id }, [g.DCCliInstall.card(id)]), TOAST_LONG_MS);
    }
  }
  // Kart ekler (sağ üstte belirir, zilde durur); make null ise kaldırır.
  function setExtra(id, make) {
    for (const t of Array.from(toasts.children)) if (t.dataset.install === id) { clearTimeout(t._t); t.remove(); }
    if (make) extras.set(id, make); else extras.delete(id);
    paint();
    if (make && panel.hidden) showToast(h('div', { class: 'an-toast', 'data-install': id }, [make()]), 60000);
  }
  // Kullanıcı zaten o oturuma bakıyorsa düz bir yanıt için kart çıkarılmaz (içerik, soru ve hata yine çıkar).
  function watching(n) {
    const st = g.DCSessionTabs && g.DCSessionTabs._state();
    const act = st && st.slots && st.slots[n.slot] ? st.slots[n.slot].active : '';
    return document.hasFocus() && document.getElementById('view-console').classList.contains('active') && (!n.sid || act === n.sid);
  }
  api.onChanged((p) => {
    notes = p && Array.isArray(p.notes) ? p.notes : [];
    W.sync(notes); // açık dosya pencereleri silinen dosyaları göstermesin
    const n = p && p.fresh ? notes.find((x) => x.id === p.fresh) : null;
    if (n && n.kind === 'done' && !n.files.length && watching(n)) { api.read(n.id, true); return; }
    paint();
    if (n) toast(n);
  });

  // Zil: social-ui.js'in eski kutusu yerine bu liste açılır.
  bell.addEventListener('click', (e) => { e.stopImmediatePropagation(); toggle(); }, true);
  document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !bell.contains(e.target)) toggle(false); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { toggle(false); bell.focus(); } });

  // ---------- Ayarlar: program çalıştırma izni ----------
  const chk = h('input', { type: 'checkbox', id: 'anAllowRun' });
  chk.addEventListener('change', async () => {
    const res = await api.setAllowRun(chk.checked).catch(() => null);
    allowRun = res && res.ok ? res.allowRun : allowRun;
    chk.checked = allowRun; paint();
  });
  const setSec = h('section', { class: 'an-set' }, [
    h('h4', { text: tr('Bildirimler') }),
    h('label', { class: 'an-setrow' }, [chk, h('span', { text: tr('Ajanın hazırladığı programları bildirimden çalıştırabileyim') })]),
    h('p', { class: 'an-dim', text: tr('Kapalıyken "Çalıştır" düğmesi çıkmaz; dosyalar yine okunur ve klasörde gösterilir. Hiçbir program sen düğmeye basmadan çalışmaz.') }),
  ]);
  function mountSettings() {
    const perm = document.querySelector('#settingsModal .st-setperm');
    if (perm && !setSec.isConnected) perm.before(setSec);
  }
  const modal = document.getElementById('settingsModal');
  if (modal) new MutationObserver(mountSettings).observe(modal, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
  api.settings().then((v) => { allowRun = !!(v && v.allowRun); chk.checked = allowRun; paint(); }).catch(() => {});

  g.DCNotesUI = { paint, setExtra, installsChanged, toggle, _toast: toast, _notes: () => notes };
  api.list().then((l) => { notes = Array.isArray(l) ? l : []; paint(); }).catch(() => {});
  paintBell();
})(window);
