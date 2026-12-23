'use strict';
// Çalıştır: node --test test/atari-offline-scores.test.js
// Skor tablosu sunucu yokken: dürüst durum metni, yerel en iyi skor, askıda kalmayan bekleme; ve SKOR/TARİH boşluğu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const JS = read('src/ui/atari/atari.js');
const CSS = read('src/ui/atari/atari.css');

function fnSource(name) {
  const m = new RegExp(`(async )?function ${name}\\(([^)]*)\\) \\{[\\s\\S]*?\\n  \\}\\n`).exec(JS);
  assert.ok(m, `${name} bulunamadı`);
  return m[0];
}

function constSource(name) {
  const m = new RegExp(`const ${name} = ([^;]+);`).exec(JS);
  assert.ok(m, `${name} sabiti yok`);
  return `const ${name} = ${m[1]};`;
}

test('js: metinler tam ve dürüst; bekleme sınırı var', () => {
  assert.equal(eval(`(${constSource('OFFLINE_SRC').slice('const OFFLINE_SRC = '.length, -1)})`), 'Çevrimiçi skor tablosu yakında.');
  assert.equal(eval(`(${constSource('OFFLINE_ME').slice('const OFFLINE_ME = '.length, -1)})`), 'Skorların bu cihazda kayıtlı.');
  assert.match(JS, /const SCORES_WAIT_MS = 4000;/);
  assert.match(fnSource('openScores'), /withDeadline\(/);
});

test('davranış: withDeadline asılı isteği süre dolunca null ile çözer', async () => {
  const withDeadline = new Function(`${fnSource('withDeadline')}; return withDeadline;`)();
  const never = new Promise(() => {});
  const t0 = Date.now();
  assert.equal(await withDeadline(never, 30), null);
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(await withDeadline(Promise.resolve({ ok: true }), 1000).then((v) => v.ok), true);
  assert.equal(await withDeadline(Promise.reject(new Error('x')), 1000), null, 'hata da null');
});

function makeDom() {
  const nodes = {};
  const el = (id) => (nodes[id] = nodes[id] || { textContent: '', children: [], scrollTop: 5, firstChild: null,
    appendChild(c) { this.children.push(c); } });
  return { nodes, $: (id) => el(id) };
}

test('davranış: sunucu yok -> dürüst durum metni + yerel en iyi skor tek satır', async () => {
  const src = [constSource('OFFLINE_SRC'), constSource('OFFLINE_ME'), fnSource('localScores'), fnSource('withDeadline'), fnSource('renderScores'), fnSource('cell'), fnSource('fmt')].join('\n');
  const dom = makeDom();
  const DATA = { get: async () => ({ ok: true, best: 1234 }) };
  const document = { createElement: () => ({ className: '', title: '', appendChild(c) { this.kids = (this.kids || []).concat([c]); } }) };
  const clearChildren = (n) => { n.children.length = 0; };
  const factory = new Function('$', 'DATA', 'SCORES_WAIT_MS', 'document', 'clearChildren', `${src}; return { localScores, renderScores };`);
  const api = factory(dom.$, DATA, 4000, document, clearChildren);
  // cell, fmt yerel; renderScores'un okuduğu DOM düğümleri.
  const r = await api.localScores();
  assert.equal(r.source, 'local');
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].score, 1234);
  api.renderScores(r);
  assert.equal(dom.nodes.scoreSrc.textContent, 'Çevrimiçi skor tablosu yakında.');
  assert.equal(dom.nodes.scoreMe.textContent, 'Skorların bu cihazda kayıtlı.');
  assert.equal(dom.nodes.scoreList.children.length, 1);
  assert.equal(dom.nodes.scoreList.scrollTop, 0);
});

test('davranış: DATA yoksa ya da bozuksa yine çözülür (boş liste, askıda kalmaz)', async () => {
  const src = [constSource('OFFLINE_SRC'), constSource('OFFLINE_ME'), fnSource('localScores'), fnSource('withDeadline')].join('\n');
  const none = new Function('$', 'DATA', 'SCORES_WAIT_MS', `${src}; return localScores;`)(() => ({}), null, 4000);
  const r0 = await none();
  assert.deepEqual(r0, { ok: true, source: 'local', items: [], me: null });
  const bad = new Function('$', 'DATA', 'SCORES_WAIT_MS', `${src}; return localScores;`)(() => ({}), { get: () => { throw new Error('ipc'); } }, 4000);
  assert.equal((await bad()).items.length, 0);
});

test('css: SKOR ile TARİH arasında boşluk (tarih sola yaslı, gap 6 px); ipucu şeridi opak', () => {
  const block = (sel) => {
    const i = CSS.indexOf('\n' + sel + ' {');
    assert.ok(i >= 0, `${sel} yok`);
    return CSS.slice(i, CSS.indexOf('}', i));
  };
  assert.match(block('.col-date'), /text-align:\s*left/);
  assert.match(block('.cols'), /gap:\s*6px/);
  assert.match(block('#vTitle > .hint'), /background:\s*#05061c/);
});
