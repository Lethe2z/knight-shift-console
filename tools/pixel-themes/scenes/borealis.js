'use strict';
// Kutup Işığı: tepeye doğru burulan ışık perdeleri fiyordun üstünde akar. Solda kazıklar üstünde kırmızı balıkçı evleri, sağda ejder başlı uzun gemi; su hepsini geri verir.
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
// Ayrı katmana çizip ışıklı üst / koyu alt kenarla basar
const katman = () => new Tuval(W, H);
function bas(t, k, ust, alt) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = k.d[y * W + x]; if (!c) continue;
    t.px(x, y, ust && !k.al(x, y - 1) ? ust : alt && !k.al(x, y + 1) ? alt : c);
  }
}
const karma = (a, b, s) => { let h = Math.imul(a + 374761, 668265263) ^ Math.imul(b + s * 97, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

const GOK = ['#03070d', '#040b12', '#06111b', '#081926', '#0b2333', '#103044'];
const YES = ['#06201f', '#08342e', '#0b4d40', '#0f6b54', '#158f6b', '#1fbd87', '#3dffb0', '#a5ffd9', '#e9fff7'];
const CAMG = ['#06222e', '#083a49', '#0b5866', '#0d7f8c', '#00b4c8', '#6fe6ea'];
const MORP = ['#0e1030', '#1b1a4c', '#2d2a72', '#453f9e', '#6557cc', '#8f7bff', '#c6b9ff'];
const KAR = ['#07131d', '#0c2130', '#143346', '#1f4b5d', '#326a78', '#559296', '#8ec4ba', '#cdf0df'];
const KAYA = ['#050b12', '#09141d', '#0f202b', '#182f3b', '#25434f', '#3a606a'];
const KIRMIZI = ['#1c0b14', '#36121c', '#581c25', '#7f2b2e', '#a94239', '#cf6a50'];
const AHSAP = ['#0d0b10', '#1c1518', '#30221f', '#4c3427', '#6f4c34', '#997049', '#c79b66'];
const SICAK = ['#7a4a1e', '#c98a3a', '#ffc766', '#ffe9b0'];
const YELKEN = ['#1a2a34', '#2f4a52', '#527470', '#86a898', '#bfd8c2', '#eaf7e2'];
const EK = ['#ffffff', '#d9b46e', '#8fc2b5', '#1f5a5a', '#0d2230', '#132c50', '#1d2350'];
const SU = 264; // su çizgisi

function egri(P, u) { const k = kis(u, 0, 0.99999) * (P.length - 1), i = Math.floor(k), f = k - i, g = (q) => P[kis(q, 0, P.length - 1)], [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; return a.map((_, q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f ** 3)); }

// Işık perdesi: tabandan tepe noktasına (zenit) uzanan ışınlar toplanır
function perde(I, P, boy, guc, renk, tohum) {
  const n = gurultu(tohum), N = 5200, ZX = 318, ZY = -190;
  let yol = 0, eski = null;
  for (let q = 0; q < N; q++) {
    const u = q / N, [x, y] = egri(P, u), adim = eski ? Math.hypot(x - eski[0], y - eski[1]) : 0; yol += adim; eski = [x, y]; if (!adim) continue;
    const L = Math.hypot(ZX - x, ZY - y), a = (ZX - x) / L, b = (ZY - y) / L, uc = Math.min(1, u * 7, (1 - u) * 7);
    const isin = n(yol / 5.5, 3) * 0.6 + n(yol / 2.1, 40) * 0.4, genis = n(yol / 46, 9), h = boy * (0.45 + genis * 0.6 + isin * 0.35), g = guc * uc * adim * (0.12 + kis((isin - 0.3) * 2.2, 0, 1) ** 1.4) * (0.35 + genis * 1.1);
    for (let k = 0; k < h; k++) {
      const s = k / h, X = Math.round(x + a * k), Y = Math.round(y + b * k); if (X < 0 || X >= W || Y < 0 || Y >= SU) continue;
      const v = g * (k < 3 ? (k + 1) / 3 : (1 - s) ** 1.35 * (k < 9 ? 1.45 - k * 0.05 : 1)), f = s * (renk.length - 1), i = Math.min(renk.length - 2, Math.floor(f)), e = f - i, o = (Y * W + X) * 3;
      for (let c = 0; c < 3; c++) I[o + c] += v * (renk[i][c] * (1 - e) + renk[i + 1][c] * e);
    }
  }
}

// Karlı dağ: kırık sırt çizgisi, ışık yüzü ve kaya damarları
function dag(t, tx, ty, taban, sol, sag, tohum, P, n, son = 1) {
  const r = rng(tohum), k = katman(); let kir = 0;
  for (let y = ty; y <= taban; y++) {
    const u = (y - ty) / (taban - ty), a = tx - sol * u ** 0.86 - 5 * (n(y / 6, tohum) - 0.5) * Math.min(1, u * 6), b = tx + sag * u ** 0.9 + 5 * (n(y / 5, tohum + 7) - 0.5) * Math.min(1, u * 6); kir += (r() - 0.47) * 2.6;
    for (let x = Math.round(a); x <= b; x++) {
      const isik1 = x < tx + kir * 0.9 + u * 6, d = isik1 ? (x - y * 0.7) : (x + y * 0.8), dm = n(d / 5 + tohum, y / 17) - 0.5, kaya = dm > 0.1 + (1 - u) * 0.1 - (isik1 ? 0 : 0.07);
      k.px(x, y, ton(x, y, ((isik1 ? 0.78 : 0.4) - u * 0.28 + dm * 0.5 - (kaya ? 0.34 : 0)) * son, P));
    }
  }
  bas(t, k, P[Math.round((P.length - 1) * 0.85 * son)]);
}
function cam(t, x, y, h) {
  t.kutu(x, y - 3, 2, 4, AHSAP[1]);
  for (let j = 0; j < h; j++) { const kat = j % 7, g = (j / h) * h * 0.27 + kat * 0.5 - 1; for (let i = -Math.round(g); i <= g; i++) t.px(x + i, y - h + j - 2, kat < 3 && i < g * 0.55 && karma(x + i, j, 2) > 0.18 ? ton(x + i, y - h + j, 0.75 - (i + g) / (2 * g + 1) * 0.35, KAR) : i < 0 ? '#0f3a38' : '#081f22'); }
}

// Kazıklı balıkçı evi: ön cephe üçgen alınlıklı
function ev(t, x, y, w, h, c, P, n) {
  const cati = Math.round(w * 0.42), k = katman(), ox = x + w / 2;
  for (const q of [2, Math.round(w * 0.35), Math.round(w * 0.68), w - 4]) { for (let j = 0; j < SU + 3 - y; j++) { t.px(x + q, y + j, AHSAP[4]); t.px(x + q + 1, y + j, AHSAP[2]); t.px(x + q + 2, y + j, AHSAP[1]); } }
  for (let q = 2; q < w - 12; q += Math.round(w * 0.33)) { t.cizgi(x + q + 2, y + 3, x + q + Math.round(w * 0.33), SU - 2, AHSAP[2]); t.cizgi(x + q + Math.round(w * 0.33), y + 3, x + q + 2, SU - 2, AHSAP[1]); }
  for (let j = -h - cati; j < 0; j++) { const g = j < -h ? ((j + h + cati) / cati) * (w / 2) : w / 2; for (let i = Math.ceil(ox - g); i < ox + g; i++) k.px(i, y + j, ton(i, y + j, 0.66 - (i - x) / w * 0.28 + (karma(Math.floor((i - x) / 3), 1, x) - 0.5) * 0.14 - ((i - x) % 3 === 0 ? 0.2 : 0) + (j > -4 ? -0.15 : 0), P)); }
  bas(t, k);
  t.kutu(x, y - h, 2, h, YELKEN[4]); t.kutu(x + w - 2, y - h, 2, h, YELKEN[2]);
  for (let i = -4; i <= w / 2 + 3; i++) for (const s of [-1, 1]) { // karlı saçak
    const X = Math.round(ox + s * (w / 2 + 3 - i)), Y = Math.round(y - h + 3 - i * (cati / (w / 2 + 3)) - 1), kal = 4 + Math.round(n(X / 4, 5) * 3); if (i < 0) continue; for (let j = 0; j < kal; j++) t.px(X, Y - j, ton(X, Y - j, (s < 0 ? 0.95 : 0.72) - (kal - j) * 0.03, KAR)); t.px(X, Y + 1, YELKEN[s < 0 ? 4 : 2]); if (i < 14 && i % 4 === 1) for (let j = 0; j < 2 + (i % 3) * 2; j++) t.px(X, Y + 2 + j, KAR[6]);
  }
  for (const [px, py, pw, ph] of c) { t.kutu(px - 1, py - 1, pw + 2, ph + 2, YELKEN[4]); for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) t.px(px + i, py + j, ton(px + i, py + j, 0.95 - j / ph * 0.45, SICAK)); t.kutu(px + (pw >> 1), py, 1, ph, AHSAP[3]); t.kutu(px, py + (ph >> 1), pw, 1, AHSAP[3]); t.kutu(px - 1, py + ph + 1, pw + 2, 1, KAR[7]); isik(t, px + pw / 2, py + ph / 2, pw * 2.4, ph * 2, '#ffb04a', 0.42); }
}
const duman = (t, x, y, n) => { for (let i = 0; i < 46; i++) { const g = 1 + i * 0.09, X = x + Math.sin(i / 7) * 3 + i * 0.35; for (let j = -g; j <= g; j++) if (n((X + j) / 3, (y - i) / 4) > 0.36 + i * 0.006) karis(t, Math.round(X + j), y - i, '#8ec4ba', 0.5 * (1 - i / 46)); } };

function liman(t, n) {
  // Karlı kayalık sırt
  const k = katman();
  for (let x = 0; x < 330; x++) { const h = 44 * Math.exp(-(((x - 60) / 66) ** 2)) + 20 * Math.exp(-(((x - 205) / 70) ** 2)) + 9 * n(x / 11, 2) - 2 - Math.max(0, x - 262) * 0.22; for (let y = Math.round(SU - h); y < SU + 1; y++) { const d = y - (SU - h), kar = d < 5 + 9 * n(x / 5, 8) || n(x / 7, y / 4) > 0.6; k.px(x, y, kar ? ton(x, y, 0.8 - d * 0.018 - n(x / 9, y / 6) * 0.3, KAR) : ton(x, y, 0.75 - d * 0.012 + (n(x / 3, y / 5) - 0.5) * 0.6, KAYA)); } }
  bas(t, k, KAR[7]);
  for (const [x, y, h] of [[18, 236, 58], [40, 230, 66], [62, 224, 50], [84, 226, 70], [104, 234, 46], [4, 240, 44], [276, 254, 32], [288, 257, 24], [158, 246, 46], [220, 244, 52]]) cam(t, x, y, h);
  // İskele
  for (let x = 98; x < 316; x += 13) { t.kutu(x, 251, 2, 17, AHSAP[2]); t.px(x, 251, AHSAP[4]); }
  ev(t, 172, 247, 40, 30, [[179, 226, 8, 9], [196, 226, 8, 9], [188, 206, 7, 7]], ['#14202c', '#1f3440', '#2f4d55', '#46686b', '#66897f'], n);
  ev(t, 114, 249, 54, 36, [[121, 224, 10, 11], [151, 224, 10, 11], [137, 196, 8, 8]], KIRMIZI, n);
  ev(t, 218, 249, 46, 31, [[224, 228, 9, 10], [248, 228, 9, 10], [237, 206, 7, 7]], KIRMIZI, n);
  for (const [x, y] of [[136, 238], [240, 238]]) { t.kutu(x, y - 9, 9, 19, YELKEN[3]); t.kutu(x + 1, y - 8, 7, 18, '#1f5a5a'); t.kutu(x + 2, y - 6, 5, 5, '#ffc766'); t.px(x + 6, y + 2, '#d9b46e'); }
  t.kutu(158, 184, 6, 15, AHSAP[3]); t.kutu(157, 182, 8, 3, KAR[7]); duman(t, 161, 180, n); t.kutu(253, 194, 5, 12, AHSAP[3]); t.kutu(252, 192, 7, 3, KAR[7]); duman(t, 255, 190, n);
  for (let x = 94; x < 318; x++) { t.px(x, 248, x % 5 ? KAR[6] : KAR[7]); t.px(x, 249, KAR[5]); t.px(x, 250, x % 6 ? AHSAP[4] : AHSAP[1]); t.px(x, 251, AHSAP[2]); }
  // Balık kurutma askısı, fıçılar, fener direği
  for (const x of [270, 300]) { t.cizgi(x, 248, x + 5, 226, AHSAP[4]); t.cizgi(x + 10, 248, x + 5, 226, AHSAP[3]); } t.kutu(270, 227, 42, 1, AHSAP[5]); t.kutu(270, 226, 42, 1, KAR[7]); for (let x = 277; x < 304; x += 4) { t.kutu(x, 228, 2, 8, '#8fc2b5'); t.px(x, 235, '#559296'); t.kutu(x, 236, 2, 1, '#326a78'); }
  for (const x of [206, 213]) { t.kutu(x, 240, 6, 8, AHSAP[4]); t.kutu(x + 4, 240, 2, 8, AHSAP[2]); t.kutu(x, 242, 6, 1, AHSAP[1]); t.kutu(x, 246, 6, 1, AHSAP[1]); t.kutu(x, 239, 6, 1, KAR[7]); }
  t.kutu(315, 222, 2, 45, AHSAP[4]); t.kutu(308, 222, 8, 1, AHSAP[4]); t.kutu(307, 224, 5, 6, '#ffe9b0'); t.kutu(307, 223, 5, 1, AHSAP[2]); isik(t, 309, 227, 26, 24, '#ffb04a', 0.65);
  // Bağlı kayık
  const b = katman(); cokgen(b, [[276, 259], [312, 257], [304, 268], [283, 268]], (x, y) => ton(x, y, 0.7 - (y - 257) * 0.05, ['#06222e', '#0b5866', '#0d7f8c', '#6fe6ea'])); bas(t, b, KAR[7], AHSAP[0]); t.cizgi(281, 258, 276, 251, AHSAP[5]);
}

function gemi(t, n) {
  const A = 356, B = 540, ust = (x) => 247 - 40 * Math.abs((x - 448) / 92) ** 3.1, alt = (x) => 272 - 34 * Math.abs((x - 448) / 92) ** 4.2;
  // Direk, serenler, halatlar
  tup(t, 450, 250, 450, 112, 2.6, 1.8, AHSAP);
  for (const [x, y] of [[366, 226], [388, 240], [512, 240], [532, 228]]) t.cizgi(450, 116, x, y, AHSAP[4]);
  // Yelken: rüzgâr dolu, dikey şeritli
  let k = katman();
  for (let y = 130; y < 208; y++) { const u = (y - 130) / 78, g = 42 + 7 * Math.sin(u * 3.1), eg = 5 * Math.sin(u * 3.14); for (let i = -g; i <= g; i++) { const s = i / g, al = 206 - 6 * Math.cos(s * 3.1) + 5 * s * s; if (y > al) continue; const x = Math.round(450 + i + eg), srt = Math.floor((s + 1) * 4.5), v = 0.72 - Math.abs(s + 0.25) * 0.36 - u * 0.12 + (n(s * 5 + 9, y / 16) - 0.5) * 0.34 + Math.sin((s + 1) * 4.5 * 6.283) * 0.04; k.px(x, y, ton(x, y, v, srt % 2 ? ['#0b2a30', '#0b4d40', '#0f6b54', '#158f6b', '#1fbd87'] : YELKEN)); } }
  bas(t, k, YELKEN[5], YELKEN[0]);
  for (let y = 146; y < 200; y += 17) for (let i = -44; i <= 46; i++) if (i % 3) { const x = 452 + i; if (YELKEN.concat(YES).includes(t.al(x, y))) t.px(x, y, YELKEN[1]); }
  // Yelken arması: düğümlü halka
  t.daire(453, 168, 16, (i, j) => { const d = Math.hypot(i, j); return d > 12.4 && d < 15.6 ? (d > 14.8 || d < 13.2 ? '#2d2a72' : '#6557cc') : null; });
  for (let i = 0; i < 260; i++) { const a = i / 260 * 6.2832, d = 9.2 * Math.abs(Math.cos(a * 1.5)) + 1.5; for (const [o, c] of [[0.9, '#2d2a72'], [0, '#8f7bff']]) t.px(453 + Math.cos(a) * (d + o), 168 + Math.sin(a) * (d + o), c); }
  tup(t, 402, 130, 498, 130, 1.8, 1.8, AHSAP); for (let x = 402; x < 499; x++) t.px(x, 128, x % 9 ? KAR[6] : KAR[7]); for (let x = 408; x < 498; x += 8) t.kutu(x, 129, 1, 4, AHSAP[6]);
  t.cizgi(407, 206, 396, 244, AHSAP[5]); t.cizgi(497, 206, 508, 244, AHSAP[5]);
  for (let i = 0; i < 20; i++) t.kutu(451 + i, Math.round(108 + Math.sin(i / 3) * 1.6), 1, Math.max(1, 6 - Math.floor(i / 4)), i % 5 < 3 ? '#8f7bff' : '#6557cc'); t.kutu(449, 104, 3, 8, '#d9b46e');
  // Arka kıvrım (kıç) ve ejder boynu
  k = katman(); { const P = [[522, 236, 7], [540, 222, 5.6], [551, 204, 4.6], [551, 188, 3.8], [542, 180, 3], [534, 184, 2.4], [536, 191, 1.6]]; for (let q = 0; q < 260; q++) { const a = egri(P, q / 260), b = egri(P, (q + 1) / 260); tup(k, a[0], a[1], b[0], b[1], a[2], b[2], AHSAP, 1); } } bas(t, k, AHSAP[6], AHSAP[0]);
  k = katman(); { const P = [[376, 238, 8], [360, 226, 7], [347, 208, 6], [343, 190, 5.4], [348, 176, 5]]; for (let q = 0; q < 300; q++) { const a = egri(P, q / 300), b = egri(P, (q + 1) / 300); tup(k, a[0], a[1], b[0], b[1], a[2], b[2], AHSAP, -1); } for (let q = 0.18; q < 0.98; q += 0.075) { const [x, y, w] = egri(P, q); cokgen(k, [[x + w - 1, y - 2], [x + w + 4, y - 5], [x + w, y + 3]], AHSAP[5]); for (let i = -w + 1; i < w; i++) k.px(x + i, y + Math.abs(i) * 0.4, AHSAP[2]); } }
  bas(t, k, AHSAP[6], AHSAP[0]);
  k = katman(); // baş sola bakar
  cokgen(k, [[352, 180], [354, 168], [346, 161], [336, 162], [322, 168], [317, 173], [320, 176], [333, 175], [338, 178], [324, 181], [326, 184], [340, 184]], (x, y) => ton(x, y, 0.85 - (y - 161) * 0.024 + (x % 5 === 0 ? -0.1 : 0), AHSAP));
  cokgen(k, [[348, 163], [360, 154], [368, 156], [358, 162], [353, 170]], AHSAP[5]); cokgen(k, [[342, 162], [349, 150], [354, 149], [350, 163]], AHSAP[6]); bas(t, k, AHSAP[6], AHSAP[0]);
  t.kutu(336, 166, 4, 2, '#3dffb0'); t.px(337, 166, '#e9fff7'); isik(t, 338, 167, 12, 10, '#3dffb0', 0.8); for (const [x, y] of [[323, 177], [327, 177], [331, 176]]) { t.px(x, y, '#eaf7e2'); t.px(x, y + 1, '#eaf7e2'); } t.px(320, 171, AHSAP[0]);
  // Tekne: bindirme kaplama
  k = katman();
  for (let x = A; x <= B; x++) { const a = ust(x), b = alt(x); for (let y = Math.round(a); y <= b; y++) { const s = (y - a) / (b - a), st = Math.floor(s * 6), ic = s * 6 - st; k.px(x, y, ton(x, y, 0.78 - st * 0.075 - (ic > 0.72 ? 0.3 : ic < 0.25 ? -0.1 : 0) - (x - 448) * 0.0011 + (n(x / 14, st * 3) - 0.5) * 0.28, AHSAP)); if (ic > 0.3 && ic < 0.6 && x % 12 === st * 3 % 12) k.px(x, y, '#d9b46e'); } }
  bas(t, k, KAR[7], AHSAP[0]);
  for (let x = A + 2; x < B - 1; x++) t.px(x, Math.round(ust(x)) + 1, x % 4 ? AHSAP[6] : AHSAP[4]);
  // Kalkanlar ve kürekler
  let q = 0;
  for (let x = 384; x <= 514; x += 13, q++) { const y = Math.round(ust(x)) + 4; t.cizgi(x + 6, y + 5, x + 16, SU + 5, AHSAP[5]); t.kutu(x + 15, SU + 2, 3, 4, AHSAP[5]);
    const [c1, c2] = [['#a94239', '#eaf7e2'], ['#158f6b', '#0b4d40'], ['#6557cc', '#2d2a72'], ['#c98a3a', '#7f2b2e']][q % 4];
    t.daire(x, y, 6, (i, j) => { const d = Math.hypot(i, j); return d > 5.4 ? (i + j < 0 ? '#eaf7e2' : AHSAP[1]) : d < 1.8 ? (i + j < 0 ? '#ffe9b0' : '#d9b46e') : (q % 2 ? i * j > 0 : Math.floor((Math.atan2(j, i) + 3.3) / 1.0472) % 2) ? c1 : c2; }); }
  // Güverte feneri
  t.kutu(524, 208, 1, 26, AHSAP[4]); t.kutu(518, 208, 7, 1, AHSAP[4]); t.kutu(517, 210, 4, 6, '#ffe9b0'); isik(t, 519, 213, 28, 26, '#ffb04a', 0.65);
}

function sahne() {
  const t = new Tuval(W, H), r = rng(47), n = gurultu(36), m = gurultu(81);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(x, y, 0.05 + (y / SU) * 0.55 + (n(x / 70, y / 40) - 0.5) * 0.1, GOK));
  for (let i = 0; i < 520; i++) t.px(r() * W, r() * 220, ['#326a78', '#8fc2b5', '#ffffff', '#6557cc'][Math.floor(r() * 4)]);
  // Kutup ışığı
  const I = new Float32Array(W * H * 3), yes = [[70, 255, 178], [40, 235, 170], [20, 175, 175], [95, 105, 240], [150, 95, 250], [100, 60, 190]], mor = [[40, 190, 200], [90, 130, 240], [150, 110, 255], [120, 70, 210], [60, 40, 130]];
  perde(I, [[-40, 150], [60, 128], [150, 150], [250, 138], [330, 104], [420, 96], [520, 124], [680, 96]], 120, 0.6, mor, 5);
  perde(I, [[-30, 214], [60, 190], [140, 178], [222, 194], [292, 184], [322, 156], [284, 130], [216, 128], [196, 104], [262, 84], [360, 92], [430, 128], [476, 176], [548, 190], [610, 160], [690, 172]], 104, 1.5, yes, 11);
  perde(I, [[330, 206], [380, 190], [440, 206], [520, 204], [600, 214]], 60, 0.6, yes, 21);
  for (let y = 0; y < SU; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 3; if (I[o + 1] + I[o + 2] < 2) continue; const e = coz(t.al(x, y)); t.px(x, y, hex(e.map((v, c) => v + (225 - v) * (1 - Math.exp(-I[o + c] / 230))))); }

  // Fiyort duvarları
  const UZ = ['#081926', '#0b2937', '#103a48', '#1a5259', '#2b7570', '#4a9c8a'];
  dag(t, 268, 178, SU, 70, 66, 3, UZ, m); dag(t, 352, 190, SU, 60, 58, 4, UZ, n); dag(t, 312, 206, SU, 50, 44, 8, UZ, m, 0.9);
  dag(t, 196, 158, SU, 92, 72, 5, KAR, n, 0.82); dag(t, 60, 118, SU, 120, 110, 6, KAR, m, 0.86); dag(t, 124, 164, SU, 60, 62, 12, KAR, n, 0.8);
  dag(t, 452, 170, SU, 84, 70, 7, KAR, m, 0.78); dag(t, 590, 112, SU, 130, 120, 9, KAR, n, 0.86); dag(t, 524, 166, SU, 60, 60, 10, KAR, m, 0.8);
  for (let y = 238; y < SU; y++) for (let x = 0; x < W; x++) karis(t, x, y, '#1a5259', (y - 238) / 26 * 0.42 * (0.5 + n(x / 40, y / 5)));

  liman(t, n);
  // Yansıma: yakın nesneler bire bir, gök sıkışarak
  const yans = (ilk, son) => { for (let y = ilk; y < son; y++) for (let x = 0; x < W; x++) { const d = y - SU, sy = Math.max(70, Math.round(SU - 1 - d - d * d * 0.085)), sx = kis(x + Math.round(Math.sin(y * 1.9 + n(x / 26, y / 2) * 7) * (0.8 + d * 0.07)), 0, W - 1), c = coz(t.al(sx, sy)); const f = 0.66 - d * 0.005; t.px(x, y, hex([c[0] * f * 0.8 + 3, c[1] * f + 7, c[2] * f + 12])); } };
  yans(SU, 304);
  gemi(t, n);
  { const g = t.d.slice(); for (let y = 271; y < 304; y++) for (let x = 312; x < 566; x++) { const d = y - 270, sy = 271 - d, sx = kis(x + Math.round(Math.sin(y * 1.9 + n(x / 26, y / 2) * 7) * 1.6), 0, W - 1), c = g[sy * W + sx]; if (AHSAP.includes(c) || KIRMIZI.includes(c) || ['#eaf7e2', '#158f6b', '#6557cc', '#ffe9b0', '#2d2a72'].includes(c)) karis(t, x, y, hex(coz(c).map((v, i) => v * 0.55 + [2, 8, 14][i])), 0.85 - d * 0.014); } }
  for (let x = 372; x < 526; x++) if (karma(x, 1, 5) > 0.25) t.px(x, 272 - Math.round(5 * Math.abs((x - 448) / 92) ** 4), karma(x, 2, 5) > 0.6 ? '#a5ffd9' : '#559296');
  for (let i = 0; i < 240; i++) { const x = r() * W, y = SU + 1 + Math.floor(r() * 32), w = 2 + r() * 7, e = t.al(Math.round(x), y); if (e) for (let q = 0; q < w; q++) karis(t, Math.round(x + q), y, r() > 0.3 ? '#3dffb0' : '#8f7bff', 0.28); }
  // Yüzen buz parçaları
  for (const [x, y, w] of [[332, 283, 14], [92, 280, 12], [212, 284, 17], [566, 279, 15], [470, 287, 12], [30, 286, 20], [612, 287, 20], [280, 279, 7]]) for (let i = -w; i <= w; i++) { const h = Math.round(2.4 * Math.sqrt(1 - (i / w) ** 2) * (0.6 + n((x + i) / 3, 2))); for (let j = -h; j <= 0; j++) t.px(x + i, y + j, j === -h ? KAR[7] : KAR[6]); t.px(x + i, y + 1, KAR[4]); t.px(x + i, y + 2, KAR[2]); }

  // Ön kıyı: karanlık kar
  const kiyi = (x) => 292 + 3 * Math.sin(x / 60) + 5 * (n(x / 26, 14) - 0.5);
  for (let x = 0; x < W; x++) { const a = Math.round(kiyi(x)); for (let y = a; y < H; y++) { const d = y - a; t.px(x, y, d === 0 ? '#8ec4ba' : d === 1 ? '#326a78' : ton(x, y, 0.5 - d * 0.0068 + (n(x / 30, y / 6) - 0.5) * 0.34, ['#050d15', '#07131d', '#0a1c29', '#0c2130', '#143346', '#1f4b5d'])); } }
  for (let i = 0; i < 120; i++) { const x = r() * W, y = 297 + r() * 40; t.px(x, y, y < 312 ? '#559296' : '#1f4b5d'); }
  for (const [x, w, h] of [[336, 10, 6], [350, 6, 4], [80, 12, 7], [568, 13, 8], [586, 7, 4], [206, 7, 4]]) { const a = kiyi(x) + 4; for (let i = -w; i <= w; i++) { const g = h * Math.sqrt(1 - (i / w) ** 2); for (let j = 0; j < g; j++) t.px(x + i, a - j, j > g - 2.6 ? KAR[i < w * 0.3 ? 6 : 5] : ton(x + i, Math.round(a - j), 0.5 - i / w * 0.3, KAYA)); } }

  indir(t, [...GOK, ...YES, ...CAMG, ...MORP, ...KAR, ...KAYA, ...KIRMIZI, ...AHSAP, ...SICAK, ...YELKEN, ...UZ, ...EK, '#14202c', '#0b2a30', '#123f5a', '#17607a', '#1f8fa0', '#3a4fb0', '#1a7f86', '#2fd6a8', '#66ffc4', '#5a7be0', '#24306e', '#3b3428', '#5a4a30', '#8a6a3c', '#26b48c', '#7a6ae6', '#4a45a8'], 12);
  return t;
}

module.exports = { sahne, zemin: '#040b12', perde: '8, 22, 31', yol: ['#8ec4ba', '#1f4b5d', '#0a1c29'] };
