'use strict';
// Sosyal profil arayüzü (yerel dilim): Profil sekmesinde favori 10 müzik + projeler/yapılacaklar,
// üst çubukta bildirim zili (rozet) ve kutusu. Ağ ve token yok. Tüm metin textContent; innerHTML yok.
// Bağımlılıklar: window.dc.social, DCSocial, YT (yt-utils), DCPlayerBridge (müziği kendi oynatıcında açar).
(function () {
  const SU = window.DCSocial;
  const root = document.getElementById('view-profil');
  if (!SU || !root) return;
  const api = () => (window.dc && window.dc.social) || null;
  let state = SU.emptyState();
  let ready = false;
  let saveTimer = 0;
  const el = {};
  const YTU = () => window.DCYt;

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
  const now = () => Date.now();

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { if (api()) api().save(state).catch(() => {}); }, 300);
  }
  function commit(next) { state = SU.sanitizeSocial(next); persist(); renderAll(); }
  function say(text, bad) {
    el.msg.textContent = text || '';
    el.msg.classList.toggle('is-bad', !!bad);
  }
  function apply(res) {
    if (res && res.error) { say(res.error, true); return false; }
    say('');
    commit(res && res.state ? res.state : res);
    return true;
  }

  // ---- Favori müzikler ----
  function playTrack(t) {
    const br = window.DCPlayerBridge;
    if (!br || !br.load) { say(tr('Oynatıcı hazır değil.'), true); return; }
    // Çalan müzik varsa kesilmeden önce uygulama içi onay.
    if (br.localPlaying && br.localPlaying()) { askConfirm(tr('Çalan müzik kesilsin ve "') + (t.title || t.id) + tr('" kendi oynatıcında açılsın mı?'), () => start(t, br)); return; }
    start(t, br);
  }
  function start(t, br) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(t.id) || !br.load(t.id, 0)) { say(tr('Parça açılamadı.'), true); return; }
    const tab = document.getElementById('tab-music');
    if (tab) tab.click();
  }
  function askConfirm(text, onYes) {
    const back = h('div', { class: 'st-back' });
    const close = () => back.remove();
    back.appendChild(h('div', { class: 'st-dlg soc-confirm', role: 'dialog', 'aria-modal': 'true' }, [
      h('p', { text }),
      h('div', { class: 'soc-row' }, [
        h('button', { type: 'button', class: 'btn sm primary', text: tr('Evet'), on: { click: () => { close(); onYes(); } } }),
        h('button', { type: 'button', class: 'btn sm', text: tr('Vazgeç'), on: { click: close } }),
      ]),
    ]));
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    document.body.appendChild(back);
  }
  function renderTracks() {
    clear(el.tracks);
    el.trackCount.textContent = state.tracks.length + ' / ' + SU.LIMITS.tracks;
    if (!state.tracks.length) el.tracks.appendChild(h('li', { class: 'soc-empty', text: tr('Henüz favori müzik yok. YouTube video bağlantısı ekleyin.') }));
    state.tracks.forEach((t, i) => {
      el.tracks.appendChild(h('li', { class: 'soc-track' }, [
        h('span', { class: 'soc-n', text: String(i + 1) }),
        h('button', { type: 'button', class: 'btn sm soc-play', title: tr('Kendi oynatıcında aç'), text: '▶ ' + (t.title || 'YouTube ' + t.id), on: { click: () => playTrack(t) } }),
        h('button', { type: 'button', class: 'btn sm ghost', 'aria-label': tr('Favoriden çıkar'), title: tr('Çıkar'), text: '×', on: { click: () => commit(SU.removeTrack(state, t.id)) } }),
      ]));
    });
  }

  // ---- Projeler ----
  const colorOpen = new Set();   // renk seçici açık görevler (pid/tid)
  const subOpen = new Set();     // alt görev kutusu açık görevler
  const btn = (text, cls, label, onClick, title) => h('button', { type: 'button', class: 'btn soc-btn ' + (cls || ''), text, 'aria-label': label || undefined, title: title || label || undefined, on: { click: onClick } });

  function renderTodo(p, t) {
    const claimed = t.state === 'doneClaimed';
    const key = p.id + '/' + t.id;
    const info = SU.URGENCY_INFO[t.urgency] || SU.URGENCY_INFO.normal;
    const text = h('span', { class: 'soc-ttext', text: t.text });
    if (t.color) text.setAttribute('data-color', SU.COLORS[t.color]);
    const row = h('div', { class: 'soc-trow' }, [
      btn('📌', 'soc-ic' + (t.pinned ? ' on' : ''), t.pinned ? tr('Sabitlemeyi kaldır') : tr('Görevi sabitle'), () => apply(SU.toggleTodoPin(state, p.id, t.id))),
      btn(info.icon, 'soc-ic soc-urg soc-urg-' + t.urgency, tr('Aciliyet: ') + info.label + tr(' (değiştirmek için bas)'), () => apply(SU.cycleUrgency(state, p.id, t.id)), tr('Aciliyet: ') + info.label),
      text,
      h('span', { class: 'soc-acts' }, [
        btn('🎨', 'soc-ic soc-colorb', tr('Yazı rengi'), () => { colorOpen.has(key) ? colorOpen.delete(key) : colorOpen.add(key); renderProjects(); }, tr('Yazı rengini seç')),
        btn(tr('＋ alt'), 'soc-ic soc-altb', tr('Alt görev ekle'), () => { subOpen.has(key) ? subOpen.delete(key) : subOpen.add(key); renderProjects(); }, tr('Alt görev ekle')),
        claimed ? h('span', { class: 'soc-by', text: '🏁 ' + (t.by || tr('Sen')) }) : null,
        !claimed ? btn(tr('Bitirdim'), '', '', () => apply(SU.claimDone(state, p.id, t.id, '', now()))) : null,
        claimed ? btn(tr('Mergele'), 'primary', '', () => askConfirm('"' + t.text + tr('" birleştirildi sayılsın mı? (Bu, yalnızca uygulamadaki kaydı günceller; depoda işlem yapmaz.)'), () => apply(SU.mergeTodo(state, p.id, t.id, true, now()))), tr('Yalnız sen, açıkça: bu görevi birleştirildi say')) : null,
        claimed ? btn(tr('Reddet'), 'ghost', '', () => apply(SU.rejectTodo(state, p.id, t.id, now()))) : null,
        btn('×', 'soc-ic', tr('Görevi sil'), () => commit(SU.removeTodo(state, p.id, t.id)), tr('Sil')),
      ]),
    ]);
    const li = h('li', { class: 'soc-todo' + (claimed ? ' is-done' : '') + (t.pinned ? ' is-pinned' : '') }, [row]);
    if (colorOpen.has(key)) {
      const sw = h('div', { class: 'soc-swatches', role: 'group', 'aria-label': tr('Yazı rengi seç') }, [
        h('button', { type: 'button', class: 'soc-sw soc-sw-def' + (t.color ? '' : ' on'), 'aria-label': tr('Varsayılan renk'), title: tr('Varsayılan'), text: '∅', on: { click: () => apply(SU.setTodoColor(state, p.id, t.id, '')) } }),
      ]);
      for (const k of Object.keys(SU.COLORS)) {
        const b = h('button', { type: 'button', class: 'soc-sw' + (t.color === k ? ' on' : ''), 'aria-label': SU.COLOR_NAMES[k], title: SU.COLOR_NAMES[k], on: { click: () => apply(SU.setTodoColor(state, p.id, t.id, k)) } });
        b.style.background = SU.COLORS[k];
        sw.appendChild(b);
      }
      li.appendChild(sw);
    }
    if (t.subs.length || subOpen.has(key)) {
      const subs = h('ul', { class: 'soc-subs' });
      for (const sub of t.subs) {
        const cb = h('input', { type: 'checkbox', 'aria-label': sub.text, on: { change: () => apply(SU.toggleSub(state, p.id, t.id, sub.id)) } });
        cb.checked = sub.done;
        subs.appendChild(h('li', { class: 'soc-sub' + (sub.done ? ' is-done' : '') }, [cb, h('span', { class: 'soc-ttext', text: sub.text }), btn('×', 'soc-ic', tr('Alt görevi sil'), () => commit(SU.removeSub(state, p.id, t.id, sub.id)), tr('Sil'))]));
      }
      if (subOpen.has(key)) {
        const inp = h('input', { type: 'text', class: 'pt-in soc-in', maxlength: String(SU.LIMITS.todo), placeholder: tr('Alt görev…'), 'aria-label': tr('Alt görev metni') });
        const go = () => { apply(SU.addSub(state, p.id, t.id, inp.value)); };
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        subs.appendChild(h('li', { class: 'soc-sub soc-subadd' }, [inp, btn(tr('Ekle'), '', '', go)]));
      }
      li.appendChild(subs);
    }
    return li;
  }

  // Seçilen yazı renkleri panel zemininde okunur kalsın (WCAG 4.5:1).
  function paintColors() {
    for (const n of el.projects.querySelectorAll('[data-color]')) {
      const bg = getComputedStyle(n.closest('.soc-project') || el.projects).backgroundColor;
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(bg);
      const hex = m ? '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('') : '#101020';
      n.style.color = SU.ensureContrast(n.getAttribute('data-color'), hex, 4.5);
    }
  }

  function renderProjects() {
    clear(el.projects);
    if (!state.projects.length) el.projects.appendChild(h('p', { class: 'soc-empty', text: tr('Henüz proje yok. Yukarıdan ekleyin; ya da Git sekmesinde sıfırdan yaratın.') }));
    for (const p of SU.pinFirst(state.projects)) {
      const url = SU.repoUrl(p.repo);
      const head = h('div', { class: 'soc-phead' }, [
        h('div', { class: 'soc-ptitles' }, [
          h('h4', { class: 'soc-pname', text: p.name }),
          h('span', { class: 'soc-repo', text: p.repo ? p.repo.owner + '/' + p.repo.name : tr('depo bağlı değil'), title: url || '' }),
        ]),
        h('span', { class: 'soc-acts' }, [
          btn('📌', 'soc-ic' + (p.pinned ? ' on' : ''), p.pinned ? tr('Proje sabitlemesini kaldır') : tr('Projeyi sabitle'), () => commit(SU.toggleProjectPin(state, p.id))),
          btn('🗑', 'soc-ic', p.name + tr(' projesini sil'), () => askConfirm('"' + p.name + tr('" projesi silinsin mi?'), () => commit(SU.removeProject(state, p.id))), tr('Projeyi sil')),
        ]),
      ]);
      const open = SU.pinFirst(p.todos.filter((t) => t.state !== 'merged'));
      const done = SU.doneList(p);
      const list = h('ul', { class: 'soc-todos' }, open.map((t) => renderTodo(p, t)));
      const input = h('input', { type: 'text', class: 'pt-in soc-in', maxlength: String(SU.LIMITS.todo), placeholder: tr('Yeni görev…'), 'aria-label': p.name + tr(' için yeni görev') });
      const add = () => { apply(SU.addTodo(state, p.id, input.value, now())); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      const kids = [head, p.desc ? h('p', { class: 'soc-desc', text: p.desc }) : null, list,
        h('div', { class: 'soc-newtodo' }, [input, btn(tr('Görev ekle'), 'primary', '', add)])];
      if (url) kids.push(h('p', { class: 'soc-link' }, [h('span', { text: tr('Depo: ') + url })]));
      if (done.length) kids.push(h('div', { class: 'soc-donebox' }, [h('h5', { class: 'soc-h4', text: tr('Yapılanlar (') + done.length + ')' }), h('ul', { class: 'soc-todos' }, done.map((t) => h('li', { class: 'soc-todo is-merged' }, [h('span', { class: 'soc-ttext', text: '✔ ' + t.text })])))]));
      el.projects.appendChild(h('section', { class: 'soc-project' + (p.pinned ? ' is-pinned' : '') }, kids));
    }
    paintColors();
  }

  // ---- Bildirim zili ----
  function renderBell() {
    if (!el.bell) return;
    const n = SU.unreadCount(state);
    el.badge.textContent = SU.badgeText(n);
    el.badge.hidden = n === 0;
    el.bell.setAttribute('aria-label', tr('Bildirimler, ') + n + tr(' okunmamış'));
    el.bell.title = tr('Bildirimler (') + n + tr(' okunmamış)');
    if (window.DCNotesUI) window.DCNotesUI.paint(); // rozet ve liste ajan bildirimleriyle ortak
  }
  function renderInbox() {
    if (!el.panel || el.panel.hidden) return;
    clear(el.panel);
    el.panel.appendChild(h('div', { class: 'soc-ihead' }, [
      h('strong', { text: tr('Bildirimler') }),
      h('button', { type: 'button', class: 'btn sm ghost', text: tr('Tümünü okundu yap'), on: { click: () => commit(SU.markAllRead(state)) } }),
    ]));
    if (!state.inbox.length) el.panel.appendChild(h('p', { class: 'soc-empty', text: tr('Bildirim yok.') }));
    for (const n of state.inbox) {
      el.panel.appendChild(h('button', { type: 'button', class: 'soc-inote' + (n.read ? '' : ' unread'), on: { click: () => commit(SU.markRead(state, n.id)) } }, [
        h('span', { class: 'soc-iic', text: SU.ICONS[n.type] || 'ℹ' }),
        h('span', { text: n.text }),
      ]));
    }
  }
  function toggleInbox(force) {
    const open = typeof force === 'boolean' ? force : el.panel.hidden;
    el.panel.hidden = !open;
    el.bell.setAttribute('aria-expanded', String(open));
    if (open) renderInbox();
  }
  function addBell() {
    const sb = document.getElementById('settingsBtn');
    if (!sb || !sb.parentNode || el.bell) return;
    el.badge = h('span', { class: 'chat-badge soc-badge', hidden: true });
    el.bell = h('button', { type: 'button', id: 'inboxBtn', class: 'btn sm', 'aria-haspopup': 'true', 'aria-expanded': 'false', on: { click: () => toggleInbox() } }, [
      h('span', { text: '🛎 ' }), h('span', { class: 'lbl', text: tr('Bildirimler') }), el.badge,
    ]);
    el.panel = h('div', { class: 'soc-inbox', role: 'region', 'aria-label': tr('Bildirim kutusu'), hidden: true });
    sb.parentNode.insertBefore(el.bell, sb);
    document.body.appendChild(el.panel);
    document.addEventListener('pointerdown', (e) => { if (!el.panel.hidden && !el.panel.contains(e.target) && !el.bell.contains(e.target)) toggleInbox(false); }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.panel.hidden) toggleInbox(false); });
  }

  // ---- Profil sekmesi bölümü ----
  function build() {
    const wrap = root.querySelector('.profil-wrap') || root;
    el.tracks = h('ol', { class: 'soc-tracks' });
    el.trackCount = h('span', { class: 'soc-count' });
    const urlIn = h('input', { type: 'text', class: 'pt-in soc-in', placeholder: tr('YouTube video bağlantısı'), 'aria-label': tr('Favori müzik bağlantısı') });
    const titleIn = h('input', { type: 'text', class: 'pt-in soc-in', maxlength: String(SU.LIMITS.title), placeholder: tr('Başlık (isteğe bağlı)'), 'aria-label': tr('Favori müzik başlığı') });
    const addT = () => { if (apply(SU.addTrack(state, urlIn.value, titleIn.value, YTU()))) { urlIn.value = ''; titleIn.value = ''; } };
    urlIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') addT(); });

    el.projects = h('div', { class: 'soc-projects' });
    const pn = h('input', { type: 'text', class: 'pt-in soc-in', maxlength: String(SU.LIMITS.name), placeholder: tr('Proje adı'), 'aria-label': tr('Proje adı') });
    const pd = h('input', { type: 'text', class: 'pt-in soc-in', maxlength: String(SU.LIMITS.desc), placeholder: tr('Kısa açıklama'), 'aria-label': tr('Proje açıklaması') });
    const pr = h('input', { type: 'text', class: 'pt-in soc-in', placeholder: tr('GitHub deposu: sahip/ad (isteğe bağlı)'), 'aria-label': tr('GitHub deposu') });
    const addP = () => { if (apply(SU.addProject(state, pn.value, pd.value, pr.value))) { pn.value = ''; pd.value = ''; pr.value = ''; } };
    el.msg = h('p', { class: 'profil-msg', role: 'status' });
    el.acc = h('div', { class: 'soc-acc' });

    wrap.appendChild(h('section', { class: 'soc-sec', id: 'socMusic' }, [
      h('h3', { class: 'profil-h' }, [h('span', { text: tr('Favori müzikler ') }), el.trackCount]),
      el.tracks,
      h('div', { class: 'soc-row' }, [urlIn, titleIn, h('button', { type: 'button', class: 'btn sm', text: tr('Ekle'), on: { click: addT } })]),
    ]));
    wrap.appendChild(h('section', { class: 'soc-sec', id: 'socProjects' }, [
      h('div', { class: 'soc-thead' }, [h('h3', { class: 'profil-h soc-title', text: tr('Projelerim ve yapılacaklar') }), el.acc]),
      h('p', { class: 'soc-note', text: tr('Projeler burada listelenir. GitHub hesabını bağlarsan Git sekmesi açılır; değişiklikleri görür, commit ve push yapabilirsin. Giriş GitHub CLI ile senin terminalinde yapılır: uygulama token görmez, istemez ve saklamaz. Yazan her Git işlemi önce ne yapacağını gösterir ve izin ister. "Mergele" yalnızca uygulamadaki kaydı günceller.') }),
      h('form', { class: 'soc-addp', 'aria-label': tr('Yeni proje'), on: { submit: (e) => { e.preventDefault(); addP(); } } }, [
        h('div', { class: 'soc-addp-t', text: tr('Yeni proje') }),
        h('div', { class: 'soc-addp-row' }, [pn, pd, pr, h('button', { type: 'submit', class: 'btn soc-btn primary', text: tr('Proje ekle') })]),
      ]),
      el.projects,
    ]));
    wrap.appendChild(el.msg);
  }

  // GitHub hesabı: durum git-ui.js'ten gelir (gh auth status). Bağlan = kullanıcının kendi terminalinde gh auth login --web.
  function renderAcc() {
    if (!el.acc) return;
    clear(el.acc);
    const st = window.DCGitUI && window.DCGitUI.status ? window.DCGitUI.status() : null;
    if (st && st.auth === 'in') {
      el.acc.appendChild(h('span', { class: 'soc-accok', text: 'GitHub: @' + st.user + tr(' ✓ bağlı') }));
      el.acc.appendChild(btn(tr('Git sekmesini aç'), '', () => { const t = document.getElementById('tab-git'); if (t) t.click(); }));
      return;
    }
    el.acc.appendChild(h('span', { class: 'soc-accoff', text: st && st.auth === 'missing' ? tr('GitHub CLI (gh) yüklü değil') : tr('GitHub hesabı bağlı değil') }));
    el.acc.appendChild(btn(st && st.auth === 'missing' ? tr('Kurulum talimatı') : tr('GitHub\'a bağlan'), 'primary', async () => {
      const g = window.dc && window.dc.git;
      if (!g) return;
      const r = await g.login();
      if (r && r.ok) say(tr('Terminal penceresi açıldı: orada gh giriş adımlarını tamamla, sonra buraya dönüp "Yenile"ye bas.'));
      else { say((r && r.error) || tr('Açılamadı.'), true); if (r && r.instruction && window.DCGitUI) window.DCGitUI.showInstruction(r.instruction); }
    }));
    el.acc.appendChild(btn(tr('Yenile'), '', async () => { if (window.DCGitUI) await window.DCGitUI.refresh(); }));
  }
  window.addEventListener('dc-git-account', renderAcc);
  function renderAll() { renderTracks(); renderProjects(); renderBell(); renderInbox(); renderAcc(); }

  build();
  addBell();
  renderAll();
  const a = api();
  if (a) {
    a.get().then((st) => { state = SU.sanitizeSocial(st); ready = true; renderAll(); }, () => { ready = true; });
  }
  window.DCSocialUI = {
    render: renderAll, _state: () => state, _ready: () => ready,
    // Bildirim listesi arkadaş/proje bildirimlerini buradan okur (agent-notice-ui.js).
    inbox: () => state.inbox, readInbox: (id) => commit(SU.markRead(state, id)), readAllInbox: () => commit(SU.markAllRead(state)),
    // Git sekmesi yeni depo açınca projeyi listeye ekler (sınır/doğrulama DCSocial'da).
    addProject: (name, desc, repoText) => apply(SU.addProject(state, name, desc, repoText)),
  };
})();
