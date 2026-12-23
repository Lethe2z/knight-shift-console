'use strict';
// Ultima sahnesi: kale burcundan bütün diyara kuşbakışı. Solda surlu liman kasabası ve gemiler, sağda tepe kalesi, önünde taş halkalı geçit; altta üstünde durulan sade sur.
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

const GOK = ['#1b0f09', '#2c1910', '#4a2c18', '#744a24', '#a57434', '#d2a452', '#efd08a'];
const CIM = ['#142016', '#1f3320', '#2d4a2b', '#416338', '#5f7f44', '#8a9c50', '#b9b765'];
const SU = ['#10232a', '#18363b', '#24504e', '#3a6f64', '#6b9478', '#c3b77a', '#f6dc98'];
const TAS = ['#1f1712', '#3c2e24', '#5f4c3a', '#8a7253', '#b89b6c', '#dfc68f', '#fbecbf'];
const SIVA = ['#5a3e28', '#8f6d48', '#c4a36c', '#e8cf98', '#fbecc4'];
const KIZIL = ['#2e0f12', '#511a1e', '#7a2a28', '#a84634', '#d47a4c'];
const YESIL = ['#0f2a22', '#1a4636', '#2f6e50', '#4c9468', '#8fc48a'];
const MAVI = ['#171c30', '#26304c', '#3c4a6c', '#5d6e90', '#94a2b4'];
const AHSAP = ['#1c100a', '#38210f', '#5c3a1c', '#8a5c2e', '#bd8a48'];
const YAPRAK = ['#101c13', '#1b3320', '#2b4e2d', '#45703a', '#719148', '#b3b058'];
const ALTIN = '#f4cf72';

const yolX = (p, y) => { for (let i = 0; i < p.length - 1; i++) if (y >= p[i][1] && y <= p[i + 1][1]) { const u = (y - p[i][1]) / (p[i + 1][1] - p[i][1]), e = (1 - Math.cos(u * Math.PI)) / 2; return p[i][0] + (p[i + 1][0] - p[i][0]) * e; } return null; };

// ---- Kuşbakışı (izometrik) yapılar; (x, y) öne bakan taban köşesi ----
function ev(t, x, y, a, b, h, rh, cati, tip) {
  for (let i = -3; i < b + a * 0.7; i++) for (let q = 0; q < 4; q++) karis(t, x - i * 0.9 - 2, y - i / 2.2 + q, '#120c08', 0.4); // gölge
  for (let i = 0; i <= a; i++) { // sol yüz + kalkan duvar
    const X = x - i, Y = Math.round(y - i / 2), g = h + Math.round((1 - Math.abs(i - a / 2) / (a / 2)) * rh);
    for (let j = 0; j < g; j++) { const ah = i === 0 || i === a || j === h - 1 || i === Math.round(a / 2) && j >= h || j === 0 || (j < h && Math.abs(j - mod(i * 1.4, h)) < 0.7 && i > a * 0.6); t.px(X, Y - j, j < 2 ? TAS[1] : ah ? AHSAP[1] : ton(SIVA, 0.34 - j * 0.012 + (gur(X / 2, (Y - j) / 2) - 0.5) * 0.2, X, Y - j)); }
  }
  for (let i = 0; i <= b; i++) { // sağ yüz (ışıklı)
    const X = x + i, Y = Math.round(y - i / 2);
    for (let j = 0; j < h; j++) { const ah = i === 0 || i === b || mod(i, 7) === 0 || j === h - 1 || j === Math.floor(h / 2) + 1; t.px(X, Y - j, j < 2 ? TAS[2] : ah ? AHSAP[2] : ton(SIVA, 0.76 + (gur(X / 2, (Y - j) / 2) - 0.5) * 0.24, X, Y - j)); }
    for (let s = 0; s <= rh + a / 4 + 1; s++) for (let q = 0; q < 2; q++) { // çatı düzlemi
      const u = s / (rh + a / 4 + 1), RX = x + i - (a / 2) * u + (1 - u) * 1.5 + q * 0.5, RY = y - i / 2 - h - (rh + a / 4) * u + 1.5; t.px(RX, RY, ton(cati, 0.5 + u * 0.24 + (mod(Math.round(s), 3) === 0 ? -0.24 : 0) + (ozet(Math.floor(i / 2) + Math.floor(s / 3), Math.floor(s / 3) + x) - 0.5) * 0.34, RX, RY));
    }
  }
  for (let i = 0; i <= b; i++) t.px(x + i - a / 2, y - i / 2 - h - rh - a / 4, cati[4]);
  for (let i = 0; i <= a; i++) { const g = h + Math.round((1 - Math.abs(i - a / 2) / (a / 2)) * rh); t.px(x - i, y - i / 2 - g, cati[1]); t.px(x - i, y - i / 2 - g - 1, cati[3]); }
  const p = (X, Y) => { t.kutu(X, Y, 2, 3, ALTIN); t.px(X, Y, '#fff3c4'); };
  for (let i = 3; i < b - 2; i += 7) { const Y = Math.round(y - i / 2); if (i === 3 + 7 * (tip % 2)) { t.kutu(x + i, Y - 6, 3, 6, AHSAP[0]); t.kutu(x + i + 1, Y - 6, 1, 6, AHSAP[3]); } else p(x + i, Y - h + 3); }
  if (a > 8) p(x - Math.round(a / 2) - 2, Math.round(y - a / 4) - h - 1);
  if (tip > 1) { const bx = Math.round(x + b * 0.6 - a / 2), by = Math.round(y - b * 0.3 - h - rh - a / 4); t.kutu(bx, by - 5, 3, 7, TAS[2]); t.kutu(bx + 2, by - 5, 1, 7, TAS[4]); t.kutu(bx - 1, by - 6, 5, 1, TAS[4]); for (let k = 0; k < 12; k++) karis(t, bx + 1 + Math.sin(k * 0.6) * 1.5 + k * 0.5, by - 8 - k, '#e8cf98', 0.6 - k * 0.04); }
}
// Silindir burç; külah ya da mazgal
function kule(t, x, y, r, h, cati, sancak) {
  for (let i = -r; i <= r; i++) {
    const k = Math.round(Math.sqrt(r * r - i * i) * 0.45);
    for (let j = -k; j <= h; j++) { const Y = y - j, d = mod(j, 4) === 0 || mod(i + (mod(Math.floor(j / 4), 2) ? 0 : 3), 6) === 0; t.px(x + i, Y, ton(TAS, 0.46 + (i / r) * 0.36 - (d ? 0.09 : 0) + (ozet(Math.floor((i + 50) / 6), Math.floor(j / 4) + x) - 0.5) * 0.12, x + i, Y)); }
  }
  const R = r + 1; for (let i = -R; i <= R; i++) { const k = Math.round(Math.sqrt(R * R - i * i) * 0.45); for (let j = -k; j < 4; j++) t.px(x + i, y - h - j, ton(TAS, 0.6 + (i / R) * 0.34 - (j === -k ? 0.4 : 0), x + i, y - h)); if (mod(i, 4) < 2) t.kutu(x + i, y - h - 6 + k, 1, 3, ton(TAS, 0.62 + (i / R) * 0.34, x + i, y)); }
  t.kutu(x, y - h + 7, 1, 4, ALTIN); if (h > 30) t.kutu(x - Math.round(r / 2), y - h + 18, 1, 4, TAS[0]);
  if (cati) {
    const H2 = Math.round(r * 2.5), Y0 = y - h - 4;
    for (let j = 0; j <= H2; j++) { const g = (1 - j / H2) ** 0.85 * (R + 1); for (let i = -Math.round(g); i <= g; i++) { const k = Math.round(Math.sqrt(Math.max(0, g * g - i * i)) * 0.4); t.px(x + i, Y0 - j + k, ton(cati, 0.45 + (i / Math.max(1, g)) * 0.42 + (mod(j, 3) === 0 ? -0.12 : 0), x + i, Y0 - j + k)); } }
    if (sancak) { const T = Y0 - H2; t.kutu(x, T - 9, 1, 10, AHSAP[3]); for (let q = 0; q < 9; q++) t.kutu(x + 1 + q, T - 9 + Math.round(Math.sin(q * 0.8)), 1, 5 - Math.floor(q / 3), q < 5 ? sancak[3] : sancak[2]); }
  }
}
function sur(t, x0, y0, x1, y1, h, isik) {
  const n = Math.abs(x1 - x0), yon = Math.sign(x1 - x0);
  for (let i = 0; i <= n; i++) {
    const x = x0 + i * yon, y = Math.round(y0 + ((y1 - y0) * i) / n), m = mod(i, 6) < 3 ? 3 : 0;
    for (let j = 0; j < h + m; j++) { const d = mod(j, 4) === 0 || mod(i + (mod(Math.floor(j / 4), 2) ? 0 : 4), 8) === 0; t.px(x, y - j, j >= h - 1 && j < h ? TAS[isik ? 5 : 3] : ton(TAS, (isik ? 0.66 : 0.36) - (d ? 0.12 : 0) + (ozet(Math.floor(i / 8), Math.floor(j / 4) + x0) - 0.5) * 0.14 - (j < 4 ? 0.12 : 0), x, y - j)); }
    t.px(x, y - h - m, TAS[isik ? 6 : 4]);
  }
}
function agac(t, x, y, b, cam, k) {
  for (let i = -b; i <= b; i++) karis(t, x + i * 0.5 - b * 0.3, y, '#0c120a', 0.5);
  if (cam) for (let j = 0; j < b * 2.2; j++) { const u = j / (b * 2.2), g = u * b * 0.62 + (mod(j, 4) === 3 ? 1 : mod(j, 4) === 0 ? -0.6 : 0); for (let i = -Math.round(g); i <= g; i++) t.px(x + i, y - b * 2.2 + j, ton(YAPRAK, k + 0.3 + (i / Math.max(1, g)) * 0.24 - (mod(j, 4) === 0 ? 0.16 : 0), x + i, y + j)); }
  else { t.kutu(x, y - b * 0.6, b > 4 ? 2 : 1, b * 0.6 + 1, AHSAP[1]); for (let j = -b; j <= b * 0.8; j++) for (let i = -b; i <= b; i++) { const d = Math.hypot(i, j * 1.1) / b + (ozet(x + i, y + j) - 0.5) * 0.3; if (d < 0.95) t.px(x + i, y - b * 1.2 + j, ton(YAPRAK, k + 0.4 + (i / b) * 0.26 - (j / b) * 0.3 + (gur((x + i) / 2, (y + j) / 2) - 0.5) * 0.4, x + i, y + j)); } }
}
function dag(t, x, tepe, taban, g, tohum, sis) {
  for (let y = tepe; y <= taban; y++) {
    const u = (y - tepe) / (taban - tepe), sirt = x + (gur(tohum, y / 5) - 0.5) * 12 * u + 1, sol = x - g * u ** 0.9 - gur(tohum + 2, y / 3) * 4, sag = x + g * u ** 0.9 + gur(tohum + 4, y / 3) * 4;
    for (let X = Math.round(sol); X <= sag; X++) { if (u > 0.72 && gur(X / 5, 7) * 0.8 + ozet(X, y) * 0.2 < (u - 0.72) * 3.4) continue; const is = X > sirt, dam = gur((X - x) / 4 + (is ? -1 : 1) * y / 9 + tohum, y / 9), kr = u < 0.32 + (gur(X / 3, tohum) - 0.5) * 0.3; t.px(X, y, kr ? (is ? (dam > 0.35 ? '#f6e2ae' : '#cfae78') : dam > 0.5 ? '#9a8a78' : '#76695f') : ton(['#33261f', '#4e3c30', '#6e563e', '#96764c', '#c29c5c'], (is ? 0.68 : 0.24) + (dam - 0.5) * 0.7, X, y)); karis(t, X, y, sis, Math.max(0, u - 0.3) * 0.9); }
  }
}
function gemi(t, x, y, k) {
  const g = Math.round(12 * k); for (let j = 0; j < 5 * k; j++) t.kutu(x - g + j, y - 4 * k + j, g * 2 - j * 2 + (j < 2 ? 3 : 0), 1, AHSAP[j < 1 ? 4 : j < 3 ? 3 : 1]);
  for (const [dx, h, w] of [[-5 * k, 15 * k, 5 * k], [3 * k, 19 * k, 6.5 * k]]) { t.kutu(x + dx, y - 4 * k - h, 1, h, AHSAP[1]); for (let j = 0; j < h * 0.72; j++) { const s = w * (0.72 + 0.34 * Math.sin((j / (h * 0.72)) * 3)); for (let i = -s; i <= s; i++) t.px(x + dx + i + 1, y - 3 * k - h + j, Math.abs(j - h * 0.36) < 1 ? KIZIL[3] : ton(SIVA, 0.55 + (i / w) * 0.36, x + i, y + j)); } t.kutu(x + dx, y - 5 * k - h, 4, 2, KIZIL[3]); }
  for (let j = 1; j < 8 * k; j++) for (let i = -g + j; i < g - j; i++) karis(t, x + i, y + j, '#0e1a1c', 0.45);
}
function degirmen(t, x, y) {
  for (let j = 0; j < 26; j++) { const g = 8 - j * 0.14; for (let i = -Math.round(g); i <= g; i++) t.px(x + i, y - j, j < 4 ? TAS[2 + (i > 0)] : ton(SIVA, 0.55 + (i / g) * 0.36 + (mod(j, 5) === 0 ? -0.14 : 0), x + i, y - j)); }
  for (let j = 0; j < 9; j++) for (let i = -8 + j; i <= 8 - j; i++) t.px(x + i, y - 26 - j, ton(KIZIL, 0.55 + i / 18, x + i, y - j)); t.kutu(x + 2, y - 7, 3, 7, AHSAP[1]); t.kutu(x + 2, y - 17, 2, 3, ALTIN);
  for (let k = 0; k < 4; k++) { const a = 0.5 + k * 1.571, dx = Math.cos(a), dy = Math.sin(a); for (let q = 3; q < 20; q++) for (let w = 0; w < 5; w++) t.px(x - 2 + dx * q - dy * w, y - 26 + dy * q + dx * w, q % 4 === 0 || w === 4 ? AHSAP[2] : SIVA[3]); for (let q = 0; q < 21; q++) t.px(x - 2 + dx * q, y - 26 + dy * q, AHSAP[1]); } t.daire(x - 2, y - 26, 1, AHSAP[4]);
}

function sahne() {
  const t = new Tuval(W, H), r = rng(1981), UFUK = 116;
  for (let y = 0; y < UFUK + 4; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(GOK, 0.02 + (y / UFUK) ** 1.6 * 0.86 + (fbm(x / 70, y / 9) - 0.5) * 0.22, x, y));
  // Zemin: deniz, kıyı, çayır, tarlalar, nehir, yollar tek düzlemde
  const kiyi = (y) => 262 - (y - UFUK) * 2.3 + (gur(y / 7, 5) - 0.5) * 34 + (gur(y / 2.5, 8) - 0.5) * 8;
  const nehir = [[372, 128], [330, 150], [352, 176], [322, 204], [338, 236], [318, 262], [326, 300]], yol1 = [[430, 214], [404, 232], [366, 244], [326, 250], [286, 258], [276, 272], [300, 300]];
  for (let y = UFUK; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (y - UFUK) / 180, ol = 0.35 + u * 1.2, k = kiyi(y);
    if (x < k) { const dal2 = gur(x / (9 * ol), y / (1.6 * ol)), par = Math.max(0, 1 - Math.abs(x - 150) / 90); t.px(x, y, x > k - 3 - u * 4 ? (dal2 > 0.4 ? '#c3b77a' : SU[4]) : ton(SU, 0.3 + (dal2 - 0.5) * 0.5 + (1 - u) * 0.12 + par * 0.24 * (dal2 > 0.5 ? 1 : 0.3), x, y)); continue; }
    if (x < k + 3 + u * 6) { t.px(x, y, ton(SIVA, 0.45 + (gur(x / 2, y) - 0.5) * 0.4, x, y)); continue; }
    let c = ton(CIM, 0.46 + (fbm(x / (34 * ol), y / (11 * ol)) - 0.5) * 0.85 + (ozet(x, y) - 0.5) * 0.12, x, y);
    // tarla parselleri: eğik ızgara
    const p = (x + y * 1.9) / (30 * ol), q = (y * 2.3 - x * 0.62) / (22 * ol), P = Math.floor(p), Q = Math.floor(q), tz = ozet(P * 7 + 3, Q * 13 + 1);
    if (fbm(x / 80 + 3, y / 34 + 7) > 0.53 && y > 132) { const fp = p - P, fq = q - Q; if (fp < 0.06 || fq < 0.08) c = CIM[1]; else { const rm = tz < 0.3 ? ['#6b5226', '#947434', '#bf9a48', '#e2c26c'] : tz < 0.55 ? ['#38220f', '#543619', '#6f4a24', '#8b6131'] : tz < 0.8 ? ['#2d4a2b', '#416338', '#5f7f44', '#8a9c50'] : ['#4a5a26', '#6d7a34', '#949a48', '#b9b765']; c = ton(rm, 0.5 + (mod(tz < 0.5 ? fp * 7 : fq * 6, 1) < 0.4 ? -0.3 : 0.2) + (gur(x / 6, y / 3) - 0.5) * 0.3, x, y); } }
    t.px(x, y, c);
    const n = yolX(nehir, y); if (n !== null) { const d = Math.abs(x - n), g = 2 + u * 9; if (d < g) t.px(x, y, ton(SU, 0.42 + (gur(x / 5, y / 1.7) - 0.5) * 0.7 + (x > n ? 0.12 : 0), x, y)); else if (d < g + 1.6) t.px(x, y, CIM[0]); }
  }
  // Yol: köprüden geçen açık toprak şerit
  for (let i = 0; i < yol1.length - 1; i++) { const [x0, y0] = yol1[i], [x1, y1] = yol1[i + 1], L = Math.hypot(x1 - x0, y1 - y0); for (let q = 0; q < L; q += 0.5) { const X = x0 + ((x1 - x0) * q) / L, Y = y0 + ((y1 - y0) * q) / L + Math.sin(q / 9) * 1.5; for (let w = -2; w <= 2; w++) t.px(X, Y + w, ton(SIVA, 0.36 - w * 0.05 + (ozet(Math.round(X), Math.round(Y + w)) - 0.5) * 0.3, X, Y)); } }
  // Uzak sıradağ
  const sis = '#c79a52';
  for (const [x, a, g] of [[600, 84, 40], [548, 76, 46], [334, 98, 26], [296, 104, 20], [380, 88, 36], [496, 94, 36], [640, 92, 40], [440, 96, 38], [576, 100, 34], [522, 108, 26], [402, 108, 24]]) dag(t, x, a, 134, g, x, sis);
  for (let y = 112; y < 146; y++) for (let x = 200; x < W; x++) if (x > kiyi(Math.max(y, UFUK))) karis(t, x, y, sis, 0.5 * (1 - Math.abs(y - 126) / 20));
  for (const [x, y, k] of [[176, 142, 1], [238, 126, 0.5], [118, 128, 0.55], [104, 168, 1.1]]) gemi(t, x, y, k);
  // ---- Derinliğe göre sıralanan nesneler ----
  const n = [], ek = (y, f) => n.push([y, f]);
  // Kale tepesi
  const kx = 436, ky = 196;
  ek(ky - 30, () => { for (let y = ky - 26; y < ky + 46; y++) { const u = (y - ky + 26) / 72, g = 62 + 34 * Math.sin(Math.min(1, u * 1.1) * 1.57) + (gur(3, y / 4) - 0.5) * 10; for (let i = -Math.round(g); i <= g; i++) { const al = (y - ky) - 30 * (1 - Math.abs(i) / g) + 6; const ka = al > 0; const v = gur((kx + i) / 4, y / 10 + 4); if (u > 0.82 && v < (u - 0.82) * 5) continue; t.px(kx + i, y, ka ? ton(TAS, 0.3 + (i / g) * 0.22 + (v - 0.5) * 0.7 - (al < 2 ? -0.2 : 0), kx + i, y) : ton(CIM, 0.55 + (i / g) * 0.15 + (fbm((kx + i) / 8, y / 4) - 0.5) * 0.7, kx + i, y)); } } });
  ek(ky + 32, () => {
    const L = [kx - 64, ky + 2], R = [kx + 64, ky + 2], A = [kx, ky + 32], B = [kx, ky - 26];
    sur(t, L[0], L[1], B[0], B[1], 20, false); sur(t, B[0], B[1], R[0], R[1], 20, false); kule(t, B[0], B[1], 8, 34, YESIL, KIZIL);
    // iç kale
    ev(t, kx - 26, ky + 12, 14, 22, 15, 8, KIZIL, 2); ev(t, kx + 28, ky + 12, 12, 18, 13, 7, KIZIL, 3);
    kule(t, kx - 20, ky - 14, 9, 48, YESIL, KIZIL); kule(t, kx + 22, ky - 12, 9, 56, YESIL, KIZIL);
    for (let i = -17; i <= 0; i++) for (let j = 0; j < 58; j++) t.px(kx + i, ky + 10 + i / 2 - j, j > 55 ? TAS[4] : ton(TAS, 0.36 + (ozet(Math.floor((i + 40) / 5), Math.floor(j / 4)) - 0.5) * 0.16 - (mod(j, 4) === 0 ? 0.08 : 0), kx + i, j)); for (let i = 0; i <= 17; i++) for (let j = 0; j < 58; j++) t.px(kx + i, ky + 10 - i / 2 - j, j > 55 ? TAS[6] : ton(TAS, 0.7 + (ozet(Math.floor((i + 40) / 5), Math.floor(j / 4)) - 0.5) * 0.16 - (mod(j, 4) === 0 ? 0.08 : 0), kx + i, j));
    for (const j of [16, 30, 44]) for (const i of [-12, -6, 5, 11]) { const Y = Math.round(ky + 10 - Math.abs(i) / 2 - j); t.kutu(kx + i, Y - 4, 2, 5, (i + j) % 4 ? ALTIN : TAS[0]); t.px(kx + i, Y - 5, TAS[5]); }
    t.kutu(kx + 4, ky - 30, 9, 1, AHSAP[1]); for (let j = 0; j < 17; j++) t.kutu(kx + 5, ky - 29 + j, 7, 1, KIZIL[j % 5 === 0 ? 2 : 3]); t.kutu(kx + 7, ky - 24, 3, 5, ALTIN);
    kule(t, kx, ky - 36, 10, 36, YESIL, KIZIL);
    sur(t, L[0], L[1], A[0], A[1], 22, false); sur(t, A[0], A[1], R[0], R[1], 22, true);
    kule(t, L[0], L[1] + 1, 9, 34, YESIL, KIZIL); kule(t, R[0], R[1] + 1, 9, 34, YESIL, KIZIL);
    // kapı burcu
    kule(t, kx - 11, ky + 28, 8, 32, null); kule(t, kx + 12, ky + 28, 8, 32, null); for (let i = -4; i <= 5; i++) for (let j = 0; j < 27; j++) t.px(kx + i, ky + 32 - j, j < 15 - Math.abs(i - 0.5) * 0.8 ? (j > 8 && (i + 10) % 2 === 0 ? AHSAP[3] : '#1a0e08') : j > 24 ? TAS[6] : TAS[4]); t.kutu(kx - 1, ky + 14, 4, 3, ALTIN); isit(t, kx, ky + 34, 14, 9, '#f4cf72', 0.6);
  });
  // Kasaba (sol): sur çemberi, evler, çan kulesi, pazar
  const cx = 200, cy = 236;
  ek(cy - 44, () => { sur(t, cx - 86, cy, cx - 4, cy - 40, 11, false); sur(t, cx - 4, cy - 40, cx + 82, cy, 11, false); kule(t, cx - 4, cy - 40, 7, 20, MAVI); });
  const evler = [[-8, -26, 11, 14, 10, 6, 0], [22, -20, 10, 15, 11, 6, 1], [-34, -14, 12, 15, 10, 7, 2], [48, -6, 11, 15, 10, 6, 2], [-60, 2, 11, 13, 9, 6, 1], [-4, -2, 12, 16, 12, 7, 2], [-32, 12, 12, 16, 11, 7, 0], [30, 10, 12, 17, 11, 7, 3], [-6, 26, 13, 17, 11, 8, 2], [54, 8, 9, 13, 9, 6, 1]];
  const cat = [KIZIL, MAVI, KIZIL, YESIL, AHSAP, KIZIL, MAVI, KIZIL, YESIL, AHSAP];
  evler.forEach(([a, b, w, d, h, rh, tip], i) => ek(cy + b, () => ev(t, cx + a, cy + b, w, d, h, rh, cat[i], tip)));
  ek(cy + 2.5, () => { const x = cx + 17, y = cy + 4; for (let i = -7; i <= 7; i++) for (let j = 0; j < 46; j++) t.px(x + i, y - Math.abs(i) / 2 - j, ton(TAS, (i < 0 ? 0.42 : 0.76) + (ozet(Math.floor((i + 40) / 4), Math.floor(j / 4) + 9) - 0.5) * 0.16 - (mod(j, 4) === 0 ? 0.08 : 0), x + i, y - j)); for (const i of [-4, 3]) { t.kutu(x + i, y - 42, 2, 7, '#1a0e08'); t.kutu(x + i, y - 39, 2, 3, ALTIN); } t.daire(x + 4, y - 28, 2, SIVA[4]); t.px(x + 4, y - 28, AHSAP[1]); for (let j = 0; j < 22; j++) { const g = 8 * (1 - j / 22); for (let i = -Math.round(g); i <= g; i++) t.px(x + i, y - 46 - j + (g - Math.abs(i)) * 0.4, ton(MAVI, i < 0 ? 0.36 : 0.76, x + i, y - j)); } t.kutu(x, y - 73, 1, 6, ALTIN); t.kutu(x - 1, y - 71, 3, 1, ALTIN); });
  for (const [a, b, c] of [[16, 18, KIZIL], [26, 23, YESIL], [2, 15, MAVI]]) ek(cy + b, () => { const x = cx + a, y = cy + b; for (let i = 0; i < 9; i++) { t.kutu(x + i, y - 6 - Math.abs(i - 4) * -0.4, 1, 3, i % 3 === 1 ? SIVA[4] : c[3]); } t.kutu(x, y - 3, 1, 4, AHSAP[2]); t.kutu(x + 8, y - 3, 1, 4, AHSAP[2]); t.kutu(x + 1, y - 1, 7, 2, AHSAP[3]); });
  ek(cy + 42, () => { sur(t, cx - 86, cy, cx + 2, cy + 40, 12, false); sur(t, cx + 2, cy + 40, cx + 82, cy, 12, true); kule(t, cx - 86, cy + 1, 8, 21, MAVI, KIZIL); kule(t, cx + 82, cy + 1, 8, 21, MAVI, KIZIL); kule(t, cx + 2, cy + 41, 8, 21, MAVI, KIZIL); const g = cx + 48; for (let i = -5; i <= 5; i++) { const Y = Math.round(cy + 18 - i / 2); for (let j = 0; j < 19; j++) t.px(g + i, Y - j, j < 11 - Math.abs(i) * 0.8 ? '#1a0e08' : j > 16 ? TAS[6] : TAS[4]); } isit(t, g + 2, cy + 20, 12, 8, '#f4cf72', 0.6); });
  ek(212, () => degirmen(t, 292, 210));
  // Taş halka ve kapı (geçit)
  const gx = 486, gy = 268;
  const tas = (a) => { const x = Math.round(gx + Math.cos(a) * 31), y = Math.round(gy + Math.sin(a) * 12), h = 15 + Math.round(ozet(Math.round(a * 9), 4) * 6); for (let j = 0; j < h; j++) { const g = j > h - 3 ? 2 : 3; for (let i = -g; i <= g; i++) t.px(x + i, y - j, ton(TAS, 0.44 + i * 0.09 + (gur((x + i) / 2, (y - j) / 3) - 0.5) * 0.4, x + i, y - j)); } t.px(x, y - Math.round(h / 2), '#8ff0c0'); t.px(x, y - Math.round(h / 2) - 1, '#4c9468'); t.px(x + 1, y - Math.round(h / 2) + 1, '#4c9468'); };
  ek(gy - 13, () => { for (let j = -15; j <= 15; j++) for (let i = -38; i <= 38; i++) { const d = Math.hypot(i / 38, j / 15); if (d < 1) t.px(gx + i, gy + j, mod(d * 4, 1) < 0.14 ? '#4c9468' : ton(['#241a12', '#3c2e24', '#5f4c3a', '#7a6446'], 0.5 + (gur((gx + i) / 3, (gy + j) / 2) - 0.5) * 0.8, gx + i, gy + j)); } });
  for (let k = 0; k < 9; k++) { const a = k * 0.698 + 0.2; ek(gy + Math.sin(a) * 12, () => tas(a)); }
  ek(gy + 1, () => { isit(t, gx, gy - 18, 44, 40, '#5fe0a0', 0.6); for (let j = 0; j < 38; j++) { const g = j < 24 ? 10 : Math.round(10 * Math.sqrt(Math.max(0, 1 - ((j - 24) / 14) ** 2))); for (let i = -g; i <= g; i++) { const d = Math.hypot(i / 10, (j - 18) / 20), s = mod(d * 3 - Math.atan2(j - 18, i * 2) / 3.1416, 1); t.px(gx + i, gy - j, Math.abs(i) === g || (j > 24 && Math.abs(i) >= g - 1) ? '#d8ffe0' : ton(['#12503c', '#1f7a56', '#3cb07a', '#8ff0c0', '#eafff0'], 0.75 - d * 0.55 + (s < 0.35 ? 0.24 : 0), gx + i, gy - j)); } } });
  // Köprü
  ek(256, () => { for (let i = -17; i <= 17; i++) { const y = 252 - Math.round(Math.cos(i / 11) * 4) - Math.round(i * 0.1); t.kutu(322 + i, y - 4, 1, 3, mod(i, 3) ? TAS[4] : TAS[6]); t.kutu(322 + i, y - 1, 1, 5, TAS[3]); t.kutu(322 + i, y + 4, 1, 3, TAS[5]); const k = Math.abs(i) < 11 ? Math.round(Math.sqrt(121 - i * i) * 0.6) : 0; t.kutu(322 + i, y + 7, 1, Math.max(0, 9 - k), TAS[mod(i, 4) ? 2 : 1]); } });
  // Ormanlar
  const dolu = (x, y) => x < kiyi(y) + 8 || (Math.abs(x - cx) / 94 + Math.abs(y - cy - 2) / 48 < 1) || (Math.abs(x - kx) < 98 && y > ky - 34 && y < ky + 46 && Math.hypot((x - kx) / 98, (y - ky - 4) / 46) < 1) || Math.hypot((x - gx) / 46, (y - gy) / 20) < 1 || Math.hypot((x - 292) / 16, (y - 206) / 12) < 1 || (yolX(nehir, y) !== null && Math.abs(x - yolX(nehir, y)) < 6 + (y - UFUK) * 0.07) || (y > 212 && yolX(yol1, y) !== null && Math.abs(x - yolX(yol1, y)) < 18);
  for (let q = 0; q < 5200; q++) { const x = r() * W, y = 130 + r() * 164, u = (y - UFUK) / 180, b = Math.round(2 + u * 6.5 + r() * 1.5), f = fbm(x / 46 + 11, y / 20 + 2); if (dolu(x, y) || f < 0.55 - (y > 276 ? 0.12 : 0) || r() > 0.2 + u * 0.14) continue; const cam = gur(x / 60, y / 40 + 9) > 0.5; ek(y, () => agac(t, Math.round(x), Math.round(y), b, cam, (r() - 0.5) * 0.12)); }
  n.sort((a, b) => a[0] - b[0]); for (const [, f] of n) f();
  // Uzaktan öne ışık/gölge bulutları ve altın pus
  for (let y = 130; y < 292; y++) for (let x = 0; x < W; x++) { const g = fbm(x / 110 + 5, y / 40 + 3); if (g < 0.42) karis(t, x, y, '#17110c', (0.42 - g) * 2.6); else if (g > 0.6) karis(t, x, y, '#f0c868', (g - 0.6) * 0.7); }
  for (const [x, y] of [[250, 108], [259, 104], [268, 107], [350, 142], [470, 118]]) t.sprite(x, y, ['#...#', '.#.#.', '..#..'], { '#': '#24160d' });
  // Ön: üzerinde durduğumuz sur (koyu, sade)
  for (let y = 286; y < H; y++) for (let x = 0; x < W; x++) {
    const m = mod(x - 8, 44), dis = m < 26; if (y < 298 && !dis) continue;
    const ust = dis ? 286 : 298, s = Math.floor((y - 286) / 9), bx = mod(x + (s % 2) * 13, 26), dz = mod(y - 286, 9) === 8 || bx === 0;
    t.px(x, y, y < ust + 2 ? (y === ust ? '#8a6a40' : '#5a4128') : dis && y < 298 && m === 25 ? '#5a4128' : dz ? '#120a06' : ton(['#1b0f09', '#24160d', '#2e1d12', '#3b2718'], 0.75 - (y - 286) / 90 + (ozet(Math.floor((x + (s % 2) * 13) / 26), s) - 0.5) * 0.3 + (gur(x / 3, y / 2) - 0.5) * 0.3, x, y));
  }
  azalt(t, 220); return t;
}

module.exports = { sahne, zemin: '#1b0f09', perde: '42, 24, 16', yol: ['#a98450', '#5a4128', '#241509'] };
