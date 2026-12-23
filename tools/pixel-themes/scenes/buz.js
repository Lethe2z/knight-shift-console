'use strict';
// Buz sahnesi: buzulun içindeki mağara. Solda mağara ağzından kutup ışıkları, sağda saydam buza hapsolmuş mamut;
// çevrede ışıyan kristaller, sarkıtlar ve donmuş şelale. Tek sıcak renk kâşifin feneri.
const { Tuval, rng, BAYER } = require('../canvas');
const W = 640, H = 360, ZEMIN = 280;

// ---- Renk ve ışık yardımcıları ----
const ayir = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const birles = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const kar = (a, b, u) => { const p = ayir(a), q = ayir(b); return birles(p.map((v, i) => v + (q[i] - v) * u)); };
const esik = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
// 0..1 değeri renk rampasına çevirir; yalnız iki ton arasındaki dar bölge taranır
function ton(rampa, v, x, y) {
  const k = Math.max(0, Math.min(0.999, v)) * (rampa.length - 1), n = Math.floor(k), f = (k - n - 0.5) * 1.9 + 0.5;
  return rampa[n + (f > esik(x, y) ? 1 : 0)];
}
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

const BUZ = ['#040a12', '#071422', '#0a2034', '#0e304c', '#144668', '#1d6288', '#3088b0', '#5cb4d4', '#a0e0f0', '#e4fbff'];
const KRISTAL = ['#0c3a66', '#0f5f9c', '#0ea5e9', '#38bdf8', '#8adcfb', '#e6f9ff'];
const MOR = ['#1e2458', '#343c8c', '#5560c4', '#818cf8', '#b4bcff', '#eef0ff'];
const GECE = ['#050b1c', '#08142c', '#0c2040', '#123256', '#1b4a70', '#2f6e8c'];

const kare = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
function sirt(n, x) { for (let i = 0; i < n.length - 1; i++) if (x >= n[i][0] && x <= n[i + 1][0]) return n[i][1] + ((n[i + 1][1] - n[i][1]) * (x - n[i][0])) / (n[i + 1][0] - n[i][0]); return n[n.length - 1][1]; }
// Kırık buz yüzeyi (Voronoi): yüz kimliği, kenara uzaklık, yüzün eğimi
function yuz(x, y, bx, by, tohum) {
  const gx = Math.floor(x / bx), gy = Math.floor(y / by); let d1 = 1e9, d2 = 1e9, id = 0, ex = 0, ey = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const k = (gx + i) * 57 + (gy + j) * 131 + tohum, sx = (gx + i + 0.15 + kare(k) * 0.7) * bx, sy = (gy + j + 0.15 + kare(k + 0.5) * 0.7) * by, d = Math.hypot((x - sx) / bx, (y - sy) / by);
    if (d < d1) { d2 = d1; d1 = d; id = kare(k + 0.25); ex = (x - sx) / bx; ey = (y - sy) / by; } else if (d < d2) d2 = d;
  }
  return { id, kenar: d2 - d1, ex, ey };
}
function cokgen(t, n, f) {
  const ys = n.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
    const k = []; n.forEach(([x0, y0], i) => { const [x1, y1] = n[(i + 1) % n.length]; if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) k.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)); });
    k.sort((a, b) => a - b); for (let i = 0; i + 1 < k.length; i += 2) for (let x = Math.ceil(k[i]); x <= k[i + 1]; x++) { const c = typeof f === 'function' ? f(x, y) : f; if (c) t.px(x, y, c); }
  }
}
// Üç yüzlü kristal prizma; e: tepenin yana kayması
function kristal(t, x, taban, h, w, e, p) {
  const uc = [x + e * 1.12, taban - h], o = 0.78, a = w * 0.36;
  const L = [x - w / 2, taban], M = [x - w / 2 + a, taban], R = [x + w / 2, taban], q = (n, dy) => [n[0] + e * o, taban - h * o + dy];
  const g = (v) => (X, Y) => ton(p, v + ((taban - Y) / h) * 0.34 + (((X + Y * 2) % 23) === 0 ? 0.14 : 0), X, Y);
  cokgen(t, [L, M, q(M, 3), q(L, 0)], g(0.42)); cokgen(t, [M, R, q(R, -1), q(M, 3)], g(0.12));
  cokgen(t, [q(L, 0), q(M, 3), uc], g(0.6)); cokgen(t, [q(M, 3), q(R, -1), uc], g(0.3));
  t.cizgi(M[0], M[1], ...q(M, 3), p[4]); t.cizgi(...q(M, 3), ...uc, p[5]); t.cizgi(...q(L, 0), ...q(M, 3), p[4]); t.cizgi(...q(M, 3), ...q(R, -1), p[3]); t.cizgi(L[0], L[1], ...q(L, 0), p[3]);
}
function obek(t, x, taban, b, p, ayna = 1) { // kristal öbeği
  for (const [dx, h, w, e] of [[-13, 26, 8, -13], [14, 30, 9, 13], [-6, 44, 11, -8], [8, 38, 10, 7], [1, 58, 13, 1], [-16, 14, 7, -9], [17, 15, 7, 10], [-4, 20, 8, -4], [8, 17, 8, 4]]) kristal(t, x + dx * b * ayna, taban, h * b, Math.max(5, w * b), e * b * ayna, p);
}
function sarkit(t, x, y, L, w) {
  for (let j = 0; j < L; j++) {
    const g = (w / 2) * (1 - j / L) ** 0.8 * (1 + 0.1 * Math.sin(j * 0.7)); 
    for (let i = -Math.round(g); i <= Math.round(g); i++) t.px(x + i, y + j, ton(BUZ, 0.36 + (j / L) * 0.3 + (g > 0.5 ? (-i / g) * 0.17 : 0.1) + (i === -Math.round(g * 0.4) ? 0.14 : 0), x + i, y + j));
  }
  t.px(x, y + L, BUZ[8]);
}

// ---- Mağara ağzı: dışarıda kutup gecesi ----
const AGIZ = { x: 206, y: 192 };
const agizR = (a) => { const s = Math.sin(a), c = Math.cos(a); return 1 / Math.hypot(c / 92, s / (s < 0 ? 92 : 125)) * (1 + 0.05 * Math.sin(a * 5 + 1) + 0.045 * Math.sin(a * 9) + 0.03 * Math.sin(a * 17 + 2)); };
function disari(t, r) {
  const ic = (x, y) => Math.hypot(x - AGIZ.x, y - AGIZ.y) <= agizR(Math.atan2(y - AGIZ.y, x - AGIZ.x)), koy = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (ic(x, y)) t.px(x, y, c); };
  for (let y = 80; y < 280; y++) for (let x = 90; x < 330; x++) koy(x, y, ton(GECE, (y - 90) / 150, x, y));
  for (let k = 0; k < 110; k++) { const x = 105 + r() * 200, y = 96 + r() * 110; koy(x, y, k % 3 ? '#5cb4d4' : '#e4fbff'); if (k % 17 === 0) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) koy(x + i, y + j, '#3088b0'); }
  // ışık perdeleri
  for (const [y0, g, f, A, B, C, h0] of [[150, 12, 0.7, '#818cf8', '#4c55b8', '#232a66', 40], [182, 16, 2.4, '#5eead4', '#26a08c', '#0f4f5e', 56]]) for (let x = 104; x < 310; x++) {
    const y1 = y0 + Math.sin(x * 0.034 + f) * g + Math.sin(x * 0.09 + f) * 4, h = h0 * (0.55 + 0.28 * Math.sin(x * 0.21 + f) + 0.24 * Math.sin(x * 0.53) + 0.12 * Math.sin(x * 1.7));
    for (let q = 0; q < h; q++) { const u = q / h, v = (1 - u) ** 1.1 * (0.75 + 0.25 * Math.sin(x * 0.9)), yy = Math.round(y1 - q); if (v > esik(x, yy) * 0.85) koy(x, yy, q < 2 ? A : u < 0.3 ? (v > 0.75 ? A : B) : u < 0.65 ? B : C); }
    koy(x, y1 + 1, B);
  }
  // sivri dağlar
  for (const [n, a, b, k] of [[[[90, 226], [112, 204], [126, 214], [146, 186], [164, 212], [178, 202], [196, 222], [222, 196], [240, 214], [262, 192], [284, 214], [310, 200]], '#7cc4dc', '#1f5678', '#154060'], [[[90, 238], [130, 218], [150, 232], [176, 220], [204, 240], [236, 222], [262, 236], [292, 218], [320, 236]], '#a0e0f0', '#144668', '#0c2c48']]) for (let x = 90; x < 325; x++) {
    const y0 = Math.round(sirt(n, x) + (x * 7 % 3) / 2), sol = sirt(n, x + 1) < sirt(n, x);
    for (let y = y0; y < 262; y++) koy(x, y, y - y0 < 9 + (x * 5 % 7) && (sol || y - y0 < 2) ? (y - y0 < 5 ? a : '#5cb4d4') : (x + y * 2) % 11 < 3 && sol ? b : k);
  }
  // kar ovası, izler, çadır ve ateş ışığı
  for (let x = 90; x < 325; x++) { const y0 = 243 + Math.round(Math.sin(x * 0.05) * 3); for (let y = y0; y < 290; y++) koy(x, y, ton(['#1d6288', '#3088b0', '#5cb4d4', '#8fd0e6'], 0.72 - (y - y0) / 34 + Math.sin(x * 0.08 + y * 0.5) * 0.1, x, y)); }
  for (let k = 0; k < 11; k++) { const x = 172 + k * 5 + Math.sin(k) * 2, y = 250 + k * 2.2; koy(x, y, '#144668'); koy(x + 1, y, '#144668'); }
  for (let j = 0; j < 13; j++) for (let i = -j; i <= j; i++) koy(166 + i * 0.95, 238 + j, Math.abs(i) < 2 + j * 0.16 ? (i ? '#ffd08a' : '#e8923c') : i > 0 ? '#8a4a34' : '#c87848'); koy(166, 236, '#402018'); koy(165, 237, '#402018');
  for (const [i, h] of [[127, 18], [136, 12], [251, 22], [262, 15], [274, 19]]) for (let j = 0; j < h; j++) { const g = Math.floor(j / 3.2) + (j % 4 === 3 ? 1 : 0); for (let q = -g; q <= g; q++) koy(i + q, 246 - h + j, j % 4 === 0 || q < -g + 1 ? '#7cc4dc' : '#0a2034'); }
}

// ---- Buzdaki mamut (sola bakar) ----
function mamut(t, r) {
  const P = ['#051626', '#082238', '#0c324e', '#164c6c', '#2c7494'], ic = [];
  const leke = (cx, cy, rx, ry) => { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) { t.px(x, y, ton(P, 0.42 - ((y - cy) / ry) * 0.3 - ((x - cx) / rx) * 0.14 + Math.sin(x * 1.3 + y * 0.35) * 0.12, x, y)); ic.push([x, y]); } };
  const kol = (n, k0, k1, pal, isik) => { for (let s = 0; s < n.length - 1; s++) for (let q = 0; q <= 20; q++) { const u = (s + q / 20) / (n.length - 1), x = n[s][0] + (n[s + 1][0] - n[s][0]) * q / 20, y = n[s][1] + (n[s + 1][1] - n[s][1]) * q / 20, g = (k0 + (k1 - k0) * u) / 2; for (let i = -g; i <= g; i++) for (let j = -g / 2; j <= g / 2; j++) t.px(x + i, y + j, ton(pal, isik - (i / (g + 0.5)) * 0.22 + (Math.round(y) % 4 === 0 ? -0.1 : 0), x + i, y + j)); } };
  // arka bacaklar, gövde, ön bacaklar
  kol([[472, 226], [476, 246], [472, 268]], 16, 12, P, 0.12); kol([[424, 226], [426, 248], [424, 268]], 15, 12, P, 0.12);
  leke(456, 208, 34, 26); leke(432, 199, 28, 27); leke(476, 218, 17, 23);
  kol([[484, 218], [487, 246], [484, 271]], 18, 14, P, 0.32); kol([[412, 220], [413, 248], [410, 271]], 17, 14, P, 0.36);
  kol([[492, 204], [499, 216], [498, 232]], 4, 3, P, 0.4);
  // uzun karın kılları
  for (let k = 0; k < 150; k++) { const x = 412 + r() * 74, y = 212 + r() * 16, L = 6 + r() * 14; for (let j = 0; j < L; j++) t.px(x - j * 0.18, y + j, P[k % 4 ? 1 + (k % 3) : 4]); }
  for (let k = 0; k < 120; k++) { const [x, y] = ic[Math.floor(r() * ic.length)], L = 3 + r() * 5; if (y > 212) continue; for (let j = 0; j < L; j++) t.px(x + j * 0.5 * (x > 440 ? 1 : -0.4), y + j, P[k % 3 ? 3 : 1]); }
  // baş, hortum, kulak
  leke(402, 196, 19, 22); leke(402, 178, 12, 11);
  kol([[389, 204], [381, 222], [380, 240], [374, 254], [364, 258], [360, 250]], 13, 5, P, 0.45);
  for (let j = -12; j <= 12; j++) for (let i = -7; i <= 7; i++) if ((i / 7) ** 2 + (j / 12) ** 2 <= 1) t.px(417 + i + j * 0.1, 200 + j, ton(P, 0.22 + (i < -4 ? 0.4 : 0) - j * 0.012, 417 + i, 200 + j));
  for (let k = 0; k < 14; k++) t.cizgi(394 + k * 1.4, 168 + (k % 3), 391 + k * 1.7, 173 + k % 4, P[k % 2 ? 4 : 2]);
  t.kutu(392, 194, 3, 3, '#04101e'); t.px(392, 194, '#e4fbff'); t.kutu(390, 191, 6, 1, P[1]);
  // dişler
  const D = ['#3a88a8', '#7cc4dc', '#c4f0fa', '#f0fdff'];
  kol([[399, 214], [392, 234], [376, 243], [359, 238], [350, 222], [352, 208]], 7, 2, D, 0.62); kol([[391, 212], [384, 226], [370, 231], [359, 224], [356, 212]], 4, 1.5, D, 0.3);
}
const BLOK = [[346, 284], [340, 236], [345, 190], [358, 152], [386, 130], [430, 120], [474, 124], [506, 144], [520, 186], [524, 238], [518, 284]];
// Siluetin ışığa bakan üst kenarını parlatır
function ustIsik(t, once) {
  for (let x = 352; x < 516; x++) for (let y = 160; y < 262; y++) { const i = y * W + x; if (t.d[i] !== once[i] && t.d[i - W] === once[i - W] && t.d[i + W] !== once[i + W] && t.d[i + 3 * W] !== once[i + 3 * W]) { t.d[i] = '#8fd0e6'; t.d[i + W] = '#3088b0'; } }
}
function buzBlok(t, r) {
  cokgen(t, BLOK, (x, y) => ton(['#0e3452', '#165070', '#22708f', '#3690b0', '#5cb4d4'], 0.86 - Math.hypot((x - 436) / 120, (y - 176) / 108) * 0.62 + (yuz(x, y, 74, 92, 4).id - 0.5) * 0.12, x, y));
  const once = t.d.slice(); mamut(t, r); ustIsik(t, once);
  // buzun önü: kırık yüz parlamaları, çatlaklar, hava kabarcıkları
  cokgen(t, BLOK, (x, y) => { const f = yuz(x, y, 74, 92, 4), c = t.al(x, y); if (f.kenar < 0.012) return kar(c, '#a0e0f0', 0.3); const s = (x * 1.6 + y) % 150; return s < 9 || (s > 13 && s < 16) ? kar(c, '#a0e0f0', 0.2) : c; });
  for (let k = 0; k < 90; k++) { const x = 352 + r() * 160, y = 136 + r() * 140, c = t.al(x | 0, y | 0); t.px(x, y, kar(c, '#e4fbff', 0.55)); if (k % 5 === 0) { t.px(x + 1, y, kar(c, '#a0e0f0', 0.5)); t.px(x, y + 1, kar(c, '#a0e0f0', 0.4)); } }
  for (const n of [[[504, 146], [490, 164], [496, 178], [482, 196], [486, 206]], [[490, 164], [474, 160]], [[346, 192], [360, 184], [366, 170], [380, 160]], [[520, 240], [508, 244], [502, 258]], [[366, 170], [360, 158]]]) for (let i = 0; i < n.length - 1; i++) { t.cizgi(...n[i], ...n[i + 1], '#e4fbff'); t.cizgi(n[i][0] + 1, n[i][1] + 1, n[i + 1][0] + 1, n[i + 1][1] + 1, '#3088b0'); }
  // kalın, ışıklı kenar
  for (let i = 0; i < BLOK.length - 1; i++) { const [x0, y0] = BLOK[i], [x1, y1] = BLOK[i + 1]; for (let q = 0; q < 5; q++) { const s = i < 5 ? 1 : -1; t.cizgi(x0 + q * s, y0 + (i > 2 && i < 7 ? q : 0), x1 + q * s, y1 + (i > 1 && i < 7 ? q : 0), [BUZ[9], BUZ[8], BUZ[7], BUZ[6], BUZ[5]][q]); } }
}

function selale(t, x0, w, y0, y1) { // donmuş şelale
  for (let y = y0; y < y1; y++) for (let x = x0; x < x0 + w; x++) {
    const k = Math.floor((x - x0 + Math.sin(y * 0.04) * 3) / 7), f = ((x - x0 + Math.sin(y * 0.04) * 3) % 7) / 7, uc = y1 - 6 - kare(k + 3) * 46;
    const v = 0.44 + Math.sin(f * Math.PI) * 0.26 + (f < 0.3 ? 0.1 : -0.05) + Math.sin(y * 0.13 + k * 2) * 0.07 - ((x - x0) / w) * 0.08;
    if (y < uc || k % 2) t.px(x, y, ton(BUZ, v, x, y));
  }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(404);
  // mağara duvarı: kırık buz yüzleri; ışık ağızdan, tavandaki yarıktan ve kristallerden gelir
  for (let y = 0; y < ZEMIN + 6; y++) for (let x = 0; x < W; x++) {
    const f = yuz(x + y * 0.25, y, 34, 44, 1), g = yuz(x, y + x * 0.2, 13, 17, 5);
    const isik = Math.max(0, 1 - Math.hypot((x - 206) / 190, (y - 190) / 150)) * 0.32 + Math.max(0, 1 - Math.hypot((x - 440) / 200, (y - 180) / 190)) * 0.24;
    let v = 0.09 + isik + (f.id - 0.5) * 0.15 - f.ex * 0.1 - f.ey * 0.12 + (g.id - 0.5) * 0.06 + (y / H) * 0.05; if (f.kenar < 0.035) v += 0.13; else if (g.kenar < 0.03) v += 0.035;
    t.px(x, y, ton(BUZ, v, x, y));
  }
  // ağız: kalın buz dudağı halkaları, sonra dışarısı
  for (let y = 60; y < ZEMIN + 6; y++) for (let x = 74; x < 340; x++) {
    const a = Math.atan2(y - AGIZ.y, x - AGIZ.x), d = Math.hypot(x - AGIZ.x, y - AGIZ.y) - agizR(a); if (d < 0 || d > 20 + 4 * Math.sin(a * 7)) continue;
    const f = yuz(x, y, 15, 18, 3); t.px(x, y, ton(BUZ, (d < 2 ? 0.92 : 0.74 - d * 0.021) + (f.id - 0.5) * 0.2 - f.ey * 0.12 + (f.kenar < 0.06 ? 0.1 : 0), x, y));
  }
  disari(t, r);
  selale(t, 556, 52, 0, ZEMIN + 4); selale(t, 20, 38, 0, ZEMIN + 4);
  buzBlok(t, r);
  // tavandaki yarıktan inen ışık
  for (let y = 0; y < 270; y++) { const g = 10 + y * 0.2, cx = 462 - y * 0.1; for (let x = Math.round(cx - g); x <= cx + g; x++) { const c = t.al(x, y); if (c && (1 - Math.abs(x - cx) / g) * (0.62 - y / 560) * (Math.floor((x - cx) / g * 5) % 2 ? 0.75 : 1) > esik(x, y)) t.px(x, y, kar(c, '#a0e0f0', 0.2)); } }
  // sarkıtlar: arka sıra kısa, ön sıra uzun
  for (let x = 4; x < W; x += 9 + Math.floor(r() * 8)) { const orta = Math.abs(x - 206) < 80; sarkit(t, x, 64 + Math.round(Math.sin(x * 0.03) * 8), 12 + r() * (orta ? 20 : 30), 5 + r() * 4); }
  for (let y = 0; y < 86; y++) for (let x = 0; x < W; x++) { const s = 68 + Math.sin(x * 0.03) * 8 + Math.sin(x * 0.17) * 3; if (y > s) continue; const f = yuz(x, y, 28, 22, 7); t.px(x, y, ton(BUZ, 0.05 + (y / 80) * 0.2 + (f.id - 0.5) * 0.12 - f.ey * 0.1 + (y > s - 2 ? 0.22 : 0) + (f.kenar < 0.04 ? 0.08 : 0), x, y)); }
  for (const [x, L, w] of [[94, 58, 12], [108, 34, 8], [122, 24, 7], [288, 44, 10], [302, 66, 13], [318, 48, 11], [332, 78, 14], [348, 40, 9], [514, 44, 10], [530, 72, 14], [546, 50, 10], [372, 26, 8], [500, 26, 7], [70, 70, 14], [612, 74, 16], [628, 50, 11], [10, 60, 14]]) sarkit(t, x, 66 + Math.round(Math.sin(x * 0.03) * 8), L, w);
  // zemin karı ve kristal öbekleri
  const kar2 = (x) => 279 - Math.max(0, Math.sin(x * 0.021 + 1.2) * 5) - Math.sin(x * 0.09) * 1.6 - (x > 526 || x < 104 ? 5 : 0);
  obek(t, 318, 281, 1.15, KRISTAL); obek(t, 538, 281, 1.25, MOR, -1); obek(t, 98, 282, 1.1, MOR); obek(t, 596, 283, 1, KRISTAL); obek(t, 40, 283, 1.2, KRISTAL, -1);
  for (let x = 0; x < W; x++) { const y0 = Math.round(kar2(x)); for (let y = y0; y <= 285; y++) t.px(x, y, ton(BUZ, 0.84 - (y - y0) * 0.065 - (Math.abs(x - 320) > 235 ? 0.12 : 0), x, y)); }
  obek(t, 345, 285, 0.5, KRISTAL); obek(t, 512, 285, 0.55, KRISTAL, -1); obek(t, 128, 285, 0.5, KRISTAL); obek(t, 292, 285, 0.45, MOR);
  // kâşifin kızağı, feneri, kazması
  t.kutu(226, 270, 34, 2, '#8a5a34'); t.kutu(226, 270, 34, 1, '#c88a50'); t.cizgi(222, 279, 262, 279, '#5a3622'); t.cizgi(262, 279, 268, 273, '#5a3622'); for (const x of [230, 242, 254]) t.kutu(x, 272, 2, 7, '#5a3622');
  t.kutu(229, 261, 13, 9, '#a03c34'); t.kutu(229, 261, 13, 2, '#d8644a'); t.kutu(234, 261, 2, 9, '#5a1e20'); t.kutu(243, 263, 11, 7, '#3a5a4a'); t.kutu(243, 263, 11, 2, '#5c8a6a'); t.daire(236, 258, 3, (i, j) => (i * i + j * j < 3 ? '#8a6a48' : '#d8b888')); t.kutu(238, 255, 9, 6, '#c8a070'); t.kutu(238, 255, 9, 1, '#f0d0a0');
  t.cizgi(272, 281, 280, 258, '#8a5a34'); t.cizgi(274, 257, 287, 262, BUZ[8]); t.cizgi(274, 258, 286, 263, BUZ[5]);
  t.kutu(263, 263, 5, 1, '#5a3622'); t.kutu(262, 264, 7, 2, '#5a3622'); t.kutu(263, 266, 5, 6, '#ffc766'); t.kutu(264, 267, 3, 4, '#fff2c8'); t.kutu(262, 272, 7, 2, '#5a3622');
  isit(t, 265, 268, 40, 26, '#ffb347', 0.6);
  // kristal ışıması
  for (const [x, g, c] of [[318, 52, '#38bdf8'], [538, 56, '#818cf8'], [98, 52, '#818cf8'], [596, 44, '#38bdf8'], [40, 50, '#38bdf8']]) isit(t, x, 252, g, g * 0.95, c, 0.34);
  // ---- donmuş göl: yukarının ayna görüntüsü, çatlaklar ----
  const ust = t.d.slice();
  for (let y = 286; y < H; y++) for (let x = 0; x < W; x++) {
    const d = y - 286, c = ust[Math.max(0, 283 - Math.round(d * 1.7) + (x * 7 % 3)) * W + x], k = Math.min(0.96, 0.42 + d / 85);
    t.px(x, y, kar(c, '#050d17', Math.floor(k * 14 + esik(x, y) * 0.9) / 14));
  }
  for (const [x, y, a, n] of [[150, 292, 0.5, 9], [390, 290, 0.35, 11], [500, 296, 2.7, 9], [280, 302, 2.9, 8], [60, 300, 0.2, 8], [590, 292, 2.6, 8]]) {
    let X = x, Y = y, A = a; for (let k = 0; k < n; k++) { const L = 6 + r() * 12, B = A + (r() - 0.5) * 1.1, x1 = X + Math.cos(B) * L, y1 = Y + Math.sin(B) * L * 0.45, c = k < 4 ? '#3088b0' : '#144668'; t.cizgi(X, Y, x1, y1, c); if (r() < 0.55) t.cizgi(x1, y1, x1 + (r() - 0.5) * 22, y1 + (r() - 0.3) * 9, '#144668'); X = x1; Y = y1; }
  }
  for (let k = 0; k < 60; k++) { const x = r() * W, y = 288 + r() * 18, w = 2 + r() * 9, c = t.al(x | 0, y | 0); t.kutu(Math.round(x), Math.round(y), Math.round(w), 1, kar(c, '#a0e0f0', 0.25)); }
  // havada buz tozu
  for (let k = 0; k < 120; k++) { const x = r() * W, y = 90 + r() * 185, c = t.al(x | 0, y | 0); t.px(x, y, kar(c, '#e4fbff', k % 4 ? 0.4 : 0.85)); }
  azalt(t, 248);
  return t;
}

module.exports = { sahne, zemin: '#071422', perde: '10, 24, 40', yol: ['#a0e0f0', '#3088b0', '#0e304c'] };
