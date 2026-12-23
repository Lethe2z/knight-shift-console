'use strict';
// Mürekkep sahnesi: eski kâğıda ıslak fırçayla resim. Solda bambuların önünde ak turna, sağda sisli boğaz, şelale, köşk, çam ve balıkçı; altta tek kuru fırça darbesi, köşede yazısız kırmızı mühür.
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

const KAGIT = ['#0b0a09', '#14120f', '#1d1a16', '#2a2620', '#3a342b', '#4c4539', '#62594a', '#7a6f5b', '#95886f', '#b3a588', '#d0c2a4', '#e9dcc0'];
const MUHUR = ['#4a120e', '#7a1c15', '#a82a20', '#d9382c', '#ee6a52'];

// Islak mürekkep tuvali: L 0 (siyah) .. 1 (kâğıt); kırmızı ayrı katmanda durur
class Ipek {
  constructor() { this.L = new Float32Array(W * H).fill(0.5); this.K = new Array(W * H).fill(null); }
  murekkep(x, y, a) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return; const i = y * W + x; this.L[i] *= 1 - Math.min(0.97, a); if (a > 0.5) this.K[i] = null; }
  kagit(x, y, v, a = 1) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return; const i = y * W + x; this.L[i] += (v - this.L[i]) * Math.min(1, a); if (a > 0.6) this.K[i] = null; }
  kirmizi(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) this.K[y * W + x] = c; }
  // Yumuşak kenarlı yıkama lekesi
  leke(cx, cy, rx, ry, a) { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) { const d = Math.hypot((x - cx) / rx, (y - cy) / ry) + (fbm(x / 14, y / 9) - 0.5) * 0.5; if (d < 1) this.murekkep(x, y, a * Math.min(1, (1 - d) * 2.2) * (d > 0.8 ? 1.15 : 1)); } }
  // Fırça darbesi: genişlik g(u), koyuluk a, kuruluk k (kıl izleri uçta açılır); deger verilirse kâğıt rengi boyar
  darbe(n, g, a, k = 0.3, deger) {
    const yol = []; let top = 0; for (let s = 0; s < n.length - 1; s++) top += Math.hypot(n[s + 1][0] - n[s][0], n[s + 1][1] - n[s][1]);
    let al = 0; const G = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3);
    for (let s = 0; s < n.length - 1; s++) { const L = Math.hypot(n[s + 1][0] - n[s][0], n[s + 1][1] - n[s][1]), p = [n[Math.max(0, s - 1)], n[s], n[s + 1], n[Math.min(n.length - 1, s + 2)]]; for (let q = 0; q < L; q += 0.45) yol.push([G(p[0][0], p[1][0], p[2][0], p[3][0], q / L), G(p[0][1], p[1][1], p[2][1], p[3][1], q / L), (al + q) / top]); al += L; }
    const goren = new Map(), T = n[0][0] * 7 + n[0][1];
    for (let q = 0; q < yol.length; q++) {
      const [x, y, u] = yol[q], o = yol[Math.min(yol.length - 1, q + 2)], b = yol[Math.max(0, q - 2)], dx = o[0] - b[0], dy = o[1] - b[1], L = Math.hypot(dx, dy) || 1, w = Math.max(0.5, g(u));
      for (let i = -w / 2; i <= w / 2; i += 0.45) {
        const kil = gur((i / w) * Math.max(4, w * 0.9) + T, (u * top) / 26 + T), kr = k * (0.35 + u * 0.95); let v = a * (0.82 + 0.3 * Math.abs(i / w) * 2); if (kil < kr * 0.75) v *= Math.max(0, 1 - (kr * 0.75 - kil) * 7); if (v < 0.03) continue;
        const X = Math.round(x - (dy / L) * i), Y = Math.round(y + (dx / L) * i), m = Y * W + X; if ((goren.get(m) || 0) >= v) continue; goren.set(m, v);
      }
    }
    for (const [m, v] of goren) { const x = mod(m, W), y = Math.floor(m / W); if (deger !== undefined) this.kagit(x, y, deger, v); else this.murekkep(x, y, v); }
  }
  bas(t) { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; t.px(x, y, this.K[i] || ton(KAGIT, this.L[i], x, y)); } }
}
const yaprakG = (w) => (u) => w * Math.sin(Math.min(1, u * 1.02 + 0.06) * Math.PI) ** 0.8 * (1.15 - u * 0.5);

// Sisin içinden yükselen kule dağ: tepe çizgisi koyu, etek siste erir
function dag(s, px, tepe, w, taban, koyu, tohum) {
  for (let x = Math.round(px - w * 1.35); x <= px + w * 1.35; x++) {
    const o = Math.abs(x - px) / w, r = tepe + o ** 2.6 * 58 + (fbm(x / 9 + tohum, tohum) - 0.5) * 20 + (gur(x / 2.2, tohum) - 0.5) * 4, boy = taban - r; if (boy < 4) continue;
    for (let y = Math.round(r); y < taban; y++) {
      const d = y - r, u = d / boy, erime = Math.max(0, 1 - u) ** 0.9; s.kagit(x, y, 0.56, d < 1 ? 0.6 : Math.min(1, erime * 1.7));
      const yarik = gur(x / 2.6 + tohum + (x - px) / w * y / 26, y / 19 + tohum), ince = gur(x / 1.3 + (x - px) / w * y / 15, y / 8 + tohum), gol = (px - x) / w * 0.22 + 0.2;
      let a = Math.exp(-d / 3.2) * 0.62 + (yarik > 0.55 ? (yarik - 0.55) * 1.9 : 0) + (ince > 0.62 ? 0.24 : 0) + gol + Math.exp(-d / 26) * 0.12; s.murekkep(x, y, a * koyu * erime ** 0.8);
    }
  }
  for (let q = 0; q < w * 0.7; q++) { const x = px + (ozet(q, tohum) - 0.5) * w * 1.5, o = Math.abs(x - px) / w, y = tepe + o ** 2.6 * 58 + (fbm(x / 9 + tohum, tohum) - 0.5) * 20; for (let k = 0; k < 7; k++) s.murekkep(x + (ozet(k, q) - 0.5) * 5, y - ozet(q, k + 9) * 5 + 1, koyu * 0.75); }
}
function bambu(s, x, egim, w, a, kes) {
  let y = 312, X = x; for (let k = 0; y > -10; k++) { const L = 34 + ozet(k, x) * 10, X2 = X + egim * (0.6 + k * 0.12); if (!kes || k < kes) { s.darbe([[X, y - 2], [(X + X2) / 2, y - L / 2], [X2, y - L + 2]], (u) => w * (1 + 0.28 * Math.abs(u - 0.5) ** 2 * 4), a, 0.42); s.darbe([[X - w * 0.7, y + 1], [X, y - 1], [X + w * 0.7, y + 1]], () => 1.6, Math.min(1, a * 1.25), 0); for (let q = 4; q < L - 6; q++) s.kagit(X + (X2 - X) * q / L + w * 0.2, y - q, 0.5, 0.3 * (1 - a * 0.5)); } X = X2; y -= L; }
}
function yapraklar(s, x, y, n, yon, L, a, r) { for (let k = 0; k < n; k++) { const ac = 1.15 + (k - (n - 1) / 2) * 0.42 + (r() - 0.5) * 0.24, l = L * (0.75 + r() * 0.45), dx = Math.cos(ac) * yon * l, dy = Math.sin(ac) * l; s.darbe([[x, y], [x + dx * 0.5, y + dy * 0.42], [x + dx, y + dy]], yaprakG(5.4 * L / 26), a * (0.85 + r() * 0.15), 0.22); } }

function turna(s, x, y) { // gövde merkezi
  s.leke(x + 8, y - 12, 74, 62, 0.34); s.leke(x + 34, y - 58, 40, 40, 0.26);
  // bacaklar
  s.darbe([[x + 4, y + 14], [x + 7, y + 40], [x + 3, y + 44], [x + 5, y + 77]], () => 2.4, 0.94, 0); s.darbe([[x - 7, y + 77], [x + 5, y + 75], [x + 17, y + 78]], () => 1.8, 0.94, 0); s.darbe([[x + 5, y + 75], [x + 10, y + 80]], () => 1.6, 0.9, 0);
  s.darbe([[x + 13, y + 12], [x + 27, y + 34], [x + 24, y + 38], [x + 10, y + 51]], () => 2.2, 0.94, 0); s.darbe([[x + 10, y + 51], [x + 6, y + 58]], () => 1.8, 0.9, 0); s.darbe([[x + 11, y + 51], [x + 11, y + 59]], () => 1.5, 0.9, 0);
  // kuyruk tüyleri: kara kavisler
  for (let k = 0; k < 7; k++) s.darbe([[x - 18, y - 2 + k * 1.2], [x - 38 - k * 1.6, y + 4 + k * 2], [x - 60 + k * 5.4, y + 17 + k * 3.6]], (u) => 6.8 * (1 - u * 0.75), 0.96, 0.24);
  // gövde ve kanat: kâğıdın akı
  for (let j = -24; j <= 24; j++) for (let i = -42; i <= 40; i++) { const e = i * 0.94 + j * -0.34, f = j * 0.94 + i * 0.34, g = 17 * (1 - Math.max(0, -e / 42) ** 1.6 * 0.72) * (1 - Math.max(0, e / 34) ** 3 * 0.5); const d = Math.hypot(e / 37, f / g); if (d < 1) s.kagit(x + i, y + j, 0.95 - Math.max(0, f / g) * 0.3 - (d > 0.9 ? 0.34 : 0) + (fbm((x + i) / 5, (y + j) / 3) - 0.5) * 0.12); }
  for (const [n, L] of [[6, 0], [6, 1], [5, 2]]) for (let k = 0; k < n; k++) { const a = x + 20 - L * 11 - k * 5.4, b = y - 9 + L * 7 - k * 0.2 + L; s.darbe([[a, b], [a - 6, b + 4], [a - 14, b + 5]], (u) => 1.5 * (1 - u * 0.5), 0.5, 0.1); }
  s.darbe([[x + 24, y - 11], [x + 4, y - 17], [x - 22, y - 12], [x - 40, y - 3]], (u) => 1.8 - u * 0.6, 0.72, 0.1); s.darbe([[x + 30, y + 6], [x + 12, y + 15], [x - 12, y + 13]], () => 1.5, 0.6, 0.2);
  // boyun: ak zemin, önde kara şerit
  const b = [[x + 25, y - 3], [x + 39, y - 14], [x + 42, y - 32], [x + 32, y - 48], [x + 32, y - 64], [x + 43, y - 73]]; s.darbe(b, (u) => 14 - 8.4 * Math.min(1, u * 1.5), 1, 0, 0.93);
  s.darbe(b.slice(1).map(([p, q], k) => [p + [1, 2, 0, 1, 0][k], q]), (u) => 6.4 - u * 1.4, 0.95, 0.12);
  // baş, gaga, kızıl tepe
  for (let j = -5; j <= 5; j++) for (let i = -7; i <= 7; i++) if (Math.hypot(i / 6.6, j / 4.6) < 1) s.kagit(x + 45 + i, y - 74 + j, j > 1 ? 0.6 : 0.95); s.darbe([[x + 50, y - 74], [x + 60, y - 71], [x + 73, y - 66]], (u) => 3.6 - u * 2.6, 0.92, 0); s.darbe([[x + 51, y - 71], [x + 66, y - 67.5]], () => 1, 0.9, 0);
  for (let i = -4; i <= 4; i++) for (let j = 0; j < 3 - Math.abs(i) / 3; j++) s.kirmizi(x + 46 + i, y - 77 - j + Math.abs(i) * 0.3, j > 1 ? MUHUR[4] : MUHUR[3]); s.murekkep(x + 48, y - 74, 0.97); s.murekkep(x + 49, y - 74, 0.97); s.murekkep(x + 48, y - 73, 0.97);
}
function cam(s, r) { // uçurumdan sarkan yaşlı çam
  s.darbe([[572, 214], [548, 206], [534, 188], [512, 182], [498, 166], [474, 164]], (u) => 13 - u * 9, 0.93, 0.4); s.darbe([[534, 190], [536, 168], [522, 150], [526, 132]], (u) => 7 - u * 4, 0.92, 0.35); s.darbe([[510, 182], [494, 190], [476, 188]], (u) => 5 - u * 3, 0.9, 0.3); s.darbe([[526, 150], [506, 142]], (u) => 4 - u * 2, 0.9, 0.2);
  for (const [x, y, g] of [[470, 160, 17], [488, 154, 14], [474, 186, 14], [504, 138, 16], [526, 126, 18], [544, 142, 15], [508, 166, 13], [456, 170, 11], [548, 176, 14], [560, 120, 13]]) {
    s.leke(x, y - 1, g * 1.1, g * 0.5, 0.42); for (let k = 0; k < g * 3.4; k++) { const a = Math.PI * (1.02 + (k / (g * 3.4)) * 0.96), L = g * (0.6 + r() * 0.42), ox = x + (r() - 0.5) * g * 0.9; for (let q = 2; q < L; q++) s.murekkep(ox + Math.cos(a) * q, y + 3 + Math.sin(a) * q * 0.62, 0.62); }
  }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(1603), s = new Ipek();
  // Eski kâğıt: lif, leke, kenar koyuluğu
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const kenar = Math.max(0, 1 - y / 135) * 0.4 + Math.max(0, Math.abs(x - 322) / 330 - 0.55) * 0.5; s.L[y * W + x] = 0.53 - kenar + (fbm(x / 70, y / 40) - 0.5) * 0.17 + (gur(x / 7, y / 1.2) - 0.5) * 0.035; }
  for (let k = 0; k < 420; k++) { const x = r() * W, y = r() * 300, L = 3 + r() * 7, a = r() * 3; for (let q = 0; q < L; q++) s.kagit(x + Math.cos(a) * q, y + Math.sin(a) * q * 0.5, 0.62, 0.22); }
  // Büyük tek fırça halkası (ay)
  const hx = 330, hy = 160; { const n = []; for (let k = 0; k <= 26; k++) { const a = -1.9 + k * 0.226; n.push([hx + Math.cos(a) * 45, hy + Math.sin(a) * 44]); } for (let j = -43; j <= 43; j++) for (let i = -43; i <= 43; i++) if (Math.hypot(i, j) < 42) s.kagit(hx + i, hy + j, 0.66, 0.5); s.darbe(n, (u) => 9.5 - u * 5.5, 0.66, 0.62); }
  // Boğaz: katman katman dağlar
  dag(s, 372, 150, 22, 262, 0.34, 3); dag(s, 560, 128, 30, 262, 0.36, 8); dag(s, 458, 128, 26, 262, 0.4, 14); dag(s, 416, 118, 21, 268, 0.62, 21); dag(s, 508, 178, 26, 268, 0.55, 29); dag(s, 390, 190, 19, 272, 0.8, 37); dag(s, 446, 196, 24, 272, 0.86, 44); dag(s, 620, 150, 34, 280, 0.7, 52); dag(s, 262, 214, 18, 262, 0.26, 61); dag(s, 296, 224, 20, 262, 0.32, 66);
  // Şelale: boş bırakılan kâğıt
  for (let y = 172; y < 264; y++) { const g = Math.min(3, 0.6 + (y - 172) * 0.2) + Math.max(0, y - 192) * 0.045, c = 419 + Math.sin(y / 14) * 1.5; for (let i = -g; i <= g; i++) s.kagit(c + i, y, 0.82 - (gur(i + 40, y / 11) > 0.6 ? 0.26 : 0), 0.9); if (y < 240) { s.murekkep(c - g - 1, y, 0.6); s.murekkep(c + g + 1, y, 0.5); } }
  for (let y = 238; y < 284; y++) for (let x = 250; x < W; x++) s.kagit(x, y, 0.6, 0.75 * Math.max(0, 1 - Math.abs(y - 262) / 22) * (0.5 + fbm(x / 26, y / 6)));
  s.darbe([[409, 176], [414, 170], [417, 173]], (u) => 2.4 - u, 0.6, 0.3); s.darbe([[430, 180], [424, 171], [420, 173]], (u) => 2.4 - u, 0.6, 0.3);
  // Dağ yamacında köşk
  dag(s, 482, 217, 17, 270, 0.92, 73); { const x = 482, y = 214; s.darbe([[x - 17, y + 5], [x, y + 3], [x + 17, y + 6]], (u) => 3 + Math.sin(u * 3.14) * 4, 0.85, 0.3); for (const i of [-10, -4, 4, 10]) s.darbe([[x + i, y - 12], [x + i, y + 1]], () => 1.6, 0.92, 0); s.darbe([[x - 13, y + 1], [x + 13, y + 1]], () => 2.4, 0.92, 0); for (let q = -3; q < 3; q++) for (let j = 0; j < 9; j++) s.kirmizi(x + q, y - 10 + j, q === -3 || j === 0 ? MUHUR[1] : MUHUR[2]); s.darbe([[x - 19, y - 13], [x - 9, y - 15], [x, y - 22], [x + 9, y - 15], [x + 19, y - 13]], (u) => 3 + Math.sin(u * 3.14) * 2.4, 0.95, 0.08); s.darbe([[x, y - 21], [x, y - 26]], () => 1.6, 0.95, 0); }
  // Sağ uçurum ve çam
  for (let x = 528; x < W; x++) { const ust = 206 - (x - 560) * 0.55 + (fbm(x / 13, 6) - 0.5) * 22 + Math.max(0, 566 - x) ** 1.35 * 0.62; for (let y = Math.round(ust); y < 300; y++) { const d = y - ust, yarik = gur(x / 4 + d / 11, y / 24), ince = gur(x / 1.6 + d / 8, y / 9); s.murekkep(x, y, Math.min(0.92, 0.36 + Math.exp(-d / 4) * 0.45 + Math.max(0, yarik - 0.45) * 1.3 + (ince > 0.6 ? 0.2 : 0))); } } cam(s, r);
  // Yaban kazları
  for (const [x, y, b] of [[386, 104, 5], [398, 109, 5], [411, 113, 4], [374, 110, 4], [361, 117, 4]]) s.darbe([[x - b * 1.5, y - 1], [x - b * 0.7, y - 3], [x, y], [x + b * 0.7, y - 4], [x + b * 1.5, y - 3]], () => 0.6, 0.85, 0);
  // Göl çizgileri, kayık ve balıkçı
  for (let k = 0; k < 46; k++) { const x = 240 + r() * 330, y = 262 + r() * 26, L = 8 + r() * 26; s.darbe([[x, y], [x + L / 2, y + 0.6], [x + L, y]], (u) => 1.2 * Math.sin(u * 3.1) + 0.5, 0.3 + (y - 262) * 0.012, 0.3); }
  { const x = 372, y = 274; s.leke(x, y + 5, 34, 4, 0.5); s.darbe([[x - 27, y - 5], [x - 14, y + 1], [x + 10, y + 1], [x + 27, y - 6]], (u) => 2.5 + Math.sin(u * 3.14) * 3.4, 0.96, 0.06); s.darbe([[x + 3, y - 1], [x + 4, y - 9], [x + 1, y - 14]], (u) => 8 - u * 4, 0.93, 0.05); s.darbe([[x - 8, y - 13], [x + 1, y - 19], [x + 10, y - 13]], (u) => 1.4 + Math.sin(u * 3.14) * 3, 0.96, 0); s.darbe([[x + 5, y - 9], [x - 16, y - 24], [x - 32, y - 31]], () => 1.2, 0.9, 0); s.darbe([[x - 32, y - 31], [x - 33, y + 3]], () => 0.6, 0.5, 0); s.darbe([[x - 13, y], [x - 13, y - 11]], () => 1.2, 0.9, 0); for (let j = 0; j < 5; j++) for (let i = -2; i <= 2; i++) if (Math.abs(i) < 2 || (j > 0 && j < 4)) s.kirmizi(x - 13 + i, y - 11 + j, i > 0 ? MUHUR[4] : MUHUR[3]); }
  // Sol: bambuluk
  bambu(s, 88, 1.5, 7, 0.3); bambu(s, 262, -1.6, 5, 0.22); bambu(s, 142, -1.2, 6, 0.36); bambu(s, 116, 1.4, 11, 0.88); bambu(s, 60, 2.4, 13, 0.92); bambu(s, 22, 1, 10, 0.6);
  for (const [x, y, n, yon, L, a] of [[150, 96, 4, 1, 26, 0.4], [246, 112, 4, -1, 24, 0.3], [258, 138, 3, 1, 20, 0.28], [140, 168, 3, 1, 20, 0.36]]) yapraklar(s, x, y, n, yon, L, a, r);
  s.darbe([[122, 170], [146, 146], [176, 134]], (u) => 2.4 - u, 0.9, 0.1); s.darbe([[126, 126], [156, 104], [204, 98]], (u) => 2.6 - u, 0.9, 0.1); s.darbe([[118, 210], [104, 190], [92, 184]], (u) => 2 - u, 0.9, 0.1);
  for (const [x, y, n, yon, L] of [[176, 134, 4, 1, 27], [150, 144, 3, 1, 23], [204, 98, 5, 1, 31], [178, 100, 4, 1, 28], [150, 108, 3, -1, 24], [128, 122, 3, 1, 22], [94, 184, 4, -1, 26], [108, 196, 3, 1, 19], [84, 116, 5, 1, 32], [60, 150, 4, -1, 30], [48, 214, 4, 1, 30]]) yapraklar(s, x, y, n, yon, L, 0.95, r);
  turna(s, 198, 210);
  // Sazlar ve kıyı
  for (let k = 0; k < 44; k++) { const x = 100 + r() * 170, L = 12 + r() * 30, e = (r() - 0.4) * 16; if (Math.abs(x - 203) < 20) continue; s.darbe([[x, 298], [x + e * 0.3, 298 - L * 0.6], [x + e, 298 - L]], (u) => 2.2 * (1 - u) + 0.6, 0.5 + r() * 0.42, 0.2); }
  for (const [x, y, w] of [[128, 292, 42], [262, 293, 34], [300, 294, 26]]) { for (let j = 0; j < 16; j++) for (let i = -w / 2; i < w / 2; i++) if (Math.hypot(i / (w / 2), (16 - j) / 16) < 1) s.murekkep(x + i, y - 16 + j, 0.42 + (gur((x + i) / 4, j / 3) - 0.3) * 0.9); }
  // Alt: tek nefeste çekilmiş kalın kuru fırça darbesi
  for (let y = 284; y < H; y++) for (let x = 0; x < W; x++) { const ust = 291 + (fbm(x / 60, 4) - 0.5) * 9 + (gur(x / 5, 9) - 0.5) * 2, d = y - ust; if (d < 0) continue; const kil = gur(x / 90 + 3, y / 1.7) * 0.75 + gur(x / 24, y / 1.3) * 0.25; s.kagit(x, y, 0.09 + (kil > 0.62 ? (kil - 0.62) * 0.8 : 0) * Math.max(0.35, 1 - d / 60), Math.min(1, 0.72 + d * 0.06)); }
  for (let k = 0; k < 70; k++) { const x = r() * W, y = 284 - r() * r() * 26, g = r() * 1.6; s.leke(x, y, 1 + g, 1 + g, 0.9); }
  s.bas(t);
  // Mühür: girdap ve köşe çentikleri (yazı değil)
  const mx = 526, my = 250; for (let j = 0; j < 26; j++) for (let i = 0; i < 24; i++) {
    const kr = Math.min(i, j, 23 - i, 25 - j), as = gur((mx + i) / 2.2, (my + j) / 2.2); if (kr < 1 && as > 0.5 || (kr < 1 && (i === j || i + j === 23))) continue; if (as > 0.86) continue;
    const u = i - 11.5, sd = Math.hypot(u, j - 12.5), oy = kr === 2 || (kr > 3 && sd < 7.6 && mod(sd / 3.4 - Math.atan2(j - 12.5, u) / 6.2832, 1) < 0.44) || (kr === 4 && (i < 7 || i > 16) && (j < 7 || j > 18));
    t.px(mx + i, my + j, oy ? KAGIT[10] : ton(MUHUR, 0.68 - j / 110 + (as - 0.5) * 0.36, mx + i, my + j));
  }
  azalt(t, 60); return t;
}

module.exports = { sahne, zemin: '#1d1a16', perde: '20, 18, 15', yol: ['#62594a', '#1d1a16', '#0b0a09'] };
