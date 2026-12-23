'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../src/shared/template-utils');

const ID1 = 'abcd-0001';
const ID2 = 'abcd-0002';
const ID3 = 'abcd-0003';
const snap = (v) => JSON.parse(JSON.stringify(v));
const tpl = (name, extra = {}) => ({ name, text: 'metin ' + name, target: 'panel', ...extra });

test('varsayılan store: 6 şablon, benzersiz kimlik, hepsi geçerli ve tam', () => {
  const s = T.defaultStore();
  assert.equal(s.templates.length, 6);
  assert.deepEqual(
    s.templates.map((t) => t.name),
    ['Kodu incele', 'Hata ayıkla', 'Özetle', 'Test yaz', 'Sadeleştir', 'Açıkla'],
  );
  assert.equal(new Set(s.templates.map((t) => t.id)).size, 6);
  for (const t of s.templates) {
    assert.ok(T.sanitizeTemplate(t), 'geçerli şablon olmalı: ' + t.name);
    assert.equal(t.target, 'panel');
    assert.ok(/^[A-Za-z0-9-]{4,64}$/.test(t.id));
  }
  // Her varsayılan ya ': ' ya da '\n\n' ile bitmeli (kullanıcı altına yapıştırır)
  for (const d of T.DEFAULTS) assert.ok(/(: |\n\n)$/.test(d.text), d.name);
});

test('defaultStore her çağrıda bağımsız bir kopya döner', () => {
  const a = T.defaultStore();
  a.templates[0].name = 'Değişti';
  assert.equal(T.defaultStore().templates[0].name, 'Kodu incele');
});

test('sanitizeTemplate: ad ve metin kırpılır, boşsa null, 60/20000 sınırı', () => {
  const ok = T.sanitizeTemplate({ name: '  Özet  ', text: '  merhaba  ' });
  assert.equal(ok.name, 'Özet');
  assert.equal(ok.text, 'merhaba');
  assert.equal(T.sanitizeTemplate({ name: '   ', text: 'x' }), null);
  assert.equal(T.sanitizeTemplate({ name: 'x', text: '   ' }), null);
  assert.equal(T.sanitizeTemplate({ name: 42, text: 'x' }), null);
  assert.equal(T.sanitizeTemplate(null), null);
  assert.equal(T.sanitizeTemplate('metin'), null);
  assert.equal(T.sanitizeTemplate({ name: 'a'.repeat(100), text: 'x' }).name.length, 60);
  assert.equal(T.sanitizeTemplate({ name: 'x', text: 'b'.repeat(20001) }).text.length, 20000);
});

test('sanitizeTemplate: target yalnızca panel ya da both; diğer her şey panel', () => {
  assert.equal(T.sanitizeTemplate(tpl('a', { target: 'both' })).target, 'both');
  assert.equal(T.sanitizeTemplate(tpl('a', { target: 'panel' })).target, 'panel');
  assert.equal(T.sanitizeTemplate(tpl('a', { target: 'gemini' })).target, 'panel');
  assert.equal(T.sanitizeTemplate(tpl('a', { target: 5 })).target, 'panel');
  assert.equal(T.sanitizeTemplate({ name: 'a', text: 'b' }).target, 'panel');
});

test('sanitizeTemplate: geçersiz id atılır (yeni kimliği main üretir), geçerli id korunur', () => {
  assert.equal('id' in T.sanitizeTemplate(tpl('a', { id: 'ab' })), false);
  assert.equal('id' in T.sanitizeTemplate(tpl('a', { id: 'ab!c' })), false);
  assert.equal('id' in T.sanitizeTemplate(tpl('a', { id: 'a b c d' })), false);
  assert.equal(T.sanitizeTemplate(tpl('a', { id: ID1 })).id, ID1);
});

test('sanitizeStore: bozuk girdi boş liste; geçersiz/yinelenen kimlikli öğeler atlanır', () => {
  assert.deepEqual(T.sanitizeStore(null), { templates: [] });
  assert.deepEqual(T.sanitizeStore('bozuk'), { templates: [] });
  assert.deepEqual(T.sanitizeStore({ templates: 'x' }), { templates: [] });
  assert.deepEqual(T.sanitizeStore({}), { templates: [] });
  const s = T.sanitizeStore({
    templates: [
      null,
      'x',
      { id: 'ab!c', name: 'a', text: 'b' },
      { id: ID1, name: '', text: 'b' },
      { id: ID1, name: 'İlk', text: 'b', target: 'both' },
      { id: ID1, name: 'İkinci', text: 'c' },
      { id: ID2, name: 'Son', text: 'd' },
    ],
  });
  assert.deepEqual(s.templates.map((t) => t.name), ['İlk', 'Son']);
  assert.equal(s.templates[0].target, 'both');
});

test('sanitizeStore: en çok 100 şablon alır', () => {
  const many = Array.from({ length: 130 }, (_, i) => ({ id: `abcd-${String(i).padStart(4, '0')}`, name: 'S' + i, text: 'x' }));
  const s = T.sanitizeStore({ templates: many });
  assert.equal(s.templates.length, T.MAX_TEMPLATES);
  assert.equal(s.templates[99].name, 'S99');
});

test('upsertTemplate: id yoksa newId ile sona ekler; girdi değişmez', () => {
  const store = { templates: [{ id: ID1, name: 'Var', text: 'x', target: 'panel' }] };
  const before = snap(store);
  const r = T.upsertTemplate(store, tpl('Yeni'), ID2);
  assert.deepEqual(r.templates.map((t) => t.id), [ID1, ID2]);
  assert.equal(r.templates[1].name, 'Yeni');
  assert.deepEqual(snap(store), before);
});

test('upsertTemplate: mevcut id güncellenir, konumu korunur', () => {
  const store = { templates: [{ id: ID1, name: 'A', text: 'a', target: 'panel' }, { id: ID2, name: 'B', text: 'b', target: 'panel' }] };
  const r = T.upsertTemplate(store, { id: ID1, name: '  A2 ', text: 'yeni', target: 'both' }, ID3);
  assert.equal(r.templates.length, 2);
  assert.deepEqual(r.templates[0], { id: ID1, name: 'A2', text: 'yeni', target: 'both' });
  assert.equal(r.templates[1].id, ID2);
});

test('upsertTemplate: 100 sınırı ekleme reddedilir, güncelleme yine çalışır; geçersiz şablon hata', () => {
  const full = T.sanitizeStore({ templates: Array.from({ length: 100 }, (_, i) => ({ id: `abcd-${String(i).padStart(4, '0')}`, name: 'S' + i, text: 'x' })) });
  const add = T.upsertTemplate(full, tpl('Yeni'), ID3);
  assert.ok(add.error);
  assert.equal(add.templates, undefined);
  const upd = T.upsertTemplate(full, { id: 'abcd-0005', name: 'Güncel', text: 'y' }, ID3);
  assert.equal(upd.templates[5].name, 'Güncel');
  assert.ok(T.upsertTemplate({ templates: [] }, { name: '  ', text: 'x' }, ID1).error);
  assert.ok(T.upsertTemplate({ templates: [] }, tpl('X'), 'ab').error);
});

test('deleteTemplate: siler, bilinmeyen kimlik hata verir, girdi değişmez', () => {
  const store = { templates: [{ id: ID1, name: 'A', text: 'a', target: 'panel' }, { id: ID2, name: 'B', text: 'b', target: 'panel' }] };
  const before = snap(store);
  const r = T.deleteTemplate(store, ID1);
  assert.deepEqual(r.templates.map((t) => t.id), [ID2]);
  assert.ok(T.deleteTemplate(store, ID3).error);
  assert.deepEqual(snap(store), before);
});

test('filterTemplates: boş sorgu hepsini döndürür (kopya); sorgu kırpılır', () => {
  const list = T.defaultStore().templates;
  const all = T.filterTemplates(list, '   ');
  assert.equal(all.length, 6);
  assert.notEqual(all, list);
  assert.equal(T.filterTemplates(list, undefined).length, 6);
  assert.equal(T.filterTemplates(list, '  özet  ')[0].name, 'Özetle');
});

test('filterTemplates: ad veya metinde geçen, ad eşleşmeleri önce', () => {
  const list = [
    { id: ID1, name: 'Metin notu', text: 'kısa bir özet', target: 'panel' },
    { id: ID2, name: 'Özetle', text: 'üç cümle', target: 'panel' },
    { id: ID3, name: 'Diğer', text: 'özet burada', target: 'panel' },
  ];
  assert.deepEqual(T.filterTemplates(list, 'özet').map((t) => t.id), [ID2, ID1, ID3]);
  assert.deepEqual(T.filterTemplates(list, 'yok'), []);
});

test('filterTemplates: Türkçe büyük-küçük harf (İ/i, I/ı)', () => {
  const list = [
    { id: ID1, name: 'İstem', text: 'a', target: 'panel' },
    { id: ID2, name: 'Sadeleştır', text: 'b', target: 'panel' },
    { id: ID3, name: 'Hata', text: 'c', target: 'panel' },
    { id: 'abcd-0004', name: 'Irmak', text: 'd', target: 'panel' },
  ];
  assert.deepEqual(T.filterTemplates(list, 'İS').map((t) => t.id), [ID1]);
  assert.deepEqual(T.filterTemplates(list, 'istem').map((t) => t.id), [ID1]);
  assert.deepEqual(T.filterTemplates(list, 'SADELEŞTIR').map((t) => t.id), [ID2]);
  assert.deepEqual(T.filterTemplates(list, 'HATA').map((t) => t.id), [ID3]);
  assert.deepEqual(T.filterTemplates(list, 'IRMAK').map((t) => t.id), ['abcd-0004']);
});

test('filterTemplates: ad önce sıralaması kararlıdır (aynı grup içinde sıra korunur)', () => {
  const list = [
    { id: ID1, name: 'x-1', text: 'k', target: 'panel' },
    { id: ID2, name: 'Ad x', text: 'k', target: 'panel' },
    { id: ID3, name: 'x-2', text: 'k', target: 'panel' },
  ];
  assert.deepEqual(T.filterTemplates(list, 'x').map((t) => t.id), [ID1, ID2, ID3]);
});

test('filterTemplates: girdi değişmez, bozuk liste boş döner', () => {
  const list = [{ id: ID1, name: 'A', text: 'a', target: 'panel' }];
  const before = snap(list);
  T.filterTemplates(list, 'a');
  assert.deepEqual(snap(list), before);
  assert.deepEqual(T.filterTemplates(null, 'a'), []);
});
