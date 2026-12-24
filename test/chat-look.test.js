'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/ui/chat/chat-look-ui.js');
const U = require('../src/ui/chat/lobby-ui.js');
const { createStoreCore } = require('../src/main/chat/chat-store-utils');

test('görünüm ayarları: bozuk değerler varsayılana döner, geçerliler korunur', () => {
  assert.deepEqual(L.sanitize(null), L.DEFAULTS);
  const s = L.sanitize({ font: 99, lines: 'x', users: 'left', time: false, width: -5, height: 300.4, joins: 'evet' });
  assert.equal(s.font, L.FONT.max);
  assert.equal(s.lines, 'medium');
  assert.equal(s.users, 'left');
  assert.equal(s.time, false);
  assert.equal(s.width, 0);
  assert.equal(s.height, 300);
  assert.equal(s.joins, true);
});

test('panel boyutu: en az okunur genişlik, yanında oturumlara yer kalır', () => {
  assert.equal(L.clampSize('width', 100, 1400), 280);
  assert.equal(L.clampSize('width', 5000, 1400), 1080);
  assert.equal(L.clampSize('width', 500, 1400), 500);
  assert.equal(L.clampSize('height', 5000, 100), 200);
});

test('genel oda yazı alanı: komut, mesaj ve // ile düz eğik çizgi', () => {
  assert.deepEqual(U.parseInput(' selam '), { text: 'selam' });
  assert.deepEqual(U.parseInput('/nick Ali'), { cmd: 'nick', arg: 'Ali' });
  assert.deepEqual(U.parseInput('/temizle'), { cmd: 'clear', arg: '' });
  assert.equal(U.parseInput('/constructor').cmd, 'unknown');
  assert.deepEqual(U.parseInput('//yol'), { text: '/yol' });
});

test('Tab ile ad tamamlama: satır başında "ad: ", ortada "ad "; eşleşme yoksa null', () => {
  const names = ['Merdo', 'dizzi.x'];
  assert.equal(U.completeName('me', names), 'Merdo: ');
  assert.equal(U.completeName('selam DIZ', ['dızman']), 'selam dızman ');
  assert.equal(U.completeName('selam ', names), null);
  assert.equal(U.completeName('zz', names), null);
});

test('adın geçmesi ayrı sözcük olarak aranır; özel karakterli ad bozmaz', () => {
  assert.equal(U.mentions('selam Ali!', 'ali'), true);
  assert.equal(U.mentions('Aliye geldi', 'ali'), false);
  assert.equal(U.mentions('Knight-1234: bak', 'Knight-1234'), true);
  assert.equal(U.mentions('dizziyx', 'dizzi.x'), false);
  assert.equal(U.mentions('selam', ''), false);
});

test('katılan ve ayrılan kişiler parmak izine göre bulunur; ad değişimi sayılmaz', () => {
  const before = [{ fp: '1', name: 'a' }, { fp: '2', name: 'b' }];
  assert.deepEqual(U.presenceDiff(before, [{ fp: '1', name: 'yeni' }, { fp: '3', name: 'c' }]), { joined: ['c'], left: ['b'] });
});

test('kimseye sormadan ortak odada başlanır; "Her açılışta sor" diyene yine sorulur', () => {
  assert.equal(createStoreCore({}).state().prefs.decided, true);
  assert.equal(createStoreCore({ prefs: { presence: 'friends', remember: false } }).state().prefs.decided, false);
  assert.equal(createStoreCore({ prefs: { presence: 'offline', remember: true } }).state().prefs.presence, 'offline');
});

test('genel oda ilk sekmedir ve görünüm dosyası sohbetten önce yüklenir', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(read('src/ui/chat/chat-ui.js'), /let page = window\.dc && window\.dc\.lobi \? 'public' : 'private'/);
  const html = read('src/ui/index.html');
  assert.ok(html.indexOf('chat/chat-look-ui.js') < html.indexOf('chat/chat-ui.js'));
});
