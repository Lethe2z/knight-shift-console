'use strict';
// Orman sahnesi: dev ağaçların dibinden bakış; ufuk yok, gövdeler tuvalin üstüne taşar. Solda kovuğu ışıyan yaşlı ağaç
// ve baykuş, sağda ışık huzmeleri altında şelale, yosunlu kaya ve geyik; önde devrik kütük, mantarlar, eğreltiler.
const { Tuval, rng, BAYER } = require('../canvas');
const W = 640, H = 360, ZEMIN = 288;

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

const SIS = ['#06140b', '#0a2413', '#10381d', '#19522a', '#2a7038', '#4a9247', '#7db85a', '#b8d877', '#e6f2a8'];
const YAP = ['#04100a', '#08210f', '#0f3a1a', '#1a5a28', '#2f8038', '#5caa45', '#a3d65a', '#e0f29a'];
const KABUK = ['#080a06', '#14140b', '#252112', '#3c331c', '#5a4a2a', '#7e6b3e', '#aa9a5e'];
const TAS = ['#08120d', '#12221a', '#203629', '#35503c', '#567454', '#8ba372'];
const SU = ['#0d3a38', '#17605a', '#2a9088', '#5cc4b0', '#a8ecd2', '#f0fff0'];
const SARI = ['#6a3a10', '#b8701c', '#f0b03a', '#ffe08a', '#fff8d8'];
const ISIK = { x: 432, y: 150 };

const sirt = (n, x) => { for (let i = 0; i < n.length - 1; i++) if (x >= n[i][0] && x <= n[i + 1][0]) { const u = (x - n[i][0]) / (n[i + 1][0] - n[i][0]); return n[i][1] + (n[i + 1][1] - n[i][1]) * (1 - Math.cos(u * Math.PI)) / 2; } return n[n.length - 1][1]; };

// ---- Bitki parçaları ----
// Yaprak öbeği: küre gibi aydınlanan küçük eğik yapraklar; gx: ışığın yönü (-1 sol, 1 sağ)
function yaprak(t, cx, cy, rx, ry, r, k = 1, gx = 1, p = YAP) {
  const n = Math.round(rx * ry * 0.8);
  for (let q = 0; q < n; q++) {
    const a = r() * 6.283, d = Math.sqrt(q / n), i = Math.cos(a) * d * rx, j = Math.sin(a) * d * ry; if (d > 0.88 && r() < 0.4) continue;
    const v = (0.42 + (i / rx) * 0.24 * gx - (j / ry) * 0.3 + (r() - 0.5) * 0.3) * k, m = Math.max(0, Math.min(p.length - 1, Math.floor(v * p.length))), x = Math.round(cx + i), y = Math.round(cy + j), s = r() < 0.5 ? 1 : -1;
    t.px(x, y, p[m]); t.px(x + s, y, p[m]); t.px(x + s, y + 1, p[Math.max(0, m - 1)]); t.px(x + 2 * s, y + 1, p[Math.max(0, m - 1)]);
  }
}
// Kalınlığı değişen, kabuklu gövde ya da dal; isik: ışık alan yan (1 sağ, -1 sol)
function dal(t, n, k0, k1, p = KABUK, isik = 1, k = 1) {
  for (let s = 0; s < n.length - 1; s++) {
    const [x0, y0] = n[s], [x1, y1] = n[s + 1], L = Math.hypot(x1 - x0, y1 - y0) || 1;
    for (let q = 0; q <= L; q += 0.5) {
      const u = (s + q / L) / (n.length - 1), g = k0 + (k1 - k0) * u, x = x0 + (x1 - x0) * (q / L), y = y0 + (y1 - y0) * (q / L), nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
      for (let w = -g / 2; w <= g / 2; w += 0.5) { const X = Math.round(x + nx * w), Y = Math.round(y + ny * w), m = (w / g) * (nx * isik - ny * 0.8); t.px(X, Y, ton(p, (0.4 + m * 0.75 + (Math.sin(w * 1.9 + q * 0.12) > 0.55 ? -0.14 : 0)) * k, X, Y)); }
    }
  }
}
function egrelti(t, x, y, b, r, p = YAP, k = 1) {
  for (const a of [-2.75, -2.35, -1.95, -1.57, -1.2, -0.8, -0.4]) {
    const L = b * (0.8 + r() * 0.35);
    for (let q = 0; q < L; q++) {
      const u = q / L, px = x + Math.cos(a) * q * 1.05, py = y + Math.sin(a) * q + u * u * L * 0.55, g = Math.round((1 - u) * b * 0.2 + 0.4);
      const c = p[Math.max(0, Math.min(p.length - 1, Math.round((3 + u * 2.4 + (Math.cos(a) > 0 ? -0.4 : 0.5)) * k)))];
      t.px(px, py, p[Math.min(p.length - 1, Math.round(5 * k))]); if (q % 2) for (let w = 1; w <= g; w++) { t.px(px + w * 0.5, py + w, c); t.px(px - w * 0.3, py - w, c); }
    }
  }
}
function mantar(t, x, y, h, w, p, isilti) { // y: taban
  const sap = Math.max(1, Math.round(w * 0.16)), by = y - h;
  for (let j = 0; j < h; j++) for (let i = -sap; i <= sap; i++) t.px(x + i + Math.round(Math.sin(j / h * 2) * 1), y - j, ton(['#6a6244', '#a89c6c', '#e0d6a0', '#fff8d8'], 0.75 - (i / (sap + 1)) * 0.3 - (j / h) * 0.3, x + i, y - j));
  const ch = Math.max(3, Math.round(w * 0.55));
  for (let j = 0; j <= ch; j++) { const g = Math.round((w / 2) * Math.sqrt(1 - ((ch - j) / (ch + 0.5)) ** 2)); for (let i = -g; i <= g; i++) t.px(x + i + 1, by - ch + j + 1, ton(p, 0.85 - (j / ch) * 0.5 + (i / (g + 1)) * 0.16, x + i, by + j)); }
  const g = Math.round(w / 2); for (let i = -g + 1; i < g; i++) t.px(x + i + 1, by + 2, i % 2 ? p[0] : isilti ? p[4] : '#a89c6c');
  if (w > 7) for (const [i, j] of [[-0.25, 0.45], [0.12, 0.25], [0.3, 0.6], [-0.05, 0.7]]) { t.kutu(Math.round(x + i * w), Math.round(by - ch + j * ch + 1), w > 14 ? 2 : 1, w > 14 ? 2 : 1, '#fff8d8'); }
}
const KIRMIZI = ['#4a1210', '#8e2418', '#d0442a', '#f07a48', '#ffc090'], ISIYAN = ['#0f5a50', '#1f9a80', '#4adcb0', '#a8f6d2', '#f0fff0'], KAHVE = ['#3a2210', '#6a4420', '#a06e34', '#cf9e58', '#f0d08a'];
function ot(t, x, y, h, p, r) { const e = (r() - 0.5) * h * 0.9; for (let j = 0; j < h; j++) t.px(x + e * (j / h) ** 2, y - j, p[Math.min(p.length - 1, 2 + Math.floor((j / h) * 3.4))]); }
function sarmasik(t, x, y, L, r, k = 1) { for (let j = 0; j < L; j++) { const X = x + Math.round(Math.sin(j * 0.09 + x) * 2); t.px(X, y + j, YAP[Math.round(2 * k)]); if (j % 3 === 0) { const s = j % 2 ? 1 : -1; t.px(X + s, y + j, YAP[Math.round(4 * k)]); t.px(X + 2 * s, y + j + 1, YAP[Math.round(3 * k)]); if (r() < 0.4) t.px(X + s, y + j - 1, YAP[Math.round(5 * k)]); } } }

// ---- Uzak gövdeler: sisin içinde açık, yaklaştıkça koyu ----
function uzakGovde(t, x, w, taban, p, r) {
  const e = (r() - 0.5) * 16, f = r() * 6;
  for (let y = 0; y <= taban; y++) {
    const u = y / taban, kok = Math.max(0, (u - 0.86) / 0.14) ** 2 * w * 0.8, g = w * (0.4 + u * 0.12) + kok, cx = x + e * (1 - u) + Math.sin(y * 0.02 + f) * 2, yon = x < ISIK.x ? 1 : -1;
    for (let i = -Math.round(g); i <= Math.round(g); i++) { const m = (i / g) * yon; t.px(cx + i, y, m > 0.72 ? p[2] : (Math.floor(i + Math.sin(y * 0.06 + i) * 1.5) + 90) % 5 === 0 ? p[0] : m > 0.1 ? p[1] : p[0]); }
  }
  for (let k = 0; k < 3; k++) { const y = 96 + r() * 80, s = r() < 0.5 ? 1 : -1, L = 14 + r() * 20; for (let q = 0; q < L; q++) { const g = Math.round((1 - q / L) * w * 0.13); t.kutu(Math.round(x + s * (w * 0.4 + q)), Math.round(y - q * 0.55 - g), 1, 1 + g * 2, p[1]); } }
}

// ---- Kahraman ağaç ----
function yasliAgac(t, r) {
  const sol = [[0, 122], [60, 124], [140, 122], [200, 112], [244, 98], [272, 78], [290, 48]], sag = [[0, 208], [60, 206], [140, 210], [200, 220], [244, 236], [270, 256], [290, 292]];
  const kenar = (n, y) => { for (let i = 0; i < n.length - 1; i++) if (y >= n[i][0] && y <= n[i + 1][0]) return n[i][1] + (n[i + 1][1] - n[i][1]) * ((y - n[i][0]) / (n[i + 1][0] - n[i][0])); return n[n.length - 1][1]; };
  // dallar (gövdenin arkasından)
  dal(t, [[196, 128], [226, 112], [252, 108], [284, 92], [308, 88]], 17, 5); dal(t, [[204, 176], [228, 166], [250, 164], [274, 158]], 10, 4); dal(t, [[132, 132], [104, 112], [82, 108], [56, 92]], 16, 6);
  for (let y = 0; y <= 290; y++) {
    const a = kenar(sol, y) + Math.sin(y * 0.11) * 1.5, b = kenar(sag, y) + Math.sin(y * 0.09 + 1) * 1.5, w = b - a;
    for (let x = Math.round(a); x <= b; x++) {
      const u = Math.max(0, (x - a) / w), oluk = Math.sin(u * 34 + Math.sin(y * 0.035 + u * 5) * 2.2 + Math.sin(y * 0.11) * 0.5), kok = y > 225 ? Math.sin(u * 17) * ((y - 225) / 65) * 0.24 : 0;
      let v = 0.13 + u ** 1.6 * 0.5 + (oluk > 0.62 ? 0.12 : oluk < -0.55 ? -0.16 : 0) + kok + (u > 0.95 ? 0.18 : 0) + (kare(x * 3 + y * 71) > 0.93 ? 0.09 : 0);
      if (y > 268 && Math.sin(u * 17) < -0.72 && y > 262 + (1 + Math.sin(u * 17)) * 60) continue;
      t.px(x, y, ton(KABUK, v, x, y));
    }
  }
  // budaklar
  for (const [x, y, g] of [[140, 160, 7], [196, 150, 5], [150, 108, 5]]) for (let j = -g; j <= g; j++) for (let i = -g; i <= g; i++) { const d = Math.hypot(i, j * 0.75); if (d <= g) t.px(x + i, y + j, KABUK[d < g * 0.35 ? 0 : Math.floor(d) % 2 ? 2 : i > 0 ? 5 : 3]); }
  // kovuk: içi sıcak ışıklı
  const kx = 170, ky = 226;
  for (let j = -31; j <= 31; j++) for (let i = -23; i <= 23; i++) {
    const d = Math.hypot(i / 21, j / 30) + Math.sin(Math.atan2(j, i) * 5) * 0.035; if (d > 1.08) continue;
    if (d > 0.8) t.px(kx + i, ky + j, ton(KABUK, 0.42 + (i / 21) * 0.3 - (j / 30) * 0.3 + (d < 0.86 ? 0.22 : 0), kx + i, ky + j));
    else t.px(kx + i, ky + j, ton(['#140c06', '#33200c', '#6a4414', '#b07a22', '#e8b44a', '#ffe08a'], 0.92 - Math.hypot(i / 20, (j - 13) / 32) * 0.95 + (Math.sin(i * 1.3 + j * 0.1) > 0.7 ? -0.1 : 0), kx + i, ky + j));
  }
  // kovuğun içi: mantarlar ve palamut yığını
  mantar(t, 163, 249, 13, 13, SARI, 1); mantar(t, 175, 250, 8, 9, SARI, 1); mantar(t, 155, 249, 6, 7, SARI, 1);
  for (const [i, j] of [[180, 248], [183, 249], [181, 245], [185, 247]]) { t.kutu(i, j, 3, 3, '#8a5a24'); t.kutu(i, j - 1, 3, 1, '#4a2e12'); t.px(i + 2, j, '#d09a4a'); }
  // yosun ve raf mantarları
  for (let k = 0; k < 900; k++) { const y = 60 + r() ** 0.7 * 228, a = kenar(sol, y), b = kenar(sag, y), x = a + r() ** 1.7 * (b - a) * 0.6; if (Math.hypot((x - kx) / 23, (y - ky) / 32) < 1.06 || Math.sin(x * 0.13) + Math.sin(y * 0.07 + x * 0.05) < 0.25) continue; t.px(x, y, YAP[2 + Math.floor(r() * 3)]); t.px(x + 1, y, YAP[3]); if (r() < 0.2) t.px(x, y - 1, YAP[5]); }
  for (const [x, y, w] of [[204, 146, 13], [206, 157, 17], [207, 168, 12], [126, 193, 12], [120, 204, 15]]) for (let j = 0; j < 7; j++) { const g = Math.round(w / 2 * [0.5, 0.8, 1, 1, 0.85, 0.6, 0.3][j]); for (let i = -g; i <= g; i++) t.px(x + i, y + j, j < 2 ? KAHVE[3] : j === 2 ? KAHVE[2] : j === 3 ? KAHVE[4] : KAHVE[i % 2 ? 1 : 0]); }
}
const kare = (n) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v); };
function baykus(t, x, y) { t.sprite(x, y, ['.o.........o.', '.oo.ooooo.oo.', '.obooabaoobo.', '.obbbbabbbbo.', 'obyyybabyyybo', 'obykybabykybo', 'obyyybnbyyybo', '.obbbnnnbbbo.', 'odabccccccbao', 'oddbcbcbcbabo', 'oddaccccccabo', 'oddabcbcbaabo', '.oddacccaabo.', '.odddabaabbo.', '..oddaaabbo..', '...oonoonoo..', '....ddddd....', '.....odd.....', '.....od......'], { o: '#140f08', b: '#8e6e3c', a: '#5e4524', d: '#38290f', c: '#d6bc80', y: '#ffd84a', k: '#0a0a06', n: '#f0a030' }); }
function geyik(t, x, y) { // y: ayak tabanı; sola bakar
  const P = ['#1a0f06', '#3a2210', '#613a1a', '#8e5a2a', '#c48a48', '#f6d488'];
  const leke = (cx, cy, rx, ry, v = 0) => { for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) if ((i / rx) ** 2 + (j / ry) ** 2 <= 1.05) t.px(x + cx + i, y + cy + j, ton(P, 0.46 + v - (j / ry) * 0.36, x + cx + i, y + cy + j)); };
  const kol = (n, a, b, v) => dal(t, n.map(([i, j]) => [x + i, y + j]), a, b, P, -1, v);
  kol([[12, -20], [15, -12], [12, -7], [13, 0]], 4, 2, 0.55); kol([[-10, -20], [-9, -10], [-10, 0]], 3.5, 2, 0.55);
  leke(1, -27, 17, 8); leke(13, -26, 8, 9); leke(-11, -27, 8, 10);
  kol([[17, -23], [20, -12], [17, -7], [18, 0]], 5, 2, 0.95); kol([[-14, -21], [-15, -10], [-14, 0]], 4, 2, 1);
  kol([[-11, -28], [-17, -38], [-20, -47]], 13, 7, 1.05); leke(-22, -49, 5, 4, 0.05); kol([[-23, -49], [-31, -45]], 6, 3.5, 1.05);
  t.kutu(x - 33, y - 47, 2, 2, '#140a04'); t.px(x - 24, y - 50, '#0a0604'); t.px(x - 24, y - 51, P[5]); kol([[-18, -51], [-12, -54]], 3, 1.4, 1.1);
  kol([[20, -30], [23, -26]], 4, 2, 1.3); for (const x1 of [-15, -11, 12, 17]) t.kutu(x + x1 - (x1 < 0 ? 0 : -1), y - 1, 3, 2, '#140a04');
  for (let k = 0; k < 9; k++) t.px(x - 4 + k * 2.3, y - 31 + (k % 3), '#f0d8a0');
  for (let j = 0; j < 11; j++) t.px(x - 19 + j * 0.5, y - 40 + j, '#e8c890'); // boyun tüyü
  // çatallı boynuzlar
  const B = ['#7a5c30', '#c8a868', '#fff0c0'];
  for (const [ox, s, c] of [[-19, 1, 0], [-22, -1, 1]]) {
    const g = [[ox, -53], [ox + 4 * s, -60], [ox + 11 * s, -66], [ox + 14 * s, -75], [ox + 11 * s, -83]];
    for (let i = 0; i < 4; i++) { t.cizgi(x + g[i][0], y + g[i][1], x + g[i + 1][0], y + g[i + 1][1], B[1 + c]); t.cizgi(x + g[i][0] + 1, y + g[i][1], x + g[i + 1][0] + 1, y + g[i + 1][1], B[c]); }
    for (const [i, dx, dy] of [[1, -4 * s, -6], [2, -1 * s, -10], [3, 7 * s, -6], [2, 8 * s, -3]]) { t.cizgi(x + g[i][0], y + g[i][1], x + g[i][0] + dx, y + g[i][1] + dy, B[1 + c]); }
  }
}
function kaya(t, x, y, w, h, r) { for (let j = 0; j < h; j++) { const g = Math.round((w / 2) * (1 - ((h - j) / (h + 1)) ** 3) ** 0.6); for (let i = -g; i <= g; i++) { const f = Math.floor((x + i + j * 0.6) / 9) + Math.floor((y + j - i * 0.2) / 7) * 5; t.px(x + i, y - h + j, j < 3 + kare(x + i) * 3 ? ton(YAP, 0.78 - j * 0.09 + (kare(i * 7 + j) - 0.5) * 0.2, x + i, y + j) : ton(TAS, 0.8 - (j / h) * (h < 22 ? 0.2 : 0.44) + (kare(f) - 0.5) * 0.3 - Math.abs(i / (g || 1)) * 0.16, x + i, y + j)); } } }

function sahne() {
  const t = new Tuval(W, H), r = rng(71);
  // ışıklı sis
  for (let y = 0; y < ZEMIN + 6; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(SIS, 0.74 - Math.hypot((x - ISIK.x) / 330, (y - ISIK.y) / 215) * 0.72, x, y));
  // uzak gövde katmanları
  const K = [['#4a9247', '#5ca24c', '#7db85a'], ['#2a7038', '#367f3e', '#5c9e4c'], ['#174a27', '#205a2e', '#3f8440'], ['#0c2c17', '#13391d', '#2a6a34']];
  const D = [[[250, 8], [288, 6], [322, 9], [352, 6], [391, 7], [418, 6], [457, 8], [486, 6], [520, 9], [552, 6]], [[232, 12], [306, 14], [374, 11], [470, 12], [534, 15], [574, 12]], [[20, 20], [62, 18], [264, 20], [338, 19], [508, 18], [604, 22]], [[4, 30], [84, 24], [560, 32], [632, 34]]];
  D.forEach((l, k) => {
    for (const [x, w] of l) uzakGovde(t, x, w, 226 + k * 14, K[k], r);
    for (let x = 0; x < W; x += 3) { const y0 = 214 + k * 14 + Math.round(Math.sin(x * 0.05 + k * 2) * 5 + Math.sin(x * 0.17) * 2); for (let i = 0; i < 3; i++) t.kutu(x + i, y0 - (kare(x + i + k * 99) * 4 | 0), 1, ZEMIN + 8 - y0, K[k][0]); if (kare(x + k) < 0.5) yaprak(t, x, y0, 5 + k, 4 + k, r, 1, x < ISIK.x ? 1 : -1, [K[k][0], K[k][0], K[k][1], K[k][2]]); }
    for (let i = 0; i < 26; i++) { const x = r() * W; if (Math.abs(x - ISIK.x) > 50 + k * 28 || k < 1) yaprak(t, x, 60 - k * 7 + r() * 36, 26, 13, r, 1, x < ISIK.x ? 1 : -1, [K[k][0], K[k][0], K[k][1], K[k][2]]); }
    if (k < 3) for (let y = 170; y < 262; y++) for (let x = 0; x < W; x++) if (Math.max(0, 1 - Math.hypot((x - ISIK.x) / 230, (y - 224) / 40)) * 0.34 > esik(x, y)) t.px(x, y, SIS[5 - k + (x % 2 & y & 1)]);
  });
  // kaya basamağı ve şelale
  kaya(t, 384, 262, 70, 78, r); kaya(t, 350, 266, 66, 84, r); kaya(t, 326, 274, 50, 52, r); kaya(t, 408, 276, 52, 50, r); kaya(t, 470, 280, 150, 42, r); kaya(t, 310, 280, 34, 26, r);
  // üst göz: kayanın sırtındaki dere ağzı, iki basamaklı döküş
  for (let y = 184; y < 272; y++) {
    const alt = y > 226, g = (alt ? 13 + (y - 226) * 0.1 : 8 + (y - 184) * 0.07) + kare(y >> 2) * 2 - (y < 187 ? (187 - y) * 2 : 0), cx = (alt ? 370 : 366) + Math.sin(y * 0.08);
    for (let x = Math.round(cx - g); x <= cx + g; x++) {
      const kopuk = y < 187 || (alt && y - 227 < 2 + kare(x * 5) * 3) || y > 264 - kare(x * 3) * 7, v = 0.6 + Math.sin(x * 1.7) * 0.18 + Math.sin(x * 0.7 + y * 0.09) * 0.16 + (kare(x * 31 + (y + (kare(x) * 9 | 0) >> 3) * 7) - 0.5) * 0.34 - (Math.abs(x - cx) / g) ** 2 * 0.3;
      t.px(x, y, ton(SU, kopuk ? 0.86 + kare(x + y * 9) * 0.14 : v, x, y));
    }
  }
  // suyu iki yandan saran yosunlu taşlar
  for (const [x, y, w, h] of [[353, 196, 16, 13], [381, 199, 18, 15], [350, 233, 20, 14], [392, 238, 20, 16], [377, 214, 9, 5], [362, 246, 10, 6], [345, 268, 26, 19], [398, 272, 28, 20], [330, 276, 22, 13], [418, 278, 24, 13]]) kaya(t, x, y, w, h, r);
  for (const [x, y] of [[346, 184], [388, 186], [342, 221], [400, 224], [334, 252], [410, 254]]) egrelti(t, x, y, 9, r);
  // gölet
  for (let y = 264; y < ZEMIN + 4; y++) { const g = 20 + (y - 264) * 3.1; for (let x = Math.round(366 - g * 0.9); x <= 366 + g * 0.8; x++) t.px(x, y, ton(SU, 0.34 + Math.sin(y * 1.9 + x * 0.09) * 0.14 - (y - 264) / 90 + (Math.hypot(x - 369, (y - 268) * 3) < 24 ? 0.4 : 0), x, y)); }
  for (let k = 0; k < 90; k++) { const a = r() * 3.14, d = r() * 19; t.px(369 + Math.cos(a) * d * 1.2, 270 - Math.sin(a) * d * 0.5, SU[4 + k % 2]); }
  geyik(t, 468, 239);
  // ışık huzmeleri
  for (let y = 0; y < 284; y++) for (let x = 230; x < 620; x++) { const a = (x - 500) / (y + 170), b = Math.sin(a * 21 + 0.8) + Math.sin(a * 47) * 0.5; if (b < 0.45 || a > 0.32 || a < -0.62) continue; const c = t.al(x, y); if (Math.min(1, (b - 0.45) * 2.2) * (0.85 - y / 560) > esik(x, y)) t.px(x, y, kar(c, '#eaf4a4', 0.24)); }
  // yakın zemin
  const yer = (x) => sirt([[0, 270], [90, 278], [250, 281], [310, 286], [366, 290], [430, 284], [520, 274], [600, 268], [640, 266]], x) + Math.sin(x * 0.23) * 1.3;
  for (let x = 0; x < W; x++) { const y0 = Math.round(yer(x)); for (let y = y0; y < 300; y++) t.px(x, y, ton(YAP, (y < y0 + 2 ? 0.68 : 0.5 - (y - y0) / 40) - Math.min(0.2, Math.abs(x - 410) / 1100) + (kare(x * 3 + y * 17) - 0.5) * 0.16, x, y)); }
  yasliAgac(t, r); baykus(t, 246, 143);
  isit(t, 172, 238, 58, 48, '#ffcf5a', 0.42); isit(t, 176, 290, 62, 13, '#ffcf5a', 0.5);
  // sağda yarım görünen yakın gövde
  dal(t, [[606, 292], [596, 250], [592, 180], [598, 90], [592, 0]], 62, 44, KABUK, -1, 0.85); dal(t, [[592, 268], [572, 284], [546, 291]], 16, 5, KABUK, -1); dal(t, [[590, 150], [564, 126], [540, 118], [516, 102]], 13, 4, KABUK, -1);
  for (let k = 0; k < 420; k++) { const y = 60 + r() * 226, x = 574 + r() ** 1.5 * 50; if (Math.sin(x * 0.2) + Math.sin(y * 0.06) > 0.1) { t.px(x, y, YAP[2 + k % 3]); t.px(x + 1, y, YAP[3]); } }
  for (const [x, y, L] of [[578, 60, 150], [590, 40, 190], [608, 60, 130]]) sarmasik(t, x, y, L, r);
  // tepe yaprakları: üstte koyu tavan, ışığa yakın kenarları parlak
  for (let k = 0; k < 150; k++) { const x = r() * W, u = Math.min(1, Math.abs(x - 430) / 200), y = r() * (34 + u * 52), a = 20 + r() * 14; yaprak(t, x, y, a, a * 0.55, r, 0.5 + (y / 90) * 0.42, x < 430 ? 1 : -1); }
  for (const [x, y, a, b] of [[296, 84, 26, 12], [270, 96, 22, 10], [314, 94, 18, 9], [242, 98, 22, 11], [282, 152, 13, 7], [268, 146, 9, 5], [516, 98, 22, 10], [536, 112, 20, 9], [500, 106, 14, 7], [66, 94, 34, 15], [96, 100, 26, 12], [40, 104, 30, 14]]) yaprak(t, x, y, a, b, r, 1.08, x < 430 ? 1 : -1);
  for (const [x, y, L] of [[116, 96, 60], [226, 106, 38], [238, 104, 26], [294, 92, 46], [306, 96, 30], [534, 116, 50], [524, 112, 28], [88, 108, 44], [330, 80, 34]]) sarmasik(t, x, y, L, r);
  // devrik kütük
  for (let x = 452; x <= 566; x++) { const cy = 277 - (x - 452) * 0.05, g = 10; for (let j = -g; j <= g; j++) t.px(x, cy + j, ton(KABUK, 0.6 - (j / g) * 0.42 + (Math.sin(j * 1.8 + Math.sin(x * 0.08) * 1.4) > 0.6 ? -0.16 : 0), x, cy + j)); for (let j = 0; j < 4 + Math.sin(x * 0.3) * 2 + kare(x) * 3; j++) t.px(x, cy - g + j, ton(YAP, 0.8 - j * 0.09, x, cy + j)); }
  for (let j = -10; j <= 10; j++) for (let i = -6; i <= 6; i++) { const d = Math.hypot(i / 6, j / 10); if (d <= 1.04) t.px(452 + i, 277 + j, d > 0.84 ? KABUK[4] : ['#8a6e3c', '#c8a868', '#a88850'][Math.floor(d * 9) % 3]); } t.px(452, 277, '#4a3618');
  dal(t, [[498, 268], [504, 256], [502, 248]], 6, 3); yaprak(t, 503, 246, 7, 4, r, 1.1, -1);
  mantar(t, 516, 264, 9, 12, KIRMIZI); mantar(t, 526, 264, 5, 8, KIRMIZI); mantar(t, 480, 266, 5, 8, KAHVE); mantar(t, 474, 267, 3, 6, KAHVE);
  t.sprite(536, 255, ['.........y.y', '..aaa....oo.', '.abbba..oooo', 'abaabbaoooo.', 'abababbooo..', 'abbabbaooo..', '.aabbaoooo..', 'oooooooooo..'], { a: '#8a5a2c', b: '#d8a058', o: '#c8b888', y: '#e8dcb0' }, true); // salyangoz
  // ön plan: mantar öbekleri, eğreltiler, otlar, çiçekler
  for (let k = 0; k < 330; k++) { const x = r() * W; if (Math.abs(x - 366) < 52) continue; ot(t, x, yer(x) + 6 + r() * 5, 5 + r() * 9, YAP, r); }
  for (const [x, y, b] of [[72, 282, 24], [112, 288, 17], [30, 280, 28], [308, 288, 18], [428, 288, 17], [562, 288, 20], [606, 284, 28], [240, 289, 13]]) egrelti(t, x, y, b, r);
  for (const [x, y, h, w] of [[278, 289, 21, 22], [294, 290, 12, 15], [264, 290, 10, 12], [303, 291, 6, 8]]) mantar(t, x, y, h, w, KIRMIZI);
  for (const [x, y, h, w] of [[96, 289, 17, 14], [106, 290, 10, 10], [87, 290, 8, 8], [418, 290, 13, 12], [409, 291, 8, 8], [581, 290, 14, 13], [592, 291, 8, 9]]) mantar(t, x, y, h, w, ISIYAN, 1);
  for (const x of [97, 414, 585]) isit(t, x, 278, 32, 24, '#4adcb0', 0.42);
  for (let k = 0; k < 40; k++) { const x = r() * W, y = yer(x) + 3 + r() * 7; if (Math.abs(x - 366) < 52) continue; const c = ['#fff8d8', '#ffe08a', '#c8b0f0'][k % 3]; t.px(x - 1, y, c); t.px(x + 1, y, c); t.px(x, y - 1, c); t.px(x, y + 1, c); t.px(x, y, '#f0b03a'); }
  // toprak: koyu, kökler ve taşlar
  for (let y = 291; y < H; y++) for (let x = 0; x < W; x++) if (y > 292 + kare(x) * 4 + Math.sin(x * 0.12) * 1.5) t.px(x, y, ton(['#040805', '#070f08', '#0c190d', '#142613', '#1e3619'], 0.94 - (y - 291) / 44 + (kare(x * 13 + y * 57) - 0.5) * 0.2, x, y));
  for (let k = 0; k < 16; k++) { let x = r() * W, y = 296; const e = (r() - 0.5) * 1.6; for (let q = 0; q < 16 + r() * 22; q++) { t.px(x, y, '#2a2613'); if (q < 12) t.px(x + 1, y, '#1a180c'); x += e + Math.sin(q * 0.5) * 0.7; y += 0.9; } }
  for (let k = 0; k < 26; k++) { const x = r() * W, y = 302 + r() * 44, g = 1 + Math.floor(r() * 3); t.kutu(Math.round(x) - g, Math.round(y), g * 2 + 1, g + 1, '#0f1d13'); t.kutu(Math.round(x) - g + 1, Math.round(y), g * 2 - 1, 1, '#1c3020'); }
  // ateşböcekleri ve ışık tozu
  for (let k = 0; k < 46; k++) { const x = Math.round(90 + r() * 460), y = Math.round(112 + r() * 168); isit(t, x, y, 4, 4, '#e0f29a', 0.7); t.px(x, y, '#fff8d8'); if (k % 3 === 0) t.px(x + 1, y, '#ffe08a'); }
  azalt(t, 248);
  return t;
}

module.exports = { sahne, zemin: '#06140b', perde: '11, 26, 16', yol: ['#2f8038', '#3c331c', '#14140b'] };
