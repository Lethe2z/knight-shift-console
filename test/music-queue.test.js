'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const MD = require('../src/ui/music/music-defaults.js');
const YT = require('../src/shared/yt-utils.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const a = { name: 'a', src: 'https://x.test/a.mp3' };
const b = { name: 'b', src: 'https://x.test/b.mp3' };
const c = { name: 'c', src: 'https://x.test/c.mp3' };
const d = { name: 'd', src: 'https://x.test/d.mp3' };

// ---- queueInsertPos ----
test('queueInsertPos: bos liste ve idx<0 -> 0', () => {
  assert.strictEqual(MD.queueInsertPos([], -1, []), 0);
  assert.strictEqual(MD.queueInsertPos([], 0, []), 0);
});

test('queueInsertPos: idx < 0 her zaman listenin basi', () => {
  assert.strictEqual(MD.queueInsertPos([a, b, c], -1, []), 0);
  assert.strictEqual(MD.queueInsertPos([a, b, c], -1, [c]), 0);
});

test('queueInsertPos: aktif öğenin hemen arkası (idx ortada)', () => {
  assert.strictEqual(MD.queueInsertPos([a, b, c, d], 1, []), 2);
});

test('queueInsertPos: ardışık kuyruk öğelerinin arkasına (FIFO)', () => {
  const list = [a, b, c, d];
  const queue = [c];           // c idx=0'ın hemen arkasında kuyrukta
  assert.strictEqual(MD.queueInsertPos(list, 0, queue), 1); // list[1]=b kuyrukta değil
  const list2 = [a, c, d, b];
  assert.strictEqual(MD.queueInsertPos(list2, 0, [c, d]), 3); // c ve d'nin arkası (b'nin önü)
});

test('queueInsertPos: ardışık kuyruk öğeleri varken iki eklemenin sırası korunur', () => {
  let list = [a, b];
  let queue = [];
  let idx = 0;
  const x = { name: 'x', src: 'https://x.test/x.mp3' };
  const y = { name: 'y', src: 'https://x.test/y.mp3' };
  let pos = MD.queueInsertPos(list, idx, queue);
  list = [...list.slice(0, pos), x, ...list.slice(pos)]; queue = [...queue, x];
  pos = MD.queueInsertPos(list, idx, queue);
  list = [...list.slice(0, pos), y, ...list.slice(pos)]; queue = [...queue, y];
  assert.deepStrictEqual(list.map((t) => t.name), ['a', 'x', 'y', 'b']);
});

test('queueInsertPos: sınır — son öğe ve kuyruk sonu en çok playlist.length', () => {
  assert.strictEqual(MD.queueInsertPos([a, b], 1, []), 2);
  assert.strictEqual(MD.queueInsertPos([a, b], 5, []), 2);
  assert.strictEqual(MD.queueInsertPos([a, b, c], 1, [c]), 3); // b'nin arkası c (kuyrukta) -> sona
  assert.strictEqual(MD.queueInsertPos([a, b, c], 0, [b, c]), 3);
});

// ---- queueNextIndex ----
test('queueNextIndex: boş kuyruk -> -1', () => {
  assert.strictEqual(MD.queueNextIndex([a, b], []), -1);
});

test('queueNextIndex: silinmiş öğe atlanır, kalan ilk öğenin indeksi', () => {
  // b kuyrukta ama listeden silinmiş; sıradaki c
  assert.strictEqual(MD.queueNextIndex([a, c], [b, c]), 1);
});

test('queueNextIndex: ilk kuyruk öğesi', () => {
  assert.strictEqual(MD.queueNextIndex([a, b, c], [c, b]), 2);
  assert.strictEqual(MD.queueNextIndex([a, b, c], [a]), 0);
});

test('queueNextIndex: hiçbiri listede değilse -1', () => {
  assert.strictEqual(MD.queueNextIndex([a], [b, c]), -1);
});

// ---- queuePrune ----
test('queuePrune: listede olmayanları ayıklar, yeni dizi döner', () => {
  const queue = [b, c];
  const out = MD.queuePrune([a, c], queue);
  assert.deepStrictEqual(out, [c]);
  assert.notStrictEqual(out, queue);
  assert.deepStrictEqual(queue, [b, c]); // girdi değişmez
});

test('queuePrune: boş girdiler', () => {
  assert.deepStrictEqual(MD.queuePrune([], [a]), []);
  assert.deepStrictEqual(MD.queuePrune([a], []), []);
});

// ---- nextAfter: tüketim senaryosu ----
test('tüketim: iki öğe eklenir, sırayla tüketilir, sonra normal sıra', () => {
  const playlist = [a, d, b, c];
  // a aktif (idx 0); kuyruğa b, sonra c eklendi (b önce)
  let queue = [b, c];
  let idx = 0;
  const pick = () => {
    queue = MD.queuePrune(playlist, queue);
    return MD.nextAfter({ playlist, idx, queue, shuffle: false, repeat: 'off', step: 1 });
  };
  // 1. ileri: kuyruktaki b (indeks 2)
  idx = pick(); assert.strictEqual(idx, 2); queue = queue.filter((t) => t !== playlist[idx]);
  // 2. ileri: kuyruktaki c (indeks 3)
  idx = pick(); assert.strictEqual(idx, 3); queue = queue.filter((t) => t !== playlist[idx]);
  // 3. ileri: kuyruk boş -> normal sıra: idx+1 = 4 >= n, tekrar kapalı -> -1
  assert.strictEqual(pick(), -1);
});

test('tüketim: kuyruk boşken normal sıra (idx+1)', () => {
  const playlist = [a, b, c];
  assert.strictEqual(MD.nextAfter({ playlist, idx: 0, queue: [], shuffle: false, repeat: 'off', step: 1 }), 1);
});

// ---- nextAfter: shuffle açıkken kuyruk önceliği ----
test('shuffle açıkken kuyruk önceliklidir (rng ne derse desin)', () => {
  const playlist = [a, b, c, d];
  const rng = () => 0.99; // normalde son indeks (3) döner
  const r = MD.nextAfter({ playlist, idx: 0, queue: [c], shuffle: true, repeat: 'off', step: 1, rng });
  assert.strictEqual(r, 2);
});

test('shuffle açık, kuyruk boş: rastgele, aktif öğe dışında', () => {
  const playlist = [a, b, c];
  const seq = [0.0, 0.2, 0.5, 0.9]; // 0 -> idx 0 (aktif, reddedilir), 0.2 -> 0 ... sıradaki değer
  let k = 0;
  const rng = () => seq[k++ % seq.length];
  const r = MD.nextAfter({ playlist, idx: 0, queue: [], shuffle: true, repeat: 'off', step: 1, rng });
  assert.notStrictEqual(r, 0);
  assert.ok(r >= 0 && r < 3);
});

test('shuffle: rng hep aktif öğeyi verse bile sonsuz döngü yok (yedek idx+1)', () => {
  const playlist = [a, b, c];
  // rng 0.343 -> indeks 1 (aktif öğe); 50 denemeden sonra yedek (1+1)%3 = 2
  const r = MD.nextAfter({ playlist, idx: 1, queue: [], shuffle: true, repeat: 'off', step: 1, rng: () => 0.343 });
  assert.strictEqual(r, 2);
});

test('geri (step -1) kuyruğa bakmaz; ilk öğedeyken sıra kuralı (tekrar kapalı -> 0)', () => {
  const playlist = [a, b, c];
  const r = MD.nextAfter({ playlist, idx: 0, queue: [c], shuffle: false, repeat: 'off', step: -1 });
  assert.strictEqual(r, 0); // kuyruktaki c'ye gitmez; mevcut pickNext davranışı: başa dön
});

test('nextAfter: boş liste -> -1; repeat all sarar', () => {
  assert.strictEqual(MD.nextAfter({ playlist: [], idx: -1, queue: [], step: 1 }), -1);
  assert.strictEqual(MD.nextAfter({ playlist: [a, b], idx: 1, queue: [], repeat: 'all', step: 1 }), 0);
  assert.strictEqual(MD.nextAfter({ playlist: [a, b], idx: 0, queue: [], repeat: 'all', step: -1 }), 1);
});

// ---- classifyTrackInput ----
const deps = { parseYouTube: YT.parseYouTube, isYouTubeUrl: YT.isYouTubeUrl };

test('classifyTrackInput: boş giriş -> hata', () => {
  assert.deepStrictEqual(MD.classifyTrackInput('   ', deps), { kind: 'error', text: 'Bir adres yapıştır.' });
  assert.deepStrictEqual(MD.classifyTrackInput(undefined, deps), { kind: 'error', text: 'Bir adres yapıştır.' });
});

test('classifyTrackInput: geçerli YouTube linki -> yt', () => {
  const r = MD.classifyTrackInput('https://www.youtube.com/watch?v=WWjDHX-s-vc', deps);
  assert.strictEqual(r.kind, 'yt');
  assert.strictEqual(r.ref.vid, 'WWjDHX-s-vc');
});

test('classifyTrackInput: YouTube gibi görünüp ayrışamayan -> Geçersiz YouTube linki', () => {
  assert.deepStrictEqual(
    MD.classifyTrackInput('https://www.youtube.com/', deps),
    { kind: 'error', text: 'Geçersiz YouTube linki.' }
  );
});

test('classifyTrackInput: https olmayan adres -> yalnızca https', () => {
  assert.deepStrictEqual(
    MD.classifyTrackInput('http://example.test/a.mp3', deps),
    { kind: 'error', text: 'Yalnızca https adresleri kabul edilir.' }
  );
  assert.strictEqual(MD.classifyTrackInput('ftp://x/a.mp3', deps).kind, 'error');
});

test('classifyTrackInput: https ses adresi -> audio, uzun ad kısaltılır', () => {
  const url = 'https://example.test/' + 'a'.repeat(100) + '.mp3';
  const r = MD.classifyTrackInput(url, deps);
  assert.strictEqual(r.kind, 'audio');
  assert.strictEqual(r.src, url);
  assert.strictEqual(r.name, url.slice(0, 57) + '…');
  assert.strictEqual(r.name.length, 58);
});

test('classifyTrackInput: kısa https adı olduğu gibi kalır', () => {
  assert.deepStrictEqual(
    MD.classifyTrackInput('https://e.test/a.mp3', deps),
    { kind: 'audio', name: 'https://e.test/a.mp3', src: 'https://e.test/a.mp3' }
  );
});

// ---- renderer / index.html bağlantı testleri ----
test('index.html: #miniPrev, #miniAdd ve popover id\'leri mevcut ve doğru sırada', () => {
  const html = read('src/ui/index.html');
  const footer = html.slice(html.indexOf('<footer id="miniplayer"'), html.indexOf('</footer>'));
  for (const id of ['miniPrev', 'miniAdd', 'miniAddPop', 'miniAddInput', 'miniAddGo', 'miniAddMsg']) {
    assert.ok(footer.includes('id="' + id + '"'), 'eksik: ' + id);
  }
  assert.match(footer, /<button id="miniPrev"[^>]*title="Önceki"/);
  assert.match(footer, /<button id="miniAdd"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"/);
  assert.match(footer, /<div id="miniAddPop"[^>]*role="dialog"[^>]*hidden/);
  assert.match(footer, /<input id="miniAddInput"[^>]*type="text"/);
  assert.match(footer, /<div id="miniAddMsg"[^>]*role="status"/);
  // sıra: miniPrev < miniPlay < miniNext < miniAdd
  assert.ok(footer.indexOf('id="miniPrev"') < footer.indexOf('id="miniPlay"'));
  assert.ok(footer.indexOf('id="miniPlay"') < footer.indexOf('id="miniNext"'));
  assert.ok(footer.indexOf('id="miniNext"') < footer.indexOf('id="miniAdd"'));
});

test('renderer.js: önceki düğmeleri ortak prevTrack işlevini kullanır', () => {
  const js = read('src/ui/app/renderer.js');
  assert.match(js, /function prevTrack\(\)/);
  assert.match(js, /\$\('#btnPrev'\)\.addEventListener\('click', prevTrack\)/);
  assert.match(js, /\$\('#miniPrev'\)\.addEventListener\('click', prevTrack\)/);
  assert.match(js, /navigate\(-1\)/);
});

test('renderer.js: miniAdd alanlarına innerHTML ile yazılmaz', () => {
  const lines = read('src/ui/app/renderer.js').split('\n');
  const mine = lines.filter((l) => /miniAdd/.test(l));
  assert.ok(mine.length > 0);
  for (const l of mine) assert.ok(!/innerHTML/.test(l), 'innerHTML bulundu: ' + l.trim());
  assert.ok(!/miniAddMsg\.innerHTML|miniAddInput\.innerHTML/.test(read('src/ui/app/renderer.js')));
});

test('renderer.js: Enter ve Esc isleyicileri var', () => {
  const js = read('src/ui/app/renderer.js');
  assert.match(js, /miniAddInput\.addEventListener\('keydown'[\s\S]*?e\.key === 'Enter'/);
  assert.match(js, /miniAddPop\.addEventListener\('keydown'[\s\S]*?e\.key === 'Escape'/);
  assert.match(js, /miniAddGo\.addEventListener\('click', submitAdd\)/);
});

test('renderer.js: kuyruk kullanımı (pickNext, navigate, pl-del, clearPl, sarmalayıcı)', () => {
  const js = read('src/ui/app/renderer.js');
  assert.match(js, /let queue = \[\];/);
  assert.match(js, /MD\.nextAfter\(/);
  assert.match(js, /MD\.queuePrune\(playlist, queue\)/);
  assert.match(js, /MD\.classifyTrackInput\(/);
  assert.match(js, /MD\.queueInsertPos\(/);
  assert.match(js, /queue\.splice\(q, 1\)/);
  assert.match(js, /playlist = \[\];\s*queue = \[\];/);
});
