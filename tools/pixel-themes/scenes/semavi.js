'use strict';
// Semavi sahnesi: göğün iç içe katları. Ortada mücevher kuşaklı altın hale, solda kubbeli tapınak adası, sağda göksel küre bahçesi; ışık basamakları, gökten dökülen sular, altta bulut katları.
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

const GECE = ['#070b1e', '#0b122c', '#101a3e', '#172452', '#203168', '#2d4180', '#40569a', '#5f78b8'];
const BULUT = ['#0d1534', '#18234f', '#28376f', '#40508f', '#6473ae', '#93a0cf', '#cdcbd8', '#f6e6b8', '#fffbe6'];
const ALTIN = ['#3a2410', '#6e4818', '#a87424', '#d9a33c', '#f4c95d', '#ffe594', '#fffbe0'];
const MERMER = ['#1c2650', '#34427a', '#5767a2', '#8593c4', '#b6bddc', '#e4e0e4', '#fff8e4'];
const KAYA = ['#0c1230', '#161f48', '#253163', '#3a477f', '#5a6399', '#8f86a0', '#dcb878'];
const YESIL = ['#0c2030', '#143a44', '#22585a', '#3f7f6c', '#86ad78', '#e6d484'];
const HX = 320, HY = 158; // halonun merkezi: bütün ışık buradan gelir

// Kabarık bulut katı: öndeki yumak arkadakini örter; tepe kenarı haloya yaklaştıkça altınlaşır
function bulut(t, toplar, p0, p1, alt, sis) {
  toplar.sort((a, b) => a[1] - b[1]);
  for (const [cx, cy, q] of toplar) for (let y = Math.floor(cy - q); y <= alt; y++) for (let x = Math.floor(cx - q); x <= cx + q; x++) {
    const i = (x - cx) / q; if (Math.abs(i) > 1) continue; const ust = cy - q * Math.sqrt(1 - i * i), d = y - ust; if (d < 0 || (y > cy && Math.abs(i) > 0.97)) continue;
    const yak = Math.max(0, 1 - Math.abs(cx - HX) / 300), yan = i * Math.sign(HX - cx), kenar = d < 1.3 && yan > -0.75, v = kenar ? 0.8 + yak * 0.24 + yan * 0.1 : 0.66 + yak * 0.12 + yan * 0.13 - Math.min(1, d / (q * 1.5)) * 0.56;
    t.px(x, y, ton(BULUT, p0 + v * (p1 - p0), x, y)); if (sis) karis(t, x, y, GECE[4], sis);
  }
}
function katman(r, y, boy, x0, x1, sik) { const l = []; for (let x = x0; x < x1; x += sik * (0.6 + r() * 0.7)) { const q = boy * (0.55 + r() * 0.65) * (0.75 + 0.35 * Math.sin(x / 58 + y)); l.push([x, y + r() * 5, q, r() * 6]); if (r() < 0.6) l.push([x + q * 0.7, y - q * 0.55, q * 0.55, 3 + r() * 4]); } return l; }

function halka(t, r, kal, fn) { const R = Math.ceil(r + kal); for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const d = Math.hypot(i, j); if (d >= r && d < r + kal) { const c = fn(Math.atan2(j, i), d - r, HX + i, HY + j); if (c) t.px(HX + i, HY + j, c); } } }
function hale(t) {
  isit(t, HX, HY, 190, 170, '#8fa6e8', 0.36); isit(t, HX, HY, 118, 118, '#e0a07c', 0.5);
  // ışın tacı: uzun-kısa sivri kollar
  for (let k = 0; k < 48; k++) { const a = (k * Math.PI) / 24, u = k % 4 === 0 ? 31 : k % 2 === 0 ? 20 : 12; for (let q = 0; q < u; q += 0.5) { const g = (k % 4 === 0 ? 2.6 : 1.5) * (1 - q / u); for (let w = -g; w <= g; w += 0.5) t.px(HX + Math.cos(a) * (68 + q) - Math.sin(a) * w, HY + Math.sin(a) * (68 + q) + Math.cos(a) * w, w < -0.2 ? ALTIN[5] : w > 0.6 ? ALTIN[2] : ALTIN[4]); } if (k % 4 === 0) { const X = Math.round(HX + Math.cos(a) * 102), Y = Math.round(HY + Math.sin(a) * 102); t.daire(X, Y, 1, ALTIN[5]); } }
  // iç gök: merkez yıldızın aydınlattığı lacivert disk
  halka(t, 0, 46, (a, d, x, y) => ton(['#101a3e', '#203168', '#40569a', '#8fb0e0', '#d8e6f0', '#fffbe0'], 1.02 - (d / 46) ** 0.55 * 0.98 + Math.max(0, Math.cos(a * 16)) * 0.1 * (1 - d / 46), x, y));
  // ana kuşak: kabartma bilezik + mücevherler + çentikler
  halka(t, 46, 3, (a, d) => ALTIN[d < 1 ? 2 : d < 2 ? 5 : 3]);
  halka(t, 49, 11, (a, d, x, y) => { const s = mod(a / 0.2618, 1), e = Math.hypot((s - 0.5) * 14, d - 5.5); return e < 2.2 ? (e < 1 ? '#e8f8ff' : '#8fd0ff') : e < 3.4 ? ALTIN[5] : Math.abs(e - 5.4) < 0.7 ? ALTIN[4] : ton(ALTIN, 0.28 + 0.2 * Math.cos(a + 2.2), x, y); });
  halka(t, 60, 3, (a, d, x, y) => ton(ALTIN, (d < 1 ? 0.95 : 0.66) + 0.14 * Math.cos(a + 2.2), x, y)); halka(t, 64, 1.2, () => ALTIN[2]); halka(t, 66.2, 1.4, () => ALTIN[5]);
  // merkez yıldız
  for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8, u = k % 4 === 0 ? 40 : k % 2 === 0 ? 27 : 15; for (let q = 0; q < u; q += 0.5) { const g = (k % 4 === 0 ? 4 : 3) * (1 - q / u) ** 1.4; for (let w = -g; w <= g; w += 0.5) t.px(HX + Math.cos(a) * q - Math.sin(a) * w, HY + Math.sin(a) * q + Math.cos(a) * w, q < u * 0.5 ? '#fffbe0' : w < 0 ? '#ffe594' : '#f4c95d'); } } t.daire(HX, HY, 7, '#fffbe0');
}
// Göğün katları: her küre bir ton açılır; ince altın yörüngeler, gezegenler, burç çizgileri
function gok(t, r) {
  const K = [118, 158, 204, 256, 316];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x - HX, y - HY), k = K.filter((q) => d > q).length, ic = k ? K[k - 1] : 0, dis = K[k] || 420, u = (d - ic) / (dis - ic); t.px(x, y, ton(GECE, 0.6 - k * 0.095 - u * 0.05 + (fbm(x / 60 + k * 7, y / 34) - 0.5) * 0.36, x, y)); }
  for (const [k, q] of K.entries()) for (let a = 0; a < 6.2832; a += 0.4 / q) { const x = HX + Math.cos(a) * q, y = HY + Math.sin(a) * q, c = mod(a / 0.0873, 1); karis(t, x, y, ALTIN[3], 0.62 - k * 0.06); if (c < 0.05) for (let w = 1; w < (mod(a / 0.0873, 6) < 1 ? 6 : 3); w++) karis(t, HX + Math.cos(a) * (q + w), HY + Math.sin(a) * (q + w), ALTIN[3], 0.55); }
  for (let k = 0; k < 420; k++) { const x = r() * W, y = r() * 260, p = r(); t.px(x, y, p < 0.55 ? '#5f78b8' : p < 0.85 ? '#aab3da' : '#fff1b8'); }
  for (const [x, y] of [[118, 112], [236, 96], [402, 112], [540, 110], [262, 226], [352, 260], [96, 196], [556, 206], [420, 88], [170, 92]]) { t.px(x, y, '#fffbe0'); for (let q = 1; q < 4; q++) for (const [a, b] of [[q, 0], [-q, 0], [0, q], [0, -q]]) t.px(x + a, y + b, q < 2 ? '#ffe594' : q < 3 ? '#8fa6e8' : '#40569a'); }
  const burc = (n, bag) => { for (const [a, b] of bag) { const L = Math.hypot(n[b][0] - n[a][0], n[b][1] - n[a][1]); for (let q = 3; q < L - 3; q += 2) t.px(n[a][0] + ((n[b][0] - n[a][0]) * q) / L, n[a][1] + ((n[b][1] - n[a][1]) * q) / L, '#5f78b8'); } for (const [x, y] of n) { t.daire(x, y, 1, '#aad4ff'); t.px(x, y, '#ffffff'); } };
  burc([[100, 134], [114, 122], [132, 126], [146, 112], [138, 142], [122, 150]], [[0, 1], [1, 2], [2, 3], [2, 4], [4, 5], [5, 0]]); burc([[506, 98], [520, 112], [514, 130], [532, 140], [546, 128], [552, 150]], [[0, 1], [1, 2], [2, 3], [3, 4], [3, 5]]); burc([[30, 90], [52, 104], [44, 128], [70, 140]], [[0, 1], [1, 2], [2, 3]]); burc([[580, 96], [604, 88], [618, 110], [598, 130]], [[0, 1], [1, 2], [2, 3], [3, 0]]);
  const gez = (x, y, q, p, h) => { t.daire(x, y, q, (i, j) => { const is = (i * (HX - x) + j * (HY - y)) / (Math.hypot(HX - x, HY - y) * q); return ton(p, 0.5 + is * 0.5 + (gur((x + i) / 3, (y + j) / 1.4) - 0.5) * 0.4, x + i, y + j); }); if (h) for (let a = 0; a < 6.3; a += 0.03) { const X = Math.cos(a) * q * 1.9, Y = Math.sin(a) * q * 0.5; if (Y < 0 && Math.hypot(X, Y) < q) continue; t.px(x + X, y + Y - X * 0.25, ALTIN[Y > 0 ? 5 : 3]); } };
  gez(209, 116, 7, ['#2a1838', '#6a3850', '#b86a58', '#f0b07a']); gez(268, 262, 4, ['#3a2410', '#a87424', '#ffe594']); gez(74, 220, 8, ['#142850', '#3a4c9a', '#8fa6e8', '#e0e8ff']); gez(590, 180, 7, ['#2a1838', '#6a3850', '#b86a58', '#f0b07a'], 1);
}

// Gökte asılı ada: çim üst, ters kaya koni
function ada(t, x, y, g, h, tohum) {
  for (let i = -g; i <= g; i++) {
    const o = Math.abs(i) / g, dip = h * (1 - o ** 1.5) * (0.62 + gur((x + i) / 7, tohum) * 0.62) * (0.8 + gur((x + i) / 2.2, tohum + 4) * 0.36), us = y - Math.round(Math.sqrt(1 - o * o) * 3 + (gur((x + i) / 6, tohum + 8) - 0.5) * 2);
    for (let Y = us; Y < y + 4 + dip; Y++) { const d = Y - us, u = (Y - y) / (dip + 4), yan = (i / g) * Math.sign(HX - x), yarik = gur((x + i) / 4 + tohum + Y / 22, Y / 13), ot = 4 + gur((x + i) / 2, tohum) * 5; t.px(x + i, Y, d < ot ? ton(YESIL, 0.78 - d * 0.1 + yan * 0.24 + (ozet(x + i, Y) - 0.5) * 0.2, x + i, Y) : ton(KAYA, 0.36 + yan * 0.34 + (yarik - 0.5) * 0.75 - u * 0.18 + (gur((x + i) / 12, Y / 4) > 0.68 ? 0.12 : 0), x + i, Y)); }
    if (ozet(x + i, tohum) > 0.86 && o < 0.9) { const L = 5 + ozet(i, tohum + 1) * 15; for (let q = 0; q < L; q++) t.px(x + i + Math.sin(q / 4 + i) * 1.2, y + 5 + q, YESIL[q > L - 3 ? 4 : q % 3 ? 2 : 3]); }
  }
}
function selale(t, x, y0, y1, g) { for (let y = y0; y < y1; y++) { const u = (y - y0) / (y1 - y0), w = g * (1 + u * 0.8); for (let i = -w; i <= w; i++) { const v = gur(i * 1.4 + 60, y / 8) - 0.5; if (u > 0.55 && ozet(Math.round(x + i), y) < (u - 0.55) * 2) continue; t.px(x + i, y, ton(['#2d5a96', '#5a9ad0', '#8fd0ff', '#d4f0ff', '#ffffff'], 0.6 + v * 1.2 - (Math.abs(i) / w) * 0.18, x + i, y)); } } }
function sutun(t, x, y, h, k, yon) { for (let i = 0; i < k; i++) t.kutu(x + i, y - h, 1, h, MERMER[Math.max(1, Math.min(6, Math.round(2 + (yon > 0 ? i : k - 1 - i) * (4 / (k - 1)))))]); t.kutu(x - 1, y - h - 2, k + 2, 2, ALTIN[4]); t.kutu(x - 1, y - 2, k + 2, 2, MERMER[5]); if (k > 3) t.kutu(x + 1, y - h, 1, h - 2, MERMER[2]); }
function kubbe(t, x, y, R, yon) { for (let j = 0; j <= R * 1.08; j++) { const g = R * Math.sqrt(Math.max(0, 1 - (j / (R * 1.08)) ** 2)); for (let i = -Math.round(g); i <= g; i++) { const s = g ? i / g : 0, dilim = mod(Math.asin(Math.max(-1, Math.min(1, s))) * 3.2 + 0.5, 1); t.px(x + i, y - j, dilim < 0.13 ? ALTIN[1] : ton(ALTIN, 0.46 + s * 0.34 * yon + (j / R) * 0.12 + (Math.abs(s * yon - 0.45) < 0.09 ? 0.26 : 0), x + i, y - j)); } } }
function servi(t, x, y, h) { for (let j = 0; j < h; j++) { const u = j / h, g = Math.sin(Math.min(1, u * 1.15 + 0.04) * 3.0) ** 0.7 * h * 0.13 + 0.4; for (let i = -Math.round(g); i <= g; i++) t.px(x + i, y - j, ton(YESIL, 0.4 + (i / g) * 0.32 * Math.sign(HX - x) + (gur((x + i) / 1.6, (y - j) / 3) - 0.5) * 0.6, x + i, y - j)); } t.kutu(x, y, 1, 2, ALTIN[1]); }

function tapinak(t, x, y) {
  for (let k = 0; k < 4; k++) { const g = 56 - k * 4; t.kutu(x - g, y - 3 - k * 3, g * 2 + 1, 3, MERMER[3]); t.kutu(x - g, y - 3 - k * 3, g * 2 + 1, 1, MERMER[6]); t.kutu(x - g, y - 1 - k * 3, g, 1, MERMER[1]); }
  const b = y - 12; t.kutu(x - 38, b - 36, 77, 36, '#1c2650'); for (let j = 0; j < 36; j++) for (let i = -38; i <= 38; i++) t.px(x + i, b - j, ton(['#172452', '#3a3a6a', '#8a6238', '#d9a33c', '#ffe594'], 0.98 - Math.hypot(i / 34, (j - 12) / 34) * 0.95, x + i, b - j));
  for (let j = 0; j < 27; j++) { const g = j < 19 ? 7 : Math.round(7 * Math.sqrt(1 - ((j - 19) / 8) ** 2)); t.kutu(x - g, b - 1 - j, g * 2 + 1, 1, j > 23 ? '#ffe594' : '#fffbe0'); } t.kutu(x - 1, b - 14, 3, 13, '#d9a33c'); t.daire(x, b - 16, 2, '#d9a33c');
  for (const i of [-44, -33, -22, -11, 8, 19, 30, 41]) sutun(t, x + i, b, 35, 5, 1);
  // saçaklık, üçgen alınlık, kasnak, kubbe
  t.kutu(x - 49, b - 43, 99, 6, MERMER[4]); t.kutu(x - 49, b - 43, 99, 1, MERMER[6]); t.kutu(x - 49, b - 38, 99, 1, MERMER[1]); for (let i = -47; i < 48; i += 5) t.kutu(x + i, b - 41, 3, 2, ALTIN[3]);
  t.kutu(x - 31, b - 56, 63, 13, MERMER[3]); for (let i = -28; i <= 26; i += 9) { t.kutu(x + i, b - 53, 4, 9, '#ffe594'); t.kutu(x + i, b - 54, 4, 1, '#d9a33c'); t.kutu(x + i + 5, b - 55, 2, 12, MERMER[5 + (i > 0)]); } t.kutu(x - 33, b - 58, 67, 2, ALTIN[5]);
  kubbe(t, x, b - 59, 30, 1); t.kutu(x - 5, b - 97, 11, 7, MERMER[4]); for (const i of [-3, 1]) t.kutu(x + i, b - 96, 2, 6, '#ffe594'); kubbe(t, x, b - 98, 6, 1); t.kutu(x, b - 114, 1, 10, ALTIN[4]); for (let a = 0; a < 6.3; a += 0.1) t.px(x + Math.cos(a) * 4, b - 118 + Math.sin(a) * 4, ALTIN[5]); t.px(x, b - 118, '#fffbe0');
  for (let i = 0; i <= 24; i++) for (let j = 0; j < (12 - Math.abs(i - 12)) * 0.7; j++) t.px(x - 12 + i, b - 43 - j, j + 1 >= (12 - Math.abs(i - 12)) * 0.7 ? ALTIN[5] : MERMER[2]);
  // yan kuleler
  for (const s of [-1, 1]) { const X = x + s * 60; t.kutu(X - 6, y - 8, 13, 8, MERMER[2]); t.kutu(X - 6, y - 8, 13, 1, MERMER[6]); t.kutu(X - 4, y - 38, 9, 30, '#6e4818'); isit(t, X, y - 22, 7, 14, '#ffe594', 0.8); for (const i of [-5, 3]) sutun(t, X + i, y - 8, 28, 3, 1); t.kutu(X - 8, y - 41, 17, 3, MERMER[5]); kubbe(t, X, y - 42, 8, 1); t.kutu(X, y - 56, 1, 6, ALTIN[5]); }
}
function kureHalka(t, x, y) { // göksel küre: iç içe altın halkalar, ortada mavi cevher
  const R = 35, on = [], h = (r, eg, yat, kal, k) => { for (let a = 0; a < 6.2832; a += 0.012) { const X = Math.cos(a) * r, Y = Math.sin(a) * r * yat, px = x + X * Math.cos(eg) - Y * Math.sin(eg), py = y + X * Math.sin(eg) + Y * Math.cos(eg), arka = Math.sin(a) < 0 && yat < 0.9; for (let w = 0; w < kal; w++) { const c = arka ? ALTIN[w ? 1 : 2] : ton(ALTIN, 0.72 - w * 0.17 - (px - x) / R * 0.2 + (mod(a / 0.1309, 1) < 0.2 ? -0.3 : 0), px, py + w); (arka ? [[px, py + w, c]] : (on.push([px, py + w, c]), [])).forEach((q) => t.px(...q)); } } };
  isit(t, x, y, 52, 52, '#8fd0ff', 0.4); h(R, 0, 1, 3); h(R - 4, -0.5, 0.3, 3); h(R - 5, 0.9, 0.26, 2); h(R - 8, 0.2, 0.55, 2); h(R - 14, -1.2, 0.4, 2);
  t.daire(x, y, 9, (i, j) => (Math.hypot(i + 3, j + 3) < 2.4 ? '#ffffff' : ton(['#142850', '#2a5a90', '#5aa0d0', '#8fd0ff', '#e8f8ff'], 0.5 - i / 24 - j / 26 + (gur((x + i) / 3, (y + j) / 2) - 0.5) * 0.4, x + i, y + j)));
  for (const q of on) t.px(...q); t.cizgi(x - 24, y + 32, x + 24, y - 32, ALTIN[5]); t.daire(x + 25, y - 33, 2, ALTIN[6]); t.daire(x - 25, y + 33, 2, ALTIN[4]); t.daire(x, y - R - 3, 2, ALTIN[6]);
}

function sahne() {
  const t = new Tuval(W, H), r = rng(777); gok(t, r); hale(t);
  // Uzak katlar
  bulut(t, katman(r, 250, 17, -10, 650, 13), 0.04, 0.86, 300, 0.3); bulut(t, katman(r, 270, 14, -10, 650, 12), 0.04, 0.88, 300, 0.16);
  for (const [x, y, g, h] of [[558, 238, 13, 16], [66, 160, 18, 22], [596, 140, 16, 20]]) { ada(t, x, y, g, h, x); servi(t, x - 5, y - 2, 11); servi(t, x + 6, y - 2, 9); t.kutu(x - 1, y - 10, 1, 8, MERMER[5]); t.kutu(x + 2, y - 10, 1, 8, MERMER[6]); kubbe(t, x, y - 11, 3, Math.sign(HX - x)); }
  // Işık basamakları: iki adayı halonun altından bağlayan yay
  for (let k = 0; k <= 10; k++) { const u = k / 10, x = Math.round(277 + 102 * u), y = Math.round(227 - 7 * u + Math.sin(u * 3.1416) * 33); isit(t, x, y + 2, 10, 9, '#8fd0ff', 0.45); t.kutu(x - 4, y, 9, 1, '#fffbe0'); t.kutu(x - 4, y + 1, 9, 2, ALTIN[4]); t.kutu(x - 3, y + 3, 7, 1, ALTIN[2]); t.px(x, y + 5, ALTIN[5]); }
  // Sol: kubbeli tapınak adası
  ada(t, 188, 222, 84, 58, 5); selale(t, 128, 222, 284, 3.4); selale(t, 240, 224, 290, 2.4); for (const [x, h] of [[112, 26], [119, 34], [260, 24], [138, 20]]) servi(t, x, 221, h); tapinak(t, 188, 220);
  // Sağ: göksel küre bahçesi
  ada(t, 460, 214, 76, 54, 19); selale(t, 414, 216, 286, 3); for (const [x, h] of [[394, 22], [402, 32], [424, 22], [500, 26], [522, 34], [530, 22]]) servi(t, x, 213, h);
  for (let k = 0; k < 4; k++) { const g = 30 - k * 5; t.kutu(462 - g, 209 - k * 4, g * 2 + 1, 4, MERMER[3]); t.kutu(462 - g, 209 - k * 4, g * 2 + 1, 1, MERMER[6]); t.kutu(462 + 2, 211 - k * 4, g - 2, 2, MERMER[1]); } t.kutu(457, 184, 11, 14, MERMER[3]); t.kutu(457, 184, 3, 14, MERMER[5]); t.kutu(454, 183, 17, 2, ALTIN[5]); for (const s of [-1, 1]) for (let q = 0; q < 14; q++) t.kutu(462 + s * (4 + q * 1.3), 183 - (q * q) / 16, 2, 2, ALTIN[s < 0 ? 5 : 3]);
  kureHalka(t, 462, 144);
  for (const s of [-1, 1]) { const X = 462 + s * 46; for (const i of [-8, 5]) sutun(t, X + i, 212, 27, 4, -1); for (let a = 3.14; a < 6.29; a += 0.05) for (let w = 0; w < 4; w++) t.px(X + 0.5 + Math.cos(a) * (6 + w), 184 + Math.sin(a) * (6 + w), w === 3 ? ALTIN[5] : MERMER[4 + (w === 0 ? 1 : 0)]); t.daire(X, 171, 2, ALTIN[5]); }
  // Öndeki katlar: alta doğru geceye karışır
  bulut(t, katman(r, 282, 16, -10, 650, 13), 0.08, 0.92, 312, 0);
  bulut(t, katman(r, 298, 17, -10, 650, 15), 0, 0.56, 330, 0);
  for (let y = 292; y < H; y++) for (let x = 0; x < W; x++) { const g = (y - 292) / 22; if (g > esik(x, y)) t.px(x, y, ton(['#070b1e', '#0a1028', '#0e1634', '#142048'], 0.86 - (y - 292) / 74 + (fbm(x / 50, y / 7) - 0.5) * 0.5, x, y)); }
  for (let k = 0; k < 80; k++) { const a = r() * 6.28, d = 70 + r() * 190, x = HX + Math.cos(a) * d, y = HY + Math.sin(a) * d * 0.62; if (y < 276) t.px(x, y, k % 3 ? '#ffe594' : '#fffbe0'); }
  azalt(t, 210); return t;
}

module.exports = { sahne, zemin: '#070b1e', perde: '14, 22, 52', yol: ['#d9a33c', '#40508f', '#101a3e'] };
