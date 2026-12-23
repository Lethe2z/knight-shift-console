'use strict';
// Piksel tema varlıklarını üretir: theme-ortadunya-art.css, theme-miami-art.css, theme-ghetto-art.css (CSS değişkenleri, data-URI).
// Çalıştır: node tools/pixel-themes/build.js   (elle düzenleme yok; çizim miami.js / ghetto.js / icons.js içinde)
const fs = require('node:fs');
const path = require('node:path');
const { Tuval } = require('./canvas');
const { IKON, HARF, ikonSvg } = require('./icons');
const miami = require('./miami');
const ghetto = require('./ghetto');
const despot = require('./despot');
const ortadunya = require('./ortadunya');

// Tabela yazısı: amblem + harfler, iki ton + 1 px gölge
function tabela(amblem, pal, ust, alt, golge) {
  const metin = 'Knight Shift', aw = amblem[0].length;
  const w = aw + 3 + [...metin].reduce((n, c) => n + HARF[c][0].length + 1, 0) + 1, h = 10;
  const t = new Tuval(w, h);
  let x = aw + 3;
  for (const c of metin) {
    HARF[c].forEach((s, y) => [...s].forEach((p, i) => { if (p === '#') t.px(x + i + 1, y + 2, golge); }));
    HARF[c].forEach((s, y) => [...s].forEach((p, i) => { if (p === '#') t.px(x + i, y + 1, y < 4 ? ust : alt); }));
    x += HARF[c][0].length + 1;
  }
  t.sprite(0, 0, amblem, pal);
  return { uri: t.uri(), w, h };
}
// Plak (13x13, 3x basılır)
function plak(zemin, iz, etiket, orta2) {
  const t = new Tuval(13, 13);
  t.daire(6, 6, 6, (i, j) => { const d = Math.hypot(i, j); return d < 1 ? orta2 : d < 2.6 ? etiket : i * j > 0 && Math.abs(i) !== Math.abs(j) && Math.round(d) % 2 === 0 ? iz : zemin; });
  return t.uri();
}
const GUNES = ['...###...', '..#####..', '.#######.', '.#######.', '.........', '.+++++++.', '.........', '..+++++..', '.........'];

function yaz(tema, deger, sahneler, renk, tab, ekIkon) {
  const satir = [];
  for (const [ad, uri] of sahneler) satir.push('  --' + ad + ': ' + uri + ';');
  if (tab) satir.push('  --pk-tabela: ' + tab.uri + ';', '  --pk-tabela-g: ' + tab.w * 2 + 'px;', '  --pk-tabela-y: ' + tab.h * 2 + 'px;');
  for (const ad of Object.keys(IKON)) satir.push('  --pi-' + ad + ': ' + ikonSvg(ad, renk[0], renk[1]) + ';');
  for (const ad of Object.keys(ekIkon || {})) satir.push('  --pi-' + ad + ': ' + ikonSvg(ad, renk[0], renk[1], ekIkon[ad]) + ';');
  const css = '/* ÜRETİLDİ: node tools/pixel-themes/build.js — elle düzenlemeyin. ' + deger + ' temasının özgün piksel çizimleri. */\n'
    + ':root[data-theme="' + tema + '"] {\n' + satir.join('\n') + '\n}\n';
  fs.writeFileSync(path.join(__dirname, '..', '..', 'src', 'ui', 'themes', 'theme-' + tema + '-art.css'), css);
  return css.length;
}

// Sol üst köşe süsünün dört yöne aynalanmış hali
function koseler(k) {
  return [['ust-sol', 0, 0], ['ust-sag', 1, 0], ['alt-sol', 0, 1], ['alt-sag', 1, 1]].map(([ad, ax, ay]) => {
    const t = new Tuval(k.w, k.h);
    for (let y = 0; y < k.h; y++) for (let x = 0; x < k.w; x++) { const c = k.al(ax ? k.w - 1 - x : x, ay ? k.h - 1 - y : y); if (c) t.px(x, y, c); }
    return ['pk-kose-' + ad, t.uri()];
  });
}
const ortak = (m) => [['pk-yol', m.yol().uri()], ['pk-duvar', m.duvar().uri()], ['pk-serit', m.serit().uri()], ...koseler(m.kose())];
// Orta Dünya: sahne, yol/duvar/şerit/köşe, plak ve tabela (miami/ghetto ile aynı yapı)
const KULE = ['....+....', '...###...', '...#.#...', '..#####..', '..#.#.#..', '#########', '#.#.#.#.#', '#########'];
console.log('ortadunya', yaz('ortadunya', 'Orta Dünya',
  [['pk-sahne', ortadunya.sahne().uri()], ...ortak(ortadunya), ['pk-plak', plak('#3a3524', '#1d1a12', '#d9a74a', '#3a3524')]],
  ['#f2d68f', '#c98f3a'], tabela(KULE, { '#': '#b07a3c', '+': '#8fae4f' }, '#fbe7b0', '#f2d68f', '#1a1509')));
console.log('miami', yaz('miami', 'Miami',
  [['pk-sahne', miami.sahne(false).uri()], ['pk-gece', miami.sahne(true).uri()], ...ortak(miami), ['pk-plak', plak('#39409a', '#6a74d8', '#ff4fd8', '#0b1026')]],
  ['#8df5ff', '#ff6fdc'], tabela(GUNES, { '#': '#ffd35a', '+': '#ff4fd8' }, '#ffffff', '#8df5ff', '#4a1258')));
// Yamaç amblemi: üst üste üç ev
const EVLER = ['...###...', '...#o#...', '.+++##...', '.+o+#o###', '.+++##o##', '===+++###', '=o=+o+#o#', '===+++###', '=o=+++###'];
console.log('ghetto', yaz('ghetto', 'Ghetto',
  [['pk-sahne', ghetto.sahne().uri()], ...ortak(ghetto), ['pk-kaset', ghetto.kasetcalar(false).uri()], ['pk-kaset-calar', ghetto.kasetcalar(true).uri()], ['pk-plak', plak('#4a3158', '#8a6078', '#f08a38', '#170f26')]],
  ['#ffd9a0', '#f08a38'], tabela(EVLER, { '#': '#e8823c', '+': '#3aa8a0', '=': '#e8b040', o: '#fff2be' }, '#fff2e2', '#ffc27a', '#5a2f3a'), ghetto.IKON_EK));
// Labirent amblemi: kurukafa
const KAFA = ['.#######.', '#########', '##oo#oo##', '##oo#oo##', '####o####', '.#######.', '..+.+.+..', '..+.+.+..'];
console.log('despot', yaz('despot', 'Despot',
  [['pk-sahne', despot.sahne().uri()], ...ortak(despot), ['pk-plak', plak('#303a66', '#5b70b4', '#f0788a', '#171022')]],
  ['#ffd9c8', '#5fd4d6'], tabela(KAFA, { '#': '#ff9a9c', '+': '#e8607a', o: '#220a16' }, '#fff0e6', '#ffb3b0', '#4a1636'), ghetto.IKON_EK));
