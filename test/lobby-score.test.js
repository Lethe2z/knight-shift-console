'use strict';
// Calistir: node --test test/lobby-score.test.js
// lobby-server/score-core.js ve lobby-server/worker.js ESM'dir (lobby-server/package.json type:module); bu dosya CJS, dinamik import ile yukler.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { randomBytes } = require('node:crypto');
const identity = require('../src/main/chat/chat-identity');

let core;
let worker;
test.before(async () => {
  const lobi = path.join(__dirname, '..', 'lobby-server');
  core = await import(pathToFileURL(path.join(lobi, 'score-core.js')).href);
  worker = await import(pathToFileURL(path.join(lobi, 'worker.js')).href);
});

const T0 = 1_750_000_000_000;
const clock = (start = T0) => {
  const c = { t: start, now: () => c.t, advance: (ms) => { c.t += ms; } };
  return c;
};

function makeUser() {
  const u = identity.generateIdentity();
  return { publicKey: u.publicKey, privateJwk: u.privateJwk, fp: identity.fingerprint(u.publicKey) };
}

function nonce() {
  return randomBytes(24).toString('base64url'); // 32 karakter
}

// Spesifikasyondaki bicimle skor govdesi: core'dan bagimsiz imza dizgesi.
function scoreBody(u, o = {}) {
  const name = o.name === undefined ? 'Tester1' : o.name;
  const score = o.score === undefined ? 500 : o.score;
  const dur = o.dur === undefined ? 60 : o.dur;
  const ts = o.ts === undefined ? T0 : o.ts;
  const n = o.nonce || nonce();
  const msg = `dc-lobi-v1|score|${u.fp}|${ts}|${n}|${name}|${score}|${dur}`;
  const sig = o.sig || identity.sign(u.privateJwk, msg);
  return { t: 'score', pk: u.publicKey, name, score, dur, ts, nonce: n, sig };
}

function deleteBody(admin, target, o = {}) {
  const ts = o.ts === undefined ? T0 : o.ts;
  const n = o.nonce || nonce();
  const msg = `dc-lobi-v1|sdel|${admin.fp}|${ts}|${n}|${target}`;
  return { t: 'sdel', pk: admin.publicKey, target, ts, nonce: n, sig: o.sig || identity.sign(admin.privateJwk, msg) };
}

// ---------- score-core: imza, bicim, sinirlar ----------

test('gecerli skor govdesi dogrulanir ve parmak izi eslesir', async () => {
  const u = makeUser();
  const c = clock();
  const r = await core.verifyScoreBody(scoreBody(u), { now: c.now });
  assert.equal(r.ok, true);
  assert.equal(r.fp, u.fp);
  assert.equal(r.score, 500);
  assert.equal(r.dur, 60);
});

test('imzasi bozuk ya da baska anahtarla imzalanmis skor reddedilir (sig)', async () => {
  const u = makeUser();
  const other = makeUser();
  const c = clock();
  const body = scoreBody(u);
  const tampered = { ...body, score: 501 };
  assert.deepEqual(await core.verifyScoreBody(tampered, { now: c.now }), { ok: false, code: 'sig' });
  const renamed = { ...body, name: 'Baska12' };
  assert.deepEqual(await core.verifyScoreBody(renamed, { now: c.now }), { ok: false, code: 'sig' });
  const forged = scoreBody(u);
  const foreignSig = scoreBody(other, { ts: forged.ts, nonce: forged.nonce });
  assert.deepEqual(await core.verifyScoreBody({ ...forged, sig: foreignSig.sig }, { now: c.now }), { ok: false, code: 'sig' });
});

test('bozuk tipler ve bicim hatalari format ya da ad kodu alir', async () => {
  const u = makeUser();
  const c = clock();
  const base = scoreBody(u);
  const cases = [
    [null, 'format'],
    ['x', 'format'],
    [[], 'format'],
    [{ ...base, t: 'chat' }, 'format'],
    [{ ...base, score: '500' }, 'format'],
    [{ ...base, score: 1.5 }, 'format'],
    [{ ...base, dur: '60' }, 'format'],
    [{ ...base, pk: 'short' }, 'format'],
    [{ ...base, nonce: 'abc' }, 'format'],
    [{ ...base, sig: 'abc' }, 'format'],
    [{ ...base, ts: 0 }, 'format'],
    [{ ...base, ts: 'T0' }, 'format'],
    [{ ...base, name: 'a' }, 'name'],
    [{ ...base, name: 'a|b' }, 'name'],
    [{ ...base, name: 'a'.repeat(21) }, 'name'],
    [{ ...base, name: 5 }, 'name'],
  ];
  for (const [body, code] of cases) {
    const r = await core.verifyScoreBody(body, { now: c.now });
    assert.deepEqual(r, { ok: false, code }, JSON.stringify(body));
  }
});

test('fazla ya da eksik alan reddedilir (format)', async () => {
  const u = makeUser();
  const c = clock();
  const base = scoreBody(u);
  const extra = await core.verifyScoreBody({ ...base, ip: '1.2.3.4' }, { now: c.now });
  assert.deepEqual(extra, { ok: false, code: 'format' });
  const { sig, ...missing } = base;
  assert.deepEqual(await core.verifyScoreBody(missing, { now: c.now }), { ok: false, code: 'format' });
});

test('zaman damgasi +-30 sn penceresi (ts)', async () => {
  const u = makeUser();
  const c = clock();
  assert.equal((await core.verifyScoreBody(scoreBody(u, { ts: c.now() - 30000 }), { now: c.now })).ok, true);
  assert.equal((await core.verifyScoreBody(scoreBody(u, { ts: c.now() + 30000 }), { now: c.now })).ok, true);
  assert.deepEqual(
    await core.verifyScoreBody(scoreBody(u, { ts: c.now() - 30001 }), { now: c.now }),
    { ok: false, code: 'ts' }
  );
  assert.deepEqual(
    await core.verifyScoreBody(scoreBody(u, { ts: c.now() + 30001 }), { now: c.now }),
    { ok: false, code: 'ts' }
  );
});

test('makullak siniri uc deger: dur 5, dur 7200 ve evrensel ust sinir', async () => {
  const u = makeUser();
  const c = clock();
  const ok = (o) => core.verifyScoreBody(scoreBody(u, o), { now: c.now });
  // dur=5: en fazla 5*60+600 = 900
  assert.equal((await ok({ dur: 5, score: 900 })).ok, true);
  assert.deepEqual(await ok({ dur: 5, score: 901 }), { ok: false, code: 'range' });
  // dur=7200: en fazla 7200*60+600 = 432600
  assert.equal((await ok({ dur: 7200, score: 432600 })).ok, true);
  assert.deepEqual(await ok({ dur: 7200, score: 432601 }), { ok: false, code: 'range' });
  // dur sinirlarinin disi
  assert.deepEqual(await ok({ dur: 4, score: 0 }), { ok: false, code: 'range' });
  assert.deepEqual(await ok({ dur: 7201, score: 0 }), { ok: false, code: 'range' });
  // skor 0 gecerli; evrensel ust sinir 10_000_000 (makullak zaten daha once keser)
  assert.equal((await ok({ dur: 60, score: 0 })).ok, true);
  assert.deepEqual(await ok({ dur: 7200, score: core.SCORE_MAX }), { ok: false, code: 'range' });
  assert.deepEqual(await ok({ dur: 60, score: -1 }), { ok: false, code: 'range' });
});

test('ad siniri: 2 ve 20 karakter kabul, 1 ve 21 red', async () => {
  const u = makeUser();
  const c = clock();
  const ok = (name) => core.verifyScoreBody(scoreBody(u, { name }), { now: c.now });
  assert.equal((await ok('ab')).ok, true);
  assert.equal((await ok('a'.repeat(20))).ok, true);
  assert.deepEqual(await ok('a'), { ok: false, code: 'name' });
  assert.deepEqual(await ok('a'.repeat(21)), { ok: false, code: 'name' });
});

// ---------- score-core: tablo ----------

const fpOf = (i) => i.toString(16).padStart(16, '0');

test('ayni anahtar icin yalniz en yuksek skor tutulur', () => {
  const b = new core.ScoreBoard();
  const fp = fpOf(1);
  assert.deepEqual(b.submit({ fp, name: 'Ali', score: 100, ts: 1 }), { ok: true, changed: true, kept: true });
  assert.deepEqual(b.submit({ fp, name: 'Veli', score: 50, ts: 2 }), { ok: true, changed: false, kept: true });
  assert.deepEqual(b.submit({ fp, name: 'Veli', score: 100, ts: 3 }), { ok: true, changed: false, kept: true });
  assert.equal(b.get(fp).name, 'Ali');
  assert.equal(b.get(fp).ts, 1);
  assert.equal(b.total(), 1);
  b.submit({ fp, name: 'Veli', score: 150, ts: 4 });
  assert.deepEqual(b.get(fp), { fp, name: 'Veli', score: 150, ts: 4 });
});

test('bozuk tablo kaydi reddedilir (format)', () => {
  const b = new core.ScoreBoard();
  assert.deepEqual(b.submit({ fp: 'xyz', name: 'Ali', score: 1, ts: 1 }), { ok: false, code: 'format' });
  assert.deepEqual(b.submit({ fp: fpOf(1), name: 'a', score: 1, ts: 1 }), { ok: false, code: 'format' });
  assert.deepEqual(b.submit({ fp: fpOf(1), name: 'Ali', score: -1, ts: 1 }), { ok: false, code: 'format' });
  assert.equal(b.total(), 0);
});

test('siralama: skor azalan, esitlikte erken ts once; rank ve top', () => {
  const b = new core.ScoreBoard();
  b.submit({ fp: fpOf(1), name: 'Ali', score: 100, ts: 30 });
  b.submit({ fp: fpOf(2), name: 'Veli', score: 300, ts: 20 });
  b.submit({ fp: fpOf(3), name: 'Ayse', score: 100, ts: 10 });
  const top = b.top(10);
  assert.deepEqual(top.map((e) => e.name), ['Veli', 'Ayse', 'Ali']);
  assert.deepEqual(top.map((e) => e.rank), [1, 2, 3]);
  assert.equal(b.rankOf(fpOf(3)), 2);
  assert.equal(b.rankOf(fpOf(9)), null);
  assert.equal(b.top(2).length, 2);
});

test('TABLE_MAX tasmasi: en dusuk skor atilir', () => {
  const b = new core.ScoreBoard();
  for (let i = 1; i <= core.TABLE_MAX; i++) b.submit({ fp: fpOf(i), name: 'Oyuncu' + i, score: i + 100, ts: 1 });
  assert.equal(b.total(), core.TABLE_MAX);
  // Yeni en dusuk: kendisi atilir, tablo degismez
  const low = b.submit({ fp: fpOf(99999), name: 'Dusuk', score: 1, ts: 2 });
  assert.equal(low.changed, false);
  assert.equal(low.kept, false);
  assert.equal(b.total(), core.TABLE_MAX);
  // Yeni yuksek: en dusuk mevcut (skor 101) atilir
  const high = b.submit({ fp: fpOf(88888), name: 'Yuksek', score: 5000, ts: 3 });
  assert.equal(high.changed, true);
  assert.equal(high.kept, true);
  assert.equal(b.total(), core.TABLE_MAX);
  assert.equal(b.get(fpOf(1)), null);
  assert.equal(b.get(fpOf(88888)).score, 5000);
});

test('TABLE_MAX esitlik: en gec ts atilir', () => {
  const b = new core.ScoreBoard();
  for (let i = 1; i <= core.TABLE_MAX; i++) b.submit({ fp: fpOf(i), name: 'Oyuncu' + i, score: 50, ts: i });
  b.submit({ fp: fpOf(70000), name: 'Yeni', score: 50, ts: 999999 });
  assert.equal(b.get(fpOf(70000)), null, 'en gec ts olan atilmali');
  assert.ok(b.get(fpOf(1)));
});

test('remove yalniz kaydi siler ve siralamayi gunceller', () => {
  const b = new core.ScoreBoard();
  b.submit({ fp: fpOf(1), name: 'Ali', score: 10, ts: 1 });
  b.submit({ fp: fpOf(2), name: 'Veli', score: 20, ts: 1 });
  assert.equal(b.rankOf(fpOf(2)), 1);
  assert.equal(b.remove(fpOf(2)), true);
  assert.equal(b.remove(fpOf(2)), false);
  assert.equal(b.rankOf(fpOf(1)), 1);
  assert.equal(b.total(), 1);
});

test('publicView: ilk 50, fp8, me ve toplam', () => {
  const b = new core.ScoreBoard();
  for (let i = 1; i <= 60; i++) b.submit({ fp: fpOf(i), name: 'Oyuncu' + i, score: i, ts: 1 });
  const v = core.publicView(b, fpOf(5));
  assert.equal(v.v, 1);
  assert.equal(v.items.length, 50);
  assert.equal(v.total, 60);
  assert.equal(v.items[0].rank, 1);
  assert.equal(v.items[0].score, 60);
  assert.equal(v.items[0].fp8.length, 8);
  assert.deepEqual(Object.keys(v.items[0]).sort(), ['fp8', 'name', 'rank', 'score', 'ts']);
  assert.deepEqual(v.me, { rank: 56, score: 5 });
  assert.equal(core.publicView(b, null).me, null);
  assert.equal(core.publicView(b, 'not-a-fp').me, null);
  assert.equal(core.publicView(b, fpOf(999)).me, null);
});

test('kalici disa aktarim: gidis-donus ve bozuk veriye dayaniklilik', () => {
  const b = new core.ScoreBoard();
  b.submit({ fp: fpOf(1), name: 'Ali', score: 10, ts: 1 });
  b.submit({ fp: fpOf(2), name: 'Veli', score: 20, ts: 2 });
  const back = core.ScoreBoard.fromJSON(JSON.stringify(b.toJSON()));
  assert.deepEqual(back.top(10), b.top(10));
  assert.equal(core.ScoreBoard.fromJSON('{bozuk').total(), 0);
  assert.equal(core.ScoreBoard.fromJSON(null).total(), 0);
  assert.equal(core.ScoreBoard.fromJSON({ v: 2, items: [] }).total(), 0);
  const mixed = core.ScoreBoard.fromJSON({
    v: 1,
    items: [[fpOf(1), 'Ali', 10, 1], 'cop', [fpOf(2), 'a', 10, 1], [fpOf(3), 'Ayse', -5, 1], [fpOf(4), 'Can', 7, 3]],
  });
  assert.deepEqual(mixed.top(10).map((e) => e.name), ['Ali', 'Can']);
});

// ---------- score-core: silme ----------

test('silme yalniz yonetici imzasiyla kabul edilir', async () => {
  const admin = makeUser();
  const user = makeUser();
  const c = clock();
  const ok = await core.verifyDeleteBody(deleteBody(admin, user.fp, { ts: c.now() }), { now: c.now, adminPk: admin.publicKey });
  assert.equal(ok.ok, true);
  assert.equal(ok.target, user.fp);
  const notAdmin = await core.verifyDeleteBody(deleteBody(user, user.fp, { ts: c.now() }), { now: c.now, adminPk: admin.publicKey });
  assert.deepEqual(notAdmin, { ok: false, code: 'denied' });
  const noAdmin = await core.verifyDeleteBody(deleteBody(admin, user.fp, { ts: c.now() }), { now: c.now, adminPk: null });
  assert.deepEqual(noAdmin, { ok: false, code: 'denied' });
  const badSig = await core.verifyDeleteBody(
    { ...deleteBody(admin, user.fp, { ts: c.now() }), target: fpOf(7) },
    { now: c.now, adminPk: admin.publicKey }
  );
  assert.deepEqual(badSig, { ok: false, code: 'sig' });
  const stale = await core.verifyDeleteBody(deleteBody(admin, user.fp, { ts: c.now() - 60000 }), { now: c.now, adminPk: admin.publicKey });
  assert.deepEqual(stale, { ok: false, code: 'ts' });
});

// ---------- score-core: hiz siniri ----------

test('limiter: anahtar basina 10 sn araligi ve saatlik 30 sinir', () => {
  const l = new core.ScoreLimiter();
  const k = fpOf(1);
  assert.equal(l.take(k, null, 0).ok, true);
  const gap = l.take(k, null, 5000);
  assert.equal(gap.ok, false);
  assert.equal(gap.retryMs, 5000);
  assert.equal(l.take(k, null, 10000).ok, true);
  // 30. basari t=290000 (toplam 30 kayit: 0..290000); 31. saatlik sinirda red
  for (let t = 20000; t <= 290000; t += 10000) {
    if (t > 10000) assert.equal(l.take(k, null, t).ok, true, 'basari beklenir t=' + t);
  }
  const hourly = l.take(k, null, 300000);
  assert.equal(hourly.ok, false);
  assert.ok(hourly.retryMs > 0);
  // Ilk kayit (t=0) bir saat sonra dusunce yeniden kabul
  assert.equal(l.take(k, null, 3600000).ok, true);
});

test('limiter: IP karmasi basina saatlik 60 sinir (anahtar sayisindan bagimsiz)', () => {
  const l = new core.ScoreLimiter();
  const ip = 'a'.repeat(64);
  for (let i = 1; i <= 60; i++) assert.equal(l.take(fpOf(i), ip, 0).ok, true, 'ip ' + i);
  const r = l.take(fpOf(61), ip, 0);
  assert.equal(r.ok, false);
  assert.ok(r.retryMs > 0);
  // Baska IP etkilenmez
  assert.equal(l.take(fpOf(62), 'b'.repeat(64), 0).ok, true);
});

test('limiter: reddedilen istek sayaci artirmaz; IP yoksa IP sinirina bakilmaz', () => {
  const l = new core.ScoreLimiter();
  const k = fpOf(1);
  assert.equal(l.take(k, null, 0).ok, true);
  assert.equal(l.take(k, null, 1000).ok, false);
  assert.equal(l.take(k, null, 1000).ok, false);
  // Red sayilmadigi icin 10 sn sonra hala tek kayit var: yalniz 1 basari (t=0) kayitli
  assert.equal(l.keys.get(k).hits.length, 1);
  assert.equal(l.ips.size, 0);
});

test('limiter: eski girdiler bellekten temizlenir', () => {
  const l = new core.ScoreLimiter();
  for (let i = 1; i <= 50; i++) l.take(fpOf(i), 'c'.repeat(64), 0);
  assert.equal(l.keys.size, 50);
  l.prune(3600001 + 60000);
  assert.equal(l.keys.size, 0);
  assert.equal(l.ips.size, 0);
});

// ---------- worker: uclar ve DO davranisi ----------

function makeWorld(opts = {}) {
  const storage = opts.storage || new Map();
  const ctx = {
    storage: {
      get: async (k) => storage.get(k),
      put: async (k, v) => {
        if (opts.failPut) throw new Error('disk');
        storage.set(k, v);
      },
    },
    blockConcurrencyWhile: (fn) => fn(),
  };
  const env = { ADMIN_PK: opts.adminPk === undefined ? null : opts.adminPk, BAN_SALT: 'test-salt' };
  if (env.ADMIN_PK === null) delete env.ADMIN_PK;
  const room = new worker.LobiRoom(ctx, env);
  env.LOBI = { idFromName: () => 'lobi', get: () => ({ fetch: (req) => room.fetch(req) }) };
  const base = 'https://lobi.example.workers.dev';
  const send = async (method, p, body, headers = {}) => {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) {
      init.body = typeof body === 'string' ? body : JSON.stringify(body);
      init.headers['content-type'] = 'application/json';
    }
    return worker.default.fetch(new Request(base + p, init), env);
  };
  return { storage, room, env, send };
}

test('POST /lobi/score: kabul, siralama ve kalici kayit', async () => {
  const w = makeWorld();
  const u = makeUser();
  const r = await w.send('POST', '/lobi/score', scoreBody(u, { score: 500, ts: Date.now() }));
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.rank, 1);
  assert.equal(j.best, 500);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  assert.equal(typeof w.storage.get('scores'), 'string');
  // Yeniden baslatma: ayni depolamadan yukleme
  const again = makeWorld({ storage: w.storage });
  const g = await (await again.send('GET', '/lobi/scores')).json();
  assert.equal(g.total, 1);
  assert.equal(g.items[0].score, 500);
});

test('GET /lobi/scores: herkese acik; fp verilince me doner; gecersiz fp 400', async () => {
  const w = makeWorld();
  const u = makeUser();
  await w.send('POST', '/lobi/score', scoreBody(u, { score: 300, ts: Date.now() }));
  const pub = await (await w.send('GET', '/lobi/scores')).json();
  assert.equal(pub.v, 1);
  assert.equal(pub.me, null);
  assert.equal(pub.items[0].name, 'Tester1');
  assert.equal(pub.items[0].fp8, u.fp.slice(0, 8));
  const mine = await (await w.send('GET', '/lobi/scores?fp=' + encodeURIComponent(u.publicKey))).json();
  assert.deepEqual(mine.me, { rank: 1, score: 300 });
  const bad = await w.send('GET', '/lobi/scores?fp=short');
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, 'format');
});

test('POST /lobi/score: tekrar (replay) 400 ve hiz siniri 429', async () => {
  const w = makeWorld();
  const u = makeUser();
  const body = scoreBody(u, { score: 100, ts: Date.now() });
  assert.equal((await w.send('POST', '/lobi/score', body)).status, 200);
  const replay = await w.send('POST', '/lobi/score', body);
  assert.equal(replay.status, 400);
  assert.equal((await replay.json()).code, 'replay');
  const rate = await w.send('POST', '/lobi/score', scoreBody(u, { score: 200, ts: Date.now() }));
  assert.equal(rate.status, 429);
  const rj = await rate.json();
  assert.equal(rj.code, 'rate');
  assert.ok(rj.retry >= 1);
});

test('POST /lobi/score: hatali govdeler dogru kodlarla reddedilir', async () => {
  const w = makeWorld();
  const u = makeUser();
  const good = scoreBody(u, { ts: Date.now() });
  const r1 = await w.send('POST', '/lobi/score', '{bozuk');
  assert.equal(r1.status, 400);
  assert.equal((await r1.json()).code, 'format');
  const r2 = await w.send('POST', '/lobi/score', { ...good, sig: good.sig.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) });
  assert.equal(r2.status, 403);
  assert.equal((await r2.json()).code, 'sig');
  const r3 = await w.send('POST', '/lobi/score', scoreBody(u, { ts: Date.now() - 60000 }));
  assert.equal(r3.status, 400);
  assert.equal((await r3.json()).code, 'ts');
  const r4 = await w.send('POST', '/lobi/score', scoreBody(u, { score: 10000000, ts: Date.now() }));
  assert.equal(r4.status, 400);
  assert.equal((await r4.json()).code, 'range');
  const r5 = await w.send('GET', '/lobi/score');
  assert.equal(r5.status, 405);
});

test('POST /lobi/score: 1024 bayti asan govde 413 (size) alir', async () => {
  const w = makeWorld();
  const u = makeUser();
  const big = { ...scoreBody(u, { ts: Date.now() }), pad: 'x'.repeat(2000) };
  const r = await w.send('POST', '/lobi/score', big);
  assert.equal(r.status, 413);
  assert.equal((await r.json()).code, 'size');
  assert.equal(w.storage.get('scores'), undefined);
});

test('Origin basligi olan istek 403 (mevcut kural)', async () => {
  const w = makeWorld();
  const u = makeUser();
  const r = await w.send('POST', '/lobi/score', scoreBody(u, { ts: Date.now() }), { Origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});

test('POST /lobi/score/delete: yonetici siler; yonetici degil ya da yonetim kapali reddedilir', async () => {
  const admin = makeUser();
  const w = makeWorld({ adminPk: admin.publicKey });
  const u = makeUser();
  await w.send('POST', '/lobi/score', scoreBody(u, { ts: Date.now() }));

  const nonAdmin = await w.send('POST', '/lobi/score/delete', deleteBody(u, u.fp, { ts: Date.now() }));
  assert.equal(nonAdmin.status, 403);
  assert.equal((await nonAdmin.json()).code, 'denied');

  const body = deleteBody(admin, u.fp, { ts: Date.now() });
  const ok = await w.send('POST', '/lobi/score/delete', body);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, removed: true });
  const pub = await (await w.send('GET', '/lobi/scores')).json();
  assert.equal(pub.total, 0);

  const again = await w.send('POST', '/lobi/score/delete', body);
  assert.equal(again.status, 400);
  assert.equal((await again.json()).code, 'replay');

  const closed = makeWorld({});
  const r = await closed.send('POST', '/lobi/score/delete', deleteBody(admin, u.fp, { ts: Date.now() }));
  assert.equal(r.status, 403);
  assert.equal((await r.json()).code, 'denied');
});

test('kalici yazma hatasi 500 (storage) doner; WebSocket/health/list yollari bozulmaz', async () => {
  const w = makeWorld({ failPut: true });
  const u = makeUser();
  const r = await w.send('POST', '/lobi/score', scoreBody(u, { ts: Date.now() }));
  assert.equal(r.status, 500);
  assert.equal((await r.json()).code, 'storage');

  const health = await w.send('GET', '/lobi/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });
  const list = await w.send('GET', '/lobi/list');
  assert.equal(list.status, 200);
  assert.deepEqual(await list.json(), { users: [] });
  const ws = await w.send('GET', '/lobi/ws');
  assert.equal(ws.status, 426);
});

test('bozuk kayitli skor verisi WebSocket yolunu bozmaz: bos tabloyla acilir', async () => {
  const storage = new Map([['scores', '{bozuk json']]);
  const w = makeWorld({ storage });
  const g = await (await w.send('GET', '/lobi/scores')).json();
  assert.equal(g.total, 0);
  assert.equal((await w.send('GET', '/lobi/health')).status, 200);
});

test('skor kodu console.* kullanmaz (kaynak taramasi)', () => {
  for (const f of ['score-core.js', 'worker.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'lobby-server', f), 'utf8');
    // Yalniz kod satirlari: mevcut '// Kural: console.log YOK' aciklamasi sayilmaz.
    const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.equal(/console\s*\./.test(code), false, f);
  }
});

test('wrangler.toml degismedi: yeni depolama anahtari, migration yok', () => {
  const toml = fs.readFileSync(path.join(__dirname, '..', 'lobby-server', 'wrangler.toml'), 'utf8');
  assert.equal((toml.match(/\[\[migrations\]\]/g) || []).length, 1);
  assert.ok(toml.includes('new_sqlite_classes = ["LobiRoom"]'));
});

test('BODY_MAX ve TABLE_MAX sabitleri spesifikasyonla uyusur', () => {
  assert.equal(core.BODY_MAX, 1024);
  assert.equal(core.TABLE_MAX, 5000);
  assert.equal(core.TOP_N, 50);
  assert.equal(core.MAX_SCORE_PER_SEC, 60);
  assert.equal(core.SCORE_BASE, 600);
  assert.equal(core.DUR_MIN, 5);
  assert.equal(core.DUR_MAX, 7200);
  assert.equal(core.SCORE_MAX, 10000000);
});
