'use strict';
// Mercan Resifi: yarısı suda bir bakış. Su çizgisinin üstünde alacakaranlık ada ve kayık, altında solda palyaço balıklı mercan kulesi, sağda ışık huzmesinde süzülen kaplumbağa.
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

const SU = ['#04121a', '#061c29', '#082a3b', '#0b3c50', '#0f5268', '#156d80', '#1f8c98', '#36b3b1', '#6fdccb'];
const HAVA = ['#0b1c30', '#1b2c48', '#3a3f5e', '#6e5468', '#b06e6b', '#ea9277', '#ffc79a'];
const MERCAN = ['#2a0f22', '#54182e', '#8a2a3d', '#c94a4c', '#ff7a6b', '#ffa38c', '#ffd3bd'];
const PEMBE = ['#240f30', '#4a1a4c', '#7d2c68', '#b84a86', '#ee78a8', '#ffb3cc'];
const SARI = ['#2e1c18', '#5c3a1e', '#96642a', '#d19a3c', '#ffd166', '#fff0b0'];
const TURKUAZ = ['#06242e', '#0b4450', '#11706f', '#1fa596', '#2fd6c4', '#9ff5e2'];
const MOR = ['#120f2c', '#251c50', '#40317c', '#6450ad', '#9079d8', '#c5b4f5'];
const KAYA = ['#050f18', '#0a1b28', '#11293a', '#1b3b4d', '#2a5263', '#417180', '#6b9a9f'];
const YESIL = ['#0a2420', '#14402f', '#24653f', '#46924f', '#83bd63', '#c9e38c'];
const KUM = ['#071722', '#0c2430', '#14353f', '#20494f', '#346462', '#56857a', '#8db097'];
const EK = ['#ffffff', '#ff8a3d', '#d65a1f', '#1a0d12', '#e6fbff', '#ffd9a0', '#7a5a3a', '#4a3426'];
const SY = 126; // su çizgisi
const dalga = (x) => SY + Math.round(2.2 * Math.sin(x / 31) + 1.4 * Math.sin(x / 13 + 1));

// Dallı mercan: özyineli tüpler
function dalli(t, x, y, a, L, r, P, kol, R) {
  const x1 = x + Math.cos(a) * L, y1 = y + Math.sin(a) * L;
  tup(t, x, y, x1, y1, r, Math.max(0.7, r * 0.8), P);
  if (kol === 0) { t.daire(Math.round(x1), Math.round(y1), Math.max(1, Math.round(r * 0.8)), P[P.length - 1]); return; }
  const k = R() > 0.35 ? 2 : 3;
  for (let i = 0; i < k; i++) dalli(t, x1, y1, a + (i - (k - 1) / 2) * (0.62 + R() * 0.25) + (R() - 0.5) * 0.2 - (a + 1.57) * 0.12, L * (0.72 + R() * 0.16), r * 0.78, P, kol - 1, R);
}
// Beyin mercanı: kıvrımlı yarım küre
function beyin(t, cx, cy, rx, ry, P, n) {
  const k = katman();
  for (let j = -ry; j <= 3; j++) for (let i = -rx; i <= rx; i++) {
    const d = Math.hypot(i / rx, j / ry); if (d > 1) continue; const z = Math.sqrt(1 - d * d), u = i / (0.45 + z * 0.55), w = j / (0.45 + z * 0.55);
    const kiv = Math.sin((u + 7 * n(u / 8 + 9, w / 8 + 3)) * 0.95 + 4 * n(u / 6 + 1, w / 5 + 20));
    k.px(cx + i, cy + j, ton(cx + i, cy + j, 0.36 + (-i / rx * 0.3 - j / ry * 0.38) + z * 0.18 + (kiv > 0.15 ? 0.14 : kiv < -0.45 ? -0.2 : 0), P));
  }
  bas(t, k, P[P.length - 1], P[0]);
}
// Yelpaze mercan: damarlı ağ
function yelpaze(t, cx, cy, R0, a0, P, n) {
  const k = katman(); tup(k, cx, cy, cx + Math.cos(a0) * R0 * 0.2, cy + Math.sin(a0) * R0 * 0.2, 2.4, 1.6, P);
  for (let j = -R0; j <= R0; j++) for (let i = -R0; i <= R0; i++) {
    const d = Math.hypot(i, j), a = Math.atan2(j, i); let f = a - a0; f = Math.atan2(Math.sin(f), Math.cos(f));
    const kenar = R0 * (0.86 + 0.16 * n(a * 5 + 9, 3)) * Math.cos(f * 0.62); if (Math.abs(f) > 1.15 || d > kenar || d < 4) continue;
    const kat = 2 ** Math.floor(Math.log2(Math.max(2, d / 2.6))), da = (f + 0.02 * Math.sin(d / 3)) * kat, damar = Math.abs(da - Math.round(da)) * d / kat < 0.56;
    const enine = (d + 2.2 * n(a * 9, d / 9)) % 4.2 < 1; if (!damar && !enine) continue;
    k.px(cx + i, cy + j, ton(cx + i, cy + j, 0.35 + (d / R0) * 0.42 + (damar ? 0.18 : -0.06), P));
  }
  bas(t, k);
}
// Tabla mercanı: kat kat düz raflar
function tabla(t, cx, cy, w, P, n, e = 0) {
  const k = katman(); tup(k, cx + e, cy + 14, cx, cy, 3, 5, P);
  for (let i = -w; i <= w; i++) { const u = i / w, h = Math.max(1, 5.2 * (1 - u * u) ** 0.5), y = cy - 1.8 * u * u + (n((cx + i) / 5, 2) - 0.5) * 2; for (let j = 0; j < h; j++) k.px(cx + i, y + j, ton(cx + i, Math.round(y + j), 0.8 - j * 0.14 - u * 0.12, P)); if (i % 3 === 0) k.px(cx + i, y - 1, P[P.length - 1]); }
  bas(t, k, null, P[0]);
}
// Boru süngerler
function boru(t, x, y, L, P) { for (const [dx, h, r, e] of L) { const x1 = x + dx + e * h; tup(t, x + dx, y, x1, y - h, r * 0.75, r, P); const X = Math.round(x1), Y = Math.round(y - h); for (let i = -r - 1; i <= r + 1; i++) for (let j = -1; j <= 1; j++) if (Math.hypot(i / (r + 0.9), j / 1.5) <= 1) t.px(X + i, Y + j, Math.hypot(i / r, j) < 0.8 ? P[0] : P[P.length - 1]); } }
// Şakayık: ucu parlak dokunaçlar
function sakayik(t, x, y, w, P, R) {
  t.daire(x, y + 2, Math.round(w * 0.55), (i, j) => (j < -3 ? null : ton(x + i, y + 2 + j, 0.45 - i * 0.04, MERCAN)));
  for (let k = 0; k < w * 2.4; k++) { const u = (k / (w * 2.4)) * 2 - 1, L = (0.95 - u * u * 0.35) * w * (0.75 + R() * 0.45), a = -1.57 + u * 1.25, f = R() * 6; for (let q = 0; q < L; q++) { const X = x + u * w * 0.55 + Math.cos(a) * q + Math.sin(q / 3 + f) * 1.1, Y = y + Math.sin(a) * q; t.px(X, Y, ton(Math.round(X), Math.round(Y), 0.2 + (q / L) * 0.7, P)); if (q >= L - 2) { t.px(X, Y, P[P.length - 1]); t.px(X + 1, Y, P[P.length - 1]); } } }
}
const palyaco = (t, x, y, ayna) => t.sprite(x, y, [
  '......kkkk........', '.....koooook......', 'kk..koowooookk....', 'kookoowwooowwook..', 'kooooowwooowwoook.', '.kooooowooowwokwok', '.koodoowwoowwokkok', 'kooodoowwoowwoook.', 'kookdddwwddwwddk..', 'kk..kddwdddddkk...', '.....kkkdookk.....', '........kkk.......',
], { k: '#1a0d12', o: '#ff8a3d', d: '#d65a1f', w: '#e6fbff' }, ayna);
const balik = (t, x, y, P, ayna, tip) => t.sprite(x, y, tip
  ? ['.....ss......', '....saa......', '...saab......', 's.sabybb.....', 'sabbybybbk...', '.abbybybwkb..', 'sabbybybbb...', 's.sbybbb.....', '...sbbb......', '....sbb......', '.....ss......']
  : ['...aaa....', 'a.abbbba..', 'aabbbbbkb.', '.abybbbbb.', 'a.bbbbb...', '...bb.....'], P, ayna);

function kaplumbaga(t, n) {
  const cx = 442, cy = 194;
  const yuzgec = (p, ters) => { const k = katman(); cokgen(k, p, (x, y) => { const h = karma(Math.floor((x + y * 0.4) / 5), Math.floor((y - x * 0.25) / 4), 6), kn = (Math.floor(x + y * 0.4) % 5 === 0) || (Math.floor(y - x * 0.25 + 400) % 4 === 0); return kn ? (ters ? '#1b3b4d' : '#83bd63') : ton(x, y, (ters ? 0.22 : 0.42) + h * 0.22, YESIL); }); bas(t, k, ters ? YESIL[2] : YESIL[5], YESIL[0]); };
  yuzgec([[404, 186], [420, 180], [414, 156], [400, 136], [390, 130], [390, 146]], true); // uzak ön
  yuzgec([[482, 192], [494, 190], [516, 178], [522, 182], [508, 196], [490, 202]], true); // uzak arka
  // Boyun ve baş
  let k = katman(); tup(k, 408, 198, 382, 190, 10, 8, YESIL);
  cokgen(k, [[388, 180], [376, 177], [364, 181], [355, 190], [356, 196], [366, 201], [382, 202], [390, 198]], (x, y) => { const h = karma(Math.floor(x / 5), Math.floor(y / 4), 2); return (x % 5 === 0 || y % 4 === 0) && h > 0.35 && y < 194 ? '#83bd63' : ton(x, y, 0.72 - (y - 178) * 0.018 + h * 0.12, YESIL); });
  bas(t, k, YESIL[5], YESIL[0]); t.cizgi(355, 195, 367, 196, YESIL[0]); t.daire(367, 188, 3, '#0a2420'); t.daire(367, 188, 1, '#1a0d12'); t.px(366, 187, '#ffffff'); t.px(369, 190, '#ffd166');
  // Karın plastronu
  k = katman(); cokgen(k, [[398, 200], [490, 210], [478, 216], [450, 218], [418, 213]], (x, y) => (x % 13 === 0 ? SARI[2] : ton(x, y, 0.75 - (y - 204) * 0.03, SARI))); bas(t, k, null, SARI[1]);
  // Kabuk: kubbe + plakalar
  k = katman();
  const RX = 54, RY = 32, E = 0.1, C = Math.cos(E), S = Math.sin(E), pl = [[-34, 2], [-19, -11], [0, -15], [19, -12], [35, -1], [-20, 7], [0, 4], [20, 6]];
  for (let j = -44; j <= 30; j++) for (let i = -62; i <= 62; i++) {
    const a = i * C + j * S, b = -i * S + j * C, d = Math.hypot(a / RX, b / (b < 6 ? RY : 14)); if (d > 1) continue;
    const X = cx + i, Y = cy + j, D = pl.map(([p, q]) => Math.hypot((a - p) * 0.82, b - q)).sort((u, v) => u - v), z = 1 - d;
    let v = 0.5 - (b / RY) * 0.42 - (a / RX) * 0.12 + z * 0.1;
    if (d > 0.86 || b > 11) { k.px(X, Y, Math.floor((Math.atan2(b, a) + 3.2) * 7.5) % 2 ? ton(X, Y, v * 0.8 + 0.12, SARI) : ton(X, Y, v * 0.75, SARI)); if (d > 0.84 && d < 0.88 && b < 11) k.px(X, Y, SARI[0]); continue; }
    if (D[1] - D[0] < 1.5) { k.px(X, Y, D[1] - D[0] < 0.8 ? '#ffd166' : SARI[3]); continue; }
    v += Math.sin(D[0] * 1.5) * 0.07 + (n(X / 4, Y / 4) - 0.5) * 0.2 - 0.02 * D[0] + 0.05; k.px(X, Y, ton(X, Y, v, ['#2e1c18', '#5c3a1e', '#7a5a3a', '#96642a', '#d19a3c', '#ffd166']));
  }
  bas(t, k, '#fff0b0', '#2e1c18');
  yuzgec([[404, 204], [424, 208], [420, 226], [400, 250], [382, 264], [376, 262], [384, 244], [394, 222]], false); // yakın ön
  yuzgec([[478, 208], [492, 206], [512, 216], [524, 230], [518, 233], [500, 226], [482, 218]], false);
  k = katman(); cokgen(k, [[494, 200], [508, 203], [495, 206]], YESIL[3]); bas(t, k, YESIL[4]);
}

function ada(t, r) {
  // Uzak sıradağ ve yakın ada
  for (let x = 330; x < W; x++) { const h = (7 + 6 * Math.sin(x / 40) + 4 * Math.sin(x / 17)) * kis((x - 330) / 40, 0, 1); for (let y = SY - h; y < SY + 3; y++) t.px(x, y, '#3a3f5e'); }
  for (let x = 408; x < 560; x++) { const u = (x - 484) / 76, h = 20 * (1 - u * u) ** 0.8 * (1 + 0.16 * Math.sin(x / 7)); for (let y = SY - Math.round(h); y < SY + 4; y++) { const q = karma(x >> 1, y >> 1, 5); t.px(x, y, y > SY - 4 ? (q > 0.5 ? '#b06e6b' : '#ea9277') : q > 0.72 ? YESIL[3] : q > 0.4 ? YESIL[2] : YESIL[1]); } }
  const palm = (x, y, h, e) => { for (let j = 0; j < h; j++) { const u = j / h; t.kutu(x + e * u * u, y - j, 2, 1, j % 3 ? '#4a3426' : '#7a5a3a'); } const X = x + e, Y = y - h; for (const [a, b, d] of [[-1, -0.35, 0.8], [-0.8, -0.8, 0.7], [-0.15, -1, 0.5], [0.6, -0.9, 0.6], [1, -0.4, 0.8], [0.8, 0.1, 0.8], [-0.8, 0.1, 0.8]]) for (let q = 0; q < 14; q++) { const u = q / 14, px = X + a * q, py = Y + b * q + d * 14 * u * u; t.px(px, py, YESIL[u < 0.6 ? 4 : 3]); t.px(px, py + 1, YESIL[1]); if (q % 2 && q > 2) t.px(px, py + 2, YESIL[1]); } };
  palm(470, 108, 24, -7); palm(486, 107, 30, 4); palm(506, 111, 19, 8);
  t.kutu(524, 111, 15, 9, '#4a3426'); for (let j = 0; j < 7; j++) t.kutu(521 + j, 111 - j, 21 - j * 2, 1, j % 2 ? '#96642a' : '#5c3a1e'); t.kutu(529, 114, 4, 6, '#ffd166'); t.kutu(536, 114, 2, 3, '#ffd166'); isik(t, 531, 116, 18, 12, '#ffc79a', 0.5);
  // Kayık (sol)
  const k = katman(); cokgen(k, [[236, 116], [284, 114], [277, 128], [244, 129]], (x, y) => ton(x, y, 0.62 - (y - 114) * 0.03, MERCAN)); bas(t, k, MERCAN[6], MERCAN[0]); t.kutu(242, 119, 38, 1, '#ffd9a0');
  t.kutu(258, 84, 2, 31, '#7a5a3a'); for (let j = 0; j < 27; j++) { for (let i = 0; i < j * 0.72; i++) t.px(261 + i, 85 + j, ton(261 + i, 85 + j, 0.98 - i * 0.022, ['#b06e6b', '#ffc79a', '#ffe9cf', '#fff6e6'])); for (let i = 0; i < j * 0.42; i++) t.px(256 - i, 87 + j, i > j * 0.42 - 2 ? '#ffc79a' : '#ffe9cf'); }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(52), n = gurultu(17), m = gurultu(66);
  // Hava: alacakaranlık
  for (let y = 0; y < SY + 6; y++) for (let x = 0; x < W; x++) { const bl = m(x / 60, y / 9); t.px(x, y, ton(x, y, (y / SY) ** 1.7 * 0.8 + (bl > 0.55 ? (bl - 0.55) * 0.9 * (y / SY) : 0), HAVA)); }
  for (let i = 0; i < 80; i++) t.px(r() * W, r() * 84, r() > 0.6 ? '#e6fbff' : '#6e5468');
  ada(t, r);
  // Su: derinlik + ışık huzmeleri
  for (let x = 0; x < W; x++) for (let y = dalga(x); y < H; y++) {
    const d = y - SY; let v = 0.65 - d * 0.0038 - Math.abs(x - 350) * 0.0004 + (n(x / 60, y / 22) - 0.5) * 0.1;
    const s = (x - 330) / (1 + d * 0.0052) ; const h = Math.max(0, n(s / 17 + 40, 1) - 0.47) * 2.2 * Math.max(0, 1 - d / 170); v += h * 0.5;
    if (d < 34) { const c = Math.abs(n(x / 15, y / 3.4 + 7) - 0.5); if (c < 0.045 * (1 - d / 34)) v += 0.26; }
    t.px(x, y, ton(x, y, v, SU));
  }
  // Uzak resif siluetleri
  for (const [c, taban, gz, bk] of [['#0f5268', 236, 38, 0], ['#0b3c50', 254, 24, 9]]) for (let x = 0; x < W; x++) { const h = 46 * n(x / gz + bk, 5) + 12 * n(x / 6, bk) - 14; for (let y = taban - h; y < 292; y++) t.px(x, y, y < taban - h + 1 ? '#156d80' : (karma(x >> 1, y >> 1, 3) > 0.9 ? '#0f5268' : c)); }
  // Balık sürüsü
  for (let i = 0; i < 46; i++) { const a = r() * 6.28, d = Math.sqrt(r()), x = Math.round(318 + Math.cos(a) * d * 34), y = Math.round(178 + Math.sin(a) * d * 17 + (Math.cos(a) * d) * 6); t.kutu(x, y, 4, 1, '#9ff5e2'); t.px(x + 1, y + 1, '#1fa596'); t.px(x + 2, y + 1, '#1fa596'); t.px(x + 5, y - 1, '#2fd6c4'); t.px(x + 5, y + 1, '#2fd6c4'); t.px(x, y, '#1a0d12'); }

  // Kum zemin
  const kum = (x) => 280 - 5 * Math.sin(x / 70 + 1) + 3 * (n(x / 20, 9) - 0.5);
  for (let x = 0; x < W; x++) { const y0 = Math.round(kum(x)); for (let y = y0; y < H; y++) { const d = y - y0, rip = Math.sin((y + 5 * n(x / 22, y / 9)) * (1.5 - d * 0.009)), ks = Math.abs(n(x / 13 + 3, y / 5 + 8) - 0.5) < 0.03 ? 0.13 : 0; t.px(x, y, ton(x, y, 0.72 - d * 0.0095 + rip * 0.06 + (d < 34 ? ks : 0), KUM)); } }

  // Sol: mercan kulesi (kaya gövde + canlı örtü)
  let k = katman();
  for (let y = 164; y < 296; y++) { const u = (y - 164) / 128, a = 176 - 34 - 34 * u - 12 * n(y / 12, 3) + (y < 176 ? (176 - y) * 1.6 : 0), b = 176 + 22 + 56 * u ** 1.6 + 16 * n(y / 11, 8) - (y < 174 ? (174 - y) * 2 : 0); for (let x = Math.round(a); x <= b; x++) { if (y > 285 + 9 * n(x / 6, 12)) continue; const q = m(x / 9, y / 7); k.px(x, y, ton(x, y, 0.74 - u * 0.32 - (x - a) / (b - a) * 0.3 + (q - 0.5) * 0.7, KAYA)); } }
  bas(t, k, KAYA[6], KAYA[0]);
  // Kovuk
  for (let j = -17; j <= 17; j++) for (let i = -21; i <= 21; i++) if (Math.hypot(i / 21, j / 17) < 0.92 + 0.2 * (n(i / 4 + 9, j / 4 + 9) - 0.5)) t.px(202 + i, 250 + j, ton(202 + i, 250 + j, 0.05 + (j + 17) * 0.006, KAYA));
  // Kovuktaki müren
  k = katman(); tup(k, 216, 262, 207, 251, 5, 5, YESIL); tup(k, 207, 251, 194, 246, 5, 4.6, YESIL); cokgen(k, [[197, 240], [188, 241], [181, 245], [181, 247], [188, 248], [182, 250], [184, 252], [198, 251]], (x, y) => ton(x, y, 0.72 - (y - 240) * 0.03, YESIL));
  bas(t, k, YESIL[5], YESIL[0]); t.cizgi(182, 249, 191, 248, '#1a0d12'); t.kutu(188, 243, 2, 2, '#1a0d12'); t.px(188, 243, '#ffd166'); for (const [x, y] of [[196, 243], [201, 248], [205, 247], [208, 254], [212, 257], [203, 252], [198, 247]]) t.px(x, y, '#ffd166');
  yelpaze(t, 148, 176, 50, -1.95, PEMBE, n); yelpaze(t, 214, 186, 40, -1.05, MOR, m);
  k = katman(); { const R = rng(5); dalli(k, 178, 170, -1.62, 13, 3.4, MERCAN, 3, R); } bas(t, k, MERCAN[6], MERCAN[1]);
  tabla(t, 128, 204, 25, TURKUAZ, n, 14); tabla(t, 232, 218, 27, SARI, m, -14); tabla(t, 136, 228, 17, MERCAN, m, 8);
  beyin(t, 164, 206, 17, 14, YESIL, n); beyin(t, 192, 214, 12, 10, PEMBE, m); beyin(t, 200, 191, 11, 8, SARI, m); beyin(t, 154, 187, 9, 7, MOR, n);
  boru(t, 158, 242, [[-9, 17, 3, -0.2], [0, 26, 4, 0], [9, 19, 3, 0.25]], MOR); boru(t, 246, 262, [[-7, 15, 3, -0.2], [2, 22, 4, 0.08], [10, 13, 3, 0.3]], SARI);
  beyin(t, 122, 266, 25, 20, MERCAN, m); beyin(t, 232, 284, 22, 16, TURKUAZ, n);
  { const R = rng(9); k = katman(); dalli(k, 160, 282, -1.7, 9, 2.6, SARI, 2, R); dalli(k, 266, 284, -1.45, 10, 2.6, PEMBE, 2, R); dalli(k, 96, 286, -1.6, 11, 2.8, MOR, 2, R); bas(t, k); }
  sakayik(t, 184, 280, 15, TURKUAZ, rng(3));
  palyaco(t, 158, 256); palyaco(t, 200, 264, true); 
  // Küçük polipler
  for (let i = 0; i < 90; i++) { const x = Math.floor(118 + r() * 130), y = Math.floor(190 + r() * 92), e = t.al(x, y); if (KAYA.includes(e)) { const P = [MERCAN, PEMBE, SARI, TURKUAZ][Math.floor(r() * 4)]; t.px(x, y, P[4]); t.px(x + 1, y, P[3]); t.px(x, y - 1, P[P.length - 1]); } }

  kaplumbaga(t, m);
  for (let i = 0; i < 60; i++) { const x = 400 + Math.floor(r() * 84), y = 160 + Math.floor(r() * 40); if (Math.abs(n(x / 9, y / 5) - 0.5) < 0.05 && y < 186) t.px(x, y, '#fff0b0'); }

  // Sağ alt: alçak bahçe
  for (const [cx, w, h] of [[362, 30, 15], [520, 48, 26], [614, 40, 40], [22, 44, 44]]) { k = katman(); for (let i = -w; i <= w; i++) { const a = h * Math.sqrt(1 - (i / w) ** 2) * (0.75 + 0.5 * n((cx + i) / 7, 4)); const e = Math.round(7 * n((cx + i) / 5, 15)); for (let j = 3 - e; j < a; j++) k.px(cx + i, 290 - j, ton(cx + i, 290 - Math.round(j), 0.2 + (j / h) * 0.45 - i / w * 0.1 + (m((cx + i) / 6, j / 5) - 0.5) * 0.6, KAYA)); } bas(t, k, KAYA[5], KAYA[0]); }
  yelpaze(t, 540, 268, 36, -1.35, MERCAN, m); beyin(t, 506, 276, 17, 15, MOR, n); boru(t, 484, 284, [[-6, 13, 3, -0.2], [2, 19, 3, 0.1]], TURKUAZ); tabla(t, 556, 262, 20, PEMBE, n);
  beyin(t, 352, 284, 13, 11, SARI, m); { const R = rng(14); k = katman(); dalli(k, 374, 280, -1.5, 9, 2.6, MERCAN, 2, R); dalli(k, 526, 282, -1.6, 8, 2.4, SARI, 2, R); dalli(k, 24, 246, -1.6, 14, 3.4, PEMBE, 3, R); dalli(k, 612, 250, -1.6, 14, 3.4, TURKUAZ, 3, R); bas(t, k); }
  beyin(t, 52, 280, 24, 20, TURKUAZ, m); beyin(t, 594, 284, 24, 19, MERCAN, m); yelpaze(t, 4, 262, 44, -1.1, MOR, n);
  sakayik(t, 440, 285, 12, PEMBE, rng(8));
  // Denizyıldızı, kabuklar
  for (const [x, y, P] of [[404, 292, MERCAN], [300, 290, SARI]]) for (let q = 0; q < 5; q++) { const a = -1.57 + q * 1.2566; for (let d = 0; d < 8; d++) t.kutu(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.6, d < 4 ? 2 : 1, d < 4 ? 2 : 1, d % 3 === 1 ? P[P.length - 1] : P[P.length - 3]); }
  // Balıklar
  const M = { s: '#40317c', a: '#9079d8', b: '#6450ad', y: '#ffd166', w: '#ffffff', k: '#1a0d12' }, S2 = { s: '#96642a', a: '#fff0b0', b: '#ffd166', y: '#1a0d12', w: '#ffffff', k: '#1a0d12' };
  balik(t, 262, 216, S2, false, 1); balik(t, 284, 236, S2, false, 1); balik(t, 100, 168, M, false, 1); balik(t, 500, 236, M, true, 1); balik(t, 530, 162, S2, true, 1);
  const K1 = { a: '#2fd6c4', b: '#1fa596', y: '#9ff5e2', k: '#1a0d12' }, K2 = { a: '#ffa38c', b: '#ff7a6b', y: '#ffd3bd', k: '#1a0d12' };
  for (const [x, y, P, a] of [[120, 150, K1, 0], [134, 156, K1, 0], [110, 160, K1, 0], [352, 246, K2, 1], [338, 254, K2, 1], [330, 240, K2, 1], [514, 146, K1, 1], [532, 206, K2, 1], [256, 158, K2, 0], [242, 166, K2, 0]]) balik(t, x, y, P, a);
  // Kabarcıklar
  for (const [x, y] of [[346, 178], [252, 200], [566, 226]]) for (let i = 0; i < 12; i++) { const X = Math.round(x + Math.sin(i * 1.1) * 3), Y = y - i * 8 - Math.floor(r() * 4); if (Y < SY + 7) break; const q = i % 3; if (q) { t.daire(X, Y, q, (a, b) => (Math.hypot(a, b) > q - 0.6 ? '#6fdccb' : null)); t.px(X - 1, Y - 1, '#ffffff'); } else t.px(X, Y, '#9ff5e2'); }
  // Su çizgisi: parlak dudak
  for (let x = 0; x < W; x++) { const y = dalga(x); t.px(x, y - 1, (x * 7) % 23 < 9 ? '#ffd9a0' : '#ea9277'); t.px(x, y, '#e6fbff'); t.px(x, y + 1, '#9ff5e2'); t.px(x, y + 2, '#36b3b1'); if (n(x / 6, 3) > 0.55) t.px(x, y + 3, '#6fdccb'); }

  indir(t, [...SU, ...HAVA, ...MERCAN, ...PEMBE, ...SARI, ...TURKUAZ, ...MOR, ...KAYA, ...YESIL, ...KUM, ...EK], 12);
  return t;
}

module.exports = { sahne, zemin: '#0b1c30', perde: '8, 32, 48', yol: ['#56857a', '#20494f', '#0c2430'] };
