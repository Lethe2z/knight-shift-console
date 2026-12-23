'use strict';
// Ghetto sahnesi: alacakaranlıkta yamaca üst üste yığılmış boyalı evler. 960x540 (2x/3x/4x tam sayı basılır).
// Derinlik (arkadan öne): gök + ay, uzak dağ + şehir ışıkları, uzak yamaç, orta yamaç, kahraman evler, üst sokak (yaya şeridi),
// boyalı istinat duvarı, parke yol (motor şeridi), ön kaldırım. Şerit ölçüleri theme-ghetto-figures.js ile ortaktır.
const { Tuval, rng, BAYER } = require('./canvas');
const F = require('../../src/ui/themes/theme-ghetto-figures');
const W = F.SAHNE_W, H = F.SAHNE_H, SOKAK = F.SOKAK_Y, YOL = F.YOL_Y;

// ---- Renk yardımcıları ----
const ayir = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const birles = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const kar = (a, b, u) => { const p = ayir(a), q = ayir(b); return birles(p.map((v, i) => v + (q[i] - v) * u)); };
const GUN = 448; // ufuktaki ışığın x'i
const SIS = '#8a5a86', GECE = '#1a1238', ILIK = '#ffc27a';
// Boya -> 4 ton (ışık, ana, gölge, derin); z: 0 yakın, 1 uzak (sis karışır)
const tonlar = new Map();
function ton(h, z) {
  const k = h + z;
  if (!tonlar.has(k)) {
    const b = kar(kar(h, '#6a4470', 0.27), SIS, z * 0.6);
    tonlar.set(k, { i: kar(b, ILIK, 0.38), b, g: kar(b, GECE, 0.32), d: kar(b, GECE, 0.58), k: kar(b, GECE, 0.8) });
  }
  return tonlar.get(k);
}
const BOYA = { sari: '#eeb540', turk: '#35b0a8', tugla: '#b85a3c', pembe: '#e0708a', mavi: '#4a86cc', turuncu: '#e8823c', yesil: '#7fae4a', krem: '#e8d2a4', mor: '#9a6cc0', kirmizi: '#cc4a42', gok: '#7cc0dc' };
const RENK = Object.values(BOYA);
const CAMAS = ['#f4ead2', '#e0574a', '#3f9ad0', '#f2c144', '#6fb85a', '#ef8fae', '#f08a38'];

function profil(n, x) {
  for (let i = 0; i < n.length - 1; i++) if (x >= n[i][0] && x <= n[i + 1][0]) return n[i][1] + ((n[i + 1][1] - n[i][1]) * (x - n[i][0])) / (n[i + 1][0] - n[i][0]);
  return n[n.length - 1][1];
}
// Taramalı aydınlatma: var olan pikseli hedef renge yaklaştırır (üç kademe)
function isit(t, cx, cy, rx, ry, renk, guc, alt, duz) { // duz: taramasız halkalar (zemin ışığı)
  for (let y = Math.round(cy - ry); y <= cy + ry; y++) for (let x = Math.round(cx - rx); x <= cx + rx; x++) {
    if (alt !== undefined && y < alt) continue;
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry); if (d >= 1) continue;
    const v = guc * (1 - d) * 3, k = duz ? Math.floor(v + 0.6) : Math.floor(v) + (v % 1 > BAYER[(y & 3) * 4 + (x & 3)] ? 1 : 0), c = t.al(x, y);
    if (k > 0 && c) t.px(x, y, kar(c, renk, Math.min(3, k) * 0.2));
  }
}

// ---- Bitki ----
const YAP = ['#1c2f3a', '#2c5340', '#4a7a44', '#9aa650'];
function cali(t, x, y, w, h, r) {
  const n = Math.max(3, Math.round(w * h / 14));
  for (let k = 0; k < n; k++) {
    const u = r() * 2 - 1, q = Math.max(1, Math.round(h * 0.24)), cx = x + w / 2 + u * (w / 2 - q), cy = y - q - r() * (h - 2 * q) * (1 - u * u);
    t.daire(Math.round(cx), Math.round(cy), q, (i, j) => (i + j > q * 0.6 ? YAP[0] : i + j < -q * 0.9 ? YAP[3] : (i * 3 + j * 5 + k) % 4 === 0 ? YAP[2] : YAP[1]));
  }
}
function muz(t, x, taban, boy) { // geniş yapraklı ağaç
  for (let j = 0; j < boy; j++) { const e = Math.round(Math.sin(j / boy * 1.4) * 3); t.kutu(x + e, taban - j, 3, 1, j % 5 === 0 ? '#3a2438' : '#6a4a48'); t.px(x + e, taban - j, '#a07860'); }
  const cx = x + 4, cy = taban - boy;
  for (const [a, L] of [[-2.9, 16], [-2.45, 17], [-1.95, 15], [-1.4, 15], [-0.9, 17], [-0.4, 17], [0.1, 13], [3.05, 12]]) {
    for (let k = 0; k <= L; k++) {
      const u = k / L, px = cx + Math.cos(a) * k, py = cy + Math.sin(a) * k + u * u * 11, g = Math.round(2.6 * Math.sin(Math.min(1, u * 1.15) * Math.PI));
      for (let q = -g; q <= g; q++) if (!(k % 4 === 0 && Math.abs(q) === g)) t.px(px, py + q, q === 0 ? YAP[3] : q < 0 ? YAP[2] : YAP[1]);
      if (g < 1) t.px(px, py, YAP[2]);
    }
  }
  t.daire(cx, cy + 3, 1, '#e8a03c'); t.px(cx + 2, cy + 4, '#c86a2c');
}
function saksi(t, x, y) { t.kutu(x, y - 2, 4, 3, '#a8502e'); t.kutu(x, y - 2, 4, 1, '#d8784a'); t.px(x, y - 3, YAP[2]); t.px(x + 1, y - 4, YAP[3]); t.px(x + 2, y - 3, YAP[2]); t.px(x + 3, y - 4, '#f07088'); t.px(x + 1, y - 5, '#ffd05a'); }

// ---- Ev parçaları (yakın plan) ----
const SICAK = ['#fff2be', '#ffd678', '#f6a848'];
function pencere(t, x, y, w, h, tip, c) {
  t.kutu(x - 1, y - 1, w + 2, h + 2, c.d); t.kutu(x - 1, y - 1, w + 2, 1, c.k);
  if (tip === 'k') { // sönük cam: gök yansıması
    t.kutu(x, y, w, h, '#2c2a58'); for (let i = 0; i < h; i++) { t.px(x + ((i + 1) % w), y + h - 1 - i, '#6a62a0'); }
  } else {
    for (let j = 0; j < h; j++) t.kutu(x, y + j, w, 1, SICAK[Math.min(2, Math.floor(j / h * 3))]);
    if (tip === 'p') { t.kutu(x, y, 1, h, '#e07a4a'); t.kutu(x + w - 1, y, 1, h, '#e07a4a'); t.px(x + 1, y, '#e07a4a'); t.px(x + w - 2, y, '#e07a4a'); } // perde
    if (tip === 'i') { const m = x + Math.floor(w / 2); t.kutu(m - 1, y + 2, 2, 2, '#5a2f34'); t.kutu(m - 2, y + 4, 4, h - 4, '#5a2f34'); } // içeride biri
    if (tip === 't') { t.kutu(x, y, w, h, '#4f9ad0'); t.kutu(x, y, w, 2, '#a4e0f0'); t.kutu(x + 1, y + h - 3, 2, 3, '#27406a'); } // televizyon ışığı
  }
  if (tip !== 'i' && tip !== 't') { t.kutu(x + Math.floor(w / 2), y, 1, h, c.d); t.kutu(x, y + Math.floor(h / 2), w, 1, c.d); }
  t.kutu(x - 2, y + h, w + 4, 1, c.i); t.kutu(x - 1, y + h + 1, w + 2, 1, c.d);
}
function kapi(t, x, y, renk, c) { // y: taban
  const k = ton(renk, 0);
  t.kutu(x - 1, y - 15, 9, 15, c.k); t.kutu(x, y - 14, 7, 14, k.b); t.kutu(x, y - 14, 1, 14, k.i);
  t.kutu(x + 2, y - 12, 4, 4, k.d); t.kutu(x + 2, y - 6, 4, 4, k.d); t.px(x + 5, y - 7, '#ffe08a'); t.kutu(x + 2, y - 12, 4, 2, '#ffd678');
  t.kutu(x - 2, y - 1, 11, 1, '#c9a890'); t.kutu(x + 2, y - 18, 3, 1, '#4a3a4a'); t.kutu(x + 2, y - 17, 3, 1, '#fff2be');
  isit(t, x + 3, y - 12, 9, 13, ILIK, 0.55);
}
function klima(t, x, y) { t.kutu(x, y, 8, 5, '#c8b8b4'); t.kutu(x, y + 4, 8, 1, '#6a5470'); t.daire(x + 3, y + 2, 1, '#5a4664'); t.kutu(x + 6, y + 1, 1, 2, '#8a7684'); t.px(x + 1, y + 5, '#4a3a5a'); t.px(x + 6, y + 5, '#4a3a5a'); }
function tank(t, x, y, k) { // su deposu; y: taban
  const m = k ? ton('#d8d0c0', 0) : ton('#3f86d8', 0);
  t.kutu(x + 1, y - 2, 1, 2, '#2a1c3a'); t.kutu(x + 9, y - 2, 1, 2, '#2a1c3a'); t.kutu(x, y - 3, 11, 1, '#4a3450');
  t.kutu(x, y - 11, 11, 8, m.b); t.kutu(x, y - 11, 2, 8, m.i); t.kutu(x + 8, y - 11, 3, 8, m.g); t.kutu(x, y - 8, 11, 1, m.g); t.kutu(x, y - 5, 11, 1, m.g);
  t.kutu(x + 1, y - 13, 9, 2, m.g); t.kutu(x + 1, y - 13, 7, 1, m.i); t.kutu(x + 4, y - 14, 3, 1, m.d);
}
function anten(t, x, y, h) { t.kutu(x, y - h, 1, h, '#2a1c3a'); t.kutu(x - 3, y - h, 7, 1, '#2a1c3a'); t.kutu(x - 2, y - h + 2, 5, 1, '#2a1c3a'); t.px(x - 3, y - h - 1, '#2a1c3a'); t.px(x + 3, y - h - 1, '#2a1c3a'); }
function canak(t, x, y) { t.daire(x, y, 3, (i, j) => (i + j > 2 ? '#7a6a84' : i - j < -2 ? '#fff0dc' : '#cbbcc0')); t.px(x + 3, y - 3, '#3a2a48'); t.px(x + 2, y - 2, '#3a2a48'); t.kutu(x, y + 4, 1, 3, '#3a2a48'); }
function ip(t, x0, y0, x1, y1, r, giysi) { // çamaşır ipi
  const L = x1 - x0, sark = Math.max(2, L / 12), yy = (x) => Math.round(y0 + (y1 - y0) * ((x - x0) / L) + sark * 4 * ((x - x0) / L) * (1 - (x - x0) / L));
  for (let x = x0; x <= x1; x++) t.px(x, yy(x), '#2a1c3a');
  if (!giysi) return;
  for (let x = x0 + 3; x < x1 - 6;) {
    const m = ton(CAMAS[Math.floor(r() * CAMAS.length)], 0), y = yy(x + 2) + 1, tip = Math.floor(r() * 4);
    if (tip === 0) { t.kutu(x - 1, y, 7, 2, m.b); t.kutu(x, y, 5, 6, m.b); t.kutu(x + 4, y, 1, 6, m.g); t.px(x + 2, y, m.d); x += 8; } // tişört
    else if (tip === 1) { t.kutu(x, y, 5, 2, m.b); t.kutu(x, y, 2, 8, m.b); t.kutu(x + 3, y, 2, 8, m.g); x += 7; } // pantolon
    else if (tip === 2) { t.kutu(x, y, 7, 6, m.b); t.kutu(x, y + 1, 7, 1, m.i); t.kutu(x, y + 4, 7, 1, m.i); t.kutu(x + 6, y, 1, 6, m.g); x += 9; } // havlu
    else { t.kutu(x, y, 2, 4, m.b); t.px(x + 2, y + 3, m.b); t.kutu(x + 4, y, 2, 4, m.g); t.px(x + 6, y + 3, m.g); x += 8; } // çorap
  }
}
function balkon(t, x, y, w, c, r, dolu) { // y: döşeme
  t.kutu(x - 1, y, w + 2, 2, c.i); t.kutu(x - 1, y + 2, w + 2, 1, c.k);
  t.kutu(x - 1, y - 6, w + 2, 1, '#e8c8a0'); for (let i = 0; i <= w; i += 2) t.kutu(x + i - (i === w ? 1 : 0), y - 5, 1, 5, '#4a3048');
  if (dolu) { saksi(t, x + 1, y - 7); if (w > 14) saksi(t, x + w - 5, y - 7); }
}
function sac(t, x, y, w, c) { // oluklu sac çatı: y = alt kenar
  for (let i = 0; i < w; i++) {
    const m = i % 4;
    t.kutu(x + i, y - 5, 1, 5, m === 0 ? c.i : m === 1 ? c.b : m === 2 ? c.g : c.d);
    if ((i * 7) % 23 < 4) t.kutu(x + i, y - 4 + (i % 3), 1, 2, '#a4532e');
  }
  t.kutu(x, y - 6, w, 1, c.i); t.kutu(x, y, w, 1, '#1a1030');
  for (let i = 5; i < w; i += 9) t.px(x + i, y - 3, '#f4ead2');
}
function tuglaDoku(t, x, y, w, h, c, bas) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const s = Math.floor(j / 3), yatay = j % 3 === 2, dikey = (i + (s & 1) * 3 + (bas || 0)) % 6 === 5;
    t.px(x + i, y + j, yatay || dikey ? c.g : (Math.floor((i + (s & 1) * 3) / 6) * 5 + s * 7) % 9 < 2 ? c.i : c.b);
  }
}
// Kahraman ev: x sol, y taban, w ön yüz, kat yüksekliği 22; katlar alttan üste: [{p:[[dx,tip]...], kapi:[dx,renk], balkon, klima}]
function ev(t, r, o) {
  const c = ton(BOYA[o.renk], o.z || 0), kh = o.kh || 22, h = o.katlar.length * kh + (o.ek || 0), y0 = o.y - h, yan = o.yan === undefined ? 5 : o.yan, brick = ton(BOYA.tugla, 0);
  // yan yüz: ufuktaki ışık x=GUN; solundaki evlerin sağ yanı güneşle yanar, sağındakilerin yan yüzü gölgede kalır
  const gunes = o.x + o.w / 2 < GUN, yakin = Math.max(0, 1 - Math.abs(o.x + o.w / 2 - GUN) / 330), sicak = (q) => kar(q, '#ff9a58', 0.32 + 0.4 * yakin);
  for (let i = 0; i < yan; i++) t.kutu(o.x + o.w + i, y0 + 1 + Math.floor(i / 2), 1, h - 1 - Math.floor(i / 2), gunes ? (i === 0 ? c.g : sicak(c.b)) : i === 0 ? c.g : c.d);
  // ön yüz
  if (o.renk === 'tugla') tuglaDoku(t, o.x, y0, o.w, h, c); else {
    t.kutu(o.x, y0, o.w, h, c.b);
    for (let j = 0; j < h; j++) for (let i = 0; i < o.w; i++) { // rutubet ve boya dökülmesi
      const alt = Math.max(0, 1 - (h - j) / 12) * 0.55, ust = j < 5 ? 0.75 - j * 0.15 : 0;
      if (Math.max(alt, ust) > BAYER[((y0 + j) & 3) * 4 + ((o.x + i) & 3)]) t.px(o.x + i, y0 + j, c.g);
    }
    for (let k = 0; k < Math.round(o.w * h / 90); k++) { const a = o.x + r() * o.w, b = y0 + 5 + r() * (h - 8); t.kutu(a, b, Math.min(3, o.x + o.w - a), 1, r() > 0.5 ? c.i : c.g); }
    for (const [a, b, g, q] of o.dokuk || []) { tuglaDoku(t, o.x + a, y0 + b, g, q, brick, a); t.kutu(o.x + a, y0 + b - 1, g, 1, c.i); t.px(o.x + a - 1, y0 + b + 1, c.i); t.px(o.x + a, y0 + b, c.b); t.px(o.x + a + g - 1, y0 + b + q - 1, c.b); }
  }
  if (gunes) t.kutu(o.x, y0, 1, h, c.g); else { t.kutu(o.x, y0, 2, h, sicak(c.i)); for (let j = 0; j < h; j++) for (let i = 2; i < 9; i++) if ((1 - i / 9) * (0.35 + yakin * 0.65) > BAYER[((y0 + j) & 3) * 4 + ((o.x + i) & 3)]) t.px(o.x + i, y0 + j, sicak(c.b)); }
  if (o.renk === 'tugla') for (const i of [0, o.w - 3]) { t.kutu(o.x + i, y0, 3, h, '#9a8488'); t.kutu(o.x + i, y0, 1, h, '#c8aca0'); }
  o.katlar.forEach((k, n) => {
    const ky = o.y - n * kh, ty = ky - kh;
    if (n > 0) { t.kutu(o.x, ky - 1, o.w, 1, o.renk === 'tugla' ? '#c8aca0' : c.i); t.kutu(o.x, ky, o.w, 1, c.g); }
    for (const [dx, tip, gw] of k.p || []) pencere(t, o.x + dx, ty + 6, gw || 7, 8, tip, c);
    if (k.kapi) kapi(t, o.x + k.kapi[0], ky, k.kapi[1], c);
    if (k.klima !== undefined) klima(t, o.x + k.klima, ty + 7);
    if (k.balkon) balkon(t, o.x + k.balkon[0], ky - 2, k.balkon[1], c, r, true);
    if (k.tente) { const [dx, g] = k.tente; for (let i = 0; i < g; i++) { const m = Math.floor(i / 3) % 2 ? '#f4e4c8' : '#d8483e'; t.kutu(o.x + dx + i, ty + 5, 1, 4 + (i % 3 === 1 ? 1 : 0), m); t.px(o.x + dx + i, ty + 5, Math.floor(i / 3) % 2 ? '#fffaea' : '#ff8468'); } t.kutu(o.x + dx, ty + 10, g, 1, c.k); }
    if (k.dukkan) dukkan(t, o.x + k.dukkan[0], ky, k.dukkan[1]);
  });
  for (const dx of o.boru || []) { t.kutu(o.x + dx, y0 + 2, 1, h - 3, '#d0b8b0'); t.kutu(o.x + dx + 1, y0 + 2, 1, h - 3, c.d); for (let j = 8; j < h - 4; j += 11) t.kutu(o.x + dx - 1, y0 + j, 3, 1, c.k); }
  // çatı
  const cx0 = o.x - 2, cw = o.w + yan + 3;
  if (o.cati === 'sac') sac(t, cx0, y0 + 1, cw, ton(o.catiRenk || '#9aa4b8', 0));
  else if (o.cati === 'kiremit') { const k = ton('#d8643a', 0); for (let j = 0; j < 6; j++) for (let i = j < 2 ? 2 : j < 4 ? 1 : 0; i < cw - (j < 2 ? 2 : j < 4 ? 1 : 0); i++) t.px(cx0 + i, y0 - 5 + j, j % 2 === 0 ? ((i + j) % 4 === 0 ? k.g : k.i) : (i + j) % 4 === 0 ? k.d : k.b); t.kutu(cx0, y0 + 1, cw, 1, '#1a1030'); }
  else { // düz teras: döşeme + parapet ya da demir filizi
    t.kutu(cx0, y0 - 2, cw, 3, '#a89094'); t.kutu(cx0, y0 - 2, cw, 1, '#e4c4ac'); t.kutu(cx0, y0 + 1, cw, 1, c.k);
    if (o.cati === 'korkuluk') { t.kutu(cx0, y0 - 8, cw, 1, '#d8b898'); for (let i = 0; i < cw; i += 3) t.kutu(cx0 + i, y0 - 7, 1, 5, '#4a3048'); }
    else for (const i of [1, Math.floor(cw / 2), cw - 4]) { t.kutu(cx0 + i, y0 - 6, 3, 4, '#a89094'); t.kutu(cx0 + i, y0 - 6, 1, 4, '#e4c4ac'); t.kutu(cx0 + i, y0 - 10, 1, 4, '#8a4a34'); t.kutu(cx0 + i + 2, y0 - 9, 1, 3, '#8a4a34'); }
  }
  return y0;
}
function dukkan(t, x, y, w) { // açık bakkal: raflar, kasalar
  t.kutu(x, y - 13, w, 13, '#ffd678'); t.kutu(x, y - 13, w, 2, '#fff2be'); t.kutu(x, y - 13, 1, 13, '#6a3a34'); t.kutu(x + w - 1, y - 13, 1, 13, '#6a3a34');
  for (const j of [10, 7]) { t.kutu(x + 1, y - j + 1, w - 2, 1, '#a8602e'); for (let i = 2; i < w - 2; i += 2) t.kutu(x + i, y - j - ((i % 3) ? 1 : 0), 1, 1 + ((i % 3) ? 1 : 0), ['#d8483e', '#3f9a6a', '#3f7ac0', '#f4e4c8'][(i * 5 + j) % 4]); }
  t.kutu(x + 1, y - 5, w - 2, 5, '#7a4228'); t.kutu(x + 1, y - 5, w - 2, 1, '#c87e44');
  for (let i = 2; i < w - 5; i += 6) { t.kutu(x + i, y - 4, 5, 4, '#a8602e'); t.kutu(x + i, y - 5, 5, 2, [['#e8a03c', '#f6c860'], ['#5a9a48', '#9ac060'], ['#d8483e', '#ff8468']][(i / 6 | 0) % 3][0]); for (let q = 0; q < 5; q += 2) t.px(x + i + q, y - 5, [['#e8a03c', '#f6c860'], ['#5a9a48', '#9ac060'], ['#d8483e', '#ff8468']][(i / 6 | 0) % 3][1]); }
}
// Renkli karo basamaklı merdiven: iki yanında alçak duvar; yukarı doğru daralır
function merdiven(t, x, w, alt, ust) {
  const KR = ['#e8b040', '#3aa8a0', '#d8584a', '#4a86cc', '#e8d2a4', '#e0708a'];
  const n = Math.floor((alt - ust) / 4);
  for (let k = 0; k < n; k++) {
    const y = alt - (k + 1) * 4, d = Math.round(k * 0.22), z = Math.min(0.5, k / n * 0.6), m = ton(KR[(k * 5 + x) % 6], z);
    t.kutu(x + d - 2, y, 2, 4, ton('#c8a08a', z).b); t.kutu(x + w - d, y, 2, 4, ton('#8a6a78', z).g);
    t.kutu(x + d, y, w - 2 * d, 1, ton('#f0d8b0', z).i); t.kutu(x + d, y + 1, w - 2 * d, 3, m.b); t.kutu(x + d, y + 3, w - 2 * d, 1, m.d);
    for (let i = (k % 2) * 2 + 1; i < w - 2 * d; i += 4) t.px(x + d + i, y + 2, m.i);
  }
}
// Ara sokak ağzı: karanlık geçit, içeride basamak ve ampul (yayalar buradan girip çıkar)
function gecit(t, a, b, ust) {
  for (let y = ust; y < SOKAK; y++) for (let x = a; x < b; x++) t.px(x, y, y - ust < 6 ? '#1a1034' : '#2a1a44');
  for (let k = 0; k < 5; k++) { t.kutu(a + 2, SOKAK - 4 - k * 4, b - a - 4 - Math.floor(k / 2), 1, k < 3 ? '#7a5468' : '#5a3e5c'); t.kutu(a + 2, SOKAK - 3 - k * 4, b - a - 4 - Math.floor(k / 2), 3, '#3a2450'); }
  t.kutu(a + 5, ust + 4, 1, 4, '#120a24'); t.kutu(a + 4, ust + 8, 3, 2, '#fff2be'); isit(t, a + 5, ust + 10, 9, 18, ILIK, 0.9, ust);
  t.kutu(a, ust, 1, SOKAK - ust, '#120a24'); t.kutu(a - 1, ust - 2, b - a + 2, 2, '#c8a08a'); t.kutu(a - 1, ust, b - a + 2, 1, '#120a24');
}
function direk(t, x, taban, ust, yon) { // elektrik direği + sokak lambası
  t.kutu(x, ust, 3, taban - ust, '#3a2440'); t.kutu(x, ust, 1, taban - ust, '#8a6468');
  t.kutu(x - 8, ust + 3, 19, 2, '#3a2440'); t.kutu(x - 8, ust + 3, 19, 1, '#8a6468'); t.kutu(x - 6, ust + 9, 15, 1, '#3a2440');
  for (const i of [-7, -3, 5, 9]) { t.kutu(x + i, ust + 1, 1, 2, '#d8c8c0'); }
  t.kutu(x + (yon > 0 ? -6 : 3), ust + 11, 6, 8, '#7a6a80'); t.kutu(x + (yon > 0 ? -6 : 3), ust + 11, 1, 8, '#b8a4a8'); t.kutu(x + (yon > 0 ? -6 : 3), ust + 14, 6, 1, '#4a3a58');
  const lx = x + 1 + yon * 11, ly = ust + 20;
  t.cizgi(x + 1, ly + 3, lx, ly, '#3a2440'); t.kutu(lx - 3, ly, 7, 2, '#4a3450'); t.kutu(lx - 2, ly + 2, 5, 1, '#fffbe0');
  for (let y = ly + 3; y < taban; y++) { const g = 3 + (y - ly) * 0.36; for (let i = -g; i <= g; i++) { const c = t.al(Math.round(lx + i), y); if (c && 0.42 * (1 - (y - ly) / (taban - ly) * 0.6) > BAYER[(y & 3) * 4 + (Math.round(lx + i) & 3)]) t.px(lx + i, y, kar(c, '#ffd890', 0.3)); } }
  isit(t, lx, taban + 1, 24, 7, '#ffd890', 0.9, taban, true);
}

// Uzak/orta yamaç: arkadan öne sıra sıra ev; z sisi, boy büyür
function yamac(t, r, n, o) {
  for (let x = o.x0; x <= o.x1; x++) { // toprak ve bitki dolgusu
    const y0 = Math.round(profil(n, x) + 5);
    for (let y = y0; y < SOKAK; y++) t.px(x, y, kar((x * 5 + y * 3) % 7 < 2 ? '#2c5340' : '#23304a', SIS, o.z0 * 0.7));
  }
  for (let s = 0; s < o.sira; s++) {
    const u = s / Math.max(1, o.sira - 1), z = Math.round((o.z0 + (o.z1 - o.z0) * u) * 6) / 6;
    for (let x = o.x0 - Math.floor(r() * 8); x < o.x1;) {
      const w = Math.round((o.w0 + (o.w1 - o.w0) * u) * (0.8 + r() * 0.5)), h = Math.round((o.h0 + (o.h1 - o.h0) * u) * (0.8 + r() * 0.55));
      const ust = profil(n, Math.max(o.x0, Math.min(o.x1, x + w / 2))), y = Math.round(ust + h * 0.9 + (SOKAK - ust) * u * 0.92 + r() * 4);
      if (r() < 0.93 && x + w <= o.x1 + 6) kucukEv(t, r, x, y, w, h, z);
      if (r() < (o.bitki || 0.16) && w > 7) cali(t, x + w - 3, y + 1, w * 0.7, h * 0.6, r);
      x += w + (r() < 0.3 ? 2 : 0);
    }
  }
}
function kucukEv(t, r, x, y, w, h, z) {
  const c = ton(RENK[Math.floor(r() * RENK.length)], z), y0 = y - h, yan = Math.max(1, Math.round(w * 0.2)), gun = kar('#ffd070', SIS, z * 0.3);
  t.kutu(x, y0, w - yan, h + 10, c.b); t.kutu(x + w - yan, y0, yan, h + 10, c.d); t.kutu(x, y0, 1, h, c.i);
  const cat = r();
  if (cat < 0.4) { const s = ton(r() < 0.5 ? '#a8b0c0' : '#c0603a', z); t.kutu(x - 1, y0 - 1, w + 1, w > 10 ? 3 : 2, s.b); t.kutu(x - 1, y0 - 1, w + 1, 1, s.i); if (w > 10) for (let i = 0; i < w; i += 3) t.kutu(x + i, y0, 1, 2, s.g); }
  else { t.kutu(x - 1, y0, w + 1, 1, kar('#e4c4ac', SIS, z * 0.7)); if (w > 9 && r() < 0.6) for (let i = 0; i < w; i += 3) t.kutu(x + i, y0 - 3, 1, 3, c.d); if (w > 9) t.kutu(x, y0 - 3, w - 1, 1, c.g); }
  t.kutu(x, y0 + (cat < 0.4 && w > 10 ? 2 : 1), w - 1, 1, c.g);
  if (w <= 8) { // çok uzak: tek piksellik ışıklar
    for (let j = 2; j < h - 1; j += 3) for (let i = 1; i < w - yan - 1; i += 3) t.kutu(x + i, y0 + j + 1, 1, 1, r() < 0.62 ? gun : c.d);
    return;
  }
  const pw = w > 15 ? 4 : 3, ph = w > 15 ? 5 : 4;
  for (let j = 4; j + ph < h; j += ph + 5) for (let i = 2; i + pw < w - yan; i += pw + 3) {
    const v = r(); if (v > 0.9) continue;
    t.kutu(x + i - 1, y0 + j - 1, pw + 2, ph + 2, c.g);
    if (v < 0.56) { t.kutu(x + i, y0 + j, pw, ph, gun); t.kutu(x + i, y0 + j, pw, 1, '#fff2be'); if (v < 0.25) t.kutu(x + i + 1, y0 + j, 1, ph, c.d); } else t.kutu(x + i, y0 + j, pw, ph, c.k);
    t.kutu(x + i - 1, y0 + j + ph, pw + 2, 1, c.i);
  }
  if (w > 12 && r() < 0.42) { const m = ton('#3f86d8', z), q = x + 2 + Math.floor(r() * (w - 10)); t.kutu(q, y0 - 6, 6, 5, m.b); t.kutu(q, y0 - 6, 1, 5, m.i); t.kutu(q + 4, y0 - 6, 2, 5, m.g); t.kutu(q, y0 - 7, 6, 1, m.i); }
  else if (w > 9 && r() < 0.4) { const q = x + 3 + Math.floor(r() * (w - 6)); t.kutu(q, y0 - 8, 1, 7, c.k); t.kutu(q - 2, y0 - 8, 5, 1, c.k); t.kutu(q - 1, y0 - 6, 3, 1, c.k); }
}

// Palet 256 sınırı: en seyrek renkler en yakın sık renge indirilir
function kisalt(t, n) {
  const say = new Map(); for (const c of t.d) if (c) say.set(c, (say.get(c) || 0) + 1);
  const sirali = [...say.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]); if (sirali.length <= n) return;
  // sık renkler + birbirinden uzak vurgular korunur
  const kal = [], uzak = (a, b) => { const p = ayir(a), q = ayir(b); return 2 * (p[0] - q[0]) ** 2 + 4 * (p[1] - q[1]) ** 2 + 3 * (p[2] - q[2]) ** 2; };
  for (let esik = 1400; kal.length < n && esik >= 0; esik = esik < 60 ? -1 : esik * 0.6) for (const c of sirali) { if (kal.length >= n) break; if (!kal.includes(c) && kal.every((k) => uzak(k, c) > esik)) kal.push(c); }
  const es = new Map(); for (const c of sirali) es.set(c, kal.reduce((a, k) => (uzak(k, c) < uzak(a, c) ? k : a), kal[0]));
  for (let i = 0; i < t.d.length; i++) if (t.d[i]) t.d[i] = es.get(t.d[i]);
}

// [x, taban, w, renk, çatı, kat sayısı, z, çatı üstü]
const UST = [
  [96, 316, 30, 'turuncu', 'sac', 2, 0.3, 't'], [134, 322, 28, 'gok', 'korkuluk', 2, 0.3, 'a'], [168, 318, 26, 'kirmizi', 'filiz', 1, 0.3, ''],
  [0, 312, 30, 'yesil', 'korkuluk', 2, 0.3, 't'], [36, 308, 26, 'krem', 'sac', 2, 0.3, 'c'], [66, 318, 26, 'mor', 'korkuluk', 2, 0.3, ''],
  [606, 320, 26, 'gok', 'sac', 1, 0.3, 'a'], [640, 312, 28, 'mor', 'korkuluk', 1, 0.3, 't'], [676, 316, 30, 'sari', 'sac', 2, 0.3, 'c'], [716, 312, 28, 'turk', 'filiz', 2, 0.3, 't'],
  [752, 308, 30, 'pembe', 'korkuluk', 2, 0.3, 'a'], [792, 314, 28, 'krem', 'sac', 2, 0.3, 't'], [830, 306, 30, 'turuncu', 'korkuluk', 2, 0.3, 't'], [868, 312, 28, 'mavi', 'sac', 2, 0.3, 'c'], [904, 306, 30, 'yesil', 'filiz', 2, 0.3, ''],
  [18, 346, 32, 'sari', 'filiz', 2, 0.14, 'a'], [60, 344, 30, 'gok', 'sac', 2, 0.14, 't'], [98, 350, 34, 'tugla', 'korkuluk', 2, 0.14, 't'], [140, 348, 32, 'pembe', 'sac', 2, 0.14, 'c'], [180, 346, 28, 'mavi', 'korkuluk', 1, 0.14, 'c'], 
  [578, 344, 30, 'turk', 'sac', 1, 0.14, ''], [620, 344, 32, 'kirmizi', 'korkuluk', 1, 0.14, 'a'], [660, 348, 34, 'tugla', 'filiz', 2, 0.14, 't'], [704, 350, 30, 'gok', 'sac', 2, 0.14, 'c'], [742, 348, 34, 'turuncu', 'korkuluk', 2, 0.14, 't'], [786, 346, 32, 'yesil', 'sac', 2, 0.14, 'a'], [826, 348, 34, 'sari', 'filiz', 2, 0.14, 't'], [870, 344, 30, 'pembe', 'korkuluk', 2, 0.14, ''], [908, 346, 34, 'mavi', 'sac', 2, 0.14, 'c'],
];
function perde(t, once, renk, u) { // once'den beri değişen pikselleri sise yaklaştırır (atmosfer perspektifi)
  const m = new Map();
  for (let i = 0; i < t.d.length; i++) if (t.d[i] !== once[i]) { const c = t.d[i]; if (!m.has(c)) m.set(c, kar(c, renk, u)); t.d[i] = m.get(c); }
}
function ustKademe(t, r) {
  let once = t.d.slice(), oncekiZ = UST[0][6];
  for (const [x, y, w, renk, cati, kat, z, ek] of UST) {
    if (z !== oncekiZ) { perde(t, once, '#a85a7c', 0.5); once = t.d.slice(); oncekiZ = z; }
    const katlar = [], sec = () => 'pkpippt'[Math.floor(r() * 7)];
    for (let k = 0; k < kat; k++) { const p = []; for (let a = 4; a + 7 < w; a += 10) if (r() < 0.9) p.push([a, sec()]); katlar.push(k && r() < 0.6 ? { p, balkon: [2, w - 5] } : { p }); }
    const ust = ev(t, r, { x, y, w, renk, cati, z: 0, katlar, kh: 19, ek: 2, yan: 4, dokuk: r() < 0.5 ? [[w - 8, 4 + Math.floor(r() * 12), 6, 6]] : [], boru: r() < 0.4 ? [w - 4] : [] });
    t.kutu(x, y, w + 4, 34, ton('#5a3c5c', 0).g); // temel istinadı: alttaki eve kadar iner
    for (let j = 2; j < 34; j += 4) t.kutu(x, y + j, w + 4, 1, ton('#5a3c5c', 0).d);
    if (ek === 't') tank(t, x + 3 + Math.floor(r() * (w - 14)), ust - 2, r() < 0.3); else if (ek === 'a') anten(t, x + 6, ust - 2, 11); else if (ek === 'c') canak(t, x + w - 6, ust - 9);
    if (r() < 0.4) cali(t, x + w - 6, y + 5, 14, 10, r);
  }
  for (const [a, b, c, d] of [[126, 292, 168, 300], [700, 288, 750, 284]]) ip(t, a, b, c, d, r, true);
  perde(t, once, '#9a5478', 0.3);
}

// Uzaktaki saat kuleli meydan yapısı (sol panelin odağı): güneş sağdan vurur
function saatKulesi(t, x, y) {
  const a = '#f2cfa4', b = '#c89a96', g = '#8a6482', d = '#64466c', c = '#a84e54', ci = '#e07a5c';
  const blok = (q, u, w, h) => { t.kutu(q, u, w, h, b); t.kutu(q, u, Math.ceil(w / 3), h, g); t.kutu(q + w - 3, u, 3, h, a); };
  blok(x - 17, y - 15, 34, 24); t.kutu(x - 19, y - 17, 38, 2, c); t.kutu(x - 19, y - 17, 38, 1, ci); t.kutu(x - 17, y - 15, 34, 1, d);
  for (const i of [-13, -6, 5, 12]) { t.kutu(x + i, y - 11, 3, 6, d); t.kutu(x + i, y - 10, 3, 5, '#ffd884'); t.kutu(x + i + 1, y - 10, 1, 5, '#c87a4a'); t.kutu(x + i - 1, y - 5, 5, 1, a); }
  blok(x - 5, y - 32, 11, 20); t.kutu(x - 6, y - 21, 13, 1, a); t.kutu(x - 6, y - 32, 13, 2, a); t.kutu(x - 6, y - 30, 13, 1, d);
  t.daire(x, y - 25, 3, '#fff2c8'); t.kutu(x, y - 27, 1, 3, '#4a2c50'); t.kutu(x, y - 25, 3, 1, '#4a2c50');
  t.kutu(x - 1, y - 18, 3, 5, '#ffd884'); t.kutu(x - 1, y - 19, 3, 1, d);
  for (let j = 0; j < 7; j++) { const q = Math.round(j * 0.9); t.kutu(x - q, y - 39 + j, q * 2 + 1, 1, c); t.kutu(x + Math.ceil(q / 3), y - 39 + j, q - Math.ceil(q / 3) + 1, 1, ci); }
  t.kutu(x, y - 43, 1, 4, d); t.px(x, y - 43, '#ffd884');
  cali(t, x - 26, y + 9, 12, 9, rng(5)); cali(t, x + 16, y + 9, 11, 8, rng(6));
}

function sahne() {
  const t = new Tuval(W, H), r = rng(42);
  // 1) Gök: gece moru -> gül -> kehribar ufuk
  t.gecis(0, 0, W, 380, [[0, '#0d1030'], [110, '#1a1a48'], [190, '#33265f'], [245, '#5c3474'], [285, '#93477c'], [312, '#cc6274'], [334, '#f08a60'], [352, '#ffbd6c'], [380, '#ffe09a']]);
  for (let i = 0; i < 260; i++) { const y = r() * r() * 290; t.px(r() * W, y, r() > 0.55 ? '#fff4dc' : '#a48cc8'); }
  for (const [x, y] of [[212, 60], [520, 120], [402, 218], [748, 74], [90, 150], [880, 160]]) { t.px(x, y, '#ffffff'); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) t.px(x + a, y + b, '#c8b0e8'); }
  // Batan güneş: sol panelin sağında, vadinin üstünde; bütün evlerin ışık yönünü belirler (GUN)
  const ay = 333;
  for (let j = -52; j <= 46; j++) for (let i = -64; i <= 64; i++) { const u = Math.hypot(i / 64, j / 52); if (u < 1) t.tara(GUN + i, ay + j, 0.72 * (1 - u), '#ffd890'); }
  t.daire(GUN, ay, 15, (i, j) => { const q = Math.hypot(i, j); return q > 13.6 ? '#ffd070' : j < -4 ? '#fffbe6' : j < 5 ? ((i + j) & 1 && j > 1 ? '#fff0b8' : '#fff6d0') : '#ffe898'; });
  // Bulut şeritleri
  for (const [cx, cy, cw, a, b] of [[250, 300, 90, '#8a3f78', '#e07a78'], [410, 312, 60, '#b45478', '#ffb084'], [352, 328, 54, '#d8706c', '#ffd094'], [560, 296, 110, '#7a3a78', '#d06c7c'], [690, 306, 70, '#a04c7a', '#f09480'], [800, 268, 100, '#5a3474', '#9a5488'], [120, 262, 110, '#553272', '#93507f'], [460, 262, 80, '#5a3474', '#a8588a'], [330, 210, 120, '#3a2a62', '#5f4080'], [640, 190, 140, '#33265c', '#584078'], [900, 220, 90, '#3a2a62', '#66447f']]) {
    for (let i = 0; i < cw; i++) { const u = i / cw, h = Math.round(4 * Math.sin(u * Math.PI) * (0.6 + 0.4 * Math.sin(i * 0.5) ** 2)); t.kutu(cx - cw / 2 + i, cy - h, 1, h, a); t.px(cx - cw / 2 + i, cy - h, b); if (i % 3) t.px(cx - cw / 2 + i, cy, b); }
  }
  // Kuşlar
  for (const [x, y] of [[398, 322], [408, 318], [417, 325], [588, 300], [598, 304]]) t.sprite(x, y, ['#...#', '.#.#.', '..#..'], { '#': '#3a2050' });
  // 2) Uzak dağlar + körfez ışıkları
  const d1 = [[0, 330], [120, 320], [260, 334], [330, 341], [362, 334], [384, 338], [410, 351], [440, 354], [462, 343], [486, 330], [512, 338], [560, 344], [960, 330]];
  for (let x = 0; x < W; x++) { const y0 = Math.round(profil(d1, x) + Math.sin(x * 0.4)); for (let y = y0; y < 380; y++) t.px(x, y, y === y0 ? '#e88a78' : (y - y0) / 26 + 0.1 > BAYER[(y & 3) * 4 + (x & 3)] ? '#a85a7e' : '#84487c'); }
  for (let x = 350; x < 500; x += 3) { const h = 2 + Math.floor(r() * 6); t.kutu(x, 361 - h, 2, h + 14, '#5a3a72'); if (r() < 0.8) t.px(x, 361 - h + 1 + Math.floor(r() * h), '#ffe6a0'); }
  // 3) Uzak yamaçlar
  yamac(t, r, [[0, 236], [90, 262], [170, 300], [236, 322], [300, 340], [366, 352]], { x0: 0, x1: 366, sira: 9, w0: 6, w1: 11, h0: 5, h1: 8, z0: 1, z1: 0.65, bitki: 0.1 });
  yamac(t, r, [[500, 352], [548, 326], [606, 302], [660, 270], [724, 236], [800, 214], [880, 224], [960, 206]], { x0: 500, x1: 960, sira: 12, w0: 6, w1: 11, h0: 5, h1: 8, z0: 1, z1: 0.6, bitki: 0.1 });
  // 4) Orta yamaçlar (önce ince bir sis)
  for (let y = 326; y < SOKAK; y++) for (let x = 0; x < W; x++) if (x < 366 || x > 500) t.tara(x, y, 0.2, '#b86a80');
  yamac(t, r, [[0, 298], [110, 312], [180, 322], [240, 327], [300, 332], [352, 346], [388, 358]], { x0: 0, x1: 388, sira: 3, w0: 13, w1: 19, h0: 11, h1: 17, z0: 0.8, z1: 0.5 });
  yamac(t, r, [[484, 356], [520, 340], [560, 326], [640, 318], [720, 322], [800, 306], [960, 296]], { x0: 484, x1: 960, sira: 3, w0: 13, w1: 19, h0: 11, h1: 17, z0: 0.8, z1: 0.5 });
  // 4b) Üst kademe: kahraman evlerin arkasında yamaca yaslanmış ikinci ve üçüncü sıra
  ustKademe(t, r);
  saatKulesi(t, 243, 359);
  // 5) Kahraman evler. Geçit ağızları F.BOLGELER ile aynı x'lerde.
  const E = (o) => ev(t, r, Object.assign({ y: SOKAK }, o)), K = SOKAK;
  // -- pencere dışına taşan sol kanat (geniş ekran)
  E({ x: 2, w: 34, renk: 'mavi', cati: 'sac', katlar: [{ p: [[4, 'p'], [24, 'k']], kapi: [13, '#c85a3a'] }, { p: [[5, 'i'], [20, 'p']] }] });
  merdiven(t, 45, 14, K, 322);
  E({ x: 62, w: 30, renk: 'pembe', cati: 'korkuluk', katlar: [{ p: [[4, 'p'], [18, 't']] }, { p: [[4, 'k'], [18, 'p']], balkon: [14, 14] }] }); tank(t, 66, K - 46);
  E({ x: 100, w: 40, renk: 'yesil', cati: 'sac', catiRenk: '#b8683c', katlar: [{ kapi: [4, '#3a6ab0'], p: [[16, 'p'], [29, 'i']] }] }); ip(t, 100, K - 34, 146, K - 38, r, true);
  // -- sol panel
  gecit(t, F.BOLGELER[0].a, F.BOLGELER[0].a + 13, K - 34);
  E({ x: 164, w: 36, renk: 'sari', cati: 'korkuluk', yan: 4, katlar: [{ kapi: [4, '#2f8a80'], p: [[16, 'p'], [27, 'k', 6]] }, { p: [[4, 'i'], [15, 'p']], klima: 26, balkon: [2, 22] }], dokuk: [[27, 26, 7, 8]], boru: [24] });
  tank(t, 167, K - 46); anten(t, 194, K - 46, 13);
  merdiven(t, 206, 14, K, 316); t.kutu(203, K - 13, 1, 13, '#4a3048'); saksi(t, 201, K - 1); saksi(t, 220, K - 1);
  E({ x: 225, w: 32, renk: 'turk', cati: 'sac', yan: 4, kh: 23, katlar: [{ p: [[4, 'p'], [14, 'i']], kapi: [23, '#d8a040'] }], ek: 1 });
  E({ x: 265, w: 38, renk: 'tugla', cati: 'filiz', yan: 5, katlar: [{ kapi: [6, '#4a78b8'], p: [[18, 'i'], [28, 'p', 6]] }, { p: [[6, 'k'], [17, 'p'], [27, 'p', 6]] }] }); tank(t, 286, K - 46, true);
  E({ x: 312, w: 37, renk: 'pembe', cati: 'korkuluk', yan: 3, katlar: [{ p: [[4, 'k'], [15, 'p']], kapi: [26, '#3a8a5a'], klima: undefined }, { p: [[4, 'p'], [15, 't'], [26, 'k']], balkon: [2, 32] }] });
  ip(t, 312, K - 60, 349, K - 57, r, true); t.kutu(312, K - 61, 1, 16, '#3a2440'); t.kutu(349, K - 58, 1, 13, '#3a2440');
  gecit(t, F.BOLGELER[0].b - 13, F.BOLGELER[0].b, K - 32);
  // seyir terası: alçak duvar, bitkiler; arkada vadi, ay ve körfez
  cali(t, 366, K - 6, 22, 15, r); cali(t, 456, K - 6, 24, 16, r); cali(t, 388, K - 7, 66, 6, r);
  t.kutu(366, K - 9, 114, 9, '#8a6078'); t.kutu(366, K - 10, 114, 2, '#e8bc98'); t.kutu(366, K - 8, 114, 1, '#4a3058');
  for (let x = 370; x < 478; x += 9) { t.kutu(x, K - 6, 5, 4, '#5a3c62'); t.kutu(x, K - 6, 5, 1, '#3a2448'); } t.kutu(366, K - 1, 114, 1, '#4a3058');
  // -- sağ panel
  cali(t, 482, K, 11, 20, r);
  gecit(t, F.BOLGELER[1].a, F.BOLGELER[1].a + 13, K - 34);
  E({ x: 508, w: 42, renk: 'mavi', cati: 'sac', catiRenk: '#c0683a', yan: 4, katlar: [{ dukkan: [3, 25], tente: [1, 29], p: [], kapi: [32, '#e0b050'] }, { p: [[4, 'p'], [16, 'k'], [29, 'p', 9]], klima: undefined }], dokuk: [[24, 9, 5, 9]] });
  canak(t, 512, K - 54); anten(t, 543, K - 50, 11);
  E({ x: 557, w: 34, renk: 'turuncu', cati: 'korkuluk', yan: 4, kh: 23, katlar: [{ p: [[4, 'p'], [24, 'i']], kapi: [13, '#3a5a9a'] }] }); tank(t, 560, K - 25); ip(t, 573, K - 35, 595, K - 33, r, true); t.kutu(573, K - 36, 1, 11, '#3a2440'); t.kutu(595, K - 34, 1, 10, '#3a2440');
  merdiven(t, 599, 15, K, 314); saksi(t, 595, K - 1); saksi(t, 615, K - 1);
  E({ x: 620, w: 34, renk: 'krem', cati: 'kiremit', yan: 4, katlar: [{ p: [[4, 'p'], [24, 'p']], kapi: [13, '#a83c3a'] }, { p: [[5, 'k'], [20, 'p', 9]] }], dokuk: [[22, 26, 9, 6]] });
  E({ x: 661, w: 32, renk: 'yesil', cati: 'sac', yan: 3, kh: 20, katlar: [{ kapi: [4, '#8a5aa8'], p: [[17, 't', 9]] }, { p: [[4, 'p'], [20, 'i']] }] }); canak(t, 688, K - 50);
  gecit(t, F.BOLGELER[1].b - 13, F.BOLGELER[1].b, K - 34);
  E({ x: 712, w: 40, renk: 'mor', cati: 'korkuluk', yan: 5, katlar: [{ p: [[4, 'p'], [29, 'i']], kapi: [16, '#e0a040'] }], dokuk: [[2, 13, 6, 6]] });
  ip(t, 714, K - 40, 755, K - 36, r, true); t.kutu(713, K - 41, 1, 18, '#3a2440'); t.kutu(755, K - 37, 1, 14, '#3a2440');
  E({ x: 762, w: 38, renk: 'kirmizi', cati: 'filiz', yan: 5, katlar: [{ p: [[4, 'k'], [27, 'p']], kapi: [15, '#4aa090'] }, { p: [[4, 'p', 9], [18, 'i'], [28, 'p']], balkon: [1, 16] }, ] }); tank(t, 780, K - 46);
  cali(t, 806, K, 18, 12, r); muz(t, 812, K - 1, 30);
  // -- sağ kanat (geniş ekran)
  E({ x: 830, w: 36, renk: 'turk', cati: 'korkuluk', katlar: [{ p: [[4, 'p'], [25, 'p']], kapi: [14, '#c85a3a'] }, { p: [[5, 'k'], [18, 'p', 9]] }] });
  merdiven(t, 876, 14, K, 318);
  E({ x: 895, w: 34, renk: 'sari', cati: 'sac', katlar: [{ kapi: [4, '#7a4aa0'], p: [[17, 'p', 9]] }, { p: [[5, 't'], [20, 'p']] }] });
  E({ x: 937, w: 30, renk: 'pembe', cati: 'korkuluk', katlar: [{ p: [[4, 'p'], [16, 'k']] }] });
  // Kablolar (sarkan demetler) ve direkler
  const kablo = (x0, y0, x1, y1, s) => { for (let x = x0; x <= x1; x++) { const u = (x - x0) / (x1 - x0); t.px(x, y0 + (y1 - y0) * u + s * 4 * u * (1 - u), '#20143a'); } };
  for (const [a, b] of [[0, 9], [6, 15]]) { kablo(0, 300 + a, 381, 319 + a, b); kablo(392, 319 + a, 702, 316 + a, b); kablo(712, 316 + a, 960, 300 + a, b); }
  kablo(392, 325, 512, 330, 9); kablo(592, 330, 702, 322, 7); kablo(712, 322, 768, 326, 3);
  direk(t, 385, K, 314, 1); direk(t, 706, K, 311, 1); direk(t, 146, K, 312, -1);
  // 6) Üst sokak kaldırımı + boyalı istinat duvarı
  t.kutu(0, K, W, 1, '#f0cba4'); t.kutu(0, K + 1, W, 2, '#b08a90'); t.kutu(0, K + 3, W, 1, '#3a2450');
  for (let x = 6; x < W; x += 13) t.kutu(x, K, 1, 3, '#7a5a74');
  const du = K + 4, da = YOL - 18; // duvar üst/alt
  for (let y = du; y < da; y++) for (let x = 0; x < W; x++) { const s = Math.floor((y - du) / 4), i = (x + (s & 1) * 5) % 11; t.px(x, y, (y - du) % 4 === 3 || i === 10 ? '#4a3158' : (Math.floor((x + (s & 1) * 5) / 11) * 7 + s * 5) % 6 === 0 ? '#80607c' : '#6c4c6e'); }
  // duvar resimleri: soyut dalga, güneş, uçurtma, ev motifleri
  const resim = (x0, w, f) => { for (let y = du + 1; y < da - 1; y++) for (let x = x0; x < x0 + w; x++) { const c = f(x - x0, y - du - 1); if (c && (x * 7 + y * 13) % 29) t.px(x, y, ton(c, 0.12).b); } };
  const dh = da - du - 2;
  resim(228, 74, (x, y) => { const d = Math.hypot(x - 37, (y - dh) * 1.1); return d < 6 ? '#ffd24a' : d < 9 ? '#f08a38' : (Math.floor(Math.atan2(y - dh, x - 37) * 5 + 20) & 1) ? '#2f9a9a' : '#245a8a'; });
  resim(396, 72, (x, y) => { const v = y - dh / 2 - Math.sin(x * 0.2) * 4; return v < -3 ? '#e8b040' : v < 1 ? '#d8584a' : v < 4 ? '#e8d2a4' : '#3a86b8'; });
  resim(556, 60, (x, y) => { const m = x % 12, tepe = Math.abs(m - 6) * 0.8; return y < tepe ? '#33265f' : m === 6 && y > dh - 4 ? '#33265f' : y < tepe + 1.5 ? '#f4e4c8' : ['#e0708a', '#3aa8a0', '#e8b040', '#4a86cc', '#e8823c'][Math.floor(x / 12)]; });
  resim(724, 76, (x, y) => { const a = (x + y) % 19, b = (x - y + 95) % 19; return Math.abs(a - 9) + 0 < 2 ? '#e8b040' : Math.abs(b - 9) < 2 ? '#d8584a' : (Math.floor((x + y) / 19) + Math.floor((x - y + 95) / 19)) & 1 ? '#3aa8a0' : '#24507a'; });
  resim(40, 70, (x, y) => (Math.sin(x * 0.18) * 4 + dh / 2 > y ? '#e8823c' : '#3a7ab0'));
  resim(850, 70, (x, y) => (Math.sin(x * 0.22) * 4 + dh / 2 > y ? '#e0708a' : '#3aa8a0'));
  // duvar içi atölyeler: kepenk, demir kapı, tezgâh penceresi
  const kepenk = (x, w, renk, acikMi) => { const m = ton(renk, 0.05); t.kutu(x - 1, du + 1, w + 2, da - du - 1, '#2a1a40'); t.kutu(x - 2, du + 1, w + 4, 1, '#d8b090'); for (let y = du + 2; y < da; y++) t.kutu(x, y, w, 1, (y - du) % 2 ? m.b : m.g); t.kutu(x, du + 2, 1, da - du - 2, m.i); if (acikMi) { t.kutu(x, du + 6, w, da - du - 6, '#ffd678'); t.kutu(x, du + 6, w, 1, '#c87e44'); t.kutu(x + 2, da - 4, w - 6, 1, '#7a4228'); t.kutu(x + 3, da - 3, 1, 3, '#7a4228'); t.kutu(x + w - 7, da - 3, 1, 3, '#7a4228'); t.kutu(x + 4, da - 6, 3, 2, '#c8382e'); t.kutu(x + 9, da - 5, 4, 1, '#5a6a8a'); isit(t, x + w / 2, da + 5, w * 0.9, 9, '#ffd890', 0.8, da + 3, true); } else { t.kutu(x + w / 2 - 1, da - 3, 3, 1, '#f0d8b0'); } };
  kepenk(160, 22, '#4a86cc', false); kepenk(188, 26, '#c8703a', true); kepenk(318, 24, '#7fae4a', false); kepenk(350, 18, '#c84a42', false);
  kepenk(498, 24, '#e8b040', false); kepenk(528, 20, '#9a6cc0', false); kepenk(656, 26, '#3aa8a0', true); kepenk(690, 22, '#d8708a', false); kepenk(806, 22, '#4a86cc', false); kepenk(128, 20, '#c84a42', false); kepenk(8, 24, '#e8b040', false); kepenk(926, 24, '#7fae4a', false);
  // sarkan bitkiler, gider boruları
  for (const x of [168, 196, 312, 340, 378, 486, 530, 632, 680, 706, 812, 24, 120, 836, 936]) { const L = 5 + Math.floor(r() * 7); for (let i = 0; i < 9; i++) { const q = Math.round(L * (1 - Math.abs(i - 4) / 6)); for (let j = 0; j < q; j++) t.px(x + i, K + 2 + j, (i + j) % 3 === 0 ? YAP[3] : (i + j) % 2 ? YAP[2] : YAP[1]); } }
  for (const x of [216, 480, 648, 822]) { t.kutu(x, du + 5, 5, 4, '#2a1a40'); t.kutu(x, du + 5, 5, 1, '#c8a08a'); t.kutu(x + 2, du + 9, 1, da - du - 9, '#4a6a8a'); }
  // duvar gölgede kalır: öndeki motor ve maskotlar öne çıksın
  for (let y = du; y < da; y++) for (let x = 0; x < W; x++) t.px(x, y, kar(t.al(x, y), '#2a1a48', y < du + 3 ? 0.45 : 0.3));
  // 7) Parke yol
  t.kutu(0, da, W, 1, '#d8b090'); t.kutu(0, da + 1, W, 1, '#8a6880'); t.kutu(0, da + 2, W, 1, '#1e1434');
  // asfalt: iri taneli doku, yama, çatlak, aşınmış şerit çizgisi, oluk taşı
  for (let y = da + 3; y < YOL + 5; y++) for (let x = 0; x < W; x++) {
    const v = (x * 37 + y * 91 + ((x * y) % 13) * 7) % 53, u = (y - da - 3) / (YOL + 2 - da);
    t.px(x, y, v < 2 ? '#6a5680' : v < 5 ? '#33264e' : u + 0.2 > BAYER[(y & 3) * 4 + (x & 3)] ? '#463662' : '#3c2e58');
  }
  for (let x = 0; x < W; x++) { const m = x % 9; t.kutu(x, da + 3, 1, 2, m === 8 ? '#2a1c40' : '#745478'); if (m !== 8) t.px(x, da + 3, '#94708c'); }
  for (const [x, y, w, h] of [[150, 401, 26, 6], [300, 405, 40, 5], [455, 400, 22, 7], [600, 404, 34, 6], [770, 400, 28, 7], [60, 402, 30, 6], [900, 404, 30, 6]]) { t.kutu(x, y, w, h, '#372a50'); t.kutu(x, y, w, 1, '#574670'); t.kutu(x, y + h - 1, w, 1, '#2a1c40'); }
  for (const [x, y, n] of [[210, 402, 30], [366, 409, 26], [508, 403, 34], [660, 410, 30], [812, 404, 36], [30, 408, 26]]) { let q = y; for (let i = 0; i < n; i++) { if (r() < 0.35) q += r() < 0.5 ? 1 : -1; t.px(x + i, q, '#221636'); if (i % 9 === 4) t.kutu(x + i, q, 1, 3, '#221636'); } }
  for (let x = 10; x < W; x += 34) for (let i = 0; i < 18; i++) for (let j = 0; j < 2; j++) if ((i * 7 + j * 3 + x) % 11 > 1) t.px(x + i, YOL - 8 + j, j ? '#a87c4c' : '#e0b060');
  for (const [x, w] of [[250, 15], [548, 19], [744, 13], [96, 14], [930, 15]]) for (let j = -2; j <= 2; j++) { // gökyüzünü yansıtan su birikintisi
    const g = Math.round(w * Math.sqrt(1 - (j / 2.6) ** 2)) - (j * j * 3 + x) % 3; t.kutu(x - g, YOL - 2 + j, g * 2, 1, ['#5a3e78', '#7a4a80', '#8e5080', '#7a4a80', '#4a3468'][j + 2]);
    if (j === 0) { t.kutu(x - g + 4, YOL - 2, 6, 1, '#c8687a'); t.kutu(x + 1, YOL - 2, 4, 1, '#e88a68'); } if (j === -1) t.kutu(x - 2, YOL - 3, 5, 1, '#c8687a');
  }
  for (const x of [330, 640]) { t.kutu(x - 7, YOL - 3, 15, 4, '#2a1c40'); t.kutu(x - 6, YOL - 3, 13, 1, '#8a6a8a'); for (let i = -5; i < 7; i += 3) t.kutu(x + i, YOL - 2, 1, 2, '#6a4a70'); }
  // sıcak ışık havuzları: ateş başı, lambalar, dükkan, kapılar
  isit(t, F.VARIL_X, K + 1, 40, 12, '#ff9a3c', 1, K, true); isit(t, F.VARIL_X, YOL - 8, 50, 9, '#ff8a3c', 0.5, da + 3, true);
  isit(t, 521, K + 1, 26, 8, '#ffd890', 0.9, K, true); for (const x of [397, 718, 134]) isit(t, x, YOL - 5, 36, 9, '#f0905a', 0.6, da + 3, true);
  // 8) Ön kaldırım ve arayüzün arkasında kalan ön duvar
  t.kutu(0, YOL + 5, W, 1, '#f0cba4'); t.kutu(0, YOL + 6, W, 3, '#9a7484'); t.kutu(0, YOL + 9, W, 1, '#2a1a40');
  const dv = duvar(); for (let y = YOL + 10; y < H; y++) for (let x = 0; x < W; x++) t.px(x, y, dv.al(x % 32, (y - YOL - 10) % 16));
  kisalt(t, 250);
  return t;
}
// Maskotların bastığı ön kaldırım (64x4; figür ölçeğiyle büyür)
function yol() {
  const t = new Tuval(64, 4);
  t.kutu(0, 0, 64, 1, '#f0cba4'); t.kutu(0, 1, 64, 1, '#b08a90'); t.kutu(0, 2, 64, 2, '#6c4c6e');
  for (let x = 0; x < 64; x += 16) { t.kutu(x, 0, 1, 4, '#4a3158'); t.kutu(x + 5, 1, 3, 1, '#d8b090'); t.kutu(x + 9, 2, 4, 1, '#80607c'); }
  return t;
}
// Kaldırım altı: koyu tuğla örgü, tek tük boyalı tuğla (32x16)
function duvar() {
  const t = new Tuval(32, 16);
  t.kutu(0, 0, 32, 16, '#1a1129');
  for (let s = 0; s < 4; s++) for (let i = -1; i < 4; i++) {
    const x = i * 8 + (s & 1) * 4, n = (i * 5 + s * 3 + 20) % 11, c = n === 2 ? '#3a2a4c' : n === 7 ? '#432a40' : '#2e2042';
    for (let a = 0; a < 7; a++) { const q = (x + a + 32) % 32; t.kutu(q, s * 4, 1, 3, a === 6 ? '#241834' : c); t.px(q, s * 4, a === 6 ? '#2e2042' : '#45305a'); }
  }
  return t;
}
// Üst çubuk şeridi: yığılı çatılar, su depoları, antenler; birkaç küçük ışık (160x21)
function serit() {
  const t = new Tuval(160, 21), r = rng(9), c = '#2a1c40';
  for (let x = 0; x < 160;) {
    const w = 8 + Math.floor(r() * 9), h = 4 + Math.floor(r() * 7), g = Math.min(w, 160 - x);
    t.kutu(x, 21 - h, g, h, c); t.kutu(x, 21 - h, g, 1, '#4a3050');
    const v = r(); if (v < 0.35 && w > 10) { t.kutu(x + 3, 21 - h - 4, 5, 4, c); t.kutu(x + 3, 21 - h - 4, 5, 1, '#4a3050'); } else if (v < 0.6) { t.kutu(x + 4, 21 - h - 5, 1, 5, c); t.kutu(x + 2, 21 - h - 5, 5, 1, c); }
    if (h > 6 && r() < 0.5) t.kutu(x + 2 + Math.floor(r() * (g - 4)), 21 - h + 3, 1, 2, '#a86a34');
    x += w;
  }
  return t;
}
// Köşe süsü: iki cıvatalı düz demir köşebent (11x11, sol üst)
function kose() {
  const t = new Tuval(11, 11);
  t.sprite(0, 0, ['aaaaaaaaaaa', 'abbbbbbbbbc', 'abpdbbbpdbc', 'abdbbbbdbbc', 'abbbccccccc', 'abbbc......', 'abbbc......', 'abpdc......', 'abdbc......', 'abbbc......', 'acccc......'], { a: '#b8a0a0', b: '#6a5468', c: '#2e2040', p: '#f0dcc8', d: '#3a2a48' });
  return t;
}
// Kasetçalar (72x40): calar=true iken gösterge ışıkları ve hoparlör halkası yanar
function kasetcalar(calar) {
  const t = new Tuval(72, 40), G = '#1a1030', b = '#c8503a', bi = '#f08a5c', bd = '#7a2e38', K = '#e8d8cc';
  t.kutu(10, 0, 52, 2, K); t.kutu(10, 2, 52, 1, '#8a7484'); t.kutu(10, 0, 3, 8, K); t.kutu(59, 0, 3, 8, '#a8909a'); t.kutu(24, 0, 24, 3, '#3a2a48'); // sap
  t.kutu(0, 7, 72, 32, G); t.kutu(1, 8, 70, 30, b); t.kutu(1, 8, 70, 2, bi); t.kutu(1, 8, 1, 30, bi); t.kutu(1, 35, 70, 3, bd); t.kutu(69, 9, 2, 29, bd);
  t.kutu(4, 38, 6, 2, G); t.kutu(62, 38, 6, 2, G); t.cizgi(56, 7, 66, 0, K); t.px(66, 0, '#ffffff');
  for (const x of [15, 56]) t.daire(x, 23, 11, (i, j) => { const d = Math.hypot(i, j); return d > 10.4 ? (i + j < 0 ? K : '#8a7484') : d > 9 ? G : d > 7.6 && calar ? '#f0a03a' : d < 2.2 ? '#c8a890' : d < 3.4 ? '#3a2a48' : (i + j) % 2 === 0 ? '#5a4668' : '#33244a'; });
  t.kutu(28, 11, 16, 6, G); for (let i = 0; i < 7; i++) { const h = calar ? [2, 4, 3, 4, 1, 3, 2][i] : 1; t.kutu(29 + i * 2, 16 - h, 1, h, calar ? (h > 3 ? '#ff5a4a' : '#6ad08a') : '#4a5a58'); }
  t.kutu(28, 19, 16, 11, G); t.kutu(29, 20, 14, 9, '#4a3a5c'); t.kutu(30, 21, 12, 6, '#f0dcb8'); t.kutu(30, 21, 12, 2, '#3aa8a0'); for (const x of [33, 39]) { t.daire(x, 25, 1, '#2a1c40'); t.px(x, 25, calar ? '#ffc27a' : '#f0dcb8'); } t.kutu(32, 28, 8, 1, '#2a1c40'); // kaset
  for (let i = 0; i < 5; i++) { t.kutu(28 + i * 3 + (i > 2 ? 1 : 0), 32, 2, 2, i === 1 && calar ? '#ffc65a' : K); t.kutu(28 + i * 3 + (i > 2 ? 1 : 0), 34, 2, 1, '#6a5468'); }
  t.sprite(4, 10, ['#.#.#'], { '#': '#ffc65a' }); t.kutu(48, 10, 3, 2, calar ? '#6ad08a' : '#4a5a58');
  return t;
}
// Müzik sekmesi için ek ikonlar (yalnız bu tema)
const IKON_EK = {
  karistir: ['........#..', '###.....##.', '####...####', '...#+.####.', '....+##.#..', '....+......', '....##+.#..', '...#.+####.', '####...####', '###.....##.', '........#..'],
  tekrar: ['.......#...', '.......##..', '.#########.', '##.....##..', '#......#...', '#.........+', '...+......+', '..++.....++', '.+++++++++.', '..++.......', '...+.......'],
  tekrarbir: ['.......#...', '.......##..', '.#########.', '##.....##..', '#...+..#...', '#..++.....+', '....+.....+', '..+.+....++', '.+++++++++.', '..++.......', '...+.......'],
  radyo: ['........#..', '......##...', '....##.....', '.#########.', '#.........#', '#.+++.###.#', '#+++++....#', '#+++++.##.#', '#.+++..##.#', '#.........#', '.#########.'],
};
module.exports = { sahne, yol, duvar, serit, kose, kasetcalar, IKON_EK };
