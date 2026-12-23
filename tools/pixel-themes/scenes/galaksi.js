'use strict';
// Galaksi Savaşı: ana geminin zırhlı güvertesinden bakış. Solda dalışa geçen av gemisi, sağda alev alan düşman kruvazörü; tüm gök ışık hızı çizgileriyle tek noktaya akar.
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
// Ayrı katmana çizip ışıklı üst / koyu alt kenarla basar
const katman = () => new Tuval(W, H);
function bas(t, k, ust, alt) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = k.d[y * W + x]; if (!c) continue;
    t.px(x, y, ust && !k.al(x, y - 1) ? ust : alt && !k.al(x, y + 1) ? alt : c);
  }
}
const karma = (a, b, s) => { let h = Math.imul(a + 374761, 668265263) ^ Math.imul(b + s * 97, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

const GOK = ['#02030a', '#040818', '#071029', '#0b1a40', '#12295f', '#1c4188', '#2a63b8'];
const SICAK = ['#0a0716', '#1a0c20', '#33122c', '#561b33', '#852a34'];
const MAVI = ['#0a1a3a', '#12386e', '#1c6bb4', '#35c8ff', '#9be8ff', '#ffffff'];
const GOVDE = ['#0b1226', '#1a2745', '#304468', '#50698f', '#7d97b8', '#b3c8dc', '#eaf6ff'];
const DUSMAN = ['#080a14', '#121625', '#1e2437', '#2e364c', '#444e66', '#656f86', '#949cae'];
const ATES = ['#3a0d1c', '#7a1a26', '#c8352e', '#ff6a35', '#ffa53d', '#ffd97a', '#fffbe0'];
const EK = ['#ffc53d', '#c98a1e', '#7a5012', '#ff4d5e', '#a3263c', '#ffffff', '#0e1a3d', '#24447a', '#08102a', '#163a72', '#235aa6', '#3f7fc8', '#4f93d8', '#6fb4e8'];
const VX = 322, VY = 176; // kaçış noktası

// Lazer: beyaz çekirdek, renkli kılıf, hale
function lazer(t, x0, y0, x1, y1, c, kalin) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i += 3) isik(t, x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, 7, 7, c, 0.16);
  if (kalin) for (const d of [-1, 1]) t.cizgi(x0, y0 + d, x1, y1 + d, c);
  t.cizgi(x0, y0, x1, y1, kalin ? '#ffffff' : c);
}
function patlama(t, cx, cy, R, n, r) {
  isik(t, cx, cy, R * 3, R * 2.6, '#ff6a35', 0.7);
  for (let j = -R * 1.3; j <= R * 1.3; j++) for (let i = -R * 1.3; i <= R * 1.3; i++) {
    const a = Math.atan2(j, i), k = R * (0.72 + 0.6 * n(cx + Math.cos(a) * 2.2 + 9, cy + Math.sin(a) * 2.2)), d = Math.hypot(i, j) / k;
    if (d > 1) continue;
    t.px(cx + i, cy + j, ton(Math.round(cx + i), Math.round(cy + j), 1.15 - d * 0.95 - 0.7 * (n((cx + i) / 6, (cy + j) / 6) - 0.4), ATES));
  }
  for (let k = 0; k < R * 2.4; k++) { // savrulan parçalar
    const a = r() * 6.283, d = R * (1.1 + r() * 1.6), u = 2 + r() * 4;
    t.cizgi(cx + Math.cos(a) * d, cy + Math.sin(a) * d, cx + Math.cos(a) * (d + u), cy + Math.sin(a) * (d + u), ATES[3 + Math.floor(r() * 3)]);
  }
}
// Küçük avcı: yön +1 sağa, -1 sola; iz bırakır
function avci(t, x, y, yon, dost) {
  const P = dost ? { a: '#eaf6ff', b: '#7d97b8', c: '#304468', m: '#35c8ff', o: '#ffc53d' } : { a: '#949cae', b: '#444e66', c: '#1e2437', m: '#ff4d5e', o: '#ffa53d' };
  const S = dost
    ? ['...bb............', '...abb...........', '....abb..mm......', '.obaaaaaabmaaa...', 'oobbooobbbbbbbbaa', '.obccccccccc.....', '....bbb..........', '...abb...........', '..aaaaaab........']
    : ['....aab..........', '...bb............', '..bcb....mm......', '.obaaabbmmabb....', 'oobbbbbbbbbbbbaaa', '.obcccccccbb.....', '..bcb............', '...bb............', '....aab..........'];
  t.sprite(yon > 0 ? x : x, y, S, P, yon < 0);
  const kx = yon > 0 ? x - 1 : x + 17;
  for (let i = 0; i < 26; i++) if (i < 8 || i % 3 < 2) t.px(kx - yon * i, y + 4, i < 4 ? '#ffffff' : dost ? (i < 14 ? '#35c8ff' : '#1c6bb4') : i < 14 ? '#ffa53d' : '#c8352e');
  isik(t, kx, y + 4, 10, 6, dost ? '#35c8ff' : '#ff6a35', 0.6);
}

function kahraman(t) {
  const ox = 142, oy = 214, a = -0.2, C = Math.cos(a), S = Math.sin(a);
  const d = ([x, y]) => [ox + x * C - y * S, oy + x * S + y * C];
  const ters = (x, y) => [(x - ox) * C + (y - oy) * S, -(x - ox) * S + (y - oy) * C];
  const bicim = (k, p, f) => cokgen(k, p.map(d), (x, y) => { const [u, v] = ters(x, y); return typeof f === 'function' ? f(u, v, x, y) : f; });
  // İtki alevi (arkada)
  for (const [y0, g] of [[-5, 1], [7, 1.1]]) {
    const [ax, ay] = d([-8, y0]), [bx, by] = d([-26, y0]);
    isik(t, ax, ay, 46, 26, '#35c8ff', 0.75); isik(t, bx, by, 60, 14, '#1c6bb4', 0.8);
    for (let i = 0; i < 66 * g; i++) { const u = i / (66 * g), y = 4.6 * (1 - u) ** 0.8 * (1 + 0.18 * Math.sin(i * 0.7)); for (let q = -y; q <= y; q += 0.5) { const [px, py] = d([-8 - i, y0 + q]); t.px(px, py, ton(Math.round(px), Math.round(py), 1.05 - u * 0.9 - Math.abs(q / y) * 0.35, MAVI)); } }
  }
  // Uzak kanat ve kuyruk
  let k = katman();
  bicim(k, [[34, -8], [76, -8], [44, -42], [22, -46], [20, -38]], (u, v, x, y) => ton(x, y, 0.3 + (v + 46) * 0.004 - (Math.round(u + v * 0.3) % 12 === 0 ? 0.15 : 0), GOVDE));
  bicim(k, [[24, -41], [46, -41], [42, -36], [22, -37]], '#a3263c');
  bas(t, k, GOVDE[4], GOVDE[0]);
  k = katman();
  { const [x0, y0] = d([14, -45]), [x1, y1] = d([66, -45]); tup(k, x0, y0, x1, y1, 2, 1.2, GOVDE); }
  bas(t, k);
  k = katman();
  bicim(k, [[6, -10], [34, -12], [16, -34], [4, -36]], (u, v, x, y) => ton(x, y, 0.5 + (u - 10) * 0.008, GOVDE));
  bicim(k, [[4, -36], [16, -34], [20, -29], [4, -30]], '#ffc53d');
  bas(t, k, GOVDE[6], GOVDE[1]);
  // Gövde
  k = katman();
  bicim(k, [[4, -9], [30, -14], [72, -15], [98, -11], [128, -3], [150, 4], [152, 6], [124, 10], [60, 13], [4, 11]], (u, v, x, y) => {
    let g = 0.86 - (v + 14) * 0.03;
    if (Math.abs(u - 40) < 0.7 || Math.abs(u - 68) < 0.7 || Math.abs(u - 118) < 0.7 || (Math.abs(v - 1) < 0.6 && u < 118)) g -= 0.28;
    g += (karma(Math.floor(u / 9), Math.floor(v / 5), 3) - 0.5) * 0.12;
    if (u > 124 && u < 134) return ton(x, y, 0.75 - (v + 4) * 0.06, ['#7a5012', '#c98a1e', '#ffc53d', '#ffd97a']);
    if (v > 3 && v < 6.5 && u > 42 && u < 118) return ton(x, y, 0.8 - (v - 3) * 0.1, ['#5b1a30', '#a3263c', '#ff4d5e']);
    return ton(x, y, g, GOVDE);
  });
  bas(t, k, GOVDE[6], GOVDE[0]);
  // Kokpit camı
  k = katman();
  bicim(k, [[66, -14], [76, -23], [92, -24], [106, -17], [116, -7], [98, -9]], (u, v, x, y) => ton(x, y, 0.95 - (v + 24) * 0.055 - (Math.abs(u - 88 - (v + 24) * 0.3) < 0.8 ? 0.5 : 0), ['#071029', '#12386e', '#1c6bb4', '#35c8ff', '#9be8ff']));
  bas(t, k, '#ffffff', GOVDE[1]);
  { const [x, y] = d([82, -16]); t.daire(Math.round(x), Math.round(y), 3, (i, j) => (i > 0 && j < 2 ? '#ffc53d' : '#0b1226')); }
  // Motorlar
  for (const y0 of [-5, 7]) { const [x0, y1] = d([-8, y0]), [x1, y2] = d([36, y0]); k = katman(); tup(k, x0, y1, x1, y2, 6, 7.4, GOVDE); bas(t, k, GOVDE[6], GOVDE[0]);
    for (const q of [-4, 4, 22, 24]) for (let v = -6; v <= 6; v++) { const [x, y] = d([q, y0 + v]); t.px(x, y, q === 22 ? '#ffc53d' : GOVDE[1]); }
    for (let v = -5; v <= 5; v++) for (let q = -9; q < -6; q++) { const [x, y] = d([q, y0 + v]); t.px(x, y, Math.abs(v) < 4 ? '#ffffff' : '#9be8ff'); } }
  // Yakın kanat: izleyiciye doğru açılır
  k = katman();
  bicim(k, [[24, 8], [92, 8], [58, 44], [44, 58], [14, 62], [12, 50]], (u, v, x, y) => {
    const s = u + v * 0.62; let g = 0.72 - (v - 8) * 0.004 + (karma(Math.floor(s / 13), Math.floor(v / 11), 8) - 0.5) * 0.2;
    if (Math.abs((s % 13) - 6) < 0.5 || Math.abs(((v + 2) % 11) - 5) < 0.45) g -= 0.24;
    if (v > 44 && v < 51) return ton(x, y, 0.75, ['#7a5012', '#c98a1e', '#ffc53d', '#ffd97a']);
    if (v > 30 && v < 33) return '#a3263c';
    return ton(x, y, g, GOVDE);
  });
  bas(t, k, GOVDE[6], GOVDE[1]);
  { const [x0, y0] = d([2, 61]), [x1, y1] = d([54, 61]), [x2, y2] = d([84, 61]); k = katman(); tup(k, x0, y0, x1, y1, 3.6, 3, GOVDE); tup(k, x1, y1, x2, y2, 1.4, 1, GOVDE); bas(t, k, GOVDE[6], GOVDE[0]); isik(t, x2, y2, 12, 12, '#35c8ff', 0.9); t.px(x2, y2, '#ffffff'); }
  return { namlu: d([84, 61]), uzak: d([66, -45]) };
}

function kruvazor(t, n) {
  const levha = (yon) => (x, y) => {
    const a = karma(Math.floor(x / 11), Math.floor(y / 6), 5), b = karma(Math.floor(x / 4), Math.floor(y / 3), 6);
    let g = yon + (a - 0.5) * 0.12 + (b > 0.9 ? 0.12 : b < 0.07 ? -0.14 : 0) + (x - 470) * 0.0004;
    if (x % 11 === 0 || y % 6 === 0) g -= 0.1;
    return ton(x, y, g, DUSMAN);
  };
  // Motor ışığı (sağ arka)
  for (const y of [150, 164, 178]) isik(t, 606, y, 52, 18, '#ff6a35', 0.9);
  let k = katman(); // alt omurga ve kanatçık
  cokgen(k, [[424, 186], [540, 188], [520, 214], [478, 226], [462, 212]], levha(0.22)); bas(t, k, DUSMAN[4], DUSMAN[0]);
  k = katman(); // komuta kulesi
  cokgen(k, [[470, 146], [484, 128], [560, 124], [582, 146]], levha(0.5));
  cokgen(k, [[496, 128], [502, 112], [546, 110], [554, 126]], levha(0.6));
  k.kutu(510, 102, 32, 9, DUSMAN[3]); k.kutu(504, 97, 44, 6, DUSMAN[4]); k.kutu(520, 90, 14, 8, DUSMAN[3]);
  bas(t, k, DUSMAN[6], DUSMAN[0]);
  for (let x = 507; x < 546; x += 2) t.px(x, 99, x % 6 === 1 ? '#fffbe0' : '#ffa53d');
  t.kutu(526, 76, 1, 15, DUSMAN[5]); t.kutu(531, 82, 1, 9, DUSMAN[4]); t.kutu(522, 81, 9, 1, DUSMAN[5]); t.px(526, 75, '#ff4d5e'); isik(t, 526, 75, 7, 7, '#ff4d5e', 0.9);
  k = katman(); // ana gövde: üst güverte aydınlık, alt karın karanlık
  cokgen(k, [[330, 172], [352, 160], [404, 152], [470, 145], [596, 140], [596, 164], [470, 166], [360, 172]], levha(0.66));
  cokgen(k, [[330, 172], [360, 172], [470, 166], [596, 164], [604, 182], [560, 194], [430, 190], [358, 181]], levha(0.3));
  bas(t, k, DUSMAN[6], DUSMAN[0]);
  for (let x = 344; x < 596; x++) { const y = Math.round(172 - (x - 344) * 0.032 + (x < 360 ? 1 : 0)); t.px(x, y, DUSMAN[0]); t.px(x, y + 1, '#a3263c'); if (x % 7 < 4) t.px(x, y + 2, '#ff4d5e'); }
  // Pencere sıraları
  for (const [x0, x1, y0, e] of [[384, 590, 159, 0.03], [420, 592, 153, 0.03], [392, 420, 180, 0], [478, 590, 178, -0.01], [488, 570, 184, 0]]) for (let x = x0; x < x1; x += 3) if (karma(x, y0, 2) > 0.36) t.px(x, Math.round(y0 - (x - x0) * e), karma(x, y0, 4) > 0.7 ? '#fffbe0' : '#ffa53d');
  for (const [x0, y0, w] of [[500, 118, 46], [492, 134, 72], [488, 140, 84]]) for (let x = x0; x < x0 + w; x += 3) if (karma(x, y0, 3) > 0.4) t.px(x, y0, '#ffd97a');
  // Hangar ağzı
  t.kutu(428, 173, 42, 13, DUSMAN[5]); for (let y = 174; y < 185; y++) for (let x = 430; x < 468; x++) t.px(x, y, ton(x, y, 0.2 + (y - 174) * 0.075, ATES));
  for (let x = 434; x < 468; x += 8) t.kutu(x, 174, 1, 11, '#3a0d1c'); t.sprite(441, 178, ['...bb....', 'bbbbbbbbb', '..bbbb...'], { b: '#080a14' }); isik(t, 448, 184, 40, 20, '#ffa53d', 0.45);
  // Taretler
  for (const [x, y, s] of [[392, 152, 1], [424, 148, 1.2], [454, 145, 1.2]]) { t.kutu(x - 5, y - 1, 11, 4, DUSMAN[2]); t.kutu(x - 4, y - 5 * s, 9, 5, DUSMAN[4]); t.kutu(x - 4, y - 5 * s, 9, 1, DUSMAN[6]); for (const q of [0, 2]) t.cizgi(x - 4, y - 3 * s + q, x - 14 * s, y - 7 * s + q, DUSMAN[5]); }
  // Karın antenleri
  for (const [x, l] of [[402, 10], [452, 14], [548, 12]]) { t.kutu(x, 188, 1, l, DUSMAN[4]); t.px(x, 188 + l, '#ff4d5e'); }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(63), n = gurultu(12), m = gurultu(45);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const b = n(x / 74, y / 48) * 0.7 + m(x / 30, y / 24) * 0.3, uz = Math.hypot((x - VX) / 330, (y - VY) / 190);
    const s = Math.exp(-(((x - 470) / 150) ** 2) - ((y - 150) / 80) ** 2) * (m(x / 44 + 9, y / 34) - 0.18);
    t.px(x, y, s > 0.22 && s * 1.4 > bayer(x, y) * 0.5 + 0.2 ? ton(x, y, s * 1.3, SICAK) : ton(x, y, kis((b - 0.33) * 1.35, 0, 0.75) * (1.05 - uz * 0.55) + 0.05, GOK));
  }
  // Uzak yıldızlar
  for (let i = 0; i < 380; i++) t.px(r() * W, r() * 292, ['#1c4188', '#2a63b8', '#9be8ff', '#ffffff'][Math.floor(r() * 4)]);
  // Işık çizgileri: kaçış noktasından dışa
  for (let i = 0; i < 330; i++) {
    const a = r() * 6.283, d0 = 46 + r() * 330, L = d0 * (0.1 + r() * 0.34), z = r(), c = Math.cos(a), s = Math.sin(a) * 0.82;
    for (let q = 0; q <= L; q++) { const u = q / L, x = Math.round(VX + c * (d0 + q)), y = Math.round(VY + s * (d0 + q)); if (y > 292) break; const v = u * (0.35 + z * 0.6); if (v > bayer(x, y) * 0.35) t.px(x, y, ton(x, y, 0.08 + v, z > 0.9 ? ['#33122c', '#7a5012', '#c98a1e', '#ffc53d', '#ffd97a'] : MAVI)); if (z > 0.8 && u > 0.6) t.px(x, y + 1, '#1c6bb4'); }
  }
  isik(t, VX, VY, 130, 76, '#1c6bb4', 0.6); isik(t, VX, VY, 46, 30, '#4f93d8', 0.55);
  for (const [i, j, c] of [[0, 0, '#ffffff'], [1, 0, '#ffffff'], [-1, 0, '#9be8ff'], [2, 0, '#9be8ff'], [0, -1, '#9be8ff'], [0, 1, '#9be8ff'], [3, 0, '#4f93d8'], [-2, 0, '#4f93d8'], [0, -2, '#4f93d8'], [0, 2, '#4f93d8']]) t.px(VX + i, VY + j, c);
  // Uzaktaki filo
  for (const [x, y, w] of [[282, 158, 26], [350, 214, 30], [258, 142, 16], [384, 226, 18], [300, 196, 14]]) { for (let i = 0; i < w; i++) { const h = i < w * 0.6 ? i / w * 5 : 3; t.kutu(x + i, Math.round(y - h / 2), 1, Math.max(1, Math.round(h)), '#1a2f5c'); t.px(x + i, Math.round(y - h / 2), '#7d97b8'); } t.kutu(x + Math.round(w * 0.7), y - 4, 3, 3, '#304468'); t.px(x + w, y, '#9be8ff'); t.px(x + w + 1, y, '#35c8ff'); }

  kruvazor(t, n);
  const { namlu, uzak } = kahraman(t);
  // Atışlar
  lazer(t, namlu[0] + 8, namlu[1] - 2, 402, 190, '#35c8ff', true);
  lazer(t, uzak[0] + 6, uzak[1] - 2, 300, 143, '#35c8ff', true); lazer(t, 330, 144, 372, 150, '#35c8ff', true);
  lazer(t, 376, 142, 336, 124, '#ff4d5e', true); lazer(t, 300, 108, 270, 95, '#ff4d5e', true);
  lazer(t, 408, 138, 384, 118, '#ff4d5e', false); lazer(t, 438, 134, 412, 112, '#ff4d5e', false);
  // İsabetler
  patlama(t, 392, 160, 13, n, r); patlama(t, 412, 186, 8, m, r); patlama(t, 556, 238, 7, n, r); patlama(t, 214, 128, 6, m, r);
  // İt dalaşı
  avci(t, 246, 112, 1, true); avci(t, 124, 128, 1, true); avci(t, 452, 244, 1, true); avci(t, 354, 240, -1, false); avci(t, 512, 224, -1, false); avci(t, 180, 112, -1, false);
  lazer(t, 474, 247, 506, 237, '#35c8ff', false); lazer(t, 266, 116, 290, 116, '#35c8ff', false); lazer(t, 350, 243, 330, 243, '#ff4d5e', false);

  // Güverte: perspektifle kaçışa giden zırh levhaları
  const G = ['#04070f', '#070d1c', '#0b142a', '#111e3c', '#1a2c54', '#24447a'];
  for (let y = 284; y < H; y++) for (let x = 0; x < W; x++) {
    const z = 1400 / (y - 262), u = ((x - VX) * z) / 60, a = Math.floor(u / 16 + 100), b = Math.floor(z * 1.1);
    let g = 0.36 + (karma(a, b, 9) - 0.5) * 0.2 - (y - 284) * 0.0035;
    if (Math.abs(u / 16 - Math.round(u / 16)) < 0.02 * (1 + 20 / (y - 270))) g -= 0.2;
    if (Math.floor(z * 1.1) !== Math.floor((1400 / (y - 261)) * 1.1)) g -= 0.16;
    if (karma(Math.floor(u / 3), Math.floor(z * 5), 4) > 0.93) g += 0.12;
    t.px(x, y, ton(x, y, g, G));
  }
  t.kutu(0, 283, W, 1, '#50698f'); t.kutu(0, 284, W, 1, '#24447a'); t.kutu(0, 285, W, 2, '#070d1c');
  for (const s of [-3.5, 3.5]) for (let y = 290; y < H; y += Math.max(3, Math.round((y - 278) * 0.42))) { const x = VX + s * (y - 262) * 2.1; t.kutu(x - 1, y, 3, 1, '#35c8ff'); isik(t, x, y, 9, 5, '#1c6bb4', 0.6); }
  // Güverte kenarı: korkuluk, anten, sensör kubbeleri
  for (let x = 4; x < W; x += 14) { const z = karma(x, 1, 7), w = 5 + Math.floor(z * 8), h = 2 + Math.floor(karma(x, 2, 7) * 5); t.kutu(x, 283 - h, w, h, G[2]); t.kutu(x, 283 - h, w, 1, '#304468'); if (z > 0.6) t.px(x + 2, 284 - h + 1, '#ffc53d'); if (z < 0.2) { t.kutu(x + 3, 268, 1, 14, '#1a2745'); t.px(x + 3, 267, '#ff4d5e'); } }
  for (const x of [98, 542]) { t.daire(x, 281, 9, (i, j) => (j > 2 ? null : ton(x + i, 281 + j, 0.5 - i * 0.03 - j * 0.03, GOVDE))); t.kutu(x - 11, 281, 23, 3, GOVDE[1]); }
  // Savunma topları (iki yanda)
  for (const [x, s] of [[318, -1], [40, 1], [604, -1]]) { const k = katman(); for (const q of [0, 5]) tup(k, x + q * s, 270, x + s * (30 + q), 252, 1.6, 1.2, GOVDE); cokgen(k, [[x - 13, 283], [x - 10, 269], [x + 8, 266], [x + 13, 283]], (a, b) => ton(a, b, 0.42 + (a - x) * 0.012 * s - (b - 266) * 0.012, GOVDE)); bas(t, k, GOVDE[4], GOVDE[0]); t.kutu(x - 5, 274, 8, 1, '#ffc53d'); }

  indir(t, [...GOK, ...SICAK, ...MAVI, ...GOVDE, ...DUSMAN, ...ATES, ...EK, ...G], 12);
  return t;
}

module.exports = { sahne, zemin: '#040818', perde: '8, 16, 42', yol: ['#50698f', '#24447a', '#0b142a'] };
