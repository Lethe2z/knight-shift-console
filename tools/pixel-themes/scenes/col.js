'use strict';
// Çöl gezegeni: açık kum denizinde fırtına öncesi. Solda iki ayın altında yarı gömülü dev iskelet ve kaburgaların
// içinde göçebe kampı, sağda şimşekli kum duvarının önünde ışıldaklı, paletli dev maden aracı.
const { Tuval, rng, BAYER } = require('../canvas');
const W = 640, H = 360;

// ---- Renk, ışık ve doku yardımcıları ----
const ayir = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const birles = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const kar = (a, b, u) => { const p = ayir(a), q = ayir(b); return birles(p.map((v, i) => v + (q[i] - v) * u)); };
const esik = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
const sin = Math.sin, sinir = (v, a, b) => Math.max(a, Math.min(b, v));
// 0..1 değeri rampaya çevirir; yalnız iki ton arasındaki dar bölge taranır
function ton(rampa, v, x, y) {
  const k = sinir(v, 0, 0.999) * (rampa.length - 1), n = Math.floor(k), f = (k - n - 0.5) * 1.9 + 0.5;
  return rampa[n + (f > esik(x, y) ? 1 : 0)];
}
function karma(x, y) { let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
// Yumuşak değer gürültüsü 0..1
function gur(x, y) {
  const a = Math.floor(x), b = Math.floor(y), u = (x - a) ** 2 * (3 - 2 * (x - a)), v = (y - b) ** 2 * (3 - 2 * (y - b));
  const p = karma(a, b), q = karma(a + 1, b), r = karma(a, b + 1), s = karma(a + 1, b + 1);
  return (p + (q - p) * u) * (1 - v) + (r + (s - r) * u) * v;
}
const bulanik = (x, y) => gur(x, y) * 0.55 + gur(x * 2.1 + 9, y * 2.1) * 0.3 + gur(x * 4.3, y * 4.3 + 5) * 0.15;
// Elips biçimli ışık halesi: alttaki pikselleri renge doğru çeker
function isit(t, cx, cy, rx, ry, renk, guc) {
  for (let y = Math.round(cy - ry); y <= cy + ry; y++) for (let x = Math.round(cx - rx); x <= cx + rx; x++) {
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry), c = t.al(x, y); if (d >= 1 || !c) continue;
    const v = guc * (1 - d) * 4, k = Math.min(4, Math.floor(v) + (v % 1 > esik(x, y) ? 1 : 0));
    if (k > 0) t.px(x, y, kar(c, renk, k * 0.14));
  }
}
// Işık karışımlarından doğan yakın renkleri birleştirir (en çok n renk)
function azalt(t, n) {
  const say = new Map(); for (const c of t.d) say.set(c, (say.get(c) || 0) + 1);
  const sirali = [...say].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([c]) => [c, ayir(c)]);
  for (let e = 4; ; e += 1.5) {
    const sec = [], es = new Map();
    for (const [c, p] of sirali) {
      let iyi = null, m = e * e;
      for (const [s, q] of sec) { const u = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (u < m) { m = u; iyi = s; } }
      if (iyi) es.set(c, iyi); else { sec.push([c, p]); es.set(c, c); if (sec.length > n) break; }
    }
    if (sec.length <= n) { t.d = t.d.map((c) => es.get(c)); return; }
  }
}
// Kırık çizgi üzerinde yumuşak ara değer: n = [[x, y], ...]
function sirt(n, x) {
  if (x <= n[0][0]) return n[0][1];
  for (let i = 0; i < n.length - 1; i++) if (x <= n[i + 1][0]) { const u = (x - n[i][0]) / (n[i + 1][0] - n[i][0]); return n[i][1] + (n[i + 1][1] - n[i][1]) * ((1 - Math.cos(u * Math.PI)) / 2); }
  return n[n.length - 1][1];
}
const GOK = ['#120a0c', '#22110f', '#3c1c14', '#643019', '#944a22', '#c46a32', '#e8954e'];
const TOZ = ['#1c0e09', '#31180d', '#502712', '#783c1a', '#a45826', '#cc7c3c', '#eaa660'];
const KUM = ['#1a0d07', '#2e170b', '#4c2611', '#743c19', '#a25a26', '#cc803a', '#f0b468'];
const KEMIK = ['#2c1810', '#54321f', '#866040', '#b89466', '#e0c494', '#fbecc8'];
const PAS = ['#0e0706', '#1e0f0b', '#381b11', '#5c2d18', '#8a4722', '#bc6c34', '#e8a058'];
const CELIK = ['#0c0a0c', '#1c181a', '#322c2c', '#524844', '#7c6e62', '#b09c84'];
const AY1 = ['#3a1c16', '#744028', '#b87848', '#e0ac70', '#f8d8a0', '#fff0cc'];
const AY2 = ['#28283c', '#48507a', '#7088bc', '#a4bce8', '#dce8ff'];

function ay(t, cx, cy, R, p, tohum) {
  isit(t, cx, cy, R * 2.3, R * 2.3, p[3], 0.45);
  t.daire(cx, cy, R, (i, j) => {
    const x = i / R, y = j / R, z = Math.sqrt(Math.max(0, 1 - x * x - y * y)); let v = 0.36 + (-x * 0.62 - y * 0.42 + z * 0.42) * 0.62 + (bulanik((i + tohum) / R * 3.4, (j + 60) / R * 5) - 0.5) * 0.34;
    for (const [a, b, q] of [[-0.35, -0.3, 0.2], [0.2, 0.15, 0.26], [-0.45, 0.35, 0.14], [0.1, -0.55, 0.13], [-0.1, 0.6, 0.16], [-0.7, 0, 0.1]]) { const d = Math.hypot(x - a, y - b) / q; if (d < 1) v += (x - a) * 0.9 / q * 0.2 - 0.1; else if (d < 1.3) v += 0.07; }
    return ton(p, v, cx + i, cy + j);
  });
}
// Fırtına duvarı: üst üste binen kabarcık yığınları; sol kenarı ay ışığında yanar
const DUVAR = [[318, 262], [346, 236], [372, 190], [398, 150], [432, 118], [474, 96], [520, 72], [570, 52], [640, 26], [680, 10]];
function firtina(t, r) {
  const l = [];
  for (let k = 0; k < 620; k++) { const x = 322 + r() * 350, y0 = sirt(DUVAR, x) + 8, u = r() ** 1.5, y = y0 + u * (270 - y0); l.push([x, y, (8 + r() * 17) * (0.55 + Math.min(1, (x - 300) / 140) * 0.6) * (1 - u * 0.25), u]); }
  for (let y = 0; y < 280; y++) for (let x = 318; x < W; x++) if (y > sirt(DUVAR, x) + 8) t.px(x, y, TOZ[2]);
  l.sort((a, b) => a[3] - b[3]);
  for (const [cx, cy, q, u] of l) for (let j = -Math.ceil(q); j <= q; j++) for (let i = -Math.ceil(q); i <= q; i++) {
    const d = Math.hypot(i, j * 1.12) / q; if (d > 1) continue; const X = Math.round(cx + i), Y = Math.round(cy + j), g = 1 - sinir((Y - sirt(DUVAR, X)) / 120, 0, 1);
    t.px(X, Y, ton(TOZ, 0.2 + g * 0.3 - (i / q) * 0.2 - (j / q) * 0.2 + (d > 0.82 && i + j < 0 ? 0.1 : 0) + (bulanik(X / 7, Y / 5) - 0.5) * 0.2 - Math.max(0, X - 430) / 1600, X, Y));
  }
}
function simsek(t, x, y, y1, r, c = 1) {
  while (y < y1) { const nx = x + (r() - 0.5) * 15, ny = y + 5 + r() * 9; t.cizgi(x, y, nx, ny, '#ffe8c0'); if (c) t.cizgi(x + 1, y, nx + 1, ny, '#d8a4c8'); if (c && r() < 0.32) simsek(t, nx, ny, ny + 18 + r() * 22, r, 0); x = nx; y = ny; }
}

// ---- Kemikler ----
function kemik(t, n, k0, k1, p, koyu = 0) { // n: kübik olmayan kırık çizgi; Catmull yerine yoğun ara nokta
  const P = []; for (let s = 0; s < n.length - 1; s++) { const a = n[Math.max(0, s - 1)], b = n[s], c = n[s + 1], d = n[Math.min(n.length - 1, s + 2)]; for (let u = 0; u < 1; u += 0.02) { const f = (q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * u + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * u ** 3); P.push([f(0), f(1)]); } }
  for (let k = 0; k < P.length - 1; k++) { const [x, y] = P[k], [x1, y1] = P[k + 1], L = Math.hypot(x1 - x, y1 - y) || 1, nx = -(y1 - y) / L, ny = (x1 - x) / L, u = k / P.length, g = k0 + (k1 - k0) * u; for (let w = -g / 2; w <= g / 2; w += 0.5) { const s = (w / (g / 2 || 1)) * (nx < 0 || (nx === 0 && ny < 0) ? -1 : 1), X = Math.round(x + nx * w), Y = Math.round(y + ny * w); t.px(X, Y, ton(p, 0.6 - s * 0.34 - koyu - Math.max(0, (Y - 226) / 110) + (karma(X, Y >> 1) - 0.5) * 0.14 - (gur(X / 2.2, Y / 7) < 0.22 ? 0.16 : 0), X, Y)); } }
}
function dolgu(t, ust, alt, x0, x1, f) { for (let x = x0; x <= x1; x++) { const a = Math.round(sirt(ust, x)), b = Math.round(sirt(alt, x)); for (let y = a; y <= b; y++) t.px(x, y, ton(KEMIK, f(x, y, (y - a) / Math.max(1, b - a)), x, y)); } }
function iskelet(t, r) {
  const omur = (x) => sirt([[176, 178], [204, 160], [236, 156], [268, 168], [298, 196], [322, 232], [336, 256]], x), K = [];
  for (let k = 0; k < 9; k++) K.push([196 + k * 13, k]);
  // uzak kaburgalar
  for (const [x, k] of K) { const y = omur(x), h = 262 - y; kemik(t, [[x + 3, y], [x + 15, y + h * 0.3], [x + 15, y + h * 0.68], [x + 5, 262]], 3.4, 1.6, KEMIK, 0.36); }
  kamp(t); isit(t, 251, 252, 62, 40, '#ffa850', 0.62);
  // omurga: dikenli omurlar
  for (let x = 182; x < 340; x += 7) { const y = omur(x), e = (omur(x + 3) - omur(x - 3)) / 6, g = x < 290 ? 5 : Math.max(2, 5 - (x - 290) / 13); kemik(t, [[x, y - 1], [x + 2 - e * 4, y - g * 1.3], [x + 6 + e * 5, y - g * 2.7]], g * 0.8, 1, KEMIK); for (let j = -Math.round(g); j <= g; j++) for (let i = -3; i <= 3; i++) if (Math.hypot(i / 3.4, j / (g + 0.3)) < 1) t.px(x + i, y + j + e * i, ton(KEMIK, 0.62 - i * 0.07 - j * 0.07, x + i, Math.round(y + j))); t.px(x + 4, y, KEMIK[0]); }
  // yakın kaburgalar; ikisi kırık
  for (const [x, k] of K) { const y = omur(x), h = 266 - y, B = 13 - k * 0.5; if (k === 3) { kemik(t, [[x, y], [x - B, y + h * 0.26], [x - B - 1, y + h * 0.42]], 5, 4, KEMIK); t.px(x - B - 2, y + h * 0.44, KEMIK[5]); t.px(x - B, y + h * 0.45, KEMIK[4]); kemik(t, [[x - 16, 268], [x - 6, 262], [x + 9, 264]], 4, 3, KEMIK); continue; } kemik(t, [[x, y], [x - B, y + h * 0.28], [x - B * 1.05, y + h * 0.66], [x + 2, 266 + (k % 3)]], 5.4 - k * 0.2, 2.2, KEMIK); }
  // kafatası: alt çene, dişler, üst çene, boynuzlar
  kemik(t, [[172, 188], [190, 166], [210, 140], [214, 116]], 9, 1.5, KEMIK, 0.2);
  dolgu(t, [[98, 250], [126, 254], [156, 246], [182, 218]], [[98, 258], [126, 267], [158, 262], [188, 232]], 98, 186, (x, y, u) => 0.62 - u * 0.4 + (bulanik(x / 6, y / 4) - 0.5) * 0.24);
  t.kutu(112, 240, 52, 9, '#1c0e09');
  for (let k = 0; k < 9; k++) { const x = 100 + k * 7, L = 10 - k * 0.7; for (let j = 0; j < L; j++) { const g = (1 - j / L) * 2.4; for (let i = -Math.round(g); i <= g; i++) t.px(x + i + j * 0.2, 240 - k * 0.2 + j, ton(KEMIK, 0.86 - (i / 3) * 0.24 - j / L * 0.1, x + i, 240 + j)); } if (k < 8) for (let j = 0; j < L - 2; j++) t.kutu(x + 3 + j * 0.15, 254 - k * 0.6 - j, j < L / 2 ? 2 : 1, 1, KEMIK[j > 3 ? 4 : 3]); }
  dolgu(t, [[92, 232], [104, 218], [126, 210], [142, 194], [160, 182], [178, 178], [194, 190]], [[92, 238], [104, 243], [140, 241], [162, 237], [180, 226], [194, 204]], 92, 194, (x, y, u) => 0.84 - u * 0.52 + (bulanik(x / 7, y / 5) - 0.5) * 0.26 - (Math.abs(sin(x * 0.11 + y * 0.09)) < 0.06 ? 0.16 : 0) - (x - 92) / 700);
  for (let j = -9; j <= 9; j++) for (let i = -11; i <= 11; i++) { const d = Math.hypot((i + j * 0.3) / 10.5, j / 7.4); if (d < 1) t.px(156 + i, 210 + j, d > 0.8 ? (j > 0 ? KEMIK[4] : KEMIK[1]) : d > 0.5 ? '#1c0e09' : '#120a0c'); }
  for (let j = -3; j <= 3; j++) for (let i = -5; i <= 5; i++) if (Math.hypot(i / 5, (j + i * 0.3) / 2.6) < 1) t.px(109 + i, 227 + j, '#1c0e09');
  for (const [x0, y0, x1, y1] of [[128, 214, 136, 226], [136, 226, 132, 236], [174, 182, 180, 196], [180, 196, 176, 206]]) t.cizgi(x0, y0, x1, y1, KEMIK[1]);
  kemik(t, [[142, 200], [156, 194], [172, 198], [182, 206]], 5, 4, KEMIK, -0.1);
  kemik(t, [[164, 186], [166, 160], [184, 132], [208, 122]].map(([x, y]) => [x - 6, y - 2]), 11, 1.5, KEMIK);
  for (const [x, y, L] of [[134, 203, 9], [122, 211, 7], [112, 215, 5]]) kemik(t, [[x, y], [x + 1, y - L * 0.6], [x + 5, y - L]], 4, 1, KEMIK);
}
function kisi(t, x, y, h, m) { // pelerinli göçebe
  const C = ['#1a0d07', '#4c2611', '#8a4722', '#cc803a']; for (let j = 0; j < h; j++) { const u = j / h, g = u < 0.22 ? 1.6 + sin(u / 0.22 * Math.PI) * 0.8 : 1.6 + (u - 0.2) * h * 0.3; for (let i = -Math.round(g); i <= g; i++) t.px(x + i, y - h + j, ton(C, 0.45 + (i / g) * (m ? -0.42 : 0.42) - (u < 0.22 ? 0.1 : 0), x + i, y - h + j)); } t.px(x + (m ? -1 : 1), y - h + 2, '#ffc060'); t.kutu(x + (m ? -4 : 4), y - h - 3, 1, h + 3, '#744028');
}
function kamp(t) {
  // iki kubbe çadır, ateş, göçebeler
  for (const [x, R] of [[221, 15], [284, 13]]) { for (let j = -R; j <= 0; j++) for (let i = -R - 3; i <= R + 3; i++) if (Math.hypot(i / (R + 3), j / R) <= 1) t.px(x + i, 259 + j, ton(['#4c2611', '#8a5a34', '#c08c58', '#e8c088', '#fbecc8'], 0.5 + (x < 250 ? i : -i) / R * 0.34 - (Math.abs(i) % 7 === 0 ? 0.18 : 0) + j / R * 0.05, x + i, 259 + j)); t.kutu(x - 3, 251, 7, 12, '#4c2611'); t.kutu(x - 2, 252, 5, 11, '#ffb040'); t.kutu(x - 1, 254, 3, 9, '#ffe09a'); t.kutu(x, 259 - R - 6, 1, 6, PAS[1]); t.kutu(x + 1, 259 - R - 6, 4, 2, '#8fa9e6'); }
  t.kutu(247, 261, 9, 2, '#2e170b'); t.sprite(247, 249, ['....r....', '...ro....', '...oor...', '.r.oyo...', '.ooyyo.r.', '.oyywyoo.', '.oywwwyo.', 'royywwyor', '.oyywyyo.', '..ooyoo..', '...rrr...'], { r: '#cc4a1c', o: '#ff8c30', y: '#ffc860', w: '#fff6d8' });
  kisi(t, 239, 263, 14, 0); kisi(t, 263, 263, 13, 1); kisi(t, 270, 264, 11, 1);
}

// ---- Paletli maden aracı ----
function levha(t, x, y, w, h, p, k = 0) { // perçinli, lekeli zırh levhası
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const X = x + i, Y = y + j, e = Math.min(i, w - 1 - i); let v = 0.46 + k - (i / w) * 0.2 - (j / h) * 0.16 + (bulanik(X / 6, Y / 9) - 0.5) * 0.34; if (gur(X / 1.7, 3) > 0.68 && gur(X / 1.7, 9) * h > j) v -= 0.1; if (j === 0) v = 0.9 + k; else if (j === h - 1) v = 0.06; else if (i === 0) v += 0.22; else if (i % 14 === 13) v -= 0.22; else if ((j === 2 || j === h - 3) && i % 4 === 2 && e > 1) v += 0.2; t.px(X, Y, ton(p, v, X, Y)); }
}
function palet(t, x, y, w, h) {
  const R = h / 2; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const dx = i < R ? R - i : i > w - R ? i - w + R : 0, d = Math.hypot(dx, j - R + 0.5); if (d > R) continue; const k = R - d, a = dx ? Math.atan2(j - R, i < R ? -dx : dx) * R : i; t.px(x + i, y + j, k < 4 ? ton(CELIK, (Math.floor((a + 200) / 3) % 2 ? 0.62 : 0.18) - (j / h) * 0.3 - (i / w) * 0.12 + (k < 1 && j < 4 ? 0.2 : 0), x + i, y + j) : ton(PAS, 0.2 - j / h * 0.1, x + i, y + j)); }
  const n = Math.round((w - h) / (h * 0.6)) + 1; for (let k = 0; k < n; k++) { const cx = Math.round(x + R + (k * (w - h)) / (n - 1)), q = Math.round(R - 6); t.daire(cx, Math.round(y + R + 1), q, (i, j) => { const d = Math.hypot(i, j); return d > q - 1.2 ? ton(PAS, 0.72 - (i + j) / (q * 5), cx + i, j + 20) : d < 2 ? PAS[6] : Math.abs(sin(Math.atan2(j, i) * 2.5)) < 0.3 ? PAS[4] : ton(PAS, 0.36 - (i + j) / (q * 7), cx + i, j + 20); }); }
  levha(t, x + R * 0.4 | 0, y - 5, w - R * 0.8 | 0, 7, PAS, 0.08);
}
function lamba(t, x, y, c = '#ffd890') { t.kutu(x, y, 2, 2, c); isit(t, x, y, 8, 8, c, 0.6); t.kutu(x, y, 2, 2, '#fff6d8'); }
function pencereler(t, x, y, n, a, b = 3, h = 3) { for (let k = 0; k < n; k++) { const v = karma(x + k, y); t.kutu(x + k * a - 1, y - 1, b + 2, h + 2, PAS[1]); t.kutu(x + k * a, y, b, h, v < 0.22 ? PAS[2] : v < 0.6 ? '#ffb850' : '#ffe09a'); } }
function baca(t, x, y0, y1, g) { for (let y = y0; y < y1; y++) for (let i = -g; i <= g; i++) t.px(x + i, y, ton(CELIK, 0.52 - (i / g) * 0.34 + (Math.abs(i + g * 0.4) < 1 ? 0.2 : 0) - ((y - y0) % 11 === 5 ? 0.25 : 0), x + i, y)); t.kutu(x - g - 1, y0, g * 2 + 3, 3, CELIK[2]); t.kutu(x - g - 1, y0, g * 2 + 3, 1, CELIK[5]); for (let j = 0; j < 4; j++) t.kutu(x - g, y0 + 6 + j, g * 2 + 1, 1, j % 2 ? '#8a2a18' : '#cc5a28'); }
function arac(t, r) {
  // bacaların dumanı rüzgârla sağa yatar
  for (const [x, y] of [[470, 122], [486, 130], [502, 138]]) for (let k = 0; k < 34; k++) { const X = x + k * 2.3 + r() * 5, Y = y - 5 - Math.sqrt(k) * 5 + r() * 5, q = 3 + k * 0.26; for (let j = -q; j <= q; j++) for (let i = -q; i <= q; i++) if (Math.hypot(i, j) < q && (1 - k / 38) > esik(Math.round(X + i), Math.round(Y + j)) * 0.9) t.px(X + i, Y + j, ton(['#140b09', '#281510', '#44261a', '#6c402a'], 0.55 - i / q * 0.24 - j / q * 0.3, Math.round(X + i), Math.round(Y + j))); }
  // arka vinç kulesi
  for (let y = 134; y < 200; y++) { t.kutu(530, y, 2, 1, CELIK[3]); t.kutu(540, y, 2, 1, CELIK[2]); const k = (y - 134) % 10; t.px(531 + k, y, CELIK[3]); t.px(540 - k, y, CELIK[2]); } t.cizgi(535, 128, 574, 150, CELIK[3]); t.cizgi(535, 134, 574, 153, CELIK[2]); t.kutu(530, 128, 12, 7, PAS[4]); t.kutu(530, 128, 12, 1, PAS[6]); t.kutu(572, 152, 1, 34, CELIK[2]); t.kutu(569, 186, 7, 5, PAS[4]); lamba(t, 534, 125, '#ff6a40');
  baca(t, 470, 122, 180, 5); baca(t, 486, 130, 180, 5); baca(t, 502, 138, 180, 5);
  // arka gövde, depo küreleri
  levha(t, 452, 174, 104, 22, PAS, -0.02); for (const x of [520, 540]) { t.daire(x, 176, 9, (i, j) => (j > 3 ? null : ton(CELIK, 0.66 - (i + j) / 24 - (i === 0 ? 0.15 : 0), x + i, j + 20))); }
  levha(t, 404, 194, 160, 22, PAS, 0.05); levha(t, 392, 214, 178, 24, PAS, 0); for (let i = 0; i < 178; i++) for (let j = 0; j < 4; j++) t.px(392 + i, 234 + j, ((i + j) >> 2) % 2 ? '#c8902e' : PAS[1]);
  // köprüüstü: öne eğik, geniş camlı
  for (let j = 0; j < 40; j++) { const a = 412 - Math.round(j < 14 ? j * 0.8 : 11 - (j - 14) * 0.15); for (let x = a; x < 456; x++) t.px(x, 156 + j, ton(PAS, 0.6 - (x - a) / 100 - j / 130 + (bulanik(x / 5, j / 7) - 0.5) * 0.3 + (x === a ? 0.3 : 0), x, 156 + j)); }
  for (let j = 0; j < 8; j++) for (let i = 0; i < 44 + j; i++) t.px(407 - Math.round(j * 0.8) + i, 162 + j, (i + 2) % 9 === 0 ? PAS[1] : ton(['#b86428', '#ffa844', '#ffd070', '#fff0c0'], 0.92 - i / 70 - j / 26, 407 + i, j)); t.kutu(400, 170, 56, 2, PAS[1]); t.kutu(406, 153, 52, 4, PAS[4]); t.kutu(406, 153, 52, 1, PAS[6]);
  pencereler(t, 406, 177, 8, 6, 3, 3); pencereler(t, 404, 185, 8, 6, 3, 3); pencereler(t, 462, 180, 9, 6, 3, 4); pencereler(t, 414, 201, 11, 7, 4, 4); pencereler(t, 500, 201, 8, 7, 4, 4); pencereler(t, 402, 221, 4, 9, 5, 5);
  for (const [x, h] of [[418, 26], [426, 16], [444, 34]]) { t.kutu(x, 153 - h, 1, h, CELIK[3]); if (h > 20) lamba(t, x, 152 - h, '#ff6a40'); } t.daire(434, 146, 6, (i, j) => (i - j > 4 ? null : ton(CELIK, 0.7 - (i - j) / 18, i + 20, j + 20))); t.kutu(434, 146, 1, 8, CELIK[2]); t.cizgi(434, 146, 429, 141, CELIK[5]);
  // boru hatları, merdiven, havalandırma
  t.kutu(462, 206, 34, 3, CELIK[4]); t.kutu(462, 208, 34, 1, CELIK[1]); t.kutu(493, 194, 3, 14, CELIK[4]); for (let y = 196; y < 234; y += 3) { t.kutu(454, y, 6, 1, CELIK[5]); } t.kutu(453, 194, 1, 40, CELIK[4]); t.kutu(460, 194, 1, 40, CELIK[3]);
  for (const x of [470, 494, 518]) { t.daire(x, 225, 7, (i, j) => { const d = Math.hypot(i, j); return d > 6 ? ton(PAS, 0.8 - (i + j) / 24, i + 20, j + 20) : Math.abs(sin(Math.atan2(j, i) * 2 + 0.4)) > 0.6 ? CELIK[3] : '#0e0706'; }); }
  levha(t, 536, 218, 26, 15, CELIK, 0.05);
  // önde kazıcı: dişli tambur ve kol
  for (let q = 0; q < 6; q++) { t.cizgi(396, 214 + q, 368, 236 + q, q < 1 ? PAS[6] : q < 4 ? PAS[4] : PAS[1]); } t.cizgi(398, 206, 372, 230, CELIK[4]); t.cizgi(398, 207, 372, 231, CELIK[2]);
  for (let a = 0; a < 14; a++) { const u = a / 14 * 6.283; for (let s = 15; s < 23; s++) { const g = (23 - s) * 0.4; for (let w = -g; w <= g; w += 0.6) t.px(364 + Math.cos(u) * s - sin(u) * w, 246 + sin(u) * s + Math.cos(u) * w, ton(CELIK, 0.72 - (Math.cos(u) + sin(u)) * 0.2 - w * 0.12, 364 + s, a * 3)); } }
  t.daire(364, 246, 17, (i, j) => { const d = Math.hypot(i, j); return d > 15 ? ton(PAS, 0.86 - (i + j) / 60, i + 20, j + 20) : d > 11 ? ton(PAS, 0.42 - (i + j) / 70, i + 20, j + 20) : d > 9.5 ? PAS[5] : d < 3 ? PAS[6] : Math.abs(sin(Math.atan2(j, i) * 3)) < 0.35 ? PAS[4] : PAS[1]; });
  palet(t, 398, 242, 78, 30); palet(t, 484, 242, 86, 30);
  for (const [x, y] of [[396, 212], [404, 194], [562, 196], [568, 216], [456, 172], [550, 174]]) lamba(t, x, y);
}
// Işıldak: tozda görünen huni
function huni(t, x, y, a0, a1, L, guc) { for (let j = -L; j <= L; j++) for (let i = -L; i <= 0; i++) { const d = Math.hypot(i, j), a = Math.atan2(j, -i); if (d > L || d < 2 || a < a0 || a > a1 || y + j > 272) continue; const e = Math.min(a - a0, a1 - a) / (a1 - a0) * 2, v = guc * (1 - d / L) * (0.5 + e * 0.5) * 4, k = Math.min(3, Math.floor(v) + (v % 1 > esik(x + i, y + j) ? 1 : 0)), c = t.al(x + i, y + j); if (k > 0 && c) t.px(x + i, y + j, kar(c, '#ffe0a0', k * 0.15)); } }

function sahne() {
  const t = new Tuval(W, H), r = rng(1965);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(GOK, (sinir(y / 246, 0, 1)) ** 1.35 * 0.86 + (bulanik(x / 80 + y / 60, y / 9) - 0.5) * 0.2, x, y));
  for (let k = 0; k < 170; k++) { const x = r() * 420, y = r() ** 1.2 * 170; t.px(x, y, k % 4 ? '#a4704c' : k % 8 ? '#fff0cc' : '#a4bce8'); }
  ay(t, 262, 122, 27, AY1, 10); ay(t, 310, 106, 11, AY2, 44);
  // tüy gibi yüksek toz şeritleri
  for (let k = 0; k < 20; k++) { const x0 = r() * 380 - 30, y0 = 110 + r() * 80, L = 50 + r() * 110; for (let i = 0; i < L; i++) { const g = 2 * sin(i / L * Math.PI) * gur(i / 8, k * 5); for (let q = 0; q < g; q++) { const X = Math.round(x0 + i), Y = Math.round(y0 - q - i * 0.05), c = t.al(X, Y); if (c) t.px(X, Y, kar(c, '#e8954e', 0.3)); } } }
  // ufuktaki kaya kuleleri
  for (const [x, h, g] of [[20, 62, 15], [46, 40, 10], [72, 74, 9], [102, 34, 16], [132, 50, 8], [330, 30, 12]]) for (let j = 0; j < h; j++) { const q = g * (0.72 + (j / h) * 0.5 + (gur(j / 4, x) - 0.5) * 0.34); for (let i = -Math.round(q); i <= q; i++) t.px(x + i, 226 - h + j, ton(['#40200f', '#6a3519', '#965026', '#c0743c'], 0.44 - (i / q) * 0.3 + (gur((x + i) / 3, j / 13) - 0.5) * 0.5 + (gur(3, (x * 9 + j) / 2.6) - 0.5) * 0.3 + (j / h) * 0.26, x + i, 226 - h + j)); }
  firtina(t, r);
  for (const [x, y, y1] of [[566, 88, 178], [414, 146, 196], [604, 120, 220]]) { isit(t, x, (y + y1) / 2, 46, 58, '#e8b0a0', 0.5); simsek(t, x, y, y1, r); }
  // kum tepeleri: keskin sırt, rüzgâr dalgacıkları
  for (const [n, k, b] of [[[[0, 224], [70, 214], [160, 230], [260, 218], [340, 234], [430, 226], [540, 238], [640, 224]], 0.02, 70], [[[0, 246], [90, 240], [200, 254], [330, 250], [420, 262], [640, 256]], 0.05, 80]]) for (let x = 0; x < W; x++) { const y0 = Math.round(sirt(n, x)), e = sirt(n, x + 4) - sirt(n, x - 4); for (let y = y0; y < 300; y++) { const d = y - y0; t.px(x, y, ton(KUM, 0.68 + k - sinir(e / 5, -1, 1) * 0.17 * Math.max(0, 1 - d / 24) - d / b * 0.42 - Math.max(0, x - 330) / 1500 + (sin(y * 1.5 + x * 0.1 + sin(x * 0.04) * 4) > 0.45 ? 0.07 : 0) + (d < 1 ? 0.18 : 0), x, y)); } }
  iskelet(t, r);
  arac(t, r);
  // ön kum: her şeyin dibini örter
  for (let x = 0; x < W; x++) { const y0 = Math.round(sirt([[0, 262], [80, 258], [130, 264], [200, 263], [300, 265], [360, 262], [420, 270], [560, 270], [640, 262]], x) + sin(x * 0.21) * 0.8); for (let y = y0; y < H; y++) { const d = y - y0, dal = sin(y * 1.45 + x * 0.09 + sin(x * 0.037) * 3.5 + gur(x / 40, y / 16) * 5) * Math.max(0, 1 - d / 58); t.px(x, y, ton(KUM, Math.max(0.06, 0.6 - d / 64) + (dal > 0.42 ? 0.08 : dal < -0.6 ? -0.04 : 0) + (bulanik(x / 30, y / 7) - 0.5) * 0.16 + (d < 1 ? 0.16 : 0), x, y)); } }
  // araçtan kalan palet izi, tamburun savurduğu kum
  for (let x = 560; x < W; x++) for (const y of [274, 282]) if (x % 4 < 2) t.kutu(x, y, 1, 3, KUM[1]);
  for (let k = 0; k < 420; k++) { const a = r() * 1.5 + 0.35, L = r() ** 1.6 * 52, X = 362 - Math.cos(a) * L * 1.1, Y = 266 - sin(a) * L * 0.8; t.px(X, Y, KUM[3 + Math.floor(r() * 4)]); }
  isit(t, 251, 268, 58, 12, '#ff9a40', 0.6);
  huni(t, 398, 166, 0.18, 0.62, 200, 0.62); huni(t, 396, 212, -0.12, 0.16, 120, 0.4);
  isit(t, 430, 166, 46, 26, '#ffb850', 0.4); isit(t, 480, 212, 100, 34, '#ffb060', 0.2);
  // rüzgârda uçan kum: yatay çizgiler, sağda yoğun
  for (let k = 0; k < 330; k++) { const x = W - r() ** 1.25 * W, y = 130 + r() * 170, L = 3 + Math.floor(r() * 16); for (let i = 0; i < L; i++) { const X = Math.round(x + i), Y = Math.round(y + i * 0.12), c = t.al(X, Y); if (c && (i + k) % 5) t.px(X, Y, kar(c, '#f0b468', 0.3)); } }
  azalt(t, 240);
  return t;
}

module.exports = { sahne, zemin: '#120a0c', perde: '42, 26, 13', yol: ['#cc803a', '#743c19', '#2e170b'] };
