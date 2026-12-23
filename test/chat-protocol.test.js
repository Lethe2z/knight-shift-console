'use strict';
// Calistir: node --test test/chat-protocol.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LIMITS,
  validateName,
  cleanText,
  parseFrame,
  TokenBucket,
  generatePassword,
  safeEqual,
  normalizeAddress,
  isPrivateHost,
  clientKey,
  isFingerprint,
  isPublicKey,
  isSignature,
  isTimestamp,
} = require('../src/main/chat/chat-protocol');
const { generateIdentity } = require('../src/main/chat/chat-identity');

test('isFingerprint: yalniz 16 kucuk harf hex', () => {
  assert.equal(isFingerprint('0123456789abcdef'), true);
  for (const s of ['0123456789ABCDEF', '0123456789abcde', '0123456789abcdefa', 'zz23456789abcdef', '', null, 5]) {
    assert.equal(isFingerprint(s), false, String(s));
  }
});

test('isPublicKey: yalniz kanonik 32 bayt base64url', () => {
  const id = generateIdentity();
  assert.equal(isPublicKey(id.publicKey), true);
  for (const s of [
    '',
    'kisa',
    id.publicKey.slice(0, 42),
    id.publicKey + 'A',
    id.publicKey.slice(0, 42) + '+', // base64url disi
    id.publicKey.slice(0, 42) + '=', // dolgu yok
    null,
    12,
  ]) {
    assert.equal(isPublicKey(s), false, String(s));
  }
});

test('isSignature: bos, uzun (>SIG_MAX) ve karakter disi reddedilir', () => {
  assert.equal(isSignature('abcDEF_-09'), true);
  assert.equal(isSignature('a'.repeat(LIMITS.SIG_MAX)), true);
  for (const s of ['', 'a'.repeat(LIMITS.SIG_MAX + 1), 'ab cd', 'ab+cd', 'ab=', undefined, 3]) {
    assert.equal(isSignature(s), false, String(s));
  }
});

test('isTimestamp: pozitif guvenli tamsayi', () => {
  assert.equal(isTimestamp(1_700_000_000_000), true);
  for (const v of [0, -1, 1.5, NaN, Infinity, '123', null, 2 ** 60]) {
    assert.equal(isTimestamp(v), false, String(v));
  }
});

test('LIMITS: kimlik ve arkadaslik sinirlari tanimli', () => {
  assert.equal(LIMITS.SIG_MAX, 100);
  assert.equal(LIMITS.FREQ_COOLDOWN, 5000);
  assert.equal(LIMITS.FREQ_PER_TARGET, 10);
  assert.equal(LIMITS.FRESP_BURST, 5);
  assert.equal(LIMITS.FRESP_PER_SEC, 1);
  assert.equal(LIMITS.BLOCK_MAX, 50);
});

test('validateName: gecerli adlar kabul edilir', () => {
  for (const n of ['Ali', 'Ömer_1', 'a.b-c', 'Şükrü', 'ab']) {
    const r = validateName(n);
    assert.equal(r.ok, true, n);
    assert.equal(r.name, n.normalize('NFC'));
  }
});

test('validateName: gecersiz adlar reddedilir', () => {
  const bad = [
    'a', // cok kisa
    'a'.repeat(21), // cok uzun
    'ali veli', // bosluk
    'ali\n', // kontrol karakteri
    'ali!', // izin verilmeyen simge
    'Sistem', // ayrilmis
    'ADMIN',
    'server',
    '', // bos
    42, // metin degil
    null,
  ];
  for (const n of bad) {
    assert.equal(validateName(n).ok, false, String(n));
    assert.equal(typeof validateName(n).error, 'string');
  }
});

test('validateName: 20 karakter sinir dahilinde', () => {
  assert.equal(validateName('a'.repeat(20)).ok, true);
});

test('cleanText: CRLF ve kontrol karakterleri bosluga cevrilir, kirpilir', () => {
  assert.deepEqual(cleanText('  merhaba\r\ndunya\tx  '), { ok: true, text: 'merhaba dunya x' });
  assert.deepEqual(cleanText('\u0007a\u0000b'), { ok: true, text: 'a b' });
});

test('cleanText: bos metin ve metin olmayan girdi reddedilir', () => {
  assert.equal(cleanText('   ').ok, false);
  assert.equal(cleanText('\r\n').ok, false);
  assert.equal(cleanText(undefined).ok, false);
  assert.equal(cleanText(12).ok, false);
});

test('cleanText: 500 karakter sinir dahilinde, 501 reddedilir (kod noktasi sayilir)', () => {
  assert.equal(cleanText('a'.repeat(500)).ok, true);
  assert.equal(cleanText('a'.repeat(501)).ok, false);
  // Cok baytli karakterler: 500 'ğ' kabul, 501 reddedilir
  assert.equal(cleanText('ğ'.repeat(500)).ok, true);
  assert.equal(cleanText('ğ'.repeat(501)).ok, false);
});

test('parseFrame: gecerli cerceve nesne olarak doner', () => {
  const r = parseFrame('{"t":"ping","k":"x"}', 4096);
  assert.equal(r.ok, true);
  assert.equal(r.msg.t, 'ping');
  const b = parseFrame(Buffer.from('{"t":"pong"}'), 4096);
  assert.equal(b.ok, true);
});

test('parseFrame: bozuk JSON, dizi, t alani yok -> format', () => {
  for (const raw of ['{bozuk', '[1,2]', '{"x":1}', '{"t":5}', 'null', '"metin"']) {
    const r = parseFrame(raw, 4096);
    assert.equal(r.ok, false, raw);
    assert.equal(r.code, 'format', raw);
  }
});

test('parseFrame: bayt siniri asilirse size (cok baytli metin dahil)', () => {
  const big = '{"t":"msg","text":"' + 'a'.repeat(5000) + '"}';
  assert.equal(parseFrame(big, 4096).code, 'size');
  // 2100 karakter 'ğ' = 4200 bayt (karakter sayisi 4096'dan az) -> bayt siniri asilir
  const multi = '{"t":"msg","text":"' + 'ğ'.repeat(2100) + '"}';
  assert.ok([...multi].length < 4096);
  assert.equal(parseFrame(multi, 4096).code, 'size');
  assert.equal(parseFrame(Buffer.alloc(4097, 0x20), 4096).code, 'size');
});

test('parseFrame: ikili (Buffer olmayan/metin olmayan) girdi format', () => {
  assert.equal(parseFrame(42, 4096).code, 'format');
});

test('TokenBucket: kapasite kadar art arda, sonra reddeder', () => {
  let t = 0;
  const b = new TokenBucket(5, 1, () => t);
  for (let i = 0; i < 5; i++) assert.equal(b.take(), true, `jeton ${i}`);
  assert.equal(b.take(), false);
});

test('TokenBucket: zamanla dolar, kapasiteyi asmaz', () => {
  let t = 0;
  const b = new TokenBucket(2, 1, () => t); // saniyede 1
  assert.equal(b.take(), true);
  assert.equal(b.take(), true);
  assert.equal(b.take(), false);
  t = 999;
  assert.equal(b.take(), false);
  t = 1000;
  assert.equal(b.take(), true);
  t = 1_000_000;
  assert.equal(b.take(), true);
  assert.equal(b.take(), true);
  assert.equal(b.take(), false); // kapasite 2'de sabit
});

test('TokenBucket: retryMs sonraki jetona kadar sureyi verir', () => {
  let t = 0;
  const b = new TokenBucket(1, 2, () => t); // saniyede 2 -> 500 ms
  assert.equal(b.take(), true);
  assert.equal(b.take(), false);
  assert.equal(b.retryMs(), 500);
});

test('generatePassword: yeterli uzunluk, URL-guvenli, benzersiz', () => {
  const a = generatePassword();
  const b = generatePassword();
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.ok(a.length >= 30, `uzunluk ${a.length}`);
  assert.notEqual(a, b);
});

test('safeEqual: esitlik ve farklilik; farkli uzunluk da reddedilir', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
  assert.equal(safeEqual('', 'a'), false);
  assert.equal(safeEqual('a', undefined), false);
  assert.equal(safeEqual(1, 1), false);
});

test('normalizeAddress: ozel ag ws:// kabul edilir', () => {
  assert.deepEqual(normalizeAddress('ws://192.168.1.5:8080'), { ok: true, url: 'ws://192.168.1.5:8080' });
  assert.deepEqual(normalizeAddress('ws://10.0.0.2'), { ok: true, url: 'ws://10.0.0.2' });
  assert.deepEqual(normalizeAddress('ws://172.16.0.1:9000'), { ok: true, url: 'ws://172.16.0.1:9000' });
  assert.deepEqual(normalizeAddress('ws://localhost:1234'), { ok: true, url: 'ws://localhost:1234' });
  assert.deepEqual(normalizeAddress('ws://127.0.0.1:1'), { ok: true, url: 'ws://127.0.0.1:1' });
  assert.deepEqual(normalizeAddress('ws://[::1]:5000'), { ok: true, url: 'ws://[::1]:5000' });
});

test('normalizeAddress: uzak ws:// reddedilir, wss:// kabul edilir', () => {
  assert.equal(normalizeAddress('ws://evil.example.com').ok, false);
  assert.equal(normalizeAddress('ws://8.8.8.8').ok, false);
  assert.equal(normalizeAddress('ws://172.32.0.1').ok, false); // 172.16-31 disi
  assert.deepEqual(normalizeAddress('wss://chat.example.com'), {
    ok: true,
    url: 'wss://chat.example.com',
  });
});

test('normalizeAddress: trycloudflare https -> wss', () => {
  assert.deepEqual(normalizeAddress('https://abc-def.trycloudflare.com'), {
    ok: true,
    url: 'wss://abc-def.trycloudflare.com',
  });
  assert.deepEqual(normalizeAddress('  https://x.trycloudflare.com/  '), {
    ok: true,
    url: 'wss://x.trycloudflare.com',
  });
  assert.equal(normalizeAddress('https://example.com').ok, false);
  assert.equal(normalizeAddress('http://x.trycloudflare.com').ok, false);
});

test('normalizeAddress: yol, sorgu, parca ve kimlik bilgisi reddedilir', () => {
  for (const a of [
    'wss://host.com/path',
    'wss://host.com/?q=1',
    'wss://host.com/#x',
    'wss://user:pass@host.com',
    'wss://user@host.com',
    'ws://127.0.0.1/chat',
  ]) {
    assert.equal(normalizeAddress(a).ok, false, a);
  }
});

test('normalizeAddress: bozuk, bos, bosluklu ve desteklenmeyen semalar', () => {
  for (const a of ['', '   ', 'abc', 'ws://', 'localhost:8080', 'ftp://host', 'ws://a b.com', 42]) {
    assert.equal(normalizeAddress(a).ok, false, String(a));
    assert.equal(typeof normalizeAddress(a).error, 'string');
  }
});

test('isPrivateHost: loopback, ozel ag, link-local ve ULA', () => {
  for (const h of [
    'localhost',
    'app.localhost',
    '127.0.0.1',
    '127.5.5.5',
    '10.255.0.1',
    '172.31.255.255',
    '192.168.0.10',
    '169.254.1.1',
    '::1',
    '[::1]',
    'fe80::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
  ]) {
    assert.equal(isPrivateHost(h), true, h);
  }
  for (const h of ['example.com', '8.8.8.8', '172.15.0.1', '172.32.0.1', '192.169.0.1', '', 'x.trycloudflare.com', '2001:db8::1']) {
    assert.equal(isPrivateHost(h), false, h);
  }
});

test('clientKey: loopback + cf-connecting-ip -> basligin degeri', () => {
  assert.equal(clientKey('127.0.0.1', { 'cf-connecting-ip': ' 203.0.113.9 ' }), '203.0.113.9');
  assert.equal(clientKey('::1', { 'cf-connecting-ip': '198.51.100.1' }), '198.51.100.1');
  assert.equal(clientKey('::ffff:127.0.0.1', { 'cf-connecting-ip': '198.51.100.2' }), '198.51.100.2');
});

test('clientKey: loopback degilse baslik yok sayilir (sahte baslik engeli)', () => {
  assert.equal(clientKey('192.0.2.7', { 'cf-connecting-ip': '1.1.1.1' }), '192.0.2.7');
  assert.equal(clientKey('8.8.4.4', {}), '8.8.4.4');
});

test('clientKey: loopback + bos baslik -> uzak adres; adres yoksa sabit anahtar', () => {
  assert.equal(clientKey('127.0.0.1', { 'cf-connecting-ip': '   ' }), '127.0.0.1');
  assert.equal(clientKey(undefined, undefined), 'bilinmeyen');
});

test('clientKey: cok uzun baslik kirpilir', () => {
  const long = 'x'.repeat(500);
  assert.equal(clientKey('127.0.0.1', { 'cf-connecting-ip': long }).length, LIMITS.CF_HEADER_MAX);
});
