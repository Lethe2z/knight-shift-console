'use strict';
// Sosyal profil (yerel dilim): favori 10 müzik, git proje kartları + yapılacaklar, bildirim kutusu. SAF mantık.
// Node'da module.exports, tarayıcıda window.DCSocial. Girdi değişmez; her işlem yeni durum döner.
// Ağ yok, token yok: depo yalnızca {owner, name} parçalarıdır ve bağlantı github.com için uygulamanın kendisince kurulur.
// (varsayılan seçimler: GitHub = yalnız bağlantı; müzik = yalnız YouTube; merge = sahibin açık komutu).
(function (g) {
  const LIMITS = Object.freeze({ tracks: 10, projects: 12, todos: 30, subs: 10, inbox: 200, title: 80, name: 40, desc: 280, todo: 120, by: 40 });
  // Aciliyet ve yazı rengi (gece paketi B). Eski kayıtlarda alanlar yoktur: varsayılanlarla kayıpsız yüklenir.
  const URGENCY = Object.freeze(['low', 'normal', 'high', 'urgent']);
  const URGENCY_INFO = Object.freeze({
    low: { icon: '▽', label: tr('Düşük') }, normal: { icon: '◇', label: 'Normal' }, high: { icon: '▲', label: tr('Yüksek') }, urgent: { icon: '🔥', label: tr('Acil') },
  });
  const COLORS = Object.freeze({ kirmizi: '#ff6b6b', turuncu: '#ffa94d', sari: '#ffd43b', yesil: '#69db7c', mavi: '#4dabf7', mor: '#b197fc', pembe: '#f783ac' });
  const COLOR_NAMES = Object.freeze({ kirmizi: tr('Kırmızı'), turuncu: tr('Turuncu'), sari: tr('Sarı'), yesil: tr('Yeşil'), mavi: tr('Mavi'), mor: tr('Mor'), pembe: tr('Pembe') });
  const ID_RE = /^[a-z0-9_-]{1,24}$/;
  const VID_RE = /^[A-Za-z0-9_-]{11}$/;
  const OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
  const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
  const TODO_STATES = Object.freeze(['open', 'doneClaimed', 'merged']);
  const INBOX_TYPES = Object.freeze(['invite', 'accessRequest', 'accessGranted', 'accessDenied', 'doneClaimed', 'merged', 'rejected', 'system']);
  const ICONS = Object.freeze({ invite: '✉', accessRequest: '🙋', accessGranted: '✅', accessDenied: '⛔', doneClaimed: '🏁', merged: '🔀', rejected: '↩', system: 'ℹ' });

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  // Kontrol karakterleri boşluk olur, kod noktasına göre kırpılır.
  function cleanText(s, max) {
    if (typeof s !== 'string') return '';
    const t = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
    return Array.from(t).slice(0, max).join('');
  }
  const newId = (prefix, used) => {
    let n = used.length + 1;
    const set = new Set(used);
    while (set.has(prefix + n)) n++;
    return prefix + n;
  };

  function parseRepo(text) {
    if (typeof text !== 'string') return null;
    const t = text.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
    let m = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)$/i.exec(t);
    if (!m) m = /^([^/\s:@]+)\/([^/\s:@]+)$/.exec(t);
    if (!m) return null;
    if (!OWNER_RE.test(m[1]) || !REPO_RE.test(m[2]) || m[2] === '.' || m[2] === '..') return null;
    return { owner: m[1], name: m[2] };
  }
  const repoUrl = (r) => (r && OWNER_RE.test(r.owner) && REPO_RE.test(r.name) ? 'https://github.com/' + r.owner + '/' + r.name : '');

  function sanTrack(t) {
    if (!isObj(t) || typeof t.id !== 'string' || !VID_RE.test(t.id)) return null;
    return { id: t.id, title: cleanText(t.title, LIMITS.title) };
  }
  function sanSubs(list) {
    const out = [];
    const used = new Set();
    for (const x of Array.isArray(list) ? list : []) {
      if (!isObj(x)) continue;
      const text = cleanText(x.text, LIMITS.todo);
      if (!text) continue;
      let id = typeof x.id === 'string' && ID_RE.test(x.id) ? x.id : 's' + (out.length + 1);
      while (used.has(id)) id += 'x';
      used.add(id);
      out.push({ id, text, done: x.done === true });
      if (out.length >= LIMITS.subs) break;
    }
    return out;
  }
  function sanTodo(t, i) {
    if (!isObj(t)) return null;
    const text = cleanText(t.text, LIMITS.todo);
    if (!text) return null;
    return {
      urgency: URGENCY.includes(t.urgency) ? t.urgency : 'normal',
      pinned: t.pinned === true,
      color: typeof t.color === 'string' && Object.prototype.hasOwnProperty.call(COLORS, t.color) ? t.color : '',
      subs: sanSubs(t.subs),
      id: typeof t.id === 'string' && ID_RE.test(t.id) ? t.id : 't' + (i + 1),
      text,
      state: TODO_STATES.includes(t.state) ? t.state : 'open',
      by: cleanText(t.by, LIMITS.by),
      ts: Number.isFinite(t.ts) ? Math.floor(t.ts) : 0,
    };
  }
  function sanProject(p, i) {
    if (!isObj(p)) return null;
    const name = cleanText(p.name, LIMITS.name);
    if (!name) return null;
    const repo = isObj(p.repo) && OWNER_RE.test(p.repo.owner || '') && REPO_RE.test(p.repo.name || '') ? { owner: p.repo.owner, name: p.repo.name } : null;
    const seen = new Set();
    const todos = [];
    for (const raw of Array.isArray(p.todos) ? p.todos : []) {
      const t = sanTodo(raw, todos.length);
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      todos.push(t);
      if (todos.length >= LIMITS.todos) break;
    }
    return { id: typeof p.id === 'string' && ID_RE.test(p.id) ? p.id : 'p' + (i + 1), name, desc: cleanText(p.desc, LIMITS.desc), repo, pinned: p.pinned === true, todos };
  }
  function sanInbox(n, i) {
    if (!isObj(n) || !INBOX_TYPES.includes(n.type)) return null;
    const text = cleanText(n.text, 200);
    if (!text) return null;
    return { id: typeof n.id === 'string' && ID_RE.test(n.id) ? n.id : 'n' + (i + 1), type: n.type, text, ts: Number.isFinite(n.ts) ? Math.floor(n.ts) : 0, read: n.read === true };
  }
  function uniq(list, key) {
    const seen = new Set();
    return list.filter((x) => (seen.has(x[key]) ? false : (seen.add(x[key]), true)));
  }

  function emptyState() { return { v: 1, tracks: [], projects: [], inbox: [] }; }
  function sanitizeSocial(raw) {
    const r = isObj(raw) ? raw : {};
    const tracks = uniq((Array.isArray(r.tracks) ? r.tracks : []).map(sanTrack).filter(Boolean), 'id').slice(0, LIMITS.tracks);
    const projects = uniq((Array.isArray(r.projects) ? r.projects : []).map(sanProject).filter(Boolean), 'id').slice(0, LIMITS.projects);
    const inbox = uniq((Array.isArray(r.inbox) ? r.inbox : []).map(sanInbox).filter(Boolean), 'id').slice(0, LIMITS.inbox);
    return { v: 1, tracks, projects, inbox };
  }

  // ---- Müzik ----
  // YT: yt-utils (parseYouTube). Yalnız tek video kabul edilir; liste/karışım ve başka site reddedilir.
  function addTrack(state, raw, title, YT) {
    const s = sanitizeSocial(state);
    const ref = YT && YT.parseYouTube ? YT.parseYouTube(raw) : null;
    if (!ref || !ref.vid) return { state: s, error: tr('Geçerli bir YouTube video bağlantısı yazın.') };
    if (s.tracks.some((t) => t.id === ref.vid)) return { state: s, error: tr('Bu parça zaten favorilerde.') };
    if (s.tracks.length >= LIMITS.tracks) return { state: s, error: tr('En çok ') + LIMITS.tracks + tr(' favori müzik eklenebilir.') };
    return { state: Object.assign({}, s, { tracks: s.tracks.concat([{ id: ref.vid, title: cleanText(title, LIMITS.title) }]) }) };
  }
  function removeTrack(state, id) {
    const s = sanitizeSocial(state);
    return Object.assign({}, s, { tracks: s.tracks.filter((t) => t.id !== id) });
  }

  // ---- Projeler ve yapılacaklar ----
  function addProject(state, name, desc, repoText) {
    const s = sanitizeSocial(state);
    const n = cleanText(name, LIMITS.name);
    if (!n) return { state: s, error: tr('Proje adı boş olamaz.') };
    if (s.projects.length >= LIMITS.projects) return { state: s, error: tr('En çok ') + LIMITS.projects + tr(' proje eklenebilir.') };
    let repo = null;
    if (typeof repoText === 'string' && repoText.trim()) {
      repo = parseRepo(repoText);
      if (!repo) return { state: s, error: tr('Depo "sahip/ad" ya da https://github.com/sahip/ad biçiminde olmalı.') };
    }
    const id = newId('p', s.projects.map((p) => p.id));
    return { state: Object.assign({}, s, { projects: s.projects.concat([{ id, name: n, desc: cleanText(desc, LIMITS.desc), repo, pinned: false, todos: [] }]) }), id };
  }
  const mapProject = (s, pid, fn) => Object.assign({}, s, { projects: s.projects.map((p) => (p.id === pid ? fn(p) : p)) });
  function removeProject(state, pid) {
    const s = sanitizeSocial(state);
    return Object.assign({}, s, { projects: s.projects.filter((p) => p.id !== pid) });
  }
  function addTodo(state, pid, text, now) {
    const s = sanitizeSocial(state);
    const p = s.projects.find((x) => x.id === pid);
    const t = cleanText(text, LIMITS.todo);
    if (!p) return { state: s, error: tr('Proje bulunamadı.') };
    if (!t) return { state: s, error: tr('Görev metni boş olamaz.') };
    if (p.todos.length >= LIMITS.todos) return { state: s, error: tr('Bir projede en çok ') + LIMITS.todos + tr(' görev olabilir.') };
    const id = newId('t', p.todos.map((x) => x.id));
    return { state: mapProject(s, pid, (q) => Object.assign({}, q, { todos: q.todos.concat([{ id, text: t, state: 'open', by: '', ts: Number.isFinite(now) ? now : 0, urgency: 'normal', pinned: false, color: '', subs: [] }]) })) };
  }
  function removeTodo(state, pid, tid) {
    const s = sanitizeSocial(state);
    return mapProject(s, pid, (q) => Object.assign({}, q, { todos: q.todos.filter((x) => x.id !== tid) }));
  }
  const findTodo = (s, pid, tid) => { const p = s.projects.find((x) => x.id === pid); return p ? { p, t: p.todos.find((x) => x.id === tid) || null } : { p: null, t: null }; };
  const setTodo = (s, pid, tid, patch) => mapProject(s, pid, (q) => Object.assign({}, q, { todos: q.todos.map((x) => (x.id === tid ? Object.assign({}, x, patch) : x)) }));

  // Katkıcı/sahip "Bitirdim" der: görevin üstü çizilir (doneClaimed) ve sahibin kutusuna merge isteği düşer.
  function claimDone(state, pid, tid, by, now) {
    const s = sanitizeSocial(state);
    const { p, t } = findTodo(s, pid, tid);
    if (!t || t.state !== 'open') return { state: s, error: tr('Yalnız açık görev bitirildi diye işaretlenebilir.') };
    const who = cleanText(by, LIMITS.by) || tr('Sen');
    const next = pushInbox(setTodo(s, pid, tid, { state: 'doneClaimed', by: who, ts: now }), 'doneClaimed', who + tr(' bitirdi: "') + t.text + '" (' + p.name + tr(') — merge isteği'), now);
    return { state: next };
  }
  // Mergele YALNIZ sahibin açık komutudur: explicit === true olmadan hiçbir şey olmaz; toplu/otomatik yol yok.
  function mergeTodo(state, pid, tid, explicit, now) {
    const s = sanitizeSocial(state);
    const { p, t } = findTodo(s, pid, tid);
    if (explicit !== true) return { state: s, error: tr('Mergele yalnızca sahibin açık komutuyla yapılır.') };
    if (!t || t.state !== 'doneClaimed') return { state: s, error: tr('Yalnız "bitirdim" denmiş görev birleştirilebilir.') };
    return { state: pushInbox(setTodo(s, pid, tid, { state: 'merged', ts: now }), 'merged', tr('Birleştirildi: "') + t.text + '" (' + p.name + ')', now) };
  }
  function rejectTodo(state, pid, tid, now) {
    const s = sanitizeSocial(state);
    const { p, t } = findTodo(s, pid, tid);
    if (!t || t.state !== 'doneClaimed') return { state: s, error: tr('Yalnız "bitirdim" denmiş görev reddedilebilir.') };
    return { state: pushInbox(setTodo(s, pid, tid, { state: 'open', by: '' }), 'rejected', tr('Geri çevrildi: "') + t.text + '" (' + p.name + ')', now) };
  }
  // ---- Aciliyet, sabitleme, yazı rengi, alt görevler ----
  const patchTodo = (state, pid, tid, fn) => {
    const s = sanitizeSocial(state);
    const { t } = findTodo(s, pid, tid);
    if (!t) return { state: s, error: tr('Görev bulunamadı.') };
    return { state: setTodo(s, pid, tid, fn(t)) };
  };
  const setUrgency = (state, pid, tid, u) => (URGENCY.includes(u) ? patchTodo(state, pid, tid, () => ({ urgency: u })) : { state: sanitizeSocial(state), error: tr('Geçersiz aciliyet.') });
  // Döngü: normal -> yüksek -> acil -> düşük -> normal
  const cycleUrgency = (state, pid, tid) => patchTodo(state, pid, tid, (t) => ({ urgency: { normal: 'high', high: 'urgent', urgent: 'low', low: 'normal' }[t.urgency] || 'normal' }));
  const toggleTodoPin = (state, pid, tid) => patchTodo(state, pid, tid, (t) => ({ pinned: !t.pinned }));
  const setTodoColor = (state, pid, tid, key) => (key === '' || Object.prototype.hasOwnProperty.call(COLORS, key) ? patchTodo(state, pid, tid, () => ({ color: key })) : { state: sanitizeSocial(state), error: tr('Geçersiz renk.') });
  function addSub(state, pid, tid, text) {
    const x = cleanText(text, LIMITS.todo);
    if (!x) return { state: sanitizeSocial(state), error: tr('Alt görev metni boş olamaz.') };
    const s0 = sanitizeSocial(state);
    const { t } = findTodo(s0, pid, tid);
    if (t && t.subs.length >= LIMITS.subs) return { state: s0, error: tr('Bir görevde en çok ') + LIMITS.subs + tr(' alt görev olabilir.') };
    return patchTodo(state, pid, tid, (q) => ({ subs: q.subs.concat([{ id: newId('s', q.subs.map((y) => y.id)), text: x, done: false }]) }));
  }
  const toggleSub = (state, pid, tid, sid) => patchTodo(state, pid, tid, (q) => ({ subs: q.subs.map((y) => (y.id === sid ? Object.assign({}, y, { done: !y.done }) : y)) }));
  const removeSub = (state, pid, tid, sid) => patchTodo(state, pid, tid, (q) => ({ subs: q.subs.filter((y) => y.id !== sid) }));
  function toggleProjectPin(state, pid) {
    const s = sanitizeSocial(state);
    return mapProject(s, pid, (p) => Object.assign({}, p, { pinned: !p.pinned }));
  }
  // Gösterim sırası: sabitlenenler üstte; kendi içinde özgün sıra korunur (kararlı).
  const pinFirst = (list) => list.map((x, i) => ({ x, i })).sort((a, b) => (b.x.pinned === true) - (a.x.pinned === true) || a.i - b.i).map((o) => o.x);

  // ---- Kontrast: seçilen yazı rengi panel zemininde okunur kalsın (WCAG 4.5:1) ----
  const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgbHex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  function luminance(c) {
    const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function contrastRatio(a, b) {
    const x = hexRgb(a), y = hexRgb(b);
    if (!x || !y) return 1;
    const l1 = luminance(x), l2 = luminance(y);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  // Rengi zemine göre okunur hale getirir: koyu zeminde beyaza, açık zeminde siyaha doğru çeker.
  function ensureContrast(hex, bg, min) {
    const need = Number.isFinite(min) ? min : 4.5;
    const c = hexRgb(hex), b = hexRgb(bg);
    if (!c || !b) return hex;
    const target = luminance(b) < 0.5 ? [255, 255, 255] : [0, 0, 0];
    let cur = c;
    for (let i = 0; i <= 20 && contrastRatio(rgbHex(cur), bg) < need; i++) {
      const t = (i + 1) / 20;
      cur = c.map((v, k) => v + (target[k] - v) * t);
    }
    return rgbHex(cur);
  }

  const doneList = (project) => (project ? project.todos.filter((t) => t.state === 'merged') : []);

  // ---- Bildirim kutusu ----
  function pushInbox(state, type, text, now) {
    const s = sanitizeSocial(state);
    if (!INBOX_TYPES.includes(type)) return s;
    const msg = cleanText(text, 200);
    if (!msg) return s;
    const id = newId('n', s.inbox.map((n) => n.id));
    const list = [{ id, type, text: msg, ts: Number.isFinite(now) ? Math.floor(now) : 0, read: false }].concat(s.inbox);
    // Sınır aşılırsa önce eski okunmuşlar atılır.
    while (list.length > LIMITS.inbox) {
      let k = -1;
      for (let i = list.length - 1; i >= 0; i--) if (list[i].read) { k = i; break; }
      list.splice(k >= 0 ? k : list.length - 1, 1);
    }
    return Object.assign({}, s, { inbox: list });
  }
  const unreadCount = (state) => sanitizeSocial(state).inbox.filter((n) => !n.read).length;
  const badgeText = (n) => (n <= 0 ? '' : n > 99 ? '99+' : String(n));
  function markRead(state, id) {
    const s = sanitizeSocial(state);
    return Object.assign({}, s, { inbox: s.inbox.map((n) => (n.id === id ? Object.assign({}, n, { read: true }) : n)) });
  }
  function markAllRead(state) {
    const s = sanitizeSocial(state);
    return Object.assign({}, s, { inbox: s.inbox.map((n) => Object.assign({}, n, { read: true })) });
  }

  const api = {
    LIMITS, ICONS, INBOX_TYPES, TODO_STATES, cleanText, parseRepo, repoUrl, emptyState, sanitizeSocial,
    URGENCY, URGENCY_INFO, COLORS, COLOR_NAMES, setUrgency, cycleUrgency, toggleTodoPin, setTodoColor, addSub, toggleSub, removeSub, toggleProjectPin, pinFirst, contrastRatio, ensureContrast,
    addTrack, removeTrack, addProject, removeProject, addTodo, removeTodo, claimDone, mergeTodo, rejectTodo, doneList,
    pushInbox, unreadCount, badgeText, markRead, markAllRead,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCSocial = api;
})(typeof window !== 'undefined' ? window : globalThis);
