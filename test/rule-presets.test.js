'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/shared/rule-presets.js');

const mk = () => {
  let s = R.empty();
  s = R.addRule(s, { name: 'Kısa cevap', group: 'Kod yazma', text: 'Kısa yaz.' }).state;
  s = R.addRule(s, { name: 'İnceleme', group: 'İnceleme', text: 'Hataları sırala.' }).state;
  s = R.addRule(s, { name: 'Selam', group: '', text: 'Merhaba de.' }).state;
  return s;
};

test('bozuk/eksik dosya boş liste verir; sürüm uyuşmazsa boş', () => {
  for (const x of [null, undefined, 'x', 5, [], {}, { v: 2, rules: [{ name: 'a', text: 'b' }] }]) assert.deepEqual(R.sanitize(x), R.empty());
});

test('sanitize: bilinmeyen alan atılır, sınırlar uygulanır, kötü kayıt düşer', () => {
  const s = R.sanitize({ v: 1, evil: 1, groups: ['G', 'G', '', 'x'.repeat(99)], rules: [
    { id: 'r1', name: 'n'.repeat(99), group: 'G', text: 'm', extra: 'x' },
    { id: 'r1', name: 'çift id', text: 't' },
    { name: '', text: 't' }, { name: 'a', text: '   ' }, 'bozuk', null,
  ] });
  assert.equal(Array.from(s.rules[0].name).length, 60);
  assert.deepEqual(Object.keys(s.rules[0]).sort(), ['ask', 'auto', 'group', 'id', 'name', 'text']);
  assert.equal(s.rules.length, 2);
  assert.notEqual(s.rules[0].id, s.rules[1].id);
  assert.equal(s.groups.length, 2);
  assert.equal(Array.from(s.groups[1]).length, 40);
});

test('en çok 200 kural ve 30 grup', () => {
  let s = R.empty();
  for (let i = 0; i < 200; i++) s = R.addRule(s, { name: 'k' + i, text: 't' }).state;
  assert.match(R.addRule(s, { name: 'fazla', text: 't' }).error, /200/);
  let g = R.empty();
  for (let i = 0; i < 30; i++) g = R.addGroup(g, 'g' + i).state;
  assert.match(R.addGroup(g, 'fazla').error, /30/);
  assert.equal(R.sanitize({ v: 1, rules: Array.from({ length: 300 }, (_, i) => ({ name: 'k' + i, text: 't' })) }).rules.length, 200);
});

test('ekle/düzenle/yeniden adlandır/sil; girdi değişmez', () => {
  const s = mk();
  const snap = JSON.stringify(s);
  const u = R.updateRule(s, 'r1', { name: 'Yeni ad', text: 'Yeni metin' }).state;
  assert.equal(u.rules[0].name, 'Yeni ad');
  assert.equal(JSON.stringify(s), snap);
  assert.match(R.updateRule(s, 'r1', { name: ' ' }).error, /ad/);
  assert.match(R.updateRule(s, 'yok', { name: 'a' }).error, /bulunamadı/);
  assert.equal(R.removeRule(s, 'r2').rules.length, 2);
  assert.match(R.addRule(s, { name: '', text: 'x' }).error, /ad/);
  assert.match(R.addRule(s, { name: 'a', text: '' }).error, /metni/);
});

test('gruba taşı; grup ekle/yeniden adlandır/sil (kurallar grupsuz kalır)', () => {
  let s = mk();
  s = R.moveRule(s, 'r3', 'Kişisel').state;
  assert.equal(s.rules[2].group, 'Kişisel');
  assert.ok(s.groups.includes('Kişisel'));
  s = R.renameGroup(s, 'Kod yazma', 'Kodlama').state;
  assert.equal(s.rules[0].group, 'Kodlama');
  assert.match(R.renameGroup(s, 'Kodlama', 'İnceleme').error, /var/);
  assert.match(R.addGroup(s, 'Kodlama').error, /zaten/);
  s = R.removeGroup(s, 'Kodlama');
  assert.equal(s.rules.length, 3);
  assert.equal(s.rules[0].group, '');
  assert.ok(!s.groups.includes('Kodlama'));
});

test('gruplama ve arama', () => {
  const s = mk();
  const all = R.grouped(s, '');
  assert.deepEqual(all.map((x) => x.group), ['Kod yazma', 'İnceleme', '']);
  assert.deepEqual(R.grouped(s, 'hata').map((x) => x.group), ['İnceleme']);
  assert.deepEqual(R.grouped(s, 'İNCELEME').map((x) => x.rules.length), [1]);
  assert.deepEqual(R.grouped(s, 'yokyok'), []);
});

test('uygula: değiştir / sona ekle / çoklu birleştirme / sınır', () => {
  const s = mk();
  const [a, b] = s.rules;
  assert.equal(R.applyText('eski', [a], 'replace').text, 'Kısa yaz.');
  assert.equal(R.applyText('eski\n', [a], 'append').text, 'eski\n\nKısa yaz.');
  assert.equal(R.applyText('', [a], 'append').text, 'Kısa yaz.');
  const m = R.applyText('', [a, b], 'replace');
  assert.equal(m.text, 'Kısa yaz.\n\nHataları sırala.');
  assert.equal(m.label, 'Kısa cevap + İnceleme');
  const t = R.applyText('x'.repeat(10), [a], 'append', 12);
  assert.equal(Array.from(t.text).length, 12);
  assert.equal(t.truncated, true);
  assert.equal(R.applyText('', [a], 'replace', 100).truncated, false);
});

test('kaynak güvenliği: arayüz innerHTML kullanmaz, IPC handleSecure, uygulama göndermez', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const ui = rd('src/ui/settings/rule-presets-ui.js');
  assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML\(|\beval\(/.test(ui));
  assert.ok(!/cliSend|\.send\(/.test(ui));
  assert.match(rd('src/main/main.js'), /handleSecure\('panel:presetsGet'/);
  assert.match(rd('src/main/main.js'), /handleSecure\('panel:presetsSave'/);
  assert.match(rd('src/ui/app/panel-tabs.js'), /placeholder: RULES_EXAMPLE/);
});
