'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const SU = require('../src/shared/session-utils');
const { createSessionMain } = require('../src/main/session-main');

test('sanitize: bozuk girdi güvenli varsayılana düşer', () => {
  const st = SU.sanitize({ slots: { left: { tabs: [{ id: 'x1' }, { id: 's1', name: 'a'.repeat(99), provider: 'evil', saver: { autoClear: { on: 1, maxTokens: -5 } } }], active: 'zzz' } } });
  assert.equal(st.slots.left.tabs.length, 1);
  assert.equal(st.slots.left.tabs[0].name.length, SU.LIMITS.name);
  assert.equal(st.slots.left.tabs[0].provider, '');
  assert.equal(st.slots.left.tabs[0].saver.autoClear.on, false);
  assert.ok(st.slots.left.tabs[0].saver.autoClear.maxTokens >= 2000);
  assert.equal(st.slots.left.active, 's1');
  assert.deepEqual(st.slots.right.tabs, []);
  assert.ok(st.nextId > 1);
});

test('sol ve sağ sekmeler bağımsız; grup ve gruplama', () => {
  let st = SU.emptyState();
  let r = SU.addTab(st, 'left', { name: 'A', provider: 'claude' }); st = r.state;
  const a = r.tab.id;
  r = SU.addTab(st, 'left', { name: 'B' }); st = r.state;
  r = SU.addTab(st, 'right', { name: 'C' }); st = r.state;
  assert.equal(st.slots.left.tabs.length, 2);
  assert.equal(st.slots.right.tabs.length, 1);
  const g = SU.addGroup(st, 'left', 'Proje'); st = g.state;
  st = SU.setTabGroup(st, 'left', a, g.group.id);
  const bar = SU.barModel(st.slots.left);
  assert.equal(bar.length, 2);
  assert.equal(bar[0].type, 'group');
  assert.equal(bar[0].tabs.length, 1);
  assert.equal(bar[1].type, 'tab');
  st = SU.removeGroup(st, 'left', g.group.id);
  assert.equal(st.slots.left.tabs.find((t) => t.id === a).group, '');
  assert.equal(SU.barModel(st.slots.left).every((i) => i.type === 'tab'), true);
});

test('sekme sınırı ve silme sonrası etkin sekme', () => {
  let st = SU.emptyState();
  for (let i = 0; i < SU.LIMITS.tabs; i++) st = SU.addTab(st, 'left', {}).state;
  const over = SU.addTab(st, 'left', {});
  assert.equal(over.tab, null);
  const act = st.slots.left.active;
  st = SU.removeTab(st, 'left', act);
  assert.notEqual(st.slots.left.active, act);
  assert.ok(st.slots.left.tabs.some((t) => t.id === st.slots.left.active));
});

test('persistable: oturumlar varsayılan olarak kalır; ayar kapalıysa hiçbiri kalmaz', () => {
  let st = SU.emptyState();
  assert.equal(st.keep, true);
  st = SU.addTab(st, 'left', { name: 'L', draft: 'yarım mesaj\nikinci satır' }).state;
  st = SU.addTab(st, 'right', { name: 'R' }).state;
  const p = SU.persistable(st);
  assert.equal(p.slots.left.tabs[0].draft, 'yarım mesaj\nikinci satır');
  assert.equal(p.slots.right.tabs.length, 1);
  const off = SU.persistable(SU.setKeep(st, false));
  assert.equal(off.keep, false);
  assert.deepEqual([off.slots.left.tabs.length, off.slots.right.tabs.length], [0, 0]);
  // Eski kayıt (pencere başına remember: false): yeni varsayılan geçerli olur.
  assert.equal(SU.sanitize({ slots: { left: { remember: false, closeAll: false, tabs: [{ id: 's1' }] } } }).keep, true);
});

test('eşik kararı: kapalı varsayılan, yeni sohbet temizlemeden önce gelir', () => {
  const base = SU.defaultSaver();
  assert.equal(SU.decideAction(base, { chars: 9e6, turns: 999 }), '');
  const s = SU.sanitizeSaver({ autoClear: { on: true, maxTokens: 10000 }, autoNew: { on: true, maxTokens: 50000 } });
  assert.equal(SU.decideAction(s, { chars: 3.5 * 5000, turns: 1 }), '');
  assert.equal(SU.decideAction(s, { chars: 3.5 * 12000, turns: 1 }), 'clear');
  assert.equal(SU.decideAction(s, { chars: 3.5 * 60000, turns: 1 }), 'new');
  const t = SU.sanitizeSaver({ autoClear: { on: true, maxTokens: 900000, maxTurns: 3 } });
  assert.equal(SU.decideAction(t, { chars: 10, turns: 3 }), 'clear');
});

test('yönergeler: rol ayarlanabilir; paralel yalnızca desteklenen CLI\'da', () => {
  const roles = SU.sanitizeRoles(null);
  assert.ok(roles.length >= 5);
  const sv = SU.sanitizeSaver({ role: 'review', parallel: true });
  assert.match(SU.composeDirectives(sv, 'claude', roles), /gözden geçirici/);
  assert.match(SU.composeDirectives(sv, 'claude', roles), /alt ajan/);
  assert.doesNotMatch(SU.composeDirectives(sv, 'gpt', roles), /alt ajan/);
  assert.equal(SU.composeDirectives(SU.defaultSaver(), 'claude', roles), '');
  const custom = SU.sanitizeRoles([{ id: 'x', label: 'Benim rolüm', directive: 'Şunu yap' }, { id: 'x', label: 'kopya' }, { id: 'BAD ID', label: 'k' }]);
  assert.equal(custom.length, 1);
  assert.equal(SU.roleDirective(custom, 'x'), 'Şunu yap');
  // önerilen dağılım ön tanımlı
  const byId = Object.fromEntries(SU.ROLE_PRESETS.map((r) => [r.id, r.suggest]));
  assert.equal(byId.dispatcher.model, 'haiku');
  assert.equal(byId.enduser.model, 'opus');
  assert.equal(byId.coder.provider, 'gpt');
});

test('session-main: kalıcılık, yönerge ekleme, otomatik temizleme özeti', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-sess-'));
  const sent = [];
  const sm = createSessionMain({ dir, send: (c, p) => sent.push([c, p]) });
  let st = SU.emptyState();
  const a = SU.addTab(st, 'left', { name: 'A' }); st = a.state;
  st = SU.updateTab(st, 'left', a.tab.id, { saver: { autoClear: { on: true, maxTokens: 2000 }, role: 'coder', parallel: true } });
  assert.equal(sm.setState(st).ok, true);
  const sid = a.tab.id;
  const m1 = sm.decorate('left', sid, 'merhaba', true, 'claude');
  assert.match(m1, /oturum yönergeleri/);
  assert.match(m1, /merhaba$/);
  assert.equal(sm.decorate('left', sid, 'ikinci', false, 'claude'), 'ikinci'); // yönerge değişmedi: tekrarlanmaz
  assert.equal(sm.noteTurn('left', sid, { promptChars: 100, userMsg: 'x', reply: 'y' }), '');
  const act = sm.noteTurn('left', sid, { promptChars: 20000, userMsg: 'büyük iş', reply: 'bitti: sonuç' });
  assert.equal(act, 'clear');
  assert.equal(sent[0][0], 'session:auto');
  const m2 = sm.decorate('left', sid, 'devam', true, 'claude');
  assert.match(m2, /Önceki bağlam özeti/);
  assert.match(m2, /büyük iş/);
  assert.equal(sm.decorate('left', sid, 'x', true, 'claude').includes('Önceki bağlam özeti'), false); // özet bir kez
  // kalıcılık: yeniden yükleme
  const sm2 = createSessionMain({ dir, send() {} });
  assert.equal(sm2.get().state.slots.left.tabs.length, 1);
  assert.equal(sm2.get().state.slots.right.tabs.length, 0);
  // bilinmeyen oturum: varsayılan (kapalı) ayarlar
  assert.equal(sm.noteTurn('left', 's99', { promptChars: 1e7, reply: '' }), '');
  assert.equal(sm.decorate('left', '../x', 'm', true, 'claude'), 'm');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Kurallar kutusu örneği yalnızca placeholder metnidir; kişisel veri içermez', () => {
  const PT = require('../src/ui/app/panel-tabs');
  assert.ok(PT.RULES_EXAMPLE.length > 60 && PT.RULES_EXAMPLE.length < 600);
  assert.match(PT.RULES_EXAMPLE, /silik/);
  assert.doesNotMatch(PT.RULES_EXAMPLE, /Lethe|haiku|@|C:\\/i);
  const ad = os.userInfo().username; // geliştiren kişinin adı metne sızmasın
  if (ad.length > 3) assert.ok(!PT.RULES_EXAMPLE.toLowerCase().includes(ad.toLowerCase()), 'bilgisayar kullanıcısının adı örnekte geçmemeli');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/app/panel-tabs.js'), 'utf8');
  // gerçek değer olarak atanmamalı: yalnızca placeholder özniteliği
  assert.match(src, /placeholder: RULES_EXAMPLE/);
  assert.doesNotMatch(src, /ta\.value = RULES_EXAMPLE|value: RULES_EXAMPLE/);
});

test('yeni IPC kanalları handleSecure ile kayıtlı; ana dala gönderme yolu yok', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src/main/main.js'), 'utf8');
  for (const ch of ['session:get', 'session:save', 'session:usage', 'skill:status', 'skill:setConfig', 'skill:pick', 'skill:publish']) {
    assert.match(main, new RegExp("handleSecure\\('" + ch + "'"), ch);
    assert.doesNotMatch(main, new RegExp("ipcMain\\.handle\\('" + ch + "'"), ch);
  }
  const skill = fs.readFileSync(path.join(__dirname, '..', 'src/main/skill-main.js'), 'utf8');
  assert.doesNotMatch(skill, /refs\/heads\/main|--force|push', '-f/);
  for (const f of ['src/ui/app/session-tabs.js', 'src/ui/settings/skill-ui.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /\.innerHTML\s*=|insertAdjacentHTML\(|\beval\(/, f);
  }
});
