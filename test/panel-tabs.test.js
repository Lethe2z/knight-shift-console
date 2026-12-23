'use strict';
// Çalıştır: node --test test/panel-tabs.test.js   (çalışma klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../src/ui/app/panel-tabs');

const NOW = Date.UTC(2026, 11, 22, 9, 0, 0);

// DCPanel.parseWhen'in küçük bir taklidi (yalnız burada kullanılan biçimler).
function fakeParse(s) {
  if (s === '30dk') return { ok: true, kind: 'once', at: NOW + 30 * 60000 };
  if (s === '60dk') return { ok: true, kind: 'once', at: NOW + 60 * 60000 };
  if (s === 'yarin 09:00') return { ok: true, kind: 'once', at: NOW + 24 * 3600000 };
  if (s === 'her gun 09:00') return { ok: true, kind: 'daily', at: NOW + 3600000, time: '09:00' };
  if (s === 'her 90dk') return { ok: true, kind: 'every', everyMin: 90, at: NOW + 90 * 60000 };
  return { ok: false, reason: 'anlaşılmadı' };
}

test('repeatLabel: tekrar aralığı, her gün ve bir kez metinleri', () => {
  assert.equal(T.repeatLabel({ kind: 'every', everyMin: 300 }), 'her 5 sa');
  assert.equal(T.repeatLabel({ kind: 'every', everyMin: 45 }), 'her 45 dk');
  assert.equal(T.repeatLabel({ kind: 'every', everyMin: 1440 }), 'her 1 g');
  assert.equal(T.repeatLabel({ kind: 'daily', time: '09:00' }), 'her gün 09:00');
  assert.equal(T.repeatLabel({ kind: 'once' }), 'bir kez');
  assert.equal(T.repeatLabel(null), '');
});

test('tabStep: ok tuşları sarar, Home/End uçlara gider, diğer tuşlar -1', () => {
  assert.equal(T.tabStep(0, 'ArrowRight', 4), 1);
  assert.equal(T.tabStep(3, 'ArrowRight', 4), 0);
  assert.equal(T.tabStep(0, 'ArrowLeft', 4), 3);
  assert.equal(T.tabStep(2, 'Home', 4), 0);
  assert.equal(T.tabStep(2, 'End', 4), 3);
  assert.equal(T.tabStep(2, 'a', 4), -1);
  assert.equal(T.tabStep(0, 'ArrowRight', 0), -1);
});

test('statusIdle: yalnız "boşta" boş sayılır', () => {
  assert.equal(T.statusIdle('boşta'), true);
  assert.equal(T.statusIdle(' boşta '), true);
  assert.equal(T.statusIdle('çalışıyor'), false);
  assert.equal(T.statusIdle('kurulu değil'), false);
  assert.equal(T.statusIdle(undefined), false);
});

test('splitWhen: en uzun geçerli zaman öneki ayrılır, kalan metin ayrı döner', () => {
  const a = T.splitWhen('30dk su iç', fakeParse);
  assert.equal(a.when, '30dk');
  assert.equal(a.rest, 'su iç');
  const b = T.splitWhen('yarin 09:00 toplantı hazırla', fakeParse);
  assert.equal(b.when, 'yarin 09:00');
  assert.equal(b.rest, 'toplantı hazırla');
  assert.equal(T.splitWhen('hiçbiri değil', fakeParse), null);
  assert.equal(T.splitWhen('', fakeParse), null);
});

test('normalizeWhen ve makeReminder: alanlar şemaya uyar', () => {
  const w = T.normalizeWhen({ ok: true, kind: 'every', everyMin: 90 }, NOW);
  assert.equal(w.kind, 'every');
  assert.equal(w.everyMin, 90);
  assert.equal(w.at, NOW + 90 * 60000);
  const r = T.makeReminder(T.normalizeWhen(fakeParse('her gun 09:00'), NOW), '  Sabah planı  ', 'show', NOW, 'r_abc');
  assert.equal(r.text, 'Sabah planı');
  assert.equal(r.kind, 'daily');
  assert.equal(r.time, '09:00');
  assert.equal(r.everyMin, 0);
  assert.equal(r.enabled, true);
  assert.equal(r.missedCount, 0);
  assert.equal(r.lastFired, 0);
  assert.equal(r.deliver, 'show');
  const long = T.makeReminder(T.normalizeWhen(fakeParse('30dk'), NOW), 'x'.repeat(400), 'now', NOW, 'r_1');
  assert.equal(long.text.length, 300);
  assert.equal(long.deliver, 'now');
});

test('reminderFromForm: geçersiz girdileri reddeder, geçerli olanı kurar', () => {
  assert.equal(T.reminderFromForm({ text: '  ', kind: 'once', when: '30dk' }, NOW, fakeParse, 'r_1').ok, false);
  const bad = T.reminderFromForm({ text: 'Su', kind: 'every', everyMin: '0', deliver: 'show' }, NOW, fakeParse, 'r_1');
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /10080/);
  assert.equal(T.reminderFromForm({ text: 'Su', kind: 'every', everyMin: '10081' }, NOW, fakeParse, 'r_1').ok, false);
  const every = T.reminderFromForm({ text: 'Su', kind: 'every', everyMin: '90', deliver: 'next' }, NOW, fakeParse, 'r_2');
  assert.equal(every.ok, true);
  assert.equal(every.reminder.kind, 'every');
  assert.equal(every.reminder.everyMin, 90);
  assert.equal(every.reminder.at, NOW + 90 * 60000);
  assert.equal(every.reminder.deliver, 'next');
  const once = T.reminderFromForm({ text: 'Not yaz', kind: 'once', when: '30dk', deliver: 'bilinmeyen' }, NOW, fakeParse, 'r_3');
  assert.equal(once.ok, true);
  assert.equal(once.reminder.kind, 'once');
  assert.equal(once.reminder.deliver, 'show');
  assert.equal(T.reminderFromForm({ text: 'x', kind: 'once', when: 'her gun 09:00' }, NOW, fakeParse, 'r_4').ok, false);
  const daily = T.reminderFromForm({ text: 'Plan', kind: 'daily', time: '09:00' }, NOW, fakeParse, 'r_5');
  assert.equal(daily.ok, true);
  assert.equal(daily.reminder.time, '09:00');
  assert.equal(T.reminderFromForm({ text: 'Plan', kind: 'daily', time: 'x' }, NOW, fakeParse, 'r_6').ok, false);
});

test('costText: token yoksa not, varsa yaklaşık metin ve kapsam', () => {
  assert.equal(T.costText({ tokens: 0, perMessage: false, note: 'Beyin özetinde.' }), 'Beyin özetinde.');
  assert.equal(T.costText({ tokens: 0 }), 'Ek token maliyeti yok.');
  assert.equal(T.costText({ tokens: 42, perMessage: true }), 'Yaklaşık 42 token, her mesajda.');
  assert.equal(T.costText({ tokens: 42, perMessage: false, note: 'Not.' }), 'Yaklaşık 42 token, yalnızca oturum başında. Not.');
});

test('ruleWarnText: yalnız beyin açıkken ve kurallar mesajla gidiyorsa uyarır', () => {
  assert.equal(T.ruleWarnText({ enabled: true, mode: 'always' }, false), '');
  assert.equal(T.ruleWarnText({ enabled: false, mode: 'always' }, true), '');
  assert.equal(T.ruleWarnText({ enabled: true, mode: 'brain' }, true), '');
  assert.notEqual(T.ruleWarnText({ enabled: true, mode: 'first' }, true), '');
});

test('formatSearchLines: en çok 5 satır, dizi ve {results} biçimleri', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ file: 'Notes.md', text: 'satır ' + i }));
  const lines = T.formatSearchLines(many, 5);
  assert.equal(lines.length, 5);
  assert.equal(lines[0], 'Notes.md: satır 0');
  assert.deepEqual(T.formatSearchLines({ results: ['a', '  ', 'b'] }, 5), ['a', 'b']);
  assert.deepEqual(T.formatSearchLines(null, 5), []);
});

test('clampText ve fmtMinutes', () => {
  assert.equal(T.clampText('abcdef', 3), 'abc');
  assert.equal(T.clampText(null, 3), '');
  assert.equal(T.fmtMinutes(120), '2 sa');
  assert.equal(T.fmtMinutes(7), '7 dk');
});

test('modül Node ortamında DOM olmadan yüklenir ve sekmeleri dışa verir', () => {
  assert.equal(typeof T.init, 'function');
  assert.deepEqual(T.TABS.map((t) => t.key), ['konsol', 'kurallar', 'notlar', 'hatirlaticilar']);
  assert.equal(T.init(), false); // window.dc.panel / DCPanel yok: sessizce başlamaz
});
