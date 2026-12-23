'use strict';
// Labirent sahnesi (despot): distopik deney labirenti. 640x360 (3x/4x/6x tam sayı basılır). Özgün çizim; oyun görseli ya da logosu yok.
// Sol panel: duvara gömülü ekranlardan sırıtan yönetici yapay zekâ. Sağ panel: sarmaşıkları yaran etobur lahana.
// Kenarlar: uyku kapsülleri (sol) ve parmaklıklı asansör (sağ). Zemindeki insancıklar her yerde.
const { Tuval, rng } = require('./canvas');
const { CAM, R, INSAN, INSAN_PAL, TON, YUZ, LAHANA, yaprak, ekran, yuz, lahana } = require('../../src/ui/themes/theme-despot-figures');
const W = 640, H = 360, ZEMIN = 232, ON = 282;

// Uzay boşluğunda parlama: taramalı hale
function hale(t, cx, cy, rx, ry, g, renk) {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
    if (d < 1) t.tara(x, y, g * (1 - d), renk);
  }
}
// Kalın boru: silindir ışığı + bilezikler
function boru(t, x0, y0, x1, y1, r, ton) {
  const yatay = y0 === y1, n = yatay ? x1 - x0 : y1 - y0;
  for (let i = 0; i <= n; i++) for (let j = -r; j <= r; j++) {
    const q = j < -r * 0.5 ? 3 : j < r * 0.2 ? 2 : j < r ? 1 : 0;
    const bil = i % 34 < 3;
    const c = ton[Math.min(3, Math.max(0, q + (bil && q < 3 ? 1 : 0)))];
    if (yatay) t.px(x0 + i, y0 + j + (bil && j === -r ? -1 : 0), c); else t.px(x0 + j, y0 + i, c);
  }
}
function kablo(t, x0, y0, x1, y1, sark, c, l) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
  for (let i = 0; i <= n; i++) { const u = i / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u + sark * 4 * u * (1 - u); t.px(x, y + 1, c); t.px(x, y, l || c); }
}
function kapsul(t, x, y, dolu) {
  t.kutu(x - 2, y - 5, 30, 74, R.k); t.kutu(x - 1, y - 4, 28, 6, R.g4); t.kutu(x - 1, y - 4, 28, 1, R.g5); t.kutu(x - 1, y + 58, 28, 10, R.g3); t.kutu(x - 1, y + 58, 28, 1, R.g5);
  for (let j = 0; j < 56; j++) for (let i = 0; i < 26; i++) t.px(x + i, y + 2 + j, i < 2 || i > 23 ? R.c1 : i < 5 && j < 40 ? '#3f97a0' : (i + j * 3) % 17 === 0 ? R.c1 : dolu ? R.c0 : '#12303a');
  if (dolu) { t.sprite(x + 9, y + 18, ['..ll..', '.lppl.', '.lppl.', '..pp..', 'dppppd', 'dppppd', 'd.pp.d', 'd.pp.d', '..ww..', '..pp..', '..pp..', '..p.p.', '..p.p.', '..d.d.'], INSAN_PAL); for (const [a, b] of [[6, 14], [19, 9], [20, 30], [7, 42], [18, 46]]) t.px(x + a, y + b, R.c3); }
  else { t.cizgi(x + 6, y + 8, x + 14, y + 22, R.c2); t.cizgi(x + 14, y + 22, x + 9, y + 34, R.c2); t.cizgi(x + 14, y + 22, x + 21, y + 27, R.c1); }
  t.kutu(x + 3, y + 61, 9, 4, R.k); t.kutu(x + 4, y + 62, dolu ? 7 : 2, 2, dolu ? R.y4 : R.p2); t.kutu(x + 17, y + 61, 3, 3, dolu ? R.y5 : R.p2);
}

function asansor(t, x, y) {
  t.kutu(x - 6, y - 10, 64, 88, R.k); t.kutu(x - 5, y - 9, 62, 87, R.g3); t.kutu(x - 5, y - 9, 62, 1, R.g5);
  for (let i = 0; i < 62; i++) for (let j = 0; j < 5; j++) t.px(x - 5 + i, y - 6 + j, (i + j) % 10 < 5 ? R.a2 : R.k);
  t.kutu(x, y + 2, 52, 76, R.k);
  t.gecis(x + 1, y + 3, 50, 75, [[y, '#123437'], [y + 60, R.c1], [y + 78, R.c2]]);
  for (let i = 0; i < 7; i++) { const bx = x + 4 + i * 7; t.kutu(bx, y + 2, 3, 76, R.y1); t.kutu(bx, y + 2, 1, 76, R.y4); }
  for (const j of [18, 48]) { t.kutu(x, y + j, 52, 3, R.y2); t.kutu(x, y + j, 52, 1, R.y5); }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(77);
  // ---- Duvar: çelik levhalar ----
  t.gecis(0, 0, W, ZEMIN, [[0, R.g0], [70, R.g1], [150, R.g2], [232, R.g3]]);
  for (let y = -10, k = 0; y < ZEMIN; y += 44, k++) for (let x = (k % 2) * -32; x < W; x += 64) {
    t.kutu(x, y, 64, 1, R.g0); t.kutu(x, y + 1, 63, 1, k > 2 ? R.g4 : R.g3); t.kutu(x, y, 1, 44, R.g0); t.kutu(x + 1, y + 1, 1, 42, k > 2 ? R.g4 : R.g3);
    for (const [a, b] of [[5, 5], [58, 5], [5, 38], [58, 38]]) { t.px(x + a, y + b, R.g5); t.px(x + a, y + b + 1, R.g0); }
    if (r() < 0.4) { const lx = x + 12 + Math.floor(r() * 24); for (let j = 0; j < 5; j++) { t.kutu(lx, y + 14 + j * 4, 18, 2, R.g0); t.kutu(lx, y + 16 + j * 4, 18, 1, R.g4); } }
    if (r() < 0.35) { const ax = x + 10 + r() * 40; for (let j = 0; j < 9 + r() * 16; j++) t.px(ax + (r() > 0.75 ? 1 : 0), y + 3 + j, R.a0); }
  }
  // Tavan boruları
  const cel = [R.g0, R.g3, R.g4, R.g5], pet = ['#0d2229', '#1b444c', R.c1, '#4fb0b2'];
  boru(t, 0, 66, W, 66, 6, cel); boru(t, 0, 84, W, 84, 4, pet); boru(t, 0, 98, W, 98, 2, cel);
  boru(t, 268, 72, 268, 232, 5, cel); boru(t, 282, 90, 282, 232, 3, pet);
  // ---- Işık: ekranların camgöbeği halesi, lahananın üstünde yeşil ----
  hale(t, 197, 168, 128, 84, 0.55, '#234a5c'); hale(t, 197, 168, 84, 54, 0.6, '#2d6572');
  hale(t, 466, 176, 140, 80, 0.55, '#1f4038');
  // ---- Zemin ----
  t.gecis(0, ZEMIN, W, ON - ZEMIN, [[ZEMIN, R.z1], [250, R.z2], [ON, R.z2]]);
  t.kutu(0, ZEMIN - 5, W, 5, R.g1); t.kutu(0, ZEMIN - 5, W, 1, R.g5); t.kutu(0, ZEMIN, W, 2, R.z0);
  for (const [y, i] of [[240, 0], [252, 1], [267, 2]]) t.kutu(0, y, W, 1, i < 2 ? R.z1 : '#2c3759');
  for (let i = -14; i <= 14; i++) t.cizgi(320 + i * 34, ZEMIN + 2, 320 + i * 52, ON, '#2a3355');
  hale(t, 197, 254, 116, 24, 0.75, R.z3); hale(t, 197, 256, 62, 14, 0.6, R.z4); hale(t, 462, 258, 124, 22, 0.7, '#2f6a68');
  for (let i = 0; i < 150; i++) { const x = r() * W, y = ZEMIN + 4 + r() * 44; t.kutu(x, y, 1 + r() * 3, 1, r() > 0.5 ? R.z1 : R.z3); }
  // Hedef köşeleri (arena çizgisi)
  for (const [x, y, a, b] of [[100, 239, 1, 1], [292, 239, -1, 1], [92, 276, 1, -1], [300, 276, -1, -1]]) { t.kutu(a > 0 ? x : x - 11, y, 12, 1, R.c2); for (let j = 0; j < 5; j++) t.px(x, y + j * b, R.c2); }

  // ---- Sol kenar: uyku kapsülleri ----
  kapsul(t, 14, 160, true); kapsul(t, 50, 160, false); kapsul(t, 86, 160, true);
  kablo(t, 26, 100, 62, 155, 12, R.g0, R.g4); kablo(t, 62, 100, 98, 155, 14, R.g0, R.g4); kablo(t, 99, 100, 26, 155, 8, R.g0, R.g3);

  // ---- Yönetici yapay zekâ: ekran duvarı ----
  kablo(t, 150, 98, 170, 134, 10, R.g0, R.p1); kablo(t, 176, 98, 214, 134, -4, R.g0, R.c1); kablo(t, 240, 98, 224, 134, 9, R.g0, R.g5); kablo(t, 205, 98, 200, 134, 5, R.g0, R.a1);
  ekran(t, 126, 118, 26, 19, '#3a1430', '#4c1a3e'); ekran(t, 126, 150, 26, 22, '#12303a', '#184048'); ekran(t, 126, 184, 26, 18, '#2b2350', '#372d64');
  ekran(t, 242, 122, 20, 24, '#2b2350', '#372d64'); ekran(t, 242, 158, 20, 17, '#3a1430', '#4c1a3e'); ekran(t, 242, 187, 20, 15, '#12303a', '#184048');
  // Küçük ekranların içleri: kurukafa, simit, nabız, insan sayacı, uyarı, dalga
  t.sprite(134, 121, ['..wwwww..', '.wwwwwww.', '.wkkwkkw.', '.wkkwkkw.', '.wwwkwww.', '..wwwww..', '..w.w.w..', '..w.w.w..', '.........', 'll.lll.ll'], { w: R.p3, k: '#3a1430', l: R.p2 });
  t.sprite(133, 153, ['..aaaaaa..', '.a..aa..a.', 'a..a..a..a', 'a.a....a.a', '.aa....aa.', '..aa..aa..', '.a..aa..a.', 'aa..aa..aa', '...a..a...', '....aa....'], { a: R.a2 });
  for (let i = 0; i < 24; i++) t.px(127 + i, 193 + (i % 12 === 5 ? -6 : i % 12 === 6 ? 4 : i % 12 === 4 ? 2 : 0), R.y5);
  t.sprite(247, 126, ['...pp....', '...pp....', '..pppp...', '.p.pp.p..', '...pp....', '..p..p...', '..p..p...', '.........', '.lll.lll.', '...l.l.l.', '.lll.l.l.', '.l...l.l.', '.lll.lll.'], { p: R.p2, l: R.a3 });
  t.sprite(247, 161, ['....a....', '...aaa...', '...aka...', '..aakaa..', '..aakaa..', '.aaaaaaa.', '.aaakaaa.', 'aaaaaaaaa'], { a: R.a2, k: '#3a1430' });
  for (let i = 0; i < 18; i++) t.kutu(243 + i, 194 - Math.round(5 * Math.abs(Math.sin(i * 0.9))), 1, 2 + Math.round(8 * Math.abs(Math.sin(i * 0.9))), R.c1);
  // Ana ekran
  t.kutu(YUZ.x - 9, YUZ.y - 9, YUZ.w + 18, YUZ.h + 19, R.k); t.kutu(YUZ.x - 8, YUZ.y - 8, YUZ.w + 16, YUZ.h + 16, R.g3); t.kutu(YUZ.x - 8, YUZ.y - 8, YUZ.w + 16, 2, R.g5); t.kutu(YUZ.x - 8, YUZ.y - 8, 2, YUZ.h + 16, R.g4);
  for (const [a, b] of [[-6, -5], [YUZ.w + 4, -5], [-6, YUZ.h + 4], [YUZ.w + 4, YUZ.h + 4]]) { t.kutu(YUZ.x + a, YUZ.y + b, 2, 2, R.a2); }
  ekran(t, YUZ.x, YUZ.y, YUZ.w, YUZ.h, CAM[0], CAM[1]);
  yuz(t, YUZ.x, YUZ.y, 0);
  for (let i = 0; i < 9; i++) t.px(YUZ.x + 4 + i, YUZ.y + 12 - i, R.c2);
  // Hoparlörler, ışıklar ve kaide
  for (const x of [166, 219]) { t.kutu(x - 9, 203, 18, 14, R.k); t.kutu(x - 8, 204, 16, 12, R.g3); for (let j = 0; j < 4; j++) t.kutu(x - 6, 206 + j * 2, 12, 1, R.k); }
  for (let i = 0; i < 5; i++) { t.kutu(181 + i * 7, 206, 4, 4, R.k); t.kutu(182 + i * 7, 207, 2, 2, [R.p2, R.a2, R.y4, R.p2, R.c2][i]); }
  t.kutu(178, 212, 38, 4, R.k); t.kutu(179, 213, 24, 2, R.p2); t.kutu(179, 213, 24, 1, R.p3);
  t.kutu(122, 219, 146, 13, R.k); t.kutu(123, 220, 144, 3, R.g5); t.kutu(123, 223, 144, 9, R.g3); for (let i = 0; i < 144; i++) if (i % 12 < 6) t.kutu(123 + i, 226, 1, 3, R.a1);
  // Robot kameralar
  for (const [x, s] of [[118, 1], [276, -1]]) { t.kutu(x - 1, 104, 3, 9, R.g5); t.kutu(x - 5, 112, 11, 6, R.k); t.kutu(x - 4, 113, 9, 4, R.g5); t.kutu(x + s * 5 - 1, 113, 3, 4, R.k); t.px(x + s * 5, 114, R.p2); }

  // ---- Orta bölme: panel ayıracının arkasında kalan kolon ----
  t.kutu(303, 92, 34, 140, R.k); t.gecis(304, 92, 32, 140, [[92, R.g2], [232, R.g4]]); t.kutu(304, 92, 2, 140, R.g5); t.kutu(331, 92, 5, 140, R.g2);
  for (let y = 108; y < 226; y += 26) { t.kutu(302, y, 36, 5, R.k); t.kutu(303, y, 34, 2, R.g5); t.kutu(303, y + 2, 34, 2, R.g3); }

  // ---- Sağ: asansör ve sarmaşıklar ----
  asansor(t, 576, 154);
  hale(t, 602, 246, 44, 14, 0.7, R.c1);
  for (const [x, y, b] of [[352, 94, 100], [372, 92, 60], [398, 90, 38], [540, 92, 46], [560, 94, 104], [530, 92, 24], [345, 110, 118], [420, 90, 26], [500, 90, 22], [628, 94, 90]]) {
    for (let j = 0; j < b; j++) { const xx = x + Math.round(Math.sin(j * 0.13 + x) * 3); t.px(xx, y + j, R.y1); t.px(xx + 1, y + j, R.y2); if (j % 9 === 4) yaprak(t, xx, y + j, 7 + (j * 7 + x) % 5, (j % 18 < 9 ? 0.5 : 2.6), TON[(j + x) % 3 === 0 ? 1 : 0]); }
  }
  // Tavandan taşan yaprak örtüsü (iki kat: arka koyu, ön parlak)
  for (let i = 0; i < 74; i++) { const x = 330 + r() * 312; yaprak(t, x, 74 + r() * 16, 15 + r() * 10, 1.1 + r() * 0.95, TON[2]); }
  for (let i = 0; i < 64; i++) { const x = 334 + i * 4.9 + r() * 5; yaprak(t, x, 62 + r() * 20, 14 + r() * 9, 1.0 + r() * 1.15, TON[r() > 0.55 ? 1 : 0]); }
  for (let i = 0; i < 60; i++) { const x = 338 + r() * 300; yaprak(t, x, 38 + r() * 26, 14 + r() * 9, 1.0 + r() * 1.15, TON[r() > 0.7 ? 1 : r() > 0.4 ? 0 : 2]); }
  // Duvardaki çatlak ve dikenli kökler
  for (const [a, b, c, d, e] of [[466, 200, 372, 150, -14], [466, 200, 556, 146, -12], [450, 212, 356, 226, 10], [478, 212, 566, 224, 8], [440, 190, 404, 116, 6], [488, 190, 524, 118, 6]]) {
    const n = 160; for (let i = 0; i <= n; i++) { const u = i / n, x = a + (c - a) * u, y = b + (d - b) * u + e * 4 * u * (1 - u) + Math.sin(u * 14) * 2, k = 4 * (1 - u) + 1; t.kutu(x, y - k / 2, 2, k + 1, R.k); t.kutu(x, y - k / 2 + 1, 2, Math.max(1, k - 1), '#4d2c58'); t.kutu(x, y - k / 2 + 1, 2, 1, '#83568a'); if (i % 16 === 8) { t.px(x, y - k / 2 - 1, R.p3); t.px(x, y - k / 2, R.p2); } }
  }
  lahana(t, LAHANA.x, LAHANA.y, 0);
  // Zemindeki çalı ve mantarlar
  for (const x of [344, 358, 374, 392, 536, 551, 566]) for (let k = 0; k < 7; k++) yaprak(t, x + (k - 3) * 1.6, 237, 9 + ((k * 5 + x) % 4) * 3 - Math.abs(k - 3), -Math.PI / 2 + (k - 3) * 0.36, TON[(k + x) % 3 === 0 ? 1 : (k + x) % 3 === 1 ? 0 : 2]);
  for (const [x, y] of [[352, 243], [566, 246], [386, 240]]) { t.kutu(x, y, 2, 4, R.p4); t.kutu(x - 3, y - 3, 8, 3, R.p2); t.kutu(x - 2, y - 4, 6, 1, R.p3); t.px(x, y - 2, R.p4); t.px(x + 3, y - 3, R.p4); }

  // ---- İnsancıklar ----
  const ins = (ad, x, y, ayna) => { const s = INSAN[ad], w = s[0].length; for (let i = 0; i < 11; i++) t.px(x + 2 + i, y + 1, R.z0); t.sprite(x, y - s.length + 1, s, INSAN_PAL, ayna); return w; };
  ins('kilicli', 112, 258); ins('okcu', 142, 268); ins('buyucu', 206, 270, true); ins('buzdolabi', 246, 262, true); ins('yatan', 182, 276);
  ins('buzdolabi', 412, 262, true); ins('simit', 388, 272, true); ins('okcu', 366, 262); ins('kilicli', 428, 274); ins('kacan', 520, 258); ins('buyucu', 544, 270, true); ins('kilicli', 500, 274, true); ins('yatan', 470, 279); ins('kacan', 610, 262); ins('simit', 584, 272); ins('kacan', 40, 262); ins('yatan', 70, 272, true);
  // Uçan simitler ve ok
  for (const [x, y] of [[430, 252], [404, 254]]) t.sprite(x, y, ['.aaa.', 'a.a.a', 'aa.aa', '.a.a.', '..a..'], { a: R.a2 });
  t.kutu(396, 250, 8, 1, '#f7f0df');
  // Kemikler
  for (const [x, y] of [[270, 274], [88, 252], [340, 268], [558, 262], [618, 270]]) { t.kutu(x, y, 7, 1, '#d9cdd6'); t.kutu(x - 1, y - 1, 2, 3, '#f7f0df'); t.kutu(x + 6, y - 1, 2, 3, '#d9cdd6'); }

  // ---- Arayüzün arkasında kalan alt kat ----
  t.kutu(0, ON, W, H - ON, R.g0); t.kutu(0, ON, W, 2, R.g4);
  for (let y = ON + 4, k = 0; y < H; y += 14, k++) for (let x = (k % 2) * -16; x < W; x += 32) { t.kutu(x, y, 31, 1, R.g2); t.kutu(x, y, 1, 13, R.g1); }
  return t;
}

// Figürlerin bastığı zemin (64x4): kenarı ışıklı çelik ızgara
function yol() {
  const t = new Tuval(64, 4);
  t.kutu(0, 0, 64, 1, '#8fa8cc'); t.kutu(0, 1, 64, 1, R.z3); t.kutu(0, 2, 64, 2, R.z1);
  for (let x = 0; x < 64; x += 8) { t.kutu(x, 0, 1, 4, R.z0); t.kutu(x + 2, 2, 4, 1, R.k); }
  for (let x = 24; x < 40; x++) if ((x >> 1) % 4 < 2) t.px(x, 1, R.a2);
  return t;
}
// Yolun altı: çelik karo (32x16)
function duvar() {
  const t = new Tuval(32, 16);
  t.kutu(0, 0, 32, 16, '#1c1124');
  t.kutu(0, 0, 32, 1, R.g3); t.kutu(0, 8, 32, 1, R.g3); t.kutu(0, 0, 1, 8, R.g3); t.kutu(16, 8, 1, 8, R.g3);
  for (const [x, y] of [[3, 3], [29, 3], [13, 11], [19, 11]]) t.px(x, y, R.g4);
  for (let i = 0; i < 4; i++) t.kutu(9 + i * 4, 3, 2, 3, '#140b19');
  return t;
}
// Üst çubuk şeridi: alçak boru ve yaprak silueti (160x21)
function serit() {
  const t = new Tuval(160, 21), r = rng(9);
  t.kutu(0, 17, 160, 4, '#0d0711aa'); for (let x = 0; x < 160; x += 20) t.kutu(x, 15, 4, 6, '#0d0711aa');
  for (let i = 0; i < 26; i++) { const x = r() * 160, h = 2 + Math.floor(r() * 4); for (let j = 0; j < h; j++) t.kutu(x + j, 16 - j, Math.max(1, 5 - j), 1, '#0d2224aa'); }
  return t;
}
// Köşe süsü (11x11, sol üst): perçinli çelik köşebent + filiz
function kose() {
  const t = new Tuval(11, 11);
  t.sprite(0, 0, ['bbbbbbbbbbb', 'bwssssssssb', 'bsksssssbb.', 'bsssbbbb...', 'bsssbgG....', 'bssb.gGg...', 'bssb..g....', 'bssb.......', 'bsb........', 'bsb........', 'bb.........'], { b: '#6f86c4', s: '#3d4f88', k: '#ffb870', w: '#aebdec', g: R.y3, G: R.y4 });
  return t;
}
module.exports = { sahne, yol, duvar, serit, kose, W, H, ON };
