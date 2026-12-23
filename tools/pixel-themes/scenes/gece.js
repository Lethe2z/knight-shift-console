'use strict';
// Gece Moru: kubbeli gözlemevinin içi. Solda açık kubbe yarığından samanyoluna bakan teleskop, sağda yuvarlak pencerede ay ve kitaplık.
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

const DUVAR = ['#090613', '#0e091c', '#140d28', '#1b1236', '#241846', '#2f2059', '#3d2a70'];
const GOK = ['#05040f', '#0a0820', '#120d33', '#1f144c', '#331c6b', '#522a8f', '#7c3fb4', '#a962d0', '#d79be8'];
const PIRINC = ['#1e1022', '#3b1d33', '#633347', '#95564f', '#c98a5a', '#f0c27a', '#fff0c4'];
const CELIK = ['#0d0a1c', '#1c1636', '#2f2658', '#4b3d84', '#7362b4', '#a596dd', '#dcd2ff'];
const AHSAP = ['#0e0813', '#1a0f1f', '#29172d', '#3b213c', '#54304c', '#75455c'];
const AY = ['#7f6fb8', '#a595d6', '#c9bcee', '#e6dcff', '#fbf7ff'];
const KITAP = ['#7c3aed', '#5b2bb0', '#d946ef', '#93308f', '#3b3a8f', '#5366c9', '#a35a6c', '#c98a5a', '#2c2360', '#4b3d84'];
const EK = ['#ffffff', '#8b5cf6', '#ffd98f', '#ff9ad8', '#2a1140', '#451a5c', '#6d2a80', '#b8a2ff'];

const KX = 320, KY = 218, RX = 312, RY = 200; // kubbe
const meridyen = (phi, y) => KX + RX * Math.sin(phi) * Math.sqrt(Math.max(0, 1 - ((KY - y) / RY) ** 2));

function kitaplik(t, x, y, w, h, r) {
  t.kutu(x, y, w, h, AHSAP[0]);
  for (let s = y + 2; s < y + h - 6; s += 15) {
    for (let i = x + 2; i < x + w - 3;) {
      const z = r();
      if (z < 0.08) { i += 3; continue; }
      if (z < 0.13 && i < x + w - 11) { // küçük küre / kavanoz
        t.daire(i + 4, s + 8, 3, (a, b) => (a + b < -2 ? '#dcd2ff' : a + b > 2 ? '#2f2658' : '#7362b4')); t.kutu(i + 2, s + 12, 5, 1, PIRINC[3]); i += 10; continue;
      }
      const g = 2 + Math.floor(r() * 2.4), b = 8 + Math.floor(r() * 5), c = KITAP[Math.floor(r() * KITAP.length)];
      if (i + g > x + w - 2) break;
      t.kutu(i, s + 13 - b, g, b, c); t.kutu(i + g - 1, s + 13 - b, 1, b, AHSAP[1]);
      if (r() < 0.6) t.kutu(i, s + 15 - b, g - 1, 1, PIRINC[4]);
      if (r() < 0.4) t.kutu(i, s + 10, g - 1, 1, PIRINC[3]);
      i += g;
    }
    t.kutu(x, s + 13, w, 1, AHSAP[5]); t.kutu(x, s + 14, w, 1, AHSAP[3]);
  }
  t.kutu(x, y, w, 2, AHSAP[4]); t.kutu(x, y, w, 1, AHSAP[5]);
  t.kutu(x, y, 2, h, AHSAP[4]); t.kutu(x + w - 2, y, 2, h, AHSAP[2]);
}

function sahne() {
  const t = new Tuval(W, H), r = rng(41), n = gurultu(9), m = gurultu(77);
  // Kubbe iç yüzü: dilimli metal paneller
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = Math.sqrt(Math.max(0, 1 - ((KY - y) / RY) ** 2)), s = (x - KX) / (RX * (k || 0.001));
    if (y > KY || Math.abs(s) > 1) { t.px(x, y, ton(x, y, 0.1 + 0.08 * n(x / 30, y / 30), DUVAR)); continue; }
    const phi = Math.asin(s), v = 0.2 + 0.28 * Math.cos(phi - 0.35) - 0.16 * ((KY - y) / RY) + (n(x / 26, y / 26) - 0.5) * 0.14;
    t.px(x, y, ton(x, y, v, DUVAR));
  }
  // Yatay halkalar + perçinler
  for (let e = 0.12; e < 1.4; e += 0.19) {
    const y = KY - RY * Math.sin(e), g = RX * Math.cos(e);
    for (let x = Math.ceil(KX - g); x < KX + g; x++) { const u = (x - KX) / g, yy = Math.round(y); t.px(x, yy, Math.abs(u) > 0.8 ? DUVAR[1] : DUVAR[4]); t.px(x, yy + 1, DUVAR[0]); if (x % 9 === 0) t.px(x, yy - 2, DUVAR[5]); }
  }
  for (let q = -8; q <= 8; q++) for (let y = 18; y < KY; y++) { const x = Math.round(meridyen(q * 0.19, y)); t.px(x, y, DUVAR[0]); t.px(x + 1, y, DUVAR[4]); t.px(x + 2, y, DUVAR[3]); if (y % 8 === 0) t.px(x + 3, y, DUVAR[5]); }

  // Kubbe yarığı: samanyolu
  const A = -0.86, B = -0.2;
  for (let y = 24; y < KY - 8; y++) {
    const a = Math.round(meridyen(A, y)), b = Math.round(meridyen(B, y));
    for (let x = a; x <= b; x++) {
      const d = (x - 96) * 0.62 - (y - 26) * 0.78 + (m(x / 34, y / 34) - 0.5) * 46 - 18; // bant ekseni
      const bant = Math.exp(-((d / 34) ** 2)), toz = m(x / 13 + 20, y / 13);
      let v = 0.1 + 0.16 * (y / KY) + bant * (0.34 + 0.5 * n(x / 20, y / 20));
      if (Math.abs(d + 3) < 15 && toz > 0.5) v -= (toz - 0.5) * 1.5;
      t.px(x, y, ton(x, y, v, GOK));
      const z = r();
      if (z < 0.012 + bant * 0.05) t.px(x, y, z < 0.004 ? '#ffffff' : z < 0.02 ? GOK[7] : '#b8a2ff');
    }
    for (const [x, s] of [[a, -1], [b, 1]]) { // yarık çerçevesi
      for (let i = 0; i < 7; i++) t.px(x + s * i, y, i === 0 ? CELIK[5] : i === 1 ? CELIK[4] : i < 5 ? CELIK[2] : CELIK[1]);
      if (y % 7 === 0) { t.px(x + s * 3, y, CELIK[5]); t.px(x + s * 3, y + 1, CELIK[0]); }
      t.px(x + s * 7, y, DUVAR[0]);
    }
  }
  for (const [x, y] of [[128, 176], [152, 112], [212, 138], [231, 96], [246, 182], [186, 196], [170, 150], [258, 130]]) { t.px(x, y, '#ffffff'); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) t.px(x + i, y + j, '#b8a2ff'); for (const [i, j] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) t.px(x + i, y + j, GOK[5]); }
  // Kayan yıldız
  for (let i = 0; i < 26; i++) t.px(222 + i, 118 - Math.round(i * 0.5), i < 4 ? '#ffffff' : i < 13 ? '#b8a2ff' : GOK[5]);
  // Uzak dağ sırtı yarığın dibinde
  for (let x = 90; x < 262; x++) { const y0 = 192 + Math.round(12 * n(x / 22, 4) - 4 * Math.sin(x / 19)), y1 = 200 + Math.round(9 * m(x / 12, 8)); for (let y = y0; y < KY - 8; y++) if (x > meridyen(A, y) && x < meridyen(B, y)) t.px(x, y, y >= y1 ? '#0a0820' : y === y0 ? GOK[5] : GOK[3]); }

  // Yuvarlak pencere: ay, bulut, tepeler
  const px = 436, py = 158, pr = 50;
  for (let j = -pr - 7; j <= pr + 7; j++) for (let i = -pr - 7; i <= pr + 7; i++) {
    const d = Math.hypot(i, j), x = px + i, y = py + j; if (d > pr + 6.5) continue;
    if (d > pr) { const a = Math.atan2(j, i), v = 0.42 + 0.34 * Math.sin(-a + 0.6) * (d > pr + 3 ? 1 : -1); t.px(x, y, ton(x, y, v, PIRINC)); continue; }
    let v = 0.24 + 0.22 * ((j + pr) / (2 * pr)) + 0.5 * Math.max(0, 1 - Math.hypot(i + 8, j + 8) / 46) ** 1.4;
    const bl = m(x / 26, y / 7 + 11); if (bl > 0.52) v += (bl - 0.52) * 1.2;
    t.px(x, y, ton(x, y, v, GOK));
    if (r() < 0.02) t.px(x, y, '#b8a2ff');
  }
  t.daire(px - 8, py - 8, 22, (i, j) => {
    const kr = [[-7, -5, 6], [6, 3, 7], [-4, 10, 4], [9, -9, 3], [-13, 5, 3], [2, -14, 3]].some(([a, b, q]) => Math.hypot(i - a, j - b) < q + 0.4);
    return ton(px + i, py + j, 0.9 - Math.max(0, i + j) / 52 - (kr ? 0.37 : 0) - (m(i / 6 + 30, j / 6 + 30) - 0.5) * 0.25, AY);
  });
  for (let i = -pr; i <= pr; i++) for (let j = -pr; j <= pr; j++) { // bulut şeridi + tepeler
    if (Math.hypot(i, j) > pr) continue; const x = px + i, y = py + j;
    if (Math.abs(j - 6 - 3 * Math.sin(i / 9)) < 1.6 + 2.6 * (m(x / 8, 3) - 0.35) * 2) t.px(x, y, j < 6 + 3 * Math.sin(i / 9) ? GOK[7] : GOK[5]);
    const y0 = 28 - 7 * Math.sin((i + 30) / 21) - 5 * m(x / 9, 5); if (j > y0) t.px(x, y, j < y0 + 1.2 ? GOK[6] : j > y0 + 14 ? GOK[3] : GOK[4]);
  }
  for (let i = -44; i < 45; i += 5) { const h = 6 + ((i * 7) & 5); for (let j = 0; j < h; j++) for (let k = -(j >> 1); k <= j >> 1; k++) if (Math.hypot(i + k, 36 - h + j + Math.abs(i) * 0.05) < pr) t.px(px + i + k, py + 37 - h + j, GOK[1]); }
  // Pencere kayıtları
  for (let d = -pr; d <= pr; d++) { t.px(px + d, py + 18, PIRINC[3]); t.px(px + d, py + 19, PIRINC[1]); t.px(px + 20, py + d, PIRINC[3]); t.px(px + 21, py + d, PIRINC[1]); }
  for (let a = 0; a < 24; a++) { const q = (a * Math.PI) / 12; t.px(px + Math.cos(q) * (pr + 3.5), py + Math.sin(q) * (pr + 3.5), PIRINC[6]); }

  // Alt duvar ve kornişi
  for (let y = 210; y < 286; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(x, y, 0.26 + 0.14 * Math.cos((x - 400) / 190) - (y - 210) / 420 + (n(x / 9, y / 9) - 0.5) * 0.1, DUVAR));
  for (let x = 0; x < W; x += 38) { t.kutu(x, 217, 1, 68, DUVAR[0]); t.kutu(x + 1, 217, 1, 68, DUVAR[4]); }
  t.kutu(0, 208, W, 1, CELIK[4]); t.kutu(0, 209, W, 4, CELIK[2]); t.kutu(0, 213, W, 2, CELIK[1]); t.kutu(0, 215, W, 2, DUVAR[0]);
  for (let x = 4; x < W; x += 12) { t.px(x, 211, CELIK[5]); t.kutu(x + 5, 213, 4, 1, CELIK[3]); }

  // Kitaplıklar (sağ yarı) ve merdiven
  kitaplik(t, 340, 222, 62, 63, r); kitaplik(t, 494, 222, 52, 63, r); kitaplik(t, 548, 222, 50, 63, r); kitaplik(t, 600, 222, 40, 63, r); kitaplik(t, 0, 222, 48, 63, r); kitaplik(t, 50, 222, 40, 63, r);
  t.cizgi(528, 285, 540, 214, PIRINC[4]); t.cizgi(529, 285, 541, 214, PIRINC[2]); t.cizgi(541, 285, 553, 214, PIRINC[4]); t.cizgi(542, 285, 554, 214, PIRINC[2]);
  for (let k = 0; k < 9; k++) { const y = 279 - k * 7.4, x = 529 + (285 - y) * 0.17; t.kutu(x, y, 14, 1, PIRINC[4]); t.kutu(x, y + 1, 14, 1, PIRINC[1]); }

  // Çalışma masası: lamba, açık kitap, halkalı küre, mürekkep; pencere altında kedi
  t.kutu(404, 222, 88, 26, DUVAR[1]); // yıldız haritası panosu
  t.kutu(410, 219, 76, 32, PIRINC[2]); t.kutu(411, 220, 74, 30, '#120d33'); t.kutu(410, 219, 76, 1, PIRINC[4]);
  for (const q of [6, 12]) for (let a = 0; a < 90; a++) t.px(448 + Math.cos(a / 14.3) * q * 2.4, 235 + Math.sin(a / 14.3) * q, GOK[4]);
  t.cizgi(413, 235, 482, 235, GOK[3]); t.cizgi(448, 221, 448, 248, GOK[3]);
  const T = [[420, 229], [428, 225], [437, 231], [434, 241], [424, 243]], T2 = [[456, 227], [465, 231], [472, 226], [478, 238], [466, 244]];
  for (const Q of [T, T2]) Q.forEach(([x, y], i) => { if (i) t.cizgi(Q[i - 1][0], Q[i - 1][1], x, y, '#8b5cf6'); });
  for (const Q of [T, T2]) Q.forEach(([x, y]) => { t.px(x, y, '#ffffff'); t.px(x + 1, y, '#b8a2ff'); });
  t.kutu(400, 262, 94, 2, AHSAP[5]); t.kutu(400, 264, 94, 3, AHSAP[3]); t.kutu(402, 267, 22, 18, AHSAP[2]); t.kutu(470, 267, 22, 18, AHSAP[2]);
  for (const x of [404, 472]) for (const y of [269, 277]) { t.kutu(x, y, 18, 6, AHSAP[3]); t.kutu(x, y, 18, 1, AHSAP[4]); t.kutu(x + 8, y + 2, 3, 1, PIRINC[5]); }
  t.kutu(424, 267, 46, 18, '#090613');
  t.kutu(438, 270, 18, 2, AHSAP[5]); t.kutu(439, 272, 2, 13, AHSAP[3]); t.kutu(453, 272, 2, 13, AHSAP[3]); // tabure
  // Halkalı küre
  t.kutu(414, 260, 9, 2, PIRINC[4]); t.kutu(418, 256, 1, 4, PIRINC[3]);
  t.daire(418, 249, 4, (i, j) => ton(i, j, 0.75 - (i + j) / 12, CELIK));
  for (let a = 0; a < 80; a++) { const q = a / 12.7, c = Math.cos(q), s = Math.sin(q); t.px(418 + c * 8, 249 + s * 8, PIRINC[4]); if (s > -0.2) t.px(418 + c * 9 , 249 + s * 3 - c * 3, PIRINC[5]); }
  // Açık kitap
  t.sprite(436, 257, ['..aaaa.bbbb..', '.aaaaaabbbbb.', 'aaaaaaabbbbbb', 'aaccaaabbccbb', 'dddddddeeeeee'], { a: '#e6dcff', b: '#c9bcee', c: '#a595d6', d: '#7c3aed', e: '#5b2bb0' });
  // Lamba
  t.kutu(470, 260, 10, 2, PIRINC[4]); t.cizgi(475, 259, 479, 249, PIRINC[5]); t.cizgi(479, 249, 472, 242, PIRINC[5]);
  cokgen(t, [[470, 240], [474, 239], [477, 247], [464, 249]], (x) => (x < 469 ? '#d946ef' : '#93308f')); t.kutu(465, 249, 11, 1, '#fff0c4'); t.kutu(467, 250, 7, 1, '#ffd98f');
  // Kedi (kornişte oturur, ayın önünde)
  t.sprite(441, 195, ['..#..#.....', '..####.....', '.######....', '..####.....', '..#####....', '..######...', '.#######...', '.########..', '.########..', '.########.#', '.########.#', '.##.####.##', '.#########.'], { '#': '#090613' });
  for (const [x, y] of [[443, 195], [446, 195], [442, 197], [442, 200], [442, 201], [441, 203], [441, 204]]) t.px(x, y, CELIK[5]);

  // Teleskop: ayak, kürsü, tüp
  cokgen(t, [[208, 285], [272, 285], [262, 270], [218, 270]], (x, y) => ton(x, y, 0.62 - (x - 208) / 110, CELIK)); t.kutu(217, 269, 46, 1, CELIK[5]);
  tup(t, 240, 270, 240, 226, 13, 9, CELIK, 1);
  for (const y of [264, 246, 232]) { t.kutu(227, y, 27, 1, PIRINC[4]); t.kutu(227, y + 1, 27, 1, PIRINC[1]); }
  t.kutu(234, 250, 12, 10, CELIK[1]); for (const [x, y, c] of [[236, 252, '#d946ef'], [239, 252, '#8b5cf6'], [242, 252, '#ffd98f'], [236, 256, '#8b5cf6'], [239, 256, '#ffd98f'], [242, 256, '#d946ef']]) t.kutu(x, y, 2, 2, c);
  // ana tüp
  tup(t, 268, 246, 176, 144, 15, 17, CELIK); tup(t, 184, 153, 166, 133, 20, 21, CELIK);
  for (const [a, w] of [[0.02, 2], [0.2, 1], [0.38, 3], [0.62, 3], [0.8, 1], [0.93, 2]]) { const x = 268 - 92 * a, y = 246 - 102 * a; tup(t, x, y, x - w, y - w * 1.1, 17 + a * 2, 17 + a * 2, PIRINC); }
  tup(t, 167, 134, 164, 131, 22, 22, PIRINC);
  // Mercek (elips)
  for (let a = -20; a <= 20; a++) for (let b = -4; b <= 4; b++) if ((a / 20) ** 2 + (b / 4) ** 2 <= 1) { const x = 162 + a * 0.743 + b * -0.67, y = 129 - a * 0.67 - b * 0.743; for (const q of [0, 1]) t.px(x + q, y, (a / 20) ** 2 + (b / 4) ** 2 > 0.74 ? PIRINC[4] : a > 8 && b > -1 ? '#fbf7ff' : a > 4 ? '#b8a2ff' : a > -8 ? '#8b5cf6' : '#7c3aed'); }
  // Göz merceği ve bulucu dürbün
  tup(t, 268, 246, 277, 256, 8, 6, PIRINC); tup(t, 276, 255, 284, 252, 3, 4, CELIK);
  tup(t, 246, 192, 208, 150, 4, 4, PIRINC); tup(t, 210, 152, 205, 147, 5, 6, PIRINC); t.kutu(232, 184, 2, 7, PIRINC[3]); t.kutu(216, 166, 2, 7, PIRINC[3]);
  // Dişli çark
  for (let a = 0; a < 16; a++) { const q = (a * Math.PI) / 8; t.kutu(240 + Math.cos(q) * 14 - 1, 213 + Math.sin(q) * 14 - 1, 3, 3, PIRINC[4]); }
  t.daire(240, 213, 13, (i, j) => { const d = Math.hypot(i, j); return d > 10 ? ton(i + 40, j + 40, 0.7 - (i + j) / 40, PIRINC) : d > 8 ? PIRINC[1] : d < 4 ? PIRINC[5] : Math.abs(i) < 2 || Math.abs(j) < 2 ? PIRINC[4] : CELIK[1]; });
  // Gözlem basamağı
  for (let k = 0; k < 4; k++) { t.kutu(286 + k * 7, 261 + k * 6, 14, 1, PIRINC[4]); t.kutu(286 + k * 7, 262 + k * 6, 14, 2, AHSAP[3]); } t.cizgi(287, 262, 287, 285, PIRINC[2]); t.cizgi(299, 262, 320, 285, PIRINC[2]); t.cizgi(290, 261, 290, 240, PIRINC[3]); t.cizgi(290, 240, 314, 262, PIRINC[4]);
  // Sandık + rulolar (solda)
  t.kutu(104, 266, 34, 19, AHSAP[3]); t.kutu(104, 266, 34, 1, AHSAP[5]); t.kutu(104, 273, 34, 1, PIRINC[3]); for (const x of [108, 131]) t.kutu(x, 266, 2, 19, PIRINC[3]); t.kutu(119, 272, 4, 5, PIRINC[5]);
  for (const [x, h] of [[144, 24], [149, 30], [154, 21]]) { t.kutu(x, 280 - h, 3, h, '#c9bcee'); t.kutu(x + 2, 280 - h, 1, h, '#a595d6'); t.kutu(x, 280 - h, 3, 1, '#fbf7ff'); } t.kutu(141, 270, 19, 15, PIRINC[2]); t.kutu(141, 270, 19, 1, PIRINC[4]); t.kutu(141, 277, 19, 1, PIRINC[3]);
  t.kutu(108, 262, 22, 4, '#93308f'); t.kutu(108, 262, 22, 1, '#d946ef'); t.kutu(111, 258, 17, 4, '#3b3a8f'); t.kutu(111, 258, 17, 1, '#5366c9'); t.sprite(116, 250, ['..y..', '..y..', '.ccc.', '.ccc.', '.ccc.', '.ccc.', 'ppppp', '.ppp.'], { y: '#fff0c4', c: '#c9bcee', p: PIRINC[4] });

  // Duvar: takımyıldız tomarı ve sarkaçlı saat
  t.kutu(170, 222, 32, 2, PIRINC[4]); t.kutu(172, 224, 28, 34, '#1f144c'); t.kutu(172, 224, 1, 34, GOK[5]); t.kutu(199, 224, 1, 34, GOK[5]); t.kutu(170, 258, 32, 2, PIRINC[4]);
  t.daire(186, 236, 8, (i, j) => (Math.hypot(i + 3, j + 1) > 7 ? '#d79be8' : null));
  for (const [x, y] of [[176, 250], [182, 247], [188, 251], [195, 246], [177, 228], [195, 229]]) t.px(x, y, '#fff0c4'); t.cizgi(176, 253, 195, 253, GOK[5]);
  t.kutu(311, 220, 16, 40, AHSAP[3]); t.kutu(311, 220, 16, 1, AHSAP[5]); t.kutu(311, 220, 1, 40, AHSAP[5]); t.kutu(313, 236, 12, 22, AHSAP[0]);
  t.daire(319, 228, 5, PIRINC[4]); t.daire(319, 228, 4, '#e6dcff'); t.cizgi(319, 228, 319, 225, '#140d28'); t.cizgi(319, 228, 321, 229, '#140d28');
  t.cizgi(319, 236, 321, 249, PIRINC[3]); t.daire(321, 251, 2, PIRINC[5]);

  // Asılı gezegen düzeneği (ortada)
  t.kutu(330, 0, 1, 112, PIRINC[2]); t.daire(330, 116, 6, (i, j) => ton(i + 8, j + 8, 0.95 - (i + j + 4) / 18, PIRINC));
  for (const [q, h, a, k, c] of [[17, 4, 0.6, 2, ['#ff9ad8', '#93308f']], [29, 7, 2.7, 3, ['#b8a2ff', '#4b3d84']], [43, 10, 5.6, 4, ['#8b5cf6', '#331c6b']]]) {
    for (let i = 0; i < 260; i++) { const w = i / 41.4; t.px(330 + Math.cos(w) * q, 118 + Math.sin(w) * h, Math.sin(w) > 0 ? PIRINC[4] : PIRINC[2]); }
    const x = Math.round(330 + Math.cos(a) * q), y = Math.round(118 + Math.sin(a) * h); t.daire(x, y, k, (i, j) => (i + j < 0 ? c[0] : c[1]));
  }

  // Zemin: ahşap döşeme, perspektifli derzler
  for (let y = 285; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x - 320) / (1 + (y - 285) / 60), s = Math.floor(u / 16), z = Math.abs(u / 16 - s);
    let v = 0.42 - (y - 285) / 170 + (((s * 37) & 7) - 3.5) * 0.02;
    if (z < 0.06) v = 0.05; t.px(x, y, ton(x, y, v, AHSAP));
  }
  for (const y of [291, 301, 316, 338]) for (let x = 0; x < W; x++) { const s = Math.floor((x - 320) / (1 + (y - 285) / 60) / 16); if (((s * 5 + y) & 3) === 0) t.px(x, y, AHSAP[0]); }
  t.kutu(0, 284, W, 1, AHSAP[5]); t.kutu(0, 285, W, 1, AHSAP[1]);
  // Yuvarlak halı izi: ay lekesi pencere biçiminde
  for (let y = 287; y < 312; y++) for (let x = 340; x < 480; x++) { const a = (x - 404 + (y - 299) * 0.8) / 44, b = (y - 299) / 11, d = Math.hypot(a, b); if (d < 1 && Math.abs(a - 0.35) > 0.03 && Math.abs(b - 0.3) > 0.08) karis(t, x, y, '#7c5fd0', 0.3); }

  // Işıklar
  isik(t, px - 8, py - 8, 95, 80, '#8f6cf0', 0.26);
  for (let y = 176; y < 300; y++) for (let x = 340; x < 470; x++) { const c = 432 - (y - 158) * 0.24, g = 40 + (y - 158) * 0.03, a = 1 - Math.abs(x - c) / g; if (a > 0) karis(t, x, y, '#a98cff', Math.min(0.1, a * 0.2)); }
  isik(t, 470, 252, 46, 34, '#ffa85a', 0.6); isik(t, 118, 250, 30, 28, '#ffa85a', 0.6);
  isik(t, 180, 150, 120, 100, '#5a35b8', 0.2); isik(t, 330, 118, 34, 26, '#ffb070', 0.2);
  for (let i = 0; i < 46; i++) { const y = 180 + r() * 100, x = 400 + (r() - 0.5) * 70; karis(t, Math.round(x), Math.round(y), '#dcd2ff', 0.35); }
  indir(t, [...DUVAR, ...GOK, ...PIRINC, ...CELIK, ...AHSAP, ...AY, ...KITAP, ...EK]);
  return t;
}
module.exports = { sahne, zemin: '#090613', perde: '18, 11, 32', yol: ['#75455c', '#3b213c', '#1a0f1f'] };
