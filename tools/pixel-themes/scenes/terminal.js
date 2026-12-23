'use strict';
// Terminal sahnesi: gece yarısı makine dairesi, tek renk fosfor. Solda vektör gezegen çizen tüplü uçbirim masası, ortada kaçış noktalı dolap koridoru, sağda dönen makaralı teyp dolapları.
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

// Tek renk fosfor: siyahtan beyaz-yeşile
const F = ['#020804', '#04110a', '#071c0f', '#0b2b17', '#114022', '#195c31', '#238246', '#2db25e', '#39ff7a', '#a8ffc6', '#ecfff2'];
const METAL = ['#030b06', '#071a0e', '#0c2a17', '#134024', '#1d5c35', '#2f8551', '#59b67c'];
const BEJ = ['#06140b', '#0f2c19', '#1a4a2b', '#2a6b42', '#43935f', '#74bf8d', '#b4e6c3'];
const TURK = ['#03211a', '#05493a', '#008566', '#00d9a0', '#a6ffe4'];
const KX = 320, KY = 178, ACIK = 74; // koridorun kaçış noktası ve ağız yarı genişliği

const kutu3 = (t, x, y, w, h, p, v) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + i, y + j, ton(p, v + (i / w) * 0.08 - (j / h) * 0.12 + (ozet(x + i, y + j) - 0.5) * 0.03, x + i, y + j)); t.kutu(x, y, w, 1, p[Math.min(p.length - 1, Math.round(v * p.length) + 1)]); t.kutu(x, y, 1, h, p[Math.min(p.length - 1, Math.round(v * p.length))]); t.kutu(x + w - 1, y, 1, h, p[0]); t.kutu(x, y + h - 1, w, 1, p[0]); };
const led = (t, x, y, v) => { const c = v < 0.42 ? F[3] : v < 0.62 ? F[5] : v < 0.8 ? F[7] : v < 0.93 ? F[8] : TURK[3]; t.px(x, y, c); };

function koridor(t) {
  const UST = 1.32, ALT = 1.34;
  for (let y = 40; y < 290; y++) for (let x = KX - ACIK; x <= KX + ACIK; x++) {
    const dx = x - KX, dy = y - KY, ad = Math.abs(dx);
    const s = Math.max(ad, dy < 0 ? -dy / UST : dy / ALT); // 1/derinlik
    if (s < 11) { // koridor sonu: ışıyan çekirdek kapısı
      const d = Math.hypot(dx, dy * 0.8); t.px(x, y, ad > 9 || dy < -12 ? F[5] : ton(F, 1.02 - d * 0.035 - (mod(dy, 3) === 0 ? 0.16 : 0), x, y)); continue;
    }
    const z = 620 / s, sis = Math.min(0.55, z / 90); let v;
    if (ad >= s - 0.001) { // yan duvar: dolap sıraları
      const h = (dy / s + UST) / (UST + ALT), kol = Math.floor(z / 5.4), fz = z / 5.4 - kol, sat = Math.floor(h * 22), fh = h * 22 - sat;
      v = 0.16 + (dx > 0 ? 0.05 : 0); if (fz < 0.1) v = 0.02; else if (fh < 0.16) v = 0.07; else if (sat % 6 === 1) v = 0.24;
      if (fz > 0.2 && fz < 0.88 && fh > 0.35 && fh < 0.85 && sat > 1 && sat < 20) { const a = ozet(kol * 31 + (dx > 0 ? 7 : 0), sat * 17 + Math.floor((fz - 0.2) * 9)); if (a > 0.62) v = 0.34 + a * 0.5; }
      if (h < 0.03 || h > 0.975) v = 0.42;
    } else if (dy > 0) { // zemin karoları ve yansıma
      const gx = mod((dx / s) * 3 + 0.5, 1), gz = mod(z / 3.2, 1); v = 0.15 + (gx < 0.05 || gz < 0.09 ? 0.16 : 0) + Math.max(0, 0.5 - ad / 26) * (0.5 + gur(x / 3, y / 1.2) * 0.8);
    } else { // tavan: ışık panelleri, kablo tavaları
      const gz = mod(z / 7, 1), q = Math.abs(dx / s); v = 0.07; if (q < 0.26 && gz > 0.3 && gz < 0.72) v = 0.66; else if (q < 0.32 && gz > 0.25 && gz < 0.77) v = 0.04; else if (q > 0.5 && q < 0.82) v = mod(q * 22, 1) < 0.45 ? 0.24 : 0.1; else if (gz < 0.1) v = 0.17;
    }
    t.px(x, y, ton(F, v * (1 - sis * 0.35) + sis * 0.16, x, y));
  }
  isit(t, KX, KY, 46, 56, F[8], 0.42);
  for (const s of [-1, 1]) { const x = KX + s * ACIK; t.kutu(x - 2, 52, 5, 236, METAL[2]); t.kutu(x - 2 * s, 52, 1, 236, METAL[5]); }
}

// Karşıdan görünen dolap: modül türleri satır satır
function dolap(t, x, y, w, h, r) {
  kutu3(t, x, y, w, h, METAL, 0.22); let j = 4;
  while (j < h - 14) {
    const tip = Math.floor(r() * 6), m = 9 + Math.floor(r() * 12); if (j + m > h - 6) break;
    kutu3(t, x + 4, y + j, w - 8, m, METAL, 0.3); t.px(x + 5, y + j + 1, METAL[5]); t.px(x + w - 6, y + j + 1, METAL[5]);
    if (tip === 0) for (let b = 3; b < m - 2; b += 2) t.kutu(x + 8, y + j + b, w - 16, 1, METAL[0]);
    else if (tip === 1) for (let b = 3; b < m - 2; b += 3) for (let i = 8; i < w - 9; i += 3) { led(t, x + i, y + j + b, r()); led(t, x + i + 1, y + j + b, 0.1); }
    else if (tip === 2) { for (let i = 8; i < w - 10; i += 6) { t.kutu(x + i, y + j + 3, 4, m - 6, METAL[0]); const s = Math.round(r() * (m - 8)); t.kutu(x + i, y + j + m - 4 - s, 4, s + 1, F[6]); t.kutu(x + i, y + j + m - 4 - s, 4, 1, F[8]); } }
    else if (tip === 3) { t.kutu(x + 8, y + j + 3, w - 16, m - 6, F[1]); for (let i = 0; i < w - 16; i++) { const v = Math.round((m - 8) / 2 * (1 + Math.sin(i * 0.5 + x) * Math.sin(i * 0.13))); t.px(x + 8 + i, y + j + 3 + v, F[8]); } }
    else if (tip === 4) for (let i = 9; i < w - 11; i += 8) { const c = y + j + (m >> 1); t.daire(x + i + 1, c, 2, METAL[5]); t.px(x + i + 1, c - 1, F[9]); t.px(x + i + 1, c, METAL[0]); }
    else { for (let i = 8; i < w - 8; i += 2) t.kutu(x + i, y + j + 3, 1, m - 6, r() > 0.4 ? METAL[4] : METAL[1]); }
    j += m + 2;
  }
  for (let i = 4; i < w - 4; i += 3) t.kutu(x + i, y + h - 9, 1, 6, METAL[0]);
}

function makara(t, x, y, R, aci, dolu) {
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    const d = Math.hypot(i, j); if (d > R + 0.3) continue; const a = mod(Math.atan2(j, i) + aci, 2.0944), parlak = Math.abs(Math.cos(Math.atan2(j, i) * 2 - 1.2));
    let c; if (d > R - 1.3) c = F[8 - (i + j > 0 ? 1 : 0)]; else if (d < 2) c = F[1]; else if (d < 5) c = d > 4 ? F[8] : BEJ[5]; else {
      const delik = a > 0.42 && a < 1.67 && d > 7.5 && d < R - 3.2; if (delik) c = d < dolu ? ton(['#071c0f', '#0e3a1e', '#17552d', '#238246'], 0.25 + parlak ** 6 * 0.7 + (mod(d, 2) < 1 ? 0.14 : 0), x + i, y + j) : F[1]; else c = ton(BEJ, 0.42 + parlak ** 3 * 0.42 - (i + j) / R * 0.12, x + i, y + j); }
    t.px(x + i, y + j, c);
  }
}
function teyp(t, x, y, w, h, r, aci) {
  kutu3(t, x, y, w, h, BEJ, 0.32); t.kutu(x + 1, y + 1, w - 2, 1, BEJ[5]);
  // gösterge başlığı
  t.kutu(x + 5, y + 5, w - 10, 15, F[1]); t.kutu(x + 5, y + 20, w - 10, 1, BEJ[4]); for (let j = 0; j < 4; j++) for (let i = 0; i < 13; i++) { const v = r(); t.kutu(x + 7 + i * 3, y + 7 + j * 3, 2, 2, v < 0.4 ? F[3] : v < 0.62 ? F[5] : v < 0.85 ? F[7] : F[9]); }
  // cam bölme
  const by = y + 25, bh = 104; t.kutu(x + 4, by, w - 8, bh, BEJ[0]); for (let j = 1; j < bh - 1; j++) for (let i = 5; i < w - 5; i++) t.px(x + i, by + j, ton(F, 0.13 + (1 - j / bh) * 0.08, x + i, by + j));
  const cx = x + (w >> 1); t.cizgi(cx - 17, by + 24, cx - 9, by + 96, F[6]); t.cizgi(cx + 17, by + 66, cx + 9, by + 96, F[6]);
  makara(t, cx, by + 22, 19, aci, 13 + (aci % 2) * 2); makara(t, cx, by + 64, 19, aci * 1.7 + 0.8, 11);
  t.kutu(cx - 12, by + 88, 24, 12, BEJ[2]); t.kutu(cx - 12, by + 88, 24, 1, BEJ[5]); t.kutu(cx - 4, by + 91, 8, 6, METAL[1]); t.kutu(cx - 2, by + 92, 4, 3, F[8]); for (const s of [-9, 8]) { t.daire(cx + s, by + 94, 2, BEJ[5]); t.px(cx + s, by + 94, METAL[0]); }
  for (let j = 2; j < bh - 2; j++) for (const k of [0, 1, 2, 7]) { const X = x + w - 14 - Math.round(j * 0.3) + k; if (X > x + 5 && X < x + w - 5) karis(t, X, by + j, F[9], 0.16); }
  // alt kapak: düğmeler ve ızgara
  const ay = by + bh + 4; for (let i = 0; i < 6; i++) { t.kutu(x + 6 + i * 7, ay, 5, 4, i === 2 ? F[8] : i === 4 ? TURK[3] : BEJ[4]); t.kutu(x + 6 + i * 7, ay + 4, 5, 1, BEJ[0]); }
  for (let j = ay + 9; j < y + h - 7; j += 3) { t.kutu(x + 7, j, w - 14, 1, BEJ[0]); t.kutu(x + 7, j + 1, w - 14, 1, BEJ[3]); } t.kutu(x + 2, y + h - 4, w - 4, 4, METAL[0]);
}

// Tüplü ekran: bombeli cam, kalın kasa
function tup(t, x, y, w, h, ciz) {
  const k = 11; for (let j = -k; j < h + k + 5; j++) for (let i = -k; i < w + k; i++) { const kx = Math.max(0, -k + 6 - i, i - (w + k - 7)), ky = Math.max(0, -k + 6 - j, j - (h + k - 2)); if (Math.hypot(kx, ky) > 6.3) continue; t.px(x + i, y + j, ton(BEJ, 0.6 - (j / h) * 0.22 + (i / w) * 0.06 + (j < -k + 2 ? 0.22 : 0) + (i < -k + 2 ? 0.1 : 0) - (i > w + k - 3 ? 0.24 : 0), x + i, y + j)); }
  for (let j = -4; j < h + 4; j++) for (let i = -4; i < w + 4; i++) { const kx = Math.max(0, 6 - i - 4, i - (w - 3)), ky = Math.max(0, 6 - j - 4, j - (h - 3)); if (Math.hypot(kx, ky) < 7) t.px(x + i, y + j, j < 0 || i < 0 ? BEJ[0] : BEJ[2]); }
  const m = new Tuval(W, H); ciz(m);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = (i / (w - 1)) * 2 - 1, v = (j / (h - 1)) * 2 - 1; if (Math.abs(u) ** 7 + Math.abs(v) ** 7 > 1.02) continue;
    const c = m.al(x + i, y + j); t.px(x + i, y + j, c || ton(F, 0.2 - Math.hypot(u, v) * 0.09, x + i, y + j)); if (!c) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (m.al(x + i + a, y + j + b)) { karis(t, x + i, y + j, F[7], 0.3); break; }
    if (j % 2) karis(t, x + i, y + j, F[0], 0.24); const p = Math.hypot(u + 0.62, v + 0.66); if (p < 0.3) karis(t, x + i, y + j, F[9], (0.3 - p) * 0.7);
  }
}
function tel(m, x, y, w, h) { // vektör gezegen ve arazi
  const cx = x + w * 0.64, cy = y + h * 0.33, R = h * 0.28;
  for (let k = 0; k < 40; k++) m.px(x + ozet(k, 1) * w, y + ozet(k, 2) * h * 0.55, k % 3 ? F[6] : F[9]);
  const nok = (a, b) => { const X = Math.cos(a) * Math.cos(b), Y = Math.sin(b), Z = Math.sin(a) * Math.cos(b), e = 0.45; const Y2 = Y * Math.cos(e) - Z * Math.sin(e), Z2 = Y * Math.sin(e) + Z * Math.cos(e), g = 0.3; return [X * Math.cos(g) - Y2 * Math.sin(g), X * Math.sin(g) + Y2 * Math.cos(g), Z2]; };
  m.daire(Math.round(cx), Math.round(cy), Math.round(R), F[2]);
  for (let b = -2; b <= 2; b++) for (let a = 0; a < 6.3; a += 0.02) { const p = nok(a, b * 0.5); if (p[2] > 0) m.px(cx + p[0] * R, cy + p[1] * R, F[7]); } for (let a = 0; a < 6.28; a += 0.5236) for (let b = -1.57; b < 1.57; b += 0.02) { const p = nok(a, b); if (p[2] > 0) m.px(cx + p[0] * R, cy + p[1] * R, F[7]); }
  for (let a = 0; a < 6.3; a += 0.02) m.px(cx + Math.cos(a) * R, cy + Math.sin(a) * R, F[9]);
  for (let a = 0; a < 6.3; a += 0.012) { const X = Math.cos(a) * R * 1.75, Y = Math.sin(a) * R * 0.42; if (Y < 0 && Math.hypot(X, Y) < R) continue; m.px(cx + X * 0.95 + Y * 0.3, cy + Y - X * 0.3, F[8]); }
  const uf = y + h * 0.62, yk = (i, z) => { const o = Math.abs(i - 0.5) * 2; return Math.max(0, o - 0.12) * (0.25 + ozet(Math.round(i * 14) + 50, z + 3)) * (72 - z * 5); }, P = (i, z) => { const s = 1 / (1 + (9 - z) * 0.42); return [x + w / 2 + (i - 0.5) * w * 2.3 * s, uf + (h * 0.44) * s - yk(i, z) * s * 1.6 + 2]; };
  for (let z = 0; z <= 9; z++) { const n = []; for (let k = 0; k <= 14; k++) n.push(P(k / 14, z)); for (let k = 0; k < 14; k++) { const [a, b] = [n[k], n[k + 1]]; for (let X = Math.round(a[0]); X <= b[0]; X++) { const Y = a[1] + ((b[1] - a[1]) * (X - a[0])) / (b[0] - a[0] || 1); for (let q = Y; q < y + h; q++) if (X >= x && X < x + w) m.px(X, q, F[1]); } } for (let k = 0; k < 14; k++) m.cizgi(n[k][0], n[k][1], n[k + 1][0], n[k + 1][1], z > 6 ? F[8] : z > 3 ? F[7] : F[6]); if (z < 9) for (let k = 0; k <= 14; k++) { const q = P(k / 14, z + 1); m.cizgi(n[k][0], n[k][1], q[0], q[1], z > 5 ? F[7] : F[6]); } }
}
function masa(t, r) {
  // masa gövdesi
  kutu3(t, 104, 246, 190, 7, BEJ, 0.5); t.kutu(104, 246, 190, 1, BEJ[6]); for (const [x, w] of [[108, 42], [252, 38]]) { kutu3(t, x, 253, w, 35, METAL, 0.36); for (let j = 0; j < 3; j++) { kutu3(t, x + 3, 256 + j * 10, w - 6, 8, METAL, 0.44); t.kutu(x + (w >> 1) - 4, 259 + j * 10, 8, 2, METAL[6]); } } t.kutu(150, 253, 102, 33, METAL[0]); for (let k = 0; k < 7; k++) { const a = 160 + k * 11; for (let q = 0; q < 33; q++) t.px(a + Math.sin(q / 9 + k) * 5, 253 + q, k % 2 ? METAL[3] : METAL[2]); }
  // büyük uçbirim
  kutu3(t, 134, 236, 110, 10, BEJ, 0.36); for (let i = 0; i < 12; i++) t.kutu(140 + i * 5, 239, 3, 4, BEJ[0]); t.kutu(222, 239, 4, 4, F[8]); t.kutu(229, 239, 4, 4, TURK[3]); t.kutu(236, 239, 4, 4, F[5]);
  tup(t, 132, 137, 114, 82, (m) => tel(m, 132, 137, 114, 82)); for (let i = 0; i < 9; i++) t.kutu(134 + i * 3, 226, 1, 5, BEJ[1]); t.daire(228, 228, 2, BEJ[5]); t.px(228, 227, F[1]); t.daire(236, 228, 2, BEJ[5]); t.px(236, 228, F[1]); t.kutu(243, 227, 3, 2, F[9]);
  // klavye
  for (let j = 0; j < 12; j++) t.kutu(148 - Math.floor(j / 2), 243 + j, 84 + Math.floor(j / 2) * 2, 1, j > 9 ? BEJ[1] : BEJ[4]); for (let s = 0; s < 4; s++) for (let i = 0; i < 19; i++) { if (s === 3 && i > 4 && i < 13) { t.kutu(147 + i * 4 + 1, 245 + s * 2, 4, 1, BEJ[6]); continue; } t.kutu(148 - s + i * 4 + s, 245 + s * 2, 3, 1, (i * 7 + s * 5) % 17 === 0 ? F[8] : BEJ[2 - (i === 0 || i === 18 ? 1 : 0)]); }
  // küçük dalga ekranı, kupa, disketler, lamba
  kutu3(t, 262, 208, 30, 38, BEJ, 0.42); t.kutu(265, 211, 24, 18, F[1]); for (let i = 0; i < 24; i++) { if (i % 6 === 0) t.kutu(265 + i, 211, 1, 18, F[3]); const v = Math.round(9 + Math.sin(i * 0.7) * 6 * Math.sin((i / 24) * 3.14)); t.px(265 + i, 211 + v, F[9]); t.px(265 + i, 212 + v, F[7]); } for (let i = 0; i < 3; i++) { t.daire(268 + i * 9, 236, 2, BEJ[5]); t.px(268 + i * 9, 235, F[1]); } t.kutu(265, 242, 24, 1, BEJ[1]);
  t.kutu(113, 237, 8, 9, BEJ[5]); t.kutu(119, 237, 2, 9, BEJ[3]); t.kutu(113, 237, 8, 1, F[1]); t.kutu(121, 239, 2, 1, BEJ[5]); t.kutu(122, 240, 1, 3, BEJ[5]); t.kutu(121, 243, 1, 1, BEJ[4]); for (let k = 0; k < 16; k++) { karis(t, 116 + Math.sin(k * 0.6) * 2, 234 - k, F[9], 0.5 - k * 0.028); karis(t, 117 + Math.sin(k * 0.6 + 1) * 2, 234 - k, F[9], 0.3 - k * 0.018); }
  // sandalye
  const sx = 196; for (let j = 0; j < 26; j++) { const g = 17 - Math.round(((j - 12) / 13) ** 4 * 4); for (let i = -g; i <= g; i++) t.px(sx + i, 262 + j, Math.abs(i) > g - 2 || j < 2 ? METAL[4] : ton(METAL, 0.12 + (mod(j, 5) === 0 ? 0.1 : 0) + i / 240, sx + i, 262 + j)); }
  t.kutu(sx - 1, 288, 3, 7, METAL[4]); for (const s of [-1, 1]) { t.cizgi(sx, 294, sx + s * 16, 298, METAL[4]); t.cizgi(sx, 295, sx + s * 16, 299, METAL[2]); t.kutu(sx + s * 16 - 1, 299, 3, 3, METAL[5]); } t.kutu(sx - 1, 295, 3, 5, METAL[5]);
}

function sahne() {
  const t = new Tuval(W, H), r = rng(1978);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(F, 0.03 + (y < 60 ? 0.05 : 0.03), x, y));
  // Tavan: kirişler, kablo tavaları, sarkan ışık
  for (let x = 0; x < W; x++) { t.kutu(x, 30, 1, 5, METAL[mod(x, 12) < 2 ? 4 : 2]); t.kutu(x, 47, 1, 4, METAL[mod(x, 9) < 1 ? 5 : 3]); } for (let k = 0; k < 9; k++) for (let x = 0; x < W; x++) t.px(x, 38 + k + Math.sin(x / 34 + k * 1.3) * 1.6, k % 3 ? METAL[2] : METAL[4]);
  koridor(t);
  for (let x = -20, k = 0; x < KX - ACIK - 6; k++) { const w = 44; dolap(t, x, 56 + (k % 2) * 3, w, 232 - (k % 2) * 3, r); x += w + 1; } kutu3(t, 205, 56, 41, 232, METAL, 0.16); dolap(t, 205, 56, 41, 232, r);
  dolap(t, 556, 56, 44, 232, r); dolap(t, 601, 59, 44, 229, r);
  // Teyplerin üstü: göstergeli kiriş
  kutu3(t, 394, 56, 160, 42, METAL, 0.3); for (let k = 0; k < 3; k++) { const x = 400 + k * 53; t.kutu(x, 62, 42, 28, F[1]); t.kutu(x, 62, 42, 1, METAL[5]); if (k === 1) { for (let i = 0; i < 42; i++) for (let q = 0; q < 3; q++) if ((i + q) % 2 === 0) t.px(x + i, 76 + Math.sin(i / 5 + q * 2) * 8, F[8 - q]); } else for (let i = 0; i < 10; i++) { const b = 3 + Math.round(ozet(i, k) * 20); t.kutu(x + 2 + i * 4, 89 - b, 3, b, F[5]); t.kutu(x + 2 + i * 4, 89 - b, 3, 1, F[9]); } }
  for (let k = 0; k < 3; k++) teyp(t, 394 + k * 54, 102, 52, 186, r, 0.4 + k * 1.1);
  // Zemin: parlak karolar, dolapların yansıması
  for (let y = 288; y < H; y++) for (let x = 0; x < W; x++) {
    const d = y - 288, a = t.al(x + Math.round(Math.sin(y * 1.3) * (d > 4 ? 1 : 0)), 287 - Math.round(d * 1.6)) || F[1], z = 62 + d * 0.9, gx = mod(((x - KX) / z) * 1.3 + 0.5, 1), gy = [0, 6, 15, 28, 47].includes(d);
    t.px(x, y, d === 0 ? METAL[4] : gy || gx < 0.018 ? F[3] : kar(F[0], a, Math.max(0, 0.42 - d * 0.013) * (gur(x / 2, y / 6) * 0.4 + 0.7)));
  }
  masa(t, r);
  // Yerdeki kablo demetleri
  for (let k = 0; k < 4; k++) for (let q = 0; q <= 118; q++) { const x = 284 + q, y = 291 + Math.sin(q / 23 + k * 0.5) * 3 + k * 1.2; t.px(x, y + 1, F[0]); t.px(x, y, [METAL[4], METAL[5], METAL[3], TURK[1]][k]); }
  // Fosfor ışığı
  isit(t, 189, 178, 118, 92, F[8], 0.16); isit(t, 189, 262, 70, 24, F[8], 0.22); isit(t, 473, 172, 100, 90, F[7], 0.1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (y % 3 === 2) karis(t, x, y, F[0], 0.17); if (y > 300) karis(t, x, y, F[0], Math.min(0.7, (y - 300) / 50)); }
  azalt(t, 180); return t;
}

module.exports = { sahne, zemin: '#020804', perde: '5, 18, 10', yol: ['#2db25e', '#114022', '#04110a'] };
