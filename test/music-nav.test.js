'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { navDecide } = require('../src/ui/music/music-defaults.js');

const base = { step: 1, n: 1, idx: 0, shuffle: false, repeat: 'off', ytMode: true, ytReady: true };

test('tek tek YouTube video: ileri sessiz kalmaz, bilgi mesaji verir', () => {
  const d = navDecide({ ...base, ytCur: { vid: 'BwLVgcf5EJw', list: null } });
  assert.deepStrictEqual(d, { action: 'msg', text: 'Listede başka parça yok.' });
});

test('tek video: geri ayni ogeyi bastan calar', () => {
  const d = navDecide({ ...base, step: -1, ytCur: { vid: 'a', list: null } });
  assert.deepStrictEqual(d, { action: 'play', index: 0 });
});

test('video+list (karisim/radyo) tek ogede: YouTube nextVideo/previousVideo', () => {
  const cur = { vid: 'a', list: 'RDa', mix: true };
  assert.deepStrictEqual(navDecide({ ...base, ytCur: cur }), { action: 'yt', func: 'nextVideo' });
  assert.deepStrictEqual(navDecide({ ...base, step: -1, ytCur: cur }), { action: 'yt', func: 'previousVideo' });
});

test('video+list son ogede repeat kapali: YouTube komutu', () => {
  const d = navDecide({ ...base, n: 3, idx: 2, ytCur: { vid: 'a', list: 'PLx' } });
  assert.strictEqual(d.action, 'yt');
});

test('video+list ama uygulama listesinde baska oge var: uygulama listesi', () => {
  const d = navDecide({ ...base, n: 3, idx: 0, ytCur: { vid: 'a', list: 'PLx' } });
  assert.deepStrictEqual(d, { action: 'play', index: 1 });
});

test('saf liste (videoseries): her zaman YouTube', () => {
  const d = navDecide({ ...base, n: 3, idx: 0, ytCur: { vid: null, list: 'PLx' } });
  assert.deepStrictEqual(d, { action: 'yt', func: 'nextVideo' });
});

test('YouTube hazir degilse sessiz kalmaz', () => {
  const d = navDecide({ ...base, ytReady: false, ytCur: { vid: 'a', list: 'RDa' } });
  assert.strictEqual(d.action, 'msg');
  assert.ok(d.text.length > 5);
});

test('son oge, tekrar kapali, liste baglami yok: mesaj; repeat all: basa sarar', () => {
  const cur = { vid: 'a', list: null };
  assert.strictEqual(navDecide({ ...base, n: 3, idx: 2, ytCur: cur }).action, 'msg');
  assert.deepStrictEqual(navDecide({ ...base, n: 3, idx: 2, repeat: 'all', ytCur: cur }), { action: 'play', index: 0 });
});

test('yerel ses ogeleri (ytMode kapali) onceki gibi calisir', () => {
  assert.deepStrictEqual(navDecide({ ...base, ytMode: false, ytCur: null, n: 3, idx: 0 }), { action: 'play', index: 1 });
  assert.strictEqual(navDecide({ ...base, ytMode: false, ytCur: null, n: 1, idx: 0 }).action, 'msg');
});

test('bos liste: mesaj', () => {
  assert.strictEqual(navDecide({ ...base, ytMode: false, ytCur: null, n: 0, idx: -1 }).action, 'msg');
});

test('renderer.js: ileri/geri dugmeleri ve mini cubuk ortak navigate yolunu kullanir', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'src/ui/app/renderer.js'), 'utf8');
  assert.match(js, /MD\.navDecide\(/);
  assert.match(js, /\$\('#btnNext'\)\.addEventListener\('click', nextTrack\)/);
  assert.match(js, /\$\('#miniNext'\)\.addEventListener\('click', nextTrack\)/);
  assert.match(js, /navigate\(-1\)/);
});
