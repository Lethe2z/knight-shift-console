'use strict';
// Ay Işığı: bulut denizinin üstü. Solda bulutlardan yükselen uykulu balina, sağda gümüş dolunay, fenerli küçük sandal ve bulutu delen kayadaki ev.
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
function karis(t, x, y, c, a) {
  const e = t.al(x, y); if (!e || a <= 0) return;
  const p = coz(e), q = coz(c); t.px(x, y, hex(p.map((v, i) => v + (q[i] - v) * a)));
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
function cokgen(t, p, f) {
  const ys = p.map((q) => q[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
    const k = [];
    p.forEach(([x0, y0], i) => { const [x1, y1] = p[(i + 1) % p.length]; if ((y0 <= y + 0.01) !== (y1 <= y + 0.01)) k.push(x0 + ((x1 - x0) * (y + 0.01 - y0)) / (y1 - y0)); });
    k.sort((a, b) => a - b);
    for (let i = 0; i + 1 < k.length; i += 2) for (let x = Math.round(k[i]); x <= Math.round(k[i + 1]); x++) t.px(x, y, typeof f === 'function' ? f(x, y) : f);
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
const karma = (a, b, s) => { let h = Math.imul(a + 374761, 668265263) ^ Math.imul(b + s * 97, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

const GOK = ['#070a12', '#0a0f1c', '#0f162a', '#16203b', '#1f2d50', '#2c3f6a', '#3f5688'];
const BULUT = ['#0a0f1c', '#121a2f', '#1b2744', '#293a60', '#3d527f', '#5a72a4', '#7f9bd6', '#a6bae6', '#ccd8f4'];
const AYP = ['#4e5f8c', '#6d80ae', '#8c9fca', '#a9bae0', '#c2cfee', '#d8e2f7', '#ebf1fd'];
const BALINA = ['#0a1020', '#121c34', '#1d2b4b', '#2d4068', '#445c8b', '#6680b2', '#93abd8', '#c4d3f2'];
const KARIN = ['#1d2b4b', '#36496f', '#566b96', '#8094be', '#aabbde', '#d3def5'];
const KAYA = ['#080c18', '#10172a', '#1a243d', '#283654', '#3c4e74', '#5b7099', '#8a9fca'];
const EK = ['#ffffff', '#e8eefb', '#b8c7ea', '#ffe6b0', '#d9b46e', '#7d6238', '#34415f', '#93a0bf', '#172033', '#ffd08a'];
const AX = 428, AY_ = 162, AR = 54;

// Kümülüs sırası: üst üste yuvarlaklar; ışık ayın yönünden
function bulut(t, yy, enAz, enCok, tohum, koyu, parlak, derin) {
  const r = rng(tohum), L = [];
  for (let x = -20; x < W + 20;) { const q = enAz + r() * (enCok - enAz); L.push([x, yy(x) + r() * q * 0.5, q]); if (r() > 0.45) L.push([x + q * 0.3, yy(x) - q * 0.55, q * 0.62]); x += q * (0.75 + r() * 0.5); }
  L.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const k = katman();
  const g = gurultu(tohum + 100);
  for (const [cx, cy, q] of L) {
    const dx = AX - cx, yon = kis(dx / 160, -1, 1), yakin = Math.exp(-((dx / 210) ** 2)), f0 = cx * 0.7;
    for (let j = -Math.ceil(q * 1.15); j <= derin; j++) for (let i = -Math.ceil(q * 1.15); i <= q * 1.15; i++) {
      const a = Math.atan2(j, i), R = q * (0.86 + 0.2 * Math.abs(Math.sin(a * 2.6 + f0)) + 0.1 * (g((cx + i) / 3, (cy + j) / 3) - 0.5)), d = Math.hypot(i, j > 0 ? j * 0.2 : j); if (d > R) continue;
      const h = -j / R, isi = kis(0.42 + h * 0.62 + (i / R) * yon * 0.2 + (g((cx + i) / 7, (cy + j) / 5) - 0.5) * 0.5 + (d > R - 1.3 && j < 0 ? 0.12 : 0), 0, 1);
      const v = koyu + (parlak - koyu) * isi ** 1.4 * (0.42 + yakin * 0.62) - Math.max(0, j) * 0.004;
      const X = Math.round(cx + i), Y = Math.round(cy + j); if (Y < H) k.px(X, Y, ton(X, Y, v, BULUT));
    }
  }
  bas(t, k);
}

function dolunay(t, n, m) {
  isik(t, AX, AY_, 250, 190, '#5f7cc0', 0.5); isik(t, AX, AY_, 120, 112, '#9fb4e6', 0.4);
  for (const [q, g] of [[84, 0.1], [85, 0.13], [86, 0.09]]) for (let i = 0; i < q * 7; i++) { const a = i / (q * 7) * 6.2832; karis(t, Math.round(AX + Math.cos(a) * q), Math.round(AY_ + Math.sin(a) * q), '#b8c7ea', g * 0.8); }
  const kr = [[-20, -18, 9], [12, -28, 6], [24, 6, 11], [-8, 22, 13], [-32, 8, 6], [4, -6, 5], [30, -20, 5], [18, 32, 6], [-26, 30, 4], [-6, -38, 4], [40, 16, 4], [-40, -8, 4], [2, 42, 4], [-14, 2, 3], [10, 14, 3]];
  t.daire(AX, AY_, AR, (i, j) => {
    const d = Math.hypot(i, j) / AR, z = Math.sqrt(Math.max(0, 1 - d * d)); let v = 0.72 + z * 0.18 - (i * 0.4 + j * 0.5) / AR * 0.13;
    const den = n(i / 24 + 20, j / 22 + 20); if (den > 0.5) v -= Math.min(0.32, (den - 0.5) * 2.6); v += (m(i / 4 + 30, j / 4 + 30) - 0.5) * 0.14;
    for (const [a, b, q] of kr) { const e = Math.hypot(i - a, j - b) / q; if (e < 0.8) v += -0.17 + ((i - a) + (j - b)) / q * 0.13; else if (e < 1.12) v += (i - a) + (j - b) < 0 ? 0.14 : -0.05; }
    return ton(AX + i, AY_ + j, kis(v, 0.05, 0.98), AYP);
  });
}

// Catmull-Rom omurga
function egri(P, u) { const k = kis(u, 0, 0.99999) * (P.length - 1), i = Math.floor(k), f = k - i, g = (q) => P[kis(q, 0, P.length - 1)], [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; return a.map((_, q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f ** 3)); }

function balina(t, n) {
  // [x, y, üst yarıçap, alt yarıçap]
  const O = [[116, 166, 3, 3], [130, 190, 5, 5], [154, 206, 11, 11], [186, 208, 20, 20], [222, 198, 26, 28], [256, 184, 25, 29], [284, 172, 17, 22], [304, 164, 5, 9]];
  const yuzey = (p, f) => { const k = katman(); cokgen(k, p, f); bas(t, k, BALINA[6], BALINA[0]); };
  // Kuyruk yüzgeçleri
  yuzey([[118, 172], [112, 160], [98, 148], [88, 146], [92, 158], [102, 168], [113, 176]], (x, y) => ton(x, y, 0.34 + (x - 88) * 0.008 + (n(x / 4, y / 4) - 0.5) * 0.2, BALINA));
  yuzey([[114, 170], [120, 156], [136, 143], [150, 139], [147, 151], [136, 163], [122, 174]], (x, y) => ton(x, y, 0.44 + (x - 114) * 0.007 + (n(x / 4, y / 4) - 0.5) * 0.2, BALINA));
  // Uzak yan yüzgeç
  yuzey([[250, 206], [264, 206], [286, 226], [296, 242], [288, 243], [270, 230]], (x, y) => ton(x, y, 0.22, BALINA));
  // Gövde
  const N = 700, ust = [], k = katman();
  for (let q = 0; q <= N; q++) { const u = q / N, [x, y] = egri(O, u), [x2, y2] = egri(O, Math.min(0.99999, u + 0.004)); const L = Math.hypot(x2 - x, y2 - y) || 1; ust.push([x, y, (x2 - x) / L, (y2 - y) / L]); }
  ust[N][2] = ust[N - 3][2]; ust[N][3] = ust[N - 3][3];
  const et = new Map();
  for (let q = 0; q <= N; q++) {
    const u = q / N, [x, y, a, b] = ust[q], [, , ru, ra] = egri(O, u);
    for (let s = -ru; s <= ra; s += 0.4) { const X = Math.round(x - b * s), Y = Math.round(y + a * s); et.set(X + Y * W, [u, s < 0 ? s / ru : s / ra, s]); }
  }
  for (const [id, [u, s, ham]] of et) {
    const x = id % W, y = Math.floor(id / W), sinir = u > 0.45 ? 0.3 - (u - 0.45) * 0.42 + 0.06 * Math.sin(u * 40) : 0.3 + (0.45 - u) * 2.2;
    if (s > sinir && u > 0.2) { // karın: boyuna oluklar
      const oluk = Math.sin(ham * 1.75 + u * 5); k.px(x, y, ton(x, y, 0.74 - (s - sinir) * 0.52 + (oluk > 0.5 ? 0.1 : oluk < -0.55 ? -0.26 : 0) + (u - 0.6) * 0.25, KARIN));
    } else { let v = 0.4 - s * 0.36 + (u - 0.5) * 0.26 + (n(x / 9, y / 6) - 0.5) * 0.26; if (s < -0.86) v += 0.16; if (s > sinir - 0.07) v -= 0.16; k.px(x, y, ton(x, y, v, BALINA)); }
  }
  bas(t, k, BALINA[7], KARIN[0]);
  // Ağız çizgisi, göz, sırt yüzgeci
  const nokta = (u, s) => { const [x, y, a, b] = ust[Math.round(u * N)], [, , ru, ra] = egri(O, u), q = s < 0 ? s * ru : s * ra; return [x - b * q, y + a * q]; };
  for (let u = 0.8; u < 0.985; u += 0.0015) { const [x, y] = nokta(u, 0.02 + (0.985 - u) * 1.25 - (u < 0.83 ? (0.83 - u) * 4 : 0)); t.px(x, y, BALINA[0]); t.px(x, y + 1, KARIN[4]); }
  { const [x, y] = nokta(0.79, 0.02).map(Math.round); t.daire(x, y, 3, BALINA[2]); t.cizgi(x - 2, y, x + 2, y + 1, '#e8eefb'); t.cizgi(x - 2, y + 1, x + 2, y + 2, BALINA[0]); t.cizgi(x - 3, y - 2, x + 2, y - 2, BALINA[5]); }
  yuzey([[172, 192], [180, 188], [176, 180], [168, 178], [164, 194]], (x, y) => ton(x, y, 0.5, BALINA));
  // Yıldız benekleri: sırtta takım yıldızı gibi
  const Y = [[0.42, -0.5], [0.48, -0.72], [0.53, -0.42], [0.59, -0.66], [0.64, -0.36], [0.7, -0.62], [0.75, -0.4], [0.36, -0.3], [0.3, -0.5]].map(([u, s]) => nokta(u, s).map(Math.round));
  for (let i = 1; i < 7; i++) t.cizgi(...Y[i - 1], ...Y[i], '#445c8b');
  for (const [x, y] of Y) { isik(t, x, y, 6, 6, '#b8c7ea', 0.6); t.px(x, y, '#ffffff'); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) t.px(x + i, y + j, '#93abd8'); }
  for (let i = 0; i < 60; i++) { const [x, y] = nokta(0.25 + 0.7 * karma(i, 1, 3), -0.95 + karma(i, 2, 3) * 1.05); t.px(x, y, karma(i, 3, 3) > 0.5 ? '#93abd8' : '#6680b2'); }
  // Yakın yan yüzgeç: aşağı süzülür
  yuzey([[232, 208], [250, 206], [248, 222], [234, 242], [214, 258], [200, 262], [204, 250], [218, 232]], (x, y) => { const q = (x - 200) * 0.5 - (y - 262) * 0.5; return ton(x, y, 0.5 + (x - 225) * 0.008 - (y - 206) * 0.003 + (n(x / 5, y / 5) - 0.5) * 0.24 + (q % 9 < 1 ? -0.08 : 0), BALINA); });
  // Püskürme: ince gümüş buğu
  { const [x, y] = nokta(0.8, -1); for (let i = 0; i < 230; i++) { const a = karma(i, 5, 1), h = karma(i, 6, 1) ** 0.8 * 38, yn = (a - 0.5) * (2 + h * 0.75 + (h > 26 ? (h - 26) * 1.6 : 0)); t.px(x + yn - 1, y - h + Math.abs(yn) * (h > 24 ? 0.55 : 0.1), i % 4 ? '#93abd8' : '#e8eefb'); } }
}

function kayaEv(t, n, m) {
  // İnce kaya kulesi
  const k = katman();
  for (let y = 176; y < 292; y++) { const u = (y - 176) / 116, a = 524 - 24 - 14 * u - 9 * n(y / 9, 4) + (y < 184 ? (184 - y) * 1.5 : 0), b = 524 + 22 + 18 * u + 9 * m(y / 8, 6) - (y < 182 ? (182 - y) * 1.4 : 0); for (let x = Math.round(a); x <= b; x++) { const s = (x - a) / (b - a), ct = Math.abs(n(x / 5, y / 17) - 0.5) < 0.04; k.px(x, y, ton(x, y, 0.72 - s * 0.62 + (m(x / 5, y / 10) - 0.5) * 0.42 - (ct ? 0.2 : 0) - u * 0.12, KAYA)); } }
  bas(t, k, KAYA[6], null);
  for (let i = 0; i < 46; i++) { const x = 503 + i, y = 176 + Math.round(3 * n(x / 5, 2) + (i < 5 ? 5 - i : i > 40 ? i - 40 : 0)); t.px(x, y, '#5b7099'); t.px(x, y - 1, i % 3 ? '#3c4e74' : '#8a9fca'); }
  // Ev
  t.kutu(517, 160, 21, 17, KAYA[3]); t.kutu(517, 160, 4, 17, KAYA[5]); for (let y = 163; y < 176; y += 3) t.kutu(517, y, 21, 1, KAYA[2]);
  for (let j = 0; j < 10; j++) { const g = 3 + j * 1.25; for (let i = -g; i <= g; i++) t.px(527 + i, 151 + j, ton(Math.round(527 + i), 151 + j, 0.62 - i * 0.03 + (j % 3 === 0 ? -0.16 : 0), KAYA)); } t.kutu(512, 160, 31, 1, KAYA[1]);
  t.kutu(533, 145, 4, 9, KAYA[3]); t.kutu(532, 144, 6, 2, KAYA[5]); for (let i = 0; i < 26; i++) { const x = 535 + Math.round(Math.sin(i / 4) * 2.5 + i * 0.35), y = 142 - i; if (i % 5 < 4) { t.px(x, y, '#5a72a4'); if (i > 7) t.px(x + 1, y, '#3d527f'); } }
  t.kutu(524, 165, 5, 6, '#ffe6b0'); t.kutu(526, 165, 1, 6, '#7d6238'); t.kutu(524, 168, 5, 1, '#7d6238'); t.kutu(532, 168, 4, 9, '#7d6238'); t.px(533, 172, '#ffe6b0'); isik(t, 526, 168, 22, 18, '#ffd08a', 0.5);
  // Rüzgârda eğik çam
  tup(t, 509, 177, 505, 160, 1.6, 1, KAYA); tup(t, 505, 160, 498, 148, 1.1, 0.7, KAYA);
  for (const [x, y, w] of [[494, 162, 10], [500, 153, 11], [494, 145, 8]]) for (let i = -w; i <= w; i++) { const h = 4 * Math.sqrt(1 - (i / w) ** 2) * (0.6 + n((x + i) / 2, y) * 0.8); for (let j = -h; j <= h * 0.4; j++) t.px(x + i, y + j, ton(x + i, Math.round(y + j), 0.55 - j * 0.09 - i * 0.015, KAYA)); }
  // İp merdiven ve fenerler
  for (let y = 180; y < 250; y++) { const x = 545 + Math.round(Math.sin(y / 15) * 1.6 + (y - 180) * 0.1); t.px(x, y, '#5b7099'); t.px(x + 5, y, '#5b7099'); if (y % 5 === 0) t.kutu(x, y, 6, 1, '#8a9fca'); }
}

function sandal(t) {
  const x = 376, y = 236; isik(t, x + 23, y - 13, 30, 26, '#ffd08a', 0.55);
  const k = katman(); cokgen(k, [[x - 23, y - 7], [x - 18, y - 2], [x + 16, y - 2], [x + 24, y - 9], [x + 17, y + 7], [x - 15, y + 7]], (a, b) => ton(a, b, 0.72 - (b - y) * 0.03 + (a - x) * 0.006 - ((b - y) % 4 === 0 ? 0.15 : 0), KAYA)); bas(t, k, '#b8c7ea', KAYA[0]);
  t.kutu(x + 22, y - 25, 1, 17, '#5b7099'); t.kutu(x + 20, y - 26, 5, 1, '#5b7099'); t.kutu(x + 23, y - 24, 1, 2, '#93a0bf'); t.kutu(x + 22, y - 22, 4, 5, '#ffe6b0'); t.kutu(x + 21, y - 22, 1, 5, '#d9b46e'); t.kutu(x + 22, y - 23, 3, 1, '#7d6238');
  // Oltasını yıldızlara sarkıtan yolcu
  t.sprite(x - 9, y - 15, ['...bbb....', '..bbbbb...', 'aaaaaaaaa.', '...cce....', '...ccc....', '..dddd....', '.dddddd...', '.dddddeee.', '.ddddd....', 'ddddddd...', 'ddddddddd.', '.dddddddddd', '..ddddddddd'], { a: '#d3def5', b: '#93abd8', c: '#d8e2f7', d: '#6680b2', e: '#d8e2f7' });
  t.cizgi(x - 2, y - 6, x - 26, y - 34, '#93a0bf'); for (let j = 0; j < 40; j++) if (j % 4 < 3) t.px(x - 26 - (j > 20 ? 1 : 0), y - 34 + j, '#5a72a4');
  isik(t, x - 27, y + 7, 10, 10, '#e8eefb', 0.8); for (const [i, j, c] of [[0, 0, '#ffffff'], [1, 0, '#e8eefb'], [-1, 0, '#e8eefb'], [0, 1, '#e8eefb'], [0, -1, '#e8eefb'], [2, 0, '#7f9bd6'], [-2, 0, '#7f9bd6'], [0, 2, '#7f9bd6'], [0, -2, '#7f9bd6']]) t.px(x - 27 + i, y + 7 + j, c);
}

function sahne() {
  const t = new Tuval(W, H), r = rng(29), n = gurultu(23), m = gurultu(58);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(x, y, 0.06 + y / 520 + (n(x / 90, y / 26) - 0.5) * 0.12, GOK));
  for (let i = 0; i < 420; i++) { const x = r() * W, y = r() * 230; if (Math.hypot(x - AX, y - AY_) > 74) t.px(x, y, ['#3f5688', '#5a72a4', '#93a0bf', '#e8eefb'][Math.floor(r() * 3.4)]); }
  for (const [x, y] of [[188, 122], [106, 112], [252, 104], [330, 112], [304, 208], [548, 116], [60, 150], [600, 96], [150, 60]]) { isik(t, x, y, 9, 9, '#b8c7ea', 0.5); for (let i = -3; i <= 3; i++) { t.px(x + i, y, Math.abs(i) > 1 ? '#5a72a4' : '#b8c7ea'); t.px(x, y + i, Math.abs(i) > 1 ? '#5a72a4' : '#b8c7ea'); } t.px(x, y, '#ffffff'); }
  dolunay(t, n, m);
  // İnce tül bulutlar
  for (const [cx, cy, w, h] of [[470, 188, 74, 4], [386, 142, 46, 2], [560, 130, 60, 3], [180, 138, 70, 3], [300, 154, 40, 2], [70, 190, 60, 4]]) for (let i = -w; i <= w; i++) { const g = h * (1 - (i / w) ** 2) * (0.5 + n((cx + i) / 9, cy)); for (let j = -g; j <= g * 0.6; j++) karis(t, cx + i, Math.round(cy + j), j < -g * 0.4 ? '#a6bae6' : '#5a72a4', 0.62 * (1 - Math.abs(i / w)) + 0.1); }
  // Turnalar
  for (const [x, y, s] of [[402, 132, 1], [418, 124, 1], [388, 124, 0], [434, 134, 0]]) t.sprite(x, y, s ? ['..aa......', '...aab....', '....abb...', 'ccaaaabbcc', '.....b....'] : ['ccaaaabbcc', '....abb...', '...ab.....', '..ab......'], { a: '#1b2744', b: '#293a60', c: '#121a2f' });

  bulut(t, (x) => 238 + 7 * Math.sin(x / 47), 9, 18, 4, 0.34, 0.92, 70);
  kayaEv(t, n, m);
  bulut(t, (x) => 256 + 5 * Math.sin(x / 38 + 2), 11, 21, 9, 0.26, 0.86, 60);
  balina(t, n);
  sandal(t);
  // Balinayı saran bulut
  bulut(t, (x) => 266 + 6 * Math.sin(x / 41 + 4) - 10 * Math.exp(-(((x - 160) / 50) ** 2)), 10, 20, 15, 0.2, 0.78, 60);
  bulut(t, (x) => 287 + 4 * Math.sin(x / 33), 12, 24, 27, 0.13, 0.56, 80);
  // Ön: koyu, sakin bulut tabanı
  bulut(t, (x) => 312 + 4 * Math.sin(x / 45 + 1), 18, 34, 33, 0.08, 0.32, 90);
  for (let y = 290; y < H; y++) for (let x = 0; x < W; x++) karis(t, x, y, '#0a0f1c', kis((y - 290) / 60, 0, 0.8));
  // Savrulan ışık tozu
  for (let i = 0; i < 60; i++) { const x = r() * W, y = 180 + r() * 100; t.px(x, y, r() > 0.6 ? '#e8eefb' : '#7f9bd6'); }

  indir(t, [...GOK, ...BULUT, ...AYP, ...BALINA, ...KARIN, ...KAYA, ...EK], 10);
  return t;
}

module.exports = { sahne, zemin: '#0a0f1c', perde: '15, 21, 34', yol: ['#7f9bd6', '#293a60', '#121a2f'] };
