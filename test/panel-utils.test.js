'use strict';
// Çalıştır: node --test test/panel-utils.test.js   (proje klasöründen)
// Tüm zaman bağımlı testler sahte saatle (sabit 'now') çalışır; Date.now kullanılmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/shared/panel-utils');
const B = require('../src/shared/brain-utils');

// Yerel saat: 2026-03-10 10:00 (testler yerel saate göre hesaplanır).
const NOW = new Date(2026, 2, 10, 10, 0, 0, 0).getTime();
const at = (h, m, d = 0) => new Date(2026, 2, 10 + d, h, m, 0, 0).getTime();
const MIN = 60000;
const HOUR = 60 * MIN;

function rem(over) {
  return Object.assign(
    { id: 'r_a1', text: 'test', kind: 'once', at: NOW + HOUR, everyMin: 0, time: '09:00', deliver: 'show', enabled: true, created: 0, lastFired: 0, missedCount: 0 },
    over,
  );
}

// ---------- şablonlar, tahmin, maliyet ----------

test('şablonlar boş değil ve sınırlar içinde', () => {
  assert.ok(P.TEMPLATES.rules.length >= 4);
  for (const t of P.TEMPLATES.rules) {
    assert.ok(t.name && t.text.trim().length > 0);
    assert.ok(t.text.length <= P.LIMITS.rules, t.id);
    const items = t.text.split('\n').filter((l) => l.startsWith('- ')).length;
    assert.ok(items >= 4 && items <= 8, t.id + ' madde sayısı ' + items);
    assert.ok(t.text.startsWith('## '));
  }
  for (const t of P.TEMPLATES.notes) {
    assert.ok(t.text.trim().length > 0 && t.text.length <= P.LIMITS.notes, t.id);
  }
  for (const t of P.TEMPLATES.reminders) {
    assert.ok(t.text.length > 0 && t.text.length <= P.LIMITS.reminderText, t.id);
    assert.ok(['once', 'every', 'daily'].includes(t.kind));
    assert.ok(['show', 'next', 'now'].includes(t.deliver));
  }
});

test('estimateTokens: boş 0, Türkçe ~chars/3.2', () => {
  assert.equal(P.estimateTokens(''), 0);
  assert.equal(P.estimateTokens(null), 0);
  assert.equal(P.estimateTokens('a'.repeat(32)), 10);
});

test('describeRulesCost: kapalı/boş 0; always her mesaj; first yalnız ilk; brain 0', () => {
  assert.equal(P.describeRulesCost({ text: 'x'.repeat(100), enabled: false, mode: 'always' }).tokens, 0);
  assert.equal(P.describeRulesCost({ text: '', enabled: true, mode: 'always' }).tokens, 0);
  const a = P.describeRulesCost({ text: 'x'.repeat(200), enabled: true, mode: 'always' });
  assert.equal(a.perMessage, true);
  assert.ok(a.tokens > 0);
  assert.match(a.note, /her mesajda/);
  const f = P.describeRulesCost({ text: 'x'.repeat(200), enabled: true, mode: 'first' });
  assert.equal(f.perMessage, false);
  assert.equal(f.tokens, a.tokens);
  const b = P.describeRulesCost({ text: 'x'.repeat(200), enabled: true, mode: 'brain' }, { beyinActive: true });
  assert.equal(b.tokens, 0);
});

// ---------- veri modeli ----------

test('defaultData: v=1, iki slot, layout alanı yok', () => {
  const d = P.defaultData();
  assert.equal(d.v, 1);
  assert.deepEqual(Object.keys(d.slots).sort(), ['left', 'right']);
  assert.equal('layout' in d, false);
  assert.deepEqual(d.slots.left, P.defaultSlot());
  assert.equal(d.slots.left.rules.mode, 'always');
  assert.equal(d.slots.left.brain.mode, 'ekonomik');
});

test('sanitize: bozuk girdi güvenli varsayılana döner', () => {
  for (const bad of [null, undefined, 'x', 5, [], { slots: 'x' }, { slots: { left: 7 } }]) {
    const d = P.sanitize(bad);
    assert.equal(d.v, 1);
    assert.deepEqual(d.slots.left, P.defaultSlot());
    assert.deepEqual(d.slots.right, P.defaultSlot());
  }
});

test('sanitize: sınırlar, bilinmeyen alan, geçersiz kind/mode/deliver, tekrar kimlik', () => {
  const raw = {
    evil: 1,
    slots: {
      left: {
        secret: 'x',
        rules: { text: 'k'.repeat(5000), enabled: 'evet', mode: 'hepsi', extra: 1 },
        notes: { text: 'n'.repeat(9000) },
        reminders: [
          { id: 'r_1', text: 'a', kind: 'zaman', at: 5, deliver: 'bilmem', enabled: true },
          { id: 'r_1', text: 'dup', kind: 'once', at: 6 },
          { id: 'bad id', text: 'x', kind: 'once' },
          { id: 'r_2', text: '', kind: 'once' },
          { id: 'r_3', text: 'y'.repeat(400), kind: 'every', everyMin: 99999 },
        ],
        pendingNext: ['  ok  ', '', 5, 'z'.repeat(400), 'a', 'b', 'c', 'd', 'e'],
        brain: { connected: 1, mode: 'xx' },
        brainMark: 'yes',
      },
    },
  };
  const d = P.sanitize(raw);
  const L = d.slots.left;
  assert.equal(L.rules.text.length, P.LIMITS.rules);
  assert.equal(L.rules.enabled, false);
  assert.equal(L.rules.mode, 'always');
  assert.equal(L.notes.text.length, P.LIMITS.notes);
  assert.equal(L.reminders.length, 2);
  assert.equal(L.reminders[0].kind, 'once');
  assert.equal(L.reminders[0].deliver, 'show');
  assert.equal(L.reminders[1].everyMin, 10080);
  assert.equal(L.reminders[1].text.length, P.LIMITS.reminderText);
  assert.equal(L.pendingNext[0], 'ok');
  assert.equal(L.pendingNext.length, P.LIMITS.pendingNext);
  assert.equal(L.pendingNext[1].length, P.LIMITS.reminderText);
  assert.deepEqual(L.brain, { connected: false, mode: 'ekonomik' });
  assert.equal(L.brainMark, false);
  assert.equal('secret' in L, false);
  assert.equal('evil' in d, false);
  assert.equal('extra' in L.rules, false);
});

test('sanitize: 50 hatırlatıcı sınırı ve girdiyi değiştirmez', () => {
  const list = [];
  for (let i = 0; i < 60; i++) list.push({ id: 'r_' + i, text: 'x', kind: 'once', at: i });
  const raw = { slots: { right: { reminders: list } } };
  const copy = JSON.stringify(raw);
  assert.equal(P.sanitize(raw).slots.right.reminders.length, P.LIMITS.reminders);
  assert.equal(JSON.stringify(raw), copy);
});

// ---------- istem derleme ----------

test('composePrompt: always her mesaja kuralı ekler; mesaj aynen sonda', () => {
  const slot = P.defaultSlot();
  slot.rules = { text: '## Kural\n- Türkçe yaz.', enabled: true, mode: 'always' };
  const r1 = P.composePrompt('merhaba', slot, { isFirst: true });
  const r2 = P.composePrompt('ikinci', slot, { isFirst: false });
  assert.equal(r1.usedRules, true);
  assert.equal(r2.usedRules, true);
  assert.ok(r1.text.startsWith('[Panel kuralları – uygulama ekledi]\n## Kural'));
  assert.ok(r1.text.includes('\n[/Kurallar]\n\n'));
  assert.ok(r1.text.endsWith('merhaba'));
  assert.ok(r2.text.endsWith('ikinci'));
});

test('composePrompt: first yalnız oturum başında', () => {
  const slot = P.defaultSlot();
  slot.rules = { text: 'Kural', enabled: true, mode: 'first' };
  assert.equal(P.composePrompt('a', slot, { isFirst: true }).usedRules, true);
  const later = P.composePrompt('a', slot, { isFirst: false });
  assert.equal(later.usedRules, false);
  assert.equal(later.text, 'a');
});

test('composePrompt: brain modunda kural eklenmez (özet taşır)', () => {
  const slot = P.defaultSlot();
  slot.rules = { text: 'Kural', enabled: true, mode: 'brain' };
  const r = P.composePrompt('a', slot, { isFirst: true, beyinDigestIncluded: true });
  assert.equal(r.usedRules, false);
  assert.equal(r.text, 'a');
});

test('composePrompt: kapalı kural ve boş kural eklenmez', () => {
  const slot = P.defaultSlot();
  slot.rules = { text: 'Kural', enabled: false, mode: 'always' };
  assert.equal(P.composePrompt('a', slot, { isFirst: true }).text, 'a');
  slot.rules = { text: '  ', enabled: true, mode: 'always' };
  assert.equal(P.composePrompt('a', slot, { isFirst: true }).text, 'a');
});

test('composePrompt: bekleyen hatırlatıcılar satır satır, mesajdan önce', () => {
  const slot = P.defaultSlot();
  slot.pendingNext = ['Su iç', 'Commit yap'];
  const r = P.composePrompt('soru', slot, { isFirst: true });
  assert.equal(r.usedPending, 2);
  assert.equal(r.usedRules, false);
  assert.equal(r.text, '[Hatırlatıcı] Su iç\n[Hatırlatıcı] Commit yap\n\nsoru');
});

test('composePrompt: çift ekleme önlenir (kural metni zaten varsa tekrar eklenmez)', () => {
  const slot = P.defaultSlot();
  slot.rules = { text: 'Kural', enabled: true, mode: 'always' };
  const once = P.composePrompt('mesaj', slot, { isFirst: true }).text;
  const twice = P.composePrompt(once, slot, { isFirst: false });
  assert.equal(twice.usedRules, false);
  assert.equal(twice.text, once);
  assert.equal(twice.text.split('[Panel kuralları').length - 1, 1);
});

test('clearPending: yeni nesne, bekleyenler boş, girdi değişmez', () => {
  const slot = P.defaultSlot();
  slot.pendingNext = ['a'];
  const c = P.clearPending(slot);
  assert.deepEqual(c.pendingNext, []);
  assert.deepEqual(slot.pendingNext, ['a']);
  assert.notEqual(c, slot);
});

// ---------- sır denetimi ----------

test('secretCheck: gerçek sırları yakalar', () => {
  const samples = [
    'sk-' + 'a'.repeat(30),
    'ghp_' + 'A1'.repeat(18),
    'AKIA' + 'ABCDEFGHIJKLMNOP',
    'Bearer abcdefghijklmnopqrstu',
    'password: hunter2xyz',
    'eyJhbGciOiJIUzI1NiJ9' + '.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    '4111111111111111',
    'kart 4111 1111 1111 1111 ile',
    '-----BEGIN PRIVATE KEY-----',
    'anahtar=Xk92mPq7',
  ];
  for (const s of samples) {
    const r = P.secretCheck(s);
    assert.equal(r.ok, false, 'yakalanmalıydı: ' + s);
    assert.equal(typeof r.reason, 'string');
  }
});

test('secretCheck: normal Türkçe cümleler ve kısa ifadeler geçer', () => {
  const samples = [
    'Bugün hatırlatıcıları test ettim, her şey yolunda.',
    'Yarın saat 14:30 da toplantı var.',
    'merhaba dünya',
    'Parola sıfırlama sayfasını düzelttik.',
    'Token: 5',
    'Kart numarası 12 haneli olmalı.',
    'Telefon 0555 123 45 67',
    'Lütfen kısa tut.',
    '',
  ];
  for (const s of samples) assert.equal(P.secretCheck(s).ok, true, s);
  assert.equal(P.secretCheck('4111111111111112').ok, true, 'Luhn geçmeyen sayı');
});

// ---------- komut ayrıştırma ----------

test('parseCommand: komut, +forward, bilinmeyen, yol/URL komut değil, çok satır', () => {
  assert.deepEqual(P.parseCommand('/not bu bir not').cmd, 'not');
  assert.equal(P.parseCommand('/not bu bir not').args, 'bu bir not');
  assert.equal(P.parseCommand('/not bu bir not').forward, false);

  const f = P.parseCommand('/kural her zaman Türkçe yaz +');
  assert.equal(f.cmd, 'kural');
  assert.equal(f.args, 'her zaman Türkçe yaz');
  assert.equal(f.forward, true);

  assert.equal(P.parseCommand('/hatırla 30dk su iç').cmd, 'hatirla');
  assert.equal(P.parseCommand('/yardim').args, '');
  assert.equal(P.parseCommand('/ara').args, '');
  assert.equal(P.parseCommand('/unut 2').args, '2');

  const bil = P.parseCommand('/foo bar');
  assert.equal(bil.cmd, 'bilinmeyen');
  assert.equal(bil.args, 'bar');

  assert.equal(P.parseCommand('/usr/bin'), null);
  assert.equal(P.parseCommand('/home/x'), null);
  assert.equal(P.parseCommand('/usr /bin'), null);
  assert.equal(P.parseCommand('https://example.com/a'), null);
  assert.equal(P.parseCommand('/a'), null);
  assert.equal(P.parseCommand('/1 x'), null);
  assert.equal(P.parseCommand('/not a\n/kural b'), null);
  assert.equal(P.parseCommand('düz metin'), null);
  assert.equal(P.parseCommand('/'), null);
  assert.equal(P.parseCommand(null), null);
});

test('COMMANDS: beklenen komutlar ve açıklamalar', () => {
  const names = P.COMMANDS.map((c) => c.cmd);
  assert.deepEqual(names, ['not', 'kural', 'hatirla', 'ara', 'unut', 'yardim']);
  for (const c of P.COMMANDS) assert.ok(c.usage.startsWith('/') && c.desc.length > 0);
});

// ---------- zaman ayrıştırma ----------

test('parseWhen: göreli süreler', () => {
  assert.deepEqual(P.parseWhen('30dk', NOW), { ok: true, at: NOW + 30 * MIN, kind: 'once' });
  assert.equal(P.parseWhen('2 saat', NOW).at, NOW + 2 * HOUR);
  assert.equal(P.parseWhen('2sa', NOW).at, NOW + 2 * HOUR);
  assert.equal(P.parseWhen('45 dakika', NOW).at, NOW + 45 * MIN);
  assert.equal(P.parseWhen('1g', NOW).at, NOW + 24 * HOUR);
  assert.equal(P.parseWhen('0dk', NOW).ok, false);
});

test('parseWhen: saat (bugün ya da geçtiyse yarın), yarın, her gün, her N dk', () => {
  const a = P.parseWhen('14:30', NOW);
  assert.deepEqual(a, { ok: true, at: at(14, 30), kind: 'once', time: '14:30' });
  const b = P.parseWhen('09:00', NOW);
  assert.equal(b.at, at(9, 0, 1));
  assert.equal(b.kind, 'once');
  const c = P.parseWhen('yarın 09:00', NOW);
  assert.equal(c.at, at(9, 0, 1));
  assert.equal(c.kind, 'once');
  const d = P.parseWhen('her gün 09:00', NOW);
  assert.equal(d.kind, 'daily');
  assert.equal(d.time, '09:00');
  assert.equal(d.at, at(9, 0, 1));
  const d2 = P.parseWhen('her gün 18:15', NOW);
  assert.equal(d2.at, at(18, 15, 0));
  const e = P.parseWhen('her 90dk', NOW);
  assert.equal(e.kind, 'every');
  assert.equal(e.everyMin, 90);
  assert.equal(e.at, NOW + 90 * MIN);
});

test('parseWhen: geçersiz biçimler reason döner', () => {
  for (const s of ['', 'abc', '25:00', '12:60', 'her 8g', '0', '-5dk', 'yarın 99:99']) {
    const r = P.parseWhen(s, NOW);
    assert.equal(r.ok, false, s);
    assert.equal(typeof r.reason, 'string');
  }
});

test('nextAt: every ve daily', () => {
  assert.equal(P.nextAt({ kind: 'every', everyMin: 45 }, NOW), NOW + 45 * MIN);
  const daily = { kind: 'daily', time: '09:00' };
  assert.equal(P.nextAt(daily, at(8, 0)), at(9, 0));
  assert.equal(P.nextAt(daily, at(10, 0)), at(9, 0, 1));
  assert.equal(P.nextAt(daily, at(9, 0)), at(9, 0, 1));
});

// ---------- hatırlatıcı zamanlayıcı ----------

test('dueReminders: once vadesi gelince kart, enabled kapanır', () => {
  const r = rem({ id: 'r_o', at: NOW - 10000 });
  const { due, updated } = P.dueReminders([r], NOW);
  assert.equal(due.length, 1);
  assert.equal(due[0].missed, false);
  assert.equal(due[0].id, 'r_o');
  assert.equal(updated[0].enabled, false);
  assert.equal(updated[0].lastFired, NOW);
  assert.equal(updated[0].missedCount, 0);
});

test('dueReminders: once kaçırılmışsa (60 sn+) missed ve missedCount artar', () => {
  const r = rem({ id: 'r_k', at: NOW - 5 * MIN });
  const { due, updated } = P.dueReminders([r], NOW);
  assert.equal(due[0].missed, true);
  assert.equal(updated[0].missedCount, 1);
  assert.equal(updated[0].enabled, false);
});

test('dueReminders: vadesi gelmemiş ve kapalılar yok sayılır', () => {
  const future = rem({ id: 'r_f', at: NOW + MIN });
  const off = rem({ id: 'r_x', at: NOW - MIN, enabled: false });
  const r = P.dueReminders([future, off], NOW);
  assert.deepEqual(r, { due: [], updated: [] });
});

test('dueReminders: every zamanında vade ilerler (at + everyMin)', () => {
  const r = rem({ id: 'r_e', kind: 'every', everyMin: 60, at: NOW });
  const { due, updated } = P.dueReminders([r], NOW + 5000);
  assert.equal(due[0].missed, false);
  assert.equal(updated[0].at, NOW + 60 * MIN);
  assert.equal(updated[0].enabled, true);
});

test('dueReminders: kaçırılan tekrarlı TEK kart, vade şimdiden sonraya çekilir', () => {
  const r = rem({ id: 'r_m', kind: 'every', everyMin: 60, at: NOW - 3.5 * HOUR });
  const { due, updated } = P.dueReminders([r], NOW);
  assert.equal(due.length, 1);
  assert.equal(due[0].missed, true);
  assert.equal(updated[0].missedCount, 1);
  assert.equal(updated[0].at, NOW + 60 * MIN);
});

test('dueReminders: daily zamanında bir sonraki gün 09:00', () => {
  const r = rem({ id: 'r_d', kind: 'daily', time: '09:00', at: at(9, 0) });
  const { due, updated } = P.dueReminders([r], at(9, 0) + 20000);
  assert.equal(due.length, 1);
  assert.equal(due[0].missed, false);
  assert.equal(updated[0].at, at(9, 0, 1));
});

test('reconcileOnStart: kaçanlar missed:true ile gelir; tekrarlılar tek kart', () => {
  const list = [
    rem({ id: 'r_a', kind: 'every', everyMin: 30, at: NOW - 2 * HOUR }),
    rem({ id: 'r_b', kind: 'once', at: NOW - 1000 }),
    rem({ id: 'r_c', kind: 'once', at: NOW + HOUR }),
    rem({ id: 'r_d', kind: 'once', at: NOW - MIN, enabled: false }),
  ];
  const { due, updated } = P.reconcileOnStart(list, NOW);
  assert.deepEqual(due.map((d) => d.id), ['r_a', 'r_b']);
  assert.ok(due.every((d) => d.missed === true));
  const a = updated.find((u) => u.id === 'r_a');
  assert.equal(a.at, NOW + 30 * MIN);
  assert.equal(a.missedCount, 1);
  assert.equal(updated.find((u) => u.id === 'r_b').enabled, false);
});

// ---------- beyin yazma ----------

test('brainTarget: not -> Journal.md, kural -> Kurallar.md', () => {
  assert.equal(P.brainTarget('not').file, 'Journal.md');
  assert.equal(P.brainTarget('kural').file, 'Kurallar.md');
  assert.equal(P.brainTarget('baska'), null);
});

test('brainAppend not: tarih satırı ekler, en çok 200 karakter', () => {
  const r = P.brainAppend('# Günlük\n', 'not', 'Yeni  özellik\neklendi', '2026-03-10');
  assert.equal(r.action, 'append');
  assert.equal(r.text, '# Günlük\n2026-03-10 - Yeni özellik eklendi\n');
  const long = P.brainAppend('', 'not', 'kelime '.repeat(70), '2026-03-10');
  const line = long.text.replace(/\n$/, '');
  assert.equal(line.length, 200);
  assert.ok(line.endsWith('…'));
});

test('brainAppend kural: madde ekler; CRLF korunur', () => {
  const r = P.brainAppend('# Kurallar\r\n\r\n', 'kural', 'Türkçe yaz', '2026-03-10');
  assert.equal(r.action, 'append');
  assert.equal(r.text, '# Kurallar\r\n\r\n- Türkçe yaz\r\n');
  assert.equal(r.text.replace(/\r\n/g, '').includes('\n'), false);
});

test('brainAppend kural: 1500 karakteri aşarsa full, metin değişmez', () => {
  const cur = '# Kurallar\n' + 'x'.repeat(1480) + '\n';
  const r = P.brainAppend(cur, 'kural', 'yeni kural burada', '2026-03-10');
  assert.equal(r.action, 'full');
  assert.equal(r.text, cur);
});

test('brainAppend: sır görünce secret, metin değişmez', () => {
  const cur = '# Günlük\n';
  const r = P.brainAppend(cur, 'not', 'password: hunter2xyz', '2026-03-10');
  assert.equal(r.action, 'secret');
  assert.equal(r.text, cur);
  assert.equal(typeof r.note, 'string');
});

test('brainAppend: boş metin ve bilinmeyen tür yazmaz', () => {
  assert.equal(P.brainAppend('x\n', 'not', '   ', '2026-03-10').action, 'none');
  assert.equal(P.brainAppend('x\n', 'hepsi', 'a', '2026-03-10').action, 'none');
});

// ---------- işaretli blok: panel kuralları ----------

test('mergePanelRules: ekle, güncelle, aynıysa dokunma, boşsa kaldır; blok dışına dokunmaz', () => {
  const base = '# Proje\n\nÜst metin.\n';
  const c = P.mergePanelRules(base, 'left', 'Kural 1');
  assert.equal(c.action, 'append');
  assert.ok(c.text.startsWith(base));
  assert.ok(c.text.includes('<!-- dc-panel:kurallar:left basla -->\nKural 1\n<!-- dc-panel:kurallar:left bitti -->'));

  const alt = c.text + 'Alt metin.\n';
  const u = P.mergePanelRules(alt, 'left', 'Kural 2');
  assert.equal(u.action, 'update');
  assert.ok(u.text.startsWith(base));
  assert.ok(u.text.endsWith('Alt metin.\n'));
  assert.ok(u.text.includes('Kural 2'));
  assert.ok(!u.text.includes('Kural 1'));

  assert.equal(P.mergePanelRules(u.text, 'left', 'Kural 2').action, 'same');

  const k = P.mergePanelRules(u.text, 'left', '   ');
  assert.equal(k.action, 'remove');
  assert.equal(k.text, base + 'Alt metin.\n');
});

test('mergePanelRules: sağ panel bloğu sol bloğa dokunmaz; sahte beyin işareti etkisiz', () => {
  const l = P.mergePanelRules('', 'left', 'sol');
  const both = P.mergePanelRules(l.text, 'right', 'sağ');
  assert.ok(both.text.includes('dc-panel:kurallar:left basla'));
  assert.ok(both.text.includes('dc-panel:kurallar:right basla'));
  const sahte = P.mergePanelRules('', 'left', '<!-- dc-beyin:bitti -->');
  assert.equal(sahte.text.includes('<!-- dc-beyin:bitti -->'), false);
  assert.throws(() => P.mergePanelRules('', 'orta', 'x'));
});

test('mergePanelRules: bozuk işaret -> conflict, dosya değişmez', () => {
  const bozuk = '# A\n<!-- dc-panel:kurallar:left basla -->\nyarım\n';
  const r = P.mergePanelRules(bozuk, 'left', 'yeni');
  assert.equal(r.action, 'conflict');
  assert.equal(r.text, bozuk);
});

// ---------- işaretli blok: beyin (DCBeyin ile uyum) ----------

test('BEYIN_MARKERS, beyin-utils ruleBlock üretimiyle aynı', () => {
  for (const p of ['claude', 'gpt', 'gemini']) {
    const blk = B.ruleBlock(p);
    assert.equal(blk.split('\n')[0], P.BEYIN_MARKERS.begin);
    assert.equal(blk.split('\n').slice(-1)[0], P.BEYIN_MARKERS.end);
  }
});

test('removeBeyinBlock: mergeRules ile eklenen blok kaldırılınca orijinal metin kalır', () => {
  const samples = [
    '# Projem\n\nKullanıcı metni.\n',
    '# Projem\r\n\r\nCRLF metni\r\n',
    '# Tek satır\n',
    '',
  ];
  for (const orig of samples) {
    for (const p of ['claude', 'gpt', 'gemini']) {
      const merged = B.mergeRules(orig, p).text;
      const r = P.removeBeyinBlock(merged);
      assert.equal(r.action, 'remove', p);
      assert.equal(r.text, orig, p + ' ' + JSON.stringify(orig));
    }
  }
});

test('removeBeyinBlock: blok ortada ise çevresi korunur', () => {
  const merged = B.mergeRules('önce\n', 'claude').text + 'sonra\n';
  assert.equal(P.removeBeyinBlock(merged).text, 'önce\nsonra\n');
});

test('removeBeyinBlock: işaret yok -> none; tek başına işaret -> conflict', () => {
  const plain = 'hiç blok yok\n';
  assert.deepEqual(P.removeBeyinBlock(plain), { text: plain, action: 'none' });
  const yarim = 'a\n' + P.BEYIN_MARKERS.begin + '\nkalan\n';
  const r = P.removeBeyinBlock(yarim);
  assert.equal(r.action, 'conflict');
  assert.equal(r.text, yarim);
  const ters = P.BEYIN_MARKERS.end + '\n' + P.BEYIN_MARKERS.begin + '\n';
  assert.equal(P.removeBeyinBlock(ters).action, 'conflict');
});

// ---------- veri şekli yardımcıları ----------

test('brainPanelRulesBlock: işaretler ve gövde', () => {
  const blk = P.brainPanelRulesBlock('right', '  satır\r\nikinci  ');
  assert.equal(blk, '<!-- dc-panel:kurallar:right basla -->\nsatır\nikinci\n<!-- dc-panel:kurallar:right bitti -->');
});
