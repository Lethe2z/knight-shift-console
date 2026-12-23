'use strict';
// Kızıl Gece: gotik bir şatonun tonozlu salonu. Solda üç sivri kemerli dev pencere ve ardında kanlı ay ile sivri kuleler,
// sağda mumlarla aydınlanan dikenli boru org; yerde pencerenin kızıl ışık izi, sarkan sancaklar, güller.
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
const TAS = ['#0b0304', '#170708', '#260c0e', '#3a1216', '#561c1e', '#7c2a28'];
const DEMIR = ['#070203', '#120506', '#210a0c', '#3c1416', '#6a2422'];
const BORU = ['#1a0506', '#3c0d0e', '#6e1a16', '#a83a22', '#de7a3c', '#ffd08a'];
const AHSAP = ['#0e0304', '#1f0808', '#381010', '#5a1c16', '#8a3420', '#c45c30'];
const GOK = ['#22060a', '#3c090d', '#5e0e12', '#8a1717', '#b92822', '#e2492e'];
const BEZ = ['#1e0406', '#430809', '#7f1010', '#b91c1c', '#e8403a'];
const AY = ['#8a1712', '#c02a1c', '#e8502c', '#ff8650', '#ffb884'];
const TABAN = 284;

// Sivri kemer yarı genişliği: tepeden dy aşağıda (yari: tam yarım açıklık)
function kemer(dy, yari) { const R = yari * 2.1, h = Math.sqrt(R * R - (R - yari) ** 2); if (dy < 0) return -1; if (dy >= h) return yari; return Math.sqrt(R * R - (h - dy) ** 2) - (R - yari); }
const kemerBoy = (yari) => { const R = yari * 2.1; return Math.sqrt(R * R - (R - yari) ** 2); };

function duvar(t) {
  for (let y = 0; y < TABAN; y++) for (let x = 0; x < W; x++) {
    const s = Math.floor(y / 11), k = (s % 2) * 13, a = Math.floor((x + k) / 26), jx = (x + k) % 26, jy = y % 11, h = karma(a, s);
    let v = 0.36 + (h - 0.5) * 0.2 + (bulanik(x / 11, y / 8) - 0.5) * 0.3 - Math.abs(x - 320) / 2600 + (y - 150) / 1300;
    if (jy === 0 || jx === 0) v -= 0.2; else if (jy === 1 || jx === 1) v += 0.07;
    if (h > 0.93 && Math.abs(jx - 9 - sin(jy) * 2) < 0.8) v -= 0.2;
    t.px(x, y, ton(TAS, v, x, y));
  }
}
// Demet sütun: yan yana silmeler, halkalar, yaprak başlık
function sutun(t, x, g, y0, y1, isikYon) {
  for (let y = y0; y < y1; y++) for (let i = -g; i <= g; i++) {
    const s = ((i + g) / (g * 2 + 1)) * 5, f = s - Math.floor(s), n = Math.floor(s) - 2;
    t.px(x + i, y, ton(TAS, 0.38 + sin(f * Math.PI) * 0.2 + (isikYon * (f - 0.5)) * 0.42 + n * isikYon * 0.05 + (bulanik(x + i, y / 6) - 0.5) * 0.12 - (f < 0.12 ? 0.2 : 0), x + i, y));
  }
  const halka = (y, h, e) => { for (let j = 0; j < h; j++) { const q = g + e - Math.abs(j - (h >> 1)); for (let i = -q; i <= q; i++) t.px(x + i, y + j, ton(TAS, 0.68 - (j / h) * 0.5 + (i / q) * isikYon * 0.22, x + i, y + j)); } };
  halka(y1 - 8, 8, 6); halka(y1 - 16, 6, 4); halka(y1 - 62, 5, 2);
  for (let j = 0; j < 14; j++) { const q = g + 7 - Math.round(j * 0.5); for (let i = -q; i <= q; i++) { const l = Math.abs(((i + 60) % 6) - 3); t.px(x + i, y0 + j, ton(TAS, j < 3 ? 0.8 : 0.62 - j * 0.02 - l * 0.12 + (i / q) * isikYon * 0.2, x + i, y0 + j)); } }
}
// Tonoz kaburgaları: sütun başlarından yukarı açılan kavisli demetler
function tonoz(t, x0, x1, yb) {
  const m = (x0 + x1) / 2, yari = (x1 - x0) / 2, h = kemerBoy(yari) * 0.62;
  for (let x = x0; x <= x1; x++) { let q = 0; while (q < h && kemer(q / 0.62, yari) < Math.abs(x - m)) q++; const y = Math.round(yb - h + q); for (let k = -5; k <= 3; k++) t.px(x, y + k, ton(TAS, [0.3, 0.55, 0.78, 0.66, 0.5, 0.62, 0.36, 0.2, 0.05][k + 5] + (x < m ? 0.1 : -0.05), x, y + k)); for (let yy = 0; yy < y - 5; yy++) { const c = t.al(x, yy); if (c) t.px(x, yy, ton(TAS, 0.17 + (((x - m) * 0.5 + yy) % 9 === 0 ? -0.1 : 0) + (yy / yb) * 0.12 + (bulanik(x / 8, yy / 8) - 0.5) * 0.16, x, yy)); } }
  t.daire(m, yb - Math.round(h) - 2, 6, (i, j) => ton(TAS, 0.62 - (i + j) / 16 + (Math.hypot(i, j) < 3 ? -0.3 : 0), i + 9, j + 9));
}

// Pencerenin ardındaki dünya: kızıl gök, kanlı ay, iğne kuleli kent
function manzara(r) {
  const m = new Tuval(200, 210), ax = 101, ay = 107;
  for (let y = 0; y < 210; y++) for (let x = 0; x < 200; x++) m.px(x, y, ton(GOK, 0.12 + (y / 210) * 0.8 + Math.max(0, 1 - Math.hypot(x - ax, y - ay) / 95) * 0.45 + (bulanik(x / 30, y / 7) - 0.5) * 0.36, x, y));
  m.daire(ax, ay, 29, (i, j) => { const d = Math.hypot(i, j) / 29, l = bulanik((i + 50) / 11, (j + 50) / 11), k = Math.hypot(i - 10, j + 8) < 5 || Math.hypot(i + 11, j - 8) < 4 || Math.hypot(i - 3, j - 16) < 3 ? -0.16 : 0; return ton(AY, 0.74 - (i + j) / 130 - d * d * 0.16 - (l > 0.52 ? 0.25 : 0) + k, i + 40, j + 40); });
  for (const [x, y, L] of [[70, 62, 70], [112, 122, 74], [74, 98, 44], [30, 50, 50]]) for (let i = 0; i < L; i++) { const g = 3 * sin((i / L) * Math.PI) * (0.5 + gur(i / 6, y)); for (let q = 0; q < g; q++) m.px(x + i, y - q, q > g - 1.3 ? '#e2492e' : '#5e0e12'); }
  const kule = (x, y, g, c, i) => { for (let j = y; j < 210; j++) for (let k = -g; k <= g; k++) m.px(x + k, j, k === -g ? i : c); const h = g * 5; for (let j = 0; j < h; j++) { const q = (g + 1) * (j / h); for (let k = -Math.round(q); k <= q; k++) m.px(x + k, y - h + j, k <= -q + 1 ? i : c); } m.kutu(x, y - h - 6, 1, 7, c); for (let j = y + 5; j < 190; j += 11) if (r() < 0.6) { m.kutu(x - 1 + (g > 5 ? (j % 3) * 2 - 2 : 0), j, 2, 4, '#ffb060'); } };
  for (const [x, y, g] of [[12, 130, 4], [34, 138, 6], [58, 120, 4], [150, 128, 5], [172, 118, 4], [190, 136, 6], [84, 142, 5], [128, 140, 4]]) kule(x, y, g, '#6a1113', '#a02420');
  for (let x = 0; x < 200; x++) m.kutu(x, 152 - ((x >> 2) % 2) * 4 - Math.round(sin(x / 20) * 3), 1, 60, '#4a0b0e');
  for (const [x, y, g] of [[24, 150, 7], [48, 160, 5], [70, 146, 5], [116, 152, 7], [90, 158, 4], [123, 146, 4], [142, 156, 6], [164, 144, 6], [184, 158, 5]]) kule(x, y, g, '#280609', '#8a1a18');
  for (let x = 0; x < 200; x++) m.kutu(x, 172 - ((x >> 2) % 2) * 4, 1, 40, '#1a0406');
  for (const [x, y, b] of [[60, 58, 0], [150, 60, 0], [112, 92, 1], [40, 90, 1], [86, 100, 0], [150, 76, 1], [100, 60, 0]]) m.sprite(x, y, b ? ['k..k..k', 'kkkkkkk', '.k.k.k.'] : ['k....k....k', 'kk..kkk..kk', 'kkkkkkkkkkk', '.kk.kkk.kk.', '.....k.....'], { k: '#1a0406' });
  return m;
}
function pencere(t, x0, ust, alt, r) {
  const m = manzara(r), don = [[34, 27, 26], [100, 33, 0], [166, 27, 26]];
  for (const [cx, yari, dy] of don) {
    for (let y = ust + dy - 12; y < alt + 8; y++) { const e = kemer(y - ust - dy + 12, yari + 9); for (let i = -Math.ceil(e); i <= e; i++) if (e > 0) { const k = e - Math.abs(i); t.px(x0 + cx + i, y, ton(TAS, (k < 2 ? 0.86 : k < 4 ? 0.3 : k < 6 ? 0.62 : 0.14) + (i > 0 ? 0.1 : -0.06), x0 + cx + i, y)); } }
    for (let y = ust + dy; y < alt; y++) {
      const e = kemer(y - ust - dy, yari); if (e <= 0) continue;
      for (let i = -Math.floor(e); i <= e; i++) t.px(x0 + cx + i, y, m.al(cx + i, y - ust));
      // vitray kenar bordürü
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) t.px(x0 + cx + s * (Math.floor(e) - k), y, k === 0 || k === 3 ? DEMIR[1] : (y >> 2) % 3 === 0 ? '#ff9a50' : (y >> 2) % 3 === 1 ? '#b91c1c' : '#6a0e14');
    }
    // demir bölmeler
    const yb = ust + dy + Math.round(kemerBoy(yari));
    for (let y = yb; y < alt; y++) for (const i of [-Math.round(yari * 0.36), Math.round(yari * 0.36)]) { t.px(x0 + cx + i, y, DEMIR[1]); t.px(x0 + cx + i + 1, y, DEMIR[3]); }
    for (let y = yb + 22; y < alt - 6; y += 26) t.kutu(x0 + cx - yari, y, yari * 2 + 1, 1, DEMIR[1]);
    t.kutu(x0 + cx - yari, yb, yari * 2 + 1, 2, DEMIR[1]);
    // tepedeki gül: yapraklı daire
    const gy = yb - Math.round(yari * 0.62), R = Math.round(yari * 0.42);
    for (let j = -R - 1; j <= R + 1; j++) for (let i = -R - 1; i <= R + 1; i++) { const d = Math.hypot(i, j), a = Math.atan2(j, i); if (d > R + 1) continue; const p = Math.abs(sin(a * 3)); t.px(x0 + cx + i, gy + j, d > R - 0.6 ? DEMIR[1] : d < R * 0.24 ? '#ffc070' : p < 0.24 ? DEMIR[1] : d < R * 0.55 ? '#ff8a48' : ton(['#7a0f14', '#b91c1c', '#e8403a'], 0.9 - d / R * 0.5 + (i < 0 ? 0.1 : -0.1), i + 40, j + 40)); }
  }
  // pervaz
  for (let j = 0; j < 12; j++) for (let x = x0 - 8; x < x0 + 208; x++) t.px(x, alt + j, ton(TAS, j < 2 ? 0.95 : j < 5 ? 0.6 : j === 5 ? 0.1 : 0.42 - j * 0.02, x, alt + j));
}
function mum(t, x, y, h, k = 1) { t.kutu(x - k, y - h, k * 2 + 1, h, '#c89a78'); t.kutu(x + k, y - h, 1, h, '#7a3a2c'); t.px(x - k, y - h, '#ffe0b0'); if (h > 5) t.kutu(x - k, y - h, 1, 4, '#ffe0b0'); t.px(x, y - h - 1, '#2a0a08'); t.kutu(x, y - h - 4, 1, 3, '#ffb040'); t.px(x, y - h - 2, '#fff2c8'); t.px(x, y - h - 5, '#ff7a30'); }
function boru(t, x, g, y0, y1) { // ağızlı org borusu
  for (let y = y0; y < y1; y++) for (let i = 0; i < g; i++) { const s = i / (g - 1); t.px(x + i, y, ton(BORU, 0.34 + Math.exp(-(((s - 0.3) / 0.17) ** 2)) * 0.5 + Math.exp(-(((s - 0.95) / 0.12) ** 2)) * 0.18 - s * 0.2 + (y - y0 < 3 ? 0.14 : 0) + ((y - y0) / (y1 - y0)) * 0.12 - 0.05, x + i, y)); }
  t.kutu(x, y0, g, 1, '#ffd08a'); t.kutu(x, y0 + 4, g, 1, BORU[1]);
  const a = y1 - Math.round(g * 1.2) - 6; for (let j = 0; j < 7; j++) { const q = Math.round((g / 2 - 1) * (1 - j / 8)); t.kutu(x + (g >> 1) - q, a - j, q * 2 + (g % 2), 1, j === 0 ? '#ffd08a' : BORU[0]); }
}
function org(t, x, r) { // x: orta
  const y1 = TABAN;
  // gövde
  const pan = (dx, y, w, h) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = Math.min(i, j, w - 1 - i, h - 1 - j); t.px(x + dx + i, y + j, ton(AHSAP, (k === 0 ? 0.1 : k === 1 ? (i < w / 2 || j < 2 ? 0.8 : 0.45) : k === 2 ? 0.2 : 0.42 + (gur((x + dx + i) / 2, (y + j) / 16) - 0.5) * 0.3) - Math.abs(dx + i) / 420, x + dx + i, y + j)); } };
  // boru öbekleri (arkadan öne)
  const ob = [[-72, 5, 11, (k) => 106 + Math.abs(k - 2) * 7], [-15, 5, 6, (k) => 84 + Math.abs(k - 2) * 8], [16, 5, 11, (k) => 106 + Math.abs(k - 2) * 7]];
  t.kutu(x - 78, 128, 157, 100, '#0e0304');
  for (let k = 0; k < 7; k++) { boru(t, x - 15 - 0 + k * 4.4 | 0, 4, 122 + Math.abs(k - 3) * -4, 206); }
  for (const [dx, n, g, f] of [ob[0], ob[2]]) for (let k = 0; k < n; k++) boru(t, x + dx + k * (g + 0) + (dx > 0 ? 2 : 0), g, f(k), 212);
  for (let k = 0; k < 5; k++) boru(t, x - 20 + k * 8, 8, 92 + Math.abs(k - 2) * 8, 196);
  // direkler ve sivri tepelikler
  for (const [dx, y0, g] of [[-79, 104, 3], [-21, 96, 3], [21, 96, 3], [79, 104, 3]]) {
    for (let y = y0; y < 214; y++) for (let i = -g; i <= g; i++) t.px(x + dx + i, y, ton(AHSAP, 0.55 - (i / g) * 0.3 + (y % 17 < 2 ? 0.25 : 0), x + dx + i, y));
    for (let j = 0; j < 22; j++) { const q = Math.round((g + 2) * (j / 22)); for (let i = -q; i <= q; i++) t.px(x + dx + i, y0 - 22 + j, ton(AHSAP, 0.62 - (i / 5) * 0.35, x + dx + i, y0 + j)); if (j % 5 === 4) { t.px(x + dx - q - 1, y0 - 22 + j, AHSAP[4]); t.px(x + dx + q + 1, y0 - 22 + j, AHSAP[3]); } }
    t.kutu(x + dx - g - 2, y0, g * 2 + 5, 2, AHSAP[5]); t.kutu(x + dx, y0 - 26, 1, 5, '#ffd08a');
  }
  // oymalı kemer saçaklar
  for (const [a, b, y] of [[-76, -24, 118], [24, 76, 118], [-18, 18, 108]]) { const m = (a + b) / 2, yr = (b - a) / 2; for (let i = a; i <= b; i++) { const q = Math.round(((i - m) / yr) ** 2 * 13), z = Math.abs(((i - a) % 7) - 3); void q; for (let j = 0; j < 4; j++) t.px(x + i, 210 + (y > 110 ? 0 : -14) + j, ton(AHSAP, j === 0 ? 0.95 : 0.5 - z * 0.1, x + i, j)); } }
  // orta kabin, klavyeler, nota, pedallar
  pan(-84, 213, 169, 30); pan(-78, 243, 40, 41); pan(39, 243, 40, 41); pan(-38, 243, 77, 41);
  for (const dx of [-76, -50, 28, 54]) { for (let j = 0; j < 20; j++) { const e = kemer(j, 9); for (let i = -Math.floor(e); i <= e; i++) t.px(x + dx + 11 + i, 218 + j, Math.abs(i) > e - 1.4 ? '#c45c30' : (i + j) % 5 === 0 || (i - j + 40) % 5 === 0 ? '#5a1c16' : '#0e0304'); } }
  t.kutu(x - 22, 217, 45, 24, '#160505'); t.kutu(x - 22, 217, 45, 1, '#c45c30');
  t.kutu(x - 13, 217, 12, 12, '#e8c8a0'); t.kutu(x, 217, 12, 12, '#c89a78'); for (let j = 2; j < 11; j += 3) { t.kutu(x - 11, 217 + j, 8, 1, '#8a4a38'); t.kutu(x + 2, 217 + j, 8, 1, '#7a3a2c'); }
  for (const s of [-1, 1]) for (let j = 0; j < 3; j++) for (let k = 0; k < 2; k++) t.kutu(x + s * (17 + k * 3) - 1, 220 + j * 4, 2, 2, k ? '#ffd08a' : '#e8403a');
  for (let q = 0; q < 3; q++) { const y = 231 + q * 5, w = 21 + q * 2; t.kutu(x - w - 1, y - 1, w * 2 + 3, 6, '#381010'); t.kutu(x - w, y, w * 2 + 1, 3, '#f0d8b4'); for (let i = -w; i <= w; i++) { if ((i + 40) % 3 === 2) t.px(x + i, y + 2, '#8a4a38'); if ([0, 1, 3, 4, 5].includes(((i + 42) / 3 | 0) % 7) && (i + 42) % 3 === 0) t.kutu(x + i, y, 1, 2, '#160505'); } t.kutu(x - w, y + 3, w * 2 + 1, 1, '#c45c30'); }
  t.kutu(x - 30, 248, 61, 36, '#0b0304'); for (let i = -26; i <= 26; i += 4) { t.kutu(x + i, 272, 2, 10, '#5a1c16'); t.px(x + i, 272, '#c45c30'); }
  // tabure: kadife minder
  t.kutu(x - 17, 263, 35, 5, '#b91c1c'); t.kutu(x - 17, 263, 35, 1, '#ff7a60'); t.kutu(x - 17, 267, 35, 2, '#5a0c0e'); for (const i of [-15, 13]) { t.kutu(x + i, 269, 3, 16, AHSAP[3]); t.kutu(x + i, 269, 1, 16, AHSAP[5]); } t.kutu(x - 12, 278, 25, 2, AHSAP[3]);
  for (const [i, h] of [[-80, 9], [-74, 6], [-34, 7], [34, 8], [72, 7], [79, 10]]) mum(t, x + i, 213, h);
}
// Ayaklı şamdan: üç/beş kollu
function samdan(t, x, y, h) {
  t.kutu(x - 1, y - h, 3, h, DEMIR[2]); t.kutu(x - 1, y - h, 1, h, '#8a3420'); for (const q of [0.3, 0.6]) { t.kutu(x - 3, y - h * q, 7, 3, DEMIR[3]); t.kutu(x - 3, y - h * q, 7, 1, '#c45c30'); }
  for (let i = -9; i <= 9; i++) t.kutu(x + i, y - 3 + (Math.abs(i) > 6 ? 1 : 0), 1, 3, i < 0 ? DEMIR[4] : DEMIR[2]);
  for (const g of [8, 16]) for (let a = 0; a <= 20; a++) { const u = (a / 20) * Math.PI; const X = x + Math.cos(u) * g, Y = y - h + 2 + sin(u) * g * 0.6; t.px(X, Y, '#8a3420'); t.px(X, Y + 1, DEMIR[2]); }
  for (const i of [-16, -8, 0, 8, 16]) { const yy = y - h - (i === 0 ? 5 : 1); t.kutu(x + i - 3, yy, 7, 2, '#8a3420'); t.kutu(x + i - 3, yy, 7, 1, '#de7a3c'); mum(t, x + i, yy, i === 0 ? 11 : 6 + ((i * 7) & 3)); }
}
function sancak(t, x, y, w, h) {
  t.kutu(x - 3, y - 2, w + 6, 2, '#8a3420'); t.kutu(x - 3, y - 2, w + 6, 1, '#de7a3c'); t.daire(x - 4, y - 1, 1, '#ffd08a'); t.daire(x + w + 3, y - 1, 1, '#ffd08a');
  for (let i = 0; i < w; i++) { const L = h + Math.round(Math.abs(i - (w - 1) / 2) * -0.9 + w * 0.45) + Math.round(sin(i * 0.9)); for (let j = 0; j < L; j++) { const k = i === 1 || i === w - 2 || j === L - 3; t.px(x + i, y + j, k ? '#de7a3c' : ton(BEZ, 0.52 + sin(i * 0.75 + j * 0.03) * 0.22 - j / h * 0.16 + 0.05, x + i, y + j)); } }
  // arma: diken halkası içinde gül
  const cx = x + (w >> 1), cy = y + Math.round(h * 0.45);
  for (let a = 0; a < 40; a++) { const u = (a / 40) * 6.283; t.px(cx + Math.cos(u) * 8, cy + sin(u) * 8, '#ffb060'); if (a % 5 === 0) t.px(cx + Math.cos(u) * 10, cy + sin(u) * 10, '#ffb060'); }
  t.daire(cx, cy, 5, (i, j) => { const d = Math.hypot(i, j), a = Math.atan2(j, i) + d * 0.9; return d > 5 ? null : sin(a * 2.5) > 0.35 ? '#5a0c0e' : d < 2 ? '#ffd08a' : '#ff8a60'; });
}
function avize(t, x, y) {
  t.kutu(x, 0, 1, y - 14, '#3c1416'); for (let j = 0; j < y - 14; j += 4) t.kutu(x - 1, j, 3, 2, '#6a2422');
  for (const s of [-1, 1]) t.cizgi(x, y - 14, x + s * 34, y, '#6a2422');
  for (let i = -38; i <= 38; i++) { const e = Math.sqrt(1 - (i / 39) ** 2) * 6; t.kutu(x + i, y - e, 1, 2, '#3c1416'); t.kutu(x + i, y + e, 1, 3, i % 6 ? '#6a2422' : '#de7a3c'); t.px(x + i, y + e, '#c45c30'); }
  for (const i of [-36, -24, -12, 0, 12, 24, 36]) { const e = Math.sqrt(1 - (i / 39) ** 2) * 6; mum(t, x + i, Math.round(y + e), 6, 1); if (i % 24 === 0) t.kutu(x + i, y + e + 3, 1, 5, '#c45c30'); }
}
function gulCalisi(t, x, y, w, h, r) {
  for (let k = 0; k < w * 1.3; k++) { const u = r() * 2 - 1, X = x + u * w / 2, L = h * (1 - u * u * 0.8) * (0.4 + r() * 0.6); t.cizgi(X, y, X + u * 5, y - L, k % 3 ? '#1a0a08' : '#3a1212'); t.px(X + u * 4, y - L * 0.7, '#4a2018'); t.px(X + u * 4 + 1, y - L * 0.7, '#2c120e'); }
  for (let k = 0; k < w / 4; k++) { const u = r() * 2 - 1, X = Math.round(x + u * w / 2 * 0.95), Y = Math.round(y - h * (1 - u * u * 0.75) * (0.35 + r() * 0.65)); t.sprite(X - 2, Y - 2, ['.rh..', 'rhrh.', 'rrdrr', '.rdr.'], { r: '#c01c20', h: '#ff6a58', d: '#5a0810' }); }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(666);
  duvar(t);
  // sivri kör kemerler (duvar oyuğu) sağda orgun ardında
  for (let y = 70; y < TABAN; y++) { const e = kemer(y - 70, 100); for (let i = -Math.ceil(e); i <= e; i++) if (e > 0) { const k = e - Math.abs(i); const X = 446 + i; if (k < 6) t.px(X, y, ton(TAS, k < 1 ? 0.15 : k < 3 ? 0.72 : k < 5 ? 0.4 : 0.05, X, y)); else t.px(X, y, ton(TAS, 0.14 + (bulanik(X / 9, y / 9) - 0.5) * 0.2 + ((y % 13 === 0) ? -0.1 : 0), X, y)); } }
  tonoz(t, 70, 330, 108); tonoz(t, 330, 562, 108); tonoz(t, -160, 70, 108); tonoz(t, 562, 800, 108);
  pencere(t, 98, 92, 254, r);
  // pencere altı lambri
  for (let x = 88; x < 314; x += 1) for (let y = 266; y < TABAN; y++) { const k = (x - 88) % 28; t.px(x, y, ton(AHSAP, k < 2 ? 0.5 : k === 2 ? 0.05 : y < 268 ? 0.6 : 0.24 + (gur(x / 2, y / 9) - 0.5) * 0.2, x, y)); }
  sancak(t, 20, 128, 27, 84); sancak(t, 590, 128, 27, 84);
  org(t, 446, r);
  for (const [x, y] of [[70, 1], [328, 1], [562, -1]]) sutun(t, x, 11, 104, TABAN, y);
  avize(t, 196 + 134, 74);
  samdan(t, 352, TABAN + 2, 62); samdan(t, 540, TABAN + 2, 62); samdan(t, 98, TABAN + 2, 52);
  // zemin: parlak mermer karolar (tek kaçış), üzerinde pencerenin ışık izi ve yansımalar
  const ust = t.d.slice();
  for (let y = TABAN; y < H; y++) for (let x = 0; x < W; x++) {
    const z = 120 / (y - TABAN + 9), wx = (x - 320) * z / 13, wz = z * 7.5, d = y - TABAN, k = (Math.floor(wx + 400) + Math.floor(wz)) & 1, ky = Math.abs(wx - Math.round(wx)) < 0.02 * z || Math.abs(wz - Math.round(wz)) < 0.05;
    let c = ton(TAS, (k ? 0.36 : 0.16) - d / 260 + (bulanik(x / 14, y / 5) - 0.5) * 0.18 - (ky ? 0.12 : 0), x, y);
    const a = ust[Math.max(0, TABAN - 1 - Math.round(d * 1.5)) * W + sinir(x + Math.round(sin(y * 1.3) * (d / 22)), 0, W - 1)], g = Math.max(0, 0.34 - d / 150);
    if (a && g > 0) c = kar(c, a, Math.round(g * 12 + esik(x, y) - 0.5) / 12);
    for (const [px, w] of [[132, 25], [198, 31], [264, 25]]) { const m = px + d * 0.55, q = w * (1 + d / 120); if (Math.abs(x - m) < q && d > 3 && d < 62) { const b = Math.abs(Math.abs(x - m) - q * 0.36) < 1.2 || (d % 17) === 0; if (!b) c = kar(c, '#e0342a', Math.round((0.36 - d / 220) * 10 + esik(x, y) - 0.5) / 10); } }
    t.px(x, y, c);
  }
  // kızıl halı orgun önünde
  for (let y = TABAN + 2; y < H; y++) { const g = 34 + (y - TABAN) * 0.55; for (let i = -Math.round(g); i <= g; i++) { const k = g - Math.abs(i); t.px(446 + i, y, k < 2 ? '#8a3420' : k < 4 ? '#3c0808' : k < 5.4 ? '#a04a2c' : ton(BEZ, 0.36 - (y - TABAN) / 260 + (karma(446 + i, y) - 0.5) * 0.12 + ((Math.abs(i) * 2 + y) % 22 < 2 ? 0.12 : 0), 446 + i, y)); } }
  gulCalisi(t, 298, TABAN + 5, 44, 22, r); gulCalisi(t, 126, TABAN + 5, 34, 16, r); gulCalisi(t, 590, TABAN + 6, 60, 26, r); gulCalisi(t, 26, TABAN + 6, 60, 26, r);
  // ışıklar
  isit(t, 198, 168, 128, 112, '#ff3a28', 0.3);
  for (const [x, y, a] of [[352, 214, 44], [540, 214, 44], [98, 224, 38], [446, 206, 100], [330, 70, 74]]) isit(t, x, y, a, a * 0.8, '#ff9040', a > 60 ? 0.34 : 0.6);
  for (let k = 0; k < 70; k++) { const x = 100 + r() * 220, y = 130 + r() * 150; t.px(x, y, k % 3 ? '#b92822' : '#ff8650'); }
  for (let k = 0; k < 44; k++) { const x = 90 + r() * 240, y = TABAN + 3 + r() * 24; t.px(x, y, '#c01c20'); if (k % 2) t.px(x + 1, y, '#ff6a58'); }
  azalt(t, 240);
  return t;
}

module.exports = { sahne, zemin: '#170708', perde: '26, 8, 8', yol: ['#a02420', '#4a1214', '#1a0808'] };
