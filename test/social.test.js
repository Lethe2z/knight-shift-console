'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../src/shared/social-utils.js');
const YT = require('../src/shared/yt-utils.js');

const url = (v) => 'https://www.youtube.com/watch?v=' + v;

test('favori müzik: en çok 10, yinelenen ve geçersiz bağlantı reddedilir, yalnız tek video', () => {
  let st = S.emptyState();
  for (let i = 0; i < 10; i++) {
    const r = S.addTrack(st, url('abcdefghij' + i), 'Parça ' + i, YT);
    assert.ok(!r.error, r.error);
    st = r.state;
  }
  assert.equal(st.tracks.length, 10);
  assert.match(S.addTrack(st, url('zzzzzzzzzzz'), '', YT).error, /En çok 10/);
  assert.match(S.addTrack(S.emptyState(), 'https://evil.example/watch?v=abcdefghijk', '', YT).error, /YouTube/);
  assert.match(S.addTrack(S.emptyState(), 'https://www.youtube.com/playlist?list=PLabcdefghijk', '', YT).error, /YouTube/);
  const one = S.addTrack(S.emptyState(), url('abcdefghijk'), '  <b>x</b>\n', YT).state;
  assert.match(S.addTrack(one, url('abcdefghijk'), '', YT).error, /zaten/);
  assert.equal(S.removeTrack(one, 'abcdefghijk').tracks.length, 0);
});

test('sanitize: bozuk veri temizlenir, sınırlar uygulanır, girdi değişmez', () => {
  const raw = { tracks: [{ id: 'bad' }, { id: 'abcdefghijk', title: 'x'.repeat(500) }], projects: [{ name: '' }, { name: 'P', repo: { owner: 'a b', name: 'c' } }], inbox: [{ type: 'x', text: 'y' }] };
  const snap = JSON.stringify(raw);
  const s = S.sanitizeSocial(raw);
  assert.equal(JSON.stringify(raw), snap);
  assert.equal(s.tracks.length, 1);
  assert.equal(Array.from(s.tracks[0].title).length, 80);
  assert.equal(s.projects.length, 1);
  assert.equal(s.projects[0].repo, null);
  assert.equal(s.inbox.length, 0);
  assert.deepEqual(S.sanitizeSocial(null), S.emptyState());
});

test('depo: yalnız github.com sahip/ad; rastgele URL ve token içeren biçim reddedilir', () => {
  assert.deepEqual(S.parseRepo('deniz-ornek/dual-console'), { owner: 'deniz-ornek', name: 'dual-console' });
  assert.deepEqual(S.parseRepo('https://github.com/a/b.git'), { owner: 'a', name: 'b' });
  assert.equal(S.parseRepo('https://evil.com/a/b'), null);
  assert.equal(S.parseRepo('https://user:tok@github.com/a/b'), null);
  assert.equal(S.parseRepo('a/../b'), null);
  assert.equal(S.repoUrl({ owner: 'a', name: 'b' }), 'https://github.com/a/b');
  assert.equal(S.repoUrl({ owner: 'a b', name: 'b' }), '');
});

test('görev akışı: bitirdim → merge isteği bildirimi; mergele yalnız açık komutla; yapılanlara düşer', () => {
  let st = S.addProject(S.emptyState(), 'Proje', 'açıklama', 'a/b').state;
  st = S.addTodo(st, 'p1', 'Giriş ekranı', 1).state;
  assert.match(S.addTodo(st, 'p1', '  ', 1).error, /boş/);
  st = S.claimDone(st, 'p1', 't1', 'Ayşe', 2).state;
  assert.equal(st.projects[0].todos[0].state, 'doneClaimed');
  assert.equal(S.unreadCount(st), 1);
  assert.equal(st.inbox[0].type, 'doneClaimed');
  // açık komut olmadan birleştirilemez
  assert.match(S.mergeTodo(st, 'p1', 't1', false, 3).error, /açık komut/);
  assert.match(S.mergeTodo(st, 'p1', 't1', undefined, 3).error, /açık komut/);
  const m = S.mergeTodo(st, 'p1', 't1', true, 4).state;
  assert.equal(S.doneList(m.projects[0]).length, 1);
  assert.equal(m.inbox[0].type, 'merged');
  // açık görev doğrudan birleştirilemez; reddedilen açığa döner
  let o = S.addTodo(S.addProject(S.emptyState(), 'Q').state, 'p1', 'x', 1).state;
  assert.match(S.mergeTodo(o, 'p1', 't1', true, 1).error, /bitirdim/);
  o = S.claimDone(o, 'p1', 't1', '', 1).state;
  assert.equal(S.rejectTodo(o, 'p1', 't1', 2).state.projects[0].todos[0].state, 'open');
});

test('sınırlar: en çok 12 proje, 30 görev; bildirim rozeti 99+ ve okundu', () => {
  let st = S.emptyState();
  assert.equal(S.LIMITS.projects, 12);
  for (let i = 0; i < S.LIMITS.projects; i++) st = S.addProject(st, 'P' + i).state;
  assert.match(S.addProject(st, 'fazla').error, /En çok 12/);
  for (let i = 0; i < S.LIMITS.todos; i++) st = S.addTodo(st, 'p1', 'g' + i, i).state;
  assert.match(S.addTodo(st, 'p1', 'fazla', 1).error, /30/);
  let b = S.emptyState();
  for (let i = 0; i < 120; i++) b = S.pushInbox(b, 'system', 'm' + i, i);
  assert.equal(S.badgeText(S.unreadCount(b)), '99+');
  assert.equal(S.badgeText(0), '');
  b = S.markRead(b, b.inbox[0].id);
  assert.equal(S.unreadCount(b), 119);
  assert.equal(S.unreadCount(S.markAllRead(b)), 0);
});

test('kaynak güvenliği: social-ui innerHTML kullanmaz, token/parola alanı yok; IPC handleSecure', () => {
  const root = path.join(__dirname, '..');
  const ui = fs.readFileSync(path.join(root, 'src/ui/chat/social-ui.js'), 'utf8');
  assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML\(|\beval\(/.test(ui));
  assert.ok(!/type:\s*'password'|placeholder:[^\n]*(token|parola|şifre)/i.test(ui));
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  assert.match(main, /handleSecure\('social:get'/);
  assert.match(main, /handleSecure\('social:save'/);
});

test('eski kayıtlar kayıpsız yüklenir; yeni alanlar varsayılanla dolar', () => {
  const old = { v: 1, tracks: [], inbox: [], projects: [{ id: 'p1', name: 'Eski', desc: 'd', repo: { owner: 'a', name: 'b' }, todos: [{ id: 't1', text: 'iş', state: 'doneClaimed', by: 'Ben', ts: 5 }] }] };
  const s = S.sanitizeSocial(old);
  const t = s.projects[0].todos[0];
  assert.equal(t.text, 'iş'); assert.equal(t.state, 'doneClaimed'); assert.equal(t.by, 'Ben'); assert.equal(t.ts, 5);
  assert.equal(t.urgency, 'normal'); assert.equal(t.pinned, false); assert.equal(t.color, ''); assert.deepEqual(t.subs, []);
  assert.equal(s.projects[0].pinned, false); assert.deepEqual(s.projects[0].repo, { owner: 'a', name: 'b' });
});

test('aciliyet, sabitleme, renk, alt görev; geçersiz değerler reddedilir', () => {
  let st = S.addProject(S.emptyState(), 'P').state;
  st = S.addTodo(st, 'p1', 'a', 1).state; st = S.addTodo(st, 'p1', 'b', 2).state;
  assert.equal(S.cycleUrgency(st, 'p1', 't1').state.projects[0].todos[0].urgency, 'high');
  assert.equal(S.setUrgency(st, 'p1', 't1', 'urgent').state.projects[0].todos[0].urgency, 'urgent');
  assert.ok(S.setUrgency(st, 'p1', 't1', 'x').error);
  st = S.toggleTodoPin(st, 'p1', 't2').state;
  assert.deepEqual(S.pinFirst(st.projects[0].todos).map((t) => t.id), ['t2', 't1']);
  assert.equal(S.setTodoColor(st, 'p1', 't1', 'mavi').state.projects[0].todos[0].color, 'mavi');
  assert.ok(S.setTodoColor(st, 'p1', 't1', '#fff').error);
  st = S.addSub(st, 'p1', 't1', 'alt').state;
  st = S.toggleSub(st, 'p1', 't1', 's1').state;
  assert.equal(st.projects[0].todos[0].subs[0].done, true);
  assert.equal(S.removeSub(st, 'p1', 't1', 's1').state.projects[0].todos[0].subs.length, 0);
  assert.ok(S.addSub(st, 'p1', 't1', '  ').error);
  assert.ok(S.toggleTodoPin(st, 'p1', 'yok').error);
  assert.equal(S.toggleProjectPin(st, 'p1').projects[0].pinned, true);
});

test('ensureContrast: tüm palet rengi koyu ve açık zeminde >= 4.5', () => {
  for (const bg of ['#0b0f1f', '#1b1f3a', '#ffffff', '#f4efe0']) {
    for (const c of Object.values(S.COLORS)) assert.ok(S.contrastRatio(S.ensureContrast(c, bg), bg) >= 4.5, c + ' / ' + bg);
  }
});
