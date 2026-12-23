'use strict';
// Sakura sahnesi: ay ışığında gölet kıyısı; her şey suda ikinci kez görünür. Solda yaşlı kiraz ağacı ve taş fener,
// ortada al köprü ile uzak pagoda, sağda kazıklar üstünde ışıklı çay evi.
const { Tuval, rng, BAYER } = require('../canvas');
const W = 640, H = 360, SU = 236;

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

const GOK = ['#150817', '#241026', '#3b1a3c', '#5b2a55', '#84406e', '#b0628a', '#d58ba4'];
const CICEK = ['#3d1636', '#6e2b58', '#a54a7c', '#d9719c', '#ff9dc0', '#ffc2da', '#fff0f6'];
const KABUK = ['#12070f', '#24101d', '#3d1f2e', '#5e3543', '#8a5760'];
const AL = ['#2e0a18', '#5e1426', '#a02c3a', '#d9503f', '#ff8a66'];
const AHSAP = ['#14080f', '#26121b', '#40222a', '#643a38', '#94604e'];
const KIREMIT = ['#140b1a', '#251630', '#3b2648', '#5a3e66', '#8a6a92'];
const KAGIT = ['#e08a4a', '#f6b068', '#ffd08c', '#ffe6b4'];
const YOSUN = ['#120d18', '#1e1a26', '#2c3034', '#46503f', '#74784e'];

function sirt(n, x) { for (let i = 0; i < n.length - 1; i++) if (x >= n[i][0] && x <= n[i + 1][0]) { const u = (x - n[i][0]) / (n[i + 1][0] - n[i][0]), e = (1 - Math.cos(u * Math.PI)) / 2; return n[i][1] + (n[i + 1][1] - n[i][1]) * e; } return n[n.length - 1][1]; }

// ---- Kiraz ----
// Tek çiçek öbeği: küre gibi aydınlanan, kenarı dağınık yüzlerce küçük çiçek
function obek(t, cx, cy, rx, ry, r, k = 1) {
  const n = Math.round(rx * ry * 0.9);
  for (let q = 0; q < n; q++) {
    const a = r() * 6.283, d = Math.sqrt(q / n), i = Math.cos(a) * d * rx, j = Math.sin(a) * d * ry;
    if (d > 0.9 && r() < 0.35) continue;
    const v = (0.5 + (i / rx) * 0.22 - (j / ry) * 0.42 + (r() - 0.5) * 0.24 - (d > 0.8 && j > 0 ? 0.14 : 0)) * k, x = cx + i, y = cy + j, g = v > 0.62 && r() < 0.4;
    const c = CICEK[Math.max(0, Math.min(6, Math.floor(v * 7)))];
    t.px(x, y, c); t.px(x + 1, y, c); if (g) { t.px(x, y - 1, CICEK[Math.min(6, Math.floor(v * 7) + 1)]); } else t.px(x, y + 1, CICEK[Math.max(0, Math.floor(v * 7) - 1)]);
  }
}
// Kıvrımlı dal: kalınlığı incelen, kabuk çizgili
function dal(t, n, k0, k1, p = KABUK) {
  for (let s = 0; s < n.length - 1; s++) {
    const [x0, y0] = n[s], [x1, y1] = n[s + 1], L = Math.hypot(x1 - x0, y1 - y0);
    for (let q = 0; q <= L; q += 0.5) {
      const u = (s + q / L) / (n.length - 1), g = k0 + (k1 - k0) * u, x = x0 + (x1 - x0) * (q / L), y = y0 + (y1 - y0) * (q / L), nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
      for (let w = -g / 2; w <= g / 2; w += 0.5) {
        const X = Math.round(x + nx * w), Y = Math.round(y + ny * w), isik = 0.42 + (w / g) * (nx * 1.1 - ny * 0.6) + ((X * 3 + Y * 2 + Math.floor(Math.sin(Y * 0.3) * 3)) % 7 === 0 ? -0.2 : 0);
        t.px(X, Y, ton(p, isik, X, Y));
      }
    }
  }
}
function sarkan(t, x, y, L, r) { for (let j = 0; j < L; j++) { const X = x + Math.round(Math.sin(j * 0.16 + x) * 1.6); if (j % 3 !== 1) t.px(X, y + j, '#6e2b58'); if (r() < 0.75) { t.px(X + (r() < 0.5 ? -1 : 1), y + j, CICEK[3 + Math.floor(r() * 3)]); if (r() < 0.4) t.px(X, y + j, CICEK[5]); } } }

// ---- Yapılar ----
// Kıvrık saçaklı kiremit çatı; (x: orta, y: saçak altı)
function cati(t, x, y, yari, h, tepe, p = KIREMIT) {
  for (let j = 0; j <= h; j++) {
    const u = j / h, g = Math.round(tepe + (yari - tepe) * u ** 1.7);
    for (let i = -g; i <= g; i++) { const kalk = Math.abs(i) > g - 5 && u > 0.72 ? 1 : 0; t.px(x + i, y - h + j - kalk, ton(p, 0.4 + (i / g) * 0.12 + (1 - u) * 0.22 + ((i + 400) % 4 === 0 ? 0.24 : (i + 400) % 4 === 1 ? -0.2 : 0), x + i, y + j)); }
  }
  for (let i = -yari - 1; i <= yari + 1; i++) { const k = Math.max(0, Math.abs(i) - yari + 7), yy = y + 1 - Math.round(k * k * 0.07); t.px(x + i, yy, p[4]); t.px(x + i, yy + 1, p[0]); }
  t.kutu(x - tepe - 2, y - h - 2, tepe * 2 + 5, 2, p[1]); t.kutu(x - tepe - 2, y - h - 3, tepe * 2 + 5, 1, p[4]); t.px(x - tepe - 3, y - h - 4, p[3]); t.px(x + tepe + 3, y - h - 4, p[4]);
}
function pagoda(t, x, taban) {
  const p = ['#3a1c3f', '#4a2750', '#5e3563', '#7a4a78', '#a87090'];
  for (let k = 0; k < 5; k++) {
    const y = taban - k * 15, g = 20 - k * 2.6;
    t.kutu(x - Math.round(g * 0.55), y - 9, Math.round(g * 1.1), 10, '#6a2c4e'); for (let i = -Math.round(g * 0.55); i < g * 0.55; i += 4) t.kutu(x + i, y - 9, 1, 10, '#4a2046');
    t.kutu(x - 2, y - 6, 4, 5, '#ffb878'); t.kutu(x, y - 6, 1, 5, '#8a3b5a'); t.kutu(x - Math.round(g * 0.6), y - 1, Math.round(g * 1.2), 1, '#c0607a');
    cati(t, x, y - 9, Math.round(g), 5, Math.round(g * 0.4), p);
  }
  t.kutu(x, taban - 96, 1, 16, '#a87090'); for (let j = 0; j < 4; j++) t.kutu(x - 1, taban - 92 + j * 3, 3, 1, '#d58ba4');
}
function kopru(t, x0, x1, y) {
  const yay = (x) => y - Math.round(Math.sin(((x - x0) / (x1 - x0)) * Math.PI) * 27);
  for (const x of [x0 + 34, x0 + 66, x1 - 66, x1 - 34]) { t.kutu(x - 2, yay(x), 5, SU - yay(x) + 1, AL[1]); t.kutu(x + 1, yay(x), 2, SU - yay(x) + 1, AL[2]); t.kutu(x - 4, SU - 6, 9, 2, AL[1]); }
  for (let x = x0 + 34; x < x1 - 34; x++) if (x < x0 + 66 || x > x1 - 66) t.kutu(x, SU - 12, 1, 2, AL[1]);
  for (let x = x0; x <= x1; x++) {
    const v = yay(x); t.px(x, v - 1, '#ffb094'); t.px(x, v, AL[4]); t.kutu(x, v + 1, 1, 3, x % 6 === 0 ? AL[1] : AL[3]); t.kutu(x, v + 4, 1, 2, AL[2]); t.px(x, v + 6, AL[0]);
    t.px(x, v - 14, AL[4]); t.px(x, v - 13, AL[3]); t.px(x, v - 12, AL[1]); t.px(x, v - 7, AL[3]); t.px(x, v - 6, AL[1]);
  }
  for (let x = x0; x <= x1; x += 15) { const v = yay(x); t.kutu(x - 1, v - 16, 3, 17, AL[2]); t.kutu(x + 1, v - 16, 1, 17, AL[4]); t.kutu(x - 1, v - 19, 3, 3, '#5a3a2a'); t.kutu(x - 1, v - 19, 3, 1, '#ffd08c'); }
  for (let x = x0 + 7; x < x1; x += 15) t.kutu(x, yay(x) - 12, 1, 12, AL[2]);
}
function tasFener(t, x, y) { // y: taban
  const p = ['#1c1420', '#3a2c40', '#5c4a5e', '#887284', '#bca4ac'];
  const k = (dx, dy, w, h) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + dx + i, y + dy + j, ton(p, 0.3 + (i / w) * 0.5 - (j / Math.max(h, 4)) * 0.2 + ((i * 5 + j * 7) % 11 === 0 ? -0.2 : 0), x + i, y + j)); };
  k(-8, -4, 17, 4); k(-6, -7, 13, 3); k(-3, -19, 7, 12); k(-7, -22, 15, 3); k(-5, -31, 11, 9);
  t.kutu(x - 3, y - 30, 7, 7, KAGIT[1]); t.kutu(x - 2, y - 29, 5, 5, KAGIT[3]); t.kutu(x, y - 30, 1, 7, p[1]); t.kutu(x - 3, y - 27, 7, 1, p[1]);
  for (let j = 0; j < 6; j++) k(-4 - Math.round(j * 1.4), -37 + j, 9 + Math.round(j * 1.4) * 2, 1); t.px(x - 11, y - 33, p[3]); t.px(x + 11, y - 33, p[4]); k(-1, -41, 3, 4);
  for (let i = -8; i < 6; i += 2) t.px(x + i, y - 5, YOSUN[4]); t.px(x - 6, y - 23, YOSUN[4]); t.px(x - 5, y - 23, YOSUN[3]);
}
function kagitFener(t, x, y, k) { t.kutu(x, y - 3, 1, 3, '#14080f'); for (let j = 0; j < 9; j++) { const g = [2, 3, 4, 4, 4, 4, 4, 3, 2][j] - (k ? 1 : 0); for (let i = -g; i <= g; i++) t.px(x + i, y + j, j === 0 || j === 8 ? '#40222a' : j % 2 ? ton(['#a02c3a', '#e8604a', '#ff9a66', '#ffd08c'], 0.95 - Math.abs(i) / (g + 1), x + i, y + j) : ton(['#a02c3a', '#e8604a', '#ff9a66', '#ffd08c'], 0.7 - Math.abs(i) / (g + 1), x + i, y + j)); } t.kutu(x, y + 9, 1, 4, '#ff9dc0'); }
function cayEvi(t, x, y, r) { // x: sol, y: döşeme üstü
  const w = 112;
  // kazıklar
  for (let i = 4; i < w; i += 20) { t.kutu(x + i, y + 4, 4, SU - y - 3, AHSAP[1]); t.kutu(x + i + 3, y + 4, 1, SU - y - 3, AHSAP[3]); }
  for (let i = 4; i < w - 20; i += 20) { t.cizgi(x + i + 4, y + 5, x + i + 19, SU - 1, AHSAP[1]); }
  // gövde
  t.kutu(x + 8, y - 46, w - 16, 46, AHSAP[1]);
  const bol = [[11, 21], [33, 21], [55, 21], [77, 24]];
  for (const [bx, bw] of bol) {
    for (let j = 0; j < 32; j++) for (let i = 0; i < bw; i++) t.px(x + bx + i, y - 35 + j, ton(KAGIT, 0.95 - Math.hypot((bx + i - 54) / 62, (j - 15) / 26) * 0.95, x + bx + i, y + j));
    for (let i = 0; i <= bw; i += Math.floor(bw / 3)) t.kutu(x + bx + i, y - 35, 1, 32, '#8a4a38'); for (let j = 0; j < 26; j += 8) t.kutu(x + bx, y - 35 + j, bw, 1, '#8a4a38');
    t.kutu(x + bx, y - 11, bw, 8, AHSAP[3]); t.kutu(x + bx, y - 11, bw, 1, AHSAP[4]); t.kutu(x + bx, y - 4, bw, 1, AHSAP[1]);
  }
  // kâğıt perdede siluetler: diz çökmüş kişi, çaydanlık, dal
  const g = '#7a3a38';
  t.sprite(x + 36, y - 26, ['.....ggg....', '....ggggg...', '....gggg....', '....gggg....', '.....gg.....', '...ggggg....', '..gggggggg..', '..ggggggggg.', '.gggggg...gg', '.gggggg.....', '.ggggggg....', '.gggggggg...', 'gggggggggg..', 'ggggggggggg.', 'gggggggggggg'], { g });
  t.sprite(x + 58, y - 17, ['....g....', '...ggg...', 'gg.ggggg.', '.ggggggg.', '..ggggg..', 'ggggggggg'], { g });
  t.cizgi(x + 99, y - 14, x + 88, y - 33, g); t.cizgi(x + 93, y - 24, x + 85, y - 26, g); for (const [i, j] of [[88, 33], [86, 27], [90, 28], [94, 21], [97, 18], [92, 31]]) { t.kutu(x + i, y - j, 2, 2, '#b0506a'); }
  t.kutu(x + 8, y - 40, w - 16, 4, AHSAP[2]); t.kutu(x + 8, y - 37, w - 16, 1, AHSAP[0]);
  for (const i of [8, 30, 52, 74, 101]) { t.kutu(x + i, y - 46, 3, 46, AHSAP[2]); t.kutu(x + i + 2, y - 46, 1, 46, AHSAP[4]); }
  // veranda ve korkuluk
  t.kutu(x - 6, y, w + 12, 4, AHSAP[2]); t.kutu(x - 6, y, w + 12, 1, '#c0805e'); for (let i = -6; i < w + 6; i += 7) t.kutu(x + i, y + 1, 1, 3, AHSAP[0]);
  for (const [a, b] of [[-5, 28], [78, w + 5]]) { t.kutu(x + a, y - 10, b - a, 1, AHSAP[4]); t.kutu(x + a, y - 5, b - a, 1, AHSAP[3]); for (let i = a; i <= b; i += 8) { t.kutu(x + i, y - 12, 2, 12, AHSAP[2]); t.px(x + i, y - 12, AHSAP[4]); } }
  // çatılar
  cati(t, x + w / 2, y - 45, 72, 15, 36); t.kutu(x + 26, y - 71, 60, 9, AHSAP[1]); for (let i = 28; i < 84; i += 6) t.kutu(x + i, y - 69, 4, 5, i % 12 ? '#f6b068' : '#a8583c'); cati(t, x + w / 2, y - 71, 48, 17, 20);
  // saçak fenerleri, çan
  for (const [i, k] of [[-8, 0], [30, 1], [80, 1], [119, 0]]) kagitFener(t, x + i, y - 37 + (k ? -2 : 0), k);
}
function sazlik(t, x, n, r) { for (let k = 0; k < n; k++) { const X = x + r() * n * 1.6, L = 6 + r() * 11, e = (r() - 0.5) * 6; for (let j = 0; j < L; j++) t.px(X + e * (j / L) ** 2, SU + 2 - j, j > L * 0.7 ? YOSUN[4] : k % 2 ? YOSUN[3] : YOSUN[2]); } }
function kaya(t, x, y, w, h) { for (let j = 0; j < h; j++) { const g = Math.round((w / 2) * Math.sqrt(1 - ((h - j) / (h + 1)) ** 2)); for (let i = -g; i <= g; i++) t.px(x + i, y - h + j, ton(['#1a111f', '#33253a', '#54415a', '#7f6780', '#b093a4'], 0.42 + (i / g) * 0.25 - (j / h) * 0.3 + ((i * 7 + j * 3) % 9 === 0 ? 0.14 : 0), x + i, y + j)); } }

function sahne() {
  const t = new Tuval(W, H), r = rng(33);
  for (let y = 0; y < SU; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(GOK, (y / SU) ** 1.45 * 0.98, x, y));
  for (let k = 0; k < 90; k++) { const x = r() * W, y = r() * 130; t.px(x, y, k % 4 ? '#b0628a' : '#ffeef6'); }
  // ay ve ince bulutlar
  const ax = 372, ay = 128; isit(t, ax, ay, 74, 74, '#ffc2da', 0.62);
  t.daire(ax, ay, 19, (i, j) => (Math.hypot(i - 5, j + 4) > 20 ? '#e8b4c4' : (i + 6) ** 2 + (j - 4) ** 2 < 20 || (i - 7) ** 2 + (j + 6) ** 2 < 10 || (i - 5) ** 2 + (j - 9) ** 2 < 8 ? '#f4cdd6' : '#fff0ee'));
  for (const [cx, cy, w] of [[352, 138, 66], [420, 118, 54], [300, 166, 80], [400, 178, 90], [560, 150, 80], [40, 170, 70]]) for (let i = 0; i < w; i++) { const h = Math.round(3 * Math.sin((i / w) * Math.PI) + Math.sin(i * 0.5) * 0.8); for (let q = 0; q <= h; q++) t.px(cx - w / 2 + i, cy - q, q === h ? '#d58ba4' : q ? '#84406e' : '#5b2a55'); }
  // sisli dağlar
  for (const [n, c, ust] of [[[[0, 196], [80, 176], [170, 200], [250, 180], [330, 204], [420, 184], [500, 206], [580, 178], [640, 192]], '#96507a', '#a45c82'], [[[0, 208], [60, 214], [140, 198], [230, 212], [310, 218], [370, 210], [450, 216], [540, 200], [640, 214]], '#6c3462', '#7a3e6a'], [[[0, 222], [120, 216], [210, 220], [300, 226], [390, 224], [470, 220], [560, 222], [640, 218]], '#43204a', '#64305c']]) for (let x = 0; x < W; x++) {
    const y0 = Math.round(sirt(n, x) + Math.sin(x * 0.4) * 0.8 + (c === '#96507a' ? 0 : (x * 7 % 5) / 2)); for (let y = y0; y < SU; y++) t.px(x, y, y === y0 ? ust : c);
    for (let y = SU - 34; y < SU; y++) if (c !== '#43204a') t.tara(x, y, (y - SU + 34) / 34 * 0.5, '#c07a98');
  }
  pagoda(t, 254, 225);
  // karşı kıyının küçük kirazları ve fenerleri
  for (let k = 0; k < 40; k++) { const x = r() * W, g = 5 + r() * 6; obek(t, x, 229 - g * 0.5, g * 1.5, g, r, 0.62); }
  for (let x = 0; x < W; x++) t.kutu(x, SU - 3 - (x * 5 % 7 < 2 ? 1 : 0), 1, 4, x % 3 ? '#24122a' : '#351a38');
  for (const x of [222, 292, 340, 418]) { t.kutu(x, SU - 9, 1, 7, '#14080f'); t.kutu(x - 1, SU - 11, 3, 3, '#ffd08c'); isit(t, x, SU - 10, 11, 9, '#ffb878', 0.6); }
  kopru(t, 226, 414, 229);
  // sağ kıyı: arka kiraz ve çay evi
  dal(t, [[590, 236], [584, 206], [592, 176], [580, 150], [566, 132]], 11, 4); dal(t, [[592, 178], [608, 156], [622, 138]], 6, 3);
  for (const [x, y, a, b] of [[634, 134, 30, 20], [604, 118, 32, 20], [566, 122, 28, 18], [544, 138, 20, 12], [620, 160, 26, 15], [578, 144, 24, 13]]) obek(t, x, y, a, b, r, 0.95);
  for (let x = 540; x < W; x++) { const y0 = 230 - Math.round(Math.min(8, (x - 540) / 5) + Math.sin(x * 0.2)); for (let y = y0; y <= SU; y++) t.px(x, y, ton(YOSUN, y < y0 + 2 ? 0.85 : 0.5 - (y - y0) / 24, x, y)); }
  cayEvi(t, 428, 220, r);
  isit(t, 484, 202, 74, 40, '#ffb878', 0.3); for (const x of [420, 547]) isit(t, x, 188, 18, 18, '#ff9a66', 0.55);
  // sol kıyı: çimli burun
  for (let x = 0; x < 236; x++) { const y0 = Math.round(sirt([[0, 212], [90, 214], [150, 218], [200, 224], [236, 238]], x) + Math.sin(x * 0.35)); for (let y = y0; y <= SU; y++) t.px(x, y, ton(YOSUN, y < y0 + 2 ? 0.95 - (x % 5) * 0.05 : 0.6 - (y - y0) / 28 + ((x * 7 + y * 5) % 13 === 0 ? 0.18 : 0), x, y)); if (x % 4 === 0) t.px(x, y0 - 1, YOSUN[4]); }
  // yaşlı kiraz: gövde suya doğru eğilir
  for (const [x, y, a, b] of [[60, 122, 40, 24], [108, 104, 44, 22], [168, 102, 42, 20], [214, 124, 34, 17]]) obek(t, x, y, a, b, r, 0.55);
  dal(t, [[122, 224], [118, 206], [126, 186], [140, 168], [144, 150], [160, 130]], 22, 9); dal(t, [[120, 192], [104, 170], [88, 154], [66, 140]], 10, 4); dal(t, [[144, 160], [172, 148], [198, 144], [232, 148]], 8, 3); dal(t, [[142, 156], [126, 136], [116, 116]], 7, 3); dal(t, [[160, 132], [186, 116], [206, 108]], 7, 3);
  for (const [a, b] of [[104, 226], [112, 228], [138, 226], [146, 228]]) dal(t, [[122, 214], [(122 + a) / 2 + 2, 219], [a, b]], 7, 2);
  t.daire(128, 190, 3, (i, j) => (i * i + j * j < 5 ? KABUK[0] : KABUK[3]));
  for (const [x, y, a, b, k] of [[40, 146, 34, 18, 0.85], [78, 138, 28, 15, 0.95], [28, 112, 40, 22, 0.8], [84, 108, 34, 18, 0.95], [126, 114, 30, 16, 1], [150, 92, 38, 16, 0.95], [178, 120, 28, 15, 1.04], [206, 102, 30, 14, 1], [234, 142, 26, 12, 1.05], [204, 140, 20, 9, 0.95], [244, 118, 22, 11, 1], [104, 136, 18, 9, 1], [96, 88, 44, 14, 0.8]]) obek(t, x, y, a, b, r, k);
  for (const [x, y, L] of [[222, 150, 26], [238, 150, 34], [250, 146, 22], [196, 146, 16], [64, 150, 24], [46, 158, 28], [82, 148, 18], [258, 124, 18]]) sarkan(t, x, y, L, r);
  // sağ üstten sarkan yakın dal
  dal(t, [[640, 66], [590, 78], [540, 80], [496, 92], [462, 96]], 6, 2, KABUK.slice(2)); dal(t, [[544, 80], [520, 98], [506, 108]], 3, 2, KABUK.slice(2));
  for (const [x, y, a, b] of [[620, 72, 30, 13], [574, 84, 24, 10], [536, 82, 20, 9], [500, 95, 17, 8], [508, 110, 11, 6], [466, 98, 12, 6]]) obek(t, x, y, a, b, r, 1);
  for (const [x, y, L] of [[494, 100, 16], [470, 102, 12], [530, 90, 20], [560, 92, 22]]) sarkan(t, x, y, L, r);
  // taş fener, kayalar, dökülmüş yapraklar
  kaya(t, 180, 237, 22, 8); tasFener(t, 200, 228); isit(t, 200, 202, 34, 32, '#ffb878', 0.6); kaya(t, 220, 239, 16, 7); kaya(t, 90, 238, 26, 9); kaya(t, 556, 239, 20, 9); kaya(t, 574, 239, 14, 6);
  sazlik(t, 134, 14, r); sazlik(t, 62, 12, r); sazlik(t, 560, 14, r);
  for (let k = 0; k < 90; k++) { const x = 60 + r() * 160, y = sirt([[0, 212], [90, 214], [150, 218], [200, 224], [236, 238]], x) + 1 + r() * 8; if (y < SU - 1) t.px(x, y, CICEK[3 + k % 3]); }
  // ---- su: üstteki her şeyin dalgalı, koyu yansıması ----
  const ust = t.d.slice(), oku = (x, y) => ust[Math.max(0, Math.min(SU - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
  for (let y = SU; y < H; y++) {
    const d = y - SU, kay = Math.round(Math.sin(y * 0.9) * (0.6 + d / 34) + Math.sin(y * 0.37) * (d / 40)), k = Math.min(0.97, 0.34 + d / 105);
    for (let x = 0; x < W; x++) { const c = kar(oku(x + kay, SU - 1 - Math.round(d * 1.12)), '#160919', Math.floor(k * 14 + esik(x, y) * 0.9) / 14); t.px(x, y, c); }
  }
  // su çizgisi ve parıltılar
  for (let x = 0; x < W; x++) { const m = Math.sin(x * 0.11) + Math.sin(x * 0.047 + 2); t.px(x, SU, m > 0.7 ? '#b0628a' : m > -0.6 ? '#5b2a55' : '#2b132c'); }
  for (let k = 0; k < 130; k++) { const y = SU + 3 + Math.floor(r() ** 1.4 * 62), w = 3 + Math.floor(r() * (5 + (y - SU) / 5)), x = Math.floor(r() * W); for (let i = 0; i < w; i++) { const c = t.al(x + i, y); if (c) t.px(x + i, y, kar(c, '#ff9dc0', 0.24)); } }
  // yüzen taç yaprakları (akıntı şeritleri) ve nilüfer yaprakları
  for (let k = 0; k < 420; k++) { const b = [[262, 0.3], [276, -0.4], [252, 0.9], [292, 0.1]][k % 4], x = r() * W, y = b[0] + Math.sin(x * 0.018 + b[1] * 5) * 7 + (r() - 0.5) * 7 * r(); t.px(x, y, CICEK[3 + Math.floor(r() * 3)]); if (r() < 0.5) t.px(x + 1, y, CICEK[4]); if (r() < 0.25) t.px(x, y + 1, CICEK[2]); }
  for (let k = 0; k < 70; k++) { const x = r() * W, y = 300 + r() * 56; t.px(x, y, CICEK[1 + k % 2]); if (k % 3 === 0) t.px(x + 1, y, CICEK[1]); }
  for (const [x, y, g] of [[112, 268, 11], [134, 274, 8], [96, 276, 7], [520, 272, 11], [544, 266, 8], [500, 280, 7], [330, 284, 8]]) {
    for (let j = -3; j <= 3; j++) for (let i = -g; i <= g; i++) { const d = Math.hypot(i / g, j / 3.2); if (d > 1 || (i > 0 && Math.abs(j - i * 0.12) < 0.7)) continue; t.px(x + i, y + j, d > 0.8 ? (j < 0 ? '#74784e' : '#1e1a26') : ton(['#26302e', '#3a4a3a', '#566242'], 0.5 - j * 0.12, x + i, y + j)); }
    if (g > 9) t.sprite(x - 5, y - 6, ['....w....', '.p.wpw.p.', '.ppwpwpp.', 'dppppppd.', '.ddpppdd.'], { w: '#fff0f6', p: '#ff9dc0', d: '#a54a7c' });
  }
  // koiler
  for (const [x, y, m] of [[214, 284, 0], [250, 292, 1], [420, 286, 1]]) t.sprite(x, y, ['.........oooo....', 'o......oowwooo...', 'oo..ooowwwooowwo.', '.ooowwoooowwwooow', 'oo..oowwwoooooo..', 'o......ooo.......'], { o: '#8a3a3a', w: '#b07880' }, m);
  // havada uçuşan yapraklar
  for (let k = 0; k < 110; k++) { const x = r() * W, y = 90 + r() * 180, c = CICEK[4 + k % 3]; t.px(x, y, c); if (k % 2) t.px(x + 1, y + (k % 4 === 1 ? 1 : 0), CICEK[4]); }
  azalt(t, 248);
  return t;
}

module.exports = { sahne, zemin: '#150817', perde: '30, 13, 30', yol: ['#c0805e', '#643a38', '#26121b'] };
