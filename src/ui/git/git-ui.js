'use strict';
// Git sekmesi arayüzü: depo listesi, durum, değişen dosyalar, renkli diff, geçmiş, sıfırdan proje/depo.
// Yalnız GitHub'a giriş yapılınca görünür. Yazan her işlem "İzin veriyorum" penceresinden geçer.
// Token yok, kabuk yok; tüm metin textContent (diff dahil), innerHTML yok. Bağımlılık: window.dc.git, DCGit, DCSocialUI.
(function () {
  const G = window.DCGit;
  const tab = document.getElementById('tab-git');
  const view = document.getElementById('view-git');
  const api = () => (window.dc && window.dc.git) || null;
  if (!G || !tab || !view || !api()) return;

  const S = { st: null, repos: [], sel: null, status: null, files: new Set(), diffFile: '', diff: null, commits: [], mode: 'changes', msg: '', busy: false, newOpen: false, note: '' };
  const el = {};

  function h(tag, attrs, kids) {
    const n = document.createElement(tag);
    const a = attrs || {};
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k === 'on') for (const ev of Object.keys(v)) n.addEventListener(ev, v[ev]);
      else if (k === 'disabled' || k === 'hidden' || k === 'checked') n[k] = !!v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids || []) if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return n;
  }
  const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };
  const btn = (text, cls, onClick, extra) => h('button', Object.assign({ type: 'button', class: 'btn sm ' + (cls || ''), text, on: { click: onClick } }, extra || {}));

  // ---- izin penceresi ----
  function askPermission(title, steps) {
    return new Promise((resolve) => {
      const back = h('div', { class: 'st-back git-back' });
      const prev = document.activeElement;
      const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); if (prev && prev.focus) prev.focus(); resolve(v); };
      const no = btn(tr('Vazgeç'), '', () => done(false));
      const yes = btn(tr('İzin veriyorum'), 'primary', () => done(true));
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(false); } };
      document.addEventListener('keydown', onKey, true);
      back.appendChild(h('div', { class: 'st-dlg git-perm', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
        h('h3', { class: 'git-perm-t', text: title }),
        h('p', { class: 'git-perm-s', text: tr('Şunlar yapılacak. İzin vermezsen hiçbir şey değişmez:') }),
        h('ul', { class: 'git-perm-l' }, steps.map((s) => h('li', { text: s }))),
        h('div', { class: 'git-row git-perm-b' }, [no, yes]),
      ]));
      document.body.appendChild(back);
      no.focus();
    });
  }
  // Hazırla -> izin al -> uygula. Dönüş: sonuç nesnesi ya da {cancelled:true}.
  async function guarded(kind, title, payload) {
    const p = await api().prepare(kind, payload);
    if (!p || !p.ok) return { ok: false, error: (p && p.error) || tr('Hazırlanamadı.') };
    if (!(await askPermission(title, p.steps))) return { ok: false, cancelled: true };
    return api().write(kind, payload, p.grantId);
  }

  function say(t, bad) { S.note = t || ''; el.note.textContent = S.note; el.note.classList.toggle('is-bad', !!bad); }

  // ---- sekme görünürlüğü: yalnız giriş yapılınca ----
  function paintTab() {
    const inn = !!(S.st && S.st.auth === 'in');
    tab.hidden = !inn;
    if (!inn && tab.classList.contains('active')) { const c = document.getElementById('tab-console'); if (c) c.click(); }
  }
  async function refreshAccount() {
    try { S.st = await api().status(); } catch (e) { S.st = null; }
    paintTab();
    window.dispatchEvent(new CustomEvent('dc-git-account', { detail: S.st }));
    return S.st;
  }

  // ---- veri ----
  async function loadRepos() {
    const r = await api().repos();
    if (r && r.ok) { S.repos = r.repos; say(''); } else say((r && r.error) || tr('Depolar alınamadı.'), true);
    renderAll();
  }
  async function select(repo) {
    S.sel = repo; S.status = null; S.files = new Set(); S.diff = null; S.diffFile = ''; S.commits = []; S.msg = '';
    renderAll();
    if (repo.dir) await loadRepoData();
  }
  async function loadRepoData() {
    const dir = S.sel && S.sel.dir;
    if (!dir) return;
    const [st, lg] = await Promise.all([api().repoStatus(dir), api().log(dir)]);
    S.status = st && st.ok ? st.status : null;
    S.commits = lg && lg.ok ? lg.commits : [];
    if (!st || !st.ok) say((st && st.error) || tr('Durum okunamadı.'), true);
    S.files = new Set(S.status ? S.status.files.map((f) => f.path) : []);
    renderAll();
    if (S.status && S.status.files.length) showDiff(S.status.files[0]);
  }
  async function showDiff(f) {
    S.diffFile = f.path;
    const d = await api().diff(S.sel.dir, f.untracked ? '' : f.path, f.staged && !f.unstaged);
    S.diff = d && d.ok ? d.diff : null;
    S.diffUntracked = !!f.untracked;
    renderDiff();
    renderFiles();
  }
  async function linkFolder(repo) {
    const r = await api().pickFolder();
    if (!r || !r.ok) { if (r && r.error) say(r.error, true); return; }
    const l = await api().link(repo.owner, repo.name, r.dir);
    if (!l || !l.ok) { say((l && l.error) || tr('Bağlanamadı.'), true); return; }
    repo.dir = r.dir;
    await select(repo);
  }

  // ---- yazan işlemler ----
  async function doCommit() {
    if (!S.sel || !S.sel.dir) return;
    const files = Array.from(S.files);
    const r = await guarded('commit', tr('Commit yapılsın mı?'), { dir: S.sel.dir, files, message: S.msg });
    if (r.cancelled) return;
    if (!r.ok) { say(r.error || tr('Commit yapılamadı.'), true); return; }
    S.msg = ''; say(tr('Commit yapıldı.')); await loadRepoData();
  }
  async function doPush() {
    if (!S.sel || !S.sel.dir) return;
    const r = await guarded('push', tr('GitHub\'a gönderilsin mi?'), { dir: S.sel.dir });
    if (r.cancelled) return;
    if (!r.ok) { say(r.error || tr('Gönderilemedi.'), true); return; }
    say(tr('GitHub\'a gönderildi.')); await loadRepoData();
  }
  async function doCreate(form) {
    const r = await guarded('create', tr('Yeni proje ve ÖZEL GitHub deposu açılsın mı?'), form);
    if (r.cancelled) return;
    if (!r.ok) { say(r.error || tr('Depo açılamadı.'), true); return; }
    say(r.warn || tr('Proje ve depo oluşturuldu.'), !!r.warn);
    S.newOpen = false;
    const ui = window.DCSocialUI;
    if (ui && ui.addProject && r.owner) ui.addProject(r.name, r.desc || '', r.owner + '/' + r.name);
    await loadRepos();
    const made = S.repos.find((x) => x.name === r.name);
    if (made) { made.dir = made.dir || r.dir; await select(made); }
  }

  // ---- görünüm ----
  function renderHead() {
    clear(el.head);
    const st = S.st || {};
    el.head.appendChild(h('div', { class: 'git-acc' }, [
      h('h2', { class: 'git-title', text: 'Git' }),
      h('span', { class: 'git-user', text: st.user ? '@' + st.user + tr(' ✓ bağlı') : '' }),
    ]));
    const cons = h('input', { type: 'checkbox', id: 'gitConsoleChk', checked: !!st.console });
    cons.addEventListener('change', async () => { await api().setConsole(cons.checked); S.st.console = cons.checked; renderHead(); });
    el.head.appendChild(h('div', { class: 'git-tools' }, [
      h('label', { class: 'git-chk', for: 'gitConsoleChk' }, [cons, h('span', { text: tr(' Git konsolunu kullan') })]),
      btn(tr('Konsolu aç'), '', openConsole, { disabled: !st.console || !S.sel || !S.sel.dir, title: st.console ? tr('Seçili deponun klasöründe terminal açar') : tr('Önce kutuyu işaretle') }),
      btn(tr('Yenile'), '', async () => { await refreshAccount(); await loadRepos(); if (S.sel && S.sel.dir) await loadRepoData(); }),
    ]));
  }
  async function openConsole() {
    const r = await api().openConsole(S.sel && S.sel.dir);
    if (r && r.ok) { say(tr('Konsol açıldı.')); return; }
    say((r && r.error) || tr('Konsol açılamadı.'), true);
    if (r && r.instruction) showInstruction(r.instruction);
  }
  // Git ya da gh yoksa: seçili ajana gidecek talimat. Kullanıcı görür; "Ajana yaz" kutuya koyar, GÖNDERMEZ.
  function showInstruction(text) {
    clear(el.instr);
    el.instr.hidden = false;
    const ta = h('textarea', { class: 'git-instr-ta', rows: '8', readonly: '', 'aria-label': tr('Ajana verilecek kurulum talimatı') });
    ta.value = text;
    el.instr.appendChild(h('p', { class: 'git-instr-t', text: tr('Git ya da GitHub CLI eksik. Aşağıdaki talimatı ajanına verebilirsin (göndermeden önce görürsün):') }));
    el.instr.appendChild(ta);
    el.instr.appendChild(h('div', { class: 'git-row' }, [
      btn(tr('Konsol kutusuna yaz (göndermez)'), 'primary', () => {
        const box = document.getElementById('sendAllText');
        if (!box) return;
        box.value = text; box.focus();
        const c = document.getElementById('tab-console'); if (c) c.click();
      }),
      btn(tr('Kapat'), '', () => { el.instr.hidden = true; }),
    ]));
  }

  function renderRepos() {
    clear(el.repos);
    el.repos.appendChild(h('div', { class: 'git-rhead' }, [h('h3', { class: 'git-h3', text: tr('Depolarım') }), btn(tr('＋ Yeni proje'), 'primary', () => { S.newOpen = !S.newOpen; renderAll(); })]));
    if (!S.repos.length) el.repos.appendChild(h('p', { class: 'git-empty', text: tr('Depo bulunamadı. "Yenile"ye bas ya da yeni proje yarat.') }));
    for (const r of S.repos) {
      const on = S.sel && S.sel.owner === r.owner && S.sel.name === r.name;
      el.repos.appendChild(h('button', { type: 'button', class: 'git-repo' + (on ? ' on' : ''), 'aria-pressed': String(!!on), on: { click: () => select(r) } }, [
        h('span', { class: 'git-rname', text: r.name }),
        h('span', { class: 'git-rbadge ' + (r.isPrivate ? 'priv' : 'pub'), text: r.isPrivate ? tr('Özel') : tr('Herkese açık') }),
        r.desc ? h('span', { class: 'git-rdesc', text: r.desc }) : null,
        h('span', { class: 'git-rdir', text: r.dir ? '\u200E' + r.dir + '\u200E' : tr('Klasör bağlı değil'), title: r.dir || tr('Klasör bağlı değil') }),
      ]));
    }
  }
  function newForm() {
    const name = h('input', { type: 'text', class: 'soc-in', placeholder: tr('Proje / depo adı'), maxlength: '100', 'aria-label': tr('Depo adı') });
    const desc = h('input', { type: 'text', class: 'soc-in', placeholder: tr('Kısa açıklama (isteğe bağlı)'), maxlength: '300', 'aria-label': tr('Açıklama') });
    const readme = h('input', { type: 'checkbox', checked: true, id: 'gitNewReadme' });
    let parent = '';
    const parentT = h('span', { class: 'git-rdir', text: tr('Klasör seçilmedi') });
    const pick = btn(tr('Klasör seç…'), '', async () => { const r = await api().pickFolder(); if (r && r.ok) { parent = r.dir; parentT.textContent = r.dir; parentT.setAttribute('title', r.dir); } else if (r && r.error) say(r.error, true); });
    const go = btn(tr('Oluştur…'), 'primary', () => {
      if (!parent) { say(tr('Önce projenin açılacağı klasörü seç.'), true); return; }
      doCreate({ parent, name: name.value.trim(), desc: desc.value.trim(), readme: readme.checked });
    });
    return h('form', { class: 'git-new', on: { submit: (e) => { e.preventDefault(); go.click(); } } }, [
      h('div', { class: 'git-new-t', text: tr('Sıfırdan proje ve depo') }),
      name, desc,
      h('div', { class: 'git-row' }, [pick, parentT]),
      h('label', { class: 'git-chk', for: 'gitNewReadme' }, [readme, h('span', { text: tr(' README.md ile başla') })]),
      h('p', { class: 'git-small', text: tr('Görünürlük: ÖZEL (varsayılan). Önce ne yapılacağı gösterilir, sen onaylayınca çalışır.') }),
      h('div', { class: 'git-row' }, [go]),
    ]);
  }

  function renderMain() {
    clear(el.main);
    const r = S.sel;
    if (!r) { el.main.appendChild(h('p', { class: 'git-empty', text: tr('Soldan bir depo seç.') })); return; }
    el.main.appendChild(h('div', { class: 'git-mhead' }, [
      h('h3', { class: 'git-h3', text: r.owner + '/' + r.name }),
      S.status ? h('span', { class: 'git-branch', text: '⎇ ' + S.status.branch + (S.status.ahead ? '  ↑' + S.status.ahead : '') + (S.status.behind ? '  ↓' + S.status.behind : '') }) : null,
    ]));
    if (!r.dir) {
      el.main.appendChild(h('div', { class: 'git-link' }, [
        h('p', { text: tr('Bu deponun bilgisayarındaki klasörünü seç; değişiklikler ve geçmiş oradan okunur. (Klasör zaten bu depoyu klonlamış olmalı.)') }),
        btn(tr('Klasörü seç…'), 'primary', () => linkFolder(r)),
      ]));
      return;
    }
    const tabs = h('div', { class: 'git-tabs', role: 'tablist' }, [
      h('button', { type: 'button', role: 'tab', class: 'git-tab' + (S.mode === 'changes' ? ' on' : ''), 'aria-selected': String(S.mode === 'changes'), text: tr('Değişiklikler') + (S.status ? ' (' + S.status.files.length + ')' : ''), on: { click: () => { S.mode = 'changes'; renderAll(); } } }),
      h('button', { type: 'button', role: 'tab', class: 'git-tab' + (S.mode === 'history' ? ' on' : ''), 'aria-selected': String(S.mode === 'history'), text: tr('Geçmiş'), on: { click: () => { S.mode = 'history'; renderAll(); } } }),
    ]);
    el.main.appendChild(tabs);
    if (S.mode === 'history') {
      const ul = h('ul', { class: 'git-log' });
      if (!S.commits.length) ul.appendChild(h('li', { class: 'git-empty', text: tr('Henüz commit yok.') }));
      for (const c of S.commits) ul.appendChild(h('li', {}, [h('code', { text: c.short }), h('span', { class: 'git-csub', text: c.subject }), h('span', { class: 'git-cmeta', text: c.author + ' · ' + c.date })]));
      el.main.appendChild(ul);
      return;
    }
    el.files = h('ul', { class: 'git-files' });
    el.diffBox = h('div', { class: 'git-diff', role: 'region', 'aria-label': tr('Fark görünümü'), tabindex: '0' });
    const msg = h('textarea', { class: 'git-msg', rows: '2', maxlength: '500', placeholder: tr('Commit mesajı (ne değişti?)'), 'aria-label': tr('Commit mesajı') });
    msg.value = S.msg;
    msg.addEventListener('input', () => { S.msg = msg.value; });
    el.main.appendChild(h('div', { class: 'git-split' }, [el.files, el.diffBox]));
    const files = S.status ? S.status.files : [];
    el.main.appendChild(h('div', { class: 'git-commit' }, [
      msg,
      h('div', { class: 'git-row' }, [
        btn('Commit…', 'primary', doCommit, { disabled: !files.length }),
        btn(tr('GitHub\'a gönder…') + (S.status && S.status.ahead ? ' (' + S.status.ahead + ')' : ''), '', doPush),
      ]),
    ]));
    renderFiles(); renderDiff();
  }
  function renderFiles() {
    if (!el.files) return;
    clear(el.files);
    const files = S.status ? S.status.files : [];
    if (!files.length) el.files.appendChild(h('li', { class: 'git-empty', text: tr('Değişiklik yok. Çalışma klasörü temiz.') }));
    for (const f of files) {
      const cb = h('input', { type: 'checkbox', checked: S.files.has(f.path), 'aria-label': f.path + tr(' commit\'e dahil') });
      cb.addEventListener('change', () => { if (cb.checked) S.files.add(f.path); else S.files.delete(f.path); });
      el.files.appendChild(h('li', { class: 'git-file' + (S.diffFile === f.path ? ' on' : '') }, [
        cb,
        h('button', { type: 'button', class: 'git-fbtn', title: f.path, on: { click: () => showDiff(f) } }, [
          h('span', { class: 'git-kind k-' + f.kind, text: G.KIND_LABEL[f.kind] || f.kind }),
          h('span', { class: 'git-fname', text: f.path }),
        ]),
      ]));
    }
  }
  function renderDiff() {
    if (!el.diffBox) return;
    clear(el.diffBox);
    if (S.diffUntracked && S.diffFile) { el.diffBox.appendChild(h('p', { class: 'git-empty', text: tr('Yeni dosya (henüz izlenmiyor). Commit\'e eklenince içeriği görünür olur.') })); return; }
    if (!S.diff || !S.diff.files.length) { el.diffBox.appendChild(h('p', { class: 'git-empty', text: tr('Fark görmek için soldan bir dosya seç.') })); return; }
    for (const f of S.diff.files) {
      el.diffBox.appendChild(h('div', { class: 'gd-file', text: f.name }));
      const pre = h('div', { class: 'gd-code' });
      for (const l of f.lines) {
        if (l.t === 'meta') continue;
        pre.appendChild(h('div', { class: 'gd-l gd-' + l.t }, [
          h('span', { class: 'gd-n', text: l.t === 'hunk' ? '' : String(l.t === 'add' ? l.b : l.a) }),
          h('span', { class: 'gd-s', text: l.t === 'add' ? '+' : l.t === 'del' ? '−' : l.t === 'hunk' ? '' : ' ' }),
          h('span', { class: 'gd-t', text: l.text }),
        ]));
      }
      el.diffBox.appendChild(pre);
    }
    if (S.diff.truncated) el.diffBox.appendChild(h('p', { class: 'git-small', text: tr('Fark çok uzun; ilk satırlar gösterildi.') }));
  }
  function renderNew() {
    clear(el.newslot);
    el.newslot.hidden = !S.newOpen;
    if (S.newOpen) el.newslot.appendChild(newForm());
  }
  function renderAll() { renderHead(); renderNew(); renderRepos(); renderMain(); }

  function build() {
    el.head = h('div', { class: 'git-head' });
    el.note = h('p', { class: 'git-note', role: 'status' });
    el.instr = h('div', { class: 'git-instr', hidden: true });
    el.newslot = h('div', { class: 'git-newslot', hidden: true });
    el.repos = h('aside', { class: 'git-side', 'aria-label': tr('Depolar') });
    el.main = h('div', { class: 'git-mainp' });
    view.appendChild(h('div', { class: 'git-wrap' }, [el.head, el.note, el.instr, h('div', { class: 'git-cols' }, [el.newslot, el.repos, el.main])]));
  }

  build();
  renderAll();
  tab.addEventListener('click', () => { loadRepos(); });
  refreshAccount().then(() => { if (S.st && S.st.auth === 'in') loadRepos(); });
  window.addEventListener('focus', () => { if (!tab.hidden || !S.st || S.st.auth !== 'in') refreshAccount(); });
  window.DCGitUI = { refresh: refreshAccount, status: () => S.st, showInstruction, askPermission };
})();
