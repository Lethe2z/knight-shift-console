'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// themes.js tarayıcıda çalışır (window/document ister); bu yüzden dosya metni okunup LIST ayrıştırılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const themesSrc = fs.readFileSync(path.join(ROOT, 'src/ui/themes/themes.js'), 'utf8');
const stylesSrc = fs.readFileSync(path.join(ROOT, 'src/ui/app/styles.css'), 'utf8');
const extraSrc = fs.readFileSync(path.join(ROOT, 'src/ui/themes/themes-extra.css'), 'utf8');
const sadeSrc = fs.readFileSync(path.join(ROOT, 'src/ui/themes/theme-plain.css'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'src/ui/index.html'), 'utf8');

// LIST içindeki her kayıt tek satırda: { id: '...', name: '...', desc: '...', ... sw: [...] }
function parseList(src) {
  const start = src.indexOf('const LIST = [');
  const end = src.indexOf('];', start);
  assert.ok(start >= 0 && end > start, 'LIST dizisi bulunamadı');
  const body = src.slice(start, end);
  const entries = [];
  for (const line of body.split('\n')) {
    const m = line.match(/^\s*\{ id: '([^']+)'/);
    if (!m) continue;
    const str = (key) => {
      const r = line.match(new RegExp(key + ":\\s*(?:tr\\()?'((?:[^'\\\\]|\\\\.)*)'"));
      return r ? r[1].replace(/\\'/g, "'") : undefined;
    };
    const sw = line.match(/sw:\s*\[([^\]]*)\]/);
    entries.push({
      id: m[1],
      name: str('name'),
      desc: str('desc'),
      badge: str('badge'),
      sw: sw ? [...sw[1].matchAll(/'([^']*)'/g)].map((x) => x[1]) : [],
    });
  }
  return entries;
}

const LIST = parseList(themesSrc);

test('tema listesi boş değil ve cthulhu kaydı var', () => {
  assert.ok(LIST.length > 0);
  const cth = LIST.find((t) => t.id === 'cthulhu');
  assert.ok(cth, "'cthulhu' id'li tema yok");
  assert.equal(cth.name, 'Cthulhu');
});

test('tema id değerleri benzersiz', () => {
  const ids = LIST.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, 'yinelenen id var: ' + ids.join(', '));
});

test('her temanın ad ve açıklaması var', () => {
  for (const t of LIST) {
    assert.ok(t.name && t.name.trim(), t.id + ': ad boş');
    assert.ok(t.desc && t.desc.trim(), t.id + ': açıklama boş');
  }
});

test('her temanın önizleme için 3 renkli sw dizisi var', () => {
  for (const t of LIST) {
    assert.equal(t.sw.length, 3, t.id + ': sw 3 renk olmalı');
    for (const c of t.sw) {
      assert.match(c, /^#[0-9a-fA-F]{6}$/, t.id + ': geçersiz renk ' + c);
    }
  }
});

test('gece dışındaki her temanın styles.css veya themes-extra.css içinde kendi :root[data-theme] bloğu var', () => {
  for (const t of LIST) {
    if (t.id === 'gece') continue; // varsayılan tema :root bloğunda tanımlı
    const sel = ':root[data-theme="' + t.id + '"]';
    assert.ok(stylesSrc.includes(sel) || extraSrc.includes(sel) || sadeSrc.includes(sel), t.id + ' için CSS bloğu yok');
  }
});

test('cthulhu teması için fxFor derin deniz modunu seçer', () => {
  assert.match(themesSrc, /id === 'cthulhu' \? 'deep'/);
});

test('steampunk kaydı var, adı ve rozeti doğru', () => {
  const stp = LIST.find((t) => t.id === 'steampunk');
  assert.ok(stp, "'steampunk' id'li tema yok");
  assert.equal(stp.name, 'Steampunk');
  assert.match(themesSrc, /id: 'steampunk'[^\n]*badge: 'STEAM'/);
});

test('steampunk teması için fxFor buhar modunu seçer', () => {
  assert.match(themesSrc, /id === 'steampunk' \? 'steam'/);
});

test('steampunk için styles.css değişken blokları ve rozet kuralı var', () => {
  assert.ok(stylesSrc.includes(':root[data-theme="steampunk"] {'), 'steampunk değişken bloğu yok');
  for (const v of ['--bg', '--panel', '--panel2', '--border', '--text', '--muted', '--accent', '--accent2',
    '--on-accent', '--glow', '--claude-a', '--claude-b', '--gemini-a', '--gemini-b', '--gpt-a', '--gpt-b',
    '--tabard', '--aurora1', '--aurora2', '--aurora3']) {
    const block = stylesSrc.slice(stylesSrc.indexOf(':root[data-theme="steampunk"] {'));
    assert.ok(block.slice(0, block.indexOf('}')).includes(v + ':'), 'steampunk değişkeni eksik: ' + v);
  }
  assert.ok(stylesSrc.includes('.badge-steam {'), '.badge-steam kuralı yok');
  assert.ok(stylesSrc.includes('/* ==== Steampunk teması'), 'steampunk CSS bölümü yok');
});

test('index.html steampunk rozetini içerir', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/ui/index.html'), 'utf8');
  assert.ok(html.includes('<span class="badge badge-steam">STEAM</span>'), 'STEAM rozeti yok');
});

test('cyberpunk kaydı var, adı ve rozeti doğru', () => {
  const cyb = LIST.find((t) => t.id === 'cyberpunk');
  assert.ok(cyb, "'cyberpunk' id'li tema yok");
  assert.equal(cyb.name, 'Cyberpunk');
  assert.match(themesSrc, /id: 'cyberpunk'[^\n]*badge: 'CYBER'/);
});

// ---- Ek 10 tema (Tasarım 3) + 2 tema (col, galaksi) ----
const NEW_THEMES = {
  ay: { name: 'Ay Işığı', badge: 'AY', fx: 'moon' },
  sakura: { name: 'Sakura', badge: 'SAKURA', fx: 'petals' },
  mercan: { name: 'Mercan Resifi', badge: 'MERCAN', fx: 'reef' },
  vaha: { name: 'Çöl Vahası', badge: 'VAHA', fx: 'dust' },
  terminal: { name: 'Retro Terminal', badge: 'TTY', fx: 'rain' },
  wukong: { name: 'Wukong', badge: 'WUKONG', fx: 'goldcloud' },
  borealis: { name: 'Kutup Işığı', badge: 'AURORA', fx: 'stars' },
  murekkep: { name: 'Mürekkep', badge: 'SUMI', fx: 'none' },
  semavi: { name: 'Semavi', badge: 'SEMAVI', fx: 'cloud' },
  kozmik: { name: 'Kozmik', badge: 'KOZMIK', fx: 'cosmos' },
  col: { name: 'Çöl Gezegeni', badge: 'COL', fx: 'sandstorm' },
  galaksi: { name: 'Galaksi Savaşı', badge: 'GALAKSI', fx: 'hyperspace' },
  ultima: { name: 'Ultima Diyarı', badge: 'ULTIMA', fx: 'embers' },
};
// Rozet sınıfı: badge adının küçük harfli hali (AURORA -> badge-aurora)
const BADGE_CLASS = {
  ay: 'badge-ay', sakura: 'badge-sakura', mercan: 'badge-mercan', vaha: 'badge-vaha', terminal: 'badge-tty',
  wukong: 'badge-wukong', borealis: 'badge-aurora', murekkep: 'badge-sumi', semavi: 'badge-semavi', kozmik: 'badge-kozmik',
  col: 'badge-col', galaksi: 'badge-galaksi', ultima: 'badge-ultima',
};
const VARS = ['--bg', '--panel', '--panel2', '--border', '--text', '--muted', '--accent', '--accent2',
  '--on-accent', '--glow', '--claude-a', '--claude-b', '--gemini-a', '--gemini-b', '--gpt-a', '--gpt-b',
  '--tabard', '--aurora1', '--aurora2', '--aurora3'];

// Bir seçicinin ilk { ... } gövdesini döndürür (iç içe olmayan bloklar için yeterli).
function blockOf(src, selector) {
  const i = src.indexOf(selector + ' {');
  if (i < 0) return null;
  return src.slice(i, src.indexOf('}', i));
}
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
function varsOf(block) {
  const out = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

test('ek 13 tema listede var, toplam 33 tema, adları ve rozetleri doğru', () => {
  assert.equal(LIST.length, 33, 'toplam tema sayısı 33 olmalı');
  for (const [id, info] of Object.entries(NEW_THEMES)) {
    const t = LIST.find((x) => x.id === id);
    assert.ok(t, id + ' listede yok');
    assert.equal(t.name, info.name, id + ' adı');
    assert.equal(t.badge, info.badge, id + ' rozet adı');
  }
});

test('ek temalar için fxFor doğru FX modunu seçer', () => {
  for (const [id, info] of Object.entries(NEW_THEMES)) {
    if (info.fx === 'none') continue;
    assert.match(themesSrc, new RegExp("id === '" + id + "' \\? '" + info.fx + "'"), id + ' -> ' + info.fx);
  }
});

test('ek temaların değişken blokları themes-extra.css içinde ve tüm değişkenleri var', () => {
  for (const id of Object.keys(NEW_THEMES)) {
    const block = blockOf(extraSrc, ':root[data-theme="' + id + '"]');
    assert.ok(block, id + ' değişken bloğu yok');
    const vars = varsOf(block);
    for (const v of VARS) assert.ok(vars[v], id + ' değişkeni eksik: ' + v);
  }
});

test('ek temaların rozet kuralı, görünürlük ve dar ekran gizlemesi var', () => {
  for (const id of Object.keys(NEW_THEMES)) {
    const cls = BADGE_CLASS[id];
    assert.ok(extraSrc.includes('.' + cls + ' {'), '.' + cls + ' kuralı yok');
    assert.ok(extraSrc.includes(':root[data-theme="' + id + '"] .' + cls), id + ' rozet görünürlük kuralı yok');
  }
  assert.match(extraSrc, /@media \(max-width: 1000px\)/);
});

test('index.html ek rozetlerin hepsini içerir ve themes-extra.css bağlı', () => {
  for (const [id, info] of Object.entries(NEW_THEMES)) {
    const tag = '<span class="badge ' + BADGE_CLASS[id] + '">' + info.badge + '</span>';
    assert.ok(htmlSrc.includes(tag), id + ' rozeti index.html içinde yok');
  }
  assert.ok(htmlSrc.includes('href="themes/themes-extra.css"'), 'themes-extra.css bağlı değil');
});

test('ek temalar kontrast eşiğini geçer (metin/zemin >= 4.5, muted/panel >= 4.5, on-accent/accent >= 3)', () => {
  for (const id of Object.keys(NEW_THEMES)) {
    const v = varsOf(blockOf(extraSrc, ':root[data-theme="' + id + '"]'));
    assert.ok(contrast(v['--text'], v['--panel']) >= 4.5, id + ' metin/panel kontrastı düşük: ' + contrast(v['--text'], v['--panel']).toFixed(2));
    assert.ok(contrast(v['--text'], v['--bg']) >= 4.5, id + ' metin/zemin kontrastı düşük');
    assert.ok(contrast(v['--muted'], v['--panel']) >= 4.5, id + ' muted/panel kontrastı düşük: ' + contrast(v['--muted'], v['--panel']).toFixed(2));
    assert.ok(contrast(v['--on-accent'], v['--accent']) >= 3, id + ' on-accent/accent kontrastı düşük: ' + contrast(v['--on-accent'], v['--accent']).toFixed(2));
  }
});

test('ek temalar için azaltılmış hareket kuralı var', () => {
  assert.match(extraSrc, /@media \(prefers-reduced-motion: reduce\)/);
});

test('tema menüsünde kilit yok: her tema seçilebilir', () => {
  assert.doesNotMatch(themesSrc, /🔒|locked|Seviye/);
});

test('cyberpunk teması için fxFor siber modu seçer', () => {
  assert.match(themesSrc, /id === 'cyberpunk' \? 'cyber'/);
});

test('cyberpunk için styles.css değişken blokları ve rozet kuralı var', () => {
  assert.ok(stylesSrc.includes(':root[data-theme="cyberpunk"] {'), 'cyberpunk değişken bloğu yok');
  for (const v of ['--bg', '--panel', '--panel2', '--border', '--text', '--muted', '--accent', '--accent2',
    '--on-accent', '--glow', '--claude-a', '--claude-b', '--gemini-a', '--gemini-b', '--gpt-a', '--gpt-b',
    '--tabard', '--aurora1', '--aurora2', '--aurora3']) {
    const block = stylesSrc.slice(stylesSrc.indexOf(':root[data-theme="cyberpunk"] {'));
    assert.ok(block.slice(0, block.indexOf('}')).includes(v + ':'), 'cyberpunk değişkeni eksik: ' + v);
  }
  assert.ok(stylesSrc.includes('.badge-cyber {'), '.badge-cyber kuralı yok');
  assert.ok(stylesSrc.includes('/* ==== Cyberpunk teması'), 'cyberpunk CSS bölümü yok');
});

test('index.html cyberpunk rozetini içerir', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/ui/index.html'), 'utf8');
  assert.ok(html.includes('<span class="badge badge-cyber">CYBER</span>'), 'CYBER rozeti yok');
});

// ---- Çöl Gezegeni (col) ve Galaksi Savaşı (galaksi) ----
const fxSrc = fs.readFileSync(path.join(ROOT, 'src/ui/themes/fx.js'), 'utf8');

test('col ve galaksi listede doğru ad, açıklama ve rozetle var', () => {
  const col = LIST.find((t) => t.id === 'col');
  const gal = LIST.find((t) => t.id === 'galaksi');
  assert.equal(col.name, 'Çöl Gezegeni');
  assert.equal(col.desc, 'Kum fırtınası, iki ay');
  assert.equal(col.badge, 'COL');
  assert.equal(gal.name, 'Galaksi Savaşı');
  assert.equal(gal.desc, 'Derin uzay, ışık çizgileri');
  assert.equal(gal.badge, 'GALAKSI');
});

test('fxFor col -> sandstorm, galaksi -> hyperspace', () => {
  assert.match(themesSrc, /id === 'col' \? 'sandstorm'/);
  assert.match(themesSrc, /id === 'galaksi' \? 'hyperspace'/);
});

test('fx.js iki yeni modu tanır, azaltılmış harekette tek kare çizer', () => {
  assert.match(fxSrc, /NEW_MODES = \[[^\]]*'sandstorm'[^\]]*'hyperspace'\]/);
  assert.match(fxSrc, /STILL_MODES = \['sandstorm', 'hyperspace'\]/);
  assert.match(fxSrc, /const isStill = \(\) => reducedMotion\(\) && STILL_MODES/);
  assert.match(fxSrc, /if \(mode === 'sandstorm'\) drawSandstorm|else if \(mode === 'sandstorm'\) drawSandstorm/);
  assert.match(fxSrc, /else if \(mode === 'hyperspace'\) drawHyperspace/);
  // Döngü, hareketsiz modda çalışmaz
  assert.match(fxSrc, /!document\.hidden && !isStill\(\);/);
});

test('fx.js yeni modlar parça sayısı en çok 90', () => {
  const counts = [...fxSrc.matchAll(/for \(let i = 0; i < (\d+); i\+\+\) parts\.push\(spawn(Grain|Star)/g)].map((m) => Number(m[1]));
  assert.equal(counts.length, 2, 'sandstorm ve hyperspace için parça döngüsü olmalı');
  for (const n of counts) assert.ok(n <= 90, 'parça sayısı 90 üstü: ' + n);
});

test('col ve galaksi için değişken blokları, rozet ve kontrast eşiği extra.css ve testte', () => {
  for (const id of ['col', 'galaksi']) {
    assert.ok(extraSrc.includes(':root[data-theme="' + id + '"] {'), id + ' değişken bloğu yok');
  }
  assert.ok(extraSrc.includes('.badge-col {'), '.badge-col kuralı yok');
  assert.ok(extraSrc.includes('.badge-galaksi {'), '.badge-galaksi kuralı yok');
  assert.ok(htmlSrc.includes('<span class="badge badge-col">COL</span>'), 'COL rozeti index.html içinde yok');
  assert.ok(htmlSrc.includes('<span class="badge badge-galaksi">GALAKSI</span>'), 'GALAKSI rozeti index.html içinde yok');
});

// ---- Ultima Diyarı (ultima): ortaçağ teması, ember efekti, yazı tipi ve tema-özel kurallar ----
test('ultima listede doğru ad, açıklama, rozet ve önizleme renkleriyle var', () => {
  const u = LIST.find((t) => t.id === 'ultima');
  assert.ok(u, "'ultima' id'li tema yok");
  assert.equal(u.name, 'Ultima Diyarı');
  assert.equal(u.desc, 'Ortaçağ fantezi diyarı, parşömen ve altın');
  assert.equal(u.badge, 'ULTIMA');
  assert.deepEqual(u.sw, ['#1c110a', '#c9a04a', '#2f8f5b']);
});

test('fxFor ultima -> embers, fx.js embers modunu tanır ve parça sayısı 90 altında', () => {
  assert.match(themesSrc, /id === 'ultima' \? 'embers'/);
  assert.match(fxSrc, /NEW_MODES = \['embers',/);
  assert.match(fxSrc, /else if \(mode === 'embers'\) \{\s*for \(let i = 0; i < (\d+); i\+\+\) parts\.push\(spawnEmber/);
  const n = Number(fxSrc.match(/mode === 'embers'\) \{\s*for \(let i = 0; i < (\d+); i\+\+\) parts\.push\(spawnEmber/)[1]);
  assert.ok(n > 0 && n <= 90, 'ember parça sayısı 90 üstü: ' + n);
  assert.match(fxSrc, /else if \(mode === 'embers'\) drawEmbers\(dt, t\)/);
});

test('ultima için index.html rozeti ve themes-extra.css yazı/kenar kuralları var', () => {
  assert.ok(htmlSrc.includes('<span class="badge badge-ultima">ULTIMA</span>'), 'ULTIMA rozeti yok');
  assert.ok(extraSrc.includes(':root[data-theme="ultima"] .badge-ultima { display: inline-block; }'), 'ultima rozet görünürlüğü yok');
  assert.ok(extraSrc.includes('.badge-ultima {'), '.badge-ultima kuralı yok');
  assert.match(extraSrc, /:root\[data-theme="ultima"\] \.brand-t \{ animation: ultima-torch/);
  assert.match(extraSrc, /@keyframes ultima-torch/);
  // Serif başlık yığını: dışarıdan font indirilmez
  assert.match(extraSrc, /:root\[data-theme="ultima"\] \.h,[\s\S]*?font-family: 'Palatino Linotype'/);
  assert.doesNotMatch(extraSrc.slice(extraSrc.indexOf('ultima'), extraSrc.indexOf('ultima') + 6000), /@import|url\(https?:/);
  // Azaltılmış hareket: ultima süreli parıltısı kapanır
  const rm = extraSrc.slice(extraSrc.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.ok(rm.includes(':root[data-theme="ultima"] .brand-t { animation: none; }'), 'reduced-motion kuralı yok');
});
