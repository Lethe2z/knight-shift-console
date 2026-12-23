'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/ui/app/render-utils');

const SAMPLE = [
  '# Başlık',
  'Giriş **kalın** ve `kod**x**` ile.',
  '',
  '## Alt başlık',
  'İkinci paragraf',
  'satır devamı, <b>ham</b> & işaret.',
  '',
  '```js',
  'const a = "<i>";',
  '',
  'console.log(a);',
  '```',
  'Kod sonrası **metin** `ac` ve *tek yıldız*.',
  '',
  '- madde bir',
  '- madde iki',
  '',
  '```',
  'kapanmamış değil',
  '```',
  '',
  'Son paragraf.',
  '',
].join('\n');

// Akışı parçalar halinde besler; her adımda DOM'un yapacağı gibi (kapanmış + kuyruk) HTML'i üretir.
function streamedHtml(chunks) {
  const sc = R.createScanner();
  let text = '';
  const outs = [];
  for (const c of chunks) {
    text += c;
    R.feed(sc, text);
    const tail = R.tailBlocks(sc, text);
    outs.push({
      text,
      html: sc.closed.map(R.blockHtml).join('') + tail.map(R.blockHtml).join(''),
    });
  }
  return { steps: outs, final: R.finalize(sc, text).map(R.blockHtml).join('') };
}

function splitRandom(s, seed) {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const out = [];
  let i = 0;
  while (i < s.length) {
    const n = 1 + Math.floor(rnd() * 12);
    out.push(s.slice(i, i + n));
    i += n;
  }
  return out;
}

test('(a) parçalı akışın birleşimi tek seferlik md() ile aynı HTML', () => {
  const full = R.md(SAMPLE);
  assert.ok(full.includes('<pre class="code"><code>const a = &quot;&lt;i&gt;&quot;;'), 'kod bloğu çizilmeli');
  for (const seed of [1, 7, 42, 99]) {
    const { steps, final } = streamedHtml(splitRandom(SAMPLE, seed));
    assert.equal(final, full, `seed ${seed}: son HTML tam render ile aynı olmalı`);
    // Her ara adım da o ana kadarki metnin tam render'ına eşit olmalı.
    for (const st of steps) {
      assert.equal(st.html, R.md(st.text), `ara adım (uzunluk ${st.text.length}) tam render ile aynı olmalı`);
    }
  }
});

test('(a2) her önek için akış HTML = md(önek)', () => {
  for (let i = 0; i <= SAMPLE.length; i += 3) {
    const prefix = SAMPLE.slice(0, i);
    const { steps, final } = streamedHtml([prefix]);
    if (steps.length) assert.equal(steps[0].html, R.md(prefix), `önek ${i}`);
    assert.equal(final, R.md(prefix), `final önek ${i}`);
  }
});

test('(b) açık ``` bloğu akarken kod kutusu olarak çizilir', () => {
  const html = R.md('Merhaba\n```js\nconst x = 1;');
  assert.ok(html.includes('<pre class="code"><code>const x = 1;</code></pre>'), html);
  assert.ok(!html.includes('```'), 'çit işareti metinde kalmamalı');

  // Akış: çit henüz satır başında değilken kutu yok, satır başına gelince kutu olur.
  const sc = R.createScanner();
  let text = 'Merhaba\n```js\ncode';
  R.feed(sc, text);
  const tail = R.tailBlocks(sc, text);
  assert.equal(tail.length, 1);
  assert.equal(tail[0].code, true);
  assert.equal(tail[0].text, 'code');
});

test('(b2) yalnızca açılmış çit (içerik yok) kod kutusu olarak çizilir', () => {
  const sc = R.createScanner();
  const text = 'Metin\n```';
  R.feed(sc, text);
  const tail = R.tailBlocks(sc, text);
  assert.deepEqual(tail.map((b) => b.code), [false, true]);
  assert.equal(R.finalize(sc, text).map(R.blockHtml).join(''),
    R.md(text));
});

test('(c) <script> ve <img onerror> girdisi kaçışlanır', () => {
  const inputs = [
    '<script>alert(1)</script>',
    '<img src=x onerror="alert(1)">',
    '# <img src=x onerror=alert(2)>',
    '**<img src=x onerror=alert(3)>** `<script>x</script>`',
    '```\n<script>alert(4)</script>\n```',
    '```html\n<img src=x onerror=alert(5)>',
  ];
  for (const src of inputs) {
    const html = R.md(src);
    assert.ok(!/<script/i.test(html), `script kaçmadı: ${src}`);
    assert.ok(!/<img/i.test(html), `img kaçmadı: ${src}`);
  }
  assert.ok(R.md('<script>a</script>').includes('&lt;script&gt;a&lt;/script&gt;'));
});

test('(c2) iç içe kalın/kod bozuk HTML üretmez', () => {
  const html = R.md('`a**b**c` ve **`x`** ve **kalın `kod` içinde**');
  const opens = (html.match(/<strong>/g) || []).length;
  const closes = (html.match(/<\/strong>/g) || []).length;
  assert.equal(opens, closes);
  assert.equal((html.match(/<code>/g) || []).length, (html.match(/<\/code>/g) || []).length);
  assert.ok(html.includes('<code>a**b**c</code>'), html);
  assert.ok(html.includes('<strong><code>x</code></strong>'), html);
});

test('(c3) başlık sonrası fazladan <br> üretilmez', () => {
  assert.equal(R.md('# Başlık\nmetin'), '<div class="blk"><div class="h">Başlık</div>metin</div>');
  assert.equal(R.md('metin\n## Ara\nson'), '<div class="blk">metin<div class="h">Ara</div>son</div>');
  assert.ok(!R.md('# A\n## B').includes('<br>'));
});

test('(d) boş girdi hızlı ve boş çıktı', () => {
  assert.equal(R.md(''), '');
  assert.equal(R.md(null), '');
  assert.equal(R.md(undefined), '');
});

test('(d2) 200 KB girdi hızlı işlenir (tek seferlik ve parçalı akış)', () => {
  const para = 'Bu bir paragraf, **kalın** ve `kod` içerir.\n';
  const block = '```js\nconst v = [1, 2, 3];\nconsole.log(v);\n```\n\n';
  let big = '';
  while (big.length < 200 * 1024) big += para + '\n' + block + para + '\n';
  assert.ok(big.length >= 200 * 1024);

  let t0 = Date.now();
  const full = R.md(big);
  const tFull = Date.now() - t0;
  assert.ok(full.length > 0);
  assert.ok(tFull < 2000, `tek seferlik render ${tFull} ms`);

  const chunks = [];
  for (let i = 0; i < big.length; i += 1024) chunks.push(big.slice(i, i + 1024));
  t0 = Date.now();
  const { final } = streamedHtml(chunks);
  const tStream = Date.now() - t0;
  assert.equal(final, full);
  assert.ok(tStream < 10000, `parçalı akış ${tStream} ms`);
});

test('(d3) tek satırda 200 KB ve yarım çit ile de hızlı', () => {
  const line = 'x'.repeat(200 * 1024);
  const t0 = Date.now();
  assert.ok(R.md(line).length > 200 * 1024 - 1);
  assert.ok(R.md('```\n' + line).includes('<pre class="code">'));
  assert.ok(Date.now() - t0 < 2000);
});
