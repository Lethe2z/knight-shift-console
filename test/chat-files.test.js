'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WebSocket } = require('ws');
const { createChatServer } = require('../src/main/chat/chat-server');
const { FILE_LIMITS, cleanFileName, createFileStore, uploadFile, downloadFile, saveDownload } = require('../src/main/chat/chat-files');

const PASSWORD = 'test-sifre-0123456789';

async function room(t, ...names) {
  const server = createChatServer({ password: PASSWORD, host: '127.0.0.1', port: 0 });
  const url = `ws://127.0.0.1:${(await server.start()).port}`;
  const people = [];
  for (const name of names) {
    const ws = new WebSocket(url);
    const person = { ws, files: [], key: null };
    await new Promise((resolve) => ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.t === 'hello') ws.send(JSON.stringify({ t: 'auth', name, password: PASSWORD }));
      if (m.t === 'welcome') { person.key = m.key; person.limits = m.limits; resolve(); }
      if (m.t === 'file') { person.files.push(m); if (person.onFile) person.onFile(m); }
    }));
    people.push(person);
  }
  t.after(async () => { people.forEach((p) => p.ws.terminate()); await server.stop(); });
  return { url, people };
}
const nextFile = (person) => new Promise((resolve) => { person.onFile = resolve; });

test('odaya gönderilen dosyayı herkes aynen indirir', async (t) => {
  const { url, people: [ali, can] } = await room(t, 'Ali', 'Can');
  assert.equal(can.limits.file, FILE_LIMITS.FILE);
  const data = Buffer.from([0, 1, 2, 255, 254]), seen = nextFile(can);
  await uploadFile(fetch, url, ali.key, { name: '../../çizim.png', data });
  const m = await seen;
  assert.deepEqual([m.name, m.size, m.from, m.to], ['çizim.png', 5, 'Ali', undefined]);
  assert.deepEqual(await downloadFile(fetch, url, can.key, m), data);
});

test('özel dosyayı yalnız iki taraf görür ve indirir', async (t) => {
  const { url, people: [ali, can, ece] } = await room(t, 'Ali', 'Can', 'Ece');
  const seen = nextFile(can);
  await uploadFile(fetch, url, ali.key, { name: 'a.txt', data: Buffer.from('gizli'), to: 'Can' });
  const m = await seen;
  assert.equal(String(await downloadFile(fetch, url, ali.key, m)), 'gizli');
  await assert.rejects(downloadFile(fetch, url, ece.key, m), /artık yok/);
  assert.equal(ece.files.length, 0);
});

test('anahtarsız, tarayıcıdan gelen ve çok büyük istek reddedilir', async (t) => {
  const { url, people: [ali] } = await room(t, 'Ali');
  const http = url.replace('ws', 'http');
  const post = (headers) => fetch(http + '/file', { method: 'POST', body: 'x', headers }).then((r) => r.status);
  assert.equal(await post({}), 401);
  assert.equal(await post({ 'x-dc-key': 'yanlis' }), 401);
  assert.equal(await post({ 'x-dc-key': ali.key, origin: 'https://ornek.test' }), 401);
  assert.equal((await fetch(http + '/')).status, 426);
  await assert.rejects(uploadFile(fetch, url, ali.key, { name: 'b', data: Buffer.alloc(FILE_LIMITS.FILE + 1) }));
});

test('yer dolunca en eski dosya silinir', async () => {
  const ali = { key: 'k', name: 'Ali' }, ids = [];
  const store = createFileStore({ now: () => 1, findMember: () => ali, findByName: () => null, announce: (f) => ids.push(f.id), limits: { ...FILE_LIMITS, TOTAL: 10 } });
  const server = require('http').createServer(store.handle);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `ws://127.0.0.1:${server.address().port}`;
  for (const s of ['111111', '222222']) await uploadFile(fetch, url, 'k', { name: s, data: Buffer.from(s) });
  await assert.rejects(downloadFile(fetch, url, 'k', { id: ids[0], size: 6 }));
  assert.equal(String(await downloadFile(fetch, url, 'k', { id: ids[1], size: 6 })), '222222');
  server.close(); server.closeAllConnections();
});

test('dosya adı temizlenir, kayıt var olanın üstüne yazmaz', () => {
  assert.equal(cleanFileName('C:\\x\\..\\a<b>.png'), 'a_b_.png');
  assert.equal(cleanFileName('fatura\u202Egnp.exe'), 'faturagnp.exe');
  assert.equal(cleanFileName('con.txt'), '_con.txt');
  assert.equal(cleanFileName('..'), 'dosya');
  assert.ok(cleanFileName('x'.repeat(500) + '.png').length <= 100);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-dosya-'));
  assert.equal(path.basename(saveDownload(dir, 'a.txt', Buffer.from('1'))), 'a.txt');
  assert.equal(path.basename(saveDownload(dir, 'a.txt', Buffer.from('2'))), 'a (2).txt');
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), '1');
  fs.rmSync(dir, { recursive: true });
});
