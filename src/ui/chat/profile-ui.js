'use strict';
// Profil sekmesi (#view-profil): büyük poz kartı, ad / seviye / XP / ortalama günlük token, hızlı düğmeler,
// poz seçici (10'luk ızgara) ve görünüm (sabit skin) seçici.
// Bağımlılıklar (window üzerinden): dc.progress, dc.vitrin, DCProfile, DCProfileArt, DCSkins, DCAccountsUI,
// DCProgressUI, Mascots (DCProfileArt içinden). Yoksa sessizce çıkar.
// Güvenlik: innerHTML/insertAdjacentHTML YOK; tüm metinler textContent. Animasyon: yalnız sekme görünürken,
// prefers-reduced-motion'da hiç yok (t=0 sabit kare). Gizli sekmede döngü durur.
(function () {
  const PD = window.DCProfile;
  const PA = window.DCProfileArt;
  const root = document.getElementById('view-profil');
  if (!PD || !PA || !root) return;

  const DC = () => window.dc || {};
  const RM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(RM && RM.matches);
  const LS_NAME = 'dc.chat.name';        // chat-ui.js LS.name ile aynı anahtar
  const DEFAULT_NAME = tr('Şövalye');
  const FRAME_MS = 1000 / 60 - 1;        // akıcı pozlar; hızlı ekranlarda 60 kareyle sınırlı
  const CLASSIC_FRAME_MS = 160;          // düşük grafik kalitesi: ~6 kare/sn
  const REASON = { pose_locked: tr('Bu poz henüz kilitli.'), bad_pose: tr('Geçersiz poz.'), bad_look: tr('Geçersiz görünüm.') };

  const S = { prog: null, vit: null, profile: PD.sanitizeProfile(null), loopId: 0, last: 0, msgTimer: 0 };
  const el = { poses: [] };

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

  // ---- Yapı (bir kez kurulur) ----
  function build() {
    el.canvas = h('canvas', { class: 'profil-canvas', width: PA.W, height: PA.H, role: 'img', 'aria-label': tr('Profil pozu') });
    el.name = h('h2', { class: 'profil-name' });
    el.level = h('span', { class: 'profil-level' });
    el.xpFill = h('div', { class: 'profil-xp-fill' });
    el.xpBar = h('div', { class: 'profil-xp', role: 'progressbar', 'aria-label': tr('Seviye ilerlemesi'), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, [el.xpFill]);
    el.xpText = h('span', { class: 'profil-xp-text' });
    el.tokens = h('span', { class: 'profil-tokens' });
    // Oturum süreleri: toplam (her zaman) ve şimdi (yalnız çevrimiçiyken)
    el.sessTot = h('span', { class: 'profil-tokens' });
    el.sessNow = h('span', { class: 'profil-tokens' });
    el.sessNow.hidden = true;
    const hero = h('div', { class: 'profil-hero' }, [
      h('div', { class: 'profil-frame' }, [el.canvas]),
      h('div', { class: 'profil-id' }, [
        el.name,
        h('div', { class: 'profil-stats' }, [el.level, el.xpBar, el.xpText, el.tokens, el.sessTot, el.sessNow]),
      ]),
    ]);

    const quick = h('div', { class: 'profil-quick' }, [
      [tr('Hesaplar'), openAccounts], [tr('Beceriler'), openSkills], [tr('Ayarlar'), openSettings], [tr('Karakter'), openChar], [tr('Vitrin'), openVitrin],
    ].map(([t, fn]) => h('button', { type: 'button', class: 'btn profil-btn', text: t, on: { click: fn } })));

    const grid = h('div', { class: 'profil-grid', role: 'group', 'aria-label': tr('Poz seç') });
    for (const p of PD.POSES) {
      const cv = h('canvas', { class: 'profil-pose-canvas', width: PA.W, height: PA.H, 'aria-hidden': 'true' });
      const lock = h('span', { class: 'profil-pose-lock' });
      const btn = h('button', { type: 'button', class: 'profil-pose', 'aria-pressed': 'false', title: p.desc, on: { click: () => choose(p.id) } }, [
        cv, h('span', { class: 'profil-pose-name', text: p.name }), lock,
      ]);
      el.poses.push({ id: p.id, level: p.level, btn, cv, lock });
      grid.appendChild(btn);
    }

    el.kSel = h('select', { class: 'profil-sel', id: 'profilSelK', on: { change: onLookChange } });
    el.cSel = h('select', { class: 'profil-sel', id: 'profilSelC', on: { change: onLookChange } });
    const look = h('div', { class: 'profil-look' }, [
      h('h3', { class: 'profil-h', text: tr('Görünüm (profil ve vitrin için sabit)') }),
      h('label', { class: 'profil-lbl' }, [h('span', { text: tr('Şövalye') }), el.kSel]),
      h('label', { class: 'profil-lbl' }, [h('span', { text: tr('Tavuk') }), el.cSel]),
    ]);

    el.msg = h('p', { class: 'profil-msg', role: 'status' });
    root.appendChild(h('div', { class: 'profil-wrap' }, [
      hero,
      quick,
      h('h3', { class: 'profil-h', text: tr('Poz seç') }),
      grid,
      look,
      el.msg,
    ]));
  }

  function say(text, bad) {
    el.msg.textContent = text;
    el.msg.classList.toggle('is-bad', !!bad);
    clearTimeout(S.msgTimer);
    if (!bad) S.msgTimer = setTimeout(() => { el.msg.textContent = ''; }, 2500);
  }

  // ---- Veri ----
  function currentName() {
    let n = '';
    try { n = localStorage.getItem(LS_NAME) || ''; } catch (_) { n = ''; }
    n = n.trim().slice(0, 40);
    return n || DEFAULT_NAME;
  }
  // Gösterilecek görünüm: profil görünümü doluysa o, boşsa seçili karakter.
  function effLook() {
    const st = S.prog && S.prog.state ? S.prog.state : {};
    const sk = st.skin || {};
    return { k: S.profile.look.k || sk.knight || 'klasik', c: S.profile.look.c || sk.chicken || 'klasik' };
  }
  const fmtNum = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString(DCI18n.locale()) : '—');

  // want: akıcı çizimin ölçeği (kart 3, küçük resim 2)
  function drawInto(canvas, poseId, look, t, want) {
    const ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null, n = PA.detail(want);
    if (!ctx) return;
    if (canvas.width !== PA.W * n) { canvas.width = PA.W * n; canvas.height = PA.H * n; }
    PA.drawPose(ctx, poseId, look, t, n);
  }
  function drawCard(t) { drawInto(el.canvas, S.profile.pose, effLook(), reduced() ? 0 : t, 3); }

  // ---- Görünüm: açık skin listeleri ----
  function skinChoices(who) {
    const st = S.prog && S.prog.state ? S.prog.state : {};
    const unlocked = st.unlocked || {};
    const ids = who === 'chicken' ? unlocked.chickenSkins : unlocked.knightSkins;
    const list = (window.DCSkins && window.DCSkins[who]) || [];
    const names = new Map(list.map((s) => [s.id, s.name || s.id]));
    const out = [['', tr('Seçili karakteri kullan')]];
    for (const id of Array.isArray(ids) ? ids : []) if (typeof id === 'string') out.push([id, names.get(id) || id]);
    return out;
  }
  function fillSel(sel, who, current) {
    const opts = skinChoices(who);
    const key = JSON.stringify(opts);
    if (sel.dataset.key !== key) {
      sel.dataset.key = key;
      while (sel.firstChild) sel.removeChild(sel.firstChild);
      for (const [v, t] of opts) sel.appendChild(h('option', { value: v, text: t }));
    }
    sel.value = opts.some(([v]) => v === (current || '')) ? (current || '') : '';
  }

  // ---- Çizim durumu ----
  function render() {
    const st = S.prog && S.prog.state ? S.prog.state : null;
    const info = S.prog && S.prog.info ? S.prog.info : null;
    const lv = st && Number.isFinite(st.level) ? Math.max(1, Math.floor(st.level)) : 1;
    el.name.textContent = currentName();
    el.level.textContent = tr('Seviye ') + lv;
    const pct = info && Number.isFinite(info.pct) ? Math.max(0, Math.min(1, info.pct)) : 0;
    el.xpFill.style.width = Math.round(pct * 100) + '%';
    el.xpBar.setAttribute('aria-valuenow', String(Math.round(pct * 100)));
    el.xpText.textContent = info && info.need ? info.into + ' / ' + info.need + tr(' XP (sonraki seviye)') : (info ? tr('En yüksek seviye') : '');
    el.tokens.textContent = tr('Ortalama günlük token: ≈ ') + fmtNum(S.vit && S.vit.avgDailyTokens);

    const look = effLook();
    for (const it of el.poses) {
      const open = PD.poseUnlocked(it.id, lv);
      const sel = S.profile.pose === it.id;
      it.btn.disabled = !open;
      it.btn.setAttribute('aria-pressed', String(sel));
      it.btn.classList.toggle('is-selected', sel);
      it.btn.classList.toggle('is-locked', !open);
      it.lock.textContent = open ? '' : tr('🔒 Seviye ') + it.level;
      drawInto(it.cv, it.id, look, 0, 2);
    }
    fillSel(el.kSel, 'knight', S.profile.look.k);
    fillSel(el.cSel, 'chicken', S.profile.look.c);
    if (!S.loopId) drawCard(0);
  }

  // ---- Eylemler ----
  async function choose(id) {
    const vg = DC().vitrin;
    if (!vg || typeof vg.setProfile !== 'function') return say(tr('Vitrin kullanılamıyor.'), true);
    const r = await vg.setProfile(id, S.profile.look.k, S.profile.look.c);
    if (!r || r.ok !== true) return say(REASON[r && r.reason] || tr('Poz seçilemedi.'), true);
    say(tr('Poz değişti.'));
  }
  async function onLookChange() {
    const vg = DC().vitrin;
    if (!vg || typeof vg.setProfile !== 'function') return say(tr('Vitrin kullanılamıyor.'), true);
    const k = el.kSel.value || null;
    const c = el.cSel.value || null;
    const r = await vg.setProfile(S.profile.pose, k, c);
    if (!r || r.ok !== true) return say(REASON[r && r.reason] || tr('Görünüm kaydedilemedi.'), true);
    say(tr('Görünüm kaydedildi.'));
  }
  function openAccounts() { if (window.DCAccountsUI && typeof window.DCAccountsUI.open === 'function') window.DCAccountsUI.open(); }
  function openSkills() { if (window.DCSessionTabs && window.DCSessionTabs.openSkills) window.DCSessionTabs.openSkills('left'); }
  function openSettings() { const b = document.getElementById('settingsBtn'); if (b) b.click(); }
  function openChar() { if (window.DCProgressUI && typeof window.DCProgressUI.open === 'function') window.DCProgressUI.open(); }
  function openVitrin() { const t = document.getElementById('tab-vitrin'); if (t) t.click(); }

  // ---- Oturum süreleri (chatSession): "Toplam: 12 sa 40 dk"; çevrimiçiyken "Şimdi: 35 dk" ----
  // Biçim: chat-store-ui.js fmtDur (chat-session-utils.fmtDuration ile aynı kurallar)
  function fmtSess(ms) {
    const u = window.DCChatStoreUI;
    return u && typeof u.fmtDur === 'function' ? u.fmtDur(ms) : '';
  }
  function renderSess() {
    const s = S.sess;
    el.sessTot.textContent = s ? tr('Toplam: ') + fmtSess(s.totalMs) : '';
    const on = !!(s && s.online);
    el.sessNow.hidden = !on;
    el.sessNow.textContent = on ? tr('Şimdi: ') + fmtSess(s.currentMs) : '';
  }
  function applySess(s) {
    if (!s || typeof s !== 'object') return;
    S.sess = { totalMs: Number(s.totalMs) || 0, currentMs: Number(s.currentMs) || 0, online: s.online === true };
    renderSess();
  }

  // ---- Veri akışı ----
  function applyVit(v) {
    if (!v || typeof v !== 'object') return;
    S.vit = v;
    S.profile = PD.sanitizeProfile(v.profile);
    render();
  }
  function applyProg(p) {
    if (!p || typeof p !== 'object') return;
    S.prog = p;
    render();
  }
  function refresh() {
    const dc = DC();
    if (dc.vitrin && typeof dc.vitrin.get === 'function') Promise.resolve(dc.vitrin.get()).then(applyVit, () => {});
    if (dc.progress && typeof dc.progress.get === 'function') Promise.resolve(dc.progress.get()).then(applyProg, () => {});
  }

  // ---- Animasyon döngüsü: yalnız görünür sekmede, reduced-motion değilse ----
  const isActive = () => root.classList.contains('active') && !document.hidden;
  function frame(now) {
    S.loopId = 0;
    if (!isActive() || reduced()) return;
    if (now - S.last >= (PA.detail(3) > 1 ? FRAME_MS : CLASSIC_FRAME_MS)) { S.last = now; drawCard(now / 1000); }
    S.loopId = requestAnimationFrame(frame);
  }
  function startLoop() {
    if (S.loopId || !isActive() || reduced()) return;
    S.loopId = requestAnimationFrame(frame);
  }
  function stopLoop() {
    if (S.loopId) cancelAnimationFrame(S.loopId);
    S.loopId = 0;
  }
  function onVisibility() {
    if (isActive()) { fitCanvas(); refresh(); drawCard(0); startLoop(); } else stopLoop();
  }

  // Kart boyutu: 64x56'nın 1, 3 ya da 6 katı (akıcı çizim 3 kat olduğundan pikseller eşit kalır); 900px ve dikey ekranda taşmaz (CSS max-width).
  function fitCanvas() {
    const avail = Math.max(PA.W, Math.min(root.clientWidth || window.innerWidth, window.innerWidth) - 96);
    const sc = [6, 3, 1].find((v) => avail >= PA.W * v) || 1;
    el.canvas.style.width = (PA.W * sc) + 'px';
    el.canvas.style.height = (PA.H * sc) + 'px';
  }

  build();
  fitCanvas();
  window.addEventListener('resize', fitCanvas);
  if (typeof MutationObserver === 'function') {
    new MutationObserver(onVisibility).observe(root, { attributes: true, attributeFilter: ['class'] });
  }
  document.addEventListener('visibilitychange', onVisibility);
  if (DC().vitrin && typeof DC().vitrin.onUpdate === 'function') DC().vitrin.onUpdate(applyVit);
  if (DC().progress && typeof DC().progress.onUpdate === 'function') DC().progress.onUpdate(applyProg);
  render();
  refresh();
  onVisibility();

  const CS = DC().chatSession;
  if (CS) {
    if (typeof CS.onEvent === 'function') CS.onEvent((ev) => { if (ev && ev.type === 'session') applySess(ev.state); });
    if (typeof CS.get === 'function') Promise.resolve(CS.get()).then(applySess, () => {});
  }

  window.DCProfileUI = { refresh, render };
})();
