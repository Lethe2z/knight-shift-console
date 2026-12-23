'use strict';
// Hellish: yer altı cehennem dökümhanesi. Solda ağzından lav akıtan boynuzlu demir kafa-fırın, sağda dikenli demir kale, arada lav kanyonu.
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

const KAYA = ['#070303', '#0f0605', '#1a0a08', '#28100c', '#3a1710', '#522015', '#70301c'];
const SIS = ['#120504', '#220907', '#390e09', '#57160b', '#7c220d', '#a33510', '#c94f15'];
const LAV = ['#5a0f06', '#8f1c08', '#c9330c', '#ff4a1c', '#ff7a1c', '#ffb000', '#ffe07a', '#fff6cf'];
const DEMIR = ['#0a0707', '#171010', '#271b1a', '#3b2a27', '#574039', '#7c5c4e', '#a88470', '#d9b89c'];
const PAS = ['#1a0906', '#33120b', '#551f10', '#7e3216', '#ad4c1e', '#dc7230'];
const KAN = ['#2a0405', '#4d070a', '#7d0d10', '#b01717', '#e03525'];
const KEMIK = ['#3a2a20', '#6b5140', '#a3876a', '#d6bd98', '#f3e3c4'];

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
function zincir(t, x0, y0, x1, y1, sark, k = 1) {
  const n = Math.max(6, Math.round((Math.hypot(x1 - x0, y1 - y0) + sark) / (5 * k)));
  for (let i = 0; i <= n; i++) {
    const u = i / n, x = Math.round(x0 + (x1 - x0) * u), y = Math.round(y0 + (y1 - y0) * u + sark * 4 * u * (1 - u));
    if (i & 1) { t.kutu(x - 1, y - 2 * k, 2, 5 * k, DEMIR[4]); t.px(x - 1, y - 1, DEMIR[6]); t.px(x, y + 2 * k, PAS[3]); }
    else { t.kutu(x - 2, y - 2, 5, 4, DEMIR[3]); t.kutu(x - 1, y - 1, 3, 2, DEMIR[0]); t.kutu(x - 2, y - 2, 4, 1, DEMIR[5]); t.kutu(x - 1, y + 1, 4, 1, PAS[3]); }
  }
}
function kafes(t, x, y) { // asılı kafes ve iskelet
  t.kutu(x - 9, y, 19, 2, DEMIR[5]); t.kutu(x - 10, y + 27, 21, 3, DEMIR[4]); t.kutu(x - 10, y + 29, 21, 1, PAS[4]);
  for (let j = 0; j < 6; j++) t.kutu(x - 8 + j, y - 6 + j, 17 - j * 2 < 0 ? 1 : 1, 1, DEMIR[4]);
  cokgen(t, [[x - 9, y], [x + 9, y], [x + 1, y - 8], [x - 1, y - 8]], (a) => (a < x ? DEMIR[4] : DEMIR[2]));
  t.kutu(x - 2, y + 9, 5, 5, KEMIK[2]); t.px(x - 1, y + 11, DEMIR[0]); t.px(x + 1, y + 11, DEMIR[0]); t.kutu(x - 1, y + 14, 3, 1, KEMIK[1]);
  t.kutu(x, y + 15, 1, 8, KEMIK[1]); for (let j = 16; j < 21; j += 2) t.kutu(x - 3, y + j, 7, 1, KEMIK[2]); t.kutu(x - 4, y + 24, 9, 1, KEMIK[1]); t.cizgi(x + 4, y + 16, x + 7, y + 26, KEMIK[1]);
  for (let i = -9; i <= 9; i += 6) { t.kutu(x + i, y + 2, 1, 25, DEMIR[5]); t.kutu(x + i + 1, y + 2, 1, 25, DEMIR[1]); }
  t.kutu(x - 9, y + 14, 19, 1, DEMIR[4]);
  for (const i of [-7, 0, 7]) t.cizgi(x + i, y + 30, x + i, y + 33, PAS[3]);
}
function lavSelalesi(t, x, y0, y1, w, n) {
  for (let y = y0; y <= y1; y++) { const g = w * (0.8 + 0.35 * ((y - y0) / (y1 - y0))) + 1.2 * Math.sin(y / 9);
    for (let i = Math.ceil(-g); i <= g; i++) t.px(x + i, y, ton(x + i, y, 0.72 - Math.abs(i / g) * 0.45 + (n((x + i) / 2.4, y / 26) - 0.5) * 0.75, LAV)); }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(666), n = gurultu(13), m = gurultu(31);
  // Mağara derinliği: kor ışıklı duman
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot((x - 322) / 250, (y - 262) / 190);
    t.px(x, y, ton(x, y, 0.8 - d * 0.72 + (n(x / 44, y / 24) - 0.5) * 0.5, SIS));
  }
  // Uzak kaya sütunları: üç katman, uzaktan yakına koyulaşır
  const sutun = (x, w, P, a, sd) => { for (let y = 0; y < 290; y++) {
    const u = Math.abs(y - 165) / 165, g = w * (0.42 + 0.9 * u ** 2.2) + (n(y / 7 + sd, sd) - 0.5) * w * 0.5, k = (m(y / 26, sd) - 0.5) * 12;
    for (let i = Math.ceil(-g); i <= g; i++) { const xx = Math.round(x + i + k), yon = x < 322 ? 1 : -1; t.px(xx, y, ton(xx, y, a + 0.3 * yon * (i / g) + 0.2 * (y / 290) + (m(xx / 5, y / 11) - 0.5) * 0.45, P)); }
  } };
  for (const [x, w] of [[288, 9], [352, 11], [318, 6], [386, 8]]) sutun(x, w, SIS.slice(1, 6), 0.42, x);
  lavSelalesi(t, 334, 40, 262, 4, n); 
  for (const [x, w] of [[276, 13], [372, 12], [96, 17], [540, 15]]) sutun(x, w, SIS.slice(0, 5), 0.36, x + 1);
  lavSelalesi(t, 112, 40, 272, 5, n); lavSelalesi(t, 528, 40, 272, 5, m);
  // Tavan ve sarkıtlar
  for (let x = 0; x < W; x++) {
    let y0 = 46 + 22 * n(x / 40, 1) + 30 * Math.abs((x - 322) / 322) ** 2;
    for (const [sx, sh, sg] of [[70, 80, 22], [128, 44, 13], [160, 56, 15], [252, 62, 15], [276, 34, 10], [302, 76, 13], [350, 44, 11], [386, 58, 15], [540, 66, 17], [574, 88, 24], [30, 100, 30], [614, 110, 34], [430, 26, 12], [214, 24, 12], [500, 30, 12]]) { const q = 1 - Math.abs(x - sx) / sg; if (q > 0) y0 = Math.max(y0, 50 + sh * q ** 1.7); }
    y0 = Math.round(y0 + 4 * m(x / 3, 2));
    for (let y = 0; y <= y0; y++) t.px(x, y, ton(x, y, 0.1 + 0.42 * Math.max(0, 1 - (y0 - y) / 20) * (0.5 + n(x / 5, y / 9)) + 0.2 * (n(x / 9, y / 6) - 0.3), KAYA));
    if (r() < 0.6) t.px(x, y0, SIS[4]);
  }

  // Lav nehri: kanyondan öne genişler
  for (let x = 270; x < 400; x++) { const y0 = 259 - 7 * n(x / 12, 60) - Math.abs(x - 334) * 0.03; for (let y = Math.round(y0); y < 296; y++) t.px(x, y, y < y0 + 1.5 ? SIS[4] : ton(x, y, 0.62 - (y - y0) / 70 + (n(x / 7, y / 3.5) - 0.5) * 0.7, KAYA)); }
  for (let y = 258; y < 296; y++) { // kıvrılan yatak, yüzen kabuklar
    const u = (y - 258) / 38, c = 334 + 17 * Math.sin(u * 4.4) - 10 * u, g = 6 + 26 * u ** 1.5, kb = 1.5 + 2 * u;
    for (let x = Math.round(c - g - kb); x <= c + g + kb; x++) {
      const e = Math.abs(x - c); if (e > g) { t.px(x, y, KAYA[0]); continue; }
      const kabuk = m(x / (5 + 7 * u), y / (1.6 + 2 * u) + 20); t.px(x, y, kabuk > 0.6 && e < g - 2 ? (kabuk > 0.64 ? KAYA[2] : LAV[1]) : ton(x, y, 0.62 - 0.28 * (e / g) ** 3 + (n(x / 9, y / 2.4) - 0.5) * 0.8, LAV));
    }
  }

  // ---- Kale (sağ) ----
  const demir = (x, y, w, h, a = 0.42) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { // perçinli levha
    const X = x + i, Y = y + j, der = j % 13 === 0 || (i + (Math.floor(j / 13) & 1) * 9) % 18 === 0, u = i / w;
    let v = a + 0.26 * (1 - u) ** 2 - 0.2 * u + (n(X / 5, Y / 8) - 0.5) * 0.3 + (u < 0.05 ? 0.25 : 0);
    if (der) v = 0.06; else if (j % 13 === 1) v += 0.14;
    t.px(X, Y, ton(X, Y, v, DEMIR));
    if (!der && m(X / 6 + 9, Y / 14) > 0.6) t.px(X, Y, ton(X, Y, v + 0.1, PAS));
    if (j % 13 === 3 && (i + (Math.floor(j / 13) & 1) * 9) % 18 === 3) { t.px(X, Y, DEMIR[6]); }
  } };
  const diken = (x, y, h, g, e = 0) => { for (let j = 0; j < h; j++) { const w = (g * j) / h, k = e * (1 - j / h) ** 2; for (let i = Math.ceil(-w); i <= w; i++) t.px(x + i + k, y - h + j, i < -w * 0.2 ? DEMIR[5] : i < w * 0.3 ? DEMIR[3] : DEMIR[1]); } };
  // kaya kaide
  for (let x = 372; x < 560; x++) { const y0 = 268 - 12 * n(x / 13, 6) + Math.max(0, (386 - x) * 0.9) + Math.max(0, (x - 540) * 0.7); for (let y = Math.round(y0); y < 296; y++) t.px(x, y, ton(x, y, 0.62 - (y - y0) / 70 - (x - 380) / 700 + (n(x / 6, y / 4) - 0.5) * 0.7, KAYA)); }
  demir(414, 128, 60, 140, 0.4); demir(392, 170, 30, 100, 0.42); demir(466, 158, 32, 112, 0.34); demir(498, 206, 24, 66, 0.3);
  for (const [x, y, w] of [[388, 166, 38], [462, 154, 40], [410, 122, 68], [496, 202, 28]]) { t.kutu(x, y, w, 7, DEMIR[2]); t.kutu(x, y, w, 1, DEMIR[6]); t.kutu(x, y + 1, w, 1, DEMIR[4]); t.kutu(x, y + 6, w, 1, DEMIR[0]); for (let i = 2; i < w; i += 6) { t.px(x + i, y + 4, DEMIR[6]); cokgen(t, [[x + i - 2, y + 7], [x + i + 2, y + 7], [x + i, y + 12]], DEMIR[1]); } }
  for (const [x, y, h, g, e] of [[390, 166, 22, 3, -5], [400, 166, 13, 2, 0], [408, 166, 16, 2, 0], [464, 154, 14, 2, 0], [474, 154, 12, 2, 0], [486, 154, 18, 2, 0], [499, 154, 26, 3, 6], [498, 202, 12, 2, 0], [508, 202, 12, 2, 0], [521, 202, 20, 3, 5], [413, 122, 36, 4, -9], [424, 122, 18, 3, -2], [434, 122, 22, 3, 0], [444, 122, 40, 4, 0], [454, 122, 22, 3, 0], [464, 122, 18, 3, 2], [475, 122, 36, 4, 9]]) diken(x, y, h, g, e);
  // Yuvarlak dişli ızgara: kor dolu fırın bacası + yarık pencereler
  for (let q = 0; q < 12; q++) cokgen(t, [0, 1, 2].map((k) => { const w = (q * Math.PI) / 6 + (k - 1) * 0.2, R = k === 1 ? 17 : 12; return [444 + Math.cos(w) * R, 148 + Math.sin(w) * R]; }), q > 3 && q < 10 ? DEMIR[5] : DEMIR[2]);
  t.daire(444, 148, 12, (i, j) => { const R = Math.hypot(i, j), w = ((Math.atan2(j, i) / Math.PI) * 4 + 8.5) % 1; return R > 10 ? (i + j < 0 ? DEMIR[6] : DEMIR[2]) : R > 9 ? DEMIR[0] : R < 3 ? DEMIR[4] : Math.abs(w - 0.5) < 0.9 / R ? DEMIR[1] : ton(444 + i, 148 + j, 0.92 - R / 15, LAV); });
  for (const [x, y, h] of [[404, 184, 13], [412, 184, 13], [404, 210, 11], [480, 172, 13], [488, 172, 13], [480, 200, 11], [488, 200, 11], [508, 218, 10], [424, 170, 14], [463, 170, 14]]) { t.kutu(x - 1, y - 1, 5, h + 2, DEMIR[0]); t.kutu(x, y, 3, h, LAV[3]); t.kutu(x + 1, y + 2, 1, h - 3, LAV[5]); t.px(x + 1, y - 2, DEMIR[5]); t.kutu(x, y + (h >> 1), 3, 1, DEMIR[1]); }
  // Kapı: dişli kemer, kor sızan kanatlar
  for (let j = 0; j < 62; j++) for (let i = -21; i <= 21; i++) { const y = 206 + j, x = 444 + i, u = j < 24 ? Math.sqrt(Math.max(0, 1 - ((24 - j) / 24) ** 2)) * 21 : 21; if (Math.abs(i) > u) continue; const d = u - Math.abs(i);
    t.px(x, y, d < 2 ? DEMIR[6] : d < 4 ? DEMIR[3] : i === 0 ? LAV[6] : Math.abs(i) === 1 ? LAV[4] : Math.abs(i) === 2 ? LAV[2] : j % 12 < 2 ? (j % 12 ? DEMIR[1] : DEMIR[5]) : ton(x, y, 0.34 + (n(x / 3, y / 9) - 0.5) * 0.4 + 0.3 * Math.exp(-Math.abs(i) / 5), PAS)); if (j % 12 === 6 && Math.abs(i) % 6 === 4 && d > 4) { t.px(x, y, DEMIR[7]); t.px(x, y + 1, DEMIR[0]); } }
  for (let i = -15; i <= 15; i += 6) cokgen(t, [[442 + i, 222 - 9 + Math.abs(i) * 0.4], [447 + i, 222 - 9 + Math.abs(i) * 0.4], [444.5 + i, 226]], (x) => (x < 444 + i ? KEMIK[3] : KEMIK[1]));
  // Yırtık sancaklar
  for (const x of [398, 474]) { t.kutu(x - 1, 222, 17, 2, DEMIR[5]); for (let j = 0; j < 34; j++) for (let i = 0; i < 14; i++) { if (j > 24 + 7 * m(i / 2, x)) continue; t.px(x + i, 224 + j, ton(x + i, 224 + j, 0.55 + 0.3 * Math.sin(i * 0.9 + j * 0.06) - j / 90, KAN)); } t.sprite(x + 3, 230, ['x..x..x', 'x..x..x', '.x.x.x.', '..xxx..', '...x...', '..x.x..', '...x...'], { x: KEMIK[2] }); }
  // Oluklardan akan kan
  for (const [x, y] of [[395, 236], [494, 224], [516, 236]]) { t.kutu(x - 2, y - 3, 6, 4, DEMIR[5]); t.kutu(x - 1, y - 1, 4, 2, DEMIR[0]); for (let j = y + 1; j < 276; j++) { t.px(x, j, KAN[3]); t.px(x + 1, j, (j * 7) % 5 ? KAN[2] : KAN[4]); } for (let b = -3; b <= 3; b++) for (let a = -9; a <= 9; a++) if ((a / 9) ** 2 + (b / 3) ** 2 < 1) t.px(x + a, 276 + b, b === -2 ? KAN[3] : a * a < 9 && b < 1 ? KAN[4] : KAN[2]); }

  // ---- Kafa-fırın (sol) ----
  const cx = 196, cy = 176;
  for (let x = 118; x < 288; x++) { const y0 = 258 - 10 * n(x / 11, 16) + Math.max(0, (136 - x) * 0.7) + Math.max(0, (x - 262) * 1.1); for (let y = Math.round(y0); y < 296; y++) t.px(x, y, ton(x, y, 0.5 - (y - y0) / 60 + (x - 200) / 420 + (n(x / 6, y / 4) - 0.5) * 0.7, KAYA)); }
  // borular
  tup(t, 122, 270, 122, 196, 6, 6, DEMIR); tup(t, 122, 196, 150, 178, 6, 6, DEMIR); tup(t, 268, 262, 268, 206, 5, 5, DEMIR); tup(t, 268, 206, 240, 190, 5, 5, DEMIR);
  for (const y of [204, 228, 252]) { t.kutu(114, y, 17, 4, DEMIR[3]); t.kutu(114, y, 17, 1, DEMIR[6]); } for (const y of [212, 238]) { t.kutu(261, y, 15, 4, DEMIR[3]); t.kutu(261, y, 15, 1, DEMIR[6]); }
  // boynuzlar
  for (const s of [-1, 1]) { let px = cx + s * 36, py = cy - 26, R = 12; for (let k = 1; k <= 26; k++) { const u = k / 26, a = -0.25 + u * 1.75, x = cx + s * (36 + 40 * Math.sin(Math.min(1.57, a + 0.25)) - 16 * u ** 3), y = cy - 26 - 12 * u + 8 * Math.sin(u * 3.1) - 62 * u ** 2.2; const R2 = 12 * (1 - u) ** 0.8 + 0.6; tup(t, px, py, x, y, R, R2, KEMIK.slice(0, 4).concat(KEMIK[3]), s); if (k % 3 === 0 && k < 24) { const q = Math.atan2(y - py, x - px) + 1.57; t.cizgi(x + Math.cos(q) * R2, y + Math.sin(q) * R2, x - Math.cos(q) * R2, y - Math.sin(q) * R2, KEMIK[0]); } px = x; py = y; R = R2; } }
  // kafatası gövdesi
  const govde = [[cx, cy - 12, 48, 44, 40, 0], [cx - 30, cy + 22, 20, 16, 22, 14], [cx + 30, cy + 22, 20, 16, 22, 14], [cx, cy + 14, 24, 34, 30, 14], [cx, cy + 56, 38, 26, 30, 2], [cx - 34, cy + 46, 12, 28, 18, 4], [cx + 34, cy + 46, 12, 28, 18, 4], [cx - 20, cy - 6, 22, 9, 16, 32], [cx + 20, cy - 6, 22, 9, 16, 32]];
  elipsoit(t, govde, (x, y, [a, b, c]) => {
    const ust = kis(-b * 0.55 + c * 0.5 + a * 0.32, 0, 1), alt = kis(b * 0.8 + c * 0.25 + a * 0.2, 0, 1) * kis((y - cy + 26) / 70, 0, 1), leke = n(x / 6, y / 6);
    let v = 0.1 + ust * 0.55 + (n(x / 3.4 + 40, y / 3.4) - 0.5) * 0.18; if (c < 0.3) v -= 0.14;
    return alt * 0.8 + (leke - 0.5) * 0.7 > 0.36 ? ton(x, y, v * 0.55 + alt * 0.62, PAS) : ton(x, y, v, DEMIR);
  });
  // levha dikişleri, perçin, kaynak yarası
  const dikis = (p) => p.forEach(([x, y], i) => { if (!i) return; const [a, b] = p[i - 1]; t.cizgi(cx + a, cy + b, cx + x, cy + y, DEMIR[0]); t.cizgi(cx + a + 1, cy + b, cx + x + 1, cy + y, DEMIR[5]); });
  dikis([[0, -56], [0, -34], [-6, -20]]); dikis([[0, -34], [7, -20]]); dikis([[-44, -26], [-24, -36], [0, -34], [24, -36], [44, -26]]); dikis([[-46, 12], [-30, 10]]); dikis([[30, 10], [46, 12]]); dikis([[-34, 40], [-30, 70]]); dikis([[34, 40], [30, 70]]);
  for (const [x, y] of [[-38, -26], [-28, -31], [-14, -32], [14, -32], [28, -31], [38, -26], [-4, -50], [5, -50], [-4, -42], [5, -42], [-42, 16], [42, 16], [-38, 30], [38, 30], [-36, 50], [37, 50], [-34, 62], [35, 62]]) { t.kutu(cx + x, cy + y, 2, 2, DEMIR[6]); t.px(cx + x, cy + y, DEMIR[7]); t.px(cx + x + 1, cy + y + 1, DEMIR[1]); }
  // alın deliklerinden kor
  for (const i of [-12, 0, 12]) { t.kutu(cx + i - 3, cy - 27, 7, 3, DEMIR[0]); t.kutu(cx + i - 2, cy - 26, 5, 1, LAV[4]); }
  // gözler: öfkeli kor çukurlar
  for (const s of [-1, 1]) { const P = [[7, 10], [33, -4], [36, 8], [26, 17], [12, 17]]; const g = (k) => P.map(([a, b]) => [cx + s * (22 + (a - 22) * k), cy + 7 + (b - 7) * k]);
    cokgen(t, g(1.18), DEMIR[0]); cokgen(t, g(0.92), (x, y) => ton(x, y, 0.95 - Math.hypot(x - cx - s * 21, y - cy - 9) / 17, LAV)); t.cizgi(cx + s * 4, cy + 7, cx + s * 38, cy - 10, DEMIR[6]); t.cizgi(cx + s * 4, cy + 8, cx + s * 38, cy - 9, DEMIR[3]); }
  // burun yarığı
  cokgen(t, [[cx - 1, cy + 16], [cx - 7, cy + 31], [cx - 1, cy + 28]], LAV[1]); cokgen(t, [[cx + 2, cy + 16], [cx + 8, cy + 31], [cx + 2, cy + 28]], LAV[1]); cokgen(t, [[cx - 2, cy + 20], [cx - 6, cy + 30], [cx - 2, cy + 27]], DEMIR[0]); cokgen(t, [[cx + 3, cy + 20], [cx + 7, cy + 30], [cx + 3, cy + 27]], DEMIR[0]);
  // ağız: fırın
  for (let j = 0; j < 40; j++) { const g = j < 8 ? 18 + j * 1.2 : 27 - Math.max(0, j - 26) * 0.5; for (let i = Math.ceil(-g); i <= g; i++) { const x = cx + i, y = cy + 38 + j; t.px(x, y, g - Math.abs(i) < 2 || j < 2 ? DEMIR[0] : ton(x, y, 0.38 + j / 62 - Math.abs(i) / 70 + (n(x / 5, y / 6) - 0.5) * 0.5, LAV)); } }
  for (let i = -21; i <= 21; i += 7) { const h = Math.abs(i) > 15 ? 16 : 10; cokgen(t, [[cx + i - 3, cy + 38 + (Math.abs(i) > 15 ? 4 : 0)], [cx + i + 3, cy + 38 + (Math.abs(i) > 15 ? 4 : 0)], [cx + i, cy + 40 + h]], (x) => (x < cx + i ? DEMIR[6] : x === cx + i ? DEMIR[4] : DEMIR[2])); }
  for (const i of [-24, -17, 17, 24]) cokgen(t, [[cx + i - 3, cy + 78], [cx + i + 3, cy + 78], [cx + i, cy + 62]], (x) => (x < cx + i ? DEMIR[6] : DEMIR[3]));
  // çene oluğu ve dökülen lav
  t.kutu(cx - 14, cy + 74, 29, 4, DEMIR[4]); t.kutu(cx - 14, cy + 74, 29, 1, DEMIR[7]);
  for (let y = cy + 62; y < 292; y++) { const u = (y - cy - 62) / 56, g = 10 + 12 * u ** 3; for (let i = Math.ceil(-g); i <= g; i++) t.px(cx + i, y, ton(cx + i, y, 0.82 - Math.abs(i / g) ** 2 * 0.5 + (m((cx + i) / 2.2, y / 20) - 0.5) * 0.7, LAV)); }
  for (let y = 278; y < 296; y++) for (let x = 150; x < 330; x++) { const d = Math.abs(y - 286 + (x - 196) * -0.03) / (6.5 + 2 * n(x / 9, 3)); if (x > 158 && d < Math.min(1, (x - 158) / 16) && (x < 318 || d < (330 - x) / 12)) t.px(x, y, ton(x, y, 0.66 - d * d * 0.4 + (n(x / 9, y / 2.5) - 0.5) * 0.8, LAV)); }

  for (const x of [112, 528]) for (let b = -5; b <= 5; b++) for (let a = -17; a <= 17; a++) { const q = Math.hypot(a / 17, b / 5) + (n((x + a) / 4, b + 9) - 0.5) * 0.4; if (q < 1) t.px(x + a, 274 + b, q > 0.88 ? KAYA[0] : ton(x + a, 274 + b, 0.85 - q * 0.6 + (n((x + a) / 5, b) - 0.5) * 0.4, LAV)); }

  // Zincirler ve kafesler
  zincir(t, 318, 40, 318, 142, 0); kafes(t, 318, 152); zincir(t, 548, 60, 548, 160, 0); kafes(t, 548, 170);
  zincir(t, 252, 84, 392, 178, 26); zincir(t, 150, 90, 150, 138, 0); zincir(t, 474, 128, 566, 100, 22);

  // Ön zemin: çatlaklı bazalt
  for (let x = 0; x < W; x++) { const y0 = 291 + 3 * n(x / 14, 40) - (x < 118 ? (118 - x) * 0.12 : 0) - (x > 556 ? (x - 556) * 0.12 : 0) - 1; for (let y = Math.round(y0); y < H; y++) { const u = (y - y0) / 66; let v = 0.46 * (1 - u) ** 2 + 0.12 + (n(x / 8, y / 5) - 0.5) * 0.3; if (y < y0 + 1.5) v = 0.78; t.px(x, y, ton(x, y, v, KAYA));
    const c = Math.abs(m(x / 26, y / 13) - 0.5); if (c < 0.009 && y > y0 + 3 && u < 0.75) t.px(x, y, u < 0.16 ? LAV[2] : u < 0.35 ? LAV[1] : LAV[0]); } }
  // kafatası yığınları
  for (const [x, y] of [[352, 284], [361, 286], [357, 279], [366, 281], [540, 285], [549, 284], [545, 279], [136, 285], [128, 284], [104, 285], [96, 286], [100, 280]]) t.sprite(x, y, ['.aab.', 'aaabb', 'aoaob', 'aaabb', '.bab.'], { a: KEMIK[2], b: KEMIK[1], o: DEMIR[0] });
  for (const [x, h] of [[90, 30], [378, 20], [530, 26], [292, 16]]) { t.kutu(x, 291 - h, 1, h, DEMIR[5]); t.kutu(x + 1, 291 - h, 1, h, DEMIR[1]); t.sprite(x - 2, 288 - h, ['.aab.', 'aaabb', 'aoaob', 'aaabb', '.bab.'], { a: KEMIK[3], b: KEMIK[1], o: DEMIR[0] }); }

  // Işıklar
  isik(t, cx, cy + 66, 100, 80, '#ff5a1c', 0.4); isik(t, cx, cy + 10, 60, 34, '#ff5a1c', 0.3); isik(t, 328, 276, 110, 60, '#ff5a1c', 0.4); isik(t, 444, 240, 44, 50, '#ff5a1c', 0.35); isik(t, 444, 148, 50, 32, '#ff5a1c', 0.4); isik(t, 112, 190, 30, 110, '#ff4a1c', 0.3); isik(t, 528, 190, 30, 110, '#ff4a1c', 0.3);
  // Kor taneleri
  for (let i = 0; i < 170; i++) { const x = 90 + r() * 460, y = 90 + r() * 195, z = r(); t.px(x, y, z < 0.3 ? LAV[5] : z < 0.7 ? LAV[3] : LAV[2]); if (z < 0.12) t.px(x, y - 1, LAV[3]); }
  indir(t, [...KAYA, ...SIS, ...LAV, ...DEMIR, ...PAS, ...KAN, ...KEMIK]);
  return t;
}
module.exports = { sahne, zemin: '#0f0605', perde: '20, 10, 9', yol: ['#a83a18', '#3a1710', '#1a0a08'] };
