'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const U = require('../src/ui/chat/lobby-ui.js');

test('ad rengi: aynı anahtar aynı ton, ton 0..359, biçim hsl()', () => {
  assert.equal(U.hueOf('abc123'), U.hueOf('abc123'));
  for (const k of ['', 'a', 'Deniz', 'ğüşıöç', '🙂🙂', null, undefined, 42]) {
    const h = U.hueOf(k);
    assert.ok(Number.isInteger(h) && h >= 0 && h < 360, 'ton aralığı: ' + k);
  }
  assert.match(U.nameColor('x'), /^hsl\(\d+, 75%, 74%\)$/);
  assert.notEqual(U.hueOf('ali'), U.hueOf('veli'));
});

test('rozet metni: Kapalı / Bağlanıyor / Çevrimiçi (N kişi) / Hata', () => {
  assert.equal(U.badgeText('off', 0), 'Kapalı');
  assert.equal(U.badgeText('connecting', 3), 'Bağlanıyor');
  assert.equal(U.badgeText('online', 4), 'Çevrimiçi (4 kişi)');
  assert.equal(U.badgeText('online', undefined), 'Çevrimiçi (0 kişi)');
  assert.equal(U.badgeText('error', 0), 'Hata');
  assert.equal(U.badgeText('bilinmeyen', 0), 'Kapalı');
});

test('hata kodu -> Türkçe metin; bilinmeyen/kötü kod genel metin', () => {
  assert.equal(U.errorText('rate'), U.ERR_TEXT.rate);
  assert.equal(U.errorText('banned'), U.ERR_TEXT.banned);
  assert.equal(U.errorText('kicked'), U.ERR_TEXT.kicked);
  for (const bad of ['__proto__', 'constructor', 'toString', '', null, undefined, 5, {}]) {
    assert.equal(U.errorText(bad), 'Bir hata oluştu.');
  }
});

test('kullanıcı sıralaması: durum sırası, sonra ad; girdi değişmez; bozuk kayıt düşer', () => {
  const input = [
    { fp: '3', name: 'zeynep', status: 'online' },
    { fp: '1', name: 'Ali', status: 'busy' },
    { fp: '2', name: 'ayşe', status: 'online' },
    { fp: '4', name: 'Veli', status: 'away' },
    null, 'x', { fp: 5, name: 'bozuk' }, { fp: '6' },
  ];
  const copy = JSON.stringify(input);
  const out = U.sortUsers(input).map((u) => u.fp);
  assert.deepEqual(out, ['2', '3', '4', '1']);
  assert.equal(JSON.stringify(input), copy, 'girdi değiştirilmemeli');
  assert.deepEqual(U.sortUsers(null), []);
  assert.deepEqual(U.sortUsers('x'), []);
});

test('metin kırpma kod noktasına göre; emoji bölünmez', () => {
  assert.equal(U.clipText('abcdef', 3), 'abc');
  assert.equal(U.clipText('🙂🙂🙂', 2), '🙂🙂');
  assert.equal(U.clipText(null, 5), '');
  assert.equal(U.textLen('🙂a'), 2);
  assert.equal(U.textLen(undefined), 0);
});

test('pushCapped en eskileri atar; dizi aynı nesnedir', () => {
  const a = [];
  for (let i = 0; i < 7; i++) U.pushCapped(a, i, 5);
  assert.deepEqual(a, [2, 3, 4, 5, 6]);
});

test('saat biçimi HH:MM; geçersiz zaman boş', () => {
  assert.match(U.fmtTime(Date.now()), /^\d\d:\d\d$/);
  for (const bad of [undefined, null, 'x', 0, -5, NaN, Infinity]) assert.equal(U.fmtTime(bad), '');
});

test('ad doğrulama: 2-20, harf/rakam/_ . -', () => {
  for (const ok of ['ab', 'Deniz', 'ş_ö.ü-1', 'a'.repeat(20)]) assert.equal(U.validName(ok), true, ok);
  for (const bad of ['a', 'a'.repeat(21), 'a b', 'a/b', '', null, 5, '<b>']) assert.equal(U.validName(bad), false, String(bad));
});

test('Lobi adresi: boş geçerli; wss/https kabul; ws yalnız yerel; yol/sorgu yok', () => {
  assert.equal(U.checkAddress(''), null);
  assert.equal(U.checkAddress('   '), null);
  assert.equal(U.checkAddress('wss://lobi.ornek.workers.dev'), null);
  assert.equal(U.checkAddress('https://lobi.ornek.workers.dev'), null);
  assert.equal(U.checkAddress('ws://127.0.0.1:8787'), null);
  assert.equal(U.checkAddress('ws://localhost'), null);
  for (const bad of ['ws://ornek.com', 'http://ornek.com', 'wss://ornek.com/yol', 'wss://a.com?x=1', 'wss://', 'javascript:alert(1)', 'x'.repeat(301)]) {
    assert.notEqual(U.checkAddress(bad), null, bad);
  }
  assert.equal(U.checkAddress(null), null);
});

test('oda adresi yalnız https/wss, 200 karakter sınırı', () => {
  assert.equal(U.roomOk('https://abc.trycloudflare.com'), true);
  assert.equal(U.roomOk('wss://abc.example.com:443'), true);
  for (const bad of [undefined, null, '', 'http://a.com', 'https://a.com/yol', 'https://' + 'a'.repeat(200) + '.com', 7]) {
    assert.equal(U.roomOk(bad), false);
  }
});

test('liste imzası: sıra ve alan değişince değişir, değişmeyince aynı', () => {
  const u = [{ fp: 'a', name: 'Ali', status: 'online', since: 1 }];
  const s1 = U.userSig(u);
  assert.equal(U.userSig([{ ...u[0] }]), s1);
  assert.notEqual(U.userSig([{ ...u[0], status: 'busy' }]), s1);
  assert.notEqual(U.userSig([{ ...u[0], room: 'https://x.com' }]), s1);
  assert.notEqual(U.userSig([{ ...u[0], admin: true }]), s1);
  assert.equal(U.userSig(null), '');
});

test('tarayıcı dosyası HTML dizgisiyle öğe kurmaz (innerHTML yasak)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/chat/lobby-ui.js'), 'utf8');
  assert.equal(/\.innerHTML\b|insertAdjacentHTML|outerHTML/.test(src), false);
});

test('Node ortamında (window yok) yüklenince arayüz başlamaz ve saf API döner', () => {
  assert.equal(typeof U.sortUsers, 'function');
  assert.equal(typeof U.LIMIT, 'object');
  assert.equal(U.LIMIT.text, 500);
  assert.equal(U.LIMIT.log, 200);
});

test('Engellenenler: parmak izi kisaltma, ad yoksa (bilinmiyor), engel tarihi GG.AA.YYYY SS:DD', () => {
  assert.equal(U.shortFp('0123456789abcdef'), '01234567…');
  assert.equal(U.shortFp(''), '');
  assert.equal(U.banNameText('Ali'), 'Ali');
  assert.equal(U.banNameText(null), '(bilinmiyor)');
  assert.equal(U.banNameText(''), '(bilinmiyor)');
  assert.equal(U.banNameText('a'.repeat(30)).length, 20);
  assert.equal(U.fmtDate(0), '', 'ts 0 ise gosterilmez');
  assert.equal(U.fmtDate(NaN), '');
  assert.equal(U.fmtDate(new Date(2026, 0, 5, 9, 7).getTime()), '05.01.2026 09:07');
});

test('Engellenenler: yonetici metinleri ve onay dizgisi dosyada var; innerHTML yok', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/chat/lobby-ui.js'), 'utf8');
  assert.match(src, /Engelli kimse yok\./);
  assert.match(src, /Emin misin\?/);
  assert.equal(/\.innerHTML\b/.test(src), false);
});
