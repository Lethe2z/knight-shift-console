'use strict';
// Cyberpunk: yağmurlu neon sokak kanyonu, tek kaçışlı perspektif. Solda erişte tezgâhı, sağda hologram balık, ıslak yolda yansımalar.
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

const GECE = ['#05040b', '#0a0816', '#110d24', '#191235', '#241848', '#33205f', '#472a7c'];
const PUS = ['#2a1552', '#451a6b', '#6a1f80', '#96288c', '#c43a92', '#ea6aa4'];
const PEMBE = ['#3d0a2c', '#7a1048', '#c01a68', '#ff2a85', '#ff7ab4', '#ffd0e4'];
const CAM = ['#06202e', '#0a4258', '#0a7a96', '#00b8d4', '#00f0ff', '#b8fbff'];
const MOR = ['#1c0f4a', '#3a1c94', '#6a2cff', '#9d72ff', '#d0baff'];
const SARI = ['#4a2412', '#8f4a1a', '#d98a2b', '#ffc24a', '#ffe9a8'];
const METAL = ['#0c0b17', '#1a1829', '#2c2a42', '#454362', '#6b698c', '#a09fc0', '#dcdcf0'];
const EK = ['#ffffff', '#1c4a4a', '#2fd68f', '#143a5a', '#1d5f86', '#c0392b'];

const KX = 322, KY = 244, F = 235, KAM = 0.18; // kaçış noktası, odak, kamera yüksekliği
const karma = (a, b, c = 0) => { let s = (Math.imul(a + 11, 374761393) + Math.imul(b + 7, 668265263) + Math.imul(c + 3, 2147483647)) | 0; s = Math.imul(s ^ (s >>> 13), 1274126177); return ((s ^ (s >>> 16)) >>> 0) / 4294967296; };

// Binalar: [z0, z1, yükseklik, duvar rampası kayması, pencere tipi, neon rengi]
const SOL = [[0.55, 1.18, 1.35, 0.1, 0, PEMBE], [1.18, 1.62, 0.98, 0.0, 1, CAM], [1.62, 2.3, 1.7, 0.14, 2, MOR], [2.3, 3.1, 1.35, 0.05, 0, PEMBE], [3.1, 4.4, 2.5, 0.12, 1, CAM], [4.4, 6.4, 2.1, 0.04, 2, PEMBE], [6.4, 11, 3.4, 0.1, 0, MOR]];
const SAG = [[0.55, 1.05, 0.95, 0.02, 1, CAM], [1.05, 1.5, 1.5, 0.12, 2, PEMBE], [1.5, 2.15, 1.05, 0.03, 0, MOR], [2.15, 2.9, 1.9, 0.12, 1, CAM], [2.9, 4, 1.5, 0.04, 2, PEMBE], [4, 6, 2.8, 0.1, 0, CAM], [6, 11, 2.6, 0.06, 1, MOR]];

function cephe(b, no, z, Y, x, y, n) {
  const [z0, z1, h, kay, tip, neon] = b, kh = 0.092, pg = tip === 1 ? 0.075 : tip === 2 ? 0.05 : 0.062;
  const kat = Math.floor(Y / kh), fy = Y / kh - kat, sut = Math.floor((z - z0) / pg), fx = (z - z0) / pg - sut, pz = F / z; // 1 birim = pz piksel
  const ince = 1 / (kh * pz); // 1 pikselin kat içindeki payı
  let v = 0.24 + kay + (n(z * 14, Y * 22) - 0.5) * 0.22 + 0.2 * Math.max(0, 1 - Y / 0.5);
  if (h - Y < 0.02) return neon[3]; if (h - Y < 0.05) return METAL[2];
  if (z - z0 < 0.02 * z) return METAL[3]; if (z1 - z < 0.012 * z) return GECE[0];
  if (Y < 0.13) { // dükkân katı: ışıklı vitrin ve kepenkler
    const d = karma(no, Math.floor((z - z0) / 0.16), 5), q = ((z - z0) / 0.16) % 1; if (Y > 0.115) return neon[2]; if (q < 0.06) return GECE[0];
    if (d < 0.4) return Math.floor(Y * pz) % 3 === 0 ? METAL[1] : METAL[2];
    return ton(x, y, 0.35 + 0.4 * (n(z * 40, Y * 50)) + (Y > 0.09 ? 0.25 : 0), d < 0.6 ? CAM.slice(0, 5) : d < 0.8 ? SARI : PEMBE.slice(0, 5));
  }
  if (fy < Math.max(0.1, ince)) return METAL[2]; if (fy > 1 - Math.max(0.05, ince * 0.8)) return GECE[0];
  if (karma(no, 91, Math.floor(z * 9)) < 0.1 && Math.abs((z * 9) % 1 - 0.5) < 0.12) return neon[Y % 0.3 < 0.02 ? 1 : 3]; // dikey neon tüp
  const ic = tip === 2 ? fy > 0.3 && fy < 0.82 && fx > 0.1 : tip === 1 ? fy > 0.22 && fy < 0.86 && fx > 0.16 && fx < 0.9 : fy > 0.26 && fy < 0.8 && fx > 0.24 && fx < 0.84;
  if (!ic) { if (tip === 0 && fy > 0.1 && fy < 0.3 && karma(no, sut, kat + 40) < 0.4) return fx > 0.2 && fx < 0.8 ? METAL[fy > 0.24 ? 4 : 3] : ton(x, y, v, GECE); return ton(x, y, v, GECE); }
  const s = karma(no, sut, kat);
  if (s < 0.5) return ton(x, y, 0.12 + 0.34 * (fx + fy > 1.1 && fx + fy < 1.3 ? 1 : 0), GECE);
  const P = s < 0.66 ? CAM : s < 0.8 ? PEMBE : s < 0.93 ? SARI : MOR; let g = 0.42 + 0.34 * fy + (karma(no, sut, kat + 9) - 0.5) * 0.3;
  if (pz > 70) { if (karma(kat, sut, 77) < 0.35 && Math.floor(Y * pz) % 3 === 0) g -= 0.3; if (karma(kat, sut, 78) < 0.3 && Math.abs(fx - 0.5) < 0.14 && fy < 0.66) g = 0.05; if (Math.abs(fx - 0.54) < 0.03) g = 0.1; }
  return ton(x, y, g, P);
}

const SIMGE = {
  kase: ['...x.x.x...', '..x.x.x....', '...x.x.x...', '...........', 'xxxxxxxxxxx', 'x.........x', '.x.......x.', '..xx...xx..', '...xxxxx...'],
  goz: ['...xxxxx...', '.xx.....xx.', 'x...xxx...x', 'x..xx.xx..x', 'x...xxx...x', '.xx.....xx.', '...xxxxx...'],
  simsek: ['....xxx', '...xxx.', '..xxx..', '.xxxxxx', '...xxx.', '..xxx..', '.xxx...', '.xx....', 'x......'],
  kalp: ['.xx...xx.', 'xxxx.xxxx', 'xxxxxxxxx', 'xxxxxxxxx', '.xxxxxxx.', '..xxxxx..', '...xxx...', '....x....'],
  robot: ['....x....', '.xxxxxxx.', 'x.......x', 'x.xx.xx.x', 'x.xx.xx.x', 'x.......x', 'x.xxxxx.x', '.xxxxxxx.'],
  kedi: ['x.....x', 'xx...xx', 'xxxxxxx', 'x.xxx.x', 'xxxxxxx', 'xxx.xxx', '.xxxxx.'],
  elmas: ['..xxxxx..', '.x..x.xx.', 'xxxx.xxxx', '.xxx.xxx.', '..xx.xx..', '...xxx...', '....x....'],
  kadeh: ['xxxxxxx', '.x...x.', '..xxx..', '...x...', '...x...', '...x...', '.xxxxx.'],
};
function simge(t, ad, cx, cy, k, c) { const S = SIMGE[ad], w = S[0].length; S.forEach((s, j) => [...s].forEach((q, i) => { if (q === 'x') t.kutu(Math.round(cx - (w * k) / 2) + i * k, Math.round(cy - (S.length * k) / 2) + j * k, k, k, c); })); }

function sahne() {
  const t = new Tuval(W, H), r = rng(2077), n = gurultu(5), m = gurultu(50);
  // Gök: kirli mor pus
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = y / KY, v = 0.02 + 0.8 * u ** 1.7 + (n(x / 50, y / 16) - 0.5) * 0.3 - Math.abs(x - KX) / 900; t.px(x, y, v < 0.34 ? ton(x, y, v * 2.2 + 0.12, GECE) : ton(x, y, (v - 0.34) * 1.3, PUS)); }
  // Ufukta dev kule ve kademeli siluet
  for (const [a, w, h, c] of [[250, 20, 96, 1], [272, 18, 120, 1], [366, 20, 110, 1], [390, 18, 90, 1], [286, 14, 84, 2], [350, 14, 92, 2]]) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = a + i, y = KY - j; t.px(x, y, i === 0 ? PUS[3] : j % 4 === 1 && i % 3 && karma(a, i, j) < 0.35 ? (karma(i, j, a) < 0.5 ? CAM[3] : PEMBE[4]) : PUS[c]); }
  for (let y = 84; y <= KY; y++) { const u = (y - 84) / 160, g = Math.round(5 + 5 * Math.floor(u * 5) + 6 * u); for (let i = -g; i <= g; i++) { const serit = Math.abs(i) === 3 || Math.abs(i) === g - 3, pen = y % 3 === 0 && (i & 1) && karma(i, y, 4) < 0.5; t.px(KX + i, y, serit ? CAM[3] : Math.abs(i) === g ? PUS[4] : pen ? (karma(y, i) < 0.6 ? PUS[5] : CAM[4]) : i < 0 ? PUS[1] : PUS[0]); } if (y % 32 === 20) t.kutu(KX - g, y, g * 2 + 1, 1, PEMBE[4]); }
  t.kutu(KX, 62, 1, 22, METAL[4]); t.kutu(KX - 2, 74, 5, 1, METAL[4]); t.px(KX, 61, PEMBE[4]); t.px(KX, 62, PEMBE[3]);
  // Projektör huzmeleri
  for (const [x0, e, g] of [[300, -0.62, 0.05], [346, 0.5, 0.05]]) for (let y = 60; y < 200; y++) { const c = x0 + (200 - y) * e, w = 2 + (200 - y) * g; for (let x = Math.round(c - w); x <= c + w; x++) karis(t, x, y, '#ff9ad0', 0.16 * (1 - (200 - y) / 190)); }

  // Işın izlemeli cepheler + uzaklık pusu
  for (let x = 0; x < W; x++) {
    const dx = x - KX + 0.5, z = F / Math.abs(dx), L = dx < 0 ? SOL : SAG, i = L.findIndex((b) => z >= b[0] && z < b[1]); if (i < 0) continue;
    for (let y = 0; y <= KY + KAM * F / z; y++) { const Y = (KY - y) * z / F + KAM; if (Y > L[i][2]) continue; t.px(x, y, cephe(L[i], i + (dx < 0 ? 0 : 20), z, Y, x, y, n)); const f = kis((z - 1.5) / 5, 0, 0.78); if (f) karis(t, x, y, y > 170 ? PUS[3] : PUS[1], f); }
  }
  // Çatı donanımı: anten, su deposu, korkuluk
  const cat = (s, z, h) => [KX + (s * F) / z, KY - ((h - KAM) * F) / z];
  for (const [s, z, h, tip] of [[-1, 1.55, 0.98, 0], [-1, 1.4, 0.98, 1], [-1, 2.9, 1.35, 1], [1, 1.95, 1.05, 0], [1, 1.7, 1.05, 1], [1, 3.6, 1.5, 1], [1, 0.98, 0.95, 1]]) { const [x, y] = cat(s, z, h); if (tip) { t.cizgi(x, y, x, y - 40 / z, METAL[3]); t.cizgi(x - 6 / z, y - 26 / z, x + 6 / z, y - 26 / z, METAL[3]); t.px(x, y - 41 / z, PEMBE[3]); } else { t.kutu(x - 7, y - 16, 14, 12, METAL[2]); t.kutu(x - 7, y - 16, 3, 12, METAL[4]); t.kutu(x - 7, y - 17, 14, 1, METAL[4]); t.kutu(x - 6, y - 4, 1, 5, METAL[3]); t.kutu(x + 5, y - 4, 1, 5, METAL[3]); } }

  // Gök köprüleri
  for (const [z, Y, k] of [[4.6, 1.36, 0.16], [2.6, 0.93, 0.12]]) { const g = F / z, y = KY - ((Y - KAM) * F) / z, h = k * F / z; for (let j = 0; j < h; j++) for (let i = -g; i <= g; i++) { const x = Math.round(KX + i), Y2 = Math.round(y + j); t.px(x, Y2, j < 1 ? METAL[5] : j > h - 2 ? CAM[3] : j > h * 0.3 && j < h * 0.72 ? (Math.abs(Math.round(i)) % 6 < 1 ? METAL[1] : karma(Math.floor(i / 6), 3, z * 10 | 0) < 0.65 ? ton(x, Y2, 0.55 + 0.3 * n(x / 5, j / 4), SARI) : GECE[2]) : METAL[2]); } for (let i = -g; i < g; i += 12) t.cizgi(KX + i, y + h, KX + i + 6, y + h + 3, METAL[3]); if (z > 3) for (let j = 0; j < h + 3; j++) for (let i = -g; i <= g; i++) karis(t, Math.round(KX + i), Math.round(y + j), PUS[2], 0.35); }

  // Dik neon tabelalar (kameraya dönük): [taraf, z, Y alt, Y üst, en, rampa, simgeler]
  const hale = [];
  for (const [s, z, a, b, en, P, L] of [[1, 5, 0.5, 1.3, 0.5, CAM, []], [-1, 4.7, 0.4, 1.2, 0.5, PEMBE, []], [-1, 3.2, 0.62, 1.1, 0.4, CAM, ['goz']], [1, 3.1, 0.42, 0.86, 0.4, PEMBE, ['kalp']], [-1, 2.25, 0.5, 1.06, 0.3, MOR, ['elmas', 'simsek']], [1, 2.05, 0.24, 0.5, 0.27, SARI, ['kadeh']], [-1, 1.62, 0.68, 1.06, 0.19, PEMBE, ['robot', 'kedi']]]) {
    const w = Math.round((en * F) / z), x0 = Math.round(s < 0 ? KX - F / z : KX + F / z - w), y0 = Math.round(KY - ((b - KAM) * F) / z), y1 = Math.round(KY - ((a - KAM) * F) / z), h = y1 - y0;
    t.kutu(x0 - 1, y0 - 1, w + 2, h + 2, GECE[0]); t.gecis(x0, y0, w, h, [[y0, P[0]], [y1, P[1]]]); t.kutu(x0, y0, w, 1, P[3]); t.kutu(x0, y1 - 1, w, 1, P[3]); t.kutu(x0, y0, 1, h, P[3]); t.kutu(x0 + w - 1, y0, 1, h, P[3]);
    if (L.length) L.forEach((ad, i) => { const k = Math.max(1, Math.floor((w - 4) / SIMGE[ad][0].length)); simge(t, ad, x0 + w / 2, y0 + (h * (i + 0.5)) / L.length, k, i & 1 ? '#ffffff' : P[4]); });
    else for (let j = 4; j < h - 3; j += 5) t.kutu(x0 + 3, y0 + j, w - 6 - ((j * 3) % 5), 2, P[4]);
    for (const j of [0.15, 0.85]) t.kutu(s < 0 ? x0 - 3 : x0 + w, y0 + h * j, 4, 1, METAL[4]);
    hale.push([x0 + w / 2, (y0 + y1) / 2, w * 1.7, h * 0.9, P[3], 0.3]);
  }
  // Kablo demetleri
  for (const [x0, y0, x1, y1, s] of [[88, 104, 560, 92, 40], [96, 122, 545, 118, 34], [180, 150, 470, 138, 22], [214, 166, 440, 160, 14]]) for (let i = 0; i <= 500; i++) { const u = i / 500, x = Math.round(x0 + (x1 - x0) * u), y = Math.round(y0 + (y1 - y0) * u + s * 4 * u * (1 - u)); t.px(x, y, GECE[0]); if (i % 90 === 40) { t.kutu(x, y + 1, 2, 3, METAL[3]); t.px(x, y + 4, PEMBE[3]); } }

  // Uçan araçlar
  const arac = (x, y, k, yon, P) => { const G = ['....cccc....', '..mccccmm...', 'fmmmmmmmmmma', 'fdddddddddda', '..ee....ee..']; t.sprite(x, y, k === 1 ? G : ['..ccc..', 'fmmmmma', '.e...e.'], { c: CAM[2], m: METAL[4], d: METAL[2], f: '#ffffff', a: PEMBE[3], e: P[4] }, yon > 0); const w = k === 1 ? 12 : 7; for (let i = 0; i < 26 * k + 14; i++) { const X = yon > 0 ? x - 1 - i : x + w + i; if (i % 3 !== 2) karis(t, X, y + (k === 1 ? 3 : 1), PEMBE[3], 0.9 - i / 45); } hale.push([yon > 0 ? x + w : x, y + 2, 12, 8, '#ffffff', 0.35]); };
  arac(268, 124, 1, 1, CAM); arac(362, 104, 1, -1, PEMBE); arac(300, 172, 0, 1, CAM); arac(340, 186, 0, -1, CAM); arac(306, 200, 0, 1, PEMBE); arac(214, 96, 1, -1, CAM);

  // ---- Hologram balık (sağ) ----
  const hx = 440, hy = 160;
  for (let y = hy; y < 262; y++) { const u = (y - hy) / (262 - hy), g = 52 * (1 - u) + 9; for (let x = Math.round(hx - g); x <= hx + g; x++) karis(t, x, y, CAM[3], 0.1 + 0.16 * u * (y & 1)); }
  for (let y = 100; y < 226; y++) for (let x = 350; x < 540; x++) { const q = Math.hypot((x - hx - 6) / 84, (y - hy) / 58); if (q < 1) karis(t, x, y, GECE[1], 0.75 * Math.min(1, (1 - q) * 2)); }
  const govde = new Map(), koy = (x, y, v, P, o) => { x = Math.round(x); y = Math.round(y); const a = govde.get(x + ',' + y); if (!a || a[1] <= o) govde.set(x + ',' + y, [v, o, P]); };
  const om = (u) => [hx - 46 + 92 * u, hy + 15 * Math.sin(u * 4.6 + 0.5) - 2]; // omurga: baş solda
  for (let k = 0; k <= 500; k++) { const u = k / 500, [x, y] = om(u), [x2, y2] = om(u + 0.01), l = Math.hypot(x2 - x, y2 - y), nx = -(y2 - y) / l, ny = (x2 - x) / l, g = 17 * Math.sin(Math.min(1, u * 3.4 + 0.16) * 1.57) * (1 - u) ** 0.72 + 2; for (let q = -g; q <= g; q += 0.4) { const e = q / g, pul = Math.sin(u * 95 + (Math.floor(q / 3) & 1) * 3.1) > 0.45 && Math.abs(e) < 0.8 && u > 0.2; koy(x + nx * q, y + ny * q, 0.44 + (Math.abs(e) > 0.86 ? 0.5 : 0) + (pul ? 0.2 : 0) - e * 0.12, n(u * 9, e * 1.3 + 4) > 0.55 && u > 0.12 ? PEMBE : CAM, 2); } }
  const yuzgec = (bx, by, a0, a1, R, P) => { for (let a = 0; a <= 1; a += 0.006) { const w = a0 + (a1 - a0) * a, RR = R * (0.72 + 0.28 * Math.sin(a * 9)); for (let q = 0; q < RR; q += 0.5) koy(bx + Math.cos(w + q * 0.012) * q, by + Math.sin(w + q * 0.012) * q, q > RR - 1.4 ? 0.95 : 0.28 + 0.34 * (Math.sin(a * 44) > 0.2 ? 1 : 0), P, 1); } };
  { const [x, y] = om(0.97); yuzgec(x, y, -0.95, -0.12, 38, PEMBE); yuzgec(x, y, 0.1, 0.95, 34, PEMBE); }
  { const [x, y] = om(0.42); yuzgec(x, y - 9, -2.0, -0.7, 21, CAM); } { const [x, y] = om(0.3); yuzgec(x, y + 10, 0.5, 1.5, 27, PEMBE); } { const [x, y] = om(0.62); yuzgec(x, y + 6, 0.5, 1.3, 17, CAM); }
  for (const [k, [v, , P]] of govde) { const [x, y] = k.split(',').map(Number), sat = y % 3 === 0 ? 0.62 : 0.95; karis(t, x + (y % 23 === 5 ? 3 : 0), y, ton(x, y, v, P), sat); }
  { const [x, y] = om(0.07); t.daire(Math.round(x + 2), Math.round(y - 5), 3, '#ffffff'); t.daire(Math.round(x + 2), Math.round(y - 5), 1, GECE[0]); for (const s of [0, 1]) for (let i = 0; i < 13; i++) t.px(x - 4 - i * 0.6, y + 5 + s * 3 + Math.sin(i / 3) * 2 + i * 0.7, CAM[4]); for (let i = -7; i <= 7; i++) t.px(om(0.2)[0] + 3 - (i * i) / 14, om(0.2)[1] + i * 1.4, '#ffffff'); }
  for (let i = 0; i < 40; i++) { const a = r() * 6.28, q = 40 + r() * 26; t.px(hx + Math.cos(a) * q * 1.1, hy + Math.sin(a) * q * 0.8, r() < 0.5 ? CAM[4] : PEMBE[4]); }
  hale.push([hx, hy, 90, 66, CAM[4], 0.2]);

  // ---- Kaldırımlar, yol, yansıma ----
  const taban = (x) => KY + KAM * Math.abs(x - KX);
  for (let x = 0; x < W; x++) for (let y = Math.ceil(taban(x)); y < H; y++) {
    const zz = (KAM * F) / (y - KY + 0.01), wx = ((x - KX) * zz) / F, kal = Math.abs(wx) > 0.74;
    let v = kal ? 0.42 - (y - 270) / 300 : 0.2; v += (n(x / 5, y / 2.5) - 0.5) * 0.14; let c = ton(x, y, kis(v, 0.03, 1), GECE);
    if (Math.abs(Math.abs(wx) - 0.74) < 0.012) c = METAL[4]; if (kal && (((zz * 9) % 1) < 0.05)) c = GECE[0];
    if (Math.abs(wx) < 0.014 && (zz * 3) % 1 < 0.5) c = SARI[2];
    t.px(x, y, c);
    // ıslak yüzey: cephelerin aynası
    const dal = Math.round((n(x / 14, y / 2.2) - 0.5) * 7), Y = Math.round(2 * taban(x) - y), e = t.al(x + dal, Y); if (e && Y > 0) karis(t, x, y, e, kis((kal ? 0.3 : 0.62) - (y - 285) / 200, 0.05, 0.62));
  }

  // ---- Erişte tezgâhı (sol) ----
  const ex = 106, ew = 118, eb = 290;
  t.kutu(ex, 212, ew, eb - 212, GECE[1]); t.gecis(ex + 4, 222, ew - 8, 38, [[222, SARI[1]], [240, SARI[2]], [260, SARI[1]]]);
  for (const y of [234, 246]) { t.kutu(ex + 6, y, ew - 12, 2, SARI[0]); for (let i = 9; i < ew - 14; i += 5) { const q = karma(i, y, 1); if (q < 0.18) continue; const h = 4 + Math.floor(q * 5), c = [CAM[2], PEMBE[2], EK[2], MOR[2], '#c0392b', METAL[5]][Math.floor(karma(i, y, 2) * 6)]; t.kutu(ex + i, y - h, 3, h, c); t.px(ex + i, y - h + 1, '#ffffff'); t.px(ex + i + 1, y - h - 1, SARI[0]); } }
  // Aşçı robot
  t.kutu(158, 236, 16, 24, METAL[3]); t.kutu(158, 236, 3, 24, METAL[5]); t.kutu(162, 243, 9, 17, '#dcdcf0'); t.kutu(162, 243, 9, 1, PEMBE[3]); t.kutu(159, 224, 14, 11, METAL[4]); t.kutu(159, 224, 14, 1, METAL[6]); t.kutu(161, 227, 10, 4, GECE[0]); t.kutu(162, 228, 2, 2, CAM[4]); t.kutu(168, 228, 2, 2, CAM[4]); t.kutu(165, 217, 2, 7, METAL[5]); t.kutu(164, 216, 4, 2, PEMBE[3]); t.cizgi(174, 240, 184, 248, METAL[5]); t.cizgi(174, 241, 184, 249, METAL[3]); t.cizgi(184, 248, 190, 238, METAL[6]); t.cizgi(158, 240, 149, 250, METAL[5]);
  // Kazanlar
  for (const [x, w] of [[182, 22], [128, 18]]) { t.kutu(x, 248, w, 12, METAL[4]); t.kutu(x, 248, 3, 12, METAL[6]); t.kutu(x + w - 4, 248, 4, 12, METAL[2]); t.kutu(x - 1, 247, w + 2, 1, METAL[6]); t.kutu(x - 3, 251, 3, 2, METAL[5]); t.kutu(x + w, 251, 3, 2, METAL[5]); }
  // Tezgâh
  t.kutu(ex - 4, 260, ew + 8, 3, METAL[5]); t.kutu(ex - 4, 260, ew + 8, 1, METAL[6]); t.kutu(ex - 4, 263, ew + 8, 1, GECE[0]);
  for (let i = 0; i < ew; i++) for (let y = 264; y < eb; y++) t.px(ex + i, y, i % 12 === 0 ? GECE[0] : y === 268 || y === 284 ? PEMBE[3] : ton(ex + i, y, 0.5 - (y - 264) / 60, [GECE[1], '#3d0a2c', '#7a1048']));
  simge(t, 'kase', 165, 276, 1, SARI[4]);
  for (const x of [116, 140, 206]) { t.kutu(x, 257, 9, 1, '#ffffff'); t.kutu(x + 1, 258, 7, 2, PEMBE[3]); t.kutu(x + 2, 255, 5, 2, SARI[3]); t.cizgi(x + 6, 256, x + 10, 251, SARI[1]); }
  // Müşteri: şapkalı, yağmurluklu, sırtı dönük
  for (const x of [120, 146, 190, 212]) { t.kutu(x - 5, 274, 11, 3, PEMBE[2]); t.kutu(x - 5, 274, 11, 1, PEMBE[4]); t.kutu(x, 277, 2, 14, METAL[4]); t.kutu(x - 4, 291, 10, 1, METAL[3]); }
  cokgen(t, [[136, 275], [156, 275], [152, 252], [140, 252]], (x) => (x < 140 ? CAM[1] : x > 151 ? GECE[2] : METAL[1])); t.kutu(137, 275, 6, 11, METAL[1]); t.kutu(149, 275, 6, 11, METAL[1]); t.kutu(142, 244, 8, 8, GECE[1]); cokgen(t, [[134, 247], [158, 247], [147, 239], [145, 239]], (x, y) => (y > 245 ? CAM[0] : (x + y) % 4 ? CAM[1] : CAM[2])); t.cizgi(138, 256, 137, 274, CAM[3]);
  // Tente, fenerler, tepe tabelası
  for (let i = -7; i < ew + 7; i++) for (let j = 0; j < 14; j++) { if (i < -j * 0.5 || i > ew + j * 0.5) continue; const s = Math.floor((i + 7) / 11) & 1; t.px(ex + i, 209 + j, j > 11 ? (((i + 7) % 11) > 1 && ((i + 7) % 11) < 9 ? (s ? PEMBE[2] : METAL[5]) : null) || GECE[0] : j === 0 ? '#ffffff' : ton(ex + i, 209 + j, 0.85 - j / 26, s ? PEMBE.slice(1, 5) : METAL.slice(3))); }
  for (const x of [112, 134, 196, 218]) { t.kutu(x, 222, 1, 3, GECE[0]); t.daire(x, 229, 5, (i, j) => (Math.abs(j) > 4 ? GECE[0] : ton(x + i, j + 30, 0.95 - Math.hypot(i, j) / 9, ['#7a1048', '#c0392b', '#d98a2b', '#ffc24a', '#ffe9a8']))); t.kutu(x - 1, 235, 3, 1, SARI[2]); t.kutu(x, 236, 1, 3, PEMBE[3]); hale.push([x, 229, 20, 18, '#ff9a4a', 0.4]); }
  t.kutu(136, 206, 2, 4, METAL[4]); t.kutu(192, 206, 2, 4, METAL[4]); t.kutu(128, 172, 74, 34, GECE[0]); t.kutu(130, 174, 70, 30, PEMBE[0]); for (const [x, y, w, h] of [[129, 173, 72, 1], [129, 204, 72, 1], [129, 173, 1, 32], [200, 173, 1, 32]]) t.kutu(x, y, w, h, PEMBE[3]);
  simge(t, 'kase', 165, 189, 2, CAM[4]); for (const x of [138, 190]) for (let k = 0; k < 3; k++) cokgen(t, [[x - 3, 180 + k * 7], [x + 3, 180 + k * 7], [x, 184 + k * 7]], PEMBE[4]); hale.push([165, 189, 66, 40, PEMBE[3], 0.4]); hale.push([165, 245, 70, 36, '#ff9a4a', 0.35]);
  for (const [bx, by] of [[193, 246], [137, 246]]) for (let k = 0; k < 26; k++) { const x = bx + Math.sin(k / 3.4) * (2 + k / 7), g = 1 + k / 7; for (let i = -g; i <= g; i++) if (bayer(Math.round(x + i), by - k) < 0.6 - k / 60) karis(t, Math.round(x + i), by - k, '#dcdcf0', 0.5); }

  // ---- Otomatlar + uçan motosiklet (sağ) ----
  for (const [x, P, Q] of [[478, CAM, PEMBE], [508, PEMBE, CAM]]) {
    t.kutu(x, 232, 27, 58, METAL[1]); t.kutu(x, 232, 27, 1, P[4]); t.kutu(x, 232, 2, 58, P[2]); t.kutu(x + 25, 232, 2, 58, METAL[0]); t.kutu(x + 3, 235, 21, 7, P[1]); t.kutu(x + 5, 237, 17, 1, P[4]); t.kutu(x + 5, 239, 11, 1, P[3]);
    t.kutu(x + 3, 244, 15, 30, P[0]); for (let j = 0; j < 4; j++) { for (let i = 0; i < 4; i++) { const c = [P[4], Q[3], SARI[3], EK[2], MOR[3]][Math.floor(karma(i, j, x) * 5)]; t.kutu(x + 4 + i * 4 - (i > 2 ? 1 : 0), 245 + j * 7, 2, 5, c); t.px(x + 4 + i * 4 - (i > 2 ? 1 : 0), 245 + j * 7, '#ffffff'); } t.kutu(x + 3, 250 + j * 7, 15, 1, P[2]); }
    t.kutu(x + 20, 246, 4, 6, SARI[3]); for (let j = 0; j < 3; j++) { t.px(x + 20, 255 + j * 3, METAL[6]); t.px(x + 23, 255 + j * 3, METAL[6]); } t.kutu(x + 4, 277, 14, 6, GECE[0]); t.kutu(x + 4, 277, 14, 1, METAL[5]); hale.push([x + 12, 258, 28, 40, P[3], 0.35]);
  }
  t.kutu(425, 262, 30, 3, METAL[4]); t.kutu(425, 262, 30, 1, CAM[4]); cokgen(t, [[422, 265], [458, 265], [462, 276], [418, 276]], (x) => (x < 430 ? METAL[4] : METAL[2])); t.kutu(420, 270, 40, 1, CAM[3]); hale.push([440, 260, 34, 18, CAM[4], 0.6]);
  { const x = 356, y = 262; // motosiklet
    for (const q of [x + 10, x + 48]) { t.daire(q, y + 16, 9, (i, j) => { const R = Math.hypot(i, j); return R > 8 ? METAL[1] : R > 6.6 ? CAM[4] : R > 5 ? METAL[1] : R < 2 ? METAL[6] : (i + j) % 3 === 0 ? METAL[3] : GECE[1]; }); hale.push([q, y + 17, 16, 14, CAM[4], 0.4]); }
    tup(t, x + 10, y + 16, x + 19, y - 2, 1.4, 1.4, METAL); tup(t, x + 48, y + 16, x + 32, y + 13, 1.6, 2, METAL); // çatal, arka kol
    cokgen(t, [[x + 21, y + 9], [x + 36, y + 8], [x + 38, y + 18], [x + 24, y + 19]], (p, q) => ((p + q) % 5 === 0 ? METAL[5] : p < x + 26 ? METAL[4] : METAL[2])); t.kutu(x + 27, y + 12, 6, 3, CAM[3]);
    cokgen(t, [[x + 9, y + 5], [x + 17, y - 3], [x + 23, y - 2], [x + 25, y + 6], [x + 19, y + 13]], (p, q) => (q < y + 1 ? PEMBE[5] : q < y + 5 ? PEMBE[4] : PEMBE[3])); // ön kaporta
    cokgen(t, [[x + 21, y - 1], [x + 34, y + 1], [x + 37, y + 6], [x + 23, y + 9]], (p, q) => (q < y + 2 ? PEMBE[4] : q < y + 6 ? PEMBE[3] : PEMBE[2])); // depo
    cokgen(t, [[x + 34, y + 4], [x + 46, y + 2], [x + 60, y - 3], [x + 56, y + 4], [x + 42, y + 9]], (p, q) => (p < x + 49 && q < y + 5 ? METAL[2] : q < y + 1 ? PEMBE[4] : PEMBE[2])); // sele + kuyruk
    t.kutu(x + 16, y - 7, 8, 2, METAL[5]); t.kutu(x + 15, y - 7, 2, 2, METAL[6]); t.cizgi(x + 12, y - 3, x + 17, y - 9, CAM[4]); t.kutu(x + 9, y + 2, 4, 3, '#ffffff'); t.kutu(x + 57, y - 2, 4, 2, PEMBE[3]); t.kutu(x + 38, y + 17, 14, 2, METAL[5]); t.cizgi(x + 30, y + 19, x + 34, y + 26, METAL[4]);
    hale.push([x + 8, y + 3, 24, 14, '#ffffff', 0.35], [x + 60, y - 1, 14, 8, PEMBE[3], 0.5]); }
  // Sokak yayaları (şemsiyeli siluetler)
  for (const [x, y, k, P] of [[286, 266, 1, CAM], [352, 257, 0, PEMBE], [304, 256, 0, SARI], [262, 274, 1, PEMBE]]) { const h = k ? 20 : 11, g = k ? 8 : 4; t.kutu(x - g / 4, y - h * 0.65, Math.max(2, g / 2), h * 0.65, GECE[0]); t.kutu(x - 1, y - h * 0.82, 2, 3, GECE[0]); for (let i = -g; i <= g; i++) { const a = Math.round(Math.sqrt(1 - (i / (g + 0.5)) ** 2) * g * 0.6); t.kutu(x + i, y - h - a + (k ? 1 : 0), 1, a + 1, i < 0 ? P[3] : P[2]); } t.kutu(x, y - h, 1, h * 0.4, METAL[4]); for (let j = 1; j < h * 0.6; j++) karis(t, x + ((j * 3) % 3) - 1, y + j, P[2], 0.5); }

  for (const h of hale) isik(t, ...h);
  isik(t, KX, 236, 80, 60, PUS[4], 0.35);
  // Ön zemin kararır (figür ve yazı alanı)
  for (let y = 291; y < H; y++) for (let x = 0; x < W; x++) karis(t, x, y, GECE[0], kis(0.3 + (y - 291) / 85, 0, 0.8));
  t.kutu(0, 290, W, 1, METAL[3]);
  // Yağmur
  for (let i = 0; i < 520; i++) { const x = r() * W, y = r() * 290, l = 3 + r() * 7, a = 0.14 + r() * 0.22; for (let j = 0; j < l; j++) karis(t, Math.round(x - j * 0.25), Math.round(y + j), '#b8c8ff', a); }
  for (let i = 0; i < 60; i++) { const x = Math.round(90 + r() * 460), y = Math.round(278 + r() * 30); karis(t, x - 1, y, CAM[5], 0.5); karis(t, x + 1, y, CAM[5], 0.5); karis(t, x, y - 1, CAM[5], 0.35); }
  indir(t, [...GECE, ...PUS, ...PEMBE, ...CAM, ...MOR, ...SARI, ...METAL, ...EK], 16);
  return t;
}
module.exports = { sahne, zemin: '#0a0816', perde: '16, 14, 32', yol: ['#ff2a85', '#33205f', '#110d24'] };
