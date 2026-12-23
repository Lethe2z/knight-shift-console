'use strict';
// Hesaplar penceresi (giriş/çıkış) ve açılış kurulum yardımcısı.
// Tüm DOM createElement/textContent ile kurulur; HTML metin olarak atanmaz.
// Parola, kod ya da token bu arayüze HİÇ girmez: giriş her aracın kendi komutuyla tarayıcıda yapılır.
// Bağımlılıklar: auth-utils.js (window.DCAuth) ve preload köprüsü (window.dc.auth).
(function () {
  if (!window.dc || !window.dc.auth || !window.DCAuth) return;
  const A = window.dc.auth;
  const C = window.DCAuth;

  const ERR_TEXT = Object.freeze({
    'cli-yok': 'CLI bulunamadı. Önce kurun.',
    'zaman-asimi': 'Zaman aşımına uğradı. Tekrar deneyin.',
    'hata': 'İşlem tamamlanamadı.',
    'mesgul': 'Bu sağlayıcıda başka bir işlem sürüyor.',
    'desteklenmiyor': 'Bu sağlayıcı için desteklenmiyor.',
    'onay-gerekli': 'Onay alınmadan çıkış yapılamaz.',
    'gecersiz': 'Resmî sayfa adresi geçersiz.',
    'acilamadi': 'Resmî sayfa açılamadı.',
    'yetkisiz': 'İstek reddedildi.',
  });
  const ICON = Object.freeze({ in: '✔', out: '○', missing: '✖', unknown: '?' });

  // Görünüm durumu. busy: çalışan sağlayıcı kimliği; installing: kurulumu çalışan kimlik.
  const st = {
    mode: 'accounts', views: [], loading: false, loadErr: false,
    busy: null, note: '', noteBad: false, confirm: null,
    plan: null, installing: null, helperMsg: '',
  };
  const ui = {};
  let helperChecked = false; // açılışta yardımcı en fazla bir kez

  // Küçük DOM yardımcısı. Özel anahtarlar: text, class, on (olay dinleyicileri).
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
  const errText = (r) => (r && typeof r.error === 'string' && Object.prototype.hasOwnProperty.call(ERR_TEXT, r.error) ? ERR_TEXT[r.error] : ERR_TEXT.hata);
  const nameOf = (id) => { const p = C.PROVIDERS.find((x) => x.id === id); return p ? p.name : id; };

  // Durum görünümünden kurulum/giriş planı. Görünüm yoksa plan boş döner (yanlış uyarı çıkmasın).
  function planFromViews(views) {
    if (!Array.isArray(views) || !views.length) return { show: false, missing: [], needLogin: [] };
    const detect = {};
    const status = {};
    for (const v of views) { detect[v.id] = v.state !== 'missing'; status[v.id] = v.state; }
    return C.helperPlan({ detect, status, dismissed: false });
  }

  // ---- Modal iskeleti ----
  function build() {
    ui.title = h('h2', { class: 'settings-title', id: 'accTitle', text: 'Hesaplar' });
    ui.body = h('div', { class: 'settings-body acc-body' });
    const head = h('div', { class: 'settings-head' }, [
      ui.title,
      h('button', { class: 'btn sm', type: 'button', 'aria-label': 'Kapat', text: '✕', on: { click: close } }),
    ]);
    const panel = h('div', { class: 'settings-panel acc-panel' }, [head, ui.body]);
    ui.modal = h('div', {
      id: 'accModal', class: 'settings-modal acc-modal', role: 'dialog', 'aria-modal': 'true',
      'aria-labelledby': 'accTitle', hidden: true,
    }, [panel]);
    ui.modal.addEventListener('mousedown', (e) => { if (e.target === ui.modal) close(); });
    ui.modal.addEventListener('keydown', onKey);
    document.body.appendChild(ui.modal);
  }

  // Esc kapatır; Tab modal içinde döner (odak dışarı kaçmaz).
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const f = Array.from(ui.modal.querySelectorAll('button:not([disabled])'));
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    const cur = document.activeElement;
    const outside = !ui.modal.contains(cur);
    if (e.shiftKey && (cur === first || outside)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (cur === last || outside)) { e.preventDefault(); first.focus(); }
  }

  function focusFirst() {
    if (!ui.modal) return;
    const b = ui.modal.querySelector('.acc-body button:not([disabled])');
    if (b) b.focus();
  }

  function close() {
    if (!ui.modal || ui.modal.hidden) return;
    ui.modal.hidden = true;
    st.confirm = null;
    st.note = '';
    if (ui.lastFocus && document.contains(ui.lastFocus) && ui.lastFocus.focus) ui.lastFocus.focus();
  }

  function ensureOpen() {
    if (!ui.modal) build();
    if (ui.modal.hidden) { ui.lastFocus = document.activeElement; ui.modal.hidden = false; }
  }

  // Hesaplar ekranı: durumu sorar ve yeniden çizer.
  async function refresh() {
    st.mode = 'accounts';
    st.loading = true;
    st.loadErr = false;
    render();
    try {
      const v = await A.status();
      st.views = Array.isArray(v) ? v : [];
    } catch (e) {
      st.views = [];
      st.loadErr = true;
    }
    st.loading = false;
    render();
    focusFirst();
  }

  function open() {
    ensureOpen();
    st.note = '';
    st.noteBad = false;
    refresh();
  }

  // ---- Hesaplar ----
  function btn(label, onClick, primary) {
    return h('button', {
      type: 'button',
      class: 'btn sm acc-btn' + (primary ? ' acc-primary' : ''),
      text: label,
      disabled: !!st.busy || !!st.installing,
      on: { click: onClick },
    });
  }

  function cardOf(v) {
    const kids = [h('div', { class: 'acc-card-head' }, [
      h('h3', { class: 'acc-name', text: v.name }),
      h('span', { class: 'acc-badge acc-st-' + v.state, text: (ICON[v.state] || '?') + ' ' + v.badge }),
    ])];
    if (v.email) kids.push(h('p', { class: 'acc-email', text: 'Hesap: ' + v.email }));
    const acts = [];
    if (v.state === 'missing') {
      kids.push(h('p', { class: 'acc-note', text: 'Bu araç kurulu değil.' }));
      acts.push(btn('Kurulum yardımı', () => showHelper(planFromViews(st.views)), false));
    } else {
      // Duruma göre tek anlamlı eylem: giriş yapılmışsa yalnızca çıkış (+ başka hesap);
      // giriş yok ya da bilinmiyorsa yalnızca giriş.
      if (v.state === 'in') {
        acts.push(btn('Çıkış yap', () => askConfirm(v, 'logout'), false));
        acts.push(btn('Başka hesapla gir', () => askConfirm(v, 'switch'), false));
      } else {
        acts.push(btn('Giriş yap', () => doLogin(v), true));
      }
    }
    kids.push(h('div', { class: 'acc-actions' }, acts));
    return h('section', { class: 'acc-card', 'aria-label': v.name }, kids);
  }

  // Çıkış için uygulama içi onay (window.confirm yok).
  function askConfirm(v, kind) {
    st.confirm = { v: v, kind: kind };
    st.note = '';
    render();
    const c = ui.modal.querySelector('.acc-cancel');
    if (c) c.focus();
  }

  function confirmBox() {
    const c = st.confirm;
    const yesText = c.kind === 'switch' ? 'Evet, çıkış yapıp yeniden gir' : 'Evet, çıkış yap';
    return h('div', { class: 'acc-confirm', role: 'alertdialog', 'aria-label': 'Çıkış onayı' }, [
      h('p', { class: 'acc-confirm-text', text: C.logoutConfirmText(c.v.name, c.v.email) }),
      h('div', { class: 'acc-actions' }, [
        h('button', {
          type: 'button', class: 'btn sm acc-btn acc-primary', text: yesText,
          on: { click: () => { const cc = st.confirm; st.confirm = null; doLogout(cc.v, cc.kind); } },
        }),
        h('button', {
          type: 'button', class: 'btn sm acc-btn acc-cancel', text: 'Vazgeç',
          on: { click: () => { st.confirm = null; render(); focusFirst(); } },
        }),
      ]),
    ]);
  }

  // İşlem bitince: durum yenilenir, sonuç notu gösterilir.
  async function done(r, okText) {
    st.busy = null;
    st.note = r && r.ok ? okText : errText(r);
    st.noteBad = !(r && r.ok);
    await refresh();
  }

  async function doLogin(v) {
    st.busy = v.id;
    st.note = 'Tarayıcıda giriş yapılıyor… bitince burası güncellenir.';
    st.noteBad = false;
    render();
    let r;
    try { r = await A.login(v.id); } catch (e) { r = { ok: false, error: 'hata' }; }
    await done(r, 'Giriş tamamlandı.');
  }

  async function doLogout(v, kind) {
    st.busy = v.id;
    st.note = 'Çıkış yapılıyor…';
    st.noteBad = false;
    render();
    let r;
    try { r = await A.logout(v.id, true); } catch (e) { r = { ok: false, error: 'hata' }; }
    if (!r || !r.ok) { await done(r); return; }
    if (kind === 'switch') { st.busy = null; await doLogin(v); return; }
    await done(r, 'Çıkış yapıldı.');
  }

  function render() {
    if (!ui.modal) return;
    if (st.mode === 'helper') { renderHelper(); return; }
    ui.title.textContent = 'Hesaplar';
    const body = ui.body;
    clear(body);
    body.appendChild(h('p', {
      class: 'acc-intro',
      text: 'Uygulama parolanı, kodunu ya da anahtarını hiç görmez; giriş her aracın kendi komutuyla tarayıcıda yapılır.',
    }));
    if (st.confirm) { body.appendChild(confirmBox()); return; }
    if (st.loading) { body.appendChild(h('p', { class: 'acc-note', text: 'Durum kontrol ediliyor…' })); return; }
    if (st.loadErr) body.appendChild(h('p', { class: 'acc-note acc-bad', text: 'Durum alınamadı. Kapatıp yeniden açmayı deneyin.' }));
    body.appendChild(h('div', { class: 'acc-cards' }, st.views.map(cardOf)));
    if (st.note) body.appendChild(h('p', { class: 'acc-note' + (st.noteBad ? ' acc-bad' : ''), role: 'status', text: st.note }));
    body.appendChild(h('p', {
      class: 'acc-foot',
      text: 'Gemini (agy) için giriş durumu sorgulanamaz; "bilinmiyor" görünür. Giriş ve çıkış yine çalışır.',
    }));
  }

  // ---- Kurulum yardımcısı ----
  function setHelperMsg(t) {
    st.helperMsg = t;
    if (ui.helperNote) ui.helperNote.textContent = t;
  }

  function selectNode(n) {
    const r = document.createRange();
    r.selectNodeContents(n);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  function copyCmd(text, pre) {
    const fail = () => { selectNode(pre); setHelperMsg('Kopyalanamadı: komut seçildi, Ctrl+C ile kopyalayın.'); };
    try {
      navigator.clipboard.writeText(text).then(() => setHelperMsg('Komut kopyalandı.'), fail);
    } catch (e) {
      fail();
    }
  }

  async function openOfficial(id) {
    let r;
    try { r = await A.openOfficial(id); } catch (e) { r = { ok: false, error: 'acilamadi' }; }
    setHelperMsg(r && r.ok ? 'Resmî sayfa tarayıcıda açıldı.' : errText(r));
  }

  async function runInstall(id, name) {
    st.installing = id;
    st.helperMsg = '';
    renderHelper();
    let r;
    try { r = await A.installRun(id); } catch (e) { r = { ok: false, error: 'hata' }; }
    st.installing = null;
    const msg = r && r.ok ? name + ': kurulum bitti. Durum yenilendi.' : name + ': kurulum başarısız (' + errText(r) + ').';
    try {
      const v = await A.status();
      if (Array.isArray(v) && v.length) { st.views = v; st.plan = planFromViews(v); }
    } catch (e) { /* eski plan kalır */ }
    renderHelper();
    setHelperMsg(msg);
  }

  function installCard(id) {
    const info = C.INSTALL_INFO[id] || {};
    const name = nameOf(id);
    const kids = [h('h3', { class: 'acc-name', text: name })];
    const acts = [];
    if (info.cmd) {
      const pre = h('pre', { class: 'acc-cmd' });
      pre.textContent = info.cmd;
      kids.push(pre);
      acts.push(h('button', {
        type: 'button', class: 'btn sm acc-btn', text: 'Komutu kopyala',
        disabled: !!st.installing, on: { click: () => copyCmd(info.cmd, pre) },
      }));
    } else {
      kids.push(h('p', { class: 'acc-note', text: 'Bu araç için uygulamada kurulum komutu tanımlı değil; resmî sayfadan kurun.' }));
    }
    if (C.runnableInstall(id)) {
      if (st.installing === id) kids.push(h('p', { class: 'acc-note', role: 'status', text: 'Kurulum çalışıyor… birkaç dakika sürebilir.' }));
      acts.push(h('button', {
        type: 'button', class: 'btn sm acc-btn', text: 'Bu komutu çalıştır',
        disabled: !!st.installing, on: { click: () => runInstall(id, name) },
      }));
    }
    acts.push(h('button', {
      type: 'button', class: 'btn sm acc-btn', text: 'Resmî sayfayı aç',
      disabled: !!st.installing, on: { click: () => openOfficial(id) },
    }));
    kids.push(h('div', { class: 'acc-actions' }, acts));
    return h('section', { class: 'acc-card', 'aria-label': name }, kids);
  }

  // Kurulu ama giriş yapılmamış: ikinci adım, Hesaplar ekranına geçer.
  function loginHint(id) {
    return h('section', { class: 'acc-card', 'aria-label': nameOf(id) }, [
      h('h3', { class: 'acc-name', text: nameOf(id) }),
      h('p', { class: 'acc-note', text: 'Kurulu, ama giriş yapılmamış.' }),
      h('div', { class: 'acc-actions' }, [
        h('button', {
          type: 'button', class: 'btn sm acc-btn acc-primary', text: 'Hesapları aç',
          disabled: !!st.installing, on: { click: () => refresh() },
        }),
      ]),
    ]);
  }

  function renderHelper() {
    if (!ui.modal) return;
    ui.title.textContent = 'Kurulum ve giriş';
    const body = ui.body;
    clear(body);
    const plan = st.plan || { missing: [], needLogin: [] };
    if (!plan.missing.length && !plan.needLogin.length) {
      body.appendChild(h('p', { class: 'acc-note', text: 'Eksik kurulum ya da giriş yok.' }));
    }
    if (plan.missing.length) {
      body.appendChild(h('p', {
        class: 'acc-intro',
        text: 'Kurulu olmayanlar: ' + plan.missing.map(nameOf).join(', ') + '. Komutu terminalde kendiniz çalıştırabilir ya da resmî sayfadan kurabilirsiniz. Uygulama kendiliğinden hiçbir komut çalıştırmaz.',
      }));
      for (const id of plan.missing) body.appendChild(installCard(id));
    }
    for (const id of plan.needLogin) body.appendChild(loginHint(id));
    ui.helperNote = h('p', { class: 'acc-note', role: 'status', text: st.helperMsg || '' });
    body.appendChild(ui.helperNote);
    body.appendChild(h('div', { class: 'acc-actions acc-foot-row' }, [
      h('button', { type: 'button', class: 'btn sm acc-btn', text: 'Bir daha gösterme', on: { click: dismissForever } }),
      h('button', { type: 'button', class: 'btn sm acc-btn', text: 'Sonra', on: { click: close } }),
    ]));
  }

  function showHelper(plan) {
    ensureOpen();
    st.mode = 'helper';
    st.plan = plan;
    st.confirm = null;
    st.note = '';
    st.helperMsg = '';
    renderHelper();
    focusFirst();
  }

  async function dismissForever() {
    let r;
    try { r = await A.helperDismiss(); } catch (e) { r = { ok: false }; }
    if (r && r.ok) { close(); return; }
    setHelperMsg('Tercih kaydedilemedi; bir sonraki açılışta yine gösterilebilir.');
  }

  // Açılışta bir kez: eksik CLI ya da giriş yoksa yardımcıyı gösterir. detectResult kullanılmaz:
  // kurulu/giriş bilgisi durum sorgusundan gelir (fake modda da tutarlı kalsın diye).
  async function maybeShowHelper() {
    if (helperChecked) return;
    helperChecked = true;
    try {
      const d = await A.helperGet();
      if (d && d.dismissed) return;
      const v = await A.status();
      st.views = Array.isArray(v) ? v : [];
      const plan = planFromViews(st.views);
      if (!plan.show) return;
      showHelper(plan);
    } catch (e) {
      /* yardımcı açılamazsa uygulama normal akar */
    }
  }

  // Üst çubukta "Hesaplar" düğmesi (ayarlar düğmesinin soluna).
  function mountButton() {
    const anchor = document.getElementById('settingsBtn');
    if (!anchor || document.getElementById('accBtn')) return;
    const b = h('button', {
      id: 'accBtn', class: 'btn sm', type: 'button', title: 'Hesaplar: giriş ve çıkış',
      'aria-label': 'Hesaplar', 'aria-haspopup': 'dialog', on: { click: () => open() },
    }, [h('span', { text: '👤 ' }), h('span', { class: 'lbl', text: 'Hesaplar' })]);
    anchor.parentNode.insertBefore(b, anchor);
  }

  mountButton();
  window.DCAccountsUI = { open, close, maybeShowHelper };
})();
