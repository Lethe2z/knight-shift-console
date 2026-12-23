'use strict';
// Piksel arayüz katmanı olan temaların ortak testleri (theme-<id>.css + theme-<id>-art.css). Test dosyalarından çağrılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

function isik(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function kontrast(a, b) {
  const [h, l] = [isik(a), isik(b)].sort((x, y) => y - x);
  return (h + 0.05) / (l + 0.05);
}

module.exports = function pikselTest(id, o) {
  const css = read('src/ui/themes/theme-' + id + '.css');
  const sanat = read('src/ui/themes/theme-' + id + '-art.css');
  const html = read('src/ui/index.html');
  const kok = ':root[data-theme="' + id + '"]';

  test(id + ' piksel katman: iki dosya da index.html içinde, themes-extra.css sonrasında', () => {
    const a = html.indexOf('href="themes/themes-extra.css"');
    const b = html.indexOf('href="themes/theme-' + id + '-art.css"');
    const c = html.indexOf('href="themes/theme-' + id + '.css"');
    assert.ok(a > 0 && b > a && c > b);
  });

  test(id + ' piksel katman: her seçici bu temayla sınırlı (diğer temalar etkilenmez)', () => {
    for (const src of [css, sanat]) {
      const sade = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("[^"]*"\)/g, 'url()').replace(/@media[^{]*\{/g, '');
      for (const m of sade.matchAll(/([^{}]+)\{/g)) {
        for (const s of m[1].split(/,(?![^(]*\))/)) assert.ok(s.trim().startsWith(kok), 'sınırsız seçici: ' + s.trim());
      }
    }
  });

  test(id + ' piksel katman: animasyon tanımı, dış kaynak, bulanıklık ve degrade metin yok', () => {
    assert.doesNotMatch(css, /@keyframes|@import|backdrop-filter|background-clip:\s*text|url\(\s*['"]?https?:/);
    for (const m of sanat.matchAll(/url\("([^"]{0,30})/g)) assert.match(m[1], /^data:image\/(png;base64|svg\+xml),/);
  });

  test(id + ' piksel katman: kullanılan her çizim değişkeni tanımlı; ham # yok', () => {
    for (const m of css.matchAll(/var\((--p[ki]-[a-z-]+)\)/g)) assert.ok(sanat.includes('  ' + m[1] + ': '), 'tanımsız: ' + m[1]);
    for (const m of sanat.matchAll(/url\("data:image\/svg\+xml,([^"]*)"\)/g)) assert.ok(!m[1].includes('#'), 'data URI içinde ham #');
  });

  test(id + ' piksel katman: sanat dosyası üreticiyle güncel (sahne)', () => {
    if (!sanat.includes('--pk-sahne')) return; // yalnız ikon kullanan tema (sahnesi themes-extra.css'te)
    const uri = require('../tools/pixel-themes/' + id).sahne(false).uri();
    assert.ok(sanat.includes('--pk-sahne: ' + uri), 'node tools/pixel-themes/build.js çalıştırılmalı');
  });

  test(id + ' piksel katman: panel ve birincil düğme metin kontrastı >= 4.5', () => {
    for (const m of o.metinler) assert.ok(kontrast(m, o.panel) >= 4.5, m + ' / ' + o.panel);
    if (!o.birincil) return;
    const [zemin, yazi] = o.birincil;
    assert.ok(css.includes('color: ' + yazi + '; background: ' + zemin + ';'));
    assert.ok(kontrast(yazi, zemin) >= 4.5, yazi + ' / ' + zemin + ' ' + kontrast(yazi, zemin).toFixed(2));
  });

  test(id + ' model + efor satırı ikinci satıra taşmaz', () => {
    assert.ok(css.includes(kok + ' .ctrl-bar { flex-wrap: nowrap;'));
    assert.ok(css.includes(kok + ' .seg { flex: 0 0 auto; flex-wrap: nowrap;'));
  });
};
