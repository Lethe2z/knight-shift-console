'use strict';
// Gün batımı: bulutların üstünden bakış. Solda yakın plan desenli sıcak hava balonu, sağda bulut denizini delen
// kayalıklar üstünde teraslı köy ile asma köprü; güneş ikisinin arasında, bulutların içine gömülü.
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
const GX = 322, GY = 206;
const GOK = ['#1d0c30', '#381245', '#5e1d5a', '#91306a', '#c84a70', '#f0706a', '#fd9d5f', '#ffc978'];
const UZAK = ['#a8406c', '#cf5a70', '#ee7c6c', '#fda56c', '#ffd08a'];
const ORTA = ['#5a2058', '#83306a', '#b04872', '#dc6a70', '#fb9a6a', '#ffc987'];
const YAKIN = ['#2c1038', '#431949', '#64265a', '#8f3a68', '#c25a6e', '#f58c68'];
const DIP = ['#180920', '#210d2b', '#2e1239', '#441a4a', '#6c2b5e', '#a8476c'];
const KAYA = ['#1e0c2a', '#35153c', '#54244c', '#7c3a56', '#b05c5c', '#ea9564'];

// Tek bulut kümesi: tepeden tabana sıralı küreler; güneşe bakan üst kenar yanar, taban koyulaşır
function kume(t, cx, taban, w, h, p, r, boy) {
  const l = [], n = Math.round((w * h) / (boy * boy) * 0.55) + 6;
  for (let k = 0; k < n; k++) { const u = (r() * 2 - 1), z = h * (1 - u * u) ** 0.65 * (0.72 + 0.28 * sin(cx + u * 5)); const q = boy * (0.45 + r() * 0.75) * (1 - Math.abs(u) * 0.35); l.push([cx + u * w / 2, taban - z * Math.sqrt(r()) + q * 0.5, q]); }
  l.sort((a, b) => a[1] - b[1]);
  for (const [x, y, q] of l) {
    const L = Math.hypot(GX - x, GY - 40 - y) || 1, lx = (GX - x) / L, g = sinir((taban - y) / h, 0, 1);
    for (let j = -Math.ceil(q); j <= q; j++) for (let i = -Math.ceil(q); i <= q; i++) {
      const d = Math.hypot(i, j) / q; if (d > 1) continue;
      const X = Math.round(x + i), Y = Math.round(y + j); if (Y > taban - 6 && (Y - taban + 6) / 10 > esik(X, Y)) continue;
      const v = 0.16 + g * 0.42 + (i / q) * lx * 0.22 - (j / q) * 0.27 + (d > 0.8 && j < 0 ? 0.13 : 0) + (karma(X >> 1, Y) - 0.5) * 0.05;
      t.px(X, Y, ton(p, v, X, Y));
    }
  }
}
// Boydan boya bulut denizi katmanı
function deniz(t, y, p, r, boy, h, bosluk) {
  for (let j = y; j < y + 12; j++) for (let x = 0; x < W; x++) t.tara(x, j, (j - y) / 8, ton(p, 0.3 + bulanik(x / 26, j / 6) * 0.26, x, j));
  for (let x = -20; x < W + 20; x += bosluk * (0.7 + r() * 0.6)) kume(t, x, y + 6 + r() * 4, bosluk * (1.5 + r()), h * (0.5 + r() * 0.7), p, r, boy);
  for (let j = y + 5; j < y + 60; j++) for (let x = 0; x < W; x++) t.tara(x, j, (j - y - 4) / 7, ton(p, 0.26 - (j - y) / 90 + bulanik(x / 26, j / 6) * 0.26, x, j));
}

const BEZ = {
  a: ['#5e1438', '#96203f', '#d63f3f', '#fb7a3c', '#ffb25c'], b: ['#6a2a50', '#a85060', '#e89070', '#ffd09a', '#fff0cf'],
  c: ['#3a0f42', '#671a58', '#a82a6c', '#ec4899', '#ff8fb4'], d: ['#5a2030', '#a04a2c', '#e8892e', '#ffbe4c', '#ffe48e'],
};
// Balon: boylam dilimleri ve enlem kuşaklarıyla sarılmış desen; güneş yönünden (yan) aydınlanır
function balon(t, cx, ust, R, yon, renk) {
  const boy = Math.round(R * 2.35), cap = (v) => R * (v < 0.42 ? Math.sqrt(Math.max(0, 1 - ((0.42 - v) / 0.42) ** 2)) : Math.cos(((v - 0.42) / 0.58) ** 1.35 * 1.36));
  for (let j = 0; j <= boy; j++) {
    const v = j / boy, g = Math.max(1, cap(v));
    for (let i = -Math.round(g); i <= Math.round(g); i++) {
      const s = sinir(i / g, -1, 1), th = Math.asin(s) / Math.PI + 0.5, dl = th * 10, no = Math.floor(dl), ic = dl - no, zig = Math.abs(ic - 0.5) * 2;
      let k = renk[no % 2 ? 1 : 0];
      if (R > 20) {
        if (v < 0.09) k = 'd';
        else if (v > 0.36 - zig * 0.05 && v < 0.41 - zig * 0.05) k = 'b';
        else if (v >= 0.41 - zig * 0.05 && v < 0.55 + zig * 0.05) { const m = Math.abs(ic - 0.5) * 1.1 + Math.abs(v - 0.48) * 10; k = m < 0.24 ? 'b' : m < 0.5 ? 'a' : m < 0.64 ? 'd' : 'c'; }
        else if (v >= 0.55 + zig * 0.05 && v < 0.6 + zig * 0.05) k = 'b';
        else if (v > 0.88) k = no % 2 ? 'd' : 'c';
      }
      const dik = (v - 0.4) / 0.6;
      let w = 0.5 + s * yon * 0.42 + Math.sqrt(1 - s * s) * 0.12 - Math.abs(dik) * 0.1 - (dik > 0 ? dik * 0.12 : 0) + sin(ic * Math.PI) * 0.12 - 0.06;
      if (R > 20 && ic * g * 0.31 * Math.sqrt(1 - s * s) < 0.55) w -= 0.2;
      t.px(cx + i, ust + j, ton(BEZ[k], w, cx + i, ust + j));
    }
  }
  const ag = Math.round(cap(1)), y = ust + boy, sep = Math.round(R * 0.36), se = Math.max(2, Math.round(R * 0.17));
  if (R < 14) { t.kutu(cx - 1, y + 2, 3, 2, '#381245'); return; }
  t.kutu(cx - ag, y, ag * 2 + 1, 2, '#4a1838'); t.kutu(cx, y, ag, 1, '#ffb25c');
  for (const i of [-1, -0.4, 0.4, 1]) t.cizgi(cx + i * ag, y + 2, cx + i * se, y + sep, i * yon > 0 ? '#c0645a' : '#3a1636');
  if (R < 30) { t.kutu(cx - se, y + sep, se * 2 + 1, se * 1.5, '#54243a'); t.kutu(cx - se, y + sep, se * 2 + 1, 1, '#e8a060'); return; }
  // sepet: hasır örgü, kum torbaları, iki yolcu, alev
  const sy = y + sep, sh = 13;
  t.sprite(cx - 8, sy - 10, ['...hhh.......', '..hhhhh..ooo.', '...sss..ooooo', '...sss...sss.', '..kkkk...sss.', '.kkkkkk.mmmm.', '.kkkkkkmmmmmm', '.kkkkkkmmmmmm', '.kkkkkkmmmmmm', '.kkkkkkmmmmmm'], { h: '#7a2a3a', s: '#e8a078', k: '#2a1038', o: '#2a1020', m: '#ffe0b0' });
  t.cizgi(cx + 5, sy - 6, cx + 12, sy - 11, '#ffe0b0'); t.px(cx + 13, sy - 12, '#ffd09a');
  for (let j = 0; j < sh; j++) { const g = se + (j < 2 ? 1 : 0) - Math.round((j / sh) ** 2 * 2); for (let i = -g; i <= g; i++) t.px(cx + i, sy + j, j < 2 ? (i * yon > 0 ? '#ffc06a' : '#a85a3c') : ton(['#2e1020', '#5a2a2c', '#96502f', '#d8863e', '#ffbe68'], 0.42 + (i / g) * yon * 0.3 + ((i + ((j >> 1) & 1) * 2 + 40) % 4 < 2 ? 0.12 : -0.12), cx + i, sy + j)); }
  for (const i of [-se - 2, -4, 5, se]) { t.kutu(cx + i, sy + 3, 3, 5, i > 0 ? '#c07848' : '#5a2a3c'); t.px(cx + i + 1, sy + 2, '#2e1020'); t.px(cx + i + (yon > 0 ? 2 : 0), sy + 4, '#f0b070'); }
  t.cizgi(cx - se, sy + sh, cx - se - 5, sy + sh + 20, '#54244c'); t.cizgi(cx + se - 2, sy + sh, cx + se + 2, sy + sh + 13, '#7c3a56');
  t.kutu(cx - 1, y + 6, 3, 3, '#3a1636'); t.kutu(cx - 1, y - 2, 3, 8, '#ffb040'); t.kutu(cx, y - 5, 1, 11, '#fff0cf'); isit(t, cx, y - 10, R * 0.5, R * 0.75, '#ffd070', 0.5);
}

// Kaya sütunu: iki yanı kırık çizgi, düşey çatlaklar ve yatay katmanlar
function kaya(t, sol, sag, y0, y1, yon, ust) {
  for (let y = y0; y <= y1; y++) {
    const a = Math.round(sirt(sol, y) + (bulanik(y / 5, sol[0][1]) - 0.5) * 7), b = Math.round(sirt(sag, y) + (bulanik(y / 5, sag[0][1] + 40) - 0.5) * 7);
    for (let x = a; x <= b; x++) {
      const s = ((x - a) / Math.max(1, b - a)) * 2 - 1, c = gur(x / 4.5 + gur(x / 9, y / 14) * 2, y / 26), k = gur(x / 14, y / 3.2);
      let v = 0.42 - s * yon * 0.36 + (c - 0.5) * 0.62 + (k - 0.5) * 0.2 - ((y - y0) / (y1 - y0)) * 0.12;
      if (c < 0.24) v -= 0.2; if ((yon > 0 ? x - a : b - x) < 2) v += 0.25;
      t.px(x, y, ton(KAYA, v, x, y));
    }
    if (ust && y < y0 + 4) for (let x = a; x <= b; x++) if (y < y0 + 1 + gur(x / 2, 7) * 4) t.px(x, y, y === y0 ? '#c8804e' : '#5e3a48');
  }
}
function selvi(t, x, y, h) { for (let j = 0; j < h; j++) { const g = Math.round(2.6 * sin(Math.min(1, (j + 1) / h * 1.1) * Math.PI * 0.82)); for (let i = -g; i <= g; i++) t.px(x + i, y - h + j, i <= -g + 1 ? '#b8684e' : (i + j) % 3 ? '#38183e' : '#5a2a48'); } t.px(x, y, '#1e0c2a'); }
// Kiremit çatılı taş ev; güneş soldan
function ev(t, x, y, w, h, tip, r) {
  const D = ['#4a2048', '#7c3a56', '#b8625c', '#ee9a6c', '#ffc890'];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + i, y - h + j, ton(D, 0.86 - (i / w) * 0.52 + (karma((x + i) >> 1, y + j) - 0.5) * 0.16 - (j / h) * 0.06, x + i, y + j));
  for (let j = 5; j < h - 3; j += 8) for (let i = 3; i < w - 3; i += 6) { const a = r() < 0.72; t.kutu(x + i, y - h + j, 2, 4, a ? '#ffe28a' : '#3a1640'); t.kutu(x + i - 1, y - h + j, 1, 4, '#5e2650'); t.kutu(x + i, y - h + j + 4, 2, 1, '#54244c'); }
  if (tip === 'kubbe') { const q = Math.round(w / 2); for (let j = 0; j <= q; j++) { const g = Math.round(Math.sqrt(q * q - (q - j) ** 2)); for (let i = -g; i <= g; i++) t.px(x + q + i, y - h - q + j, ton(BEZ.c, 0.62 - (i / q) * 0.42 - (j / q) * 0.08, x + i, y + j)); } t.kutu(x - 1, y - h, w + 2, 1, '#ffc890'); t.kutu(x + q, y - h - q - 6, 1, 6, '#ffd078'); t.kutu(x + q - 1, y - h - q - 3, 3, 2, '#ffd078'); return; }
  const c = tip === 'kule' ? Math.round(w * 1.15) : Math.round(w * 0.42);
  for (let j = 0; j <= c; j++) { const g = (w / 2 + 2) * (j / c); for (let i = -Math.round(g); i <= g; i++) t.px(x + w / 2 + i, y - h - c + j, ton(BEZ.a, 0.6 - (i / (w / 2)) * 0.36 + ((j % 3 === 0) ? -0.16 : 0.04), x + i, y + j)); }
  t.kutu(x - 1, y - h + 1, w + 2, 1, '#54244c');
}

function sahne() {
  const t = new Tuval(W, H), r = rng(77);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = Math.hypot((x - GX) / 1.7, y - GY); t.px(x, y, ton(GOK, sinir((y / 232) ** 1.55 * 0.8 + Math.max(0, 1 - d / 150) * 0.3, 0, 1), x, y)); }
  for (let k = 0; k < 120; k++) { const x = r() * W, y = r() ** 1.5 * 120; t.px(x, y, k % 5 ? '#91306a' : '#ffd9c0'); }
  // yüksek tüy bulutlar: güneşe doğru yelpazelenir
  for (let k = 0; k < 26; k++) { const x0 = r() * W, y0 = 66 + r() * 104, L = 40 + r() * 100, e = (x0 - GX) / 2600; for (let i = 0; i < L; i++) { const g = 2.4 * sin((i / L) * Math.PI) * gur(i / 9, k * 7), y = y0 + e * i + sin(i / 17 + k) * 1.5; for (let q = 0; q < g; q++) { const c = t.al(Math.round(x0 + i), Math.round(y - q)); if (c) t.px(x0 + i, y - q, kar(c, q ? '#ff8a78' : '#ffb888', 0.42)); } } }
  // güneş ve huzmeler
  for (let y = 60; y < 230; y++) for (let x = 0; x < W; x++) { const a = Math.atan2(GY - y, x - GX), d = Math.hypot(x - GX, y - GY); if (a > 0.05 && gur(a * 9 + 3, 2) > 0.56 && d > 30) { const v = (1 - d / 280) * 1.5; if (v > esik(x, y)) t.px(x, y, kar(t.al(x, y), '#ffc47a', 0.13)); } }
  isit(t, GX, GY, 96, 80, '#ffd08a', 0.62);
  t.daire(GX, GY - 8, 22, (i, j) => (j < -12 ? '#fff6d0' : j < 2 ? '#ffe9a6' : '#ffd47c'));
  // uzak bulut kuleleri
  for (const [x, w, h] of [[40, 110, 54], [120, 80, 30], [262, 74, 30], [386, 66, 34], [420, 60, 20], [590, 130, 66], [512, 70, 28]]) kume(t, x, 222, w, h, UZAK, r, 9);
  deniz(t, 217, UZAK, r, 7, 12, 34);
  // uzak balonlar ve kuş sürüsü
  balon(t, 284, 110, 11, 1, ['a', 'b']); balon(t, 408, 142, 8, -1, ['c', 'd']); balon(t, 376, 96, 6, -1, ['a', 'd']); balon(t, 104, 178, 9, 1, ['c', 'b']); balon(t, 596, 120, 10, -1, ['d', 'c']);
  for (let k = 0; k < 13; k++) { const x = 336 + Math.abs(k - 5) * 7 + (r() * 3 | 0), y = Math.round(118 + (k - 5) * 3.4); t.px(x, y, '#54244c'); t.px(x - 1, y - 1, '#54244c'); t.px(x + 1, y - 1, '#54244c'); if (k % 2) { t.px(x - 2, y - 1, '#54244c'); t.px(x + 2, y - 1, '#54244c'); } }
  deniz(t, 234, ORTA, r, 11, 20, 46);
  // sağ: iki kaya sütunu, asma köprü, teraslı köy
  kaya(t, [[176, 524], [205, 520], [240, 512], [290, 500]], [[176, 566], [210, 570], [250, 580], [290, 590]], 176, 290, 1, 1);
  kaya(t, [[158, 428], [182, 420], [214, 424], [250, 408], [290, 396]], [[158, 488], [190, 494], [220, 486], [250, 500], [290, 512]], 158, 290, 1, 1);
  kaya(t, [[190, 414], [210, 408], [250, 400], [290, 388]], [[190, 442], [230, 446], [290, 440]], 190, 290, 1, 1);
  ev(t, 466, 160, 15, 24, 'ev', r); ev(t, 436, 160, 14, 26, 'ev', r); ev(t, 448, 160, 20, 40, 'kubbe', r); ev(t, 474, 161, 9, 48, 'kule', r); ev(t, 430, 161, 12, 15, 'ev', r); ev(t, 456, 162, 22, 14, 'ev', r);
  ev(t, 415, 192, 12, 14, 'ev', r); ev(t, 427, 192, 10, 20, 'ev', r); selvi(t, 412, 191, 14); selvi(t, 440, 192, 17); selvi(t, 486, 160, 18); selvi(t, 428, 160, 15); selvi(t, 452, 162, 11);
  ev(t, 536, 178, 16, 18, 'ev', r); ev(t, 551, 178, 8, 38, 'kule', r); selvi(t, 530, 178, 15); selvi(t, 563, 178, 17);
  for (let k = 0; k < 22; k++) { const y = 163 + k * 1.3; t.kutu(446 - k * 0.35 - (k % 2), y, 5, 1, k % 2 ? '#f0a86e' : '#54244c'); }
  const ky = (x) => 170 + 12 * sin(((x - 491) / 34) * Math.PI) + (x - 491) * 0.28;
  for (let x = 491; x <= 526; x++) { t.px(x, ky(x), '#ffb878'); t.px(x, ky(x) + 1, '#35153c'); t.px(x, ky(x) - 7, '#b05c5c'); if (x % 4 === 0) t.kutu(x, ky(x) - 7, 1, 7, '#7c3a56'); }
  // şelale köyden bulutlara dökülür
  for (let y = 164; y < 262; y++) for (let i = 0; i < 5; i++) { const X = 470 + i + Math.round(sin(y / 24) * 1.5); t.px(X, y, ton(['#b05c74', '#ee9a90', '#ffd0b0', '#fff0dc'], gur(X * 0.9, y / 7 - i) + 0.12, X, y)); }
  for (const [x, y] of [[446, 210], [434, 224], [480, 206], [540, 208], [556, 226]]) { t.kutu(x, y, 3, 4, '#ffe28a'); t.kutu(x - 1, y - 1, 5, 1, '#54244c'); isit(t, x + 1, y + 2, 9, 9, '#ffb060', 0.5); }
  deniz(t, 262, YAKIN, r, 15, 26, 62);
  balon(t, 200, 84, 53, 1, ['a', 'c']);
  deniz(t, 296, DIP, r, 19, 26, 78);
  for (let y = 300; y < H; y++) for (let x = 0; x < W; x++) t.tara(x, y, (y - 299) / 14, ton(DIP, 0.42 - (y - 300) / 130 + (bulanik(x / 40, y / 9) - 0.5) * 0.3, x, y));
  azalt(t, 240);
  return t;
}

module.exports = { sahne, zemin: '#1d0c30', perde: '26, 13, 31', yol: ['#c25a6e', '#64265a', '#2c1038'] };
