'use strict';
// Calistir: node --test test/chat-identity.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  generateIdentity,
  fingerprint,
  fpDisplay,
  sign,
  verify,
  authMessage,
  freqMessage,
  frespMessage,
} = require('../src/main/chat/chat-identity');

test('generateIdentity: 32 bayt ortak anahtar (base64url) ve JWK ozel anahtar', () => {
  const id = generateIdentity();
  assert.match(id.publicKey, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(id.publicKey, 'base64url').length, 32);
  assert.equal(id.privateJwk.kty, 'OKP');
  assert.equal(id.privateJwk.crv, 'Ed25519');
  assert.equal(id.privateJwk.x, id.publicKey);
  assert.equal(typeof id.privateJwk.d, 'string');
});

test('generateIdentity: her cagri farkli anahtar uretir', () => {
  assert.notEqual(generateIdentity().publicKey, generateIdentity().publicKey);
});

test('fingerprint: 16 kucuk harf hex, ayni anahtar ayni parmak izi', () => {
  const id = generateIdentity();
  const fp = fingerprint(id.publicKey);
  assert.match(fp, /^[0-9a-f]{16}$/);
  assert.equal(fingerprint(id.publicKey), fp);
  assert.notEqual(fingerprint(generateIdentity().publicKey), fp);
});

test('fingerprint: gecersiz anahtar throw eder', () => {
  assert.throws(() => fingerprint('kisa'));
  assert.throws(() => fingerprint(undefined));
  assert.throws(() => fingerprint(generateIdentity().publicKey + 'A'));
});

test('fpDisplay: xxxx-xxxx-xxxx-xxxx bicimi; gecersiz girdi throw', () => {
  assert.equal(fpDisplay('0123456789abcdef'), '0123-4567-89ab-cdef');
  assert.throws(() => fpDisplay('0123'));
  assert.throws(() => fpDisplay('0123456789ABCDEF'));
});

test('sign/verify: dogru anahtar ve mesaj kabul edilir', () => {
  const id = generateIdentity();
  const msg = authMessage('nonce-1', 'Ali');
  const sig = sign(id.privateJwk, msg);
  assert.match(sig, /^[A-Za-z0-9_-]{86}$/);
  assert.equal(verify(id.publicKey, msg, sig), true);
});

test('verify: yanlis imza reddedilir', () => {
  const id = generateIdentity();
  const msg = authMessage('nonce-1', 'Ali');
  const sig = sign(id.privateJwk, msg);
  const bad = Buffer.from(sig, 'base64url');
  bad[0] ^= 0xff;
  assert.equal(verify(id.publicKey, msg, bad.toString('base64url')), false);
});

test('verify: yanlis mesaj (baska nonce, baska ad, baska alan) reddedilir', () => {
  const id = generateIdentity();
  const sig = sign(id.privateJwk, authMessage('nonce-1', 'Ali'));
  assert.equal(verify(id.publicKey, authMessage('nonce-2', 'Ali'), sig), false);
  assert.equal(verify(id.publicKey, authMessage('nonce-1', 'Veli'), sig), false);
  assert.equal(verify(id.publicKey, freqMessage('a', 'b', 1), sig), false);
});

test('verify: baska anahtarin imzasi reddedilir (taklit)', () => {
  const victim = generateIdentity();
  const attacker = generateIdentity();
  const msg = authMessage('nonce-1', 'Ali');
  const sig = sign(attacker.privateJwk, msg);
  assert.equal(verify(victim.publicKey, msg, sig), false);
});

test('verify: bozuk girdiler throw etmeden false doner', () => {
  const id = generateIdentity();
  const sig = sign(id.privateJwk, 'm');
  const cases = [
    [undefined, 'm', sig],
    [null, 'm', sig],
    ['', 'm', sig],
    ['kisa', 'm', sig],
    [id.publicKey + 'AAAA', 'm', sig],
    [id.publicKey, 'm', undefined],
    [id.publicKey, 'm', ''],
    [id.publicKey, 'm', 'x'.repeat(200)],
    [id.publicKey, 'm', '!!!!'],
    [id.publicKey, 42, sig],
    [id.publicKey, 'm', 12],
  ];
  for (const [p, m, s] of cases) {
    assert.doesNotThrow(() => verify(p, m, s));
    assert.equal(verify(p, m, s), false, `${String(p)} / ${String(s)}`);
  }
});

test('sign: gecersiz ozel anahtar ya da mesaj throw eder', () => {
  assert.throws(() => sign(null, 'm'));
  assert.throws(() => sign({ kty: 'RSA' }, 'm'));
  assert.throws(() => sign(generateIdentity().privateJwk, 5));
});

test('mesaj bicimleri: sabit alanlar ve ok bayragi 1/0', () => {
  assert.equal(authMessage('N', 'Ali'), 'dc-auth-v1|N|Ali');
  assert.equal(freqMessage('aa', 'bb', 123), 'dc-freq-v1|aa|bb|123');
  assert.equal(frespMessage('aa', 'bb', 123, true), 'dc-fresp-v1|aa|bb|123|1');
  assert.equal(frespMessage('aa', 'bb', 123, false), 'dc-fresp-v1|aa|bb|123|0');
});
