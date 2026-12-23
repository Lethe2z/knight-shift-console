'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const I18n = require('../src/shared/i18n');
const EN = require('../src/shared/i18n-en');
const P = require('../src/shared/panel-utils');

test.afterEach(() => I18n.setLanguage('tr'));

test('tr: Türkçede metin aynen kalır, İngilizcede çevrilir, çevirisi olmayan olduğu gibi döner', () => {
  const ad = 'Claude';
  assert.equal(I18n.tr('Kapat'), 'Kapat');
  assert.equal(I18n.tr`Hedef: ${ad}`, 'Hedef: Claude');
  I18n.setLanguage('en');
  assert.equal(I18n.tr('Kapat'), 'Close');
  assert.equal(I18n.tr`Hedef: ${ad}`, 'Target: Claude');
  assert.equal(I18n.tr('çevirisi yok'), 'çevirisi yok');
  assert.equal(I18n.tr('constructor'), 'constructor');
});

test('tanınmayan dil varsayılana (İngilizce) düşer', () => {
  for (const code of [null, undefined, 'xx', 'toString']) { I18n.setLanguage(code); assert.equal(I18n.get(), 'en'); }
});

test('sözlük: yer tutucular aynı, İngilizcede Türkçe harf yok', () => {
  const holes = (s) => (s.match(/\{\d+\}/g) || []).sort().join();
  for (const [key, text] of Object.entries(EN)) {
    assert.equal(holes(text), holes(key), key);
    assert.doesNotMatch(text.replace('İ', ''), /[çğışöüÇĞŞÖÜ]/, key);
  }
});

test('İngilizce komut adları ve zaman ifadeleri Türkçeleriyle aynı işi yapar', () => {
  const now = Date.UTC(2026, 0, 5, 8, 0);
  assert.equal(P.parseCommand('/remind 30m tea').cmd, 'hatirla');
  assert.equal(P.parseCommand('/help').cmd, 'yardim');
  for (const [en, tr] of [['30m', '30dk'], ['2 hours', '2sa'], ['1d', '1g'], ['every 90 min', 'her 90dk'], ['every day 09:00', 'her gün 09:00'], ['tomorrow 09:00', 'yarın 09:00']]) {
    assert.deepEqual(P.parseWhen(en, now), P.parseWhen(tr, now), en);
    assert.equal(P.parseWhen(en, now).ok, true, en);
  }
});
