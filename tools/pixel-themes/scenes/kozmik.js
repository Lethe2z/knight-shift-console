'use strict';
// Kozmik: küçük bir gökcisminin yüzeyinden sessiz evren. Solda yörünge halkaları ve uydularıyla halkalı dev gezegen, sağda yıldız tozundan sarmal gökada ve onu izleyen gezgin.
const { Tuval, rng, BAYER } = require('../canvas');
const W = 640, H = 360;

// ---- Çizim yardımcıları ----
const kis = (v, a, b) => Math.min(b, Math.max(a, v));
const coz = (c) => { const n = parseInt(c.slice(1, 7), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const hex = (r) => '#' + r.map((v) => Math.round(kis(v, 0, 255)).toString(16).padStart(2, '0')).join('');
const bayer = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
// Rampadan ton seç (v 0..1); bantlar arası dar taramalı geçiş
function ton(x, y, v, P) {
  const k = kis(v, 0, 0.9999) * (P.length - 1), i = Math.floor(k);
  return kis((k - i - 0.5) * 1.8 + 0.5, 0, 1) > bayer(x, y) ? P[i + 1] : P[i];
}
// Toplamalı ışık halesi
function isik(t, cx, cy, rx, ry, c, g) {
  const q = coz(c);
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry), e = t.al(x, y);
    if (d < 1 && e) t.px(x, y, hex(coz(e).map((v, i) => v + q[i] * g * (1 - d) * (1 - d))));
  }
}
// Silindir/koni: iki uç arasında enine gölgeli tüp
function tup(t, x0, y0, x1, y1, r0, r1, P, yon = 1) {
  const L = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / L, uy = (y1 - y0) / L, R = Math.max(r0, r1) + 1;
  for (let y = Math.floor(Math.min(y0, y1) - R); y <= Math.max(y0, y1) + R; y++) for (let x = Math.floor(Math.min(x0, x1) - R); x <= Math.max(x0, x1) + R; x++) {
    const a = (x - x0) * ux + (y - y0) * uy, b = (-(x - x0) * uy + (y - y0) * ux) * yon;
    if (a < -0.5 || a > L + 0.5) continue;
    const r = r0 + ((r1 - r0) * a) / L; if (Math.abs(b) > r) continue;
    const n = b / (r + 0.5), v = 0.95 - Math.abs(n + 0.4) * 0.75;
    t.px(x, y, ton(x, y, v, P));
  }
}
function gurultu(tohum) {
  const r = rng(tohum), g = Array.from({ length: 4096 }, () => r());
  const n = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), w = v * v * (3 - 2 * v);
    const a = (p, q) => g[((p & 63) + (q & 63) * 64) & 4095];
    return (a(i, j) * (1 - s) + a(i + 1, j) * s) * (1 - w) + (a(i, j + 1) * (1 - s) + a(i + 1, j + 1) * s) * w;
  };
  return (x, y) => n(x, y) * 0.55 + n(x * 2.1 + 7, y * 2.1 + 3) * 0.3 + n(x * 4.3 + 1, y * 4.3 + 9) * 0.15;
}
// Işık karışımlarını sınırlı palete taramalı indirger
function indir(t, pal, guc = 14) {
  const P = [...new Set(pal)].map((c) => [c, ...coz(c)]), var_ = new Set(pal), bel = new Map();
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
    const c = t.al(x, y); if (var_.has(c)) continue;
    const an = c + ((y & 3) * 4 + (x & 3)); let s = bel.get(an);
    if (!s) {
      const o = (bayer(x, y) - 0.5) * guc, [r, g, b] = coz(c); let en = 1e9;
      for (const [h, R, G, B] of P) { const d = 3 * (r + o - R) ** 2 + 5 * (g + o - G) ** 2 + 2 * (b + o - B) ** 2; if (d < en) { en = d; s = h; } }
      bel.set(an, s);
    }
    t.px(x, y, s);
  }
}
// Ayrı katmana çizip ışıklı üst / koyu alt kenarla basar
const katman = () => new Tuval(W, H);
function bas(t, k, ust, alt) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = k.d[y * W + x]; if (!c) continue;
    t.px(x, y, ust && !k.al(x, y - 1) ? ust : alt && !k.al(x, y + 1) ? alt : c);
  }
}

const GOK = ['#03030c', '#07071a', '#0d0c2a', '#151340', '#211c5c', '#33297e', '#4d3aa2'];
const PEMBE = ['#0d0a26', '#1f1140', '#3a1a62', '#5f2a8c', '#8d45b6', '#c77dff'];
const GEZEGEN = ['#0c0824', '#1d1145', '#38206c', '#5d3494', '#8a51b4', '#bd7bc9', '#e6abd2', '#ffdcd8'];
const ALTIN = ['#3a2440', '#6e4452', '#a87262', '#d9a672', '#ffd36e', '#fff0c0'];
const MAVI = ['#0e1636', '#1b2a62', '#2f4a9c', '#4d74d4', '#7aa2ff', '#b9ceff', '#eef0ff'];
const TAS = ['#07061a', '#0e0c28', '#18153a', '#25204f', '#382f6c', '#544a90', '#7d72ba'];
const EK = ['#ffffff', '#e2b8ff', '#ff9ad0', '#9aa3d8', '#2c3a7a', '#6a4cff', '#a3427e', '#fff7e4', '#6e5cc4', '#9c86e0'];

const topla = (t, x, y, c, g) => { const e = t.al(x, y); if (e && g > 0) { const q = coz(c); t.px(x, y, hex(coz(e).map((v, i) => v + q[i] * g))); } };

// Gökada: eğik disk üzerinde iki ana + iki ince logaritmik kol
function gokada(t, cx, cy, R, egim, basik, n, r) {
  const C = Math.cos(egim), S = Math.sin(egim);
  const isi = (x, y) => {
    const a = (x - cx) * C + (y - cy) * S, b = (-(x - cx) * S + (y - cy) * C) / basik, d = Math.hypot(a, b), q = Math.atan2(b, a);
    if (d > R * 1.25) return [0, 0, d];
    const f = q * 2 - Math.log(d / 9 + 0.35) * 5.4, kol = Math.max(0, Math.cos(f)) ** 2.2 + 0.32 * Math.max(0, Math.cos(f + 2.7)) ** 4;
    const toz = n(x / 6 + 5, y / 5), son = kis(1.12 - d / R, 0, 1) ** 0.75;
    return [(kol * (0.45 + toz) * 0.95 + 0.16) * son, Math.exp(-((d / (R * 0.2)) ** 1.35)), d, Math.cos(f - 1.1) > 0.8 && toz > 0.45];
  };
  for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R * 1.3); x <= cx + R * 1.3; x++) {
    const [k, m, d, serit] = isi(x, y); if (k + m < 0.02) continue;
    const u = kis(d / R, 0, 1);
    topla(t, x, y, u < 0.35 ? '#c77dff' : u < 0.7 ? '#7a6cff' : '#4d74d4', k * 0.9 * (serit ? 0.45 : 1)); topla(t, x, y, '#ff9ad0', k * 0.3 * (1 - u)); topla(t, x, y, '#ffd9a0', m * 1.15);
  }
  for (let i = 0; i < 1500; i++) { // yıldız tozu
    const x = Math.round(cx + (r() - 0.5) * R * 2.5), y = Math.round(cy + (r() - 0.5) * R * 1.7), [k, , d] = isi(x, y);
    if (r() < k * 0.85 - 0.12) t.px(x, y, d < R * 0.3 ? '#fff0c0' : r() < 0.3 ? '#ffffff' : r() < 0.4 ? '#ff9ad0' : r() < 0.6 ? '#b9ceff' : '#e2b8ff');
  }
}

// Kraterli uydu
function uydu(t, cx, cy, r, P, n) {
  t.daire(cx, cy, r, (i, j) => { const z = Math.sqrt(Math.max(0, 1 - (i * i + j * j) / (r * r + r))); return ton(cx + i, cy + j, 0.22 + (-i * 0.55 - j * 0.5) / r * 0.42 + z * 0.4 + (n((cx + i) / 3, (cy + j) / 3) - 0.5) * 0.35, P); });
}

const HX = 198, HY = 178, HA = -0.33; // halkalı gezegen
function yorunge(t, rx, ry, c, bas0, on) {
  const N = Math.round(rx * 7), C = Math.cos(HA), S = Math.sin(HA);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 6.2832, onde = Math.sin(a) > 0; if (onde !== on) continue;
    const x = Math.round(HX + Math.cos(a) * rx * C - Math.sin(a) * ry * S), y = Math.round(HY + Math.cos(a) * rx * S + Math.sin(a) * ry * C);
    const kuyruk = ((a - bas0 + 12.566) % 6.2832) / 6.2832; // uydunun ardındaki iz parlak
    if (y < 288) t.px(x, y, kuyruk > 0.82 ? '#b9ceff' : kuyruk > 0.62 ? '#4d74d4' : onde ? '#33297e' : '#211c5c');
  }
}
const yerde = (rx, ry, a) => { const C = Math.cos(HA), S = Math.sin(HA); return [Math.round(HX + Math.cos(a) * rx * C - Math.sin(a) * ry * S), Math.round(HY + Math.cos(a) * rx * S + Math.sin(a) * ry * C)]; };

function halkalar(t, on, n) {
  const C = Math.cos(HA), S = Math.sin(HA), R = 104, B = 0.235;
  for (let y = HY - 60; y <= HY + 60; y++) for (let x = HX - 112; x <= HX + 112; x++) {
    const a = (x - HX) * C + (y - HY) * S, b = (-(x - HX) * S + (y - HY) * C) / B, d = Math.hypot(a, b);
    if ((b > 0) !== on || d < 58 || d > R) continue;
    if (d > 82 && d < 85.5) continue; // boşluk
    if (d > 98 && d < 99.4) continue;
    const golge = !on && a > -6 && Math.abs(b) < 90 && a < 40; // gezegenin gölgesi arkaya düşer
    const v = 0.55 + 0.3 * Math.sin(d * 1.9) * Math.sin(d * 0.71) + (n(d / 1.7, 3) - 0.5) * 0.5 - (d < 66 ? (66 - d) * 0.05 : 0) - a * 0.0016;
    if (d < 64 && v < bayer(x, y) * 0.7) continue;
    t.px(x, y, golge ? ton(x, y, v * 0.4, ALTIN) : ton(x, y, v, d < 82 ? ALTIN : ['#33297e', '#5f2a8c', '#8d45b6', '#c77dff', '#e2b8ff', '#ffffff']));
  }
}
function gezegen(t, n, m) {
  const R = 46, C = Math.cos(HA), S = Math.sin(HA);
  isik(t, HX, HY, 92, 86, '#6a4cff', 0.62);
  for (let j = -R - 2; j <= R + 2; j++) for (let i = -R - 2; i <= R + 2; i++) {
    const d = Math.hypot(i, j); if (d > R + 1.6) continue;
    const x = HX + i, y = HY + j; if (d > R + 0.3) { if (-i - j > 6) t.px(x, y, '#9c86e0'); continue; }
    const z = Math.sqrt(Math.max(0, R * R - d * d)) / R, a = (i * C + j * S) / R, b = (-i * S + j * C) / R;
    const enlem = b * 9 + z * 1.6 + (n(a * 5 / (0.35 + z) + 20, b * 7) - 0.5) * 1.5, isi = -i / R * 0.5 - j / R * 0.42 + z * 0.62;
    let v = 0.12 + isi * 0.78 + 0.13 * Math.sin(enlem * 2.2) + 0.07 * Math.sin(enlem * 5.1) + (m(a * 9 + 4, b * 26) - 0.5) * 0.14;
    const f = Math.hypot((a + 0.28) / 0.2, (b - 0.42) / 0.1); if (f < 1) v += f > 0.7 ? 0.16 : f > 0.4 ? -0.16 : 0.06; // fırtına gözü
    const hb = b / 0.235, hd = Math.hypot(a * R, (b * R - 9) / 0.235); if (b > -0.4 && hd > 58 && hd < 100 && hb > -2 && b * R - 9 < 0 && isi > 0) v -= 0.24; // halka gölgesi
    t.px(x, y, ton(x, y, v, GEZEGEN));
  }
}

function kristal(t, x, y, h, w, yat, P) {
  for (let j = 0; j < h; j++) { const u = j / h, g = u > 0.78 ? w * (1 - u) / 0.22 : w * (0.75 + u * 0.3), cx = x + yat * j; for (let i = -g; i <= g; i++) t.px(cx + i, y - j, i < -g * 0.35 ? P[4] : i < g * 0.2 ? P[3] : P[2]); t.px(cx - g, y - j, P[5]); }
  t.cizgi(x - w * 0.2, y, x + yat * h * 0.8 - w * 0.2, y - h * 0.8, P[5]);
}
// Yüzen kaya: üstü aydınlık, altı sivri
function kaya(t, cx, cy, w, h, n, kr) {
  const k = katman();
  for (let i = -w; i <= w; i++) { const u = i / w, a = h * 0.32 * Math.sqrt(1 - u * u) * (0.6 + n(cx + i / 5, 2) * 0.8), b = h * Math.sqrt(1 - u * u) * (0.35 + n(cx + i / 4, 7) * 0.9); for (let j = -a; j <= b; j++) t && k.px(cx + i, cy + j, ton(Math.round(cx + i), Math.round(cy + j), 0.62 - (j + a) / (a + b) * 0.55 - u * 0.12 + (n((cx + i) / 4, (cy + j) / 3) - 0.5) * 0.5, TAS)); }
  if (kr) for (const [i, hh, q] of kr) kristal(t, cx + i, cy - 1, hh, 2, q, i % 2 ? PEMBE : MAVI);
  bas(t, k, TAS[6], TAS[0]);
}

function gezgin(t, x, y) { // kayada oturan gezgin, sırtı bize yarım dönük
  t.sprite(x, y, [
    '....wwwww.......', '..wwwwwwaww.....', '.wwwwwbbbbaw....', '.wwwwbbccbba....', 'wwwwwbccvbba....', 'wwwwwbcvvbba....', '.wwwwbbvbbaa....', '.dwwwwbbbaa.....', '..ddwwwwaa......', '.ooddddddw......',
    'dggwwwwwwww.....', 'dgggwwwwwwww....', 'dggpwwwddwww....', 'dgggwwwwddwww...', 'dggpdwwwwwdwww..', 'dgggdwwwwwwdaaw.', '.dggdwwwwwwwwaa.', '.dddwwwwwwwwwwww', '..ddwwwwwwwwwwwww', '...ddddddddddwwww', '............ddwww', '.............dwww', '.............dwww', '.............ddww', '............dwwwww', '............dddddd',
  ], { w: '#b9ceff', a: '#eef0ff', d: '#544a90', b: '#151340', c: '#ff9ad0', v: '#c77dff', g: '#33297e', p: '#ffd36e', o: '#ffd36e' });
}

function sahne() {
  const t = new Tuval(W, H), r = rng(88), n = gurultu(31), m = gurultu(72);
  // Bulutsu: bükülmüş gürültü perdeleri
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const bx = n(x / 70, y / 60) * 3.4, by = m(x / 64 + 5, y / 58) * 3.4, v = n(x / 62 + bx, y / 50 + by), p = m(x / 80 + by, y / 46 + bx + 9);
    const bant = Math.exp(-(((y - 150 - (320 - x) * 0.26) / 92) ** 2)), g = (v - 0.3) * 1.25 * (0.35 + bant * 0.8);
    const s = (p - 0.5) * 2.4 * bant;
    t.px(x, y, s > 0.12 + bayer(x, y) * 0.2 ? ton(x, y, s * 0.72, PEMBE) : ton(x, y, 0.07 + g, GOK));
    if (r() < 0.006 + bant * 0.018) t.px(x, y, ['#4d3aa2', '#6e5cc4', '#9aa3d8', '#7aa2ff', '#ffffff'][Math.floor(r() * 5)]);
  }
  for (const [x, y, b, c] of [[118, 112, 4, '#b9ceff'], [300, 118, 5, '#e2b8ff'], [352, 226, 3, '#ffd36e'], [520, 246, 4, '#b9ceff'], [278, 250, 3, '#ff9ad0'], [96, 238, 3, '#ffd36e'], [548, 108, 4, '#ff9ad0'], [330, 70, 5, '#b9ceff'], [36, 160, 5, '#e2b8ff'], [604, 190, 5, '#b9ceff'], [384, 100, 3, '#ffffff']]) {
    isik(t, x, y, b * 3, b * 3, c, 0.45); for (let i = -b; i <= b; i++) { const q = Math.abs(i) > b / 2 ? '#6e5cc4' : c; t.px(x + i, y, q); t.px(x, y + i, q); } t.px(x, y, '#ffffff');
  }
  gokada(t, 444, 168, 108, -0.36, 0.54, n, r);

  // Yörünge halkaları ve uydular
  const Y = [[128, 40, 2.62], [154, 54, 5.75], [186, 72, 0.62]];
  for (const [a, b, q] of Y) yorunge(t, a, b, 0, q, false);
  halkalar(t, false, n); gezegen(t, n, m); halkalar(t, true, n);
  for (const [a, b, q] of Y) yorunge(t, a, b, 0, q, true);
  { const [x, y] = yerde(128, 40, 2.62); isik(t, x, y, 16, 16, '#7aa2ff', 0.4); uydu(t, x, y, 6, MAVI, n); }
  { const [x, y] = yerde(154, 54, 5.75); isik(t, x, y, 14, 14, '#ffd36e', 0.35); uydu(t, x, y, 5, ALTIN, m); }
  { const [x, y] = yerde(186, 72, 0.62); isik(t, x, y, 20, 20, '#c77dff', 0.35); uydu(t, x, y, 8, GEZEGEN, m); }
  // Kuyruklu yıldız
  for (let i = 0; i < 74; i++) { const u = i / 74, g = 1 + u * 4; for (let j = -g; j <= g; j++) { const x = Math.round(392 + i), y = Math.round(106 - i * 0.34 + j); if ((1 - u) * (1 - Math.abs(j / g) * 0.6) > bayer(x, y)) t.px(x, y, u < 0.12 ? '#ffffff' : u < 0.4 ? '#b9ceff' : u < 0.7 ? '#7aa2ff' : '#4d3aa2'); } }
  isik(t, 392, 106, 13, 13, '#b9ceff', 0.8); t.daire(392, 106, 2, '#ffffff');

  // Yüzen kayalar
  kaya(t, 330, 254, 17, 15, n, [[-6, 12, -0.25], [1, 19, 0.05], [7, 11, 0.3]]); kaya(t, 540, 226, 12, 11, m, [[-3, 12, -0.2], [4, 9, 0.25]]);
  kaya(t, 106, 254, 11, 10, m); kaya(t, 300, 226, 5, 5, n); kaya(t, 362, 238, 6, 6, m); kaya(t, 518, 204, 4, 4, n); kaya(t, 568, 250, 7, 7, n); kaya(t, 40, 214, 14, 13, n, [[0, 14, 0.1]]);

  // Zemin: kraterli yüzey, hafif eğri ufuk
  const ufuk = (x) => 281 + ((x - 320) / 320) ** 2 * 7 - 4 * (n(x / 34, 6) - 0.5) - 2 * (n(x / 7, 1) - 0.5);
  for (let x = 0; x < W; x++) { const u0 = Math.round(ufuk(x)); for (let y = u0; y < H; y++) { const d = y - u0; t.px(x, y, d === 0 ? '#7d72ba' : d === 1 ? '#544a90' : ton(x, y, 0.5 - d * 0.0065 + (n(x / 16, y / 5) - 0.5) * 0.42 - (d > 6 ? 0.05 : 0), TAS)); } }
  for (const [x, y, a, b] of [[150, 300, 22, 4], [262, 293, 13, 2], [396, 306, 30, 5], [520, 296, 18, 3], [66, 314, 34, 6], [308, 324, 36, 6], [586, 322, 36, 7], [200, 340, 44, 7], [470, 342, 50, 8], [340, 296, 8, 2]]) for (let j = -b - 1; j <= b + 1; j++) for (let i = -a - 2; i <= a + 2; i++) { const d = Math.hypot(i / a, j / b); if (d < 0.86) t.px(x + i, y + j, ton(x + i, y + j, 0.02 + (j / b + 1) * 0.12, TAS)); else if (d < 1.12) { const k = 0.36 + (j / b) * 0.16 - i / a * 0.14 - (y > 318 ? 0.1 : 0) + (n((x + i) / 4, y) - 0.5) * 0.3; t.px(x + i, y + j, ton(x + i, y + j, k, TAS)); } }
  for (let i = 0; i < 210; i++) { const x = Math.floor(r() * W), y = Math.round(288 + r() * r() * 70), s = 1 + Math.floor(r() * 3); t.kutu(x, y, s, 1, TAS[y < 305 ? 5 : 3]); t.kutu(x, y + 1, s, 1, TAS[0]); }
  // Kristal öbekleri
  for (const [x, P, L] of [[132, PEMBE, [[-9, 14, -0.35], [8, 17, 0.35], [-3, 27, -0.08], [4, 21, 0.14]]], [252, MAVI, [[-6, 10, -0.3], [5, 13, 0.3], [0, 19, 0.02]]], [532, PEMBE, [[-8, 16, -0.3], [9, 13, 0.4], [1, 25, 0.06]]], [30, MAVI, [[-8, 22, -0.2], [6, 30, 0.12]]], [600, MAVI, [[-7, 26, -0.15], [6, 18, 0.25]]]]) {
    const y = Math.round(ufuk(x)) + 5; isik(t, x, y - 8, 40, 24, P === MAVI ? '#4d74d4' : '#8d45b6', 0.6);
    for (const [i, h, q] of L) kristal(t, x + i, y, h, h > 18 ? 4 : 3, q, P); t.kutu(x - 14, y, 28, 1, TAS[5]); t.kutu(x - 12, y + 1, 24, 1, TAS[1]);
  }
  // Gezgin ve küçük teleskobu
  for (let i = -15; i <= 16; i++) for (let j = 0; j < 11 - Math.abs(i) * 0.35; j++) t.px(398 + i, 281 - j + 1, j > 8.5 - Math.abs(i) * 0.35 ? TAS[6] : ton(398 + i, 282 - j, 0.35 + j * 0.025 - i * 0.008, TAS));
  gezgin(t, 390, 252);
  for (const q of [-9, 0, 9]) t.cizgi(438, 262, 438 + q, 283, q ? '#7d72ba' : '#544a90');
  { const k = katman(); tup(k, 428, 267, 452, 250, 2.4, 3.6, ['#3a2440', '#6e4452', '#a87262', '#d9a672', '#ffd36e', '#fff0c0']); bas(t, k); tup(t, 451, 251, 455, 248, 4.4, 4.4, MAVI); t.kutu(436, 261, 4, 3, '#b9ceff'); }

  indir(t, [...GOK, ...PEMBE, ...GEZEGEN, ...ALTIN, ...MAVI, ...TAS, ...EK], 14);
  return t;
}

module.exports = { sahne, zemin: '#07071a', perde: '10, 11, 30', yol: ['#7d72ba', '#382f6c', '#18153a'] };
