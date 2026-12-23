'use strict';
// Wukong sahnesi: bulut denizinin üstünde yaşayan dağ. Solda sütun kayaya kurulu altın çatılı tapınak, sağda dev şeftali ağacı, çan köşkü ve şelale.
const { Tuval, rng, BAYER } = require('../canvas');
const W = 640, H = 360;

// ---- Renk, gürültü ve ışık yardımcıları ----
const ayir = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const birles = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const kar = (a, b, u) => { const p = ayir(a), q = ayir(b); return birles(p.map((v, i) => v + (q[i] - v) * u)); };
const esik = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
const mod = (a, n) => ((a % n) + n) % n;
// 0..1 değeri renk rampasına çevirir; yalnız iki ton arasındaki dar bölge taranır
function ton(rampa, v, x, y) {
  x = Math.round(x); y = Math.round(y);
  const k = Math.max(0, Math.min(0.999, v)) * (rampa.length - 1), n = Math.floor(k), f = (k - n - 0.5) * 1.9 + 0.5;
  return rampa[n + (f > esik(x, y) ? 1 : 0)];
}
function ozet(x, y) { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
function gur(x, y) {
  const X = Math.floor(x), Y = Math.floor(y), a = x - X, b = y - Y, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  return (ozet(X, Y) * (1 - u) + ozet(X + 1, Y) * u) * (1 - v) + (ozet(X, Y + 1) * (1 - u) + ozet(X + 1, Y + 1) * u) * v;
}
const fbm = (x, y) => gur(x, y) * 0.55 + gur(x * 2.1 + 9, y * 2.1 + 4) * 0.3 + gur(x * 4.3 + 31, y * 4.3 + 17) * 0.15;
// Var olan pikselleri bir renge doğru taramalı karıştırır
function karis(t, x, y, renk, guc) {
  x = Math.round(x); y = Math.round(y);
  const c = t.al(x, y); if (!c || guc <= 0) return;
  const v = guc * 6, k = Math.min(6, Math.floor(v) + (v % 1 > esik(x, y) ? 1 : 0));
  if (k > 0) t.px(x, y, kar(c, renk, k / 6));
}
function isit(t, cx, cy, rx, ry, renk, guc) {
  for (let y = Math.round(cy - ry); y <= cy + ry; y++) for (let x = Math.round(cx - rx); x <= cx + rx; x++) {
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry); if (d < 1) karis(t, x, y, renk, guc * (1 - d));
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
// Kalınlığı değişen, yandan ışık alan kıvrımlı gövde (dal, kök, halat)
function dal(t, n, k0, k1, p) {
  for (let s = 0; s < n.length - 1; s++) {
    const [x0, y0] = n[s], [x1, y1] = n[s + 1], L = Math.hypot(x1 - x0, y1 - y0);
    for (let q = 0; q <= L; q += 0.5) {
      const u = (s + q / L) / (n.length - 1), g = k0 + (k1 - k0) * u, x = x0 + (x1 - x0) * (q / L), y = y0 + (y1 - y0) * (q / L), nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
      for (let w = -g / 2; w <= g / 2; w += 0.5) {
        const X = Math.round(x + nx * w), Y = Math.round(y + ny * w);
        t.px(X, Y, ton(p, 0.45 + (w / g) * (nx * 1.1 - ny * 0.7) + (gur(X * 0.5 + Y * 0.2, Y * 0.18) - 0.5) * 0.5, X, Y));
      }
    }
  }
}

const GOK = ['#130503', '#210805', '#380d08', '#58150c', '#7e2010', '#a93518', '#cf5a22', '#e98a35', '#f5b652'];
const KAYA = ['#160606', '#2a0c0a', '#46150f', '#692417', '#924022', '#bd6a30', '#e0a04c'];
const KIREMIT = ['#3a1206', '#7a3208', '#b8620f', '#e59a24', '#ffc53d', '#ffe89a'];
const AL = ['#2c0705', '#5a100b', '#94200f', '#c9371f', '#ee6a3a'];
const ISIK = ['#c9651c', '#f0992c', '#ffc95c', '#fff0b4'];
const YESIM = ['#0f1c18', '#1b352b', '#2f5a45', '#4f8560', '#8fb878'];
const TAS = ['#2a1210', '#54281f', '#865036', '#bb8558', '#e6bf88'];

// Geleneksel kıvrım bulutu yumağı: altın kenar, içe dönen sarmal
function yumak(t, x, y, r, yon, p, cizgi, ic, alt) {
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const d = Math.hypot(i, j); if (d > r + 0.3 || (alt !== undefined && y + j > alt)) continue;
    const faz = mod((d / r) * 2.1 - (yon * Math.atan2(j, i)) / 6.2832 + 0.35, 1), v = 0.62 - (j / r) * 0.34 + (i / r) * 0.1;
    t.px(x + i, y + j, d > r - 1.1 ? cizgi : d < r - 2.6 && faz * r < 2.6 && d > 1 ? ic : ton(p, v - (d > r - 3 ? -0.12 : 0), x + i, y + j));
  }
}
// Yumak kümesi + iki yana süzülen kuyruk
function bulut(t, x, y, w, r0, p, cizgi, ic, r) {
  for (const [dy, f] of [[0, 1], [3, 0.72], [6, 0.5]]) {
    const L = Math.round((w / 2) * f * 1.35), ka = Math.round(w * 0.12 * (dy - 3) / 3);
    for (let i = -L; i <= L; i++) { t.px(x + i + ka, y + dy - 1, cizgi); t.px(x + i + ka, y + dy, p[2]); t.px(x + i + ka, y + dy + 1, p[1]); if (Math.abs(i) < L - 2) t.px(x + i + ka, y + dy + 2, cizgi); }
    t.px(x - L - 1 + ka, y + dy, cizgi); t.px(x + L + 1 + ka, y + dy, cizgi); t.px(x - L - 1 + ka, y + dy + 1, cizgi); t.px(x + L + 1 + ka, y + dy + 1, cizgi);
  }
  const n = Math.max(3, Math.round(w / (r0 * 1.25))), sira = [];
  for (let k = 0; k < n; k++) { const u = n === 1 ? 0 : (k / (n - 1)) * 2 - 1; sira.push([u, Math.round(r0 * (1 - 0.55 * Math.abs(u) + (r() - 0.5) * 0.24))]); }
  sira.sort((a, b) => b[1] - a[1]);
  for (const [u, q] of sira) yumak(t, Math.round(x + (u * w) / 2), y - Math.round(q * 0.55), q, u < 0 ? 1 : -1, p, cizgi, ic, y);
}

// Dikey yarıklı sütun dağ; ışık sağ üstten
function sutun(t, x, ust, yarim, taban, p, sis, tohum) {
  for (let y = ust; y <= taban; y++) {
    const u = (y - ust) / (taban - ust), g = yarim * (0.72 + 0.36 * Math.min(1, u * 1.6)) * (y - ust < 7 ? 0.55 + (y - ust) * 0.064 : 1);
    const sol = -g + (gur(tohum, y / 6) - 0.5) * yarim * 0.4 + (gur(tohum + 9, y / 2.2) - 0.5) * 4, sag = g + (gur(tohum + 5, y / 7) - 0.5) * yarim * 0.4 + (gur(tohum + 3, y / 2) - 0.5) * 4;
    for (let i = Math.round(sol); i <= sag; i++) {
      const yer = (i - sol) / (sag - sol), yarik = gur((x + i) / 5 + tohum + gur(y / 14, tohum) * 2, y / 34), ince = gur((x + i) / 1.9 + tohum, y / 13), raf = gur((x + i) / 11, y / 3.4 + tohum);
      let v = 0.2 + yer * 0.4 + (yarik - 0.5) * 0.75 + (ince - 0.5) * 0.36 + (raf > 0.74 ? 0.18 : raf < 0.2 ? -0.16 : 0) - u * 0.12;
      if (i >= sag - 1.5) v += 0.22;
      t.px(x + i, y, ton(p, v, x + i, y));
      if (sis) karis(t, x + i, y, sis, Math.max(0, u - 0.35) * 1.25);
    }
  }
}
function calilik(t, x, y, g, r) { for (let q = 0; q < g * 5; q++) { const a = r() * 6.283, d = Math.sqrt(r()), i = Math.cos(a) * d * g, j = Math.sin(a) * d * g * 0.55; t.px(x + i, y + j, ton(YESIM, 0.5 + (i / g) * 0.2 - (j / g) * 0.8 + (r() - 0.5) * 0.3, x + i, y + j)); } }

// Uçları göğe kıvrılan sırlı çatı; y: orta saçak
function cati(t, x, y, yari, h, tepe, kalk) {
  for (let j = 0; j <= h; j++) {
    const u = j / h, g = tepe + (yari - tepe) * u ** 1.7;
    for (let i = -Math.round(g); i <= g; i++) {
      const s = Math.abs(i) / g, Y = Math.round(y - h + j - kalk * s ** 4 * u * u), v = 0.42 + (i / g) * 0.14 + (1 - u) * 0.2 + (mod((i / g) * yari, 4) < 1.2 ? 0.26 : mod((i / g) * yari, 4) > 3 ? -0.26 : 0);
      t.px(x + i, Y, ton(KIREMIT, v, x + i, Y)); t.px(x + i, Y + 1, ton(KIREMIT, v - 0.1, x + i, Y + 1));
    }
  }
  for (let i = -yari - 2; i <= yari + 2; i++) {
    const Y = Math.round(y + 1 - kalk * (Math.abs(i) / yari) ** 4); t.px(x + i, Y, KIREMIT[5]); t.px(x + i, Y + 1, mod(i, 3) ? KIREMIT[3] : KIREMIT[1]); t.px(x + i, Y + 2, AL[0]); if (mod(i, 4) === 0 && Math.abs(i) < yari - 4) t.px(x + i, Y + 3, KIREMIT[3]);
  }
  for (const s of [-1, 1]) { // kıvrık köşe ucu, çan
    t.px(x + s * (yari + 3), y - kalk - 1, KIREMIT[5]); t.px(x + s * (yari + 4), y - kalk - 2, KIREMIT[4]); t.px(x + s * (yari + 4), y - kalk - 3, KIREMIT[5]); t.px(x + s * (yari + 3), y - kalk - 4, KIREMIT[4]);
    t.kutu(x + s * yari, y - kalk + 5, 1, 2, KIREMIT[2]); t.kutu(x + s * yari - 1, y - kalk + 7, 3, 2, KIREMIT[4]);
    const m = x + s * (tepe + 1); t.kutu(m - 1, y - h - 5, 3, 5, KIREMIT[3]); t.px(m + s, y - h - 6, KIREMIT[5]); t.px(m + s * 2, y - h - 7, KIREMIT[4]); t.px(m + s, y - h - 5, KIREMIT[5]);
  }
  t.kutu(x - tepe - 1, y - h - 2, tepe * 2 + 3, 3, KIREMIT[2]); t.kutu(x - tepe - 1, y - h - 3, tepe * 2 + 3, 1, KIREMIT[5]);
}
function fener(t, x, y) { t.kutu(x, y - 3, 1, 3, KIREMIT[2]); for (let j = 0; j < 7; j++) { const g = [1, 2, 3, 3, 3, 2, 1][j]; for (let i = -g; i <= g; i++) t.px(x + i, y + j, j === 0 || j === 6 ? KIREMIT[4] : Math.abs(i) === 1 ? '#ff8a4a' : i === 0 ? '#ffd98a' : '#dd3d22'); } t.kutu(x, y + 7, 1, 4, KIREMIT[4]); }
function kafes(t, x, y, w, h) { // ışıklı oyma kapı
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + i, y + j, ton(ISIK, 1 - Math.hypot((i - w / 2) / w, (j - h * 0.55) / h) * 1.1, x + i, y + j));
  for (let j = 0; j < h * 0.62; j++) for (let i = 0; i < w; i++) if ((i + j) % 4 === 0 || mod(i - j, 4) === 0) t.px(x + i, y + j, AL[2]);
  t.kutu(x, y + Math.round(h * 0.62), w, h - Math.round(h * 0.62), AL[3]); t.kutu(x + 2, y + Math.round(h * 0.62) + 2, w - 4, 1, KIREMIT[4]); t.kutu(x, y, 1, h, AL[1]); t.kutu(x + w - 1, y, 1, h, AL[1]); t.kutu(x, y, w, 1, KIREMIT[4]);
}
function sutunlar(t, x, y, liste, h) { for (const i of liste) { for (let q = 0; q < 4; q++) t.kutu(x + i - 2 + q, y - h, 1, h, AL[[1, 2, 4, 3][q]]); t.kutu(x + i - 3, y - 2, 6, 2, TAS[3]); t.kutu(x + i - 2, y - h, 4, 2, KIREMIT[4]); } }

function tapinak(t, x, y) {
  // taş teras ve korkuluk
  for (let j = 0; j < 13; j++) for (let i = -70; i <= 70; i++) { const b = (j < 6 ? Math.floor((i + 70) / 9) : Math.floor((i + 74) / 9)); t.px(x + i, y + j, j === 0 ? TAS[4] : j === 6 || mod(i + (j < 6 ? 70 : 74), 9) === 0 ? TAS[0] : ton(TAS, 0.42 + i / 420 + (ozet(b, j < 6 ? 1 : 2) - 0.5) * 0.3 - j * 0.015, x + i, y + j)); }
  // alt kat
  t.kutu(x - 50, y - 32, 100, 32, AL[1]);
  for (const [a, w] of [[-46, 18], [-24, 14], [10, 14], [28, 18]]) kafes(t, x + a, y - 26, w, 24);
  kafes(t, x - 8, y - 28, 16, 28); t.kutu(x, y - 28, 1, 28, AL[1]); t.px(x - 2, y - 10, KIREMIT[5]); t.px(x + 2, y - 10, KIREMIT[5]);
  sutunlar(t, x, y, [-48, -26, -9, 9, 26, 48], 32);
  t.kutu(x - 52, y - 34, 104, 5, YESIM[2]); for (let i = -52; i < 52; i += 6) { t.kutu(x + i, y - 34, 3, 2, KIREMIT[4]); t.kutu(x + i + 3, y - 32, 3, 2, AL[4]); } t.kutu(x - 52, y - 29, 104, 1, KIREMIT[3]);
  cati(t, x, y - 37, 74, 15, 42, 9);
  // orta kat + tabela (yazısız, sarmal desenli)
  t.kutu(x - 34, y - 72, 68, 18, AL[1]); for (const a of [-31, -17, 9, 23]) kafes(t, x + a, y - 69, 9, 14); sutunlar(t, x, y - 54, [-33, -20, 20, 33], 18);
  t.kutu(x - 36, y - 74, 72, 4, YESIM[2]); for (let i = -36; i < 36; i += 6) t.kutu(x + i, y - 74, 3, 2, KIREMIT[4]);
  t.kutu(x - 8, y - 70, 16, 13, KIREMIT[4]); t.kutu(x - 7, y - 69, 14, 11, '#1b2f3a'); yumak(t, x, y - 64, 4, 1, ['#1b2f3a', '#1b2f3a'], KIREMIT[4], KIREMIT[4]);
  cati(t, x, y - 76, 52, 14, 24, 8);
  // tepe kulesi
  t.kutu(x - 15, y - 105, 30, 13, AL[1]); for (const a of [-12, -4, 4]) kafes(t, x + a, y - 103, 8, 11); cati(t, x, y - 107, 28, 16, 4, 7);
  t.kutu(x, y - 138, 1, 14, KIREMIT[4]); t.daire(x, y - 131, 2, KIREMIT[5]); t.daire(x, y - 137, 1, KIREMIT[4]);
  for (const i of [-58, 58]) fener(t, x + i, y - 36 + 6); for (const i of [-17, 17]) fener(t, x + i, y - 27);
  // korkuluk (ön)
  for (let i = -70; i <= 70; i++) { if (Math.abs(i) < 13) continue; t.px(x + i, y - 8, TAS[4]); t.px(x + i, y - 7, TAS[2]); t.px(x + i, y - 3, TAS[3]); if (mod(i, 8) === 0) { t.kutu(x + i, y - 10, 2, 10, TAS[3]); t.px(x + i + 1, y - 10, TAS[4]); t.kutu(x + i, y - 11, 2, 1, KIREMIT[4]); } }
}
function merdiven(t, n) { for (let s = 0; s < n.length - 1; s++) { const [x0, y0] = n[s], [x1, y1] = n[s + 1], L = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let q = 0; q <= L; q++) { const x = Math.round(x0 + ((x1 - x0) * q) / L), y = Math.round((y0 + ((y1 - y0) * q) / L) / 2) * 2; t.kutu(x, y, 7, 1, TAS[4]); t.kutu(x, y + 1, 7, 1, TAS[2]); t.kutu(x, y + 2, 7, 2, TAS[0]); } } }

function seftali(t, x, y, g) {
  for (let j = -g; j <= g; j++) for (let i = -g; i <= g; i++) { const d = Math.hypot(i * 1.02, j < 0 ? j : j * (0.86 + Math.abs(i) * 0.03)); if (d > g + 0.2) continue; const iz = i === Math.round(-1 + (j * j) / (g * 5)); t.px(x + i, y + j, iz ? '#d6533c' : ton(['#b8372c', '#e8674a', '#ff9a6c', '#ffc890', '#fff0c4'], 0.45 + (i / g) * 0.3 - (j / g) * 0.36, x + i, y + j)); }
  t.px(x, y + g + 1, '#ff9a6c'); t.cizgi(x, y - g, x + 1, y - g - 3, '#46150f'); for (let q = 1; q < g + 1; q++) { t.px(x + q, y - g - 1 + Math.round(q * 0.4), YESIM[4]); t.px(x + q, y - g + Math.round(q * 0.4), YESIM[2]); }
}
function yaprak(t, cx, cy, rx, ry, r) {
  const n = Math.round(rx * ry * 0.85);
  for (let q = 0; q < n; q++) {
    const a = r() * 6.283, d = Math.sqrt(q / n), i = Math.cos(a) * d * rx, j = Math.sin(a) * d * ry; if (d > 0.88 && r() < 0.4) continue;
    const v = 0.42 + (i / rx) * 0.24 - (j / ry) * 0.42 + (r() - 0.5) * 0.3, s = r() < 0.5 ? 1 : -1, x = Math.round(cx + i), y = Math.round(cy + j), c = r() < 0.06 ? KIREMIT[4] : YESIM[Math.max(0, Math.min(4, Math.floor(v * 5)))];
    t.px(x, y, c); t.px(x + s, y + 1, c); t.px(x + 2 * s, y + 1, YESIM[Math.max(0, Math.min(4, Math.floor(v * 5) - 1))]);
  }
}

function sahne() {
  let t = new Tuval(W, H); const r = rng(88);
  // Alttan, bulut denizinden ışıyan kızıl gök
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(GOK, 0.04 + (y / 285) ** 1.7 * 0.86 + (fbm(x / 90, y / 22) - 0.5) * 0.16, x, y));
  // Gökte dev, soluk sarmallar
  const gp = ['#2c0a06', '#400f08', '#581509', '#74200f'], gp2 = ['#58150c', '#74200f', '#943016', '#b5481e'];
  bulut(t, 346, 120, 104, 22, gp, '#a8481c', '#8a3214', r); bulut(t, 560, 108, 96, 20, gp, '#a8481c', '#8a3214', r); bulut(t, 66, 122, 92, 21, gp, '#a8481c', '#8a3214', r);
  bulut(t, 344, 186, 70, 12, gp2, '#e08a30', '#c96a26', r); bulut(t, 96, 184, 66, 13, gp2, '#e08a30', '#c96a26', r); bulut(t, 596, 176, 80, 15, gp2, '#e08a30', '#c96a26', r);
  // Uzak sütun dağlar
  const uz = ['#6a1c0f', '#7e2611', '#983817', '#b34e1f', '#cc6a2a'], or = ['#3c0f0a', '#561a0e', '#762a13', '#9a4119', '#bd6226', '#dc8c38'];
  for (const [x, u, g] of [[296, 140, 9], [318, 176, 13], [376, 158, 9], [274, 206, 9], [20, 170, 14], [60, 204, 16], [618, 176, 15], [572, 150, 10], [592, 196, 12]]) sutun(t, x, u, g, 300, uz, '#ee9a40', x);
  for (const [x, u, g] of [[340, 206, 11], [386, 214, 13], [86, 226, 13], [596, 232, 18], [8, 236, 18]]) { sutun(t, x, u, g, 300, or, '#ee9a40', x + 3); calilik(t, x, u, g * 0.8, r); }
  for (const [x, y] of [[300, 150], [309, 146], [318, 151], [398, 158], [407, 154]]) t.sprite(x, y, ['#.....#', '.##.##.', '...#...'], { '#': '#2a0c0a' });
  // Ara bulutlar
  const ap = ['#94301a', '#c05426', '#e07f34', '#f3aa50', '#ffd284'];
  bulut(t, 330, 262, 84, 13, ap, '#ffe6a0', '#a83c1a', r); bulut(t, 600, 266, 90, 14, ap, '#ffe6a0', '#a83c1a', r); bulut(t, 40, 262, 90, 14, ap, '#ffe6a0', '#a83c1a', r);
  // Sol: tapınak kayası
  sutun(t, 190, 228, 74, 322, KAYA, null, 41);
  tapinak(t, 190, 222); merdiven(t, [[186, 234], [214, 250], [176, 268], [206, 286]]);
  for (const [x, y, g] of [[124, 238, 9], [250, 240, 8], [146, 254, 7], [236, 262, 8], [132, 272, 8], [262, 232, 6]]) calilik(t, x, y, g, r);
  isit(t, 190, 205, 84, 40, '#ffb04a', 0.3);
  // Sağ: şeftali ağacının uçurumu ve çan köşkü (küme 24 px sola kaydırılmış tuvalde)
  const ana = t; t = Object.create(ana); t.px = (x, y, c) => ana.px(Math.round(x) - 24, y, c); t.al = (x, y) => ana.al(x - 24, y);
  sutun(t, 500, 216, 62, 322, KAYA, null, 77);
  for (let q = 0; q < 34; q++) { const x = 446 + q * 3.3; calilik(t, x, 217 + (gur(q, 3) - 0.5) * 5, 5, r); }
  // Şelale
  for (let y = 222; y < 300; y++) { const g = 4 + (y - 222) * 0.05; for (let i = -g; i <= g; i++) t.px(466 + i + Math.sin(y / 17) * 2, y, ton(['#b5481e', '#f0a552', '#ffd99a', '#fff6dc'], 0.62 + (gur(i * 1.3 + 40, y / 9) - 0.5) * 1.3 - Math.abs(i) / g * 0.2, 466 + i, y)); }
  // Çan köşkü
  const kx = 446, ky = 214; for (let j = 0; j < 6; j++) t.kutu(kx - 24 + j, ky + j, 48 - j, 1, j ? TAS[3 - Math.floor(j / 2)] : TAS[4]);
  t.kutu(kx - 15, ky - 34, 30, 34, '#5a150c'); isit(t, kx, ky - 14, 22, 24, '#ffb04a', 0.7);
  for (let j = 0; j < 19; j++) { const g = Math.round(4 + (j / 18) ** 2 * 3 + (j > 4 ? 1.4 : j * 0.3)); for (let i = -g; i <= g; i++) t.px(kx + i, ky - 27 + j, j === 6 || j === 14 ? KIREMIT[5] : j > 6 && j < 13 && mod(i, 4) === 0 ? KIREMIT[1] : ton(KIREMIT, 0.42 + (i / g) * 0.34, kx + i, ky + j)); } t.kutu(kx - 1, ky - 31, 3, 4, KIREMIT[2]);
  sutunlar(t, kx, ky, [-17, 17], 36); t.kutu(kx - 20, ky - 37, 40, 4, YESIM[2]); for (let i = -20; i < 20; i += 5) t.kutu(kx + i, ky - 37, 2, 2, KIREMIT[4]); cati(t, kx, ky - 40, 32, 18, 3, 8); t.kutu(kx, ky - 70, 1, 9, KIREMIT[4]); t.daire(kx, ky - 66, 2, KIREMIT[5]);
  // Yaşlı şeftali ağacı
  const KB = ['#120505', '#2a0e0b', '#4a1c12', '#75341c', '#a8592c'];
  dal(t, [[514, 222], [510, 204], [518, 188], [512, 170], [520, 152]], 15, 7, KB); dal(t, [[512, 176], [496, 164], [482, 150], [466, 140]], 8, 3, KB); dal(t, [[518, 184], [536, 170], [546, 154]], 8, 3, KB); dal(t, [[518, 156], [508, 142], [500, 128]], 6, 2, KB); dal(t, [[520, 154], [532, 138], [540, 126]], 5, 2, KB);
  for (const [a, b] of [[498, 226], [532, 226], [522, 230]]) dal(t, [[513, 214], [(513 + a) / 2 + 1, 220], [a, b]], 7, 2, KB);
  for (const [x, y, a, b] of [[552, 148, 24, 12], [462, 138, 22, 11], [488, 146, 16, 9], [540, 122, 24, 13], [500, 122, 26, 13], [520, 108, 22, 11], [530, 158, 13, 7]]) yaprak(t, x, y, a, b, r);
  for (const [x, y, g] of [[464, 148, 6], [490, 134, 5], [508, 118, 6], [534, 130, 6], [552, 156, 6], [522, 146, 5], [482, 156, 4], [546, 116, 4]]) seftali(t, x, y, g);
  t = ana;
  // Asma köprü: terastan çan köşküne
  const kop = (x) => 224 + Math.round(Math.sin(((x - 260) / 140) * Math.PI) * 16 - ((x - 260) / 140) * 6);
  for (let x = 260; x <= 400; x++) { const y = kop(x); t.px(x, y, TAS[4]); t.px(x, y + 1, mod(x, 4) ? TAS[2] : TAS[0]); t.px(x, y + 2, TAS[0]); t.px(x, y - 9, KIREMIT[4]); if (mod(x, 8) === 0) t.kutu(x, y - 9, 1, 9, KIREMIT[2]); }
  for (let k = 0; k < 11; k++) { const x = 270 + k * 12, y = kop(x) - 8, c = [AL[3], KIREMIT[4], YESIM[3]][k % 3]; for (let j = 0; j < 5; j++) t.kutu(x - 2 + Math.floor(j / 2), y + j, 5 - j, 1, c); }
  // Ön bulut denizi: koyulaşarak alta iner
  const op = [['#7a2612', '#a5421c', '#cc6a2a', '#e8953e', '#f8c068'], ['#54170c', '#742410', '#98401a', '#bb6226', '#d98a3a'], ['#2c0b07', '#40110a', '#58190c', '#722811', '#8f3f1a']];
  for (let k = 0; k < 3; k++) {
    const y = [288, 300, 314][k], c = ['#ffe2a0', '#e8a048', '#a85a24'][k], ic = ['#8a3216', '#54170c', '#2c0b07'][k], L = [];
    for (let x = -10 + k * 9; x < W + 20; x += 15 + r() * 12) L.push([x, 9 + r() * 9 + Math.abs(Math.sin(x / 71 + k * 2)) * 6]);
    for (let q = 0; q < L.length; q++) L[q].push(r()); L.sort((a, b) => a[2] - b[2]);
    t.kutu(0, y - 1, W, 14, op[k][1]);
    for (const [x, q, s] of L) yumak(t, Math.round(x), Math.round(y - q * 0.3), Math.round(q), s < 0.5 ? 1 : -1, op[k], c, ic, y + 12);
  }
  for (let y = 306; y < H; y++) for (let x = 0; x < W; x++) { const g = Math.min(1, (y - 306) / 12); if (g > esik(x, y)) t.px(x, y, ton(['#130503', '#1c0705', '#280b07', '#3a110a'], 0.95 - (y - 306) / 48 + (fbm(x / 40, y / 5) - 0.5) * 0.5, x, y)); }
  // Kıvılcım ve yapraklar
  for (let k = 0; k < 90; k++) { const x = r() * W, y = 90 + r() * 200; t.px(x, y, k % 3 ? '#ffc53d' : '#ffe89a'); if (k % 4 === 0) t.px(x + 1, y, '#e8804a'); }
  azalt(t, 200); return t;
}

module.exports = { sahne, zemin: '#130503', perde: '32, 10, 6', yol: ['#d99a36', '#7a2c12', '#2a0c08'] };
