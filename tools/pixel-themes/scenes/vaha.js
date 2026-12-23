'use strict';
// Çöl vahası: çinili bir köşkün revakından bakış. Atnalı kemerlerin solunda palmiyeler, çadır ve su içen develer,
// sağında turkuaz kubbeli saray ile yansıması; önde halı, çay sinisi, tavus kuşu ve pirinç fenerler.
const { Tuval, rng, BAYER } = require('../canvas');
const W = 640, H = 360;

// ---- Renk, ışık ve doku yardımcıları ----
const ayir = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const birles = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const kar = (a, b, u) => { const p = ayir(a), q = ayir(b); return birles(p.map((v, i) => v + (q[i] - v) * u)); };
const esik = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
const sin = Math.sin, sinir = (v, a, b) => Math.max(a, Math.min(b, v));
// 0..1 değeri rampaya çevirir; yalnız iki ton arasındaki dar bölge taranır
function ton(rampa, v, x, y) {
  const k = sinir(v, 0, 0.999) * (rampa.length - 1), n = Math.floor(k), f = (k - n - 0.5) * 1.9 + 0.5;
  return rampa[n + (f > esik(x, y) ? 1 : 0)];
}
function karma(x, y) { let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
// Yumuşak değer gürültüsü 0..1
function gur(x, y) {
  const a = Math.floor(x), b = Math.floor(y), u = (x - a) ** 2 * (3 - 2 * (x - a)), v = (y - b) ** 2 * (3 - 2 * (y - b));
  const p = karma(a, b), q = karma(a + 1, b), r = karma(a, b + 1), s = karma(a + 1, b + 1);
  return (p + (q - p) * u) * (1 - v) + (r + (s - r) * u) * v;
}
const bulanik = (x, y) => gur(x, y) * 0.55 + gur(x * 2.1 + 9, y * 2.1) * 0.3 + gur(x * 4.3, y * 4.3 + 5) * 0.15;
// Elips biçimli ışık halesi: alttaki pikselleri renge doğru çeker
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
// Kırık çizgi üzerinde yumuşak ara değer: n = [[x, y], ...]
function sirt(n, x) {
  if (x <= n[0][0]) return n[0][1];
  for (let i = 0; i < n.length - 1; i++) if (x <= n[i + 1][0]) { const u = (x - n[i][0]) / (n[i + 1][0] - n[i][0]); return n[i][1] + (n[i + 1][1] - n[i][1]) * ((1 - Math.cos(u * Math.PI)) / 2); }
  return n[n.length - 1][1];
}
const GOK = ['#123c46', '#1d5a60', '#3a7f7c', '#79a084', '#c4ac74', '#e8a458', '#f2b868'];
const KUM = ['#3a1e10', '#64371a', '#96582a', '#c8823a', '#e8ac58', '#f8d08c'];
const SU = ['#062e32', '#0b4a4c', '#11706c', '#1fa090', '#48d0ba', '#b4f4e0'];
const YESIL = ['#0c1c12', '#183620', '#2a5628', '#4c7c30', '#86a044', '#c8c868'];
const GOVDE = ['#26140c', '#472614', '#744220', '#a86a34', '#d8a058'];
const MERMER = ['#4a2c1c', '#7c5030', '#b07c4c', '#d8a870', '#f0cf98', '#fff0cc'];
const TAS = ['#140b06', '#251509', '#3c220f', '#5c3618', '#865224', '#b87a38'];
const TURK = ['#06282c', '#0c4648', '#146c68', '#1f978a', '#3cc8b2', '#a0f0d8'];
const PIRINC = ['#2a1406', '#5a300e', '#985c1a', '#d8922e', '#ffc860', '#fff2b8'];
const KIL = ['#280f08', '#50200f', '#863a1a', '#b85c2a', '#e08c48', '#ffc080'];
const UFUK = 200, KEMER = [-34, 202, 438, 674], KY = 188, R0 = 92;

// ---- Panorama ----
function palmiye(t, x, y, boy, egim, L, r) {
  for (let j = 0; j <= boy; j++) { const u = j / boy, X = Math.round(x + egim * u * u), g = u < 0.08 ? 3 : u < 0.5 ? 2 : 1.6; for (let i = -Math.round(g); i <= g; i++) t.px(X + i, y - j, ton(GOVDE, 0.55 + (i / g) * 0.32 - (j % 4 === 0 ? 0.3 : 0) + (j % 4 === 1 ? 0.1 : 0), X + i, y - j)); }
  const cx = x + egim, cy = y - boy;
  const y0 = [[-1, -0.1, 1], [1, -0.1, 1], [-0.95, -0.5, 0.9], [0.95, -0.5, 0.9], [-0.5, 0.2, 0.75], [0.5, 0.2, 0.75], [-0.62, -0.85, 0.85], [0.62, -0.85, 0.85], [-0.18, -1, 0.7], [0.25, -1, 0.7], [-0.85, -0.3, 1.05], [0.88, -0.25, 1.05]];
  for (const [dx, dy, k] of y0) { const n = L * k; for (let s = 0; s <= n; s += 0.6) { const u = s / n, X = cx + dx * s, Y = cy + dy * s * 0.75 + u * u * n * 0.72, w = 5.2 * sin(Math.min(1, u * 1.15 + 0.12) * Math.PI) * (L / 26) + 1; for (let q = 0; q < w; q++) for (const yn of [-1, 1]) { const px = X + yn * q * 0.55 * (Math.abs(dy) + 0.25) - dx * q * 0.45, py = Y + q * 0.95 * (yn > 0 ? 1 : 0.35); t.px(px, py, ton(YESIL, 0.7 - q / w * 0.42 - (dy > 0 ? 0.25 : 0) + (dx > 0 ? 0.12 : -0.06) + (Math.round(s) % 3 === 0 ? -0.2 : 0.04), Math.round(px), Math.round(py))); } t.px(X, Y, ton(YESIL, 0.86 - (dy > 0 ? 0.3 : 0) + dx * 0.08, Math.round(X), Math.round(Y))); } }
  for (const s of [-1, 1]) for (let k = 0; k < 14; k++) { const X = cx + s * (2 + r() * 3), Y = cy + 3 + r() * 7; t.px(X, Y, k % 3 ? '#b85c2a' : '#ffc080'); t.px(X, Y + 1, '#863a1a'); }
}
function cali(t, x, y, w, h, r) { for (let k = 0; k < w * 0.9; k++) { const u = r() * 2 - 1, L = h * (1 - u * u * 0.6) * (0.5 + r() * 0.5), e = u * 5; for (let j = 0; j < L; j++) t.px(x + u * w / 2 + e * (j / L) ** 2, y - j, ton(YESIL, 0.2 + (j / L) * 0.55 + (k % 3) * 0.08, Math.round(x + u * w / 2), Math.round(y - j))); } }
const DEVE = ['.................hh.....', '................hhhhh...', '................hhhkhhh.', '................hhrhhh..', '......bbb.......hh.r....', '.....bBBbb......hh......', '....bBBbbbb....hhh......', '...yryryryry..hhh.......', '..brrrrrrrrrbhhhd.......', '.bbrgrgrgrgrbbhd........', '.bbrrrrrrrrrbbb.........', 'd.bByryryryrbbd.........', 'd.bBbbbbbbbbbd..........', 'd.bbbddddddbbd..........', '..bbd.......bd..........', '..b.d......b.d..........', '..b.d......b.d..........', '..b.d......b.d..........', '..b.d......b.d..........', '..bbdd.....bbdd.........'];
const ICEN = ['......bbb...............', '.....bBBbb..............', '....bBBbbbb.............', '...yryryryry............', '..brrrrrrrrrbb..........', '.bbrgrgrgrgrbbhh........', '.bbrrrrrrrrrbbbhh.......', 'd.bByryryryrbbdhhh......', 'd.bBbbbbbbbbbd..hh......', 'd.bbbddddddbbd..hh......', '..bbd.......bd..hhh.....', '..b.d......b.d...hhhh...', '..b.d......b.d...hhkhh..', '..b.d......b.d....rhhhh.', '..b.d......b.d......hh..', '..bbdd.....bbdd.........'];
const DP = { b: '#5c3216', B: '#a0622c', h: '#6e3e1c', d: '#2c160a', k: '#26140c', r: '#a8322a', g: '#3cc8b2', y: '#ffc860' };
function cadir(t, x, y, w, h) {
  const tepe = [[-0.5, 0], [-0.3, 0.86], [-0.02, 0.62], [0.22, 1], [0.5, 0]];
  for (let i = -w / 2; i <= w / 2; i++) {
    const u = i / w; let a = 0; for (let k = 0; k < 4; k++) if (u >= tepe[k][0] && u <= tepe[k + 1][0]) { const e = (u - tepe[k][0]) / (tepe[k + 1][0] - tepe[k][0]); a = tepe[k][1] + (tepe[k + 1][1] - tepe[k][1]) * e - sin(e * Math.PI) * 0.07; }
    const y0 = Math.round(y - 9 - a * (h - 9)); for (let Y = y0; Y <= y; Y++) { const s = Math.floor((i + w) / 7) % 2, et = Y > y - 9; if (et && Math.abs(u + 0.02) < 0.17) { t.px(x + i, Y, ton(['#26100a', '#5a2a12', '#b06a2a', '#ffc860'], 0.75 - Math.abs(u + 0.02) * 3 - (y - Y) / 30, x + i, Y)); continue; } t.px(x + i, Y, ton(s ? KIL : MERMER, 0.62 + u * 0.4 - (Y - y0) / h * 0.24 - (et ? 0.16 : 0), x + i, Y)); } t.px(x + i, y - 9, i % 3 ? '#ffc860' : '#985c1a');
  }
  for (const u of [-0.3, 0.22]) { const X = Math.round(x + u * w), Y = Math.round(y - h - (u < 0 ? -7 : 0)); t.kutu(X, Y - 5, 1, 7, GOVDE[1]); t.kutu(X + 1, Y - 5, 5, 3, '#3cc8b2'); t.px(X + 6, Y - 4, '#3cc8b2'); }
  t.cizgi(x - w / 2, y - 8, x - w / 2 - 9, y + 2, GOVDE[1]); t.cizgi(x + w / 2, y - 8, x + w / 2 + 9, y + 2, GOVDE[1]);
}
function kubbe(t, x, y, R, p) { // soğan kubbe; y: kasnak üstü
  const h = Math.round(R * 1.75); for (let j = 0; j <= h; j++) { const u = j / h, g = R * (u > 0.42 ? Math.cos((u - 0.62) * 1.25) * 1.06 : 0.02 + sin((u / 0.42) * Math.PI / 2) ** 1.7 * 1.0); for (let i = -Math.round(g); i <= g; i++) { const s = sinir(i / Math.max(1, g), -1, 1), d = Math.abs(((Math.asin(s) / Math.PI + 0.5) * 8) % 1 - 0.5); t.px(x + i, y - h + j, ton(p, 0.52 + s * 0.3 + Math.sqrt(1 - s * s) * 0.12 - (d > 0.4 && R > 8 ? 0.16 : 0) - u * 0.08 + (Math.abs(s - 0.4) < 0.1 ? 0.18 : 0), x + i, y - h + j)); } }
  t.kutu(x, y - h - 7, 1, 8, '#ffc860'); t.daire(x, y - h - 2, 1, '#ffc860'); t.px(x - 1, y - h - 7, '#ffc860'); t.px(x + 1, y - h - 7, '#ffc860');
}
function saray(t, x, y, r) {
  const govde = (dx, w, h, k = 0) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + dx + i, y - h + j, ton(MERMER, 0.5 + k + (i / w) * 0.26 - (j / h) * 0.05 + (karma((x + dx + i) >> 2, (y + j) >> 1) - 0.5) * 0.1, x + dx + i, y - h + j)); t.kutu(x + dx - 1, y - h, w + 2, 1, MERMER[5]); t.kutu(x + dx - 1, y - h + 1, w + 2, 1, MERMER[1]); for (let i = 0; i < w; i += 4) { t.kutu(x + dx + i, y - h - 3, 2, 3, MERMER[4]); } for (let i = 0; i < w; i++) t.px(x + dx + i, y - h + 4, (x + i) % 3 ? TURK[3] : PIRINC[4]); };
  const kapi = (dx, w, h, isik) => { for (let j = 0; j < h; j++) { const g = j < w / 2 ? Math.sqrt((w / 2) ** 2 - (w / 2 - j) ** 2) : w / 2 - (j === (w >> 1) + 1 ? 0 : 0.5); for (let i = -Math.round(g); i <= g; i++) t.px(x + dx + i, y - h + j, isik ? ton(['#6a3414', '#b86c24', '#ffb84c', '#ffe08c'], 0.95 - Math.hypot(i / w, (j - h * 0.7) / h) * 1.1, x + dx + i, j) : TAS[2]); } };
  // arka minareler
  for (const [dx, h, g] of [[-56, 82, 3], [56, 82, 3]]) { for (let j = 0; j < h; j++) for (let i = -g; i <= g; i++) t.px(x + dx + i, y - j, ton(MERMER, 0.52 + (i / g) * 0.24 - (j % 14 < 1 ? 0.25 : 0), x + dx + i, y - j)); for (const j of [52, 72]) { t.kutu(x + dx - g - 2, y - j, g * 2 + 5, 2, MERMER[5]); t.kutu(x + dx - g - 1, y - j + 2, g * 2 + 3, 1, MERMER[1]); t.kutu(x + dx - 1, y - j + 6, 2, 5, TAS[2]); } kubbe(t, x + dx, y - h, 4, TURK); }
  govde(-48, 96, 24, -0.06); govde(-34, 68, 38); govde(-19, 38, 50, 0.05);
  for (const dx of [-26, 26]) { for (let i = -7; i <= 7; i++) for (let j = 0; j < 5; j++) t.px(x + dx + i, y - 45 + j, ton(MERMER, 0.6 + i / 26, x + dx + i, j)); kubbe(t, x + dx, y - 45, 7, TURK); }
  for (let i = -15; i <= 15; i++) for (let j = 0; j < 9; j++) t.px(x + i, y - 60 + j, j === 0 ? MERMER[5] : j > 1 && j < 8 && (i + 60) % 6 < 2 ? '#7c4a22' : ton(MERMER, 0.6 + i / 50, x + i, j)); kubbe(t, x, y - 60, 16, TURK);
  for (const dx of [-41, 41]) kubbe(t, x + dx, y - 27, 5, PIRINC);
  // taç kapı: çini çerçeve, ışıklı kemer
  t.kutu(x - 13, y - 43, 27, 43, TURK[1]); for (let j = 0; j < 43; j++) for (let i = -12; i <= 12; i++) if (Math.abs(i) > 9 || j < 5) t.px(x + i, y - 42 + j, (i + j + 40) % 4 === 0 ? PIRINC[4] : (i - j + 80) % 4 === 0 ? TURK[4] : TURK[2]); kapi(0, 17, 34, 1); t.kutu(x - 1, y - 27, 3, 4, '#fff2b8');
  for (const dx of [-42, -31, -22, 22, 31, 42]) kapi(dx, 6, 14, 1); for (const dx of [-29, -22, 22, 29]) { t.kutu(x + dx - 1, y - 31, 3, 6, TAS[2]); t.kutu(x + dx - 1, y - 25, 3, 1, MERMER[5]); }
  for (let i = -58; i <= 58; i++) for (let j = 0; j < 4; j++) t.px(x + i, y + j, j === 0 ? MERMER[5] : j === 3 ? MERMER[1] : MERMER[3]); for (let i = -14; i <= 14; i++) for (let j = 0; j < 7; j++) t.px(x + i, y + j, j % 2 ? MERMER[2] : MERMER[5]);
}

// ---- Revak ----
// Sekiz köşeli yıldızlı çini: turkuaz zemin, altın çizgi, fildişi yıldız
function cini(x, y, v) {
  const a = Math.abs(((x % 24) + 24) % 24 - 12), b = Math.abs(((y % 24) + 24) % 24 - 12), kare = Math.max(a, b), elmas = (a + b) / 1.414, d = Math.min(kare, elmas), a2 = 12 - a, b2 = 12 - b, d2 = Math.min(Math.max(a2, b2), (a2 + b2) / 1.414);
  if (Math.abs(d - 7) < 0.75) return ton(PIRINC, v + 0.18, x, y);
  if (d < 2.2) return ton(PIRINC, v + 0.3, x, y); if (d < 4.2) return ton(TURK, v + 0.24, x, y); if (d < 7) return ton(MERMER, v - 0.02, x, y);
  if (Math.abs(d2 - 4.4) < 0.6) return ton(PIRINC, v + 0.04, x, y); if (d2 < 4.4) return ton(KIL, v + 0.04, x, y);
  return ton(TURK, v - 0.06, x, y);
}
// Açıklığın yarı genişliği (atnalı); kapalıysa -1
function aciklik(y, R = R0) { const d = y - KY; if (d < -R) return -1; if (d <= 20) return Math.sqrt(Math.max(0, R * R - d * d * (d > 0 ? 3.2 : 1))); return Math.sqrt(R * R - 1280); }
function revak(t) {
  const dis = R0 + 17;
  for (let y = 0; y < 272; y++) for (let x = 0; x < W; x++) {
    let c = KEMER[0]; for (const k of KEMER) if (Math.abs(x - k) < Math.abs(x - c)) c = k;
    const dx = x - c, dy = y - KY, a = aciklik(y), rr = Math.hypot(dx, dy);
    if (Math.abs(dx) <= a) { // kemer içi derinliği: sol iç yüzde ışık, sağda gölge
      const b = aciklik(y + 3, R0), ic = dx - 7; if (y < 262 && Math.abs(ic) > b) t.px(x, y, dx < 0 ? ton(MERMER, 0.5 - (a + dx) / 40 + (y % 15 === 0 ? -0.2 : 0), x, y) : ton(TAS, 0.4, x, y)); continue; }
    const isik = 0.35 - Math.hypot(dx, (y - 262)) / 900 - (y < 92 ? (92 - y) / 330 : 0);
    if (y <= KY + 19 && (dy <= 0 ? rr : Math.abs(dx)) <= dis + (dy > 0 ? -2 : 0)) {
      // almaşık kemer taşları + çift altın silme
      const q = (dy <= 0 ? rr : Math.abs(dx) - a + R0) - R0, no = Math.floor((Math.atan2(-dy, dx) + 0.2) / 0.2025), s = ((Math.atan2(-dy, dx) + 0.2) / 0.2025) % 1;
      let k; if (q < 1.6 || q > 15) k = ton(PIRINC, 0.72 + (dx < 0 ? 0.12 : -0.1), x, y); else if (q < 2.8 || q > 13.8) k = TAS[1]; else if (s < 0.055) k = TAS[2]; else k = ton(no % 2 ? KIL : MERMER, (no % 2 ? 0.52 : 0.6) - (q / 14) * 0.18 - dx / 700 + (bulanik(x / 4, y / 4) - 0.5) * 0.24, x, y);
      t.px(x, y, k); continue;
    }
    if (y > KY + 19) { t.px(x, y, ton(TAS, 0.44 + (bulanik(x / 6, y / 6) - 0.5) * 0.24 - (y % 13 === 0 || (x + (Math.floor(y / 13) % 2) * 9) % 18 === 0 ? 0.2 : 0), x, y)); continue; }
    // köşelik çinisi ve üst friz
    if (y >= 74 && y < 80) t.px(x, y, ton(PIRINC, [0.3, 0.92, 0.7, 0.5, 0.2, 0.05][y - 74], x, y));
    else if (y < 74 && y >= 48) t.px(x, y, cini(x + 10, y + 11, isik));
    else if (y < 48) { const s = Math.floor(y / 9), k = Math.abs(((x + (s % 2) * 9) % 18) - 9), e = y % 9; t.px(x, y, y >= 44 ? ton(PIRINC, 0.5 - (y - 44) / 8, x, y) : ton(TAS, 0.62 - s * -0.04 - k / 18 - e / 22 - (44 - y) / 120, x, y)); } // mukarnas
    else t.px(x, y, cini(x - 14, y, isik + 0.02));
  }
  // çift sütunlar ve başlıklar
  for (const x of [84, 320, 556]) {
    for (let j = 0; j < 9; j++) { const g = 27 - Math.round(j * 0.7); for (let i = -g; i <= g; i++) t.px(x + i, KY + 19 + j, j < 2 ? ton(PIRINC, 0.85 - (i / g) * 0.15, x + i, j) : ton(MERMER, 0.62 - j * 0.03 - (i / g) * 0.2 - (Math.abs(i) % 6 === 0 ? 0.22 : 0), x + i, j)); }
    for (const s of [-10, 10]) {
      for (let j = 0; j < 9; j++) { const g = 9 - Math.round(j * 0.45); for (let i = -g; i <= g; i++) t.px(x + s + i, KY + 28 + j, ton(MERMER, 0.66 - j * 0.02 - (i / g) * 0.26 - ((i + j + 40) % 4 === 0 ? 0.25 : 0) - ((i - j + 40) % 4 === 0 ? 0.16 : 0), x + s + i, KY + j)); }
      for (let y = KY + 37; y < 266; y++) for (let i = -5; i <= 5; i++) { const h = y < KY + 39 || y > 262; t.px(x + s + i, y, h ? ton(PIRINC, 0.8 - (i / 5) * 0.3, x + s + i, y) : ton(MERMER, 0.62 - (i / 5) * 0.34 - (i / 5) ** 2 * 0.12 + ((i * 2 + y) % 9 < 1 ? -0.13 : 0), x + s + i, y)); }
    }
    for (let j = 0; j < 9; j++) { const g = 20 + Math.round(j * 0.5); for (let i = -g; i <= g; i++) t.px(x + i, 266 + j, j === 0 ? MERMER[5] : ton(MERMER, 0.5 - j * 0.04 - (i / g) * 0.18, x + i, 266 + j)); }
    for (let y = KY + 28; y < 266; y++) for (let i = -4; i <= 4; i++) t.px(x + i, y, TAS[1]);
  }
}
function fener(t, x, y) { // yıldız delikli pirinç fener; y: üst halka
  for (let j = KY - R0 + 1; j < y; j++) t.px(x, j, j % 3 ? '#985c1a' : '#ffc860');
  const g = [1, 2, 3, 5, 7, 9, 10, 10, 10, 10, 10, 10, 9, 8, 7, 5, 3, 2, 1, 1];
  g.forEach((q, j) => { for (let i = -q; i <= q; i++) { const c = j === 5 || j === 12, d = !c && j > 5 && j < 12 && ((i + 40) % 5 === 0 || ((i + 40) % 5 !== 2 && (j === 7 || j === 10) && (i + j) % 2)); t.px(x + i, y + j, c ? ton(PIRINC, 0.95 - (i + q) / 40, x + i, j) : d ? PIRINC[1] : j > 5 && j < 12 ? ton(['#e0862a', '#ffc04c', '#fff2b8'], 1 - Math.abs(i) / 10, x + i, j) : ton(PIRINC, 0.68 - (i / q) * 0.3 - (j < 5 && (i + 20) % 3 === 0 ? 0.25 : 0), x + i, y + j)); } });
  isit(t, x, y + 9, 44, 40, '#ffc050', 0.62);
}
function hali(t, x0, x1, y0, y1) {
  for (let y = y0; y <= y1; y++) { const u = (y - y0) / (y1 - y0), a = x0 - u * 14, b = x1 + u * 14; for (let x = Math.round(a); x <= b; x++) { const s = (x - a) / (b - a), k = Math.min(s * 170, (1 - s) * 170, u * 34 + 0.5, (1 - u) * 34 + 0.5), e = Math.abs(((s * 5) % 1) - 0.5) * 2, d = e + Math.abs(u - 0.5) * 2; let p = KIL, v = 0.46; if (k < 1.5) { p = PIRINC; v = 0.62; } else if (k < 5) { p = TURK; v = (Math.floor(s * 60) % 2) ? 0.62 : 0.36; } else if (k < 6.5) { p = MERMER; v = 0.62; } else if (d < 0.35) { p = PIRINC; v = 0.8; } else if (d < 0.6) { p = TURK; v = 0.52; } else if (d < 0.74) { p = MERMER; v = 0.66; } else if (d > 1.25) { p = TURK; v = 0.3; } t.px(x, y, ton(p, v - u * 0.1 + (karma(x, y) - 0.5) * 0.12, x, y)); } for (let q = 1; q < 5; q++) if (y % 2) { t.px(Math.round(a) - q, y, MERMER[3]); t.px(Math.round(b) + q, y, MERMER[2]); } }
}
function minder(t, x, y, w, h, p) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = (i / (w - 1)) * 2 - 1, b = (j / (h - 1)) * 2 - 1, k = Math.abs(a) ** 3.4 + Math.abs(b) ** 3.4; if (k > 1.05) continue; t.px(x + i, y - h + j, k > 0.8 ? ton(PIRINC, 0.66 - b * 0.2, x + i, j) : Math.abs(Math.abs(a) * 1.1 + Math.abs(b) - 0.55) < 0.1 ? PIRINC[4] : ton(p, 0.58 - a * 0.16 - b * 0.22, x + i, y + j)); } }
function sini(t, x, y) { // çay sinisi: pirinç tepsi, demlik, bardaklar
  for (const i of [-15, 0, 15]) { t.kutu(x + i - 1, y - 12, 3, 12, GOVDE[2]); t.kutu(x + i - 1, y - 12, 1, 12, GOVDE[4]); } t.cizgi(x - 15, y - 2, x, y - 11, GOVDE[1]); t.cizgi(x + 15, y - 2, x, y - 11, GOVDE[1]);
  for (let j = 0; j < 5; j++) { const g = [22, 24, 24, 23, 20][j]; for (let i = -g; i <= g; i++) t.px(x + i, y - 17 + j, ton(PIRINC, [0.7, 0.92, 0.6, 0.42, 0.22][j] - (i / g) * 0.16, x + i, j)); }
  t.sprite(x - 11, y - 36, ['.......o.........', '......ooo........', '.....pPPpp.......', '....ppPppdd......', '.o.pPPPPppddooo..', '.pppPPPPpppd...o.', '..ppPPPppppd...o.', '...ptgtgtgtd...o.', '....PPPppppd..oo.', '....pPPpppddoo...', '....ppPppppd.....', '.....ppppdd......', '......pppd.......', '.....ppppdd......'], { o: '#ffc860', p: '#d8922e', P: '#fff2b8', d: '#985c1a', t: '#1f978a', g: '#3cc8b2' });
  for (const i of [-18, 10, 16]) { t.kutu(x + i, y - 23, 4, 6, '#a0f0d8'); t.kutu(x + i, y - 21, 4, 4, '#b85c2a'); t.kutu(x + i, y - 20, 4, 1, '#ffc860'); }
  for (let k = 0; k < 16; k++) { const X = x + 12 + sin(k / 3) * 1.6, Y = y - 25 - k; if (k % 3) t.px(X, Y, '#f0cf98'); }
}
function testi(t, x, y, h, p, desen) { for (let j = 0; j < h; j++) { const u = j / h, g = h * (u < 0.1 ? 0.2 : u < 0.22 ? 0.13 : 0.13 + 0.25 * sin(Math.min(1, (u - 0.22) / 0.72) ** 0.7 * Math.PI)); for (let i = -Math.round(g); i <= g; i++) { const s = i / Math.max(1, g), b = desen && u > 0.4 && u < 0.62; t.px(x + i, y - h + j, b ? ((i + j + 40) % 5 === 0 || (i - j + 80) % 5 === 0 ? PIRINC[4] : ton(MERMER, 0.62 - s * 0.34, x + i, j)) : ton(p, 0.56 - s * 0.36 + (Math.abs(s + 0.45) < 0.12 ? 0.25 : 0) - (u < 0.03 ? -0.3 : 0), x + i, y + j)); } } for (const s of [-1, 1]) for (let a = 0; a < 9; a++) t.px(x + s * (h * 0.14 + sin(a / 8 * Math.PI) * h * 0.12), y - h * 0.92 + a * h * 0.03, p[3]); }
function tavus(t, x, y) { // korkulukta tavus kuşu: kuyruk sola sarkar
  for (let k = 0; k < 15; k++) { const a = k / 14, L = 42 + a * 14; for (let s = 0; s < L; s++) { const u = s / L, X = x - 5 - s * (0.96 - a * 0.28), Y = y - 15 + a * 3 + u * u * (8 + a * 24) - sin(u * 3.1) * (5 - a * 5); t.px(X, Y, ton(YESIL, 0.42 + (k % 3) * 0.14 + u * 0.1, Math.round(X), Math.round(Y))); if (s % 4 === 0) t.px(X, Y + 1, TURK[3]); if (s > L - 2 || (s > 14 && (s + k * 4) % 13 === 0)) { t.daire(Math.round(X), Math.round(Y), 2, (i, j) => (Math.abs(i) + Math.abs(j) < 1 ? '#0c2a5a' : Math.abs(i) + Math.abs(j) < 2 ? '#3cc8b2' : Math.abs(i) + Math.abs(j) < 3 ? '#ffc860' : null)); } } }
  const M = ['#081c40', '#103a78', '#1c62a8', '#2f9cc8', '#7fe0e8'];
  for (let j = -8; j <= 8; j++) for (let i = -11; i <= 11; i++) { const d = Math.hypot(i / 11, j / 8); if (d <= 1) t.px(x + i, y - 13 + j, i < -2 ? ((i + j * 2 + 60) % 4 < 2 ? MERMER[3] : KIL[2]) : ton(M, 0.62 + i / 34 - j / 24 + ((i + j + 40) % 3 === 0 ? -0.12 : 0), x + i, y + j)); }
  for (let s = 0; s <= 20; s++) { const u = s / 20, X = x + 8 + sin(u * 2.6) * 5, Y = y - 17 - s, g = 4 - u * 2; for (let i = -Math.round(g); i <= g; i++) t.px(X + i, Y, ton(M, 0.7 - i / 11 - (s % 3 === 0 ? 0.1 : 0), Math.round(X + i), Y)); }
  t.daire(x + 11, y - 39, 3, (i, j) => ton(M, 0.66 - i / 12 - j / 9, i + 9, j + 9)); t.px(x + 12, y - 40, '#fff0cc'); t.px(x + 12, y - 39, '#081c40'); t.kutu(x + 14, y - 39, 3, 1, '#ffc860'); t.px(x + 14, y - 38, '#985c1a'); for (const i of [-3, 0, 3]) { t.cizgi(x + 11, y - 42, x + 10 + i, y - 47, '#2f9cc8'); t.kutu(x + 10 + i, y - 48, 2, 2, '#3cc8b2'); }
  for (const i of [-1, 4]) { t.kutu(x + i, y - 5, 1, 5, '#b07c4c'); t.kutu(x + i - 1, y, 4, 1, '#b07c4c'); }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(41);
  // gök: kurşuni turkuazdan altına
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(GOK, sinir((y - 84) / 122, 0, 1) ** 1.1 * 0.96 + (bulanik(x / 70, y / 8) - 0.5) * 0.16, x, y));
  for (let k = 0; k < 40; k++) t.px(r() * W, 90 + r() * 34, k % 3 ? '#79a084' : '#fff0cc');
  // uzak mesalar ve kum tepeleri: rüzgâr izli, keskin sırtlı
  for (let x = 0; x < W; x++) { const h = Math.round(16 * sinir(sin(x / 37) * 2.4 + sin(x / 90 + 1) * 2, 0, 1) + gur(x / 6, 3) * 3); for (let y = UFUK - 6 - h; y < UFUK + 8; y++) t.px(x, y, ton(['#8a6a50', '#b08058', '#d09a60'], 0.5 + (gur(x / 5, y / 14) - 0.5) * 0.8 - (y - UFUK + h) / 90, x, y)); }
  for (const [n, k, b] of [[[[0, 190], [60, 178], [150, 196], [230, 180], [300, 194], [380, 184], [470, 196], [560, 180], [640, 192]], 0.1, 46], [[[0, 206], [90, 200], [190, 208], [250, 197], [330, 208], [420, 202], [520, 209], [600, 198], [640, 204]], 0, 40]]) for (let x = 0; x < W; x++) { const y0 = Math.round(sirt(n, x)), e = sirt(n, x + 3) - sirt(n, x - 3); for (let y = y0; y < 236; y++) { const d = y - y0, goz = sinir(e / 5, -1, 1) * Math.max(0, 1 - d / 20); t.px(x, y, ton(KUM, 0.62 - goz * 0.26 + k - d / b * 0.4 + (sin(y * 1.3 + x * 0.12 + sin(x * 0.05) * 3) > 0.5 ? 0.07 : 0) + (y === y0 ? 0.14 : 0), x, y)); } }
  // sağ: saray; sol: çadır, develer
  for (const [x, b, e, L] of [[356, 44, -4, 17], [374, 34, 4, 15], [500, 40, -4, 17], [520, 50, 5, 18], [392, 26, 2, 12]]) palmiye(t, x, 214, b, e, L, r);
  saray(t, 438, 212, r);
  for (const x of [368, 382, 392, 484, 494, 508, 524]) cali(t, x, 217, 14, 8, r);
  cadir(t, 236, 212, 66, 34); for (const [x, b, e, L] of [[284, 52, 7, 20], [272, 36, -6, 16], [176, 34, 4, 14]]) palmiye(t, x, 214, b, e, L, r);
  t.sprite(178, 197, DEVE, DP); cali(t, 262, 216, 24, 9, r); cali(t, 290, 217, 22, 10, r);
  // kıyı ve su: üstün kırık yansıması
  const KIYI = 219, ust = t.d.slice();
  for (let y = 214; y < 272; y++) for (let x = 0; x < W; x++) {
    const k = KIYI + sin(x / 21) * 1.6 + sin(x / 8) * 0.7 - (x > 376 && x < 500 ? 3 : 0); if (y < k - 3) continue; if (y < k) { t.px(x, y, y > k - 1.4 ? KUM[1] : YESIL[(x * 7) % 3 + 1]); continue; }
    const d = y - k, a = ust[sinir(Math.round(KIYI - 3 - d * 1.55), 0, H - 1) * W + sinir(x + Math.round(sin(y * 1.1) * (0.5 + d / 16)), 0, W - 1)], s = ton(SU, 0.66 - d / 76 + (bulanik(x / 13, y / 1.8) - 0.5) * 0.42, x, y);
    t.px(x, y, kar(s, a, Math.round((0.42 - d / 160) * 8 + esik(x, y) - 0.5) / 8));
  }
  for (let k = 0; k < 190; k++) { const y = 222 + Math.floor(r() * 44), x = Math.floor(r() * W), w = 2 + Math.floor(r() * (y - 214) / 5); for (let i = 0; i < w; i++) t.px(x + i, y, k % 3 ? SU[4] : k % 2 ? '#fff0cc' : SU[5]); }
  t.sprite(147, 205, ICEN, DP); for (const q of [4, 7]) for (let a = 0; a < 26; a++) { const u = a / 26 * 6.283; t.px(165 + Math.cos(u) * q, 224 + sin(u) * q * 0.3, SU[5]); }
  // nilüferler, sazlar, yakın palmiye
  for (const [x, y] of [[212, 244], [226, 250], [196, 252], [398, 250], [414, 256], [470, 246]]) { for (let i = -6; i <= 6; i++) for (let j = -2; j <= 2; j++) if ((i / 6) ** 2 + (j / 2.2) ** 2 < 1 && !(i > 0 && j === 0)) t.px(x + i, y + j, ton(YESIL, 0.66 - j * 0.1, x + i, y + j)); t.sprite(x - 3, y - 5, ['..w..', 'pwpwp', '.ppp.'].map((s) => '.' + s), { w: '#fff0cc', p: '#f0a0a0' }); }
  palmiye(t, 128, 262, 92, 10, 31, r); palmiye(t, 112, 262, 62, -10, 24, r); cali(t, 126, 268, 44, 22, r); cali(t, 276, 268, 40, 17, r); cali(t, 360, 268, 34, 19, r); cali(t, 512, 268, 40, 15, r); cali(t, 30, 268, 50, 26, r); cali(t, 610, 268, 50, 26, r); palmiye(t, 26, 262, 84, 8, 28, r); palmiye(t, 616, 262, 84, -8, 28, r);
  for (let k = 0; k < 7; k++) { const x = 246 + k * 7 + (k % 2) * 3, y = 142 + Math.abs(k - 2) * 4; t.px(x, y, '#123c46'); t.px(x - 1, y - 1, '#123c46'); t.px(x + 1, y - 1, '#123c46'); t.px(x + 2, y - 1, '#123c46'); }
  revak(t);
  // eşik ve çini döşeme: öne doğru kararan yıldızlı karolar
  for (let y = 266; y < H; y++) for (let x = 0; x < W; x++) {
    let sutun = false; for (const k of [84, 320, 556]) if (Math.abs(x - k) < 25 && y < 275) sutun = true; if (sutun) continue;
    if (y < 270) { t.px(x, y, ton(MERMER, [0.98, 0.76, 0.5, 0.2][y - 266], x, y)); continue; }
    if (y < 276) { t.px(x, y, (x >> 2) % 3 === 0 ? ton(PIRINC, 0.42, x, y) : ton(TURK, 0.34 + ((x >> 2) % 3) * 0.16, x, y)); continue; }
    const z = 150 / (y - 252), wx = (x - 320) * z / 5 , wz = z * 34, c = Math.max(0, 0.4 - (y - 276) / 105), a = Math.abs(((wx % 24) + 24) % 24 - 12), b = Math.abs(((wz % 24) + 24) % 24 - 12), d = Math.min(Math.max(a, b), (a + b) / 1.414), h = KEMER.some((k) => Math.abs(x - k - (y - 270) * 0.35) < 80 - (y - 276) * 0.4) ? 0.12 : 0;
    t.px(x, y, Math.max(a, b) > 11.2 ? TAS[1] : Math.abs(d - 7.4) < 0.9 ? ton(PIRINC, c * 0.75, x, y) : d < 7.4 ? ton(TURK, c * 0.72 + h * 0.8 * Math.max(0, 1 - (y - 276) / 60), x, y) : ton(TAS, c + 0.04 + h, x, y));
  }
  hali(t, 128, 284, 279, 300);
  minder(t, 122, 284, 30, 17, TURK); minder(t, 142, 288, 28, 15, KIL); minder(t, 262, 285, 30, 16, KIL); sini(t, 210, 292);
  testi(t, 344, 284, 32, KIL, 1); testi(t, 364, 287, 22, TURK, 0); testi(t, 532, 285, 36, TURK, 1); testi(t, 512, 288, 20, KIL, 0);
  tavus(t, 456, 267);
  fener(t, 202, 108); fener(t, 438, 108); fener(t, -34, 108); fener(t, 674, 108);
  // güneşin içeri düşen altın tozu
  for (let k = 0; k < 80; k++) t.px(100 + r() * 440, 110 + r() * 170, k % 2 ? '#ffc860' : '#e8a458');
  azalt(t, 240);
  return t;
}

module.exports = { sahne, zemin: '#251509', perde: '30, 22, 12', yol: ['#d8922e', '#146c68', '#0c2a2a'] };
