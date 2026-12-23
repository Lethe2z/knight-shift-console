'use strict';
// scenes/<tema>.js dosyalarından theme-scenes.css üretir. Çalıştır: node tools/pixel-themes/build-scenes.js [--png klasor]
// Modül sözleşmesi: module.exports = { sahne() -> Tuval 640x360, zemin: '#rrggbb', perde: 'r, g, b', yol: ['#ust', '#orta', '#alt'] }
const fs = require('node:fs');
const path = require('node:path');
const { Tuval } = require('./canvas');

const DIZIN = path.join(__dirname, 'scenes');
const HEDEF = path.join(__dirname, '..', '..', 'src', 'ui', 'themes', 'theme-scenes.css');

function moduller() {
  return fs.readdirSync(DIZIN).filter((f) => f.endsWith('.js')).sort().map((f) => [f.slice(0, -3), require(path.join(DIZIN, f))]);
}

// Figürlerin bastığı zemin şeridi (16x4)
function yol([ust, orta, alt]) {
  const t = new Tuval(16, 4);
  t.kutu(0, 0, 16, 1, ust); t.kutu(0, 1, 16, 1, orta); t.kutu(0, 2, 16, 2, alt);
  t.kutu(0, 1, 1, 3, ust);
  return t;
}

function kurallar(id, m) {
  const s = ':root[data-theme="' + id + '"]';
  return `/* ---- ${id} ---- */
${s} { --pk-sahne: ${m.sahne().uri()}; --pk-yol: ${yol(m.yol).uri()}; --muted: color-mix(in srgb, var(--text) 74%, var(--panel)); }
${s} textarea::placeholder, ${s} input::placeholder { color: var(--muted); opacity: 1; }
${s} body { background: transparent; }
${s} #view-console .seg button { padding-left: 6px; padding-right: 6px; letter-spacing: 0; }
${s} body::before {
  content: ''; display: block; position: fixed; inset: 0; z-index: -1; pointer-events: none;
  background: linear-gradient(rgba(${m.perde}, .3), rgba(${m.perde}, .3)), ${m.zemin} var(--pk-sahne) 50% 100% / 1920px 1080px no-repeat; image-rendering: pixelated;
  animation: none; opacity: 1; transform: none; mix-blend-mode: normal; -webkit-mask-image: none; mask-image: none;
}
${s} body::after { content: none; }
${s} #aurora { display: none; }
${s} #fx { z-index: -1; }
@media (min-width: 1921px), (min-height: 1081px) { ${s} body::before { background-size: auto, 2560px 1440px; } }
@media (min-width: 2561px), (min-height: 1441px) { ${s} body::before { background-size: auto, 3840px 2160px; } }
${s} .view:not(#view-console) { background: rgba(${m.perde}, .86); }
${s} #topwrap { background: rgba(${m.perde}, .68); }
${s} #miniplayer { background: rgba(${m.perde}, .72); }
${s} .panel:has(.empty) { background: transparent; }
${s} .panel:has(.empty) > *:not(.messages):not(.warn) { background: rgba(${m.perde}, .86); }
${s} .panel:has(.empty) .messages { padding: 0; overflow: hidden; background: transparent; }
${s} .panel:has(.empty) .empty { gap: 0; }
${s} .panel:has(.empty) .slot-big {
  align-items: flex-end;
  background: var(--pk-yol) 50% 100% / calc(var(--px-zemin, 12px) * 4) var(--px-zemin, 12px) repeat-x;
  image-rendering: pixelated;
}
${s} .panel:has(.empty) .empty p { opacity: 1; padding: 3px 12px; color: var(--text); background: rgba(${m.perde}, .9); }
`;
}

function uret() {
  return '/* ÜRETİLDİ: node tools/pixel-themes/build-scenes.js — elle düzenlemeyin. Temaların özgün piksel sahneleri. */\n'
    + moduller().map(([id, m]) => kurallar(id, m)).join('\n');
}

if (require.main === module) {
  const i = process.argv.indexOf('--png');
  if (i > 0) {
    // Önizleme: yalnız PNG yazar (CSS'e dokunmaz); --yalniz <tema> ile tek tema
    const hedef = process.argv[i + 1], k = process.argv.indexOf('--yalniz');
    fs.mkdirSync(hedef, { recursive: true });
    for (const [id, m] of moduller()) {
      if (k > 0 && process.argv[k + 1] !== id) continue;
      fs.writeFileSync(path.join(hedef, id + '.png'), m.sahne().png());
      console.log(path.join(hedef, id + '.png'));
    }
  } else {
    fs.writeFileSync(HEDEF, uret());
    console.log('theme-scenes.css', moduller().length, 'tema', fs.statSync(HEDEF).size, 'bayt');
  }
}
module.exports = { moduller, uret, yol, HEDEF };
