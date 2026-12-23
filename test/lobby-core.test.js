'use strict';
// Calistir: node --test test/lobby-core.test.js
// lobby-server/lobby-core.js ESM'dir (lobby-server/package.json type:module); bu dosya CJS, dinamik import ile yukler.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { generateKeyPairSync, sign, randomBytes } = require('node:crypto');
const identity = require('../src/main/chat/chat-identity');

let core;
test.before(async () => {
  core = await import(pathToFileURL(path.join(__dirname, '..', 'lobby-server', 'lobby-core.js')).href);
});

const T0 = 1_750_000_000_000;

// Sahte saat: room.now ve imza zamanlari bu nesneden gelir.
function clock(start = T0) {
  const c = { t: start, now: () => c.t, advance: (ms) => { c.t += ms; } };
  return c;
}

// Test kullanicisi: Ed25519 anahtar cifti, parmak izi chat-identity ile hesaplanir.
function makeUser() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pk = publicKey.export({ format: 'jwk' }).x;
  return { privateKey, pk, fp: identity.fingerprint(pk) };
}

const IP_A = 'a'.repeat(64);
const IP_B = 'b'.repeat(64);
const IP_C = 'c'.repeat(64);

// Spesifikasyondaki bicimle (dc-lobi-v1|tip|fp|ts|nonce|yuk) imza uretir: core'dan bagimsiz.
function sigOf(u, tip, ts, nonce, yuk) {
  const msg = `dc-lobi-v1|${tip}|${u.fp}|${ts}|${nonce}|${yuk}`;
  return sign(null, Buffer.from(msg, 'utf8'), u.privateKey).toString('base64url');
}

function nonce() {
  return randomBytes(16).toString('base64url');
}

function helloOf(u, name, o = {}) {
  const status = o.status === undefined ? 'online' : o.status;
  const room = o.room;
  const ts = o.ts === undefined ? o.clock.now() : o.ts;
  const n = o.nonce || nonce();
  const yuk = `${name}|${status}|${room === undefined || room === null ? '-' : room}`;
  const f = { t: 'hello', pk: u.pk, name, status, ts, nonce: n, sig: o.sig || sigOf(u, 'hello', ts, n, yuk) };
  if (room !== undefined) f.room = room;
  return f;
}

function beatOf(u, name, o = {}) {
  const status = o.status === undefined ? 'online' : o.status;
  const room = o.room;
  const ts = o.ts === undefined ? o.clock.now() : o.ts;
  const n = o.nonce || nonce();
  const yuk = `${name}|${status}|${room === undefined || room === null ? '-' : room}`;
  const f = { t: 'beat', name, status, ts, nonce: n, sig: o.sig || sigOf(u, 'beat', ts, n, yuk) };
  if (room !== undefined) f.room = room;
  return f;
}

function chatOf(u, text, o = {}) {
  const ts = o.ts === undefined ? o.clock.now() : o.ts;
  const n = o.nonce || nonce();
  return { t: 'chat', text, ts, nonce: n, sig: o.sig || sigOf(u, 'chat', ts, n, text) };
}

function cmdOf(u, cmd, target, o = {}) {
  const ts = o.ts === undefined ? o.clock.now() : o.ts;
  const n = o.nonce || nonce();
  return { t: 'cmd', cmd, target, ts, nonce: n, sig: o.sig || sigOf(u, 'cmd', ts, n, `${cmd}|${target}`) };
}

// Eylemlerden belirli bir baglantiya giden kareler / kapanis.
function framesTo(acts, id) {
  return acts.filter((a) => a.to === id && a.frame).map((a) => a.frame);
}
function closeOf(acts, id) {
  return acts.find((a) => a.close === id);
}
function errCodes(acts, id) {
  return framesTo(acts, id).filter((f) => f.t === 'err').map((f) => f.code);
}

// Yardimci: baglanti acip hello gondermek.
async function connect(room, id, u, name, o = {}) {
  await room.join(id, { ipHash: o.ip || IP_A });
  return room.onFrame(id, JSON.stringify(helloOf(u, name, o)));
}

// ---------------------------------------------------------------- imza ve kimlik

test('gercek Ed25519 anahtariyla imza dizgesi dogrulanir ve parmak izi eslesir', async () => {
  const u = makeUser();
  const c = clock();
  const f = helloOf(u, 'ahmet', { clock: c, room: 'https://a.trycloudflare.com' });
  const r = await core.verifyFrame(f, () => core.yukPresence('ahmet', 'online', 'https://a.trycloudflare.com'), { now: c.now });
  assert.equal(r.ok, true);
  assert.equal(r.fp, u.fp);
  assert.equal(await core.fingerprint(u.pk), u.fp);
});

test('chat-identity.js ile uretilen imza core tarafindan dogrulanir (uyumluluk)', async () => {
  const id = identity.generateIdentity();
  const fp = identity.fingerprint(id.publicKey);
  const ts = T0;
  const n = nonce();
  const yuk = 'merhaba|dunya';
  const sig = identity.sign(id.privateJwk, `dc-lobi-v1|chat|${fp}|${ts}|${n}|${yuk}`);
  const r = await core.verifyFrame({ t: 'chat', text: yuk, ts, nonce: n, sig }, (f) => f.text, {
    now: () => ts,
    pk: id.publicKey,
  });
  assert.equal(r.ok, true);
  assert.equal(r.fp, fp);
});

test('yanlis imza, yanlis tip ve yanlis anahtar reddedilir (sig)', async () => {
  const u = makeUser();
  const other = makeUser();
  const c = clock();
  const f = chatOf(u, 'selam', { clock: c });
  assert.equal((await core.verifyFrame(f, (x) => x.text, { now: c.now, pk: u.pk })).ok, true);
  assert.equal((await core.verifyFrame(f, (x) => x.text, { now: c.now, pk: other.pk })).code, 'sig');
  assert.equal((await core.verifyFrame({ ...f, text: 'baska' }, (x) => x.text, { now: c.now, pk: u.pk })).code, 'sig');
  // Ayni imza baska tipte (beat) gecerli olmamali: tip imzaya dahil.
  assert.equal((await core.verifyFrame({ ...f, t: 'beat' }, () => 'selam', { now: c.now, pk: u.pk })).code, 'sig');
});

// ---------------------------------------------------------------- sinirlar

test('ad siniri: 2..20 karakter, harf/rakam/_ . - ve NFC', () => {
  assert.equal(core.validName('ab'), true);
  assert.equal(core.validName('a'.repeat(20)), true);
  assert.equal(core.validName('a'.repeat(21)), false);
  assert.equal(core.validName('a'), false);
  assert.equal(core.validName('ali veli'), false);
  assert.equal(core.validName('ali<b>'), false);
  assert.equal(core.validName('şükran.ö-1_'), true);
  // NFD bicimi (e + birlesen aksan) NFC degil: reddedilir.
  assert.equal(core.validName('e\u0301t'), false);
  assert.equal(core.validName(null), false);
  assert.equal(core.validName(['ab']), false);
});

test('durum ve oda adresi sinirlari', () => {
  assert.equal(core.validStatus('online'), true);
  assert.equal(core.validStatus('away'), true);
  assert.equal(core.validStatus('busy'), true);
  assert.equal(core.validStatus('invisible'), false);
  assert.equal(core.validStatus(undefined), false);

  assert.equal(core.validRoom('https://abc-def.trycloudflare.com'), true);
  assert.equal(core.validRoom('wss://lobi.example.workers.dev'), true);
  assert.equal(core.validRoom('https://host.example:8443'), true);
  assert.equal(core.validRoom('http://a.com'), false);
  assert.equal(core.validRoom('ws://a.com'), false);
  assert.equal(core.validRoom('https://a.com/yol'), false);
  assert.equal(core.validRoom('https://a.com?x=1'), false);
  assert.equal(core.validRoom('https://a.com:99999'), false);
  assert.equal(core.validRoom('https://u:p@a.com'), false);
  assert.equal(core.validRoom('https://A.com'), false);
  assert.equal(core.validRoom('https://' + 'a'.repeat(200)), false);
  assert.equal(core.validRoom('-'), false);
  assert.equal(core.validRoom(42), false);
});

test('ortak anahtar, imza ve nonce bicimi (kanonik base64url)', () => {
  const u = makeUser();
  assert.equal(core.isPublicKey(u.pk), true);
  assert.equal(core.isPublicKey(u.pk.slice(0, 42)), false);
  assert.equal(core.isPublicKey(u.pk + 'A'), false);
  assert.equal(core.isPublicKey(u.pk.replace(/.$/, '+')), false);
  // Son karakter: 43 karakter = 258 bit, 256 bit kullanilir; son 2 bit sifir olmali.
  const base = u.pk.slice(0, 42);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const nonCanon = [...alphabet].filter((ch) => core.isPublicKey(base + ch) === false);
  const canon = [...alphabet].filter((ch) => core.isPublicKey(base + ch) === true);
  assert.equal(canon.length, 16, '32 gecerli son karakter (low 2 bit = 0)');
  assert.ok(nonCanon.includes('B'), 'kanonik olmayan son karakter reddedilir');
  assert.equal(core.isPublicKey(null), false);

  const sig = sign(null, Buffer.from('x'), u.privateKey).toString('base64url');
  assert.equal(sig.length, 86);
  assert.equal(core.isSignature(sig), true);
  assert.equal(core.isSignature(sig.slice(0, 85)), false);
  assert.equal(core.isSignature(sig + 'A'), false);
  assert.equal(core.isSignature(''), false);

  assert.equal(core.isNonce('a'.repeat(16)), true);
  assert.equal(core.isNonce('a'.repeat(32)), true);
  assert.equal(core.isNonce('a'.repeat(15)), false);
  assert.equal(core.isNonce('a'.repeat(33)), false);
  assert.equal(core.isNonce('a b' + 'c'.repeat(20)), false);
});

test('cleanText: kontrol ve yon karakterleri temizlenir, sinirlar uygulanir', () => {
  assert.equal(core.cleanText('  merhaba  '), 'merhaba');
  assert.equal(core.cleanText('a\r\nb\tc'), 'a  b c');
  assert.equal(core.cleanText('x\u202Ey'), 'x y');
  assert.equal(core.cleanText('\u0000\u0007'), null);
  assert.equal(core.cleanText('   '), null);
  assert.equal(core.cleanText('a'.repeat(500)).length, 500);
  assert.equal(core.cleanText('a'.repeat(501)), null);
  assert.equal(core.cleanText(5), null);
});

test('TokenBucket: kapasite, dolum ve retryMs (sahte saat)', () => {
  const c = clock();
  const b = new core.TokenBucket(2, 1, c.now);
  assert.equal(b.take(), true);
  assert.equal(b.take(), true);
  assert.equal(b.take(), false);
  assert.ok(b.retryMs() >= 999 && b.retryMs() <= 1000);
  c.advance(1000);
  assert.equal(b.take(), true);
  assert.equal(b.take(), false);
  c.advance(60000);
  assert.equal(b.take(), true);
  assert.equal(b.take(), true);
  assert.equal(b.take(), false);
});

test('ReplayGuard: ayni anahtar icinde tekrar yasak, 120 sn sonra serbest, basina 64 sinir', () => {
  const g = new core.ReplayGuard();
  assert.equal(g.check('k1', 'n1', 0), true);
  assert.equal(g.check('k1', 'n1', 1000), false);
  assert.equal(g.check('k2', 'n1', 1000), true, 'anahtarlar ayri');
  assert.equal(g.check('k1', 'n1', 120000), true, 'pencere dolunca serbest');
  const h = new core.ReplayGuard({ maxPerKey: 3 });
  h.check('a', '1', 0);
  h.check('a', '2', 1);
  h.check('a', '3', 2);
  h.check('a', '4', 3); // en eski (1) atilir
  assert.equal(h.keys.get('a').size, 3);
  assert.equal(h.check('a', '2', 4), false);
});

test('PresenceTable: upsert/touch/expire/list ve gorunum alanlari', () => {
  const p = new core.PresenceTable();
  assert.equal(p.upsert('aaaaaaaaaaaaaaaa', { name: 'zeynep', status: 'online', room: null }, 0), true);
  assert.equal(p.upsert('aaaaaaaaaaaaaaaa', { name: 'zeynep', status: 'online', room: null }, 5), false);
  p.upsert('bbbbbbbbbbbbbbbb', { name: 'Ali', status: 'busy', room: 'https://x.trycloudflare.com', admin: true }, 0);
  assert.deepEqual(p.list().map((u) => u.name), ['Ali', 'zeynep'], 'ad sirasi buyuk-kucuk harf duyarsiz');
  assert.equal(p.list()[0].admin, true);
  assert.equal(p.list()[1].admin, undefined);
  assert.deepEqual(p.expire(59000), []);
  p.touch('aaaaaaaaaaaaaaaa', 59000);
  assert.deepEqual(p.expire(60001), ['bbbbbbbbbbbbbbbb']);
});

// ---------------------------------------------------------------- oda: el sikisma ve kimlik

test('hello kabul edilir: welcome, kullanici listesi ve yonetici bayragi', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  const acts = await connect(room, 1, u, 'deniz', { clock: c });
  const w = framesTo(acts, 1).find((f) => f.t === 'welcome');
  assert.ok(w, 'welcome gelmeli');
  assert.equal(w.you.fp, u.fp);
  assert.equal(w.you.admin, false);
  assert.deepEqual(w.history, []);
  assert.equal(w.users.length, 1);
  assert.equal(w.users[0].name, 'deniz');
});

test('kotu hello: ad, durum, oda ve imza hatalari err doner', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  await room.join(1, { ipHash: IP_A });
  const badName = await room.onFrame(1, JSON.stringify(helloOf(u, 'a b', { clock: c })));
  assert.deepEqual(errCodes(badName, 1), ['name']);
  const badStatus = await room.onFrame(1, JSON.stringify(helloOf(u, 'deniz', { clock: c, status: 'x' })));
  assert.deepEqual(errCodes(badStatus, 1), ['format']);
  const badRoom = await room.onFrame(1, JSON.stringify(helloOf(u, 'deniz', { clock: c, room: 'http://x.com' })));
  assert.deepEqual(errCodes(badRoom, 1), ['format']);
  const forged = await room.onFrame(1, JSON.stringify(helloOf(u, 'deniz', { clock: c, sig: 'A'.repeat(86) })));
  assert.deepEqual(errCodes(forged, 1), ['sig']);
  assert.equal(room.users().length, 0);
});

// ---------------------------------------------------------------- replay, zaman, isim, tek baglanti

test('replay: ayni imzali hello ikinci kez (baska baglantidan) reddedilir', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  const f = helloOf(u, 'deniz', { clock: c });
  await room.join(1, { ipHash: IP_A });
  await room.onFrame(1, JSON.stringify(f));
  await room.onClose(1);
  await room.join(2, { ipHash: IP_A });
  const acts = await room.onFrame(2, JSON.stringify(f));
  assert.deepEqual(errCodes(acts, 2), ['replay']);
});

test('ts penceresi: +-30 sn icinde kabul, disinda reddedilir', async () => {
  // Her deneme ayri baglantidan: hello hiz siniri (10 sn'de 1) basarisiz denemeleri de sayar.
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  await room.join(1, { ipHash: IP_A });
  const old = await room.onFrame(1, JSON.stringify(helloOf(u, 'deniz', { ts: c.now() - 30001, clock: c })));
  assert.deepEqual(errCodes(old, 1), ['ts']);
  await room.join(2, { ipHash: IP_B });
  const future = await room.onFrame(2, JSON.stringify(helloOf(u, 'deniz', { ts: c.now() + 30001, clock: c })));
  assert.deepEqual(errCodes(future, 2), ['ts']);
  await room.join(3, { ipHash: IP_C });
  const ok = await room.onFrame(3, JSON.stringify(helloOf(u, 'deniz', { ts: c.now() - 30000, clock: c })));
  assert.ok(framesTo(ok, 3).some((f) => f.t === 'welcome'), 'tam 30 sn kabul');
});

test('isim cakismasi: baska anahtar ayni adi (buyuk-kucuk harf duyarsiz) alamaz', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u1 = makeUser();
  const u2 = makeUser();
  await connect(room, 1, u1, 'Deniz', { clock: c });
  await room.join(2, { ipHash: IP_B });
  const acts = await room.onFrame(2, JSON.stringify(helloOf(u2, 'DENIZ', { clock: c })));
  assert.deepEqual(errCodes(acts, 2), ['name']);
  assert.ok(closeOf(acts, 2), 'baglanti kapanmali');
  assert.equal(room.users().length, 1);
});

test('tek baglanti: ayni anahtarin ikinci hello si eskisini replaced ile kapatir', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  await connect(room, 1, u, 'deniz', { clock: c });
  await room.join(2, { ipHash: IP_B });
  const acts = await room.onFrame(2, JSON.stringify(helloOf(u, 'deniz', { clock: c })));
  assert.deepEqual(errCodes(acts, 1), ['replaced']);
  assert.ok(framesTo(acts, 1).some((f) => f.t === 'bye' && f.reason === 'replaced'));
  assert.ok(closeOf(acts, 1));
  assert.ok(framesTo(acts, 2).some((f) => f.t === 'welcome'));
  assert.equal(room.users().length, 1);
  // Eski baglantidan gelen kareler artik islenmez.
  assert.deepEqual(await room.onFrame(1, JSON.stringify(chatOf(u, 'merhaba', { clock: c }))), []);
});

// ---------------------------------------------------------------- hiz siniri, kare boyutu, sohbet

test('hiz siniri (sahte saat): sohbet 5 salvo, sonra 2 sn de 1', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  await connect(room, 1, u, 'deniz', { clock: c });
  for (let i = 0; i < 5; i++) {
    const acts = await room.onFrame(1, JSON.stringify(chatOf(u, 'mesaj ' + i, { clock: c })));
    assert.deepEqual(errCodes(acts, 1), [], 'ilk 5 kabul');
  }
  const blocked = await room.onFrame(1, JSON.stringify(chatOf(u, 'altinci', { clock: c })));
  assert.deepEqual(errCodes(blocked, 1), ['rate']);
  assert.ok(framesTo(blocked, 1).find((f) => f.code === 'rate').retry >= 1);
  assert.equal(closeOf(blocked, 1), undefined, 'rate gecersiz kare sayilmaz, baglanti kapanmaz');
  c.advance(1999);
  assert.deepEqual(errCodes(await room.onFrame(1, JSON.stringify(chatOf(u, 'yedi', { clock: c }))), 1), ['rate']);
  c.advance(1);
  assert.deepEqual(errCodes(await room.onFrame(1, JSON.stringify(chatOf(u, 'sekiz', { clock: c }))), 1), []);
});

test('hiz siniri (sahte saat): hello/beat 10 sn de 1', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  await connect(room, 1, u, 'deniz', { clock: c }); // hello ilk jetonu harcadi
  c.advance(5000);
  assert.deepEqual(errCodes(await room.onFrame(1, JSON.stringify(beatOf(u, 'deniz', { clock: c }))), 1), ['rate']);
  c.advance(5000);
  assert.deepEqual(errCodes(await room.onFrame(1, JSON.stringify(beatOf(u, 'deniz', { clock: c }))), 1), []);
});

test('kare boyutu: 2048 bayti asan kare baglantiyi kapatir (4009)', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  await connect(room, 1, u, 'deniz', { clock: c });
  const big = JSON.stringify({ t: 'chat', text: 'a'.repeat(2100) });
  const acts = await room.onFrame(1, big);
  assert.deepEqual(errCodes(acts, 1), ['size']);
  const close = closeOf(acts, 1);
  assert.equal(close.code, 4009);
  assert.equal(room.users().length, 0);
});

test('sohbet: metin > 500 karakter reddedilir, bos metin format hatasi, genel yayin yalniz kimligi dogrulanmislara', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const a = makeUser();
  const b = makeUser();
  await connect(room, 1, a, 'ayse', { clock: c });
  await connect(room, 2, b, 'bora', { clock: c, ip: IP_B });
  await room.join(3, { ipHash: IP_C }); // dogrulanmamis
  const long = await room.onFrame(1, JSON.stringify(chatOf(a, 'x'.repeat(501), { clock: c })));
  assert.deepEqual(errCodes(long, 1), ['size']);
  const empty = await room.onFrame(1, JSON.stringify(chatOf(a, '   ', { clock: c })));
  assert.deepEqual(errCodes(empty, 1), ['format']);
  const msg = await room.onFrame(1, JSON.stringify(chatOf(a, 'selam dunya', { clock: c })));
  assert.ok(framesTo(msg, 2).some((f) => f.t === 'chat' && f.text === 'selam dunya' && f.from.name === 'ayse'));
  assert.ok(framesTo(msg, 1).some((f) => f.t === 'chat'));
  assert.equal(framesTo(msg, 3).length, 0, 'dogrulanmamis baglanti chat almaz');
});

test('gecersiz kare 5 kez ust uste gelirse baglanti kapanir', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  await room.join(1, { ipHash: IP_A });
  let last;
  for (let i = 0; i < 5; i++) last = await room.onFrame(1, '{bozuk');
  assert.ok(closeOf(last, 1), '5. gecersiz karede kapanis');
  assert.equal(closeOf(last, 1).code, 4008);
});

test('hello zaman asimi: 5 sn icinde hello gelmezse baglanti kapanir', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  await room.join(1, { ipHash: IP_A });
  assert.deepEqual(room.tick(c.now() + 4000), []);
  const acts = room.tick(c.now() + 5001);
  assert.ok(closeOf(acts, 1));
  assert.equal(room.conns.size, 0);
});

test('baglanti sinirlari: IP basina 5 es zamanli, dakikada 20 deneme, toplam 200 (full)', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  for (let i = 1; i <= 5; i++) await room.join(i, { ipHash: IP_A });
  assert.deepEqual(errCodes(await room.join(6, { ipHash: IP_A }), 6), ['rate'], 'es zamanli 6. baglanti');
  assert.deepEqual(errCodes(await room.join(7, { ipHash: IP_B }), 7), [], 'farkli IP etkilenmez');

  // Dakikada 20 deneme: ayni IP, sirayla ac/kapa. 21. deneme reddedilir.
  const r2 = new core.LobbyRoom({ now: c.now });
  for (let i = 1; i <= 20; i++) {
    await r2.join(i, { ipHash: IP_A });
    await r2.onClose(i);
  }
  assert.deepEqual(errCodes(await r2.join(21, { ipHash: IP_A }), 21), ['rate'], '21. deneme (dakika icinde)');
  c.advance(60001);
  assert.deepEqual(errCodes(await r2.join(22, { ipHash: IP_A }), 22), [], 'dakika dolunca serbest');

  // Toplam 200 es zamanli baglanti; 201. 'full'.
  const r4 = new core.LobbyRoom({ now: c.now });
  for (let i = 1; i <= 200; i++) {
    const h = i.toString(16).padStart(64, '0');
    await r4.join(i, { ipHash: h });
  }
  assert.equal(r4.conns.size, 200);
  assert.deepEqual(errCodes(await r4.join(201, { ipHash: '9'.repeat(64) }), 201), ['full']);
});

// ---------------------------------------------------------------- yonetim: kick/ban

test('ban/kick yalniz yonetici: yonetici olmayan cmd reddedilir (denied)', async () => {
  const c = clock();
  const admin = makeUser();
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk });
  await room.ready;
  const u = makeUser();
  const victim = makeUser();
  await connect(room, 1, u, 'uye', { clock: c });
  await connect(room, 2, victim, 'kurban', { clock: c, ip: IP_B });
  const acts = await room.onFrame(1, JSON.stringify(cmdOf(u, 'kick', victim.fp, { clock: c })));
  assert.deepEqual(errCodes(acts, 1), ['denied']);
  assert.equal(room.users().length, 2);
});

test('yonetici kick: hedef cikarilir, yeniden baglanabilir (ban degil); ban: kalici engel', async () => {
  const c = clock();
  const admin = makeUser();
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk });
  await connect(room, 1, admin, 'yonetici', { clock: c });
  assert.equal(room.users().find((x) => x.name === 'yonetici').admin, true);
  const victim = makeUser();
  await connect(room, 2, victim, 'kurban', { clock: c, ip: IP_B });

  const kick = await room.onFrame(1, JSON.stringify(cmdOf(admin, 'kick', victim.fp, { clock: c })));
  assert.ok(framesTo(kick, 2).some((f) => f.t === 'err' && f.code === 'kicked'));
  assert.equal(closeOf(kick, 2).code, 4010);
  await room.onClose(2);
  assert.equal(room.users().length, 1);
  // Kick yasak degil: yeniden baglanabilir.
  c.advance(3000);
  await room.join(3, { ipHash: IP_B });
  const again = await room.onFrame(3, JSON.stringify(helloOf(victim, 'kurban', { clock: c })));
  assert.ok(framesTo(again, 3).some((f) => f.t === 'welcome'));
  await room.onClose(3);

  // Kurban yeniden girer (IP_B), yonetici banlar: kurban baglantisi 'banned' ile kapanir.
  c.advance(3000);
  await room.join(3, { ipHash: IP_B });
  await room.onFrame(3, JSON.stringify(helloOf(victim, 'kurban', { clock: c })));
  c.advance(3000);
  const ban = await room.onFrame(1, JSON.stringify(cmdOf(admin, 'ban', victim.fp, { clock: c })));
  assert.deepEqual(errCodes(ban, 1), [], 'yonetici komutu hata almaz');
  assert.deepEqual(errCodes(ban, 3), ['banned']);
  assert.equal(closeOf(ban, 3).code, 4003);
  await room.onClose(3);
  // Ayni anahtar farkli IP'den de giremez.
  c.advance(3000);
  await room.join(5, { ipHash: IP_C });
  assert.deepEqual(errCodes(await room.onFrame(5, JSON.stringify(helloOf(victim, 'kurban', { clock: c }))), 5), ['banned']);
});

test('ban kalici: toJSON/fromJSON sonrasi key ve IP engeli yeni odada da gecerli', async () => {
  const c = clock();
  const admin = makeUser();
  const victim = makeUser();
  const saved = [];
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk, persist: (j) => saved.push(j) });
  await connect(room, 1, admin, 'yonetici', { clock: c });
  await connect(room, 2, victim, 'kurban', { clock: c, ip: IP_B });
  c.advance(3000);
  await room.onFrame(1, JSON.stringify(cmdOf(admin, 'ban', victim.fp, { clock: c })));
  assert.equal(saved.length, 1, 'ban diske yazildi');

  const restored = core.BanList.fromJSON(JSON.parse(saved[0]));
  assert.equal(restored.hasKey(victim.fp), true);
  assert.equal(restored.hasIp(IP_B), true);
  const room2 = new core.LobbyRoom({ now: c.now, adminPk: admin.pk, bans: saved[0] });
  await room2.join(10, { ipHash: IP_C });
  const r = await room2.onFrame(10, JSON.stringify(helloOf(victim, 'kurban', { clock: c })));
  assert.deepEqual(errCodes(r, 10), ['banned']);
  // IP engeli: ayni IP'den baska anahtar da (join asamasinda) reddedilir.
  assert.deepEqual(errCodes(await room2.join(11, { ipHash: IP_B }), 11), ['banned']);
});

test('ban kalici: bozuk JSON bos liste olur, kotu ogeler atlanir', () => {
  assert.equal(core.BanList.fromJSON('{bozuk').toJSON().keys.length, 0);
  assert.equal(core.BanList.fromJSON({ v: 2, keys: [] }).toJSON().keys.length, 0);
  const b = core.BanList.fromJSON({ v: 1, keys: [['zzz', 'x'], ['aaaaaaaaaaaaaaaa', 'bad']] });
  assert.equal(b.hasKey('aaaaaaaaaaaaaaaa'), true);
  assert.equal(b.toJSON().keys[0][1], null, 'gecersiz ipHash dusurulur');
  const r = core.BanList.fromJSON(JSON.parse(JSON.stringify(b)));
  assert.equal(r.hasKey('aaaaaaaaaaaaaaaa'), true);
  b.remove('aaaaaaaaaaaaaaaa');
  assert.equal(b.hasKey('aaaaaaaaaaaaaaaa'), false);
});

test('ADMIN_PK yoksa yonetim kapali: her cmd reddedilir', async () => {
  const c = clock();
  const someone = makeUser();
  const room = new core.LobbyRoom({ now: c.now });
  await connect(room, 1, someone, 'deniz', { clock: c });
  const other = makeUser();
  await connect(room, 2, other, 'ege', { clock: c, ip: IP_B });
  const acts = await room.onFrame(1, JSON.stringify(cmdOf(someone, 'ban', other.fp, { clock: c })));
  assert.deepEqual(errCodes(acts, 1), ['denied']);
  assert.equal(room.bans.hasKey(other.fp), false);
  // Gecersiz ADMIN_PK da kapali sayilir.
  const bad = new core.LobbyRoom({ now: c.now, adminPk: 'bozuk' });
  await bad.ready;
  assert.equal(bad.adminFp, null);
});

test('yonetici komutu: imzali hedef dogrulanir, kendini/yoneticiyi hedef alamaz', async () => {
  const c = clock();
  const admin = makeUser();
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk });
  await connect(room, 1, admin, 'yonetici', { clock: c });
  const self = await room.onFrame(1, JSON.stringify(cmdOf(admin, 'ban', admin.fp, { clock: c })));
  assert.deepEqual(errCodes(self, 1), ['denied']);
  const forged = await room.onFrame(1, JSON.stringify({ ...cmdOf(admin, 'ban', 'a'.repeat(16), { clock: c }), sig: 'A'.repeat(86) }));
  assert.deepEqual(errCodes(forged, 1), ['sig']);
});

// ---------------------------------------------------------------- liste omru, gecmis, sir/IP yokluk

test('liste omru 60 sn: beat gelmeyen kisi listeden duser (baglanti kapanir)', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  await connect(room, 1, u, 'deniz', { clock: c });
  assert.equal(room.users().length, 1);
  // Suresi dolum kontrolu 10 sn'de bir calisir: 59 sn'de henuz dolmadi, 70 sn'de kesin dolmus olur.
  c.advance(59000);
  assert.deepEqual(room.tick(c.now()).filter((a) => a.close === 1), [], 'henuz dolmadi');
  assert.equal(room.users().length, 1);
  c.advance(11000);
  const acts = room.tick(c.now());
  assert.ok(closeOf(acts, 1), '60 sn+ sonra kapanir');
  assert.equal(room.users().length, 0);
});

test('genel oda gecmisi en cok 50 mesaj tutar (en eski atilir)', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  await connect(room, 1, u, 'deniz', { clock: c });
  for (let i = 0; i < 55; i++) {
    c.advance(2000);
    const acts = await room.onFrame(1, JSON.stringify(chatOf(u, 'mesaj-' + i, { clock: c })));
    assert.deepEqual(errCodes(acts, 1), [], 'mesaj ' + i + ' kabul');
  }
  const snap = room.snapshot();
  assert.equal(snap.history.length, 50);
  assert.equal(snap.history[0].text, 'mesaj-5');
  assert.equal(snap.history[49].text, 'mesaj-54');
  // Yeni baglanan welcome ile gecmisi alir.
  const v = makeUser();
  await room.join(2, { ipHash: IP_B });
  const w = await room.onFrame(2, JSON.stringify(helloOf(v, 'ege', { clock: c })));
  assert.equal(framesTo(w, 2).find((f) => f.t === 'welcome').history.length, 50);
});

test('sir ve IP yokluk: anlik goruntu ve kareler IP karmasini icermez', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  const u = makeUser();
  const acts = await connect(room, 1, u, 'deniz', { clock: c, ip: IP_A });
  const chat = await room.onFrame(1, JSON.stringify(chatOf(u, 'merhaba', { clock: c })));
  const dump = JSON.stringify([acts, chat, room.snapshot(), room.users()]);
  assert.ok(!dump.includes(IP_A), 'IP karmasi kareye girmez');
  assert.ok(!/"ip(Hash)?"/.test(dump), 'ip alani yok');
  assert.ok(!dump.includes(u.privateKey.export({ format: 'jwk' }).d || 'x'), 'ozel anahtar yok');
  assert.ok(!Object.keys(room.snapshot()).some((k) => /ip/i.test(k)));
});

// ---------------------------------------------------------------- kotu girdiler

test('kotu girdiler asla exception atmaz', async () => {
  const c = clock();
  const room = new core.LobbyRoom({ now: c.now });
  await room.join(1, { ipHash: IP_A });
  const deep = '['.repeat(5000) + ']'.repeat(5000);
  const inputs = [
    null, undefined, 0, 123, true, [], [1, 2], '', '{', 'null', '[]', '"x"', deep,
    '{"t":null}', '{"t":{}}', '{"t":"hello"}', '{"t":"hello","name":{},"status":"online"}',
    '{"t":"hello","pk":"x","name":"ab","status":"online","ts":1e300,"nonce":"aaaaaaaaaaaaaaaa","sig":"x"}',
    '{"t":"beat"}', '{"t":"chat","text":null}', '{"t":"chat","text":"a","ts":-1,"nonce":"n","sig":"s"}',
    '{"t":"cmd","cmd":"__proto__","target":"x"}', '{"t":"bye"}',
    '{"__proto__":{"t":"hello"}}', '{"t":"zzz"}', '{"t":"chat","text":"\\u0000"}',
  ];
  for (const raw of inputs) {
    const r = await room.onFrame(1, raw);
    assert.ok(Array.isArray(r), 'dizi donmeli: ' + String(raw).slice(0, 30));
  }
  assert.ok(Array.isArray(await room.onFrame(999, '{}')), 'bilinmeyen baglanti');
  await assert.doesNotReject(() => room.join(null, null));
  await assert.doesNotReject(() => room.join(2, { ipHash: 42 }));
  assert.doesNotThrow(() => room.tick(c.now()));
  assert.doesNotThrow(() => room.onClose(12345));
  assert.equal(await core.verifyFrame(null, () => 'x').then((r) => r.ok), false);
  assert.equal(await core.verifyFrame({ t: 'hello', pk: 'x' }, () => 'x', { now: c.now }).then((r) => r.code), 'format');
  assert.equal(await core.verifyFrame({ t: 'chat', nonce: 'a'.repeat(20), sig: 'A'.repeat(86), ts: 1e300 }, () => 'x', { now: c.now, pk: makeUser().pk }).then((r) => r.code), 'format');
  assert.doesNotThrow(() => core.BanList.fromJSON(null));
  assert.doesNotThrow(() => core.BanList.fromJSON(12));
  assert.equal(core.cleanText(null), null);
  assert.equal(core.validRoom(null), false);
});

// ---------------------------------------------------------------- banlist (yonetici engel listesi)

// Hedefsiz banlist karesi: imzali yuk 'banlist|-'.
function banlistOf(u, o = {}) {
  const ts = o.clock.now();
  const n = nonce();
  return { t: 'cmd', cmd: 'banlist', ts, nonce: n, sig: o.sig || sigOf(u, 'cmd', ts, n, 'banlist|-') };
}

test('ban kaydi ad ve zaman tutar; cevrimdisi kurbanda ad null, yeni ban onceki adi korur', async () => {
  const c = clock();
  const admin = makeUser();
  const victim = makeUser();
  const ghost = makeUser();
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk });
  await connect(room, 1, admin, 'yonetici', { clock: c });
  await connect(room, 2, victim, 'kurban', { clock: c, ip: IP_B });
  c.advance(3000);
  await room.onFrame(1, JSON.stringify(cmdOf(admin, 'ban', victim.fp, { clock: c })));
  assert.deepEqual(room.bans.list(), [{ fp: victim.fp, name: 'kurban', ts: c.now() }]);

  c.advance(10000);
  await room.onFrame(1, JSON.stringify(cmdOf(admin, 'ban', ghost.fp, { clock: c })));
  const ghostRec = room.bans.list().find((x) => x.fp === ghost.fp);
  assert.equal(ghostRec.name, null, 'hic baglanmamis kurbanin adi yok');
  assert.equal(ghostRec.ts, c.now());
  assert.equal(room.bans.list()[0].fp, ghost.fp, 'en yeni engel once');

  c.advance(10000);
  await room.onFrame(1, JSON.stringify(cmdOf(admin, 'ban', victim.fp, { clock: c })));
  assert.equal(room.bans.list().find((x) => x.fp === victim.fp).name, 'kurban', 'cevrimdisi yeniden ban onceki adi korur');
});

test('BanList: ad ve zaman JSON gidis-donus; eski [fp, ipHash] bicimi okunur; ad 20 karakterle sinirlanir', () => {
  const fp = '0123456789abcdef';
  const fp2 = 'fedcba9876543210';
  const b = new core.BanList();
  b.addKey(fp, 'a'.repeat(64), { name: 'Ali', ts: 123 });
  b.addKey(fp2); // eski cagri bicimi (yalniz fp)
  assert.equal(b.hasKey(fp2), true);
  const r = core.BanList.fromJSON(JSON.parse(JSON.stringify(b)));
  assert.deepEqual(r.list(), [{ fp, name: 'Ali', ts: 123 }, { fp: fp2, name: null, ts: 0 }]);
  assert.equal(r.hasIp('a'.repeat(64)), true);

  const old = core.BanList.fromJSON({ v: 1, keys: [[fp, null]], ips: [] });
  assert.deepEqual(old.list(), [{ fp, name: null, ts: 0 }]);

  const long = new core.BanList();
  long.addKey(fp, null, { name: 'a'.repeat(30), ts: 5 });
  assert.equal(long.list()[0].name.length, 20);
  // Gecersiz ad ve zaman: onceki degerler korunur.
  long.addKey(fp, null, { name: '  \u0007  ', ts: 'x' });
  assert.equal(long.list()[0].name.length, 20);
  assert.equal(long.list()[0].ts, 5);
  long.remove(fp);
  assert.deepEqual(long.list(), []);
  assert.equal(long.hasKey(fp), false);
});

test('banlist yalniz yoneticiye doner; yonetici olmayan denied alir ve hicbir liste karesi gitmez', async () => {
  const c = clock();
  const admin = makeUser();
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk });
  await connect(room, 1, admin, 'yonetici', { clock: c });
  const u = makeUser();
  await connect(room, 2, u, 'uye', { clock: c, ip: IP_B });

  const denied = await room.onFrame(2, JSON.stringify(banlistOf(u, { clock: c })));
  assert.deepEqual(errCodes(denied, 2), ['denied']);
  assert.equal(denied.some((a) => a.frame && a.frame.t === 'banlist'), false);

  const ok = await room.onFrame(1, JSON.stringify(banlistOf(admin, { clock: c })));
  assert.deepEqual(framesTo(ok, 1), [{ t: 'banlist', items: [] }]);
  assert.equal(ok.filter((a) => a.to !== 1).length, 0, 'yoneticiden baska baglantiya kare gitmez');
});

test('banlist imzasiz ya da yanlis imzali istekte reddedilir (liste gitmez)', async () => {
  const c = clock();
  const admin = makeUser();
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk });
  await connect(room, 1, admin, 'yonetici', { clock: c });
  const noSig = { t: 'cmd', cmd: 'banlist', ts: c.now(), nonce: nonce() };
  const a = await room.onFrame(1, JSON.stringify(noSig));
  assert.deepEqual(errCodes(a, 1), ['format']);
  assert.equal(a.some((x) => x.frame && x.frame.t === 'banlist'), false);

  c.advance(10000);
  const ts = c.now();
  const n = nonce();
  const wrong = { t: 'cmd', cmd: 'banlist', ts, nonce: n, sig: sigOf(admin, 'cmd', ts, n, `kick|${admin.fp}`) };
  const b = await room.onFrame(1, JSON.stringify(wrong));
  assert.deepEqual(errCodes(b, 1), ['sig']);
  assert.equal(b.some((x) => x.frame && x.frame.t === 'banlist'), false);
});

test('unban: liste azalir ve kurban yeniden baglanabilir; ban sonrasi yoneticiye guncel liste gider', async () => {
  const c = clock();
  const admin = makeUser();
  const victim = makeUser();
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk });
  await connect(room, 1, admin, 'yonetici', { clock: c });
  await connect(room, 2, victim, 'kurban', { clock: c, ip: IP_B });

  c.advance(10000);
  const ban = await room.onFrame(1, JSON.stringify(cmdOf(admin, 'ban', victim.fp, { clock: c })));
  const bl = framesTo(ban, 1).find((f) => f.t === 'banlist');
  assert.ok(bl, 'ban sonrasi yoneticiye banlist gider');
  assert.deepEqual(bl.items.map((x) => x.fp), [victim.fp]);
  assert.equal(bl.items[0].name, 'kurban');
  assert.equal(ban.some((a) => a.to !== 1 && a.frame && a.frame.t === 'banlist'), false);

  c.advance(10000);
  const un = await room.onFrame(1, JSON.stringify(cmdOf(admin, 'unban', victim.fp, { clock: c })));
  assert.deepEqual(framesTo(un, 1).find((f) => f.t === 'banlist').items, []);

  c.advance(3000);
  await room.join(3, { ipHash: IP_B });
  const back = await room.onFrame(3, JSON.stringify(helloOf(victim, 'kurban', { clock: c })));
  assert.ok(framesTo(back, 3).some((f) => f.t === 'welcome'), 'engel kalkinca yeniden girebilir');
});

test('kick sonrasi yoneticiye banlist karesi gitmez (yalniz ban ve unban)', async () => {
  const c = clock();
  const admin = makeUser();
  const victim = makeUser();
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk });
  await connect(room, 1, admin, 'yonetici', { clock: c });
  await connect(room, 2, victim, 'kurban', { clock: c, ip: IP_B });
  c.advance(10000);
  const kick = await room.onFrame(1, JSON.stringify(cmdOf(admin, 'kick', victim.fp, { clock: c })));
  assert.equal(kick.some((a) => a.frame && a.frame.t === 'banlist'), false);
  assert.equal(room.bans.hasKey(victim.fp), false);
});

test('banlist karesi en cok 200 oge; sirasi en yeni engel once', async () => {
  const c = clock();
  const admin = makeUser();
  const room = new core.LobbyRoom({ now: c.now, adminPk: admin.pk });
  await connect(room, 1, admin, 'yonetici', { clock: c });
  for (let i = 0; i < 250; i++) {
    room.bans.addKey(i.toString(16).padStart(16, '0'), null, { name: 'x' + i, ts: 1000 + i });
  }
  const acts = await room.onFrame(1, JSON.stringify(banlistOf(admin, { clock: c })));
  const frame = framesTo(acts, 1).find((f) => f.t === 'banlist');
  assert.equal(frame.items.length, 200);
  assert.equal(frame.items[0].ts, 1249);
});
