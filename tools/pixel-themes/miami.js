'use strict';
// Miami sahnesi: aynı çizim iki safhada (gün batımı / gece yarısı). Güneş ya da ay sol panelde, neon sahil otelleri sağda.
const { Tuval, rng } = require('./canvas');
const W = 640, H = 360, UFUK = 256;

// Palmiye: eğik gövde + 7 yaprak yayı (taç merkezi x+egim, taban-boy)
function palmiye(t, x, taban, boy, egim, c) {
  for (let j = 0; j <= boy; j++) {
    const u = j / boy, gx = Math.round(x + egim * u * u);
    t.kutu(gx, taban - j, u < 0.15 ? 4 : 3, 1, j % 4 === 0 ? c.k : c.g);
    t.px(gx + (u < 0.15 ? 3 : 2), taban - j, c.i);
  }
  const cx = x + egim + 1, cy = taban - boy, L = Math.round(boy * 0.42);
  for (const [dx, dy, dus] of [[-1, -0.35, 0.75], [-0.8, -0.75, 0.6], [-0.25, -0.95, 0.4], [0.35, -0.95, 0.4], [0.85, -0.7, 0.6], [1, -0.3, 0.75], [-0.75, 0.1, 0.7], [0.75, 0.1, 0.7]]) {
    for (let k = 0; k <= L; k++) {
      const u = k / L, px = Math.round(cx + dx * k), py = Math.round(cy + dy * k + dus * L * u * u * 1.3);
      t.px(px, py, u < 0.8 ? c.i : c.y); t.px(px, py + 1, c.y);
      if (k > 2 && k % 2 === 0) { const s = Math.round(3 * (1 - Math.abs(u - 0.45))) + 1; for (let q = 1; q <= s; q++) t.px(px - Math.sign(dx) * Math.floor(q / 2), py + 1 + q, c.y); }
    }
  }
  t.kutu(cx - 1, cy + 1, 2, 2, c.m); t.px(cx + 2, cy + 2, c.m);
}

function sahne(gece) {
  const t = new Tuval(W, H), r = rng(21);
  if (gece) t.gecis(0, 0, W, UFUK, [[0, '#070a20'], [90, '#0c1236'], [150, '#151a4e'], [200, '#2a1e68'], [235, '#4f2482'], [256, '#8a2f96']]);
  else t.gecis(0, 0, W, UFUK, [[0, '#1c0d3c'], [80, '#3a1460'], [135, '#6b1f78'], [180, '#b03080'], [214, '#ee5a78'], [238, '#ff9560'], [256, '#ffd27a']]);
  for (let i = 0; i < (gece ? 190 : 40); i++) { const x = r() * W, y = r() * (gece ? 235 : 110); t.px(x, y, r() > 0.6 ? '#ffffff' : gece ? '#8fb4ff' : '#c98ad0'); }
  if (gece) for (const [x, y] of [[110, 160], [262, 222], [430, 150], [345, 218], [560, 176], [40, 214]]) { t.px(x, y, '#ffffff'); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) t.px(x + a, y + b, '#7fd8ff'); }
  // Bulutlar
  const bul = gece ? ['#2a2470', '#5a2f94'] : ['#c93f86', '#ff9a86'];
  for (const [cx, cy, w] of [[70, 178, 58], [262, 196, 44], [360, 168, 64], [470, 192, 50], [590, 172, 70], [420, 216, 40], [130, 134, 70], [520, 128, 80]]) {
    for (let i = 0; i < w; i++) { const h = 1 + Math.round(3 * Math.sin((i / w) * Math.PI) + ((i * 5) % 7 < 3 ? 1 : 0)); t.kutu(cx - w / 2 + i, cy - h, 1, h, bul[0]); t.px(cx - w / 2 + i, cy, bul[1]); }
  }
  // Güneş: dilimli, tam daire üst yarısı ufka oturur; ay: kraterli, hâleli
  const gx = 176;
  if (!gece) {
    for (let j = -62; j <= 0; j++) for (let i = -70; i <= 70; i++) { const d = Math.hypot(i, j); if (d < 66) t.tara(gx + i, UFUK + j, 0.7 * (1 - d / 66), '#ffb26a'); }
    for (let j = -41; j <= 0; j++) for (let i = -41; i <= 41; i++) {
      if (i * i + j * j > 41 * 41 + 20) continue;
      const kesik = [-22, -21, -16, -15, -11, -10, -9, -5, -4, -3].includes(j);
      if (kesik) continue;
      t.px(gx + i, UFUK + j, j < -31 ? '#fff0a0' : j < -24 ? ((i + j) & 1 ? '#fff0a0' : '#ffd35a') : j < -17 ? '#ffc04e' : j < -12 ? '#ff9a4a' : j < -6 ? '#ff6f62' : '#ff4f8a');
    }
  } else {
    for (let j = -34; j <= 34; j++) for (let i = -34; i <= 34; i++) { const d = Math.hypot(i, j); if (d < 33) t.tara(gx - 34 + i, 232 + j, 0.6 * (1 - d / 33), '#6a7be0'); }
    t.daire(gx - 34, 232, 14, (i, j) => (i + j > 12 ? '#b3bff0' : i - j < -14 ? '#ffffff' : '#e8ecff'));
    for (const [i, j, q] of [[-5, -4, 2], [4, 2, 3], [-3, 7, 1], [6, -7, 1], [-9, 3, 1]]) t.daire(gx - 34 + i, 232 + j, q, (a, b) => (a + b > 0 ? '#d3daf8' : '#aab6e8'));
  }
  // Deniz: taramalı bantlar + yakamoz
  t.gecis(0, UFUK, W, 24, gece ? [[UFUK, '#3a2a86'], [262, '#1c2368'], [280, '#0f163e']] : [[UFUK, '#ff8a6e'], [261, '#b8407e'], [270, '#5b2378'], [280, '#2f1556']]);
  for (let i = 0; i < 260; i++) { const x = r() * W, y = UFUK + 1 + r() * 22, w = 2 + r() * 5; t.kutu(x, y, w, 1, gece ? (r() > 0.6 ? '#2bf0ff' : '#5a4fc0') : r() > 0.5 ? '#ff9a86' : '#e0528c'); }
  const ix = gece ? gx - 34 : gx, ig = gece ? 12 : 36;
  for (let y = UFUK + 1; y < 280; y += 2) { const g = ig * (0.95 - (y - UFUK) / 46), k = ((y * 7) % 5) - 2; t.kutu(ix - g + k, y, g * 2, 1, gece ? '#dfe6ff' : y < 264 ? '#ffe28a' : '#ffb05e'); }
  t.kutu(0, UFUK, W, 1, gece ? '#b04fd0' : '#fff0b0');
  // Yelkenli (sol panelin sağı)
  const yel = gece ? { g: '#0a0f2c', y: '#c9d3ff', z: '#7f8fd8' } : { g: '#3a1240', y: '#fff3dc', z: '#ffb8a0' };
  for (let j = 0; j < 17; j++) { t.kutu(265, 242 + j, Math.round(j * 0.6), 1, yel.y); t.kutu(263 - Math.round(j * 0.4), 242 + j, Math.round(j * 0.4), 1, yel.z); }
  t.kutu(264, 240, 1, 20, yel.g); t.kutu(255, 260, 21, 2, yel.g); t.kutu(257, 262, 17, 1, yel.g);
  // Neon sahil otelleri: basamaklı art-deco cepheler
  const gv = gece ? ['#141a4a', '#1c2360', '#0d1236'] : ['#5a2470', '#7a2f7e', '#3d1858'];
  const cam = gece ? ['#ffe28a', '#2bf0ff', '#2a3280'] : ['#ffd98a', '#ffb08a', '#451c60'];
  const P = '#ff4fd8', C = '#2bf0ff', S = '#ffd35a';
  function bina(x, w, h, neon, tip) {
    const y = 278 - h;
    t.kutu(x, y, w, h, gv[0]); t.kutu(x, y, 2, h, gece ? gv[1] : '#ff8a7a'); t.kutu(x + w - 3, y, 3, h, gv[2]);
    for (let j = 5; j < h - 8; j += 5) for (let i = 4; i < w - 5; i += 5) { const v = r(); t.kutu(x + i, y + j, 3, 2, v < 0.5 ? cam[0] : v < 0.68 ? cam[1] : cam[2]); }
    t.kutu(x - 1, y, w + 2, 1, neon); t.kutu(x, y + 2, w, 1, gv[2]);
    if (tip === 1) { // merkez kanat + tepe direği
      const m = x + Math.floor(w / 2); t.kutu(m - 5, y - 7, 11, 7, gv[1]); t.kutu(m - 6, y - 7, 13, 1, neon); t.kutu(m - 2, y - 12, 5, 5, gv[1]); t.kutu(m - 3, y - 12, 7, 1, neon); t.kutu(m, y - 18, 1, 6, S);
      t.kutu(m - 1, y - 6, 1, h - 6, neon); t.kutu(m + 1, y - 6, 1, h - 6, neon);
    } else if (tip === 2) { // yuvarlak köşe + yatay neon şeritler
      for (let j = 8; j < h - 8; j += 10) t.kutu(x, y + j + 3, w, 1, neon);
      t.kutu(x + 3, y - 4, w - 6, 4, gv[1]); t.kutu(x + 2, y - 4, w - 4, 1, neon);
    } else if (tip === 3) { t.kutu(x + w - 7, y - 9, 3, 9, gv[1]); t.kutu(x + w - 8, y - 9, 5, 1, neon); }
    t.kutu(x + 3, 272, w - 6, 1, neon === P ? C : P); t.kutu(x + 3, 273, w - 6, 5, gece ? '#ffd98a' : '#ffe6b0');
    for (let i = 6; i < w - 5; i += 5) t.kutu(x + i, 273, 2, 5, gv[2]);
  }
  // Uzak siluet
  for (let x = 318; x < W; x += 9) { const h = 10 + Math.floor(r() * 20); t.kutu(x, UFUK - h, 8, h, gece ? '#1d1c58' : '#b0407e'); for (let j = 3; j < h; j += 4) t.px(x + 2 + ((j * 3) % 5), UFUK - h + j, gece ? '#ffe28a' : '#ffc08a'); }
  for (let x = 0; x < 70; x += 8) { const h = 6 + Math.floor(r() * 12); t.kutu(x, UFUK - h, 7, h, gece ? '#1d1c58' : '#b0407e'); }
  t.gecis(318, UFUK, 322, 24, [[UFUK, gece ? '#1a1c54' : '#7a2c74'], [280, gece ? '#0d1236' : '#34164f']]);
  bina(332, 32, 44, C, 1); bina(367, 26, 32, P, 2); bina(396, 22, 48, C, 3); bina(456, 28, 40, P, 1); bina(487, 30, 50, C, 2); bina(520, 24, 34, P, 3);
  bina(552, 34, 60, C, 1); bina(590, 30, 44, P, 2); bina(622, 26, 66, C, 3);
  // Kumsal + palmiyeler
  for (let x = 0; x < W; x++) for (let y = 277 - Math.round(Math.sin(x * 0.03)); y < 284; y++) t.px(x, y, (x * 5 + y * 3) % 11 === 0 ? (gece ? '#5a4aa0' : '#ffb68a') : gece ? '#2b2668' : '#c9607e');
  const pc = gece ? { g: '#141842', k: '#0b0f2c', i: '#2bd0e8', y: '#0f4a6a', m: '#ff4fd8' } : { g: '#4a1a4c', k: '#2a0f38', i: '#ff8a6a', y: '#3a1450', m: '#ffd35a' };
  palmiye(t, 112, 279, 46, -6, pc); palmiye(t, 292, 279, 48, 3, pc);
  palmiye(t, 440, 279, 50, -5, pc); palmiye(t, 534, 279, 46, 6, pc);
  palmiye(t, 20, 279, 62, 8, pc); palmiye(t, 60, 279, 44, -6, pc); palmiye(t, 578, 279, 52, -6, pc); palmiye(t, 616, 279, 40, 8, pc);
  // Alt: neon ızgaralı kaldırım (arayüzün arkasında kalan koyu katman)
  t.kutu(0, 284, W, 76, gece ? '#0a0e28' : '#190b30');
  for (let k = 0, y = 285; y < H; k++, y += 4 + k * 2) t.kutu(0, y, W, 1, gece ? '#1d3a7a' : '#5a2068');
  for (let i = -16; i <= 16; i++) t.cizgi(320 + i * 22, 284, 320 + i * 60, H - 1, gece ? '#1d3a7a' : '#5a2068');
  return t;
}
// Figürlerin bastığı sahil yolu (64x4, figür ölçeğiyle büyür)
function yol() {
  const t = new Tuval(64, 4);
  t.kutu(0, 0, 64, 1, '#ff4fd8'); t.kutu(0, 1, 64, 1, '#8a3fb0'); t.kutu(0, 2, 64, 2, '#3a2a78');
  for (let x = 0; x < 64; x += 8) { t.kutu(x, 1, 1, 3, '#251a58'); t.kutu(x + 1, 1, 3, 1, '#ff8ae6'); }
  return t;
}
// Yolun altı: art-deco karo (32x16)
function duvar() {
  const t = new Tuval(32, 16);
  t.kutu(0, 0, 32, 16, '#14183e');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) {
    const d = Math.abs((x % 16) - 8) + Math.abs(y - 8);
    if (d === 8) t.px(x, y, '#2c3178'); else if (d === 4) t.px(x, y, '#46286e'); else if (d === 0) t.px(x, y, '#2c3178');
  }
  return t;
}
// Üst çubuk şeridi: alçak, penceresiz koyu siluet (160x21); yazı ve ikonların arkasında desen oluşturmaz
function serit() {
  const t = new Tuval(160, 21), r = rng(5);
  for (let x = 0; x < 160; x += 8) t.kutu(x, 21 - 2 - Math.floor(r() * 5), 7, 21, '#0a0b2a99');
  return t;
}
// Köşe süsü: basamaklı art-deco (11x11, sol üst)
function kose() {
  const t = new Tuval(11, 11);
  t.sprite(0, 0, ['ccccccccccc', 'cooooooooo.', 'copppppo...', 'copoooo....', 'copo.......', 'copo.......', 'copo.......', 'cooo.......', 'co.........', 'co.........', 'c..........'], { c: '#2bf0ff', o: '#0b1026', p: '#ff4fd8' });
  return t;
}
module.exports = { sahne, yol, duvar, serit, kose };
