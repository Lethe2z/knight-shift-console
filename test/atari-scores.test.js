'use strict';
// Calistir: node --test test/atari-scores.test.js
// atari-scores.js CJS; lobby-server/score-core.js ESM oldugu icin dinamik import ile yuklenir (imza dogrulamasi icin).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const identity = require('../src/main/chat/chat-identity');
const scores = require('../src/main/atari-scores');

let core;
let lobiCore;
test.before(async () => {
  core = await import(pathToFileURL(path.join(__dirname, '..', 'lobby-server', 'score-core.js')).href);
  lobiCore = await import(pathToFileURL(path.join(__dirname, '..', 'lobby-server', 'lobby-core.js')).href);
});

const DIR = 'C:/sahte/veri';
const FIXED = 1_750_000_000_000;
const RNG = () => Buffer.alloc(24, 7); // sabit nonce: 32 karakter base64url

// Bellek ici depolama (dosya yok). read(file, fallback) ve write(file, data) arayuzu.
function memStore(initial) {
  const s = {
    data: initial === undefined ? null : initial,
    reads: 0,
    read(file, fb) {
      s.reads += 1;
      return s.data === null ? fb : s.data;
    },
    write(file, d) {
      s.data = JSON.parse(JSON.stringify(d));
    },
  };
  return s;
}

function makeIdentity() {
  const u = identity.generateIdentity();
  const fp = identity.fingerprint(u.publicKey);
  return {
    loader: () => ({ ok: true, publicKey: u.publicKey, privateJwk: u.privateJwk, fp }),
    publicKey: u.publicKey,
    privateJwk: u.privateJwk,
    fp,
  };
}

// Sahte fetch: cagrilari kaydeder; yanit (status, body) ya da hata/asiri gecikme.
function fakeFetch(reply) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (typeof reply === 'function') return reply(url, init);
    return { ok: reply.status >= 200 && reply.status < 300, status: reply.status, json: async () => reply.body };
  };
  fn.calls = calls;
  return fn;
}

const OK_SUBMIT = { status: 200, body: { ok: true, rank: 1, best: 500 } };

function make(opts = {}) {
  const store = opts.store || memStore();
  const id = opts.id || makeIdentity();
  const f = opts.fetch || fakeFetch(opts.reply || OK_SUBMIT);
  const d = scores.createAtariData({
    dir: DIR,
    store,
    identityLoader: opts.identityLoader || id.loader,
    getLobiUrl: opts.url === undefined ? () => 'wss://lobi.example.workers.dev' : () => opts.url,
    getPresence: opts.presence === undefined ? () => 'friends' : () => opts.presence,
    fetchImpl: f,
    now: () => FIXED,
    rng: RNG,
    timeoutMs: opts.timeoutMs || 2000,
  });
  return { d, store, id, fetch: f };
}

// ---------- yerel veri ----------

test('varsayilan durum: rekor 0, riza yok, ad bos, ag yok', () => {
  const { d } = make({ url: '' });
  assert.deepEqual(d.get(), {
    ok: true,
    best: 0,
    consent: null,
    name: '',
    configured: false,
    networkAllowed: false,
  });
});

test('recordLocal: yeni rekor yazilir, daha dusuk skor rekoru degistirmez', () => {
  const store = memStore();
  const { d } = make({ store });
  assert.deepEqual(d.recordLocal(100), { ok: true, best: 100, isNewBest: true });
  assert.deepEqual(d.recordLocal(50), { ok: true, best: 100, isNewBest: false });
  assert.equal(store.data.best, 100);
  assert.equal(d.recordLocal(-1).error, 'input');
  assert.equal(d.recordLocal(core ? core.SCORE_MAX + 1 : 10000001).error, 'input');
  assert.equal(d.recordLocal('5').error, 'input');
});

test('yerel rekor riza ve ag durumundan bagimsiz guncellenir', async () => {
  const f = fakeFetch(OK_SUBMIT);
  const { d } = make({ fetch: f, url: '', presence: 'offline' });
  d.recordLocal(321);
  assert.equal(d.get().best, 321);
  assert.equal(f.calls.length, 0);
});

test('bozuk kayitli veri varsayilana duser', () => {
  const store = memStore({ v: 1, best: 'cok', consent: 'evet', name: 'a|b' });
  const { d } = make({ store });
  const g = d.get();
  assert.equal(g.best, 0);
  assert.equal(g.consent, null);
  assert.equal(g.name, '');
});

test('ayarlar kalici: yeniden olusturulunca riza, ad ve rekor geri gelir', () => {
  const store = memStore();
  const a = make({ store }).d;
  a.setConsent(true);
  a.setName('Tester1');
  a.recordLocal(777);
  const b = make({ store }).d;
  const g = b.get();
  assert.equal(g.consent, true);
  assert.equal(g.name, 'Tester1');
  assert.equal(g.best, 777);
});

test('setConsent yalniz true/false kabul eder; setName kural disini reddeder', () => {
  const { d } = make();
  assert.equal(d.setConsent('evet').ok, false);
  assert.equal(d.setConsent(null).ok, false);
  assert.deepEqual(d.setConsent(false), { ok: true, consent: false });
  assert.equal(d.setName('a').error, 'name');
  assert.equal(d.setName('a'.repeat(21)).error, 'name');
  assert.equal(d.setName('a|b').error, 'name');
  assert.equal(d.setName('a b').error, 'name');
  assert.deepEqual(d.setName('Deniz_1'), { ok: true, name: 'Deniz_1' });
  assert.deepEqual(d.setName(''), { ok: true, name: '' });
  assert.equal(d.get().name, '');
});

test('validName, lobi-core validName ile birebir ayni sonucu verir', async () => {
  const samples = [
    'ab', 'a', '', 'a'.repeat(20), 'a'.repeat(21), 'Deniz_1', 'çğşıöü', 'a b', 'a|b', 'a.b-c',
    'e\u0301x', 'é', '\u00e9x', '1234', 'ad!', '  ab', 'ab  ',
  ];
  for (const s of samples) {
    assert.equal(scores.validName(s), lobiCore.validName(s), JSON.stringify(s));
  }
});

// ---------- gonderim: ag kapilari ----------

async function assertNoNetwork(opts, reason) {
  const { d, fetch: f } = make(opts);
  d.recordLocal(900);
  const r = await d.submit({ score: 900, dur: 60 });
  assert.deepEqual(r, { ok: true, sent: false, reason }, 'neden: ' + reason);
  assert.equal(f.calls.length, 0, 'fetch cagrilmamali: ' + reason);
  assert.equal(d.get().best, 900, 'yerel rekor yine guncellenmeli');
}

test('riza yoksa (null) ag istegi yok: reason consent', async () => {
  await assertNoNetwork({ name: undefined }, 'consent');
});

test('riza reddedildiyse (false) ag istegi yok: reason consent', async () => {
  const { d, fetch: f } = make();
  d.setName('Tester1');
  d.setConsent(false);
  const r = await d.submit({ score: 100, dur: 60 });
  assert.deepEqual(r, { ok: true, sent: false, reason: 'consent' });
  assert.equal(f.calls.length, 0);
});

test('lobi adresi yoksa ag istegi yok: reason unconfigured', async () => {
  const { d, fetch: f } = make({ url: '' });
  d.setConsent(true);
  d.setName('Tester1');
  const r = await d.submit({ score: 100, dur: 60 });
  assert.deepEqual(r, { ok: true, sent: false, reason: 'unconfigured' });
  assert.equal(f.calls.length, 0);
});

test('cevrimdisi (offline) iken ag istegi yok: reason offline', async () => {
  const { d, fetch: f } = make({ presence: 'offline' });
  d.setConsent(true);
  d.setName('Tester1');
  const r = await d.submit({ score: 100, dur: 60 });
  assert.deepEqual(r, { ok: true, sent: false, reason: 'offline' });
  assert.equal(f.calls.length, 0);
});

test('ad bos ise ag istegi yok: reason name', async () => {
  const { d, fetch: f } = make();
  d.setConsent(true);
  const r = await d.submit({ score: 100, dur: 60 });
  assert.deepEqual(r, { ok: true, sent: false, reason: 'name' });
  assert.equal(f.calls.length, 0);
});

test('kimlik yuklenemezse ag istegi yok: reason noidentity', async () => {
  const { d, fetch: f } = make({ identityLoader: () => ({ ok: false, error: 'bozuk' }) });
  d.setConsent(true);
  d.setName('Tester1');
  const r = await d.submit({ score: 100, dur: 60 });
  assert.deepEqual(r, { ok: true, sent: false, reason: 'noidentity' });
  assert.equal(f.calls.length, 0);
});

test('presence friends/hidden/null iken gonderim yapilir', async () => {
  for (const p of ['friends', 'hidden', null]) {
    const { d, fetch: f } = make({ presence: p });
    d.setConsent(true);
    d.setName('Tester1');
    const r = await d.submit({ score: 100, dur: 60 });
    assert.equal(r.sent, true, 'presence=' + p);
    assert.equal(f.calls.length, 1);
  }
});

test('riza yokken ya da ag yasakken identity hic istenmez (dosya yazilmaz)', async () => {
  let loads = 0;
  const { d } = make({ identityLoader: () => { loads += 1; return { ok: false }; } });
  await d.submit({ score: 100, dur: 60 });
  assert.equal(loads, 0);
});

// ---------- gonderim: basarili govde ve imza ----------

test('basarili gonderim: govde lobi/score-core ile dogrulanir, ozel anahtar yok', async () => {
  const { d, fetch: f, id } = make();
  d.setConsent(true);
  d.setName('Tester1');
  const r = await d.submit({ score: 500, dur: 60 });
  assert.deepEqual(r, { ok: true, sent: true, rank: 1, best: 500 });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, 'https://lobi.example.workers.dev/lobi/score');
  assert.equal(f.calls[0].init.method, 'POST');
  const raw = f.calls[0].init.body;
  assert.equal(raw.includes(id.privateJwk.d), false, 'ozel anahtar govdede olmamali');
  const body = JSON.parse(raw);
  assert.deepEqual(Object.keys(body).sort(), ['dur', 'name', 'nonce', 'pk', 'score', 'sig', 't', 'ts']);
  assert.equal(body.t, 'score');
  assert.equal(body.pk, id.publicKey);
  assert.equal(body.nonce.length, 32);
  const v = await core.verifyScoreBody(body, { now: () => FIXED });
  assert.equal(v.ok, true, JSON.stringify(v));
  assert.equal(v.fp, id.fp);
  assert.equal(v.score, 500);
  assert.equal(v.dur, 60);
});

test('ws:// yalniz localhost icin http:// olarak kullanilir; diger ws adresleri reddedilir', async () => {
  const ok = make({ url: 'ws://localhost:8787' });
  ok.d.setConsent(true);
  ok.d.setName('Tester1');
  await ok.d.submit({ score: 10, dur: 60 });
  assert.equal(ok.fetch.calls[0].url, 'http://localhost:8787/lobi/score');

  const bad = make({ url: 'ws://evil.example' });
  bad.d.setConsent(true);
  bad.d.setName('Tester1');
  const r = await bad.d.submit({ score: 10, dur: 60 });
  assert.equal(r.reason, 'unconfigured');
  assert.equal(bad.fetch.calls.length, 0);
});

test('yolu, sorgusu ya da kimligi olan lobi adresi kabul edilmez', async () => {
  for (const url of ['wss://lobi.example.workers.dev/yol', 'wss://lobi.example.workers.dev/?x=1', 'wss://u:p@lobi.example.workers.dev', 'bozuk']) {
    const { d, fetch: f } = make({ url });
    d.setConsent(true);
    d.setName('Tester1');
    const r = await d.submit({ score: 10, dur: 60 });
    assert.equal(r.reason, 'unconfigured', url);
    assert.equal(f.calls.length, 0, url);
  }
});

test('sunucu hata cevabi {ok:false,error} olur; yerel rekor yine tutulur', async () => {
  const { d } = make({ reply: { status: 400, body: { ok: false, code: 'range' } } });
  d.setConsent(true);
  d.setName('Tester1');
  const r = await d.submit({ score: 999, dur: 60 });
  assert.deepEqual(r, { ok: false, error: 'range' });
  assert.equal(d.get().best, 999);
});

test('ag hatasi ve zaman asimi throw etmeden {ok:false} doner', async () => {
  const boom = make({ fetch: async () => { throw new Error('dns'); } });
  boom.d.setConsent(true);
  boom.d.setName('Tester1');
  assert.deepEqual(await boom.d.submit({ score: 10, dur: 60 }), { ok: false, error: 'network' });

  const slow = make({ timeoutMs: 20, fetch: () => new Promise(() => {}) });
  slow.d.setConsent(true);
  slow.d.setName('Tester1');
  assert.deepEqual(await slow.d.submit({ score: 10, dur: 60 }), { ok: false, error: 'timeout' });
});

test('gecersiz girdi (skor/sure) ag istegi yapmadan reddedilir', async () => {
  const { d, fetch: f } = make();
  d.setConsent(true);
  d.setName('Tester1');
  assert.deepEqual(await d.submit({ score: -5, dur: 60 }), { ok: false, error: 'input' });
  assert.deepEqual(await d.submit({ score: 10, dur: 4 }), { ok: false, error: 'input' });
  assert.deepEqual(await d.submit({ score: 10, dur: 7201 }), { ok: false, error: 'input' });
  assert.deepEqual(await d.submit(null), { ok: false, error: 'input' });
  assert.equal(f.calls.length, 0);
});

// ---------- liste ----------

const LIST_BODY = {
  v: 1,
  items: [
    { rank: 1, name: 'Ayse', fp8: 'abcdef01', score: 900, ts: 1 },
    { rank: 2, name: 'Tester1', fp8: '12345678', score: 500, ts: 2 },
  ],
  me: { rank: 2, score: 500 },
  total: 2,
};

test('liste: riza ve ag varsa uzaktan gelir; kimlik anahtari sorguya eklenir', async () => {
  const { d, fetch: f, id } = make({ reply: { status: 200, body: LIST_BODY } });
  d.setConsent(true);
  const r = await d.list();
  assert.equal(r.ok, true);
  assert.equal(r.source, 'remote');
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.me, { rank: 2, score: 500 });
  assert.equal(r.total, 2);
  assert.equal(f.calls[0].url, 'https://lobi.example.workers.dev/lobi/scores?fp=' + id.publicKey);
});

test('liste: riza yoksa fetch cagrilmaz, yerel "Sen" satiri doner', async () => {
  const { d, fetch: f } = make();
  d.recordLocal(250);
  const r = await d.list();
  assert.equal(r.source, 'local');
  assert.deepEqual(r.items, [{ rank: 1, name: 'Sen', fp8: '', score: 250, ts: null }]);
  assert.deepEqual(r.me, { rank: 1, score: 250 });
  assert.equal(r.total, 1);
  assert.equal(f.calls.length, 0);
});

test('liste: rekor 0 ise yerel liste bos', async () => {
  const { d } = make();
  const r = await d.list();
  assert.deepEqual(r, { ok: true, source: 'local', items: [], me: null, total: 0 });
});

test('liste: cevrimdisi iken uzak istek yok', async () => {
  const { d, fetch: f } = make({ presence: 'offline' });
  d.setConsent(true);
  d.recordLocal(10);
  const r = await d.list();
  assert.equal(r.source, 'local');
  assert.equal(f.calls.length, 0);
});

test('liste: uzak hata, zaman asimi ve bozuk yanit yerele duser', async () => {
  const err = make({ fetch: async () => { throw new Error('x'); } });
  err.d.setConsent(true);
  err.d.recordLocal(5);
  assert.equal((await err.d.list()).source, 'local');

  const http = make({ reply: { status: 500, body: { ok: false } } });
  http.d.setConsent(true);
  http.d.recordLocal(5);
  assert.equal((await http.d.list()).source, 'local');

  const bad = make({ reply: { status: 200, body: { v: 1, items: [{ rank: 'bir' }] } } });
  bad.d.setConsent(true);
  bad.d.recordLocal(5);
  assert.equal((await bad.d.list()).source, 'local');

  const slow = make({ timeoutMs: 20, fetch: () => new Promise(() => {}) });
  slow.d.setConsent(true);
  slow.d.recordLocal(5);
  assert.equal((await slow.d.list()).source, 'local');
});

test('liste: kimlik yoksa fp sorgusuz istek', async () => {
  const { d, fetch: f } = make({
    reply: { status: 200, body: LIST_BODY },
    identityLoader: () => ({ ok: false }),
  });
  d.setConsent(true);
  const r = await d.list();
  assert.equal(r.source, 'remote');
  assert.equal(f.calls[0].url, 'https://lobi.example.workers.dev/lobi/scores');
});

test('parseList: gecersiz me ve alanlar null doner', () => {
  assert.equal(scores.parseList({ items: [], me: { rank: 0, score: 1 } }), null);
  assert.equal(scores.parseList(null), null);
  assert.deepEqual(scores.parseList({ items: [] }), { items: [], me: null, total: 0 });
});

test('toHttpBase: wss->https, ws->http (yalniz localhost), yol/sorgu/kimlik reddi', () => {
  assert.equal(scores.toHttpBase('wss://lobi.example.workers.dev'), 'https://lobi.example.workers.dev');
  assert.equal(scores.toHttpBase('wss://lobi.example.workers.dev/'), 'https://lobi.example.workers.dev');
  assert.equal(scores.toHttpBase('https://lobi.example.workers.dev'), 'https://lobi.example.workers.dev');
  assert.equal(scores.toHttpBase('ws://localhost:8787'), 'http://localhost:8787');
  assert.equal(scores.toHttpBase('http://localhost:8787'), 'http://localhost:8787');
  assert.equal(scores.toHttpBase('ws://lobi.example.workers.dev'), null);
  assert.equal(scores.toHttpBase('http://lobi.example.workers.dev'), null);
  assert.equal(scores.toHttpBase('wss://lobi.example.workers.dev/yol'), null);
  assert.equal(scores.toHttpBase(''), null);
  assert.equal(scores.toHttpBase(undefined), null);
});

test('dir bos verilirse kurucu hata verir', () => {
  assert.throws(() => scores.createAtariData({ dir: '' }), TypeError);
});
