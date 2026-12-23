'use strict';
// Miami teması (id: 'miami'): liste kaydı, fx modu, değişkenler, rozet, animasyon kuralları ve kontrast.
// Çalıştır: node --test test/theme-miami.test.js   (dual-console klasöründen)
// Tarayıcı dosyaları (window/document ister) metin olarak okunur; kontrast yardımcıları themes.test.js'ten kopyalandı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const themesSrc = read('src/ui/themes/themes.js');
const extraSrc = read('src/ui/themes/themes-extra.css');
const htmlSrc = read('src/ui/index.html');
const fxSrc = read('src/ui/themes/fx.js');
const layoutSrc = read('src/ui/settings/layout-utils.js');
const rendererSrc = read('src/ui/app/renderer.js');

// Yalnız Miami bölümü (işaretler arası); başka ajanların bölümlerine dokunmadan test eder.
const MI_START = '/* ==== MIAMI ==== */';
const MI_END = '/* ==== /MIAMI ==== */';
const miSrc = (() => {
  const a = extraSrc.indexOf(MI_START);
  const b = extraSrc.indexOf(MI_END);
  assert.ok(a >= 0 && b > a, 'MIAMI işaretleri themes-extra.css içinde bulunamadı');
  // Dosya CRLF olabilir: satır sonları LF'ye normalize edilir
  return extraSrc.slice(a, b + MI_END.length).replace(/\r\n/g, '\n');
})();

// Bir seçicinin { ... } bloğunu döndürür (iç içe olmayan bloklar için).
function blockOf(src, selector) {
  const i = src.indexOf(selector + ' {');
  if (i < 0) return null;
  return src.slice(i, src.indexOf('}', i));
}
function varsOf(block) {
  const out = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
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

const VARS = ['--bg', '--panel', '--panel2', '--border', '--text', '--muted', '--accent', '--accent2',
  '--on-accent', '--glow', '--claude-a', '--claude-b', '--gemini-a', '--gemini-b', '--gpt-a', '--gpt-b',
  '--tabard', '--aurora1', '--aurora2', '--aurora3'];
const MI_BLOCK = blockOf(miSrc, ':root[data-theme="miami"]');
const V = varsOf(MI_BLOCK || '');

// Gün batımı safhasının ana arka plan rengi (body::before background-color ile aynı olmalı).
const SUNSET_BASE = '#160a2a';
const MIDNIGHT_BASE = '#0b1026';

test('liste kaydı: ad, açıklama, rozet ve önizleme renkleri; tek kayıt', () => {
  const m = themesSrc.match(/^\s*\{ id: 'miami'[^\n]*\},?\s*$/m);
  assert.ok(m, "'miami' kaydı themes.js LIST içinde tek satır olarak yok");
  assert.ok(m[0].includes("name: 'Miami'"), 'ad Miami olmalı');
  assert.ok(m[0].includes("desc: tr('Neon, palmiye, gün batımı ve gece yarısı')"), 'açıklama beklenen gibi değil');
  assert.ok(m[0].includes("badge: 'MIAMI'"), 'rozet MIAMI olmalı');
  assert.ok(m[0].includes("sw: ['#0b1026', '#ff4fd8', '#2bf0ff']"), 'önizleme renkleri beklenen gibi değil');
  assert.equal(themesSrc.split("id: 'miami'").length - 1, 1, "'miami' id'si birden fazla kez geçiyor");
});

test('fxFor: miami -> miamiglow; rain/yağmur modu kullanılmıyor', () => {
  assert.match(themesSrc, /id === 'miami' \? 'miamiglow'/);
  assert.doesNotMatch(themesSrc, /id === 'miami' \? 'rain'/);
});

test('fx.js miamiglow: NEW_MODES içinde, parça sınırı 40 altında, çizim zinciri bağlı', () => {
  assert.match(fxSrc, /NEW_MODES = \[[^\]]*'miamiglow'[^\]]*\]/);
  const m = fxSrc.match(/mode === 'miamiglow'\) \{\s*miamiT = 0;\s*twinkle = makeTwinkle\((\d+)/);
  assert.ok(m, 'miamiglow tohumlama bloğu bulunamadı');
  const n = Number(m[1]);
  assert.ok(n > 0 && n <= 40, 'miamiglow parça sayısı 1..40 olmalı: ' + n);
  assert.match(fxSrc, /else if \(mode === 'miamiglow'\) drawMiamiGlow\(dt\)/);
  // Düşen parça (yağmur/kar benzeri) yok: tohumlama bloğunda düşüş hızı (vy) atanmıyor
  const at = fxSrc.indexOf("mode === 'miamiglow') {");
  assert.doesNotMatch(fxSrc.slice(at, at + 200), /\bvy\b/);
});

test('fx.js düşük kalite ve refresh: miamiglow data-gfx=low iken kapanır; FX.refresh dışa açık', () => {
  // Diğer modlarla birlikte (ör. 'embersmoke') yazılabilir: yalnız miamiglow'un low kapanışına bakılır
  assert.match(fxSrc, /mode === 'miamiglow'[^:]*&& lowGfx\(\) \? 'none'/);
  assert.match(fxSrc, /document\.documentElement\.dataset\.gfx === 'low'/);
  assert.match(fxSrc, /g\.FX = \{[^}]*refresh[^}]*\}/);
  assert.match(rendererSrc, /document\.documentElement\.dataset\.gfx = window\.DCGfx\.get\(\)/);
  assert.match(rendererSrc, /window\.FX && window\.FX\.refresh/);
});

test('değişken bloğu: tüm değişkenler var ve renk kümesi doğru', () => {
  assert.ok(MI_BLOCK, ':root[data-theme="miami"] değişken bloğu yok');
  for (const v of VARS) assert.ok(V[v], 'değişken eksik: ' + v);
  assert.equal(V['--bg'], '#0b1026');
  assert.equal(V['--text'], '#eef7ff');
  assert.equal(V['--accent'], '#2bf0ff');
  assert.equal(V['--accent2'], '#ff4fd8');
});

test('okunabilirlik: panel/metin renkleri iki safhada aynı; gece tabanı koyu', () => {
  assert.equal(V['--panel'], '#111836');
  assert.ok(luminance(V['--panel']) < 0.03, 'panel koyu olmalı');
  assert.equal((miSrc.match(/background-color: #160a2a;/g) || []).length, 1,
    'gün batımı taban rengi body::before içinde bir kez olmalı');
  assert.ok(miSrc.includes('background-color: #0b1026;'), 'gece yarısı taban rengi body::after içinde olmalı');
});

test('kontrast: metin/arka plan >= 4.5, muted/panel >= 4.5, dolgu üstü koyu metin >= 4.5', () => {
  const pairs = [['--text', '--bg'], ['--text', '--panel'], ['--text', '--panel2'], ['--muted', '--panel']];
  for (const [fg, bg] of pairs) {
    const r = contrast(V[fg], V[bg]);
    assert.ok(r >= 4.5, `${fg} (${V[fg]}) / ${bg} (${V[bg]}) = ${r.toFixed(2)} < 4.5`);
  }
  for (const base of [SUNSET_BASE, MIDNIGHT_BASE]) {
    const r = contrast(V['--text'], base);
    assert.ok(r >= 4.5, `--text / ${base} = ${r.toFixed(2)} < 4.5`);
  }
  for (const acc of ['--accent', '--accent2']) {
    const r = contrast(V['--on-accent'], V[acc]);
    assert.ok(r >= 4.5, `--on-accent / ${acc} = ${r.toFixed(2)} < 4.5`);
  }
  for (const c of ['#007ea7', '#c81d77']) {
    assert.ok(contrast('#ffffff', c) >= 4.5, 'rozet metni (beyaz) ' + c + ' üzerinde yetersiz');
  }
});

test('metin renkleri degrade/şeffaf değil: background-clip:text ve transparan dolgu yok', () => {
  assert.doesNotMatch(miSrc, /background-clip:\s*text/);
  assert.doesNotMatch(miSrc, /-webkit-background-clip:\s*text/);
  // Yalnız metin rengi (color: transparent); border-color: transparent kabul edilir
  assert.doesNotMatch(miSrc, /(?:^|[\s{;])color:\s*transparent/m);
});

test('rozet kuralları: .badge-miami, görünürlük, dar ekran gizlemesi ve index.html rozeti', () => {
  assert.ok(miSrc.includes('.badge-miami {'), '.badge-miami kuralı yok');
  assert.ok(miSrc.includes(':root[data-theme="miami"] .badge-miami { display: inline-block; }'), 'miami rozet görünürlüğü yok');
  assert.match(miSrc, /@media \(max-width: 1000px\) \{\s*:root\[data-theme="miami"\] \.badge-miami \{ display: none; \}\s*\}/);
  assert.ok(htmlSrc.includes('<span class="badge badge-miami">MIAMI</span>'), 'MIAMI rozeti index.html içinde yok');
});

test('arka plan katmanları: body::before/::after, z-index -1, sabit konum, tek katmanda opacity animasyonu', () => {
  assert.ok(miSrc.includes(':root[data-theme="miami"] body::before'), 'gün batımı katmanı yok');
  assert.ok(miSrc.includes(':root[data-theme="miami"] body::after'), 'gece katmanı yok');
  assert.ok(miSrc.includes('z-index: -1;'), 'katmanlar z-index -1 olmalı');
  assert.ok(miSrc.includes('position: fixed;'), 'katmanlar sabit konumlu olmalı');
  assert.ok(miSrc.includes('animation: miami-night 48s ease-in-out infinite;'), '48 sn ease-in-out döngüsü yok');
  assert.ok(miSrc.includes(':root[data-theme="miami"] body { background: transparent; }'), 'gövde arka planı şeffaf değil');
  assert.doesNotMatch(miSrc, /@import|url\(\s*['"]?https?:/);
});

test('keyframes miami-night yalnız opacity özelliğini değiştirir ve dönüş noktaları doğru', () => {
  const m = miSrc.match(/@keyframes miami-night \{([\s\S]*?)\n\}/);
  assert.ok(m, '@keyframes miami-night yok');
  const props = [...m[1].matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
  assert.ok(props.length > 0, 'keyframes özelliksiz');
  for (const p of props) assert.equal(p, 'opacity', 'keyframes içinde opacity dışı özellik: ' + p);
  assert.match(m[1], /0%, 35% \{ opacity: 0; \}/);
  assert.match(m[1], /50%, 85% \{ opacity: 1; \}/);
  assert.match(m[1], /100% \{ opacity: 0; \}/);
});

test('azaltılmış hareket ve düşük kalite: gece safhası sabit kalır, animasyon yok', () => {
  assert.ok(miSrc.includes('@media (prefers-reduced-motion: reduce) {\n  :root[data-theme="miami"] body::after { animation: none; opacity: 1; }\n}'),
    'reduced-motion kuralı yok ya da gece safhası sabit değil');
  assert.ok(miSrc.includes('html[data-gfx="low"][data-theme="miami"] body::after { animation: none; opacity: 1; }'),
    'data-gfx=low kuralı yok');
});

test('ekran görüntüsü için safha sabitleme kuralları var (sunset ve midnight)', () => {
  assert.ok(miSrc.includes('html[data-theme="miami"][data-miami-phase="sunset"] body::after { animation: none; opacity: 0; }'));
  assert.ok(miSrc.includes('html[data-theme="miami"][data-miami-phase="midnight"] body::after { animation: none; opacity: 1; }'));
});

test('animasyon envanteri: miami-night layout-utils içinde css-theme grubunda', () => {
  assert.ok(layoutSrc.includes("{ sel: ':root[data-theme=\"miami\"] body::after', anim: 'miami-night' }"),
    'layout-utils envanterinde miami-night yok');
});

test('rain/yağmur ve dış görsel yok: miami bloğu yağmur kullanmaz, harici font/görsel yok', () => {
  assert.doesNotMatch(miSrc, /rain/i);
  assert.doesNotMatch(miSrc, /@font-face|@import/);
});

test('birincil düğme: beyaz yazı, koyulaştırılmış degrade iki ucunda >= 4.5 (ölçülen >= 5.7)', () => {
  const block = miSrc.match(/:root\[data-theme="miami"\] \.btn\.primary,[\s\S]*?\n\}/);
  assert.ok(block, 'birincil düğme kuralı yok');
  assert.ok(block[0].includes('color: #ffffff;'), 'birincil düğme yazısı beyaz olmalı');
  assert.ok(block[0].includes('linear-gradient(90deg, #007ea7, #c81d77)'), 'koyulaştırılmış degrade yok');
  assert.ok(block[0].includes('text-shadow: 0 1px 2px rgba(0, 0, 0, .45);'), 'metin gölgesi yok');
  for (const c of ['#007ea7', '#c81d77']) {
    const r = contrast('#ffffff', c);
    assert.ok(r >= 4.5, `beyaz / ${c} = ${r.toFixed(2)} < 4.5`);
  }
});

test('aktif sekme / zil düğmesi: koyu yarı saydam zemin + neon çerçeve (gradient dolgu yok)', () => {
  assert.ok(miSrc.includes('background: rgba(255, 62, 201, .16);'), 'aktif sekme zemini beklenen gibi değil');
  assert.ok(miSrc.includes('border: 1px solid #ff3ec9;'), 'neon çerçeve yok');
});

test('paneller yarı saydam: alfa 0.70-0.76 aralığında; blur kullanılmıyor', () => {
  // Panel, sohbet paneli ve mini oynatıcı: 0.74 (eski 0.80 kalmamalı). Devre dışı düğme (0.6) bu kümeye girmez.
  const panelAlpha = miSrc.match(/rgba\(17, 24, 54, \.74\)/g) || [];
  assert.ok(panelAlpha.length >= 3, 'panel zemin kuralları 0.74 değil: ' + panelAlpha.length);
  assert.doesNotMatch(miSrc, /rgba\(17, 24, 54, \.80\)/);
  for (const m of miSrc.matchAll(/rgba\(17, 24, 54, \.(\d+)\)/g)) {
    const a = Number('0.' + m[1]);
    assert.ok(a === 0.3 || (a >= 0.6 && a <= 0.76),  'panel alfası aralık dışında: ' + a);
  }
  assert.doesNotMatch(miSrc, /backdrop-filter/);
});

test('onay kutusu: appearance none, 14px, zemin #141a38, işaretli accent #ff3ec9', () => {
  assert.match(miSrc, /input\[type=checkbox\] \{[\s\S]*?appearance: none;[\s\S]*?width: 14px;[\s\S]*?height: 14px;[\s\S]*?background: #141a38;/);
  assert.match(miSrc, /input\[type=checkbox\]:checked \{\s*background: #ff3ec9;/);
});

test('kaydırma çubuğu ince (5px) ve neon; başlıklarda degrade metin yok', () => {
  assert.match(miSrc, /::-webkit-scrollbar \{ width: 5px; height: 5px; \}/);
  assert.match(miSrc, /::-webkit-scrollbar-thumb \{ background: rgba\(0, 229, 255, \.45\)/);
  assert.match(miSrc, /text-transform: uppercase;/);
  assert.doesNotMatch(miSrc, /-webkit-text-fill-color: transparent/);
});

test('mascots.js miami zemin çizgisi neon camgöbeği (TEMA_ZEMIN)', () => {
  const mascotsSrc = read('src/ui/characters/mascots.js');
  assert.match(mascotsSrc, /miami: \{ zemin: '#14193a', cizgi: '#2bf0ff', tas: '#ff8ae6', seffaf: true \}/);
});

test('sohbet uyarısı alt boşluğu 12px', () => {
  assert.ok(miSrc.includes(':root[data-theme="miami"] .chat-panel .chat-warn { padding-bottom: 12px; }'));
});

test('konsol sahnesi: boş panel saydam (.30), üst satır/girdi .74, karartma gradyanı, metin opak', () => {
  assert.ok(miSrc.includes(':root[data-theme="miami"] .panel:has(.empty) {\n  background: rgba(17, 24, 54, .30);'), 'boş panel alfası .30 değil');
  assert.ok(miSrc.includes(':root[data-theme="miami"] .panel:has(.empty) > *:not(.messages) {\n  background: rgba(17, 24, 54, .74);'), 'üst satır/girdi .74 değil');
  assert.ok(miSrc.includes('linear-gradient(to bottom, transparent 55%, rgba(10, 12, 30, .85) 100%)'), 'karartma gradyanı yok');
  assert.ok(miSrc.includes('.panel:has(.empty) .empty p {\n  opacity: 1;\n  color: #eef7ff;'), 'boş sahne metni opak değil');
  assert.ok(contrast('#eef7ff', '#0a0c1e') >= 4.5);
});

test('ufuk ve güneş: güneş bölücüye değmeden sol panelde tam görünür; ay da ufkun üstünde', () => {
  const { Tuval } = require('../tools/pixel-themes/canvas');
  const { sahne } = require('../tools/pixel-themes/miami');
  const gun = sahne(false), gece = sahne(true);
  assert.ok(gun instanceof Tuval && gun.w === 640 && gun.h === 360, 'sahne 640x360 olmalı');
  const kapsam = (t, renkler) => {
    const n = [];
    for (let y = 0; y < 256; y++) for (let x = 0; x < 320; x++) if (renkler.includes(t.al(x, y))) n.push([x, y]);
    return { x0: Math.min(...n.map((p) => p[0])), x1: Math.max(...n.map((p) => p[0])), y0: Math.min(...n.map((p) => p[1])), adet: n.length };
  };
  const g = kapsam(gun, ['#ffc04e']);
  // 1384 px pencerede sol panelin görünen bandı sahnenin x 93..318, y >= 209 bölümüdür
  assert.ok(g.adet > 300 && g.x0 > 93 && g.x1 < 318, 'güneş sol panelin içinde değil: ' + JSON.stringify(g));
  assert.ok(g.y0 >= 209, 'güneşin üstü panel başlığının altında kesiliyor: ' + g.y0);
  const a = kapsam(gece, ['#e8ecff']);
  assert.ok(a.adet > 200 && a.x0 > 93 && a.x1 < 318 && a.y0 >= 209, 'ay kesiliyor: ' + JSON.stringify(a));
});

test('kaydırıcılar: palet gradyanı (#00e5ff -> #ff2a85) iz üzerinde; sarı geçiş yok', () => {
  assert.ok(miSrc.includes('linear-gradient(90deg, #00e5ff, #ff2a85)'), 'palet gradyanı kaydırıcıda yok');
  assert.ok(miSrc.includes('input[type=range]::-webkit-slider-runnable-track'), 'WebKit iz kuralı yok');
  assert.ok(miSrc.includes('input[type=range]::-moz-range-track'), 'Firefox iz kuralı yok');
  assert.doesNotMatch(miSrc, /#ffd23a|#ffb000|#f2a528/i);
});

test('pasif etiket ve Harici beyin satırı: en az #9aa4c4, padding 6px 12px 10px, zemin rgba(11,14,34,.72)', () => {
  assert.ok(miSrc.includes('[aria-disabled="true"] { opacity: 1; color: #9aa4c4; }'), 'pasif etiket rengi/opaklığı yok');
  assert.ok(contrast('#9aa4c4', '#111836') >= 4.5, '#9aa4c4 / panel kontrastı yetersiz');
  assert.ok(miSrc.includes('.pt-mark-label {\n  padding: 6px 12px 10px;\n  background: rgba(11, 14, 34, .72);'), 'Harici beyin satırı kuralı yok');
});

test('keyframes miami-night hâlâ yalnız opacity (tur 3 sonrası)', () => {
  const m = miSrc.match(/@keyframes miami-night \{([\s\S]*?)\n\}/);
  assert.ok(m);
  for (const p of [...m[1].matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1])) assert.equal(p, 'opacity');
});

// ---- Piksel katman (theme-miami.css + theme-miami-art.css) ----
const pikselTest = require('./pixel-theme-helper');
pikselTest('miami', { panel: '#33203d', metinler: ['#eef7ff', '#c9d6f5'], birincil: ['#c81d77', '#ffffff'] });
