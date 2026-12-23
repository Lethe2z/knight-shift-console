'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('../src/main/history-utils');
const S = require('../src/main/history-store');

const R8 = 'abcdef01';
const NOW = new Date(2026, 11, 22, 10, 30, 0); // yerel 22 Aralık 2026
const raw = (extra = {}) => ({
  panel: 'claude', model: 'sonnet', effort: 'high', cwd: 'C:\\proje', message: 'merhaba', reply: 'selam', tools: [], code: 0, stopped: false, error: false, ...extra,
});
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dc-hist-'));

test('makeRecord: kimlik biçimi, ISO zaman ve alan sınırları', () => {
  const r = H.makeRecord(raw(), NOW, R8);
  assert.equal(r.id, '202612-abcdef01');
  assert.match(r.id, H.ID_RE);
  assert.equal(r.ts, NOW.toISOString());
  assert.equal(r.panel, 'claude');
  assert.equal(r.model, 'sonnet');
  assert.equal(r.effort, 'high');
  assert.equal(r.code, 0);
  assert.equal(r.stopped, false);
  assert.equal(r.error, false);
  assert.deepEqual(r.tools, []);
});

test('makeRecord: yanıt kırpılır, kırpıldıysa not eklenir ve toplam MAX_REPLY aşılmaz', () => {
  const long = 'a'.repeat(H.MAX_REPLY + 500);
  const r = H.makeRecord(raw({ reply: long }), NOW, R8);
  assert.ok(r.reply.endsWith('\n…(kırpıldı)'));
  assert.ok(r.reply.length <= H.MAX_REPLY);
  const short = H.makeRecord(raw({ reply: 'kısa' }), NOW, R8);
  assert.equal(short.reply, 'kısa');
});

test('makeRecord: mesaj MAX_MESSAGE ile kırpılır; yarım surrogate bırakılmaz', () => {
  const r = H.makeRecord(raw({ message: 'x'.repeat(H.MAX_MESSAGE + 10) }), NOW, R8);
  assert.equal(r.message.length, H.MAX_MESSAGE);
  const emoji = H.makeRecord(raw({ message: 'a'.repeat(H.MAX_MESSAGE - 1) + '😀' }), NOW, R8);
  assert.equal(emoji.message.length, H.MAX_MESSAGE - 1);
});

test('makeRecord: geçersiz panel, zaman ya da kimlik null döner', () => {
  assert.equal(H.makeRecord(raw({ panel: 'bilinmeyen' }), NOW, R8), null);
  assert.equal(H.makeRecord(raw({ panel: undefined }), NOW, R8), null);
  assert.equal(H.makeRecord(null, NOW, R8), null);
  assert.equal(H.makeRecord(raw(), new Date('x'), R8), null);
  assert.equal(H.makeRecord(raw(), NOW, 'ZZZZZZZZ'), null);
  assert.equal(H.makeRecord(raw(), NOW, 'abc'), null);
});

test('makeRecord: model 100 karakteri aşarsa boş; araç sayısı 50 ve adı/girişi kırpılır', () => {
  assert.equal(H.makeRecord(raw({ model: 'm'.repeat(101) }), NOW, R8).model, '');
  assert.equal(H.makeRecord(raw({ model: 7 }), NOW, R8).model, '');
  const tools = Array.from({ length: 80 }, (_, i) => ({ name: 'n'.repeat(70) + i, input: 'i'.repeat(300) }));
  const r = H.makeRecord(raw({ tools }), NOW, R8);
  assert.equal(r.tools.length, 50);
  assert.equal(r.tools[0].name.length, 60);
  assert.equal(r.tools[0].input.length, 160);
});

test('parseLines: bozuk ve geçersiz satırlar atlanır, geçerliler kalır', () => {
  const good = H.makeRecord(raw(), NOW, R8);
  const badPanel = { ...good, id: '202612-abcdef02', panel: 'x' };
  const badId = { ...good, id: '../../etc' };
  const badTs = { ...good, id: '202612-abcdef03', ts: 'yok' };
  const text = [JSON.stringify(good), '{bozuk', '', JSON.stringify(badPanel), JSON.stringify(badId), JSON.stringify(badTs), 'null', JSON.stringify(good)].join('\n');
  const list = H.parseLines(text);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, good.id);
  assert.deepEqual(H.parseLines(null), []);
});

test('summary: önizleme tek satır, mesaj → yanıt biçiminde ve 120 karakterle sınırlı', () => {
  const rec = H.makeRecord(raw({ message: '  ilk satır\nikinci', reply: '\n\nyanıt satırı\ndevamı' }), NOW, R8);
  const s = H.summary(rec);
  assert.equal(s.preview, 'ilk satır → yanıt satırı');
  assert.equal(s.panel, 'claude');
  const long = H.makeRecord(raw({ message: 'm'.repeat(300), reply: 'r'.repeat(300) }), NOW, R8);
  const sl = H.summary(long).preview;
  assert.ok(!sl.includes('\n'));
  assert.equal(sl, 'm'.repeat(120) + ' → ' + 'r'.repeat(120));
});

test('matches: boş sorgu hepsini kabul eder; alanlarda arar', () => {
  const rec = H.makeRecord(raw({ message: 'Dosya okuma', reply: 'tamam', cwd: 'D:\\abc', model: 'opus' }), NOW, R8);
  assert.equal(H.matches(rec, { q: '' }), true);
  assert.equal(H.matches(rec, {}), true);
  assert.equal(H.matches(rec, { q: 'tamam' }), true);
  assert.equal(H.matches(rec, { q: 'abc' }), true);
  assert.equal(H.matches(rec, { q: 'opus' }), true);
  assert.equal(H.matches(rec, { q: 'yok' }), false);
});

test('matches: Türkçe büyük/küçük harf (I/ı, İ/i) ve düz küçük harf eşleşir', () => {
  const rec = H.makeRecord(raw({ message: 'IŞIK ve İSTEM', reply: 'Çalışma' }), NOW, R8);
  assert.equal(H.matches(rec, { q: 'ışık' }), true);
  assert.equal(H.matches(rec, { q: 'Işık' }), true);
  assert.equal(H.matches(rec, { q: 'istem' }), true);
  assert.equal(H.matches(rec, { q: 'çalışma' }), true);
  assert.equal(H.matches(rec, { q: 'ÇALIŞMA' }), true);
});

test('matches: panel süzgeci ve yerel gün aralığı (to günün sonu dahil)', () => {
  const rec = H.makeRecord(raw(), NOW, R8);
  assert.equal(H.matches(rec, { panel: '' }), true);
  assert.equal(H.matches(rec, { panel: 'claude' }), true);
  assert.equal(H.matches(rec, { panel: 'gemini' }), false);
  assert.equal(H.matches(rec, { from: '2026-12-22', to: '2026-12-22' }), true);
  assert.equal(H.matches(rec, { from: '2026-12-23' }), false);
  assert.equal(H.matches(rec, { to: '2026-12-21' }), false);
  assert.equal(H.matches(rec, { to: '2026-12-22' }), true);
  const late = H.makeRecord(raw(), new Date(2026, 11, 22, 23, 59, 59), R8);
  assert.equal(H.matches(late, { to: '2026-12-22' }), true);
});

test('pruneFiles: en eski dosyalar silinir, en yeni asla silinmez', () => {
  const files = [
    { name: 'history-202610.jsonl', size: 40 },
    { name: 'history-202611.jsonl', size: 40 },
    { name: 'history-202612.jsonl', size: 40 },
  ];
  assert.deepEqual(H.pruneFiles(files, 100), ['history-202610.jsonl']);
  assert.deepEqual(H.pruneFiles(files, 10), ['history-202610.jsonl', 'history-202611.jsonl']);
  assert.deepEqual(H.pruneFiles(files, 1000), []);
  assert.deepEqual(H.pruneFiles([{ name: 'history-202612.jsonl', size: 999 }], 10), []);
});

test('appendRecord + search + getRecord + deleteRecord + clearAll akışı', () => {
  const dir = tmpDir();
  try {
    const a = H.makeRecord(raw({ message: 'birinci soru', reply: 'birinci yanıt' }), NOW, 'aaaaaaaa');
    const b = H.makeRecord(raw({ panel: 'gemini', message: 'ikinci soru', reply: 'ikinci yanıt' }), new Date(2026, 11, 23, 9), 'bbbbbbbb');
    S.appendRecord(dir, a);
    S.appendRecord(dir, b);
    assert.deepEqual(fs.readdirSync(dir), ['history-202612.jsonl']);

    const all = S.search(dir, {});
    assert.equal(all.total, 2);
    assert.equal(all.items[0].id, b.id, 'yeni→eski sıra');
    assert.equal(all.items[1].id, a.id);

    const onlyG = S.search(dir, { panel: 'gemini' });
    assert.equal(onlyG.total, 1);
    assert.equal(S.search(dir, { q: 'birinci' }).total, 1);
    assert.equal(S.search(dir, { from: '2026-12-23' }).total, 1);

    const got = S.getRecord(dir, a.id);
    assert.equal(got.reply, 'birinci yanıt');
    assert.equal(S.getRecord(dir, '202612-cccccccc'), null);

    assert.equal(S.deleteRecord(dir, a.id), true);
    assert.equal(S.getRecord(dir, a.id), null);
    assert.equal(S.deleteRecord(dir, a.id), false);
    assert.equal(S.search(dir, {}).total, 1);

    assert.equal(S.clearAll(dir), 1);
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.deepEqual(S.stats(dir), { count: 0, bytes: 0 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('prune: küçük sınırla en yeni dosya satır bazında budanır (en yeniler kalır)', () => {
  const dir = tmpDir();
  try {
    for (let i = 0; i < 10; i++) {
      const rec = H.makeRecord(raw({ message: 'm' + i + 'x'.repeat(200), reply: 'r' }), NOW, '0000000' + i);
      S.appendRecord(dir, rec);
    }
    const file = path.join(dir, 'history-202612.jsonl');
    const before = fs.statSync(file).size;
    const limit = Math.floor(before / 2);
    S.prune(dir, limit);
    const after = fs.statSync(file).size;
    assert.ok(after <= limit, `boyut ${after} sınırı ${limit} aşmamalı`);
    const kept = S.search(dir, {}).items.map((x) => x.preview.slice(0, 2));
    assert.ok(kept.length > 0 && kept.length < 10);
    assert.equal(kept[0], 'm9', 'en yeni kayıt korunur');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('prune: eski aylar sınır aşılınca silinir, en yeni ay korunur', () => {
  const dir = tmpDir();
  try {
    fs.writeFileSync(path.join(dir, 'history-202610.jsonl'), 'x'.repeat(300));
    fs.writeFileSync(path.join(dir, 'history-202611.jsonl'), 'x'.repeat(300));
    S.appendRecord(dir, H.makeRecord(raw(), NOW, R8));
    S.prune(dir, 400);
    assert.deepEqual(S.listFiles(dir).map((f) => f.name), ['history-202612.jsonl']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('id doğrulama: ../ içeren ya da biçimsiz kimlik null / false döner ve dosya yolu oluşturmaz', () => {
  const dir = tmpDir();
  try {
    S.appendRecord(dir, H.makeRecord(raw(), NOW, R8));
    assert.equal(S.getRecord(dir, '../202612-abcdef01'), null);
    assert.equal(S.getRecord(dir, '..\\..\\secret'), null);
    assert.equal(S.getRecord(dir, 42), null);
    assert.equal(S.deleteRecord(dir, '../../x'), false);
    assert.equal(S.deleteRecord(dir, '202612-ABCDEF01'), false);
    assert.equal(S.getRecord(dir, '202612-abcdef01').id, '202612-abcdef01');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('appendRecord geçersiz kayıtta fırlatır ve dosya oluşturmaz', () => {
  const dir = tmpDir();
  try {
    assert.throws(() => S.appendRecord(dir, { id: '../x', ts: NOW.toISOString(), panel: 'claude' }), /Geçersiz kayıt/);
    assert.deepEqual(S.listFiles(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bozuk satırlar arama ve istatistikte atlanır; silme diğer satırları korur', () => {
  const dir = tmpDir();
  try {
    const a = H.makeRecord(raw({ message: 'sağlam' }), NOW, 'aaaaaaaa');
    const b = H.makeRecord(raw({ message: 'silinecek' }), NOW, 'bbbbbbbb');
    S.appendRecord(dir, a);
    S.appendRecord(dir, b);
    fs.appendFileSync(path.join(dir, 'history-202612.jsonl'), '{bozuk satır\n');
    assert.equal(S.search(dir, {}).total, 2);
    assert.equal(S.stats(dir).count, 2);
    assert.equal(S.deleteRecord(dir, b.id), true);
    const text = fs.readFileSync(path.join(dir, 'history-202612.jsonl'), 'utf8');
    assert.ok(text.includes('{bozuk satır'));
    assert.equal(S.getRecord(dir, a.id).message, 'sağlam');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('boş ya da olmayan klasörde arama ve istatistik boş sonuç döner', () => {
  const dir = path.join(tmpDir(), 'yok');
  assert.deepEqual(S.search(dir, {}), { total: 0, items: [] });
  assert.deepEqual(S.stats(dir), { count: 0, bytes: 0 });
  assert.equal(S.clearAll(dir), 0);
  assert.equal(S.deleteRecord(dir, '202612-abcdef01'), false);
});
