'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('../src/shared/agent-notice-utils');
const { createAgentNotes, scanChanged } = require('../src/main/agent-notice-main');

const labels = (t) => { const r = U.detectQuestion(t); return r && r.options.map((o) => o.label); };

test('soru: listeden önce ve sonra gelen soru, kalın etiketler, açıklamalar', () => {
  assert.deepEqual(labels('İki yol var.\n\nHangisini yapayım?\n1. **Hızlı çözüm**: yamayla geç\n2. **Kalıcı çözüm**: baştan yaz'), ['Hızlı çözüm', 'Kalıcı çözüm']);
  assert.deepEqual(labels('Seçenekler:\nA) Mavi\nB) Kırmızı\n\nHangi rengi tercih edersin?'), ['Mavi', 'Kırmızı']);
  assert.deepEqual(labels('Which one do you prefer?\n- Postgres - reliable\n- SQLite - simple'), ['Postgres', 'SQLite']);
  assert.equal(U.detectQuestion('Hangisi?\n1. Bir\n2. İki').options[1].send, '2. İki');
});
test('soru: evet/hayır ve iki seçenekli cümle', () => {
  assert.deepEqual(labels('Testler geçti. Değişiklikleri göndereyim mi?'), ['Evet', 'Hayır']);
  assert.deepEqual(labels('Devam etmemi ister misin?'), ['Evet', 'Hayır']);
  assert.deepEqual(labels('Done. Should I also update the docs?'), ['Evet', 'Hayır']);
  assert.deepEqual(labels('Arka plan koyu mu olsun, yoksa açık mı?'), ['Arka plan koyu', 'Açık']);
});
test('soru: düğmesiz açık soru, kapanış nezaketi ve yapılan işler listesi', () => {
  assert.deepEqual(labels('Bu dosyanın adı ne olsun?'), []);
  assert.equal(U.detectQuestion('Hepsi bitti. Başka bir isteğin var mı?'), null);
  assert.equal(U.detectQuestion('Yaptıklarım:\n- Dosyayı ekledim\n- Testi yazdım'), null);
  assert.equal(U.detectQuestion('```js\nconst a = b ? 1 : 2; // neden?\n```\nBitti.'), null);
  // Yapılan işler seçenek sanılmaz; soru evet/hayır olarak kalır.
  assert.deepEqual(labels('Yaptıklarım:\n- Dosyayı ekledim\n- Testi yazdım\n\nŞimdi göndereyim mi?'), ['Evet', 'Hayır']);
  assert.equal(U.detectQuestion(''), null);
  assert.equal(U.detectQuestion(null), null);
});
test('soru aracı: tek seçim düğme olur, çoklu seçim ve çoklu soru olmaz', () => {
  const one = { questions: [{ question: 'Hangi tema?', options: [{ label: 'Koyu' }, { label: 'Açık' }], multiSelect: false }] };
  assert.deepEqual(U.fromAskTool(JSON.stringify(one)).options.map((o) => o.send), ['Koyu', 'Açık']);
  assert.deepEqual(U.fromAskTool({ questions: [Object.assign({}, one.questions[0], { multiSelect: true })] }).options, []);
  assert.deepEqual(U.fromAskTool({ questions: one.questions.concat(one.questions) }).options, []);
  assert.equal(U.fromAskTool('bozuk'), null);
});
test('yollar: bağlantı, kod ve Windows yolu bulunur; web adresi alınmaz', () => {
  const p = U.extractPaths('Bkz. [resim](out/a b.png) ve `src/x.js:12`, C:\\Users\\k\\Yeni Klasör\\ses.mp3. https://a.b/c.png `npm test`');
  assert.ok(p.includes('out/a b.png') && p.includes('src/x.js') && p.includes('C:\\Users\\k\\Yeni Klasör\\ses.mp3'));
  assert.ok(!p.some((x) => /https/.test(x) || x === 'npm test'));
});
test('çalıştırma: varsayılan açık, ayar kapanınca ana süreç de reddeder ve seçim kalıcıdır', async () => {
  const ran = [];
  // Sistemin kendi açtığı, terminalde çalışan iki tür ve hiç çalışmayanlar
  const [open, python, script, refused] = process.platform === 'win32' ? ['oyun.exe', 'python', ['b.bat', ''], ['x&y.bat', 'not.txt']] : ['oyun.jar', 'python3', ['b.sh', 'sh'], ['oyun.exe', 'not.txt']];
  const s = setup({ runConsole: async (p, via) => { ran.push([path.basename(p), via]); return ''; } });
  try {
    const run = s.notes.begin(T(s));
    for (const f of [open, 'a.py', script[0], ...refused]) fs.writeFileSync(path.join(s.cwd, f), 'x');
    const n = await run.finish({ code: 0, reply: '' });
    const ix = (name) => s.notes.list()[0].files.find((f) => f.rel === name).index;
    assert.equal(s.notes.settings().allowRun, true);
    assert.equal((await s.notes.fileInfo(n.id, ix('a.py'))).canRun, true);
    for (const f of [open, 'a.py', script[0]]) assert.equal((await s.notes.runFile(n.id, ix(f))).ok, true, f);
    assert.deepEqual(s.opened.map((p) => path.basename(p)), [open]);
    assert.deepEqual(ran, [['a.py', python], script]);
    for (const f of refused) assert.equal((await s.notes.runFile(n.id, ix(f))).ok, false, f);
    s.notes.setAllowRun(false);
    assert.equal((await s.notes.runFile(n.id, ix('a.py'))).ok, false);
    assert.equal((await s.notes.fileInfo(n.id, ix('a.py'))).canRun, false);
    assert.equal(s.mk().settings().allowRun, false);
    assert.equal(ran.length, 2);
  } finally { s.done(); }
});
test('tür: "Programla aç" çalıştırılabilir dosyaları kapsamaz (onlar ayrı düğme ve ayarla çalışır)', () => {
  assert.equal(U.fileKind('A.PNG'), 'image');
  for (const f of ['a.exe', 'a.bat', 'a.ps1', 'a.js', 'a.lnk', 'a.vbs', 'a.png.exe', 'a']) assert.equal(U.canOpen(f), false, f);
  assert.equal(U.canOpen('a.pdf'), true);
  assert.equal(U.previewMode('a.mid'), 'none');
});
test('sıralama: sabitlenenler okunanların en üstünde; taşmada önce eski okunmuşlar düşer', () => {
  const mk = (id, ts, o) => U.sanitizeNote(Object.assign({ id: 'not-' + id, kind: 'done', ts }, o));
  const g = U.groups([mk(1, 1, { read: true, pinned: true }), mk(2, 5, { read: true }), mk(3, 3)]);
  assert.deepEqual([g.unread, g.pinned, g.read].map((l) => l.map((n) => n.id)), [['not-3'], ['not-1'], ['not-2']]);
  const many = [mk('sabit', 0, { read: true, pinned: true }), ...Array.from({ length: U.LIMITS.notes + 5 }, (_, i) => mk('x' + i, i + 1, { read: i % 2 === 0 }))];
  const t = U.sanitizeAll({ notes: many });
  assert.equal(t.length, U.LIMITS.notes);
  assert.ok(t.some((n) => n.id === 'not-sabit') && !t.some((n) => n.id === 'not-x0'));
  assert.equal(U.sanitizeNote({ id: '../x', kind: 'done' }), null);
});
test('klasör görünümü: alt klasörler sayılır, tek dallı boş klasörler atlanır', () => {
  const fs2 = [{ rel: 'cikti\\resim\\2.png' }, { rel: 'cikti/resim/10.png' }, { rel: 'cikti/ses/a.mp3' }];
  assert.equal(U.startFolder(fs2), 'cikti');
  assert.deepEqual(U.listFolder(fs2, 'cikti').folders.map((f) => f.name + f.count), ['resim2', 'ses1']);
  assert.deepEqual(U.listFolder(fs2, 'cikti/resim').files.map((f) => f.name + f.index), ['2.png0', '10.png1']);
});

// ---------- Ana süreç ----------
function setup(extra) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-bildirim-'));
  const dir = path.join(root, 'veri'); const cwd = path.join(root, 'is');
  fs.mkdirSync(dir); fs.mkdirSync(cwd);
  const sent = []; const opened = [];
  const mk = () => createAgentNotes(Object.assign({ dir, send: (c, p) => sent.push(p), shell: { openPath: async (p) => { opened.push(p); return ''; }, showItemInFolder: (p) => opened.push('goster:' + p) } }, extra));
  return { root, dir, cwd, sent, opened, mk, notes: mk(), done: () => fs.rmSync(root, { recursive: true, force: true }) };
}
const T = (s, o) => Object.assign({ slot: 'left', sid: 's1', provider: 'claude', cwd: s.cwd, title: 'Claude (sol)' }, o);
const old = (p) => { const d = new Date(Date.now() - 3600e3); fs.utimesSync(p, d, d); };

test('tur sonu: üretilen dosyalar bulunur, eskiler ve node_modules alınmaz, içerik önce gelir', async () => {
  const s = setup();
  try {
    fs.writeFileSync(path.join(s.cwd, 'eski.txt'), 'x'); old(path.join(s.cwd, 'eski.txt'));
    const run = s.notes.begin(T(s));
    fs.mkdirSync(path.join(s.cwd, 'cikti')); fs.mkdirSync(path.join(s.cwd, 'node_modules'));
    fs.writeFileSync(path.join(s.cwd, 'node_modules', 'a.png'), 'x');
    fs.writeFileSync(path.join(s.cwd, 'yap.py'), 'print()');
    fs.writeFileSync(path.join(s.cwd, 'cikti', 'şarkı.mp3'), 'x');
    const n = await run.finish({ code: 0, reply: 'Müzik hazır.' });
    assert.equal(n.kind, 'content');
    assert.deepEqual(s.notes.list()[0].files.map((f) => f.rel), [path.join('cikti', 'şarkı.mp3'), 'yap.py']);
    assert.equal(s.sent.at(-1).fresh, n.id);
    // Yeniden açılışta kayıt durur.
    assert.equal(s.mk().list()[0].id, n.id);
  } finally { s.done(); }
});
test('aynı klasörde iki ajan: tarama yapılmaz, yalnız ajanın yazdığı dosya sayılır', async () => {
  const s = setup();
  try {
    const a = s.notes.begin(T(s)); const b = s.notes.begin(T(s, { slot: 'right', sid: 's2' }));
    fs.writeFileSync(path.join(s.cwd, 'a.md'), 'a'); fs.writeFileSync(path.join(s.cwd, 'b.md'), 'b');
    a.tool({ name: 'Write', input: path.join(s.cwd, 'a.md') });
    assert.deepEqual((await a.finish({ code: 0, reply: '' })).files.map((f) => path.basename(f.p)), ['a.md']);
    assert.deepEqual((await b.finish({ code: 0, reply: '`b.md` yazıldı' })).files.map((f) => path.basename(f.p)), ['b.md']);
  } finally { s.done(); }
});
test('peş peşe turlar: önceki turun dosyası yeniden bildirilmez, değişirse bildirilir', async () => {
  const s = setup();
  try {
    const p = path.join(s.cwd, 'a.png');
    const r1 = s.notes.begin(T(s)); fs.writeFileSync(p, 'x');
    assert.equal((await r1.finish({ code: 0, reply: '' })).files.length, 1);
    assert.equal((await s.notes.begin(T(s)).finish({ code: 0, reply: 'Bkz. `a.png`' })).files.length, 0);
    const r3 = s.notes.begin(T(s)); const d = new Date(Date.now() + 5000); fs.writeFileSync(p, 'yy'); fs.utimesSync(p, d, d);
    assert.equal((await r3.finish({ code: 0, reply: '' })).files.length, 1);
  } finally { s.done(); }
});
test('kullanıcı klasöründe tarama yok; durdurulan tur bildirim üretmez; hata ayrı tür', async () => {
  const s = setup();
  try {
    const n2 = createAgentNotes({ dir: s.dir, send() {}, shell: {}, home: s.cwd });
    const r = n2.begin(T(s)); fs.writeFileSync(path.join(s.cwd, 'x.png'), 'x');
    assert.equal((await r.finish({ code: 0, reply: 'Bitti.' })).files.length, 0);
    assert.equal(await n2.begin(T(s)).finish({ code: 1, stopped: true }), null);
    assert.equal((await n2.begin(T(s)).finish({ code: 1, detail: 'kota', reply: 'Devam edeyim mi?' })).kind, 'error');
  } finally { s.done(); }
});
test('soru: yeni mesaj gidince kapanır; cevap ve sabitleme kaydedilir', async () => {
  const s = setup();
  try {
    const n = await s.notes.begin(T(s)).finish({ code: 0, reply: 'Göndereyim mi?' });
    assert.equal(n.kind, 'question');
    s.notes.begin(T(s, { sid: 'baska' }));
    assert.equal(s.notes.list()[0].read, false);
    s.notes.begin(T(s));
    assert.equal(s.notes.list()[0].read, true);
    s.notes.answer(n.id, 'Evet'); s.notes.setPinned(n.id, true); s.notes.clearRead();
    assert.deepEqual([s.notes.list()[0].question.answered, s.notes.list()[0].pinned], ['Evet', true]);
    s.notes.remove(n.id);
    assert.equal(s.notes.list().length, 0);
  } finally { s.done(); }
});
test('dosya erişimi: yalnız kayıtlı sıra numarası; betik açılmaz; ikili metin gösterilmez', async () => {
  const s = setup();
  try {
    const run = s.notes.begin(T(s));
    fs.writeFileSync(path.join(s.cwd, 'a.txt'), 'merhaba ğ'); fs.writeFileSync(path.join(s.cwd, 'b.bat'), 'echo'); fs.writeFileSync(path.join(s.cwd, 'c.log'), Buffer.from([1, 0, 2])); fs.writeFileSync(path.join(s.cwd, 'd #1.png'), 'x');
    const n = await run.finish({ code: 0, reply: '' });
    const ix = (name) => s.notes.list()[0].files.find((f) => f.rel === name).index;
    assert.equal((await s.notes.fileInfo(n.id, ix('a.txt'))).text, 'merhaba ğ');
    assert.equal((await s.notes.fileInfo(n.id, ix('c.log'))).mode, 'none');
    assert.match((await s.notes.fileInfo(n.id, ix('d #1.png'))).url, /^file:\/\/\/.*d%20%231\.png\?v=\d+$/);
    assert.equal((await s.notes.openFile(n.id, ix('b.bat'))).ok, false);
    assert.equal((await s.notes.fileInfo(n.id, 99)).ok, false);
    assert.equal((await s.notes.fileInfo(n.id, '../../x')).ok, false);
    assert.equal(s.opened.length, 0);
    assert.equal((await s.notes.openFile(n.id, ix('a.txt'))).ok, true);
    fs.rmSync(path.join(s.cwd, 'a.txt'));
    assert.match((await s.notes.fileInfo(n.id, ix('a.txt'))).error, /silinmiş/);
  } finally { s.done(); }
});
test('tarama sınırı aşılınca takılmadan döner', async () => {
  const s = setup();
  try {
    for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(s.cwd, i + '.txt'), 'x');
    assert.ok((await scanChanged(s.cwd, 0, { entries: 10 })).length <= 10);
  } finally { s.done(); }
});

test('kendi cevabın: yazı kutusu açan seçenekler tanınır, harf başa eklenir', () => {
  for (const t of ['Kendi cevabın', 'Diğer', 'Diğer (kendi cevabını yaz)', 'Kendin yaz', 'Başka bir şey', 'Other', 'Type your own answer']) assert.equal(U.isOwn(t), true, t);
  for (const t of ['Diğer tema', 'Başka bir gün', 'Oyun oynamak', 'Kendi klasörüm', 'Evet', '']) assert.equal(U.isOwn(t), false, t);
  const r = U.detectQuestion('**Test sorusu:** Hafta sonu ne yaparsın?\n- **A)** Oyun oynamak\n- **B)** Dışarı çıkmak\n- **D)** Kendi cevabın\n\nD\'yi denemek için harften sonra cevabını ekle, örneğin: `D: balık tutmak`');
  assert.equal(U.isOwn(r.options[2].label), true);
  assert.equal(U.ownSend(r.options[2], '  balık tutmak '), 'D. balık tutmak');
  assert.equal(U.ownSend(null, 'balık'), 'balık');
  assert.equal(U.ownSend(r.options[2], '   '), '');
});
