'use strict';
// Çalıştır: node --test test/auth.test.js  (gerçek CLI'a hiç spawn yapılmaz; tüm çalıştırıcılar sahtedir)
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const U = require('../src/shared/auth-utils');
const M = require('../src/main/auth-main');

const ok = (stdout, extra) => ({ code: 0, stdout, stderr: '', missing: false, timedOut: false, ...(extra || {}) });

test('a) commandFor: whitelist ve argüman dizileri tam', () => {
  assert.deepEqual(U.commandFor('claude', 'status'), { bin: 'claude', args: ['auth', 'status', '--json'] });
  assert.deepEqual(U.commandFor('claude', 'login'), { bin: 'claude', args: ['auth', 'login'] });
  assert.deepEqual(U.commandFor('claude', 'logout'), { bin: 'claude', args: ['auth', 'logout'] });
  assert.deepEqual(U.commandFor('gpt', 'status'), { bin: 'codex', args: ['login', 'status'] });
  assert.deepEqual(U.commandFor('gpt', 'login'), { bin: 'codex', args: ['login'] });
  assert.deepEqual(U.commandFor('gpt', 'logout'), { bin: 'codex', args: ['logout'] });
  assert.equal(U.commandFor('gemini', 'status'), null);
  assert.deepEqual(U.commandFor('gemini', 'login'), { bin: 'agy', args: ['login'] });
  assert.deepEqual(U.commandFor('gemini', 'logout'), { bin: 'agy', args: ['logout'] });
  assert.equal(U.commandFor('claude', 'rm -rf'), null);
  assert.equal(U.commandFor('bilinmeyen', 'status'), null);
  assert.equal(U.commandFor('claude', undefined), null);
  assert.equal(U.commandFor('__proto__', 'status'), null);
});

test('b) parseStatus claude: giriş, çıkış, bozuk JSON, eksik CLI', () => {
  assert.deepEqual(
    U.parseStatus('claude', { code: 0, stdout: '{"loggedIn":true,"email":"ornek@example.com","authMethod":"claude.ai"}' }),
    { state: 'in', email: 'ornek@example.com', method: 'claude.ai' },
  );
  assert.deepEqual(U.parseStatus('claude', { code: 0, stdout: '{"loggedIn":false}' }), { state: 'out', email: null, method: null });
  assert.equal(U.parseStatus('claude', { code: 0, stdout: '{bozuk' }).state, 'unknown');
  assert.equal(U.parseStatus('claude', { code: 0, stdout: '[1,2]' }).state, 'unknown');
  assert.equal(U.parseStatus('claude', { missing: true }).state, 'missing');
});

test('b2) parseStatus claude: token benzeri alanlar sonuca girmez', () => {
  const r = U.parseStatus('claude', { code: 0, stdout: '{"loggedIn":true,"email":"a@b.co","token":"sk-SECRET123","apiKey":"x"}' });
  assert.deepEqual(Object.keys(r).sort(), ['email', 'method', 'state']);
  assert.ok(!JSON.stringify(r).includes('SECRET123'));
});

test('c) parseStatus gpt: üç metin, boş, tanınmayan çıktı', () => {
  assert.deepEqual(U.parseStatus('gpt', { code: 0, stdout: 'Logged in using ChatGPT' }),
    { state: 'in', email: null, method: 'chatgpt' });
  assert.deepEqual(U.parseStatus('gpt', { code: 0, stdout: 'Logged in using an API key' }),
    { state: 'in', email: null, method: 'apikey' });
  assert.deepEqual(U.parseStatus('gpt', { code: 1, stdout: '', stderr: 'NOT LOGGED IN' }),
    { state: 'out', email: null, method: null });
  assert.equal(U.parseStatus('gpt', { code: 0, stdout: '' }).state, 'unknown');
  assert.equal(U.parseStatus('gpt', { code: 2, stdout: 'garip hata' }).state, 'unknown');
  assert.equal(U.parseStatus('gpt', { missing: true }).state, 'missing');
});

test('d) parseStatus gemini: her zaman unknown; eksikse missing', () => {
  assert.equal(U.parseStatus('gemini', {}).state, 'unknown');
  assert.equal(U.parseStatus('gemini', { code: 0, stdout: 'herhangi' }).state, 'unknown');
  assert.equal(U.parseStatus('gemini', { missing: true }).state, 'missing');
});

test('e) maskEmail: normal, tek harf, geçersiz, aynı domain', () => {
  assert.equal(U.maskEmail('ornek@example.com'), 'o***@example.com');
  assert.equal(U.maskEmail('k@gmail.com'), '*@gmail.com');
  assert.equal(U.maskEmail('yok-bu-mail'), '');
  assert.equal(U.maskEmail('@gmail.com'), '');
  assert.equal(U.maskEmail('abc@'), '');
  assert.equal(U.maskEmail(''), '');
  assert.equal(U.maskEmail(null), '');
  assert.equal(U.maskEmail(42), '');
  assert.ok(U.maskEmail('ali@x.org').endsWith('@x.org'));
});

test('f) viewOf: rozet metinleri, maskeli e-posta, primary, canLogout', () => {
  assert.equal(U.viewOf('claude', { state: 'in' }).badge, 'giriş yapıldı');
  assert.equal(U.viewOf('claude', { state: 'out' }).badge, 'giriş yok');
  assert.equal(U.viewOf('claude', { state: 'missing' }).badge, 'CLI kurulu değil');
  assert.equal(U.viewOf('claude', { state: 'unknown' }).badge, 'bilinmiyor');

  const v = U.viewOf('claude', { state: 'in', email: 'ornek@example.com', method: 'claude.ai' });
  assert.equal(v.email, 'o***@example.com');
  assert.equal(U.viewOf('claude', { state: 'in', email: 'ornek@example.com' }, { showEmail: true }).email, 'ornek@example.com');

  assert.equal(U.viewOf('claude', { state: 'out' }).primary, true);
  assert.equal(U.viewOf('claude', { state: 'in' }).primary, false);
  assert.equal(U.viewOf('claude', { state: 'unknown' }).primary, false);

  assert.equal(U.viewOf('claude', { state: 'in' }).canLogout, true);
  assert.equal(U.viewOf('claude', { state: 'out' }).canLogout, false);
  assert.equal(U.viewOf('gemini', { state: 'unknown' }).canLogout, true);
  assert.equal(U.viewOf('gpt', { state: 'unknown' }).canLogout, false);

  assert.equal(U.viewOf('gpt', { state: 'missing' }).canLogin, false);
  assert.equal(U.viewOf('gpt', { state: 'out' }).canLogin, true);
});

test('g) logoutConfirmText hesap adını içerir', () => {
  const t = U.logoutConfirmText('Claude', 'o***@example.com');
  assert.ok(t.includes('Claude'));
  assert.ok(t.includes('o***@example.com'));
  assert.ok(t.includes('çıkış yapılsın mı?'));
});

test('h) runnableInstall yalnızca gpt için döner', () => {
  assert.deepEqual(U.runnableInstall('gpt'), { bin: 'npm', args: ['install', '-g', '@openai/codex'] });
  assert.equal(U.runnableInstall('claude'), null);
  assert.equal(U.runnableInstall('gemini'), null);
  assert.equal(U.runnableInstall('xyz'), null);
});

test('i) helperPlan', () => {
  const all = { claude: true, gemini: true, gpt: true };
  const st = { claude: 'in', gemini: 'unknown', gpt: 'in' };
  assert.deepEqual(U.helperPlan({ detect: all, status: st, dismissed: false }),
    { show: false, missing: [], needLogin: [] });
  const r = U.helperPlan({ detect: { claude: true, gemini: false, gpt: true }, status: st, dismissed: false });
  assert.equal(r.show, true);
  assert.deepEqual(r.missing, ['gemini']);
  assert.equal(U.helperPlan({ detect: { claude: false, gemini: false, gpt: false }, status: {}, dismissed: true }).show, false);
  const o = U.helperPlan({ detect: all, status: { claude: 'out', gemini: 'unknown', gpt: 'in' }, dismissed: false });
  assert.equal(o.show, true);
  assert.deepEqual(o.needLogin, ['claude']);
  assert.deepEqual(o.missing, []);
});

test('j) fakeFromEnv: yalnızca geçerli çiftler', () => {
  assert.deepEqual(U.fakeFromEnv('claude=in,gemini=unknown,gpt=out'),
    { claude: 'in', gemini: 'unknown', gpt: 'out' });
  assert.deepEqual(U.fakeFromEnv('claude=super,xyz=in,gpt=missing, bos ,=out'), { gpt: 'missing' });
  assert.deepEqual(U.fakeFromEnv(undefined), {});
  assert.deepEqual(U.fakeFromEnv(''), {});
});

// Sahte çalıştırıcı: çağrıları kaydeder, sırayla yanıt verir. Gerçek hiçbir şey çalışmaz.
function mockRunner(responses) {
  const calls = [];
  const queue = responses.slice();
  const run = async (bin, args, opts) => {
    calls.push({ bin, args: args.slice(), opts });
    const next = queue.length ? queue.shift() : ok('{"loggedIn":false}');
    return typeof next === 'function' ? next() : next;
  };
  return { run, calls };
}

test('k) statusAll: mock runner ile görünüm dizisi (gemini spawn yapmaz)', async () => {
  const { run, calls } = mockRunner([
    ok('{"loggedIn":true,"email":"ornek@example.com","authMethod":"claude.ai"}'),
    ok('Logged in using ChatGPT'),
  ]);
  const auth = M.createAuth({ run, isInstalled: () => true });
  const views = await auth.statusAll();
  assert.deepEqual(views.map((v) => v.id), ['claude', 'gemini', 'gpt']);
  assert.equal(views[0].state, 'in');
  assert.equal(views[0].email, 'o***@example.com');
  assert.equal(views[1].state, 'unknown');
  assert.equal(views[2].state, 'in');
  assert.deepEqual(calls.map((c) => c.bin), ['claude', 'codex']);
});

test('l) login: runner doğru argümanlarla çağrılır, sonra durum yeniden sorulur', async () => {
  const { run, calls } = mockRunner([
    ok(''), // login çıktısı
    ok('{"loggedIn":true,"email":"ornek@example.com"}'), // tekrar status
  ]);
  const auth = M.createAuth({ run });
  const r = await auth.login('claude');
  assert.equal(r.ok, true);
  assert.equal(calls[0].bin, 'claude');
  assert.deepEqual(calls[0].args, ['auth', 'login']);
  assert.deepEqual(calls[1].args, ['auth', 'status', '--json']);
  assert.equal(r.view.state, 'in');
});

test('m) logout: onaysız runner HİÇ çağrılmaz', async () => {
  const { run, calls } = mockRunner([]);
  const auth = M.createAuth({ run });
  assert.deepEqual(await auth.logout('claude'), { ok: false, error: 'onay-gerekli' });
  assert.deepEqual(await auth.logout('claude', {}), { ok: false, error: 'onay-gerekli' });
  assert.deepEqual(await auth.logout('claude', { confirmed: 'evet' }), { ok: false, error: 'onay-gerekli' });
  assert.equal(calls.length, 0);
});

test('m2) logout onaylı: doğru argümanlar', async () => {
  const { run, calls } = mockRunner([ok(''), ok('{"loggedIn":false}')]);
  const auth = M.createAuth({ run });
  const r = await auth.logout('claude', { confirmed: true });
  assert.equal(r.ok, true);
  assert.deepEqual(calls[0].args, ['auth', 'logout']);
  assert.equal(r.view.state, 'out');
});

test('n) mesgul bayrağı: aynı sağlayıcıda eşzamanlı login engellenir', async () => {
  let release;
  const gate = new Promise((res) => { release = res; });
  const { run, calls } = mockRunner([() => gate.then(() => ok('')), ok('{"loggedIn":false}')]);
  const auth = M.createAuth({ run });
  const first = auth.login('claude');
  const second = await auth.login('claude');
  assert.deepEqual(second, { ok: false, error: 'mesgul' });
  release();
  const firstRes = await first;
  assert.equal(firstRes.ok, true);
  assert.equal(calls.filter((c) => c.args[0] === 'auth' && c.args[1] === 'login').length, 1);
});

test('o) bilinmeyen sağlayıcı ve gemini login/logout desteği', async () => {
  const { run, calls } = mockRunner([ok(''), ok('')]);
  const auth = M.createAuth({ run });
  assert.equal((await auth.login('xyz')).ok, false);
  assert.equal(calls.length, 0);
  assert.equal(await auth.installRun('claude').then((r) => r.ok), false);
  assert.equal(calls.length, 0);
});

test('p) openOfficial yalnızca https resmi sayfasını açar', async () => {
  const opened = [];
  const auth = M.createAuth({ run: mockRunner([]).run, openExternal: async (u) => { opened.push(u); } });
  assert.equal((await auth.openOfficial('gpt')).ok, true);
  assert.deepEqual(opened, ['https://github.com/openai/codex']);
  assert.equal((await auth.openOfficial('yok')).ok, false);
  assert.equal(opened.length, 1);
});

test('q) installRun yalnızca gpt npm komutu: doğru argümanlar', async () => {
  const { run, calls } = mockRunner([ok('')]);
  const auth = M.createAuth({ run });
  const r = await auth.installRun('gpt');
  assert.equal(r.ok, true);
  assert.equal(calls[0].bin, 'npm');
  assert.deepEqual(calls[0].args, ['install', '-g', '@openai/codex']);
});

test('r) hata sonucu çıktı metnini ve gizli değerleri taşımaz', async () => {
  const { run } = mockRunner([
    { code: 1, stdout: 'SECRET-OUT-1', stderr: 'token=SECRET-ERR-2', missing: false, timedOut: false },
    ok('{"loggedIn":false}'),
  ]);
  const auth = M.createAuth({ run });
  const r = await auth.login('claude');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'hata');
  assert.ok(!JSON.stringify(r).includes('SECRET'));
});

// Sahte spawn: gerçek süreç yerine EventEmitter döner.
function fakeSpawn(behaviour) {
  const calls = [];
  const spawn = (bin, args, opts) => {
    calls.push({ bin, args, opts });
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.killed = false;
    child.kill = () => { child.killed = true; };
    behaviour(child, bin, args);
    return child;
  };
  return { spawn, calls };
}

test('s) makeSpawnRunner: normal çıktı toplanır, shell kapalı', async () => {
  const { spawn, calls } = fakeSpawn((child) => {
    setImmediate(() => {
      child.stdout.emit('data', '{"loggedIn":');
      child.stdout.emit('data', 'true}');
      child.emit('close', 0);
    });
  });
  const run = M.makeSpawnRunner(spawn);
  const r = await run('claude', ['auth', 'status', '--json'], { timeoutMs: 1000 });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, '{"loggedIn":true}');
  assert.equal(r.missing, false);
  assert.equal(r.timedOut, false);
  assert.equal(calls[0].opts.shell, false);
  assert.equal(calls[0].opts.windowsHide, true);
});

test('s2) makeSpawnRunner: ENOENT => missing', async () => {
  const { spawn } = fakeSpawn((child) => {
    setImmediate(() => {
      const e = new Error('yok');
      e.code = 'ENOENT';
      child.emit('error', e);
    });
  });
  const r = await M.makeSpawnRunner(spawn)('codex', ['login', 'status'], { timeoutMs: 1000 });
  assert.equal(r.missing, true);
});

test('s3) makeSpawnRunner: senkron ENOENT => missing', async () => {
  const spawn = () => { const e = new Error('yok'); e.code = 'ENOENT'; throw e; };
  const r = await M.makeSpawnRunner(spawn)('agy', ['login'], { timeoutMs: 1000 });
  assert.equal(r.missing, true);
});

test('s4) makeSpawnRunner: zaman aşımı => timedOut ve süreç öldürülür', async () => {
  const { spawn } = fakeSpawn((child) => { child.kill = () => { child.killed = true; }; });
  const started = [];
  const wrapped = (bin, args, opts) => { const c = spawn(bin, args, opts); started.push(c); return c; };
  const r = await M.makeSpawnRunner(wrapped)('claude', ['auth', 'login'], { timeoutMs: 20 });
  assert.equal(r.timedOut, true);
  assert.equal(started[0].killed, true);
});

test('s5) makeSpawnRunner: çıktı metni hata sonucuna sızmaz (createAuth üzerinden)', async () => {
  const { spawn } = fakeSpawn((child) => {
    setImmediate(() => {
      child.stderr.emit('data', 'sk-GIZLI-ANAHTAR');
      child.emit('close', 3);
    });
  });
  const auth = M.createAuth({ run: M.makeSpawnRunner(spawn) });
  const r = await auth.logout('gpt', { confirmed: true });
  assert.equal(r.ok, false);
  assert.ok(!JSON.stringify(r).includes('GIZLI'));
});

test('t) gemini: başarılı giriş/çıkış sonucu hatırlanır (durum komutu yok)', async () => {
  const auth = M.createAuth({ run: async () => ({ code: 0, stdout: '', stderr: '' }), selfFile: null });
  assert.equal((await auth.status('gemini')).state, 'unknown');
  const l = await auth.login('gemini');
  assert.equal(l.ok, true);
  assert.equal(l.view.state, 'in');
  assert.match(l.view.badge, /giriş yapıldı/);
  assert.equal((await auth.statusAll()).find((v) => v.id === 'gemini').state, 'in');
  const o = await auth.logout('gemini', { confirmed: true });
  assert.equal(o.view.state, 'out');
});

test('u) gemini: başarısız giriş durumu değiştirmez', async () => {
  const auth = M.createAuth({ run: async () => ({ code: 1, stdout: '', stderr: '' }), selfFile: null });
  const l = await auth.login('gemini');
  assert.equal(l.ok, false);
  assert.equal(l.view.state, 'unknown');
});
