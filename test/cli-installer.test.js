'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createCliInstaller, SOURCES, NAMES } = require('../src/main/cli-installer');

const DATA = Buffer.alloc(300000, 'k');
const sha256 = crypto.createHash('sha256').update(DATA).digest('hex');
let server, base, dir;

test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-cli-'));
  server = http.createServer((req, res) => {
    if (req.url !== '/slow') { res.writeHead(200, { 'content-length': DATA.length }); res.end(DATA); return; }
    res.writeHead(200, { 'content-length': DATA.length });
    res.write(DATA.subarray(0, 100000));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

function setup(name, source, over) {
  const phases = [];
  const target = path.join(dir, name, 'tool.exe');
  const installer = createCliInstaller({
    fetch,
    send: (states) => { const p = states.gpt && states.gpt.phase; if (p !== phases.at(-1)) phases.push(p); },
    onInstalled: async () => {},
    dir: path.join(dir, name, 'downloads'),
    targets: { gpt: target },
    sources: { gpt: { file: 'tool.bin', find: async () => ({ url: base + '/ok', algorithm: 'sha256', digest: sha256, ...source }), install: async (file) => fs.copyFileSync(file, target), ...over } },
  });
  return { installer, phases, target, file: path.join(dir, name, 'downloads', 'gpt', 'tool.bin') };
}

test('indir -> hazır -> kur -> bitti; geçici dosya silinir', async () => {
  const { installer, phases, target, file } = setup('ok');
  await installer.install('gpt');
  assert.deepEqual(installer.states(), {}, 'inmeden kurulum başlamaz');
  await installer.download('gpt');
  assert.deepEqual(installer.states().gpt, { phase: 'ready' });
  assert.equal(fs.existsSync(target), false, 'kullanıcı Kur demeden kurulmaz');
  await installer.install('gpt');
  assert.deepEqual(phases, ['downloading', 'ready', 'installing', 'done']);
  assert.deepEqual(fs.readFileSync(target), DATA);
  assert.equal(fs.existsSync(file), false);
});

test('özeti tutmayan dosya silinir ve kurulamaz', async () => {
  const { installer, file } = setup('bad', { digest: '0'.repeat(64) });
  await installer.download('gpt');
  assert.equal(installer.states().gpt.phase, 'error');
  assert.equal(fs.existsSync(file), false);
  await installer.install('gpt');
  assert.equal(installer.states().gpt.phase, 'error');
});

test('indirme iptal edilince iz kalmaz', async () => {
  const { installer, file } = setup('cancel', { url: '' });
  const slow = setup('cancel2', { url: base + '/slow' });
  const running = slow.installer.download('gpt');
  while (!(slow.installer.states().gpt.percent > 0)) await new Promise((r) => setTimeout(r, 5));
  slow.installer.dismiss('gpt');
  await running;
  assert.deepEqual(slow.installer.states(), {});
  assert.equal(fs.existsSync(slow.file), false);
  assert.equal(fs.existsSync(file), false);
  await installer.download('__proto__');
  assert.deepEqual(installer.states(), {});
});

test('kurulumdan sonra program yoksa hata görünür', async () => {
  const { installer } = setup('none', {}, { install: async () => {} });
  await installer.download('gpt');
  await installer.install('gpt');
  assert.equal(installer.states().gpt.phase, 'error');
});

test('kaynaklar: resmî olmayan adres ve bozuk özet reddedilir', async () => {
  const get = (body) => async () => ({ json: async () => body, text: async () => '1.2.3' });
  const agy = 'https://storage.googleapis.com/antigravity-public/x/cli.exe';
  assert.equal((await SOURCES.gemini.find(get({ url: agy, sha512: 'A'.repeat(128) }))).digest, 'a'.repeat(128));
  await assert.rejects(SOURCES.gemini.find(get({ url: 'https://example.com/cli.exe', sha512: 'a'.repeat(128) })));
  await assert.rejects(SOURCES.gemini.find(get({ url: agy, sha512: 'kısa' })));
  await assert.rejects(SOURCES.claude.find(get({ platforms: { [NAMES.claude]: { checksum: '' } } })));
});
