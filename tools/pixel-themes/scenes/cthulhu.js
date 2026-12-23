'use strict';
// Cthulhu: deniz tabanından batık kente bakış. Solda eğri taşlı tapınak ve parlayan geçit, sağda harabelerin ardından doğrulan dokunaçlı dev, arada minik denizaltı.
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

const SU = ['#030709', '#050c11', '#07151c', '#0a222a', '#0e343b', '#144c50', '#1d6b68', '#2f9384', '#62c4a8'];
const TAS = ['#070c10', '#101b21', '#1b2c33', '#2a434a', '#3e6062', '#5b857e', '#8bb5a4'];
const DERI = ['#07100f', '#0c201f', '#133530', '#1d5144', '#2c735a', '#489c72', '#7fcb93', '#c4f0bf'];
const MOR = ['#120a20', '#241242', '#40206f', '#6635a8', '#8f4bdc', '#b55cff', '#e3bfff'];
const ISIL = ['#052a22', '#07573f', '#0c9168', '#1cd096', '#2affb2', '#a6ffe0', '#f2fffa'];
const KUM = ['#060b0e', '#0b151a', '#122229', '#1b323a', '#28474d', '#3b6264'];
const MERCAN = ['#2f1030', '#5e1f4c', '#9c3868', '#dc6486', '#ffa8a8'];
const PIR = ['#2c1d18', '#5c3b26', '#96683a', '#d4a254', '#ffe0a0'];

// Elipsoit yığını: en öndeki yüzeyin normaliyle gölge. e: [cx, cy, rx, ry, rz, z]
function elipsoit(t, L, f) {
  const x0 = Math.min(...L.map((e) => e[0] - e[2])), x1 = Math.max(...L.map((e) => e[0] + e[2])), y0 = Math.min(...L.map((e) => e[1] - e[3])), y1 = Math.max(...L.map((e) => e[1] + e[3]));
  for (let y = Math.floor(y0); y <= y1; y++) for (let x = Math.floor(x0); x <= x1; x++) {
    let en = -1e9, n = null;
    for (const [cx, cy, rx, ry, rz, z = 0] of L) {
      const a = (x - cx) / rx, b = (y - cy) / ry, k = 1 - a * a - b * b; if (k < 0) continue;
      const q = z + rz * Math.sqrt(k); if (q > en) { en = q; const nx = a / rx, ny = b / ry, nz = Math.sqrt(k) / rz, m = Math.hypot(nx, ny, nz) || 1; n = [nx / m, ny / m, nz / m]; }
    }
    if (n) { const c = f(x, y, n); if (c) t.px(x, y, c); }
  }
}
// Düğümlerden geçen yumuşak eğri (Catmull-Rom)
function egri(p, u) {
  const n = p.length - 1, k = Math.min(n - 1, Math.floor(u * n)), s = u * n - k, q = (i) => p[kis(i, 0, n)], [a, b, c, d] = [q(k - 1), q(k), q(k + 1), q(k + 2)];
  return [0, 1].map((i) => 0.5 * (2 * b[i] + (c[i] - a[i]) * s + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * s * s + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * s * s * s));
}
// Dokunaç: incelen gövde, bir yanda vantuzlar, öbür yanda mor kenar ışığı. sis: uzaklık karışımı
function dokunac(t, p, r0, r1, yon, n, sis = 0, P = DERI) {
  const uz = p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0), N = Math.ceil(uz * 2.2), V = []; let yol_ = 0, son = null, sv = 0;
  const koy = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (t.al(x, y) === null) return; t.px(x, y, c); if (sis) karis(t, x, y, SU[4], sis); };
  for (let i = 0; i <= N; i++) {
    const u = i / N, [x, y] = egri(p, u), [x2, y2] = egri(p, Math.min(1, u + 0.004)), [x3, y3] = egri(p, Math.max(0, u - 0.004)), l = Math.hypot(x2 - x3, y2 - y3) || 1, nx = (-(y2 - y3) / l) * yon, ny = ((x2 - x3) / l) * yon, R = r0 + (r1 - r0) * u ** 0.85;
    if (son) yol_ += Math.hypot(x - son[0], y - son[1]); son = [x, y];
    for (let q = -R - 0.9; q <= R + 0.9; q += 0.45) {
      const e = q / (R + 0.01); if (Math.abs(e) > 1) { if (!sis) koy(x + nx * q, y + ny * q, DERI[0]); continue; }
      const k = Math.sqrt(1 - e * e), isikli = kis(-(ny * e) * 0.6 + k * 0.42 + 0.12, 0, 1), hal = Math.sin(yol_ / (1.6 + R * 0.22)) > 0.72 && R > 3 ? -0.09 : 0;
      let v = 0.12 + isikli * 0.72 + hal + (n((x + nx * q) / 4, (y + ny * q) / 4) - 0.5) * 0.24;
      koy(x + nx * q, y + ny * q, e < -0.72 && R > 1.6 ? ton(Math.round(x + nx * q), Math.round(y + ny * q), 0.42 + (-e - 0.72), MOR) : e > 0.5 && R > 2.4 ? ton(Math.round(x + nx * q), Math.round(y + ny * q), v * 0.7 + 0.1, MOR.slice(0, 4)) : ton(Math.round(x + nx * q), Math.round(y + ny * q), v, P));
    }
    if (R > 1.8 && yol_ - sv > R * 0.85 + 1.4) { sv = yol_; V.push([x + nx * R * 0.72, y + ny * R * 0.72, R * 0.3]); }
  }
  for (const [x, y, q] of V) { const R = Math.max(1, Math.round(q)); if (R < 2) { koy(x, y, MOR[6]); koy(x + 1, y, MOR[4]); koy(x, y + 1, MOR[3]); } else t.daire(Math.round(x), Math.round(y), R, (i, j) => { const h = Math.hypot(i, j); return h > R - 0.6 ? (i + j < 0 ? MOR[6] : MOR[4]) : h < R * 0.5 ? MOR[0] : MOR[3]; }); }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(1928), n = gurultu(28), m = gurultu(82);
  // Su: yukarıdan süzülen ışık, dibe karanlık; ortada açık sütun
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0.62 - (y / 300) * 0.38 - Math.abs(x - 300) / 720 + (n(x / 60, y / 34) - 0.5) * 0.16;
    const a = (x - 300) / (y + 120), h = Math.sin(a * 23 + 1) * 0.5 + Math.sin(a * 41) * 0.3 + Math.sin(a * 67 + 2) * 0.2; if (h > 0.05) v += (h - 0.05) * 0.24 * kis(1 - y / 270, 0, 1) * kis(1.3 - Math.abs(a) * 1.1, 0, 1);
    if (y < 34) v += 0.24 * (1 - y / 34) * n(x / 14, y / 3); t.px(x, y, ton(x, y, v, SU));
  }
  // Uzak kent: yanlış açılı kuleler, iki sis katı
  const blok = (x, taban, w, h, e, c, k, penc) => { for (let j = 0; j < h; j++) { const u = j / h, g = (w / 2) * (1 - u * k), cx = x + e * j; for (let i = Math.ceil(-g); i <= g; i++) t.px(cx + i, taban - j, i < -g + 1.6 ? SU[kis(c + 1, 0, 8)] : SU[c]); if (penc && j % 9 === 5 && karmaR() < 0.6) t.kutu(Math.round(cx - g * 0.3), taban - j, 1, 3, ISIL[2]); } }, karmaR = r;
  for (const [x, w, h, e, k] of [[214, 26, 150, 0.12, 0.7], [244, 34, 118, -0.1, 0.4], [272, 20, 168, 0.06, 0.8], [300, 40, 96, 0.14, 0.3], [334, 24, 142, -0.14, 0.7], [358, 34, 110, 0.1, 0.5], [180, 34, 120, -0.06, 0.6], [120, 40, 142, 0.1, 0.7], [80, 40, 120, -0.1, 0.5], [40, 44, 150, 0.1, 0.6], [560, 44, 150, -0.12, 0.6], [600, 40, 118, 0.1, 0.4]]) blok(x, 276, w, h, e, 4, k, false);
  for (const [x, w, h, e, k] of [[232, 24, 92, -0.16, 0.5], [262, 30, 66, 0.2, 0.3], [288, 20, 108, -0.1, 0.8], [318, 30, 60, -0.2, 0.2], [346, 26, 88, 0.18, 0.6], [196, 30, 80, 0.12, 0.4], [100, 34, 100, -0.12, 0.5], [570, 40, 112, 0.14, 0.7]]) blok(x, 280, w, h, e, 3, k, true);
  for (let i = -40; i <= 40; i++) { const y = 206 - Math.sqrt(1 - (i / 40.5) ** 2) * 15; for (let k = 0; k < 5; k++) t.px(290 + i, y + k + 3, k ? SU[3] : SU[5]); } // devrik kemer
  // Uzak dev dokunaçlar
  dokunac(t, [[256, 290], [240, 240], [262, 190], [246, 146], [214, 124], [202, 146], [218, 154]], 11, 1.5, 1, n, 0.6);
  dokunac(t, [[352, 290], [366, 236], [344, 190], [358, 146], [384, 128], [380, 108], [364, 112]], 9, 1.2, -1, n, 0.6);
  dokunac(t, [[560, 300], [584, 230], [556, 170], [572, 110], [548, 84], [530, 98], [544, 106]], 13, 1.5, -1, n, 0.45);

  // ---- Dev (sağ) ----
  const cx = 446, cy = 158;
  // sırt yüzgeci / omuz siluetleri
  for (const s of [-1, 1]) { const K = [[30, 60], [62, 34], [92, 40], [116, 74], [124, 140], [20, 140]].map(([a, b]) => [cx + s * a, cy + b]); cokgen(t, K, (x, y) => ton(x, y, 0.36 - (y - cy) / 420 + (n(x / 6, y / 6) - 0.5) * 0.4 + (y < cy + 48 ? 0.14 : 0), DERI.slice(0, 5))); }
  const G = [[cx, cy, 58, 60, 50, 0], [cx - 4, cy - 31, 42, 28, 34, 14], [cx - 30, cy + 26, 26, 24, 26, 18], [cx + 30, cy + 26, 26, 24, 26, 18], [cx, cy + 34, 30, 30, 34, 20], [cx - 25, cy + 4, 27, 10, 14, 44], [cx + 25, cy + 4, 27, 10, 14, 44]];
  const deri = (x, y, [a, b, c]) => { let v = 0.08 + kis(-b * 0.62 + c * 0.4 - a * 0.22, 0, 1) * 0.74 + (n(x / 5, y / 5) - 0.5) * 0.26; const b2 = m(x / 8 + 5, y / 8); if (b2 > 0.62 && y < cy + 10) v -= 0.16; if (y < cy + 20 && Math.hypot((x - cx) / 58, (y - cy) / 60) > 0.965 && x > cx - 34) return ton(x, y, 0.42 + (x - cx) / 170, MOR); if (c < 0.3 && b < 0.3) v *= 0.6; return b > 0.42 ? ton(x, y, 0.1 + c * 0.34 + (n(x / 4, y / 4) - 0.5) * 0.16, DERI) : ton(x, y, v, DERI); };
  elipsoit(t, G, deri);
  // kafa kıvrımları ve benekler
  for (const [a, w] of [[-34, 0.5], [-20, 0.3], [0, 0], [20, -0.3], [34, -0.5]]) for (let k = 0; k < 44; k++) { const x = cx - 4 + a * Math.sin(((k + 14) / 62) * 1.6), y = cy - 58 + Math.abs(a) * 0.34 + k; t.px(x + Math.sin(k / 5) * 1.4, y, DERI[1]); t.px(x + Math.sin(k / 5) * 1.4 - 1, y, DERI[5]); }
  for (let i = 0; i < 34; i++) { const a = r() * 6.28, q = r() * 44, x = Math.round(cx + Math.cos(a) * q), y = Math.round(cy - 26 + Math.sin(a) * q * 0.6); t.px(x, y, ISIL[3]); t.px(x + 1, y, ISIL[1]); t.px(x, y + 1, ISIL[1]); }
  // yan solungaç yelpazeleri
  for (const s of [-1, 1]) for (let q = 0; q < 6; q++) { const w = -0.75 + q * 0.27, L = 34 - Math.abs(q - 2) * 4; for (let k = 0; k < L; k++) for (let e = -2.4 * (1 - k / L) - 0.5; e <= 2.4 * (1 - k / L) + 0.5; e += 0.5) { const x = cx + s * (50 + Math.cos(w) * k), y = cy + 6 + Math.sin(w) * k + e + (k * k) / 160; t.px(x, y, ton(Math.round(x), Math.round(y), 0.3 + (k / L) * 0.5 - e * 0.08, MOR)); } }
  // yüz (sakal köklerinin üstüne çizilir): yanaklar, iki büyük ve altı küçük göz
  const yuz = () => {
  elipsoit(t, [[cx - 33, cy + 25, 23, 19, 22, 0], [cx + 33, cy + 25, 23, 19, 22, 0], [cx - 13, cy + 30, 16, 20, 22, 2], [cx + 13, cy + 30, 16, 20, 22, 2], [cx - 25, cy + 4, 27, 11, 14, 14], [cx + 25, cy + 4, 27, 11, 14, 14], [cx, cy + 6, 14, 14, 14, 6]], deri);
  for (const [a, h] of [[0, 34], [-7, 24], [7, 24]]) for (let k = 0; k < h; k++) { const x = cx + a * (1 + k / 40), y = cy + 12 + k; t.px(x, y, DERI[1]); t.px(x - 1, y, DERI[5]); }
  for (const s of [-1, 1]) {
    for (let j = -8; j <= 8; j++) for (let i = -15; i <= 15; i++) { const X = i, Y = j + i * s * -0.32, q = Math.abs(Y) / 7 + (X / 15) ** 2; if (q < 1.25) { const x = cx + s * 26 + i, y = cy + 14 + j, d = Math.hypot(X * 0.8, Y); t.px(x, y, q > 0.95 ? DERI[0] : Math.abs(Y) < 1.3 && Math.abs(X) < 8 ? '#030709' : ton(x, y, 0.98 - d / 15, ISIL)); } }
    for (const [a, b, q] of [[13, -14, 3], [31, -17, 2], [44, -4, 2]]) { t.daire(cx + s * a, cy + b, q + 1, DERI[0]); t.daire(cx + s * a, cy + b, q, (i, j) => (i === 0 && Math.abs(j) < q ? '#030709' : i + j < 0 ? ISIL[5] : ISIL[3])); }
    t.cizgi(cx + s * 8, cy + 13, cx + s * 42, cy - 2, DERI[6]); t.cizgi(cx + s * 8, cy + 14, cx + s * 42, cy - 1, DERI[4]);
  }

  };

  // ---- Tapınak (sol) ----
  const T0 = 128, T1 = 268; // kayalık set
  for (let x = 74; x < 312; x++) { const y0 = 262 - 9 * n(x / 15, 3) + Math.max(0, (T0 - 26 - x) * 0.6) + Math.max(0, (x - T1) * 0.55); for (let y = Math.round(y0); y < 298; y++) t.px(x, y, ton(x, y, 0.56 - (y - y0) / 62 + (n(x / 6, y / 4) - 0.5) * 0.6, TAS.slice(0, 6))); }
  const tas = (x, y, a, kx, w, h) => { // dev örgü: düzensiz derz + yosun
    const s = Math.floor(y / 11), kay = ((s * 13) & 15), d = y - s * 11, q = (((x - kx + kay) % 21) + 21) % 21; let v = a + (n(x / 5, y / 5) - 0.5) * 0.34 - ((x - kx) / w) * 0.22; if (d === 0 || q < 1) return TAS[0]; if (d === 1 || q < 2) v += 0.16; if (m(x / 7, y / 9) > 0.62) return ton(x, y, v, DERI.slice(1, 6)); return ton(x, y, v, TAS); };
  // basamaklı gövde, hafif çarpık
  const kat = (x0, x1, y0, y1, e, a) => { cokgen(t, [[x0 + 5 + e, y0], [x1 - 5 + e, y0 + e * 0.7], [x1, y1], [x0, y1]], (x, y) => tas(x, y, a, x0, x1 - x0)); for (let x = x0 + 2 + e; x < x1 - 2 + e; x++) { const y = y0 + ((x - x0) / (x1 - x0)) * e * 0.7; t.kutu(x, y - 3, 1, 4, TAS[4]); t.px(x, y - 3, TAS[6]); t.px(x, y + 1, TAS[0]); if (Math.floor(x / 4) % 3 === 0) t.px(x, y - 1, TAS[2]); } };
  kat(134, 262, 206, 262, 2, 0.5); kat(148, 250, 172, 206, 3, 0.52); kat(166, 238, 142, 172, 4, 0.54);
  // tepedeki sivri dikilitaşlar
  for (const [x, w, h, e] of [[180, 11, 44, -0.14], [206, 15, 62, 0.06], [230, 10, 36, 0.24]]) for (let j = 0; j < h; j++) { const g = (w / 2) * (1 - (j / h) * 0.5) * (j > h - 7 ? (h - j) / 7 : 1), c = x + e * j; for (let i = Math.ceil(-g); i <= g; i++) t.px(c + i, 142 - j, i < -g * 0.4 ? TAS[5] : i < g * 0.3 ? TAS[3] : TAS[1]); if (j % 8 === 4 && j < h - 9) { t.px(c, 142 - j, ISIL[4]); t.px(c - 1, 141 - j, ISIL[2]); t.px(c + 1, 143 - j, ISIL[2]); } }
  // parlayan geçit: burgaç
  const gx = 199, gy = 236;
  for (let j = -34; j <= 26; j++) for (let i = -23; i <= 23; i++) { const g = j < 0 ? 20 * Math.sqrt(Math.max(0, 1 - (j / 33) ** 2)) : 20, d = g - Math.abs(i), x = gx + i, y = gy + j; if (d < -3) continue; if (d < 0) { t.px(x, y, i < 0 ? TAS[6] : TAS[3]); continue; } if (d < 2) { t.px(x, y, TAS[0]); continue; } const R = Math.hypot(i, (j + 2) * 0.8), w = Math.atan2(j + 2, i); t.px(x, y, ton(x, y, 0.86 - R / 34 + 0.2 * Math.sin(w * 3 + R * 0.55), ISIL.slice(0, 6).concat(ISIL[6]))); }
  t.daire(gx, gy - 2, 2, '#f2fffa');
  for (let k = -5; k <= 5; k++) { const w = -1.57 + k * 0.27, x = gx + Math.cos(w) * 25, y = gy - 1 + Math.sin(w) * 38; t.kutu(x - 1, y - 1, 4, 4, TAS[k & 1 ? 4 : 3]); t.px(x, y, ISIL[4]); }
  // yan oyuklar: put siluetleri
  for (const x of [150, 238]) { cokgen(t, [[x, 218], [x + 11, 218], [x + 12, 250], [x - 1, 250]], TAS[0]); t.kutu(x - 1, 216, 14, 2, TAS[5]); t.daire(x + 5, 229, 4, (i, j) => (i < 0 ? TAS[5] : TAS[3])); t.kutu(x + 2, 233, 8, 16, TAS[3]); t.kutu(x + 2, 233, 2, 16, TAS[5]); for (let q = 0; q < 4; q++) t.kutu(x + 2 + q * 2, 232, 1, 5 + (q & 1) * 3, DERI[4]); t.px(x + 4, 229, ISIL[4]); t.px(x + 7, 229, ISIL[4]); }
  for (const [x, y] of [[168, 186], [190, 184], [212, 185], [232, 187]]) { t.kutu(x, y, 5, 12, TAS[0]); t.kutu(x, y - 1, 5, 1, TAS[5]); t.kutu(x + 1, y + 5, 3, 7, ISIL[1]); t.kutu(x + 2, y + 7, 1, 5, ISIL[3]); }
  t.kutu(196, 152, 11, 11, TAS[1]); for (let a = 0; a < 40; a++) t.px(201 + Math.cos(a / 6.3) * 5, 157 + Math.sin(a / 6.3) * 5, ISIL[2]); t.kutu(200, 153, 2, 9, ISIL[4]); t.kutu(197, 157, 8, 1, ISIL[3]);
  // merdiven
  for (let k = 0; k < 7; k++) { const g = 22 + k * 3.4, y = 262 + k * 4; t.kutu(gx - g, y, g * 2, 1, TAS[6]); t.kutu(gx - g, y + 1, g * 2, 3, TAS[k & 1 ? 2 : 3]); for (let i = -g + 5; i < g; i += 13) t.px(gx + i + k * 3, y + 2, TAS[1]); }
  // Yivli sütunlar: ayakta, eğik, kırık
  const sutun = (x, y, h, w, e, kirik) => { for (let j = 0; j < h; j++) { const c = x + e * j, g = w * (1 - 0.1 * (j / h)); if (kirik && j > h - 6 && ((j * 7) % 5) > 2) continue; for (let i = Math.ceil(-g); i <= g; i++) { if (kirik && j > h - 8 + 5 * n((x + i) / 3, 2)) continue; const q = (i + g) / (2 * g), yv = Math.round(i) % 3 === 0 ? -0.22 : 0; t.px(c + i, y - j, m((c + i) / 6, (y - j) / 9) > 0.62 ? ton(Math.round(c + i), y - j, 0.8 - q * 0.6 + yv, DERI.slice(1, 6)) : ton(Math.round(c + i), y - j, 0.92 - q * 0.75 + yv, TAS)); } } t.kutu(x - w - 3, y - 4, w * 2 + 7, 5, TAS[3]); t.kutu(x - w - 3, y - 4, w * 2 + 7, 1, TAS[6]); if (!kirik) { const c = Math.round(x + e * h); t.kutu(c - w - 3, y - h - 5, w * 2 + 7, 5, TAS[3]); t.kutu(c - w - 3, y - h - 5, w * 2 + 7, 1, TAS[6]); t.kutu(c - w - 1, y - h, w * 2 + 3, 2, TAS[1]); } };
  sutun(108, 282, 128, 7, 0.05, false); sutun(284, 280, 92, 6, 0.13, false); sutun(136, 284, 34, 6, -0.04, true); sutun(262, 285, 22, 6, 0, true);

  // Devin sakal dokunaçları (arkadan öne) ve kollar
  dokunac(t, [[cx + 40, cy + 40], [cx + 62, cy + 76], [cx + 90, cy + 78], [cx + 100, cy + 48], [cx + 84, cy + 34], [cx + 76, cy + 50], [cx + 86, cy + 56]], 10, 1.4, 1, n);
  dokunac(t, [[cx - 40, cy + 40], [cx - 66, cy + 70], [cx - 88, cy + 56], [cx - 92, cy + 22], [cx - 76, cy + 12], [cx - 68, cy + 26], [cx - 78, cy + 32]], 9, 1.4, -1, n);
  for (const [a, p, q, s] of [[-24, [[-34, 74], [-50, 100], [-76, 116], [-92, 104], [-84, 92]], 8, -1], [26, [[38, 76], [48, 104], [74, 118], [90, 106], [82, 94]], 8, 1], [-13, [[-18, 78], [-30, 106], [-22, 126], [-44, 132], [-56, 122]], 8, -1], [15, [[20, 80], [26, 106], [16, 124], [36, 132], [50, 124]], 8, 1], [0, [[-2, 76], [6, 98], [-4, 116], [4, 130], [18, 126]], 9, 1]]) dokunac(t, [[cx + a, cy + 32], ...p.map(([i, j]) => [cx + i, cy + j])], q, 1.3, s, n);

  yuz();
  // Deniz tabanı
  const kum = (x) => 286 + 3 * n(x / 30, 50) - 5 * Math.exp(-(((x - 446) / 90) ** 2)) - (x < 96 ? (96 - x) * 0.1 : 0) - (x > 550 ? (x - 550) * 0.12 : 0);
  for (let x = 0; x < W; x++) { const y0 = Math.round(kum(x)); for (let y = y0; y < H; y++) { const u = Math.min(1, (y - y0) / 74), d = Math.sin(y * 0.9 / (1 + u * 2) + 3 * n(x / 34, y / 10) * 3 + x / 60); t.px(x, y, y === y0 ? KUM[5] : ton(x, y, 0.66 * (1 - u) ** 1.5 + 0.08 + d * 0.07 + (n(x / 7, y / 4) - 0.5) * 0.18, KUM)); } }
  // Ön dokunaç: kırık sütuna dolanır
  dokunac(t, [[cx - 34, 292], [370, 288], [346, 280], [330, 262], [342, 246], [356, 254], [350, 266], [340, 262]], 7, 1.3, 1, n);
  for (let i = -24; i <= 24; i++) for (let k = 0; k < 14; k++) { const x = 414 + i, y = 287 + Math.round((i / 24) ** 2 * 10) + k; t.px(x, y, k === 0 ? KUM[5] : ton(x, y, 0.66 * (1 - kis(y - 285, 0, 74) / 74) ** 1.5 + 0.08 + (n(x / 7, y / 4) - 0.5) * 0.18, KUM)); }
  // Yosun ormanları
  const yosun = (x, y, h, f, P) => { for (let j = 0; j < h; j++) { const c = x + Math.sin(j / 9 + f) * (1 + j / 14); t.px(c, y - j, P[3]); t.px(c + 1, y - j, P[1]); if (j % 4 === 1 && j < h - 2) { const s = (j >> 2) & 1 ? 1 : -1; for (let k = 1; k < 6; k++) { t.px(c + s * k, y - j - k * 0.7, k < 4 ? P[4] : P[3]); if (k < 5) t.px(c + s * k, y - j - k * 0.7 + 1, P[2]); } } } };
  for (const [x, h, f] of [[88, 74, 0], [96, 52, 2], [82, 40, 1], [314, 40, 1], [320, 58, 3], [327, 30, 5], [546, 66, 2], [554, 90, 0], [538, 38, 4], [70, 96, 3], [58, 70, 1], [40, 110, 2], [22, 86, 0], [6, 100, 4], [572, 104, 1], [590, 80, 3], [608, 116, 0], [628, 96, 2]]) yosun(x, Math.round(kum(x)) + 2, h, f, DERI);
  // Mercan, anemon, midye, taşlar
  const mercan = (x, y, h, a, P, d = 0) => { const X = x + Math.cos(a) * h, Y = y + Math.sin(a) * h; t.cizgi(x, y, X, Y, P[2]); t.cizgi(x + 1, y, X + 1, Y, P[1]); if (d < 3) { mercan(X, Y, h * 0.72, a - 0.5, P, d + 1); mercan(X, Y, h * 0.7, a + 0.46, P, d + 1); } else { t.px(X, Y, P[4]); t.px(X + 1, Y, P[3]); } };
  mercan(118, 290, 9, -1.6, MERCAN); mercan(302, 290, 8, -1.5, MERCAN); mercan(528, 289, 10, -1.65, MERCAN); mercan(248, 291, 6, -1.6, [0, MOR[2], MOR[4], MOR[5], MOR[6]]); mercan(392, 290, 6, -1.5, [0, MOR[2], MOR[4], MOR[5], MOR[6]]);
  for (const [x, c] of [[156, MERCAN], [276, MOR], [364, MERCAN], [506, MOR]]) { const y = Math.round(kum(x)) + 3; t.kutu(x - 4, y - 5, 9, 6, c[1]); t.kutu(x - 4, y - 5, 2, 6, c[2]); for (let i = -5; i <= 5; i++) { const h = 6 + ((i * i * 3) % 4); for (let k = 0; k < h; k++) t.px(x + i * (1 + k / 14) + Math.sin(k / 2 + i) * 0.6, y - 5 - k, k > h - 2 ? c[4] : i & 1 ? c[2] : c[3]); } }
  for (let i = 0; i < 40; i++) { const x = Math.round(r() * W), y = Math.round(kum(x) + 1 + r() * 14), q = 1 + Math.floor(r() * 3); t.daire(x, y, q, (a, b) => (a + b < -0.5 ? TAS[4] : a + b > 1 ? TAS[1] : TAS[2])); }
  // Batık çapa ve amfora
  { const x = 232, y = 292; t.cizgi(x, y - 2, x + 9, y - 20, PIR[2]); t.cizgi(x + 1, y - 2, x + 10, y - 20, PIR[1]); t.cizgi(x + 4, y - 19, x + 13, y - 14, PIR[2]); t.daire(x + 10, y - 23, 2, (i, j) => (i * i + j * j > 1 ? PIR[3] : null)); for (let a = -1.1; a < 1.9; a += 0.06) { const p = x + 1 + Math.cos(a + 1.6) * 11, q = y - 9 + Math.sin(a + 1.6) * 9; t.kutu(p, q, 2, 1, PIR[a < 0.4 ? 2 : 1]); } }
  { const x = 384, y = 293; elipsoit(t, [[x, y - 5, 9, 5, 5, 0]], (a, b, [p, q, s]) => ton(a, b, 0.4 - q * 0.4 + (a % 4 === 0 ? 0.2 : 0), PIR)); t.kutu(x + 8, y - 7, 5, 3, PIR[2]); t.kutu(x + 12, y - 8, 2, 5, PIR[3]); }

  // Minik denizaltı: far huzmesi devin gözüne
  const sx = 306, sy = 134;
  for (let k = 0; k < 108; k++) { const g = 2 + k * 0.17; for (let e = -g; e <= g; e++) karis(t, sx + 15 + k, Math.round(sy + 2 + k * 0.3 + e), '#ffe9b0', 0.42 * (1 - k / 112) * (1 - Math.abs(e / g) * 0.6)); }
  elipsoit(t, [[sx, sy, 14, 7, 7, 0]], (x, y, [a, b, c]) => ton(x, y, 0.42 - b * 0.5 + a * 0.08, PIR)); t.kutu(sx - 5, sy - 11, 9, 5, PIR[2]); t.kutu(sx - 5, sy - 11, 9, 1, PIR[4]); t.kutu(sx - 2, sy - 16, 1, 5, PIR[3]); t.kutu(sx - 2, sy - 16, 4, 1, PIR[3]);
  for (const i of [-7, 0, 7]) t.daire(sx + i, sy, 2, (a, b) => (Math.hypot(a, b) > 1.5 ? PIR[1] : '#ffe0a0')); t.kutu(sx + 13, sy + 1, 3, 3, '#f2fffa'); t.kutu(sx - 17, sy - 5, 4, 3, PIR[2]); t.kutu(sx - 17, sy + 3, 4, 3, PIR[1]); t.kutu(sx - 19, sy - 3, 1, 7, PIR[3]); t.kutu(sx - 8, sy + 6, 16, 1, PIR[1]);
  for (let i = 0; i < 16; i++) { const x = Math.round(sx - 22 - i * 1.6 - r() * 3), y = Math.round(sy - 2 - i * 2.6 + r() * 3); t.px(x, y, SU[8]); if (i % 4 === 0) { t.px(x + 1, y, SU[7]); t.px(x, y + 1, SU[7]); } }
  // Denizanaları
  const ana = (x, y, q, P) => { for (let j = -q; j <= 0; j++) { const g = Math.round(Math.sqrt(q * q - j * j) * 1.15); for (let i = -g; i <= g; i++) karis(t, x + i, y + j, Math.abs(i) >= g - 1 || j === -q ? P[6] : (i + 40) % 4 === 0 ? P[5] : P[3], 0.88); } for (let i = -q; i <= q; i += 2) for (let k = 1; k < q * 2.4 - Math.abs(i); k++) karis(t, Math.round(x + i + Math.sin(k / 3 + i) * 1.6), y + k, k < q ? P[5] : P[4], 0.85 - k / (q * 4)); };
  ana(118, 122, 8, MOR); ana(142, 100, 5, ISIL); ana(256, 104, 6, MOR); ana(96, 176, 4, ISIL); ana(528, 128, 7, MOR); ana(360, 214, 4, MOR);
  // Balık sürüsü
  for (let i = 0; i < 34; i++) { const a = r() * 6.28, q = Math.sqrt(r()), x = Math.round(356 + Math.cos(a) * q * 30), y = Math.round(98 + Math.sin(a) * q * 13 + (Math.cos(a) * q * 34) * -0.2); t.kutu(x, y, 3, 1, i % 3 ? SU[8] : SU[7]); t.px(x + 1, y + 1, SU[6]); t.px(x + 4, y - 1, SU[7]); t.px(x + 4, y + 1, SU[7]); }
  // Kabarcıklar
  for (const [bx, by, k] of [[126, 250, 12], [330, 240, 10], [470, 240, 14], [520, 220, 10], [276, 230, 9], [402, 130, 12]]) for (let i = 0; i < k; i++) { const x = Math.round(bx + Math.sin(i * 1.3) * 4 + r() * 3), y = Math.round(by - i * 9 - r() * 4), q = i % 4 === 0 ? 2 : 1; if (q === 2) { t.daire(x, y, 2, (a, b) => (a * a + b * b > 3 ? SU[7] : null)); t.px(x - 1, y - 1, '#f2fffa'); } else t.px(x, y, SU[8]); }

  // Işıklar
  isik(t, gx, gy, 92, 76, '#1cd096', 0.45); isik(t, gx, 288, 70, 20, '#1cd096', 0.3); for (const s of [-1, 1]) isik(t, cx + s * 26, cy + 14, 36, 26, '#1cd096', 0.55); isik(t, sx + 14, sy + 2, 22, 16, '#ffe0a0', 0.5);
  for (const [x, y] of [[118, 122], [256, 104], [528, 128], [142, 100]]) isik(t, x, y, 24, 22, '#8f4bdc', 0.4);
  for (let i = 0; i < 150; i++) karis(t, Math.round(r() * W), Math.round(60 + r() * 230), r() < 0.7 ? SU[8] : ISIL[4], 0.3 + r() * 0.4);
  indir(t, [...SU, ...TAS, ...DERI, ...MOR, ...ISIL, ...KUM, ...MERCAN, ...PIR]);
  return t;
}
module.exports = { sahne, zemin: '#0e343b', perde: '11, 22, 28', yol: ['#3b6264', '#1b323a', '#0b151a'] };
