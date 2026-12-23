'use strict';
// Yılbaşı: karlı kasaba meydanı, sokak hizasından yakın plan. Solda süslü dev çam ve hediyeler, ortada kardan adam ile
// sokak feneri, sağda vitrinleri ışıl ışıl oyuncakçı dükkânı; evler arasında ışık zincirleri gerili.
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
const GOK = ['#081513', '#0b1f1d', '#10302d', '#17443f', '#235c52'];
const KAR = ['#142a29', '#254644', '#446f6d', '#7ba3a0', '#bdd6cc', '#fbf6e6'];
const CAM = ['#05120e', '#0a2219', '#113826', '#1c5437', '#33794b', '#63a467'];
const AHSAP = ['#170d0b', '#2b1713', '#48261c', '#6d3d28', '#9c6040', '#cd9160'];
const KIRMIZI = ['#2e0a10', '#5c1218', '#94222a', '#c8433b', '#ee7458', '#ffb090'];
const ALTIN = ['#3c220e', '#74451a', '#b07a2c', '#d8a84a', '#f6d684', '#fff4c8'];
const SIVA = { a: ['#1e1c1a', '#3a332c', '#5e5242', '#8a7a5e', '#b8a47c', '#e0cc9c'], b: ['#1c0e10', '#3a1a1a', '#5e2a26', '#863e34', '#b0604a', '#d68a68'], c: ['#0a1b1a', '#143330', '#204e48', '#336c62', '#549083', '#84b8a4'] };
const ISIKLI = ['#a8602c', '#e09a44', '#ffc868', '#ffe6a0'];
const TABAN = 276, AMPUL = ['#ff5a48', '#ffd35a', '#5ad0a0', '#fff4c8', '#ff9a40'];

// Kar örtüsü: üstü pürüzlü, altı sarkan
function kar1(t, x0, x1, yf, kalin) { for (let x = x0; x <= x1; x++) { const y = Math.round(yf(x)), k = kalin * (0.6 + gur(x / 5, y / 40) * 0.8); for (let j = 0; j <= k; j++) t.px(x, y - Math.round(k * 0.5) + j, ton(KAR, 0.98 - (j / k) * 0.42, x, y + j)); if (karma(x, y) > 0.8) t.px(x, y + Math.round(k * 0.5) + 1, KAR[3]); } }
function cam(t, x, y, w, h, yanik, r) { // çerçeveli pencere + kepenk
  t.kutu(x - 1, y - 1, w + 2, h + 2, AHSAP[1]);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + i, y + j, yanik ? ton(ISIKLI, 0.95 - Math.hypot((i - w / 2) / w, (j - h * 0.6) / h) * 1.1, x + i, y + j) : ton(GOK, 0.75 - (i + j) / (w + h) * 0.5, x + i, y + j));
  if (yanik && r() < 0.6) { t.kutu(x, y, 2, h - 1, '#c8433b'); t.kutu(x + w - 2, y, 2, h - 1, '#94222a'); }
  t.kutu(x + (w >> 1), y, 1, h, AHSAP[3]); t.kutu(x, y + (h >> 1), w, 1, AHSAP[3]);
  t.kutu(x - 2, y + h + 1, w + 4, 1, KAR[4]); t.kutu(x - 1, y + h, w + 2, 1, KAR[5]);
}
// Sivri alınlıklı ev; ahşap hatıllı, çatısı karlı
function ev(t, x, w, h, ch, p, r, koyu) {
  const y = TABAN - 14 - h, m = x + w / 2, q = koyu ? 0.2 : 0;
  for (let j = -ch; j < h; j++) { const g = j < 0 ? (w / 2) * (1 + j / ch) : w / 2; for (let i = -Math.round(g); i < g; i++) t.px(m + i, y + j, ton(p, 0.5 - q + (bulanik((m + i) / 4, j / 4) - 0.5) * 0.22 + (j / h) * 0.12 - (i / w) * 0.12 - (g - Math.abs(i) < 4 && j < 0 ? 0.2 : 0), m + i, y + j)); }
  const A = koyu ? AHSAP[1] : AHSAP[2];
  for (const j of [0, Math.round(h / 2)]) { t.kutu(x, y + j, w, 2, A); t.kutu(x, y + j, w, 1, koyu ? AHSAP[2] : AHSAP[3]); }
  for (const i of [0, w * 0.33, w * 0.66, w - 2]) t.kutu(x + i, y, 2, h, A); t.kutu(m - 1, y - ch + 5, 2, ch - 5, A);
  t.cizgi(x + 2, y + h / 2, x + w * 0.33, y + 2, A); t.cizgi(x + w - 3, y + h / 2, x + w * 0.66, y + 2, A); t.cizgi(m, y - ch * 0.35, m - w * 0.28, y, A); t.cizgi(m, y - ch * 0.35, m + w * 0.28, y, A);
  for (let j = 7; j < h - 12; j += Math.round(h / 2)) for (const i of [0.1, 0.42, 0.74]) cam(t, Math.round(x + w * i) + 1, y + j, Math.round(w * 0.17), 12, r() < 0.7, r);
  cam(t, Math.round(m) - 4, y - Math.round(ch * 0.34) + 1, 8, 10, r() < 0.8, r);
  const by = y - Math.round(ch * 0.6); t.kutu(x + w * 0.72, by - 8, 7, 20, SIVA.b[2]); for (let j = 0; j < 20; j += 3) t.kutu(x + w * 0.72, by - 8 + j, 7, 1, SIVA.b[1]); kar1(t, Math.round(x + w * 0.72) - 1, Math.round(x + w * 0.72) + 7, () => by - 9, 4);
  for (let k = 0; k < 40; k++) { const X = x + w * 0.72 + 3 + sin(k / 6) * 2 + k * 0.35, Y = by - 14 - k, g = 1 + k / 14; for (let i = -g; i <= g; i++) if (karma(X + i | 0, Y | 0) < 0.6 - k / 80) { const c = t.al(Math.round(X + i), Math.round(Y)); if (c) t.px(X + i, Y, kar(c, '#7ba3a0', 0.35)); } }
  kar1(t, Math.round(x - 5), Math.round(x + w + 5), (X) => y + 2 - ch * (1 - Math.abs(X - m) / (w / 2 + 1)), 7);
}
function cam_agaci(t, x, taban, h, g) { // arka planın küçük çamları
  for (let j = 0; j < h; j++) { const u = j / h, k = (u * 5) % 1, q = g * (u * 0.75 + k * 0.3); for (let i = -Math.round(q); i <= q; i++) t.px(x + i, taban - h + j, k > 0.1 && k < 0.42 && gur((x + i) / 2, j / 2) > 0.42 ? ton(KAR, 0.42 - k * 0.3, x + i, j) : ton(CAM, 0.36 - (i / g) * 0.12 - k * 0.12, x + i, j)); }
}
// Büyük çam: alttan üste bindirilen yüzlerce dal; uçları karlı
function devCam(t, cx, ust, taban, g, r) {
  t.kutu(cx - 7, taban - 14, 15, 18, AHSAP[2]); t.kutu(cx - 7, taban - 14, 4, 18, AHSAP[3]); t.kutu(cx + 4, taban - 14, 4, 18, AHSAP[1]);
  const yari = (u) => g * (0.05 + u ** 0.92 * 0.95) * (0.86 + 0.16 * ((u * 7.2) % 1));
  for (let y = taban - 12; y > ust; y--) { const q = yari((y - ust) / (taban - 12 - ust)) * 0.8; for (let i = -Math.round(q); i <= q; i++) t.px(cx + i, y, CAM[0]); }
  for (let y = taban - 9; y > ust + 3; y -= 4.2) {
    const u = (y - ust) / (taban - 12 - ust), q = yari(u), n = Math.max(2, Math.round(q / 3.6)), l = []; for (let k = 0; k <= n; k++) l.push((k / n) * 2 - 1);
    l.sort((a, b) => Math.abs(b) - Math.abs(a));
    for (const s0 of l) {
      const s = sinir(s0 + (r() - 0.5) * 0.22, -1, 1), L = 6 + 8 * u + r() * 4, bx = cx + s * (q - Math.abs(s) * L * 0.55), by = y - 7 + (r() - 0.5) * 3, dx = s * 0.95, dy = 0.75 - Math.abs(s) * 0.4, isik = 0.42 - s * 0.16 + (r() - 0.5) * 0.18, karli = r() < 0.4;
      for (let k = 0; k <= L; k += 0.7) {
        const e = k / L, X = bx + dx * k, Y = by + dy * k + e * e * 2 - (e > 0.8 ? 1 : 0), w = (1 - e) * (2.6 + u * 2) + 0.8;
        for (let i = -w; i <= w; i += 0.8) { const nx = -dy * i + dx * Math.abs(i) * 0.7, ny = dx * i * 0.4 + Math.abs(i) * 0.75, v = isik + e * 0.3 - Math.abs(i) / w * 0.24 + (karma(X + nx | 0, Y + ny | 0) - 0.5) * 0.28; t.px(X + nx, Y + ny, ton(CAM, v, Math.round(X + nx), Math.round(Y + ny))); }
        if (karli && e > 0.3) { t.px(X, Y - 1, KAR[4]); t.px(X + 1, Y - 1, e > 0.6 ? KAR[5] : KAR[3]); if (e > 0.5) t.px(X, Y, KAR[3]); }
      }
    }
  }
  // altın çelenk şeritleri, ampuller ve toplar
  for (let k = 0; k < 6; k++) { const u = 0.17 + k * 0.145, y = ust + u * (taban - 12 - ust), q = yari(u) * 0.86; for (let i = -Math.round(q); i <= q; i++) { const e = i / q, Y = Math.round(y - 4 + (1 - e * e) * 8 + e * 3); t.px(cx + i, Y, ALTIN[(i + 90) % 3 ? 3 : 5]); t.px(cx + i, Y + 1, ALTIN[(i + 90) % 3 === 1 ? 4 : 1]); } }
  const am = [];
  for (let k = 0; k < 130; k++) { const u = 0.06 + Math.sqrt(r()) * 0.92, e = r() * 2 - 1, X = Math.round(cx + e * yari(u) * 0.9), Y = Math.round(ust + u * (taban - 14 - ust)), c = AMPUL[k % 5]; am.push([X, Y, c]); }
  for (let k = 0; k < 40; k++) { const u = 0.14 + (k / 40) * 0.84, e = sin(k * 2.4) * 0.84, X = Math.round(cx + e * yari(u)), Y = Math.round(ust + u * (taban - 14 - ust)) + 2, p = [KIRMIZI, ALTIN, ['#0f2e2c', '#1c5450', '#2f8a7c', '#5cc0a8', '#a8ecd0', '#f0fff4']][k % 3], R = u < 0.4 ? 2 : 3; t.px(X, Y - R - 1, ALTIN[4]); t.daire(X, Y, R, (i, j) => ton(p, 0.62 - (i + j) / (R * 5) - (Math.hypot(i, j) > R - 0.4 ? 0.12 : 0), X + i, Y + j)); t.px(X - 1, Y - 1, '#fffdf0'); }
  for (const [X, Y, c] of am) { isit(t, X, Y, 6, 6, c, 0.62); t.px(X, Y, '#fffdf0'); t.px(X + 1, Y, c); t.px(X, Y + 1, c); t.px(X - 1, Y, c); t.px(X, Y - 1, c); }
  // yıldız
  for (let j = -11; j <= 11; j++) for (let i = -11; i <= 11; i++) { const a = Math.atan2(i, -j), d = Math.hypot(i, j), m = ((a / 6.2832 * 5 + 10.5) % 1) - 0.5, lim = 4.3 + (Math.abs(m) < 0.5 ? (1 - Math.abs(m) * 2) ** 1.25 * 6.6 : 0); if (d < lim) t.px(cx + i, ust - 3 + j, ton(ALTIN, m > 0 ? 0.62 : 0.95, i + 20, j + 20)); }
  isit(t, cx, ust - 3, 34, 30, '#ffe08a', 0.6);
}
function hediye(t, x, y, w, h, p, k) { // y: taban
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + i, y - h + j, ton(p, 0.66 - (i / w) * 0.34 - (j / h) * 0.12 + (k[6] && (i + j) % 6 < 2 ? 0.16 : 0), x + i, y + j));
  t.kutu(x - 1, y - h, w + 2, 3, p[4]); t.kutu(x - 1, y - h + 3, w + 2, 1, p[1]); const m = x + (w >> 1); t.kutu(m - 1, y - h, 3, h, k[3]); t.kutu(m - 1, y - h, 1, h, k[4]); t.kutu(x, y - (h >> 1), w, 2, k[3]);
  t.sprite(m - 5, y - h - 5, ['.kk...kk.', 'kKKk.kKKk', 'kKKKkKKKk', '.kkKkKkk.', '...kkk...'].map((s) => '.' + s), { k: k[3], K: k[4] });
}
// ---- Oyuncakçı ----
function dukkan(t, x, r) {
  const w = 176, y1 = TABAN, m = x + w / 2, kat = 196, sac = 146;
  const p = SIVA.b;
  // üst kat ve alınlık
  for (let y = 92; y < kat; y++) { const g = y < sac ? (w / 2 - 6) * (y - 78) / (sac - 78) : w / 2 - 6; for (let i = -Math.round(g); i <= g; i++) { const X = m + i, s = (y / 4 | 0), jx = (X + (s % 2) * 4) % 8; t.px(X, y, ton(p, 0.44 + (karma((X + (s % 2) * 4) >> 3, s) - 0.5) * 0.18 - (jx < 1 || y % 4 === 0 ? 0.17 : 0) - (i / w) * 0.16 - (y < sac && g - Math.abs(i) < 7 ? 0.2 : 0), X, y)); } }
  // hatıllar
  const hat = (a, b, c, d, n = 3) => { for (let q = 0; q < n; q++) t.cizgi(a, b + q, c, d + q, q === 0 ? AHSAP[4] : AHSAP[2]); };
  hat(x + 6, sac, x + w - 6, sac, 4); t.kutu(m - 2, 94, 4, 18, AHSAP[2]);
  for (const i of [6, 60, 113, 167]) { t.kutu(x + i, sac, 4, kat - sac, AHSAP[2]); t.kutu(x + i, sac, 1, kat - sac, AHSAP[4]); }
  // üst pencereler: iki geniş + çatı yuvarlağı
  for (const i of [16, 122]) { cam3(t, x + i, 158, 38, 28); t.kutu(x + i - 3, 189, 44, 4, AHSAP[2]); kar1(t, x + i - 4, x + i + 41, () => 188, 4); for (let k = 0; k < 8; k++) { t.daire(x + i + 2 + k * 5, 187, 2, (a, b) => ton(CAM, 0.6 - (a + b) / 8, a + 9, b + 9)); if (k % 2) t.px(x + i + 2 + k * 5, 187, '#ff5a48'); } }
  // orta: saat yerine ışıklı gül pencere ve balkon çelengi
  t.daire(m, 124, 15, (i, j) => { const d = Math.hypot(i, j); return d > 12.6 ? ton(AHSAP, 0.8 - (i + j) / 40, i + 20, j + 20) : Math.abs(i) < 1 || Math.abs(j) < 1 || Math.abs(d - 7) < 0.6 ? AHSAP[1] : ton(ISIKLI, 0.95 - d / 16, i + 20, j + 20); });
  for (let a = 0; a < 26; a++) { const u = a / 26 * 6.283, X = Math.round(m + Math.cos(u) * 17), Y = Math.round(172 + sin(u) * 13); t.daire(X, Y, 3, (i, j) => (Math.hypot(i, j) > 2.6 ? null : ton(CAM, 0.62 - (i + j) / 9 + (karma(X + i, Y + j) - 0.5) * 0.4, i + 9, j + 9))); } for (let a = 0; a < 9; a++) { const u = a / 9 * 6.283 + 0.3; t.kutu(m + Math.cos(u) * 17, 172 + sin(u) * 13, 2, 2, a % 2 ? '#ff5a48' : '#ffd35a'); }
  t.sprite(m - 8, 182, ['.rrr.....rrr.', 'rRRRr...rRRRr', 'rRRRRrrrRRRRr', 'rRRrrRRRrrRRr', '.rr.rRRRr.rr.', '...rRr.rRr...', '..rRr...rRr..', '..rr.....rr..'].map((s) => '..' + s), { r: '#94222a', R: '#ee5a48' });
  t.sprite(m - 7, 163, ['......hh......', '.....hhhh.....', '...m.hhheh....', '..mm.hhhhhh...', '.mmhhhhh.hh...', '.hhhhhhh......', 'thhhhhhh......', 't.hhhhhh......', '..h.h..hh.....', '.bbbbbbbbbbb..', 'b...........b.'], { h: '#f6d684', m: '#c8433b', e: '#2b1713', t: '#c8433b', b: '#c8433b' });
  // zemin kat gövdesi
  t.kutu(x, kat, w, y1 - kat, '#143330'); for (let i = 0; i < w; i++) for (let y = kat; y < y1; y++) t.px(x + i, y, ton(SIVA.c, 0.34 + (gur((x + i) / 2, y / 14) - 0.5) * 0.2 - i / w * 0.1, x + i, y));
  vitrin(t, x + 7, 212, 60, 46, 0, r); vitrin(t, x + 109, 212, 60, 46, 1, r);
  for (const i of [5, 107]) { t.kutu(x + i, 260, 64, 16, SIVA.c[1]); for (let k = 0; k < 3; k++) { t.kutu(x + i + 3 + k * 20, 263, 17, 10, SIVA.c[2]); t.kutu(x + i + 3 + k * 20, 263, 17, 1, SIVA.c[4]); t.kutu(x + i + 3 + k * 20, 263, 1, 10, SIVA.c[3]); } t.kutu(x + i - 1, 258, 66, 2, SIVA.c[4]); kar1(t, x + i, x + i + 63, () => 258, 3); }
  // kapı
  t.kutu(x + 72, 208, 32, 68, AHSAP[1]); t.kutu(x + 74, 211, 28, 65, '#94222a'); t.kutu(x + 74, 211, 1, 65, '#ee7458'); for (let j = 0; j < 34; j++) for (let i = 0; i < 20; i++) t.px(x + 78 + i, 216 + j, ton(ISIKLI, 0.95 - Math.hypot((i - 10) / 20, (j - 14) / 40), x + i, j)); t.kutu(x + 88, 216, 1, 34, '#5c1218'); t.kutu(x + 78, 232, 20, 1, '#5c1218'); t.kutu(x + 78, 254, 20, 18, '#5c1218'); t.kutu(x + 79, 255, 18, 16, '#7a1a20'); t.kutu(x + 98, 252, 2, 5, '#ffe6a0');
  for (let a = 0; a < 18; a++) { const u = a / 18 * 6.283; t.daire(x + 88 + Math.cos(u) * 6.5 | 0, 228 + sin(u) * 6.5 | 0, 2, (i, j) => (Math.abs(i) + Math.abs(j) > 2 ? null : ton(CAM, 0.6 - (i + j) / 6 + (karma(a + i, j) - 0.5) * 0.4, i + 9, j + 9))); if (a % 3 === 0) t.px(x + 88 + Math.cos(u) * 6.5, 228 + sin(u) * 6.5, '#ff5a48'); } t.kutu(x + 86, 234, 5, 2, '#ee5a48');
  // çizgili tente, karlı
  for (let i = -5; i < w + 5; i++) for (let j = 0; j < 16; j++) { const b = Math.floor((i + 5) / 9), sar = j > 11 ? Math.abs(((i + 5) % 9) - 4) : 0; if (j > 11 && j - 11 > 4.6 - sar * sar * 0.28) continue; const c = b % 2 ? KIRMIZI : ['#4a3c30', '#7a6650', '#ac9474', '#d8c49c', '#f4e6c4', '#fffbe8']; t.px(x + i, kat + j - 2, ton(c, 0.4 + (j / 16) * 0.28 + (j > 11 ? -0.1 : 0) + (((i + 5) % 9) < 1 ? -0.15 : 0), x + i, kat + j)); }
  kar1(t, x - 6, x + w + 5, () => kat - 2, 8);
  // dik çatı karı ve saçak
  for (const s of [-1, 1]) for (let i = 0; i <= 96; i++) { const X = Math.round(m + s * i), Y = Math.round(80 + i * (sac - 74) / 92), k = 9 + gur(i / 7, s * 9 + 20) * 4; for (let j = -k; j < 5; j++) t.px(X, Y + j, j < 0 ? ton(KAR, 0.96 - ((j + k) / k) * 0.5 - (s > 0 ? 0.1 : 0), X, Y + j) : j < 1 ? KAR[2] : AHSAP[j < 3 ? 3 : 1]); if (i % 7 === 3) { const L = 3 + karma(i, s) * 7; for (let j = 0; j < L; j++) t.px(X, Y + 5 + j, j > L - 3 ? '#fbf6e6' : '#bdd6cc'); } }
  // baca
  t.kutu(x + 128, 76, 18, 34, p[2]); for (let j = 0; j < 34; j++) for (let i = 0; i < 18; i++) if (76 + j < 80 + (x + 128 + i - m) * (sac - 74) / 92 - 8) t.px(x + 128 + i, 76 + j, ton(p, 0.5 - i / 40 - (j % 4 === 0 || (i + (j / 4 | 0) % 2 * 4) % 8 === 0 ? 0.2 : 0), x + i, j)); else if (76 + j < 96 + (x + 128 + i - m) * 0.7) t.px(x + 128 + i, 76 + j, ton(KAR, 0.6, x + i, j)); kar1(t, x + 126, x + 147, () => 75, 7);
  // saçak ampulleri
  for (const s of [-1, 1]) for (let i = 4; i < 92; i += 8) { const X = Math.round(m + s * i), Y = Math.round(80 + i * (sac - 74) / 92) + 7; ampul(t, X, Y, AMPUL[(i / 8 | 0) % 5]); }
}
function ampul(t, x, y, c) { isit(t, x, y + 1, 7, 7, c, 0.6); t.px(x, y - 1, '#0a2219'); t.kutu(x, y, 2, 3, c); t.px(x, y, '#fffdf0'); t.px(x, y + 3, c); }
function cam3(t, x, y, w, h) { t.kutu(x - 2, y - 2, w + 4, h + 4, AHSAP[2]); t.kutu(x - 2, y - 2, w + 4, 1, AHSAP[4]); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + i, y + j, ton(ISIKLI, 0.98 - Math.hypot((i - w / 2) / w, (j - h * 0.55) / h) * 1.05, x + i, y + j)); for (let j = 0; j < h; j++) { const g = Math.round(8 - 5 * sin((j / h) * 2)); for (let i = 0; i < g; i++) { const c = i % 3 === 1 ? '#94222a' : '#c8433b'; t.px(x + i, y + j, c); t.px(x + w - 1 - i, y + j, c); } } for (const i of [w / 3, w * 2 / 3]) t.kutu(x + i, y, 1, h, AHSAP[2]); t.kutu(x, y + 9, w, 1, AHSAP[2]); }
function vitrin(t, x, y, w, h, no, r) {
  t.kutu(x - 3, y - 3, w + 6, h + 5, SIVA.c[1]); t.kutu(x - 2, y - 2, w + 4, h + 3, SIVA.c[4]); t.kutu(x - 1, y - 1, w + 2, h + 2, SIVA.c[0]);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + i, y + j, ton(['#7a3c22', '#b46a30', '#e8a24a', '#ffcf74', '#ffe9a8'], 0.98 - Math.hypot((i - w / 2) / w, (j - 8) / h) * 0.95, x + i, y + j));
  t.kutu(x, y + 24, w, 2, AHSAP[3]); t.kutu(x, y + 24, w, 1, AHSAP[5]); t.kutu(x, y + h - 3, w, 3, AHSAP[2]); t.kutu(x, y + h - 3, w, 1, AHSAP[5]);
  const R = '#c02c30', G = '#1f6a50', S = '#ffe08a', K = '#2b1713', B = '#fbf6e6', T = '#a05a34', D = '#6d3a22';
  if (!no) {
    // fındıkkıran, davul, tren, toplar
    t.sprite(x + 4, y + 23, ['..kkk..', '..kkk..', '.sssss.', '..ttt..', '..tkt..', '..bbb..', '.srrrs.', 'rrrsrrr', 'r.rsr.r', 'r.rrr.r', 't.sss.t', '..kkk..', '..k.k..', '..k.k..', '..k.k..', '.kk.kk.'].slice(0), { k: K, s: S, t: '#f0b890', b: B, r: R });
    t.sprite(x + 15, y + 31, ['SSSSSSSSSSS', 'RSRRRSRRRSR', 'RRSRSRSRSRR', 'RRRSRRRSRRR', 'RRSRSRSRSRR', 'RSRRRSRRRSR', 'SSSSSSSSSSS', '.RRRRRRRRR.', '...........'].slice(0, 8).concat(['..kkkkkkk..', '..k.....k..', '..k.....k..', '..k.....k..']), { S, R, k: D });
    t.sprite(x + 29, y + 30, ['..ww..............', '.ww...............', '..................', '..k......gggggg...', '..k.s....g.gg.g...', '.RRRRRRR.g.gg.g...', 'RRRRRRRRRgggggg...', 'RRRRRRRRRgggggg.rr', '.SkkSkkSkSkkSkk.rr', '.kSSkSSk.kSSkSSk..', '..kk.kk...kk.kk...'], { w: B, k: K, s: S, R, g: G, r: R, S }); t.kutu(x + 29, y + 41, 28, 1, K); for (let i = 0; i < 28; i += 3) t.px(x + 29 + i, y + 42, D);
    t.sprite(x + 5, y + 10, ['.kk....kk.', '.TT.TT.TT.', '..TTTTTT..', '..TkTTkT..', '..TTbbTT..', '..TbkkbT..', '...TbbT...', '.RRRRRRRR.', 'TTTTTTTTTT', 'TT.TTTT.TT', '...TTTT...', '..TTTTTT..', '..TTTTTT..', '..DD..DD..'], { k: K, T, b: '#e8b888', R, D });
    t.sprite(x + 22, y + 12, ['....r....', '...rrr...', '..rsrsr..', '.rrrrrrr.', '.bbbbbbb.', '.bGbbbGb.', '.bbbRbbb.', '.bGbRbGb.', '.bbbRbbb.', '.bbbRbbb.', 'GGGGGGGGG', 'G.......G'], { r: R, s: S, b: B, G, R: D });
    t.daire(x + 42, y + 18, 5, (i, j) => ((Math.atan2(j, i) * 3 / 3.1416 + 9 | 0) % 2 ? R : B)); t.px(x + 40, y + 16, '#fffdf0'); t.daire(x + 53, y + 20, 3, (i, j) => (j > 0 ? G : S));
  } else {
    // zencefilli ev, sallanan at, kar küresi, bloklar, uçak
    t.sprite(x + 3, y + 26, ['........bb........', '.......bTTb.......', '......bTTTTb......', '.....bTTRTTTb.....', '....bTTTTTTTTb....', '...bTTRTTTTGTTb...', '..bbbbbbbbbbbbbb..', '...TTTTTTTTTTTT...', '...TssTTbbTTssT...', '...TssTbDDbTssT...', '...TTTTbDDbTTTT...', '...TRTTbDDbTTGT...', '...TTTTbDDbTTTT...', '.bbbbbbbbbbbbbbbb.'].concat(), { b: B, T, R, G, s: S, D });
    t.sprite(x + 25, y + 28, ['..........ww...', '........mwwww..', '.......mmwwkww.', '......mmwwwwww.', 'r....rrrwww.ww.', 'rwwwwrrrwww....', 'rwwwwwwwwww....', 'r.wwwwwwww.....', '..ww....ww.....', '..w......w.....', 'R.w......w..R..', '.RRwwwwwwwRR...', '...RRRRRRR.....'].concat(), { w: B, m: R, k: K, r: R, R });
    t.daire(x + 50, y + 34, 6, (i, j) => (j > 2 ? B : Math.hypot(i, j) > 5.2 ? '#bdd6cc' : (i * 3 + j * 5) % 7 === 0 ? B : '#2f8a7c')); t.kutu(x + 49, y + 31, 2, 6, G); t.px(x + 49, y + 30, S); t.kutu(x + 46, y + 40, 9, 3, R);
    for (const [i, j, c] of [[4, 18, R], [10, 18, G], [7, 12, S]]) { t.kutu(x + i, y + j, 6, 6, c); t.kutu(x + i, y + j, 6, 1, B); t.kutu(x + i + 2, y + j + 2, 2, 2, B); }
    t.sprite(x + 20, y + 11, ['...pp.pp...', '...pPpPp...', '....ppp....', '...bpkpb...', '...ppbpp...', '..ppppppp..', '..pprrrpp..', '..pppppppp.', '...pp.pp...', '..ppp.ppp..'].map((s) => s), { p: '#d8c49c', P: '#e88a80', k: K, b: B, r: R }); t.kutu(x + 20, y + 21, 12, 3, G);
    t.cizgi(x + 44, y, x + 44, y + 6, D); t.sprite(x + 35, y + 6, ['.......RRRRRRRR..', '..R......D..D....', '..RR.....D..D...k', 'RRRRRRRRRRRRRRR.k', '.RRRSRRRRRRkRRRRk', '..RRRRRRRRRRRRR.k', '.......RRRRRRRR..', '........k....k...', '........k....k...'], { R, D, S, k: K });
  }
  for (const i of [0.33, 0.66]) t.kutu(x + Math.round(w * i) - (no ? 0 : 0), y, 1, 9, SIVA.c[1]); t.kutu(x, y + 9, w, 1, SIVA.c[1]);
  for (const [a, b] of [[0, 1], [w - 1, -1]]) for (let k = 0; k < 9; k++) for (let q = 0; q < 9 - k; q++) if (karma(k + a, q) > 0.35 || q + k < 6) t.px(x + a + b * k, y + h - 4 - q, q + k > 6 ? KAR[4] : KAR[5]);
}
function kardanAdam(t, x, y) {
  const top = (cy, R) => t.daire(x, cy, R, (i, j) => ton(KAR, 0.86 + (i / R) * 0.2 - (j / R) * 0.28 - Math.hypot(i, j) / R * 0.14, x + i, cy + j));
  t.cizgi(x - 11, y - 27, x - 24, y - 37, AHSAP[4]); t.cizgi(x - 20, y - 34, x - 23, y - 29, AHSAP[4]); t.cizgi(x + 11, y - 27, x + 23, y - 33, AHSAP[5]); t.cizgi(x + 19, y - 31, x + 22, y - 38, AHSAP[5]);
  top(y - 11, 15); top(y - 30, 11); top(y - 46, 8);
  for (const [i, j] of [[-3, -48], [3, -48]]) t.kutu(x + i, y + j, 2, 2, '#170d0b'); t.kutu(x + 1, y - 46, 6, 2, '#ff8a3c'); t.kutu(x + 6, y - 45, 2, 1, '#d8602c'); for (const [i, j] of [[-4, -43], [-2, -42], [0, -41], [2, -42], [4, -43]]) t.px(x + i, y + j, '#170d0b');
  for (const j of [-32, -27, -14]) t.kutu(x, y + j, 2, 2, '#170d0b');
  for (let i = -9; i <= 9; i++) for (let j = 0; j < 5; j++) t.px(x + i, y - 39 + j + Math.round(Math.sqrt(1 - (i / 10) ** 2) * 2) - 1, (i + 20) % 6 < 3 ? ton(KIRMIZI, 0.68 - j * 0.07, x + i, j) : '#f4e6c4'); for (let j = 0; j < 15; j++) t.kutu(x + 5 + (j > 8 ? 1 : 0), y - 35 + j, 5, 1, j % 6 < 3 ? '#c8433b' : '#f4e6c4'); for (let k = 0; k < 5; k += 2) t.kutu(x + 6 + k, y - 20, 1, 2, '#c8433b');
  // Noel şapkası
  for (let j = 0; j < 15; j++) { const g = 8 * (1 - j / 15), k = Math.round((j / 15) ** 2 * -8); for (let i = -Math.round(g); i <= g; i++) t.px(x + i + k, y - 54 - j, ton(KIRMIZI, 0.62 + (i / 9) * 0.25, x + i, j)); } t.kutu(x - 9, y - 55, 19, 4, '#f4e6c4'); t.kutu(x - 9, y - 52, 19, 1, '#ac9474'); t.daire(x - 10, y - 68, 2, (i, j) => (i + j > 1 ? '#ac9474' : '#fffbe8'));
}
function fener(t, x, y) {
  for (let j = 0; j < 98; j++) { const g = j < 10 ? 4 - (j >> 2) : 1; for (let i = -g; i <= g; i++) t.px(x + i, y - j, i < 0 ? '#1c5450' : i === g ? '#0a1b1a' : '#143330'); } for (const j of [12, 60, 92]) { t.kutu(x - 3, y - j, 7, 2, '#204e48'); t.kutu(x - 3, y - j, 7, 1, '#549083'); }
  t.kutu(x - 11, y - 88, 23, 1, '#204e48'); for (let j = 0; j < 17; j++) { const g = 5 + Math.round(j * -0.12 + 2); for (let i = -g; i <= g; i++) t.px(x + i, y - 100 - 16 + j + 1, Math.abs(i) === g || i === 0 ? '#143330' : ton(ISIKLI, 1 - Math.hypot(i / 8, (j - 9) / 14), x + i, j)); } for (let j = 0; j < 6; j++) { const g = 10 - (5 - j) * 1.7; for (let i = -Math.round(g); i <= g; i++) t.px(x + i, y - 121 + j, '#204e48'); } kar1(t, x - 9, x + 9, (X) => y - 121 + Math.abs(X - x) * 0.55, 5); t.kutu(x, y - 126, 1, 4, '#549083');
  for (const s of [-1, 1]) { for (let j = 0; j < 9; j++) t.kutu(x + s * 5 - 1 + s * (j >> 2), y - 86 + j, 3, 1, ton(CAM, 0.7 - j / 14, x, j)); } t.kutu(x - 2, y - 88, 5, 3, '#ee5a48'); t.px(x - 3, y - 85, '#c8433b'); t.px(x + 3, y - 85, '#c8433b');
}
function zincir(t, x0, y0, x1, y1, s, k0) { const n = Math.abs(x1 - x0); for (let i = 0; i <= n; i++) { const u = i / n, X = x0 + i, Y = Math.round(y0 + (y1 - y0) * u + s * 4 * u * (1 - u)); t.px(X, Y, '#05120e'); if (i % 11 === 5) ampul(t, X, Y + 2, AMPUL[(i / 11 + k0 | 0) % 5]); } }

function sahne() {
  const t = new Tuval(W, H), r = rng(2027);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(GOK, (y / 230) ** 1.3 * 0.9 + (bulanik(x / 60, y / 14) - 0.5) * 0.2, x, y));
  // kar bulutları arasından yıldızlar, ormanlı tepe
  for (let k = 0; k < 90; k++) t.px(r() * W, r() * 150, k % 4 ? '#446f6d' : '#fbf6e6');
  for (let x = 0; x < W; x++) { const y0 = Math.round(sirt([[0, 128], [120, 150], [260, 118], [340, 140], [460, 122], [640, 146]], x)); for (let y = y0; y < TABAN; y++) t.px(x, y, ton(KAR, 0.32 - (y - y0) / 260 + (bulanik(x / 9, y / 5) - 0.5) * 0.18, x, y)); }
  const ag = []; for (let k = 0; k < 110; k++) { const x = r() * W; ag.push([x, sirt([[0, 128], [120, 150], [260, 118], [340, 140], [460, 122], [640, 146]], x) + r() * 60]); } ag.sort((a, b) => a[1] - b[1]); for (const [x, y] of ag) cam_agaci(t, Math.round(x), Math.round(y) + 8, 16 + (y - 110) / 5 | 0, 6 + (y - 110) / 26);
  // arka sıra evler
  ev(t, 8, 60, 82, 50, SIVA.c, r, 1); ev(t, 122, 50, 74, 42, SIVA.a, r, 1); ev(t, 226, 46, 84, 44, SIVA.b, r, 1); ev(t, 312, 48, 68, 44, SIVA.c, r, 1);
  ev(t, 66, 62, 66, 48, SIVA.b, r, 0); ev(t, 268, 52, 62, 46, SIVA.a, r, 0); ev(t, 528, 54, 78, 46, SIVA.a, r, 0); ev(t, 578, 66, 92, 56, SIVA.c, r, 0); ev(t, -26, 48, 70, 44, SIVA.a, r, 0);
  // meydan zemini: ezilmiş kar; öne doğru koyulaşır
  for (let y = 258; y < H; y++) for (let x = 0; x < W; x++) { const d = y - 258, k = bulanik(x / 24, y / 4), v = (d < 30 ? 0.68 - d / 190 : 0.52 - (d - 30) / 95) + (k - 0.5) * 0.24; t.px(x, y, d < 3 && k < 0.5 ? KAR[4] : ton([GOK[0], GOK[1], ...KAR], Math.max(v, 0.1 + (k - 0.5) * 0.12), x, y)); }
  zincir(t, 0, 120, 178, 108, 9, 0); zincir(t, 216, 108, 352, 146, 10, 2); zincir(t, 534, 146, 640, 110, 8, 1);
  dukkan(t, 356, r);
  fener(t, 338, 280); isit(t, 338, 172, 58, 58, '#ffd070', 0.55);
  devCam(t, 197, 98, 278, 66, r);
  hediye(t, 134, 284, 24, 18, KIRMIZI, ALTIN); hediye(t, 160, 287, 17, 23, SIVA.c, [...KIRMIZI, 1]); hediye(t, 212, 288, 26, 16, ALTIN, KIRMIZI); hediye(t, 240, 284, 15, 20, KIRMIZI, SIVA.a); hediye(t, 180, 289, 22, 12, SIVA.a, KIRMIZI);
  for (let i = -24; i <= 24; i++) for (let j = -3; j <= 3; j++) if ((i / 24) ** 2 + (j / 3.5) ** 2 < 1) t.px(289 + i, 284 + j, KAR[1]);
  kardanAdam(t, 293, 284);
  // kızak
  for (const j of [0, 7]) { t.cizgi(498, 283 + j * 0.6, 538, 283 + j * 0.6, '#cd9160'); t.cizgi(538, 283 + j * 0.6, 544, 277 + j * 0.6, '#cd9160'); } t.kutu(502, 276, 34, 3, '#c8433b'); t.kutu(502, 276, 34, 1, '#ff9a80'); t.kutu(502, 279, 34, 1, '#5c1218'); for (const i of [505, 530]) t.kutu(i, 279, 2, 5, '#6d3d28'); hediye(t, 509, 276, 19, 13, KIRMIZI, ALTIN);
  // zemine düşen ışıklar
  isit(t, 393, 286, 48, 15, '#ffd890', 0.9); isit(t, 495, 286, 48, 15, '#ffd890', 0.9); isit(t, 444, 290, 24, 20, '#ffd890', 0.9); isit(t, 338, 284, 44, 11, '#ffe0a0', 0.8); isit(t, 197, 288, 88, 14, '#ffd890', 0.6);
  isit(t, 444, 232, 116, 52, '#ffb850', 0.22);
  // ayak izleri
  for (let k = 0; k < 22; k++) { const x = 444 - k * 9 + sin(k) * 2, y = 292 + k * 1.7 + (k % 2) * 3; t.kutu(x, y, 3, 1, KAR[0]); t.kutu(x, y + 1, 3, 1, KAR[2]); }
  // kar taneleri: iki derinlik
  for (let k = 0; k < 420; k++) { const x = Math.floor(r() * W), y = Math.floor(r() * 330); t.px(x, y, k % 3 ? '#bdd6cc' : '#fbf6e6'); if (k % 9 === 0) { t.kutu(x, y, 2, 2, '#fbf6e6'); } }
  azalt(t, 240);
  return t;
}

module.exports = { sahne, zemin: '#0b1f1d', perde: '17, 38, 32', yol: ['#bdd6cc', '#446f6d', '#142a29'] };
