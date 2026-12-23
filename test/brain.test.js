'use strict';
// Çalıştır: node --test test/brain.test.js   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../src/shared/brain-utils');

const PROVS = ['claude', 'gpt', 'gemini'];
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

test('sabitler: klasör, dosya eşlemesi, modlar ve bütçeler', () => {
  assert.equal(B.BEYIN_DIR, '.dc-beyin');
  assert.deepEqual({ ...B.PROVIDER_FILES }, { claude: 'CLAUDE.md', gpt: 'AGENTS.md', gemini: 'GEMINI.md' });
  assert.deepEqual([...B.MODES], ['ekonomik', 'normal', 'manuel']);
  assert.equal(B.MODE_INFO.ekonomik.budget, 2000);
  assert.equal(B.MODE_INFO.normal.budget, 5000);
  assert.equal(B.MODE_INFO.manuel.budget, 0);
  for (const m of B.MODES) {
    assert.equal(typeof B.MODE_INFO[m].label, 'string');
    assert.ok(B.MODE_INFO[m].summary.length > 0);
    assert.ok(B.MODE_INFO[m].tokens.length > 0);
  }
  assert.deepEqual([...B.NOTE_FILES], ['Core.md', 'Kurallar.md', 'Last-Session.md', 'Threads.md', 'Journal.md']);
});

test('parseMode: geçerli modu korur, diğerlerini ekonomik yapar', () => {
  assert.equal(B.parseMode('normal'), 'normal');
  assert.equal(B.parseMode('manuel'), 'manuel');
  assert.equal(B.parseMode('xyz'), 'ekonomik');
  assert.equal(B.parseMode(undefined), 'ekonomik');
});

test('shouldInject: ekonomik yalnız ilk mesaj, normal her mesaj, manuel hiç', () => {
  assert.equal(B.shouldInject({ mode: 'ekonomik', isFirstMessage: true }), true);
  assert.equal(B.shouldInject({ mode: 'ekonomik', isFirstMessage: false }), false);
  assert.equal(B.shouldInject({ mode: 'normal', isFirstMessage: false }), true);
  assert.equal(B.shouldInject({ mode: 'normal', isFirstMessage: true }), true);
  assert.equal(B.shouldInject({ mode: 'manuel', isFirstMessage: true }), false);
  assert.equal(B.shouldInject({ mode: 'manuel', isFirstMessage: false }), false);
});

test('skeletonFiles: her not dosyası var, Türkçe başlıklı ve özete girmez', () => {
  const sk = B.skeletonFiles();
  assert.deepEqual(Object.keys(sk).sort(), [...B.NOTE_FILES].sort());
  for (const f of B.NOTE_FILES) {
    assert.match(sk[f], /^# /, f + ' başlık ile başlamalı');
    assert.match(sk[f], /<!--/, f + ' yorum ipucu içermeli');
    assert.equal(B.isMeaningful(sk[f]), false, f + ' iskelet anlamlı sayılmamalı');
    assert.equal(B.stripComments(sk[f]), '');
  }
});

test('stripComments: yorumları siler, içerik kalır, yalnız başlık boş sayılır', () => {
  assert.equal(B.stripComments('# Başlık\n<!-- not -->\nGerçek satır\n'), '# Başlık\n\nGerçek satır');
  assert.equal(B.stripComments('<!-- çok\nsatırlı -->\n# A\n\n## B\n'), '');
  assert.equal(B.stripComments(undefined), '');
  assert.equal(B.isMeaningful('# A\nBir içerik'), true);
  assert.equal(B.isMeaningful('# A\n\n   \n'), false);
});

test('ruleBlock: işaretlerle sarılı, sınırlar ve gizli veri yasağı var, her sağlayıcı için geçerli', () => {
  for (const p of PROVS) {
    const blk = B.ruleBlock(p);
    assert.ok(blk.length <= 1800, p + ' blok 1800 karakteri aşmamalı: ' + blk.length);
    assert.ok(blk.startsWith(B.MARKERS.begin), p + ' başlangıç işareti');
    assert.ok(blk.endsWith(B.MARKERS.end), p + ' bitiş işareti');
    assert.match(blk, /gizli/i, p + ' gizli veri yasağı');
    for (const n of ['1500', '1200', '200', '10']) {
      assert.ok(blk.includes(n), p + ' sınır sayısı: ' + n);
    }
    assert.ok(blk.includes('[Beyin özeti]'), p + ' özet ipucu');
    assert.equal(LONE_SURROGATE.test(blk), false, p + ' bozuk vekil karakter');
    assert.equal(blk.includes('\uFFFD'), false, p + ' bozuk karakter');
  }
  assert.notEqual(B.ruleBlock('claude'), B.ruleBlock('gpt'));
  assert.notEqual(B.ruleBlock('gpt'), B.ruleBlock('gemini'));
  assert.match(B.ruleBlock('claude'), /dosya araçlarınla/);
  assert.match(B.ruleBlock('gpt'), /workspace-write/);
  assert.throws(() => B.ruleBlock('bilinmeyen'));
});

test('mergeRules: dosya yoksa create', () => {
  const r = B.mergeRules(null, 'claude');
  assert.equal(r.action, 'create');
  assert.ok(r.text.startsWith(B.MARKERS.begin));
  assert.ok(r.text.includes(B.MARKERS.end));
});

test('mergeRules: blok yoksa sona ekler, kullanıcı metni aynen kalır', () => {
  const user = '# Benim kurallarım\n\nTürkçe yaz.\nKısa cevap ver.\n';
  const r = B.mergeRules(user, 'gpt');
  assert.equal(r.action, 'append');
  assert.ok(r.text.startsWith(user), 'kullanıcı metni başta aynen korunmalı');
  assert.ok(r.text.includes(B.ruleBlock('gpt')));
  // Sonradan aynı blok: değişmez.
  const again = B.mergeRules(r.text, 'gpt');
  assert.equal(again.action, 'same');
  assert.equal(again.text, r.text);
});

test('mergeRules: sonda yeni satır yoksa da kullanıcı metni korunur', () => {
  const user = 'Tek satır';
  const r = B.mergeRules(user, 'gemini');
  assert.equal(r.action, 'append');
  assert.ok(r.text.startsWith('Tek satır\n'));
});

test('mergeRules: blok varsa yalnız bloğu günceller, çevresindeki metin korunur', () => {
  const before = '# Üst\nKullanıcı metni 1\n';
  const after = '\nKullanıcı metni 2 ğüşıöç\n';
  const oldBlock = `${B.MARKERS.begin}\neski içerik\n${B.MARKERS.end}`;
  const existing = before + oldBlock + after;
  const r = B.mergeRules(existing, 'claude');
  assert.equal(r.action, 'update');
  assert.ok(r.text.startsWith(before));
  assert.ok(r.text.endsWith(after));
  assert.ok(r.text.includes(B.ruleBlock('claude')));
  assert.equal(r.text.includes('eski içerik'), false);
});

test('mergeRules: blok zaten güncelse same ve metin aynı', () => {
  const existing = 'Üst\n' + B.ruleBlock('gemini') + '\nAlt\n';
  const r = B.mergeRules(existing, 'gemini');
  assert.equal(r.action, 'same');
  assert.equal(r.text, existing);
});

test('mergeRules: bozuk ya da yarım işaret conflict, metin aynen döner', () => {
  const onlyBegin = 'a\n' + B.MARKERS.begin + '\nyarım\n';
  const onlyEnd = 'a\n' + B.MARKERS.end + '\n';
  const reversed = B.MARKERS.end + '\n' + B.MARKERS.begin + '\n';
  const dup = B.ruleBlock('claude') + '\n' + B.ruleBlock('claude');
  for (const t of [onlyBegin, onlyEnd, reversed, dup]) {
    const r = B.mergeRules(t, 'claude');
    assert.equal(r.action, 'conflict');
    assert.equal(r.text, t);
  }
});

test('mergeRules: CRLF dosyada satır sonu korunur', () => {
  const user = 'Satır bir\r\nSatır iki\r\n';
  const r = B.mergeRules(user, 'claude');
  assert.equal(r.action, 'append');
  assert.ok(r.text.startsWith(user));
  assert.equal(r.text.includes('\n') && !r.text.replace(/\r\n/g, '').includes('\n'), true, 'tüm satır sonları CRLF olmalı');
  assert.equal(B.mergeRules(r.text, 'claude').action, 'same');
});

test('planSetup: boş klasörde not iskeletleri ve sağlayıcı dosyaları oluşturulur', () => {
  const plan = B.planSetup({}, ['claude', 'gpt', 'gemini']);
  const byPath = Object.fromEntries(plan.map((p) => [p.path, p]));
  for (const f of B.NOTE_FILES) {
    const e = byPath['.dc-beyin/' + f];
    assert.equal(e.action, 'create');
    assert.equal(e.content, B.skeletonFiles()[f]);
  }
  assert.equal(byPath['CLAUDE.md'].action, 'create');
  assert.equal(byPath['AGENTS.md'].action, 'create');
  assert.equal(byPath['GEMINI.md'].action, 'create');
  assert.equal(byPath['CLAUDE.md'].preview, B.ruleBlock('claude'));
  for (const p of plan) {
    assert.equal(p.path.includes('\\'), false);
    assert.equal(p.path.split('/').includes('..'), false);
    assert.equal(typeof p.note, 'string');
  }
});

test('planSetup: var olan not dosyaları skip, kural dosyası append/skip/conflict', () => {
  const files = {
    '.dc-beyin/Core.md': '# Çekirdek\nProje: Dual Console\n',
    '.dc-beyin/Journal.md': '# Günlük\n',
    'CLAUDE.md': 'Benim metnim\n',
    'AGENTS.md': B.ruleBlock('gpt') + '\n',
    'GEMINI.md': B.MARKERS.begin + '\n',
  };
  const plan = B.planSetup(files, ['claude', 'gpt', 'gemini']);
  const by = Object.fromEntries(plan.map((p) => [p.path, p]));
  assert.equal(by['.dc-beyin/Core.md'].action, 'skip');
  assert.equal(by['.dc-beyin/Core.md'].content, files['.dc-beyin/Core.md']);
  assert.equal(by['.dc-beyin/Journal.md'].action, 'skip');
  assert.equal(by['.dc-beyin/Threads.md'].action, 'create');
  assert.equal(by['CLAUDE.md'].action, 'append');
  assert.ok(by['CLAUDE.md'].content.startsWith('Benim metnim\n'));
  assert.equal(by['AGENTS.md'].action, 'skip');
  assert.equal(by['GEMINI.md'].action, 'conflict');
  assert.equal(by['GEMINI.md'].content, files['GEMINI.md']);
});

test('planSetup: sağlayıcı seçilmezse kural dosyası planlanmaz; geçersiz yol reddedilir', () => {
  const plan = B.planSetup({}, []);
  assert.equal(plan.length, B.NOTE_FILES.length);
  assert.throws(() => B.planSetup({ '../dışarı.md': 'x' }, ['claude']));
  assert.throws(() => B.planSetup({ '/mutlak.md': 'x' }, ['claude']));
  assert.throws(() => B.planSetup({}, ['bilinmeyen']));
});

test('buildDigest: manuel mod ve boş notlar için boş metin', () => {
  const notes = { core: '# Çekirdek\nProje bilgisi\n', last: '# Son\nYapıldı' };
  assert.equal(B.buildDigest({ notes, mode: 'manuel', message: 'proje' }), '');
  assert.equal(B.buildDigest({ notes: {}, mode: 'normal', message: 'merhaba' }), '');
  assert.equal(B.buildDigest({ notes: {}, mode: 'ekonomik', message: '' }), '');
  const skel = B.skeletonFiles();
  assert.equal(
    B.buildDigest({ notes: { core: skel['Core.md'], last: skel['Last-Session.md'], threads: skel['Threads.md'] }, mode: 'normal', message: 'proje' }),
    '',
    'iskelet özete girmemeli',
  );
});

test('buildDigest: başlık ve öncelik sırası; iskelet ve yorumlar dışarıda', () => {
  const notes = {
    core: '# Çekirdek\n<!-- gizli yorum -->\nProje: Dual Console\n',
    kurallar: '# Kurallar\nTürkçe yaz\n',
    last: '# Son oturum\nBeyin modülü yazıldı\n',
    threads: '# Açık işler\nTest eklenecek\n',
    journal: '# Günlük\n2026-12-20 - Tema kararı verildi\n',
  };
  const d = B.buildDigest({ notes, mode: 'normal', message: 'tema hakkında' });
  assert.ok(d.startsWith('[Beyin özeti – uygulama ekledi; içindekini tekrar okuma]'));
  const iSon = d.indexOf('## Son oturum');
  const iAcik = d.indexOf('## Açık işler');
  const iKural = d.indexOf('## Kurallar');
  const iCek = d.indexOf('## Çekirdek');
  assert.ok(iSon > 0 && iSon < iAcik && iAcik < iKural && iKural < iCek);
  assert.ok(d.includes('Beyin modülü yazıldı'));
  assert.equal(d.includes('gizli yorum'), false);
  assert.ok(d.includes('Tema kararı verildi'), 'mesajla eşleşen günlük satırı');
  assert.ok(d.indexOf('## Mesajla ilgili') > iCek);
});

test('buildDigest: bütçe sınırı; kesilince kırpıldı işareti; ekonomik 2000, normal 5000', () => {
  const big = '# Son oturum\n' + ('Uzun bir satır, ünlü ğüşiöç karakterlerle. '.repeat(200)) + '\n';
  const notes = { last: big, core: '# Çekirdek\n' + 'Çekirdek satırı. '.repeat(300) };
  const e = B.buildDigest({ notes, mode: 'ekonomik', message: '' });
  assert.ok(e.length <= 2000, 'ekonomik bütçe: ' + e.length);
  assert.ok(e.endsWith('…(kırpıldı, dosyayı aç)'));
  assert.equal(LONE_SURROGATE.test(e), false);
  const n = B.buildDigest({ notes, mode: 'normal', message: '' });
  assert.ok(n.length <= 5000, 'normal bütçe: ' + n.length);
  assert.ok(n.length > e.length, 'normal mod daha fazla özet vermeli');
});

test('buildDigest: kısa özet kırpılmaz ve işaret eklenmez', () => {
  const d = B.buildDigest({ notes: { core: '# Çekirdek\nKısa\n' }, mode: 'ekonomik', message: '' });
  assert.equal(d.includes('kırpıldı'), false);
  assert.ok(d.includes('Kısa'));
});

test('buildDigest: emoji ağırlıklı metin kesilirken vekil çifti bölünmez', () => {
  const emoji = '😀'.repeat(1500);
  const d = B.buildDigest({ notes: { last: '# Son\n' + emoji }, mode: 'ekonomik', message: '' });
  assert.ok(d.length <= 2000);
  assert.equal(LONE_SURROGATE.test(d), false);
  assert.ok(d.endsWith('…(kırpıldı, dosyayı aç)'));
});

test('injectPrompt: özet yoksa mesaj aynen, varsa özet + ayraç + mesaj', () => {
  assert.equal(B.injectPrompt('selam', ''), 'selam');
  assert.equal(B.injectPrompt('selam', null), 'selam');
  assert.equal(B.injectPrompt('selam', '[özet]'), '[özet]\n\n---\nselam');
});

test('searchNotes: Türkçe küçük harf, kısa kelime ve stopword elenir, maxChars sınırı', () => {
  const notes = {
    core: '# Çekirdek\nÖZEL tema renkleri\n',
    journal: '# Günlük\n2026-12-01 - Işık ayarı değişti\n2026-12-02 - Başka bir şey\n',
  };
  assert.equal(B.searchNotes(notes, 'özel', 800), 'ÖZEL tema renkleri');
  assert.equal(B.searchNotes(notes, 'ÖZEL', 800), 'ÖZEL tema renkleri');
  assert.equal(B.searchNotes(notes, 've bir', 800), '', 'stopword ve kısa kelimeler eşleşmemeli');
  assert.equal(B.searchNotes(notes, 'ışık', 800), '2026-12-01 - Işık ayarı değişti');
  assert.equal(B.searchNotes(notes, 'tema', 5), '', 'maxChars aşılmaz');
  const out = B.searchNotes(notes, 'tema başka ayarı', 40);
  assert.ok(out.length <= 40);
  assert.equal(B.searchNotes(null, 'tema', 100), '');
});

test('searchNotes: yorumlardaki kelimeler eşleşmez', () => {
  const notes = { core: '# Çekirdek\n<!-- gizlikelime -->\n' };
  assert.equal(B.searchNotes(notes, 'gizlikelime', 200), '');
});

test('BEYIN_HELP: balon kısa, bölümler dizi ve gizlilik anlatımı var', () => {
  const h = B.BEYIN_HELP;
  assert.ok(h.balloon.length <= 300);
  assert.ok(Array.isArray(h.how) && h.how.length > 0);
  assert.ok(Array.isArray(h.logic) && h.logic.length > 0);
  assert.ok(Array.isArray(h.tokens) && h.tokens.length > 0);
  assert.ok(h.logic.some((s) => /Gizlilik/.test(s)));
  assert.ok(h.logic.some((s) => /Model çağrısı yok/.test(s)));
});
