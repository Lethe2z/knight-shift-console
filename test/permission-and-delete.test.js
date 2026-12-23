'use strict';
// Yetki bildirimi (sabit kurallar, token harcamaz) ve dosya penceresinden silme.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('../src/shared/agent-notice-utils');
const SP = require('../src/main/agents/claude-parser');
const { createAgentNotes } = require('../src/main/agent-notice-main');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const need = (o) => U.permNeed({ provider: 'claude', perm: 'default', cwd: 'C:\\is', reply: '', denials: [], ...o });

test('Claude: reddedilen araçlar yapısal olarak okunur; en dar yeterli izin istenir', () => {
  const ev = SP.parseClaudeLine(JSON.stringify({ type: 'result', result: 'x', permission_denials: [{ tool_name: 'Write', tool_use_id: 't', tool_input: { file_path: 'C:\\is\\a.txt', content: 'uzun' } }, null, { tool_name: 5 }] })).find((e) => e.type === 'result');
  assert.deepEqual(ev.denials, [{ name: 'Write', input: 'C:\\is\\a.txt' }]);
  assert.deepEqual(need({ denials: ev.denials }), { level: 'edits', what: ['Dosya yazma: a.txt'] });
  assert.equal(need({ denials: [{ name: 'Write', input: 'D:\\baska\\a.txt' }] }).level, 'full'); // klasör dışı
  assert.equal(need({ denials: [{ name: 'Write', input: 'C:/is/../b.txt' }] }).level, 'full');
  assert.equal(need({ perm: 'edits', denials: ev.denials }).level, 'full'); // dar izin yetmemiş
  assert.deepEqual(need({ denials: [{ name: 'Bash', input: 'npm test' }] }), { level: 'full', what: ['Komut: npm test'] });
});

test('kart çıkmaz: tam yetki, plan modu, soru aracı', () => {
  const d = [{ name: 'Bash', input: 'x' }];
  assert.equal(need({ perm: 'full', denials: d }), null);
  assert.equal(need({ plan: true, denials: d }), null);
  assert.equal(need({ denials: [{ name: 'AskUserQuestion', input: '{}' }, { name: 'ExitPlanMode', input: '' }] }), null);
});

test('metinden tanıma: "yetkim yetmiyor" gibi cümleler; çözülmüş ya da ilgisiz söz sayılmaz', () => {
  for (const r of ['Dosyayı yazmak için yetkim yetmiyor, yapamıyorum.', 'Bu klasöre yazma iznim yok.', 'İzin verilmediği için kaydedemedim.', "I don't have permission to write this file.", 'The sandbox is read-only, so nothing was saved.', 'Salt okunur çalıştığım için dosyayı oluşturamadım.', 'Yazmam için izin verir misin?']) {
    assert.equal((need({ provider: 'gemini', reply: 'Baktım.\n' + r }) || {}).level, 'edits', r);
  }
  assert.equal(need({ provider: 'gemini', reply: 'Komutu çalıştırmak için yetkim yok.' }).level, 'full');
  assert.equal(need({ provider: 'gpt', perm: 'readonly', reply: 'Dosyayı yazma iznim yok.' }).level, 'default');
  assert.equal(need({ provider: 'gpt', reply: 'Dosyayı yazma iznim yok.' }).level, 'full');
  for (const r of ['"Permission denied" hatasını düzelttim.', 'İzin ekranını ekledim, testler geçti.', '```\npermission denied\n```\nBitti.', 'Hangi rengi seçeyim?', 'Planı onaylarsan başlarım.', 'Yetkili kullanıcılar listesi hazır.']) assert.equal(need({ reply: r }), null, r);
});

const setup = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-yetki-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const is = path.join(dir, 'is'); fs.mkdirSync(is);
  const cop = [];
  const shell = { trashItem: async (p) => { if (p.includes('kilitli')) throw new Error('açık'); cop.push(path.basename(p)); fs.rmSync(p); } };
  return { dir, is, cop, an: createAgentNotes({ dir, send() {}, shell, home: path.join(dir, 'ev') }) };
};
const turn = { slot: 'left', sid: 's1', provider: 'claude', perm: 'default', title: 'x' };

test('yetki kartı: kayıtta kalır, cevap yazılır, yeni mesaj gidince okundu sayılır', async (t) => {
  const { is, an, dir } = setup(t);
  const run = an.begin({ ...turn, cwd: is });
  run.denied([{ name: 'Bash', input: 'npm i' }]); run.denied(undefined);
  const n = await run.finish({ code: 0, reply: 'Komutu çalıştıramadım. İzin verir misin?' });
  assert.equal(n.kind, 'perm');
  assert.equal(n.perm.level, 'full');
  assert.equal(createAgentNotes({ dir, send() {}, shell: {} }).list()[0].perm.level, 'full');
  an.begin({ ...turn, cwd: is });
  assert.equal(an.list()[0].read, true);
  an.answer(n.id, 'Yetki verildi, bir kez');
  assert.equal(an.list()[0].perm.answered, 'Yetki verildi, bir kez');
  assert.equal(U.sanitizeNote({ ...n, perm: { level: 'root' } }), null);
});

test('silme: Geri Dönüşüm Kutusu; sıra numaraları kaymaz; kayıtta olmayan dosyaya ulaşılmaz', async (t) => {
  const { is, an, cop } = setup(t);
  const run = an.begin({ ...turn, cwd: is });
  for (const f of ['a.png', 'b.png', 'c.png', 'kilitli.png']) fs.writeFileSync(path.join(is, f), 'x');
  const n = await run.finish({ code: 0, reply: 'Hazır.' });
  const at = (name) => an.list()[0].files.find((f) => f.rel === name);
  const c = at('c.png').index;
  assert.deepEqual(await an.trashFiles(n.id, [at('a.png').index]), { ok: true, count: 1 });
  assert.deepEqual(cop, ['a.png']);
  assert.equal(at('a.png'), undefined);
  assert.equal(at('c.png').index, c);
  assert.match((await an.fileInfo(n.id, c)).path, /c\.png$/);
  assert.equal((await an.trashFiles(n.id, [99, -1, 'x'])).ok, false);
  fs.rmSync(path.join(is, 'b.png')); // dışarıda silinmiş: listeden düşer
  const r = await an.trashFiles(n.id, [at('b.png').index, at('kilitli.png').index]);
  assert.match(r.error, /kilitli\.png/);
  assert.deepEqual(an.list()[0].files.map((f) => f.rel).sort(), ['c.png', 'kilitli.png']);
});

test('bağlantı: tek seferlik izin doğrulanır ve kaydedilmez; silme kalıcı değildir', () => {
  const m = rd('src/main/main.js');
  assert.match(m, /SU\.permOk\(provider, o\.permOnce\) \? o\.permOnce/);
  assert.match(m, /handleSecure\('notes:trash'/);
  assert.match(rd('src/ui/app/file-dialog-ui.js'), /btn\(tr\('Sil'\), /); // tek dosya penceresinde görünür düğme
  assert.doesNotMatch(rd('src/main/agent-notice-main.js'), /unlink|rmSync|fsp\.rm\b/);
});
