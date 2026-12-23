'use strict';
// Çalıştır: node --test test/theme-ortadunya.test.js   (dual-console klasöründen)
// Orta Dünya (ortadunya) teması: liste kaydı, fx modu, CSS değişkenleri, rozet, kilit seviyesi, kontrast.
// themes.js / fx.js / progress-utils.js tarayıcı IIFE'leridir; bu yüzden kaynak metni okunup ayrıştırılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const themesSrc = read('src/ui/themes/themes.js');
const fxSrc = read('src/ui/themes/fx.js');
const extraSrc = read('src/ui/themes/themes-extra.css');
const htmlSrc = read('src/ui/index.html');

// LIST içindeki kayıt tek satırda: { id: '...', name: '...', desc: '...', badge: '...', sw: [...] }
function listEntry(id) {
  const line = themesSrc.split('\n').find((l) => new RegExp("^\\s*\\{ id: '" + id + "'").test(l));
  if (!line) return null;
  const str = (key) => {
    const r = line.match(new RegExp(key + ":\\s*(?:tr\\()?'((?:[^'\\\\]|\\\\.)*)'"));
    return r ? r[1] : undefined;
  };
  const sw = line.match(/sw:\s*\[([^\]]*)\]/);
  return {
    name: str('name'),
    desc: str('desc'),
    badge: str('badge'),
    sw: sw ? [...sw[1].matchAll(/'([^']*)'/g)].map((x) => x[1]) : [],
  };
}

// Bir seçicinin ilk { ... } gövdesi (iç içe olmayan bloklar için yeterli).
function blockOf(src, selector) {
  const i = src.indexOf(selector + ' {');
  if (i < 0) return null;
  return src.slice(i + selector.length + 2, src.indexOf('}', i));
}
function varsOf(block) {
  const out = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
// themes.test.js ile aynı WCAG yardımcıları
function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance(hex) {
  const c = hexRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const ORTA = ':root[data-theme="ortadunya"]';
const VARS = ['--bg', '--panel', '--panel2', '--border', '--text', '--muted', '--accent', '--accent2',
  '--on-accent', '--glow', '--claude-a', '--claude-b', '--gemini-a', '--gemini-b', '--gpt-a', '--gpt-b',
  '--tabard', '--aurora1', '--aurora2', '--aurora3'];

// ---- Liste kaydı ----
test('ortadunya listede doğru ad, açıklama, rozet ve 3 renkli önizleme ile var', () => {
  const t = listEntry('ortadunya');
  assert.ok(t, "'ortadunya' id'li tema yok");
  assert.equal(t.name, 'Orta Dünya');
  assert.equal(t.desc, 'Yeşil vadi, eski orman, altın ve parşömen');
  assert.equal(t.badge, 'ORTA DÜNYA');
  assert.equal(t.sw.length, 3);
  for (const c of t.sw) assert.match(c, /^#[0-9a-fA-F]{6}$/, 'geçersiz önizleme rengi ' + c);
});

test('ortadunya için fxFor fireflies modunu seçer', () => {
  assert.match(themesSrc, /id === 'ortadunya' \? 'fireflies'/);
});

// ---- fx.js: fireflies modu ----
test('fx.js fireflies modunu NEW_MODES içinde tanır, hareketsiz listeye girmez', () => {
  const m = fxSrc.match(/NEW_MODES = \[([^\]]*)\]/);
  assert.ok(m, 'NEW_MODES bulunamadı');
  assert.ok(m[1].includes("'fireflies'"), "NEW_MODES'ta 'fireflies' yok");
  const still = fxSrc.match(/STILL_MODES = \[([^\]]*)\]/)[1];
  assert.ok(!still.includes('fireflies'), 'fireflies hareketsiz modda olmamalı (azaltılmış harekette fx kapanır)');
  assert.match(fxSrc, /else if \(mode === 'fireflies'\) drawFireflies\(dt, t\)/);
});

test('fx.js fireflies seed: ateş böceği + yaprak, toplam parça 70 altında', () => {
  const ff = fxSrc.match(/mode === 'fireflies'\) \{([\s\S]*?)\n    \}/);
  assert.ok(ff, "fireflies seed bloğu yok");
  const fireflies = Number(ff[1].match(/for \(let i = 0; i < (\d+); i\+\+\) parts\.push\(spawnFirefly/)[1]);
  const leaves = Number(ff[1].match(/for \(let i = 0; i < (\d+); i\+\+\) parts\.push\(spawnLeaf/)[1]);
  assert.ok(fireflies > 0 && leaves > 0, 'ateş böceği ve yaprak sayısı tanımlı olmalı');
  assert.ok(fireflies + leaves <= 70, 'toplam parça 70 üstü: ' + (fireflies + leaves));
});

test('fx.js fireflies çizimi: ateş böceği yumuşak nabız (glow), yaprak elips ve kenar sarma var', () => {
  const start = fxSrc.indexOf('function drawFireflies');
  assert.ok(start > 0, 'drawFireflies yok');
  const body = fxSrc.slice(start, fxSrc.indexOf('// Mod çizimi', start));
  assert.match(body, /glowSprite\(FIREFLY_RGB\)/, 'ateş böceği glow sprite kullanmıyor');
  assert.match(body, /ctx\.ellipse\(/, 'yaprak elips çizilmiyor');
  assert.match(body, /if \(p\.leaf\)/, 'yaprak/ateş böceği ayrımı yok');
  assert.match(body, /ctx\.globalAlpha = 1;\s*\}/, 'globalAlpha sıfırlanmıyor');
  assert.doesNotMatch(body, /shadowBlur/, 'shadowBlur pahalı, kullanılmamalı');
});

test('fx.js embers ve diğer modların parça sayısı 90 altında kalır (fireflies dahil)', () => {
  const counts = [...fxSrc.matchAll(/for \(let i = 0; i < (\d+); i\+\+\) parts\.push\(spawn\w+/g)].map((m) => Number(m[1]));
  assert.ok(counts.length > 0);
  for (const n of counts) assert.ok(n <= 90, 'parça sayısı 90 üstü: ' + n);
});

// ---- CSS değişkenleri ----
test('ortadunya değişken bloğu themes-extra.css içinde ve tüm değişkenleri var', () => {
  const block = blockOf(extraSrc, ORTA);
  assert.ok(block, 'ortadunya değişken bloğu yok');
  const vars = varsOf(block);
  for (const v of VARS) assert.ok(vars[v], 'ortadunya değişkeni eksik: ' + v);
});

test('ortadunya bloğu temel renkleri spec ile aynı (palet)', () => {
  const vars = varsOf(blockOf(extraSrc, ORTA));
  assert.equal(vars['--bg'].toLowerCase(), '#0f1914');
  assert.equal(vars['--panel'].toLowerCase(), '#17241d');
  assert.equal(vars['--text'].toLowerCase(), '#f2e8cf');
  assert.equal(vars['--accent'].toLowerCase(), '#d9a74a');
  assert.equal(vars['--accent2'].toLowerCase(), '#6bbf73');
});

// ---- Rozet ----
test('ortadunya rozet kuralı, görünürlük ve dar ekran gizlemesi var', () => {
  assert.ok(extraSrc.includes('.badge-ortadunya {'), '.badge-ortadunya kuralı yok');
  assert.ok(extraSrc.includes(ORTA + ' .badge-ortadunya { display: inline-block; }'), 'rozet görünürlük kuralı yok');
  const mq = extraSrc.slice(extraSrc.indexOf('@media (max-width: 1000px) {', extraSrc.indexOf('.badge-ortadunya {')));
  assert.ok(mq.includes(ORTA + ' .badge-ortadunya { display: none; }'), 'dar ekranda gizleme yok');
});

test('index.html ORTA rozetini içerir ve ultima rozetinden sonra gelir', () => {
  const tag = '<span class="badge badge-ortadunya">ORTA DÜNYA</span>';
  assert.ok(htmlSrc.includes(tag), 'ORTA rozeti index.html içinde yok');
  assert.ok(htmlSrc.indexOf(tag) > htmlSrc.indexOf('<span class="badge badge-ultima">ULTIMA</span>'), 'rozet sırası yanlış');
});

// ---- CSS bölüm işaretleri, dış kaynak yok ----
test('ortadunya CSS bölümü işaretlerle sarılı ve dış kaynak/@import içermez', () => {
  const s = extraSrc.indexOf('/* ==== ORTA DUNYA ==== */');
  const e = extraSrc.indexOf('/* ==== /ORTA DUNYA ==== */');
  assert.ok(s >= 0 && e > s, 'ORTA DUNYA işaretleri eksik veya sırasız');
  const sec = extraSrc.slice(s, e);
  assert.doesNotMatch(sec, /@import|url\(\s*['"]?https?:/);
  assert.doesNotMatch(sec, /@keyframes/, 'bu temada CSS animasyonu yok');
});

// ---- Kontrast (WCAG AA) ----
test('ortadunya kontrast: text/bg, text/panel >= 4.5', () => {
  const v = varsOf(blockOf(extraSrc, ORTA));
  assert.ok(contrast(v['--text'], v['--bg']) >= 4.5, 'metin/zemin ' + contrast(v['--text'], v['--bg']).toFixed(2));
  assert.ok(contrast(v['--text'], v['--panel']) >= 4.5, 'metin/panel ' + contrast(v['--text'], v['--panel']).toFixed(2));
});

test('ortadunya kontrast: muted/panel >= 4.5', () => {
  const v = varsOf(blockOf(extraSrc, ORTA));
  assert.ok(contrast(v['--muted'], v['--panel']) >= 4.5, 'muted/panel ' + contrast(v['--muted'], v['--panel']).toFixed(2));
});

test('ortadunya kontrast: on-accent/accent ve on-accent/accent2 >= 4.5', () => {
  const v = varsOf(blockOf(extraSrc, ORTA));
  assert.ok(contrast(v['--on-accent'], v['--accent']) >= 4.5, 'on-accent/accent ' + contrast(v['--on-accent'], v['--accent']).toFixed(2));
  assert.ok(contrast(v['--on-accent'], v['--accent2']) >= 4.5, 'on-accent/accent2 ' + contrast(v['--on-accent'], v['--accent2']).toFixed(2));
});

test('ortadunya kontrast: başlık rengi (düz) / bg >= 4.5', () => {
  const v = varsOf(blockOf(extraSrc, ORTA));
  const titleBlock = extraSrc.slice(extraSrc.indexOf(':root[data-theme="ortadunya"] .brand-t,'));
  const fill = titleBlock.match(/-webkit-text-fill-color:\s*(#[0-9a-fA-F]{6})/);
  assert.ok(fill, 'başlık düz renk tanımı yok');
  assert.ok(!/background-clip:\s*text/.test(titleBlock.slice(0, 600)), 'başlıkta degrade metin (background-clip:text) olmamalı');
  assert.ok(contrast(fill[1], v['--bg']) >= 4.5, 'başlık/bg ' + contrast(fill[1], v['--bg']).toFixed(2));
});

// ---- Atmosfer ve okunabilirlik (ikinci tur) ----
const ORTA_SEC = extraSrc.slice(extraSrc.indexOf('/* ==== ORTA DUNYA ==== */'), extraSrc.indexOf('/* ==== /ORTA DUNYA ==== */')).replace(/\r\n/g, '\n');
// Bir seçicinin kuralındaki (ilk 400 karakter) belirli özelliğin 6 haneli hex değeri
function declIn(selector, prop) {
  const i = ORTA_SEC.indexOf(selector + ' {');
  assert.ok(i >= 0, 'kural yok: ' + selector);
  const m = ORTA_SEC.slice(i, i + 400).match(new RegExp('(?:^|[;{\\s])' + prop + ':\\s*(#[0-9a-fA-F]{6})'));
  assert.ok(m, 'özellik yok: ' + prop + ' @ ' + selector);
  return m[1];
}
const PANEL = '#17241d', PANEL2 = '#1f3026';

test('ortadunya okunabilirlik: placeholder/ikincil metin/pasif düğme >= 4.5 (panel ve panel2 üstünde)', () => {
  const ph = declIn(':root[data-theme="ortadunya"] ::placeholder', 'color');
  const sub = declIn(':root[data-theme="ortadunya"] .now-sub,\n:root[data-theme="ortadunya"] .muted,\n:root[data-theme="ortadunya"] small', 'color');
  const dis = declIn(':root[data-theme="ortadunya"] .btn:disabled,\n:root[data-theme="ortadunya"] .seg button:disabled', 'color');
  for (const [name, c] of [['placeholder', ph], ['ikincil', sub], ['pasif', dis]]) {
    for (const bg of [PANEL, PANEL2]) {
      assert.ok(contrast(c, bg) >= 4.5, name + ' ' + c + '/' + bg + ' = ' + contrast(c, bg).toFixed(2));
    }
  }
});

test('ortadunya seçili segment (efor/model) altın zemin + koyu metin >= 4.5', () => {
  const fg = declIn(':root[data-theme="ortadunya"] .seg button.on,\n:root[data-theme="ortadunya"] .seg button.sel', 'color');
  const bg = declIn(':root[data-theme="ortadunya"] .seg button.on,\n:root[data-theme="ortadunya"] .seg button.sel', 'background');
  assert.ok(contrast(fg, bg) >= 4.5, 'seçili segment ' + contrast(fg, bg).toFixed(2));
  assert.equal(bg.toLowerCase(), '#d9a74a');
});

test('ortadunya altın vurgu (sekme/başlık) panel üstünde >= 4.5', () => {
  assert.ok(contrast('#d9a74a', PANEL) >= 4.5);
  assert.ok(contrast('#f2d68f', PANEL) >= 4.5);
});

test('ortadunya pasif düğme opaklık düşürmez (metin kontrastı korunur)', () => {
  const i = ORTA_SEC.indexOf(':root[data-theme="ortadunya"] .btn:disabled,');
  assert.ok(i >= 0, 'pasif düğme kuralı yok');
  assert.match(ORTA_SEC.slice(i, i + 300), /opacity:\s*1;/);
});

test('ortadunya checkbox accent-color altın', () => {
  assert.match(ORTA_SEC, /input\[type=checkbox\][^{]*\{ accent-color: #d9a74a;/);
});

test('ortadunya panel yarı saydam (alfa 0.70-0.78) ve gövde şeffaf', () => {
  const m = ORTA_SEC.match(/\.panel,\n[^{]*\{\s*background-color: rgba\(23, 36, 29, ([\d.]+)\)/);
  assert.ok(m, 'panel arka plan alfası yok');
  const a = Number(m[1]);
  assert.ok(a >= 0.70 && a <= 0.78, 'alfa ' + a);
  assert.match(ORTA_SEC, /:root\[data-theme="ortadunya"\] body \{ background: transparent; \}/);
});

test('ortadunya boş sahne paneli (.empty) daha saydam; metin kontrastı en kötü arka planda >= 4.5', () => {
  const m = ORTA_SEC.match(/\.panel:has\(\.empty\) \{\s*background-color: rgba\(23, 36, 29, ([\d.]+)\)/);
  assert.ok(m, 'boş sahne paneli kuralı yok');
  const a = Number(m[1]);
  assert.ok(a >= 0.22 && a <= 0.32, 'boş sahne alfası ' + a);
  // Sahnenin en açık yüzeyi (#2f4a38) ve altın ufuk ışığı (~#4a4d35) üstüne karışım
  const mix = (over, al) => '#' + [0, 2, 4].map((i) => {
    const p = parseInt(PANEL.slice(1 + i, 3 + i), 16), o = parseInt(over.slice(1 + i, 3 + i), 16);
    return Math.round(p * al + o * (1 - al)).toString(16).padStart(2, '0');
  }).join('');
  const worst = ['#2f4a38', '#4a4d35'];
  for (const s of worst) {
    const bgPanel = mix(s, 0.74), bgEmpty = mix(s, a);
    assert.ok(contrast('#f2e8cf', bgPanel) >= 4.5 && contrast('#aeb79e', bgPanel) >= 4.5, 'panel metin ' + bgPanel);
    assert.ok(contrast('#aeb79e', bgEmpty) >= 4.5, 'boş ekran ikincil metin ' + bgEmpty + ' ' + contrast('#aeb79e', bgEmpty).toFixed(2));
    assert.ok(contrast('#f2e8cf', bgEmpty) >= 4.5, 'boş ekran metin ' + bgEmpty);
  }
});

test('ortadunya metin alanları (textarea/input) katı koyu zemin ve açık metin', () => {
  const i = ORTA_SEC.indexOf(':root[data-theme="ortadunya"] textarea,');
  assert.ok(i >= 0, 'metin alanı kuralı yok');
  const block = ORTA_SEC.slice(i, ORTA_SEC.indexOf('}', i));
  assert.match(block, /background: #0f1914;/);
  assert.ok(contrast('#f2e8cf', '#0f1914') >= 4.5);
});

test('ortadunya sahne: uzak/orta/yakın dağ dolguları açık ve ufuk ışığı belirgin', () => {
  assert.ok(ORTA_SEC.includes("fill='%232f4a38'"), 'uzak dağ dolgusu');
  assert.ok(ORTA_SEC.includes("fill='%2324402d'"), 'orta dağ dolgusu');
  assert.ok(ORTA_SEC.includes("fill='%231a3022'"), 'yakın orman dolgusu');
  assert.ok(ORTA_SEC.includes("stop-color='%23f2d68f' stop-opacity='.60'"), 'ufuk ışığı belirgin değil');
});

test('ortadunya panel üst kenarında parlak altın çizgi (inset)', () => {
  assert.match(ORTA_SEC, /box-shadow: inset 0 1px 0 #e8c15f,/);
});

test('ortadunya sahne katmanı: body::before sabit, arka planda (z-index -1), tıklamayı engellemez', () => {
  const i = ORTA_SEC.indexOf(':root[data-theme="ortadunya"] body::before {');
  assert.ok(i >= 0, 'sahne katmanı yok');
  const block = ORTA_SEC.slice(i, ORTA_SEC.indexOf('}', i));
  assert.match(block, /position:\s*fixed/);
  assert.match(block, /z-index:\s*-1/);
  assert.match(block, /pointer-events:\s*none/);
  assert.match(block, /url\("data:image\/svg\+xml,/);
});

test('ortadunya canvas (#fx) içeriğin altında; sekme başlıklarını örtmez', () => {
  assert.match(ORTA_SEC, /:root\[data-theme="ortadunya"\] #fx \{ z-index: -1; \}/);
});

test('ortadunya üst çubuk dağ silüeti eski koyu renk değil, yeni dolgu', () => {
  assert.ok(ORTA_SEC.includes("fill='%23243829'"), 'uzak dağ dolgusu güncellenmedi');
  assert.ok(!ORTA_SEC.includes("fill='%231F3026'"), 'eski uzak dağ dolgusu duruyor');
});

// ---- Tasarım turu 3: tutarlılık, atmosfer, birincil düğme, özel kontroller ----
test('ortadunya birincil düğme: tekil altın dolgu + koyu metin >= 4.5 (degrade yok)', () => {
  const i = ORTA_SEC.indexOf(':root[data-theme="ortadunya"] .btn.primary {');
  assert.ok(i >= 0, 'birincil düğme kuralı yok');
  const block = ORTA_SEC.slice(i, ORTA_SEC.indexOf('}', i));
  assert.match(block, /linear-gradient\(180deg, #e2c170, #b78d39\)/);
  assert.match(block, /color: #121a14;/);
  assert.ok(contrast('#121a14', '#e2c170') >= 4.5, 'koyu metin/açık altın ' + contrast('#121a14', '#e2c170').toFixed(2));
  assert.ok(contrast('#121a14', '#b78d39') >= 4.5, 'koyu metin/koyu altın ' + contrast('#121a14', '#b78d39').toFixed(2));
});

test('ortadunya ikincil/pasif metin #b7c7b5 hem panel hem panel2 üstünde >= 4.5', () => {
  for (const bg of [PANEL, PANEL2]) {
    assert.ok(contrast('#b7c7b5', bg) >= 4.5, '#b7c7b5/' + bg + ' ' + contrast('#b7c7b5', bg).toFixed(2));
  }
  assert.match(ORTA_SEC, /::placeholder \{ color: #b7c7b5;/);
  assert.match(ORTA_SEC, /\.btn:disabled,\n[^{]*\{\s*opacity: 1;\s*color: #b7c7b5;/);
});

test('ortadunya gönderim kutusu ve sohbet paneli yarı saydam (alfa 0.70-0.80), blur yok', () => {
  const m = ORTA_SEC.match(/\.send-all,\n[^{]*\{\s*background: rgba\(23, 36, 29, ([\d.]+)\)/);
  assert.ok(m, 'gönderim kutusu arka planı yok');
  assert.ok(Number(m[1]) >= 0.70 && Number(m[1]) <= 0.80, 'alfa ' + m[1]);
  assert.doesNotMatch(ORTA_SEC, /backdrop-filter/);
});

test('ortadunya başlık seçicileri: ayar/sohbet/lobi başlıkları da serif ve düz renk', () => {
  for (const sel of ['.settings-sec-t', '.chat-h', '.lobi-title', '.tab .lbl']) {
    assert.ok(ORTA_SEC.includes(':root[data-theme="ortadunya"] ' + sel), 'serif başlık seçicisi eksik: ' + sel);
  }
  assert.match(ORTA_SEC, /letter-spacing: \.05em;/);
});

test('ortadunya ufuk fenerleri ve ek sis bandı sahnede var (dağ dolguları korunur)', () => {
  assert.ok(ORTA_SEC.includes("<circle cx='880' cy='440'"), 'fener yok');
  assert.ok(ORTA_SEC.includes("<rect y='470' width='1600' height='90' fill='url(%23f)'/>"), 'sis bandı yok');
});

test('ortadunya özel onay kutusu: appearance none ve altın işaretli durum', () => {
  assert.match(ORTA_SEC, /input\[type=checkbox\],\n:root\[data-theme="ortadunya"\] input\[type=radio\] \{\s*-webkit-appearance: none; appearance: none;/);
  assert.match(ORTA_SEC, /input\[type=checkbox\]:checked \{ background: #d9a74a;/);
});

test('ortadunya zemin çizgisi arka plana yakın (mascots.js TEMA_ZEMIN)', () => {
  const mascotsSrc = read('src/ui/characters/mascots.js');
  const m = mascotsSrc.match(/ortadunya: \{ zemin: '(#[0-9a-fA-F]{6})', cizgi: '(#[0-9a-fA-F]{6})'/);
  assert.ok(m, 'ortadunya zemin girdisi yok');
  assert.ok(contrast(m[2], m[1]) < 1.3, 'çizgi zemine çok uzak: ' + contrast(m[2], m[1]).toFixed(2));
});

// ---- Tur 3b: boş sahne saydamlığı, sekme/rozet/segment, emoji filtresi, karakter gölgesi ----
test('ortadunya boş sahne: panel saydam, mesaj kabı şeffaf, metin plaketi koyu (>= 4.5 en kötü zeminde)', () => {
  assert.match(ORTA_SEC, /\.panel:has\(\.empty\) \.messages \{ background: transparent; \}/);
  const m = ORTA_SEC.match(/\.panel:has\(\.empty\) \.empty p \{\s*opacity: 1; color: #b7c7b5; background: rgba\(15, 25, 20, ([\d.]+)\)/);
  assert.ok(m, 'boş sahne metin plaketi yok');
  const a = Number(m[1]);
  // Ufuk ışığının parlak merkezi (#9c9263 civarı) üstüne plaket karışımı
  const over = '#9c9263';
  const mixed = '#' + [0, 2, 4].map((i) => {
    const p = parseInt('#0f1914'.slice(1 + i, 3 + i), 16), o = parseInt(over.slice(1 + i, 3 + i), 16);
    return Math.round(p * a + o * (1 - a)).toString(16).padStart(2, '0');
  }).join('');
  assert.ok(contrast('#b7c7b5', mixed) >= 4.5, 'plaket metin ' + mixed + ' ' + contrast('#b7c7b5', mixed).toFixed(2));
  assert.ok(contrast('#f2e8cf', mixed) >= 4.5, 'plaket ana metin ' + contrast('#f2e8cf', mixed).toFixed(2));
});

test('ortadunya aktif sekme: koyu orman + altın çerçeve, metin #f0d78c >= 4.5 (panel üstünde)', () => {
  const i = ORTA_SEC.indexOf(':root[data-theme="ortadunya"] .tab.active {');
  assert.ok(i >= 0, 'aktif sekme kuralı yok');
  const block = ORTA_SEC.slice(i, ORTA_SEC.indexOf('}', i));
  assert.match(block, /background: rgba\(201, 168, 92, \.16\);/);
  assert.match(block, /border: 1px solid #c9a85c;/);
  assert.match(block, /color: #f0d78c;/);
  // .16 altın karışımı panel üstünde
  const mixed = '#' + [0, 2, 4].map((k) => {
    const p = parseInt(PANEL.slice(1 + k, 3 + k), 16), o = parseInt('c9a85c'.slice(k, k + 2), 16);
    return Math.round(p * 0.84 + o * 0.16).toString(16).padStart(2, '0');
  }).join('');
  assert.ok(contrast('#f0d78c', mixed) >= 4.5, 'aktif sekme metin ' + contrast('#f0d78c', mixed).toFixed(2));
});

test('ortadunya rozet: düz altın zemin #c9a85c, koyu metin >= 4.5, degrade yok', () => {
  assert.match(ORTA_SEC, /:root\[data-theme="ortadunya"\] \.badge-ortadunya \{ background: #c9a85c; color: #121a14;/);
  assert.ok(contrast('#121a14', '#c9a85c') >= 4.5, 'rozet ' + contrast('#121a14', '#c9a85c').toFixed(2));
});

test('ortadunya segment: pasif etiket #b8c4b4 panel ve panel2 üstünde >= 4.5; seçili altın kenar', () => {
  assert.match(ORTA_SEC, /:root\[data-theme="ortadunya"\] \.seg button \{ color: #b8c4b4; \}/);
  for (const bg of [PANEL, PANEL2]) assert.ok(contrast('#b8c4b4', bg) >= 4.5, '#b8c4b4/' + bg + ' ' + contrast('#b8c4b4', bg).toFixed(2));
  assert.match(ORTA_SEC, /\.seg button\.on,\n:root\[data-theme="ortadunya"\] \.seg button\.sel \{ border: 1px solid #c9a85c; \}/);
});

test('ortadunya emoji filtresi yalnız sekme ikonunda (etiket ve düğme zemini etkilenmez)', () => {
  assert.match(ORTA_SEC, /\.tab \.ico \{\s*filter: grayscale\(\.55\) sepia\(\.75\) hue-rotate\(8deg\) saturate\(1\.1\);/);
  assert.doesNotMatch(ORTA_SEC, /#topbar \.btn[^{]*\{[^}]*filter:/, 'düğme geneline filtre uygulanmamalı');
});

test('ortadunya karakter sahnesi: canvas drop-shadow (boş sahne), Harici beyin satırı ayırıcı çizgili', () => {
  assert.match(ORTA_SEC, /\.panel:has\(\.empty\) \.slot-big canvas \{\s*filter: drop-shadow\(0 6px 10px rgba\(0, 0, 0, \.45\)\);/);
  assert.match(ORTA_SEC, /\.pt-mark \{\s*padding: 6px 10px 0; margin-top: 6px; border-top: 1px solid rgba\(201, 168, 92, \.14\);/);
});

// ---- Piksel ikonlar ve yerel düzeltmeler (theme-ortadunya.css + theme-ortadunya-art.css); sahne themes-extra.css'te kalır ----
require('./pixel-theme-helper')('ortadunya', { panel: '#17241d', metinler: ['#f2e8cf', '#c6d1c0'] });

// ---- Piksel katman (theme-ortadunya.css + theme-ortadunya-art.css) ----
const pikselTest = require('./pixel-theme-helper');
pikselTest('ortadunya', { panel: '#141f19', metinler: ['#f2e8cf', '#c6d1c0', '#d5dfcf'], birincil: ['#d9a74a', '#121a14'] });

// ---- Sahne üreticisi: sanat dosyası tools/pixel-themes/ortadunya.js ile aynı yapıda ----
test('ortadunya sanat dosyası üreticiden: sahne, yol, duvar, şerit, köşe ve tabela var', () => {
  const sanat = read('src/ui/themes/theme-ortadunya-art.css');
  for (const v of ['--pk-sahne', '--pk-yol', '--pk-duvar', '--pk-serit', '--pk-kose-ust-sol', '--pk-kose-alt-sag', '--pk-plak', '--pk-tabela', '--pk-tabela-g', '--pi-oynat', '--pi-duraklat']) {
    assert.ok(sanat.includes('  ' + v + ': '), 'eksik: ' + v);
  }
});
