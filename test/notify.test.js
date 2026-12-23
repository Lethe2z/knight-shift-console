'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../src/main/notify-utils');

test('snippet: uzun metni max karakterde keser ve … ekler', () => {
  const s = N.snippet('a'.repeat(150), 100);
  assert.equal(s.length, 100);
  assert.equal(s.slice(0, 99), 'a'.repeat(99));
  assert.equal(s.at(-1), '…');
});

test('snippet: varsayılan max 100, kısa metne dokunmaz', () => {
  assert.equal(N.snippet('b'.repeat(100)).length, 100);
  assert.equal(N.snippet('kısa metin'), 'kısa metin');
  assert.equal(N.snippet('b'.repeat(101)).at(-1), '…');
});

test('snippet: boşlukları tek boşluğa indirir ve kırpar', () => {
  assert.equal(N.snippet('  bir \n\n iki\t\tüç  '), 'bir iki üç');
  assert.equal(N.snippet(''), '');
  assert.equal(N.snippet(null), '');
  assert.equal(N.snippet(undefined), '');
});

test('buildNotice: exit kod 0 -> "bitti" ve özet gövde', () => {
  const n = N.buildNotice('Claude', { type: 'exit', code: 0, stopped: false }, 'Tamam yaptım');
  assert.deepEqual(n, { title: 'Claude bitti', body: 'Tamam yaptım' });
});

test('buildNotice: özet yoksa "Yanıt tamamlandı" varsayılanı', () => {
  const n = N.buildNotice('Gemini', { type: 'exit', code: 0, stopped: false }, '');
  assert.deepEqual(n, { title: 'Gemini bitti', body: 'Yanıt tamamlandı' });
});

test('buildNotice: exit kod != 0 -> "hata verdi", özet yoksa kod gösterilir', () => {
  const n = N.buildNotice('Gemini', { type: 'exit', code: 3, stopped: false }, '');
  assert.deepEqual(n, { title: 'Gemini hata verdi', body: 'Süreç kodu 3' });
  const m = N.buildNotice('Claude', { type: 'exit', code: 1, stopped: false }, 'yarım kalan yanıt');
  assert.deepEqual(m, { title: 'Claude hata verdi', body: 'yarım kalan yanıt' });
});

test('buildNotice: exit detail varsa gövde olarak kullanılır (kırpılarak)', () => {
  const detail = 'x'.repeat(250);
  const n = N.buildNotice('Gemini', { type: 'exit', code: 2, stopped: false, detail }, 'özet');
  assert.equal(n.title, 'Gemini hata verdi');
  assert.equal(n.body.length, 100);
  assert.equal(n.body.at(-1), '…');
  const m = N.buildNotice('Gemini', { type: 'exit', code: 2, stopped: false, detail: 'Yetki   hatası\nve detay' }, 'özet');
  assert.equal(m.body, 'Yetki hatası ve detay');
});

test('buildNotice: stall -> "uzun süredir sessiz" ve dakika bilgisi', () => {
  const n = N.buildNotice('Claude', { type: 'stall', minutes: 10 }, '');
  assert.deepEqual(n, {
    title: 'Claude uzun süredir sessiz',
    body: '10 dakikadır çıktı yok; süreç hâlâ çalışıyor.',
  });
});

test('buildNotice: kullanıcı durdurduysa (stopped) bildirim yok', () => {
  assert.equal(N.buildNotice('Claude', { type: 'exit', code: 0, stopped: true }, 'x'), null);
  assert.equal(N.buildNotice('Claude', { type: 'exit', code: -1, stopped: true }, ''), null);
});

test('buildNotice: error olayında bildirim yok', () => {
  assert.equal(N.buildNotice('Claude', { type: 'error', text: 'spawn ENOENT' }, ''), null);
});

test('buildNotice: bilinmeyen veya geçersiz olaylarda null', () => {
  assert.equal(N.buildNotice('Claude', { type: 'text_delta', text: 'a' }, 'a'), null);
  assert.equal(N.buildNotice('Claude', { type: 'start' }, ''), null);
  assert.equal(N.buildNotice('Claude', null, ''), null);
  assert.equal(N.buildNotice('Claude', 'exit', ''), null);
  assert.equal(N.buildNotice('Claude', {}, ''), null);
});
