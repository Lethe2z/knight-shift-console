'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/shared/panel-utils.js');
const RP = require('../src/shared/rule-presets.js');

const slot = (rules) => ({ rules: Object.assign({ text: 'KURAL', enabled: true, mode: 'always' }, rules), notes: { text: '' }, reminders: [], pendingNext: [] });
const has = (r) => r.text.includes('KURAL');

test('otomatik kip: kural her mesaja eklenir (eski kayıtlar da)', () => {
  assert.ok(has(P.composePrompt('merhaba', slot({ auto: true, ask: false }), { isFirst: false })));
  assert.ok(has(P.composePrompt('merhaba', slot({}), { isFirst: false })), 'alan yoksa otomatik sayılır');
  const legacy = P.sanitize({ v: 1, slots: { left: { rules: { text: 'KURAL', enabled: true, mode: 'always' } } } });
  assert.equal(legacy.slots.left.rules.auto, true);
  assert.equal(legacy.slots.left.rules.ask, false);
  assert.ok(has(P.composePrompt('x', legacy.slots.left, {})));
});

test('hiç kipi (otomatik kapalı): kural kayıtlı kalır, mesaja eklenmez', () => {
  const r = P.composePrompt('merhaba', slot({ auto: false }), { isFirst: true });
  assert.ok(!has(r));
  assert.equal(r.text, 'merhaba');
  assert.equal(r.usedRules, false);
});

test('sor kipi: yanıt yoksa eklenmez; "ekle" eklenir; "eklemeden" eklenmez; soru otomatikten önce gelir', () => {
  const s = slot({ ask: true, auto: true });
  assert.ok(!has(P.composePrompt('m', s, { isFirst: false })), 'yanıtsız yol güvenli: eklenmez');
  assert.ok(has(P.composePrompt('m', s, { override: 'add' })));
  assert.ok(!has(P.composePrompt('m', s, { override: 'skip' })));
  // ask + auto kapalı: "ekle" yine de ekler (kullanıcı açıkça istedi)
  assert.ok(has(P.composePrompt('m', slot({ ask: true, auto: false }), { override: 'add' })));
  assert.equal(P.ruleSendMode({ ask: true, auto: true }), 'ask');
  assert.equal(P.ruleSendMode({ ask: false, auto: false }), 'off');
  assert.equal(P.ruleSendMode({}), 'auto');
});

test('ikinci beyin modunda ve kurallar kapalıyken "ekle" bile eklemez; çift ekleme olmaz', () => {
  assert.ok(!has(P.composePrompt('m', slot({ mode: 'brain', ask: true }), { override: 'add' })));
  const off = slot({ ask: true }); off.rules.enabled = false;
  assert.ok(!has(P.composePrompt('m', off, { override: 'add' })));
  const once = P.composePrompt('m', slot({}), {}).text;
  assert.equal(P.composePrompt(once, slot({}), {}).text, once);
});

test('maliyet notu kipe göre; sanitize bozuk değerleri düzeltir', () => {
  assert.match(P.describeRulesCost({ text: 'a', enabled: true, mode: 'always', auto: false }, {}).note, /yalnızca kayıtlı/);
  assert.match(P.describeRulesCost({ text: 'a', enabled: true, mode: 'always', ask: true }, {}).note, /sorulur/);
  const s = P.sanitize({ v: 1, slots: { left: { rules: { text: 'a', auto: 'x', ask: 'y' } } } });
  assert.equal(s.slots.left.rules.auto, true);
  assert.equal(s.slots.left.rules.ask, false);
});

test('kayıtlı kural: auto/ask alanları şemada; uygulamada kip birleşir; eski kayıt otomatik', () => {
  let s = RP.addRule(RP.empty(), { name: 'a', text: 'x', auto: false, ask: false }).state;
  s = RP.addRule(s, { name: 'b', text: 'y', ask: true }).state;
  s = RP.addRule(s, { name: 'c', text: 'z' }).state;
  assert.deepEqual([s.rules[0].auto, s.rules[0].ask], [false, false]);
  assert.deepEqual([s.rules[1].auto, s.rules[1].ask], [true, true]);
  assert.deepEqual([s.rules[2].auto, s.rules[2].ask], [true, false]);
  assert.deepEqual(RP.applyText('', [s.rules[0]], 'replace').send, { auto: false, ask: false });
  assert.deepEqual(RP.applyText('', [s.rules[2], s.rules[1]], 'replace').send, { auto: true, ask: true });
  assert.deepEqual(RP.applyText('', [s.rules[2], s.rules[0]], 'replace').send, { auto: false, ask: false });
  const old = RP.sanitize({ v: 1, rules: [{ id: 'r1', name: 'a', text: 'b' }] });
  assert.deepEqual([old.rules[0].auto, old.rules[0].ask], [true, false]);
  assert.deepEqual([RP.updateRule(s, 'r1', { auto: true }).state.rules[0].auto], [true]);
});
