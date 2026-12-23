'use strict';
// Steampunk sahnesi: saat kulesinin makine dairesi (iç mekân). Solda bakır kazan ve turkuaz tüpler,
// sağda arkadan görülen dev saat camı; camın ardında bacalı kent ve zeplin.
const { Tuval, rng, BAYER } = require('../canvas');
const W = 640, H = 360, ZEMIN = 290;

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

const PIRINC = ['#1a0e08', '#3a2010', '#6b3d18', '#a5662a', '#d89840', '#ffc766', '#ffe9ae'];
const BAKIR = ['#1c0b08', '#45190f', '#7a3119', '#b05228', '#d98048', '#f6b27c'];
const DEMIR = ['#0d0a0b', '#1b1516', '#2e2423', '#483a36', '#6b5850', '#967f72'];
const TURKUAZ = ['#06231f', '#0d4a43', '#168576', '#2ec4ab', '#4ef2d2', '#c8fff2'];
const ATES = ['#5a1608', '#b8380c', '#f07a1c', '#ffb347', '#ffe9ae'];
const CAM = { x: 436, y: 180, r: 84 };

// ---- Parçalar ----
// Silindir gövde (dik): ışık sağdan (saat camı) gelir, solda ince yansıma
const yuvar = (u) => 0.12 + 0.78 * Math.max(0, Math.cos((u - 0.68) * 2.5)) + (u > 0.66 && u < 0.76 ? 0.12 : 0) + (u < 0.1 ? 0.14 : 0);
function silindir(t, x, y, w, h, p, k = 1) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) t.px(x + i, y + j, ton(p, yuvar(i / (w - 1)) * k, x + i, y + j)); }
function yatayBoru(t, x, y, w, k, p) { for (let j = 0; j < k; j++) for (let i = 0; i < w; i++) t.px(x + i, y + j, ton(p, [0.35, 0.72, 0.9, 0.62, 0.45, 0.3, 0.18][Math.floor((j / k) * 7)], x + i, y + j)); }
function bilezik(t, x, y, w, h, p) { silindir(t, x, y, w, h, p, 1.1); t.kutu(x, y + h - 1, w, 1, p[0]); if (h > 2) for (let i = 2; i < w - 1; i += 4) t.px(x + i, y + 1, p[p.length - 1]); }
// Kırık çizgi boru: köşelerde dirsek, uzun kollarda bilezik
function boru(t, n, k, p) {
  const y2 = Math.floor(k / 2);
  for (let s = 0; s < n.length - 1; s++) {
    const [x0, y0] = n[s], [x1, y1] = n[s + 1];
    if (y0 === y1) yatayBoru(t, Math.min(x0, x1), y0 - y2, Math.abs(x1 - x0) + 1, k, p); else silindir(t, x0 - y2, Math.min(y0, y1), k, Math.abs(y1 - y0) + 1, p);
  }
  for (let s = 1; s < n.length - 1; s++) t.daire(n[s][0], n[s][1], y2 + 1, (i, j) => ton(p, 0.55 + (i * 0.5 - j) / (k * 1.6), n[s][0] + i, n[s][1] + j));
  for (let s = 0; s < n.length - 1; s++) {
    const [x0, y0] = n[s], [x1, y1] = n[s + 1], L = Math.abs(x1 - x0) + Math.abs(y1 - y0);
    for (let q = 14; q < L - 6; q += 38) {
      if (y0 === y1) { const x = Math.min(x0, x1) + q; yatayBoru(t, x, y0 - y2 - 1, 3, k + 2, p); t.kutu(x + 3, y0 - y2, 1, k, p[0]); }
      else bilezik(t, x0 - y2 - 1, Math.min(y0, y1) + q, k + 2, 3, p);
    }
  }
}
function disli(t, cx, cy, r, dis, p, faz = 0, k = 1) {
  const kol = r > 20 ? 6 : r > 10 ? 5 : 0;
  for (let j = -r - 1; j <= r + 1; j++) for (let i = -r - 1; i <= r + 1; i++) {
    const d = Math.hypot(i, j), a = Math.atan2(j, i) + faz, dish = ((a / (2 * Math.PI)) * dis % 1 + 1) % 1 < 0.52, R = dish ? r : r - Math.max(2, r * 0.12);
    if (d > R) continue;
    const isik = 0.5 + (i * 0.6 - j * 0.8) / (r * 2.6);
    let v = null;
    if (d > r * 0.7) v = isik + (d > R - 1.2 ? 0.16 : d < r * 0.7 + 1.2 ? -0.22 : 0);
    else if (d < Math.max(2.4, r * 0.24)) v = d < Math.max(1, r * 0.08) ? 0.05 : isik + 0.14;
    else if (!kol) v = isik - 0.16;
    else { const m = ((a / (2 * Math.PI)) * kol % 1 + 1) % 1; const uz = Math.abs(m - 0.5) * (2 * Math.PI / kol) * d; if (uz < r * 0.075 + 0.6) v = isik + 0.02; }
    if (v !== null) t.px(cx + i, cy + j, ton(p, v * k, cx + i, cy + j));
  }
  if (r > 14) for (let q = 0; q < kol * 2; q++) { const a = (q / (kol * 2)) * 2 * Math.PI - faz; t.px(cx + Math.cos(a) * r * 0.79, cy + Math.sin(a) * r * 0.79, p[1]); }
}
function gosterge(t, x, y, r, aci, renk) {
  t.daire(x, y, r, (i, j) => (i * i + j * j > (r - 1.4) ** 2 ? ton(PIRINC, 0.55 + (i - j) / (r * 4), x + i, y + j) : i * i + j * j > (r - 2.4) ** 2 && r > 5 ? '#b09468' : '#ead7ac'));
  if (r > 4) for (let a = -2.4; a <= 2.41; a += 0.8) t.px(x + Math.sin(a) * (r - 3), y - Math.cos(a) * (r - 3), a > 1.5 ? '#c8402a' : '#4a2c16');
  t.cizgi(x, y, x + Math.sin(aci) * (r - 3), y - Math.cos(aci) * (r - 3), renk || '#7a2414'); t.px(x, y, '#1a0e08');
}
function vana(t, x, y) { t.kutu(x - 1, y - 7, 2, 7, PIRINC[3]); t.kutu(x - 6, y - 9, 12, 2, '#8a2a18'); t.kutu(x - 6, y - 9, 12, 1, '#d05a34'); t.px(x - 6, y - 8, '#4a120a'); }
// Buhar: büyüyerek dağılan yumuşak topaklar; üstü ışıklı, altı loş
function buhar(t, x, y, n, yay, r) {
  for (let k = n - 1; k >= 0; k--) {
    const u = k / n, cx = Math.round(x + yay * u ** 1.4 + (r() - 0.5) * 5 * u), cy = Math.round(y - k * 3.4), g = Math.round(1 + u * 7 + r() * 1.5);
    t.daire(cx, cy, g, (i, j) => {
      const c = t.al(cx + i, cy + j); if (!c || 0.95 - u * 0.85 < esik(cx + i, cy + j) * 0.9) return null;
      return kar(c, i * 0.5 - j > g * 0.35 ? '#ead2b0' : i * 0.5 - j < -g * 0.4 ? '#6a4c3a' : '#b08e70', 0.5 - u * 0.22);
    });
  }
}
function lamba(t, x, y0, y) {
  t.kutu(x, y0, 1, y - y0, '#6b3d18'); t.kutu(x - 1, y - 2, 3, 2, PIRINC[4]);
  for (let j = 0; j < 5; j++) t.kutu(x - 2 - j, y + j, 5 + j * 2, 1, j === 0 ? PIRINC[5] : ton(PIRINC, 0.55 - j * 0.07, x, y + j));
  t.kutu(x - 2, y + 5, 5, 2, '#ffe9ae'); t.kutu(x - 1, y + 7, 3, 1, '#ffc766');
}

// ---- Saat camının ardındaki kent ----
function kent(t, r) {
  const { x: cx, y: cy, r: R } = CAM, ic = (x, y) => Math.hypot(x - cx, y - cy) < R;
  const koy = (x, y, c) => { if (ic(x, y)) t.px(x, y, c); }, blok = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) koy(x + i, y + j, c); };
  const gok = ['#1f3f42', '#345651', '#5d6b52', '#93784a', '#c98a45', '#eda954', '#ffd083'];
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) koy(x, y, ton(gok, (y - cy + R) / (R * 1.52), x, y));
  // is bulutları
  for (const [bx, by, bw] of [[384, 138, 44], [470, 122, 50], [452, 188, 60], [392, 176, 36], [496, 160, 34]]) for (let i = 0; i < bw; i++) {
    const h = 1 + Math.round(3.4 * Math.sin((i / bw) * Math.PI) + (i * 7 % 5 < 2 ? 1 : 0)), v = (by - cy + R) / (R * 1.52);
    for (let q = 0; q < h; q++) koy(bx - bw / 2 + i, by - q, q === 0 ? ton(gok, v + 0.17, bx + i, by) : ton(gok, v - (q === h - 1 ? 0.06 : 0.14), bx + i, by - q));
  }
  // zeplin
  const zx = 409, zy = 152;
  for (let j = -10; j <= 10; j++) for (let i = -30; i <= 30; i++) {
    const e = (i / 30) ** 2 + (j / (10 - Math.max(0, -i) * 0.09)) ** 2; if (e > 1) continue;
    const dilim = Math.abs((i + 30) % 10 - 5) < 1 ? -0.12 : 0;
    koy(zx + i, zy + j, ton(BAKIR, 0.42 - j * 0.03 + (j > 6 ? 0.22 : 0) + dilim, zx + i, zy + j));
  }
  for (let i = -30; i <= 30; i++) koy(zx + i, zy, '#d89840');
  for (let j = 0; j < 7; j++) { blok(zx - 34 + Math.floor(j / 2), zy - 9 + j, 7, 1, '#7a3119'); blok(zx - 34 + Math.floor(j / 2), zy + 9 - j, 7, 1, '#45190f'); }
  blok(zx - 9, zy + 13, 20, 4, '#3a2010'); blok(zx - 7, zy + 17, 15, 1, '#1a0e08'); for (let i = -7; i < 9; i += 3) blok(zx + i, zy + 14, 2, 1, '#ffe9ae');
  for (const i of [-8, 0, 9]) blok(zx + i, zy + 10, 1, 3, '#1a0e08'); blok(zx - 12, zy + 12, 1, 6, '#6b3d18');
  // kent katmanları: uzak, orta, yakın
  for (const [ust, c, ck, pen, sik] of [[208, '#a8713c', '#c48a48', '#ffe0a0', 0.1], [222, '#6e4428', '#8a5a30', '#ffd083', 0.24], [238, '#33201a', '#4c2f20', '#ffc766', 0.3]]) {
    for (let x = cx - R; x < cx + R;) {
      const w = 7 + Math.floor(r() * 11), y = ust - Math.floor(r() * 16), tip = r();
      blok(x, y, w, 60, c); blok(x + w - 1, y, 1, 60, ck); blok(x, y, w, 1, ck);
      if (tip < 0.35) { const b = x + 2 + Math.floor(r() * (w - 5)), h = 10 + Math.floor(r() * 12); blok(b, y - h, 3, h, c); blok(b - 1, y - h, 5, 1, ck); for (let k = 0; k < 12; k++) { const g = 1 + k / 4; for (let q = -g; q < g; q++) if (r() < 0.55) koy(b + 1 + k * 0.9 + q, y - h - 2 - k * 1.3 + (q & 1), c === '#33201a' ? '#6e5a44' : '#a88250'); } }
      else if (tip < 0.6) for (let j = 0; j < w / 2; j++) blok(x + j, y - j - 1, w - 2 * j, 1, j % 3 === 2 ? ck : c);
      else if (tip < 0.75) { for (let j = 0; j < 5; j++) blok(x + 1 + Math.floor(j * j / 5), y - j - 1, w - 2 - 2 * Math.floor(j * j / 5), 1, j > 2 ? ck : c); blok(x + Math.floor(w / 2), y - 9, 1, 5, ck); }
      for (let j = y + 3; j < cy + R; j += 4) for (let i = x + 1; i < x + w - 2; i += 3) if (r() < sik) blok(i, j, 1, 2, pen);
      x += w + (r() < 0.3 ? 2 : 0);
    }
  }
}
function saatCami(t) {
  const { x: cx, y: cy, r: R } = CAM;
  const cita = (a, r0, r1, g, c) => { for (let d = r0; d <= r1; d += 0.5) for (let q = -g; q <= g; q += 0.5) t.px(cx + Math.cos(a) * d - Math.sin(a) * q, cy + Math.sin(a) * d + Math.cos(a) * q, c(q)); };
  // çıta ağı ve saat işaretleri (arkadan siluet)
  for (let a = 0; a < 360; a += 0.4) { const q = (a * Math.PI) / 180; for (const d of [R * 0.4, R * 0.8]) { t.px(cx + Math.cos(q) * d, cy + Math.sin(q) * d, '#2e1a10'); t.px(cx + Math.cos(q) * (d + 1), cy + Math.sin(q) * (d + 1), '#6b3d18'); } }
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6; cita(a, R * 0.4, R, 0.5, () => '#2e1a10');
    cita(a, R * 0.84, R * 0.96, k % 3 ? 1.5 : 2.6, () => '#1a0e08');
  }
  for (let k = 0; k < 60; k++) if (k % 5) cita((k * Math.PI) / 30, R * 0.93, R * 0.97, 0.4, () => '#2e1a10');
  // akrep ve yelkovan
  cita(-1.2, -12, R * 0.78, 1.4, (q) => (q > 0.6 ? '#6b3d18' : '#120a07')); cita(0.3, -10, R * 0.52, 2.2, (q) => (q > 1.2 ? '#6b3d18' : '#120a07'));
  for (const [a, d] of [[-1.2, R * 0.6], [0.3, R * 0.4]]) t.daire(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), 4, (i, j) => (i * i + j * j < 5 ? null : '#120a07'));
  // pirinç çerçeve
  for (let j = -R - 11; j <= R + 11; j++) for (let i = -R - 11; i <= R + 11; i++) {
    const d = Math.hypot(i, j); if (d < R - 1 || d > R + 10) continue;
    const n = (i * 0.45 - j * 0.9) / d, k = d - R;
    t.px(cx + i, cy + j, k > 9 ? '#0d0a0b' : ton(PIRINC, k < 1 ? 0.95 : k < 3 ? 0.62 - n * 0.2 : k < 7 ? 0.42 + n * 0.26 : 0.2 + n * 0.12, cx + i, cy + j));
  }
  for (let k = 0; k < 36; k++) { const a = (k * Math.PI) / 18 + 0.08, x = Math.round(cx + Math.cos(a) * (R + 5)), y = Math.round(cy + Math.sin(a) * (R + 5)); t.kutu(x, y, 2, 2, PIRINC[1]); t.px(x, y, PIRINC[6]); }
  disli(t, cx, cy, 13, 12, PIRINC, 0.2, 0.75); t.daire(cx, cy, 3, (i, j) => ton(PIRINC, 0.6 + (i - j) / 12, i + 8, j + 8));
}

function kazan(t, r) {
  const x = 128, w = 84, y = 142, alt = 282;
  // ayaklar ve ocak tabanı
  t.kutu(x - 8, alt - 4, w + 16, ZEMIN - alt + 5, DEMIR[1]); t.kutu(x - 8, alt - 4, w + 16, 1, DEMIR[4]); for (let i = x - 5; i < x + w + 8; i += 6) t.px(i, alt - 1, DEMIR[5]);
  // kubbe
  for (let j = 0; j < 26; j++) { const g = Math.round((w / 2) * Math.sqrt(1 - ((26 - j) / 27) ** 2)); for (let i = -g; i <= g; i++) t.px(x + w / 2 + i, y - 26 + j, ton(BAKIR, yuvar((i + g) / (2 * g + 1)) * 0.8 + (26 - j) * 0.007, x + i, y + j)); }
  silindir(t, x, y, w, alt - y - 4, BAKIR, 0.9);
  // ek yerleri, perçinler, pas ve isler
  for (const yy of [y, y + 34, y + 72, y + 108]) { bilezik(t, x - 2, yy, w + 4, 5, PIRINC); t.kutu(x, yy + 5, w, 1, BAKIR[0]); }
  for (const yy of [y + 6, y + 40, y + 78]) for (const u of [0.22, 0.56]) { const X = x + Math.round(w * u) + (yy === y + 40 ? 12 : 0); for (let j = 0; j < 28; j++) { t.px(X, yy + j, BAKIR[1]); if (j % 4 === 1) { t.px(X - 2, yy + j, BAKIR[4]); t.px(X + 2, yy + j, BAKIR[4]); } } }
  for (let k = 0; k < 90; k++) { const X = x + 3 + Math.floor(r() * (w - 6)), Y = y + 6 + Math.floor(r() * 100), c = t.al(X, Y); t.px(X, Y, kar(c, r() < 0.4 ? '#2ec4ab' : '#1c0b08', 0.3)); if (r() < 0.4) t.px(X, Y + 1, kar(c, '#1c0b08', 0.3)); }
  // baca ve emniyet valfi
  silindir(t, x + 32, 0, 20, y - 24, BAKIR, 0.8); for (const yy of [22, 58, 92]) bilezik(t, x + 30, yy, 24, 5, PIRINC); bilezik(t, x + 27, y - 28, 30, 6, PIRINC);
  silindir(t, x + 64, y - 26, 6, 14, PIRINC); bilezik(t, x + 62, y - 28, 10, 3, PIRINC); t.cizgi(x + 66, y - 30, x + 80, y - 34, PIRINC[4]); t.daire(x + 81, y - 34, 2, PIRINC[3]);
  // ocak kapağı
  const ox = x + w / 2, oy = 254;
  for (let j = -17; j <= 17; j++) for (let i = -21; i <= 21; i++) {
    const d = Math.max(Math.hypot(i / 21, j < 0 ? j / 17 : 0), j > 0 ? j / 17 : 0, Math.abs(i) / 21); if (d > 1) continue;
    if (d > 0.76) t.px(ox + i, oy + j, ton(DEMIR, 0.5 + (i * 0.4 - j * 0.6) / 40, ox + i, oy + j));
    else { const alev = (j + 14) / 26 + Math.sin(i * 0.9) * 0.12 + Math.sin(i * 0.37 + 1) * 0.12; t.px(ox + i, oy + j, ton(ATES, alev, ox + i, oy + j)); }
  }
  for (let i = -14; i <= 14; i += 4) t.kutu(ox + i, oy - 12, 1, 25, '#2a0e08'); t.kutu(ox - 16, oy, 33, 2, '#2a0e08');
  for (const [i, j] of [[-18, -5], [-18, 9], [18, -5], [18, 9]]) t.kutu(ox + i, oy + j, 2, 2, DEMIR[5]);
  // göstergeler
  gosterge(t, x + 26, y + 21, 10, 0.9); gosterge(t, x + 52, y + 19, 7, -1.1); gosterge(t, x + 68, y + 24, 5, 0.3);
  // seviye camı
  t.kutu(x + 71, y + 44, 6, 26, PIRINC[1]); t.kutu(x + 72, y + 46, 4, 22, TURKUAZ[1]); t.kutu(x + 72, y + 54, 4, 14, TURKUAZ[3]); t.kutu(x + 72, y + 54, 4, 1, TURKUAZ[5]); t.kutu(x + 74, y + 47, 1, 20, TURKUAZ[4]);
  t.kutu(x + 70, y + 43, 8, 2, PIRINC[5]); t.kutu(x + 70, y + 69, 8, 2, PIRINC[4]);
  // üretici levhası (yazısız)
  t.kutu(x + 14, y + 46, 24, 13, PIRINC[1]); t.kutu(x + 15, y + 47, 22, 11, PIRINC[4]); disli(t, x + 26, y + 52, 4, 8, BAKIR); t.px(x + 16, y + 48, PIRINC[6]); t.px(x + 35, y + 56, PIRINC[2]);
}

// Işıyan cam tüp: içinde sıvı ve kabarcıklar
function tup(t, x, y, w, h, dolu, r) {
  bilezik(t, x - 2, y - 7, w + 4, 7, PIRINC); silindir(t, x + 2, y - 13, w - 4, 6, BAKIR); bilezik(t, x - 2, y + h, w + 4, 6, PIRINC);
  const s = y + Math.round(h * (1 - dolu));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = i / (w - 1), sivi = y + j > s + Math.round(Math.sin(i * 0.8)), v = 0.24 + 0.36 * Math.sin(u * Math.PI);
    t.px(x + i, y + j, i === 0 || i === w - 1 ? TURKUAZ[2] : sivi ? ton(TURKUAZ, v + (h - j) / h * 0.2 - 0.04, x + i, y + j) : ton(TURKUAZ, v * 0.42, x + i, y + j));
  }
  t.kutu(x + 1, s, w - 2, 1, TURKUAZ[5]); t.kutu(x + 2, y + 2, 1, h - 6, TURKUAZ[4]); t.kutu(x + 2, y + 3, 1, 9, TURKUAZ[5]);
  for (let k = 0; k < h / 4; k++) { const X = x + 3 + Math.floor(r() * (w - 6)), Y = s + 3 + Math.floor(r() * (h * dolu - 6)); t.px(X, Y, TURKUAZ[5]); if (k % 3 === 0) t.px(X + 1, Y, TURKUAZ[4]); }
  for (let j = y + Math.floor(h / 3); j < y + h - 4; j += Math.floor(h / 3)) { t.kutu(x - 1, j, w + 2, 2, PIRINC[3]); t.px(x + w - 3, j, PIRINC[6]); }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(1887);
  // tuğla duvar
  for (let y = 0; y < ZEMIN; y++) for (let x = 0; x < W; x++) {
    const s = Math.floor(y / 6), kx = x + (s & 1) * 7, b = Math.floor(kx / 14), hs = ((b * 73 + s * 151) % 17) / 17, derz = y % 6 === 5 || kx % 14 === 13;
    const v = 0.2 + hs * 0.26 + (y / ZEMIN) * 0.18;
    t.px(x, y, derz ? '#120b09' : y % 6 === 0 && hs > 0.5 ? '#402820' : ton(['#170f0c', '#20150f', '#2b1b14', '#38231a', '#4a2e21'], v, x, y));
  }
  // çelik kemer kirişler
  for (const kx of [58, 330, 596]) {
    t.kutu(kx - 8, 0, 17, ZEMIN, DEMIR[1]); t.kutu(kx - 8, 0, 3, ZEMIN, DEMIR[2]); t.kutu(kx + 6, 0, 3, ZEMIN, DEMIR[3]); t.kutu(kx + 8, 0, 1, ZEMIN, DEMIR[4]);
    for (let y = 4; y < ZEMIN - 8; y += 12) { t.cizgi(kx - 5, y, kx + 5, y + 11, DEMIR[3]); t.cizgi(kx + 5, y, kx - 5, y + 11, DEMIR[2]); t.px(kx - 7, y + 5, DEMIR[5]); t.px(kx + 7, y + 5, DEMIR[5]); }
    t.kutu(kx - 12, ZEMIN - 9, 25, 9, DEMIR[2]); t.kutu(kx - 12, ZEMIN - 9, 25, 1, DEMIR[5]);
  }
  for (let x = 0; x < W; x++) { const u = ((x + 214) % 272) / 272 - 0.5, y = 62 - Math.round(Math.sqrt(Math.max(0, 0.26 - u * u)) * 84); for (let q = 0; q < 7; q++) t.px(x, y + q, [DEMIR[4], DEMIR[2], DEMIR[1], DEMIR[1], DEMIR[2], DEMIR[3], DEMIR[0]][q]); if (x % 9 === 0) t.px(x, y + 3, DEMIR[5]); }
  // arka duvar dişlileri (loş)
  for (const [x, y, R, n, f] of [[22, 190, 40, 24, 0], [8, 120, 30, 18, 0.1], [612, 230, 38, 22, 0.05], [628, 164, 30, 18, 0.1], [96, 196, 18, 14, 0.1], [250, 78, 26, 18, 0], [292, 60, 20, 14, 0.12], [545, 96, 16, 12, 0]]) disli(t, x, y, R, n, PIRINC, f, 0.5);
  kent(t, r); saatCami(t);
  // tavan boruları
  boru(t, [[0, 106], [108, 106], [108, 286]], 7, BAKIR); boru(t, [[212, 204], [226, 204], [226, 112], [318, 112], [318, 0]], 7, BAKIR); boru(t, [[0, 88], [640, 88]], 5, PIRINC); boru(t, [[552, 0], [552, 262], [640, 262]], 8, BAKIR); boru(t, [[566, 0], [566, 120], [640, 120]], 5, PIRINC);
  vana(t, 270, 109); vana(t, 86, 103); gosterge(t, 292, 122, 6, -0.6); t.kutu(291, 114, 3, 3, PIRINC[4]);
  // iki tüp ve makine sehpası
  t.kutu(238, 252, 82, 36, DEMIR[1]); t.kutu(238, 252, 82, 2, PIRINC[4]); t.kutu(238, 254, 82, 1, PIRINC[1]); t.kutu(240, 284, 80, 6, DEMIR[0]);
  for (let x = 242; x < 320; x += 8) t.px(x, 257, DEMIR[5]);
  tup(t, 243, 148, 17, 98, 0.72, r); tup(t, 269, 168, 14, 78, 0.5, r);
  boru(t, [[251, 135], [251, 112]], 5, PIRINC); boru(t, [[276, 155], [276, 112]], 5, PIRINC);
  // sehpanın yüzü: küçük dişli takımı, manivela, göstergeler
  t.kutu(244, 260, 40, 20, '#120b09'); disli(t, 254, 270, 9, 12, PIRINC, 0); disli(t, 268, 268, 6, 9, BAKIR, 0.3); disli(t, 277, 273, 5, 8, PIRINC, 0.1);
  t.kutu(243, 259, 42, 1, PIRINC[3]); t.kutu(243, 280, 42, 1, PIRINC[3]); t.kutu(243, 259, 1, 22, PIRINC[3]); t.kutu(284, 259, 1, 22, PIRINC[4]);
  gosterge(t, 296, 266, 6, 0.7); gosterge(t, 310, 266, 5, -0.9); t.kutu(292, 276, 6, 2, TURKUAZ[4]); t.kutu(302, 276, 4, 2, '#d05a34'); t.kutu(309, 276, 4, 2, PIRINC[5]);
  t.cizgi(300, 251, 306, 236, PIRINC[4]); t.cizgi(301, 251, 307, 236, PIRINC[2]); t.daire(307, 234, 2, (i, j) => (i > j ? '#e0603a' : '#8a2a18'));
  kazan(t, r);
  // saat mekanizması: camın sol altından taşan parlak dişliler
  disli(t, 352, 248, 30, 22, PIRINC, 0.05); disli(t, 384, 272, 15, 13, BAKIR, 0.12); disli(t, 522, 254, 25, 18, PIRINC, 0.08); disli(t, 494, 274, 13, 11, BAKIR, 0.2); disli(t, 344, 206, 13, 11, BAKIR, 0.1, 0.9);
  // camın önündeki tezgâh: mekanik kuş, mercek, kitap, alet
  t.kutu(400, 268, 84, 3, PIRINC[3]); t.kutu(400, 268, 84, 1, PIRINC[5]); t.kutu(402, 271, 80, 2, PIRINC[0]);
  for (const x of [404, 476]) { silindir(t, x, 273, 4, 17, PIRINC, 0.8); } t.kutu(408, 281, 68, 2, PIRINC[1]);
  t.sprite(414, 249, ['......oo......', '.....obbo.....', '....obtbbyy...', '....obbbbo....', '...oabbbo.....', 'o.oaabbbbo....', 'oooaccabbo....', '.oaacccabo....', '..oaaccabo....', '...oaaaao.....', '....oooo......', '.....y.y......', '....yy.yy.....'], { o: '#1a0e08', b: '#d89840', a: '#a5662a', c: '#6b3d18', t: '#4ef2d2', y: '#ffc766' });
  t.kutu(412, 262, 14, 6, BAKIR[2]); t.kutu(412, 262, 14, 1, BAKIR[4]); // kaide
  t.kutu(434, 264, 14, 4, '#5c2c16'); t.kutu(434, 264, 14, 1, '#ead7ac'); t.kutu(436, 260, 12, 4, '#0d4a43'); t.kutu(436, 262, 12, 1, '#ead7ac'); // kitaplar
  t.kutu(462, 256, 1, 12, PIRINC[4]); t.kutu(458, 266, 9, 2, PIRINC[3]); t.daire(462, 251, 5, (i, j) => (i * i + j * j > 14 ? PIRINC[5] : i - j < -2 ? '#c8fff2' : '#8fb08a')); // mercek
  t.kutu(472, 262, 5, 6, TURKUAZ[2]); t.kutu(473, 260, 3, 2, PIRINC[4]); t.kutu(473, 264, 1, 3, TURKUAZ[5]);
  // tabure
  t.kutu(446, 276, 18, 3, BAKIR[2]); t.kutu(446, 276, 18, 1, BAKIR[4]); t.cizgi(449, 279, 446, 289, PIRINC[2]); t.cizgi(460, 279, 463, 289, PIRINC[3]); t.kutu(448, 285, 14, 1, PIRINC[2]);
  // kömür yığını ve kürek
  for (let k = 0; k < 90; k++) { const u = r() * 2 - 1, X = Math.round(96 + u * 22), Y = Math.round(288 - r() * 15 * (1 - Math.abs(u))); t.kutu(X, Y, 3, 2, ['#0d0a0b', '#1b1516', '#120b09'][k % 3]); t.px(X + 1, Y, k % 4 ? '#483a36' : '#a5662a'); }
  t.cizgi(98, 244, 90, 284, PIRINC[3]); t.cizgi(99, 244, 91, 284, PIRINC[1]); t.kutu(96, 242, 6, 2, PIRINC[4]);
  // asılı lambalar, zincir
  lamba(t, 236, 92, 128); lamba(t, 326, 90, 150); lamba(t, 86, 110, 150); lamba(t, 580, 122, 168);
  for (let y = 0; y < 206; y += 4) { t.kutu(536, y, 2, 3, DEMIR[4]); t.px(536, y + 3, DEMIR[2]); } t.kutu(534, 206, 6, 5, DEMIR[3]); t.sprite(533, 211, ['..##....', '...##...', '....##..', '#...##..', '##.##...', '.###....'], { '#': PIRINC[4] });
  // zemin: perçinli levhalar, saat camının ışık lekesi
  for (let y = ZEMIN; y < H; y++) for (let x = 0; x < W; x++) t.px(x, y, ton(['#0d0806', '#150e0a', '#1e140e', '#2b1c13', '#3d281a'], 0.86 - (y - ZEMIN) / 62, x, y));
  t.kutu(0, ZEMIN, W, 1, PIRINC[3]); t.kutu(0, ZEMIN + 1, W, 1, PIRINC[1]); t.kutu(0, ZEMIN + 2, W, 1, '#0d0806');
  for (const [y0, ad] of [[ZEMIN + 3, 40], [306, 56], [328, 76]]) { const h = y0 === 293 ? 13 : y0 === 306 ? 22 : 32; t.kutu(0, y0 + h - 1, W, 1, '#0b0705'); for (let x = (y0 * 7) % ad; x < W; x += ad) { t.kutu(x, y0, 1, h, '#0b0705'); for (const [a, b] of [[3, 2], [ad - 4, 2], [3, h - 4], [ad - 4, h - 4]]) { t.px(x + a, y0 + b, '#4a3220'); t.px(x + a, y0 + b + 1, '#0b0705'); } } }
  // ışıklar
  isit(t, 436, 180, 150, 150, '#ffb347', 0.34); isit(t, 430, 306, 118, 20, '#ffb347', 0.6);
  isit(t, 170, 254, 66, 52, '#ff8a2a', 0.5); isit(t, 170, 299, 70, 14, '#ff8a2a', 0.85);
  isit(t, 262, 200, 56, 78, '#4ef2d2', 0.36); isit(t, 266, 298, 48, 9, '#4ef2d2', 0.42);
  for (const [x, y] of [[236, 134], [326, 156], [86, 156], [580, 174]]) isit(t, x, y, 34, 40, '#ffc766', 0.42);
  buhar(t, 209, 108, 16, 14, r); buhar(t, 116, 148, 13, -12, r); buhar(t, 546, 238, 15, -16, r); buhar(t, 378, 256, 9, 6, r);
  azalt(t, 248);
  return t;
}

module.exports = { sahne, zemin: '#120d0a', perde: '29, 21, 16', yol: ['#a5662a', '#483a36', '#1b1516'] };
