'use strict';
// Orta Dünya sahnesi: altın saat; karlı dağlar, ak hisar, taş köprü, yuvarlak kapılı tepe evleri, işaret kulesi.
const { Tuval, rng } = require('./canvas');
const W = 640, H = 360;

function sirt(noktalar, x) {
  for (let i = 0; i < noktalar.length - 1; i++) {
    const [x0, y0] = noktalar[i], [x1, y1] = noktalar[i + 1];
    if (x >= x0 && x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return H;
}

// Karlı dağ: ışıklı (sağ/sol güneşe bakan) yüz, gölge yüz, kırık kar çizgisi
function dag(t, tx, ty, taban, genis, r, isikYon) {
  const kir = [];
  let k = 0;
  for (let y = ty; y <= taban; y++) { k += Math.round((r() - 0.5) * 2.4); kir[y] = k; }
  for (let y = ty; y <= taban; y++) {
    const u = (y - ty) / (taban - ty), yari = Math.round(u * genis + (y % 3 === 0 ? 1 : 0));
    for (let i = -yari; i <= yari; i++) {
      const isik = (i - kir[y] * 0.8) * isikYon > 0;
      const kar = y - ty < 8 + ((Math.abs(i * 3 + y) % 5) - 2) + (isik ? 3 : 0);
      t.px(tx + i, y, kar ? (isik ? '#fff1c9' : '#a9b7a6') : isik ? '#93976f' : '#587262');
    }
  }
  for (let n = 0; n < genis * 1.2; n++) {
    const y = ty + 10 + Math.floor(r() * (taban - ty - 10)), i = Math.round((r() - 0.5) * 2 * ((y - ty) / (taban - ty)) * genis * 0.85);
    const isik = i * isikYon > 0;
    t.px(tx + i, y, isik ? '#b3ae7c' : '#4a6457'); t.px(tx + i + 1, y + 1, isik ? '#7d8463' : '#4a6457');
  }
}

function cam(t, x, taban, boy, c, acik) {
  for (let j = 0; j < boy; j++) {
    const kat = j % 4, yari = Math.floor((j / boy) * (boy * 0.3)) + (kat === 3 ? 1 : kat === 0 ? -1 : 0);
    for (let i = -Math.max(0, yari); i <= Math.max(0, yari); i++) t.px(x + i, taban - boy + j, i > 0 && kat === 3 ? acik : c);
  }
  t.kutu(x, taban, 1, 2, '#2a2318');
}

// Yuvarlak taçlı ağaç
function agac(t, x, taban, r, pal) {
  t.kutu(x - 1, taban - r, 3, r + 1, '#4b3622'); t.kutu(x + 1, taban - r, 1, r + 1, '#6e5030');
  for (const [dx, dy, k] of [[-r * 0.6, 2, 0.7], [r * 0.6, 2, 0.7], [0, -r * 0.3, 1]]) {
    const cr = Math.max(2, Math.round(r * k * 0.8));
    t.daire(Math.round(x + dx), Math.round(taban - r * 1.6 + dy), cr, (i, j) => (i * 0.7 - j > cr * 0.45 ? pal[2] : i - j < -cr * 0.5 ? pal[0] : (i * 5 + j * 3) % 7 === 0 ? pal[2] : pal[1]));
  }
}

const TAS = { a: '#f7e9c0', b: '#d8c594', c: '#a4966e', d: '#6f6a52', p: '#3b3a2e', y: '#ffd774' };
function burc(t, x, y, w, h, kovan) {
  t.kutu(x, y, w, h, TAS.b);
  t.kutu(x, y, Math.max(1, Math.round(w * 0.35)), h, TAS.c);
  t.kutu(x + w - Math.max(1, Math.round(w * 0.25)), y, Math.max(1, Math.round(w * 0.25)), h, TAS.a);
  if (kovan) for (let i = 0; i < w; i += 2) t.px(x + i, y - 1, i < w * 0.4 ? TAS.c : TAS.a);
  for (let j = 2; j < h; j += 3) t.px(x + ((j * 5) % Math.max(1, w - 1)), y + j, TAS.c);
}
function kulah(t, x, y, w, h, c1, c2) {
  for (let j = 0; j < h; j++) {
    const yari = ((j + 1) / h) * (w / 2);
    for (let i = Math.ceil(-yari); i <= Math.floor(yari); i++) t.px(x + i, y + j, i > 0 ? c2 : c1);
  }
}

// Ak hisar: kayalık üstünde üç kademe + baş kule + sancak
function hisar(t, x, taban) {
  for (let j = 0; j < 12; j++) for (let i = -29 - j; i <= 29 + j; i++) {
    const c = i > 12 + ((j * 7) % 9) ? '#8d8a62' : (i * 3 + j * 5) % 11 < 3 ? '#4c5d4c' : '#5f6f57';
    t.px(x + i, taban - 12 + j, c);
  }
  const y = taban - 12;
  burc(t, x - 27, y - 9, 54, 10, true);
  for (let i = -22; i <= 22; i += 11) { t.kutu(x + i, y - 5, 2, 3, TAS.p); }
  t.kutu(x - 3, y - 6, 6, 7, TAS.d); t.kutu(x - 2, y - 5, 4, 6, TAS.p); t.kutu(x - 1, y - 4, 2, 5, '#c98a3a');
  burc(t, x - 29, y - 14, 6, 15, true); kulah(t, x - 26, y - 20, 8, 5, '#2f5f53', '#4d8a6f');
  burc(t, x + 23, y - 14, 6, 15, true); kulah(t, x + 26, y - 20, 8, 5, '#2f5f53', '#4d8a6f');
  burc(t, x - 17, y - 18, 34, 9, true);
  for (let i = -12; i <= 12; i += 8) t.kutu(x + i, y - 14, 1, 3, i === 4 ? TAS.y : TAS.p);
  burc(t, x - 10, y - 26, 20, 8, true);
  t.kutu(x - 5, y - 23, 1, 3, TAS.y); t.kutu(x + 4, y - 23, 1, 3, TAS.p);
  burc(t, x - 4, y - 40, 8, 15, true);
  t.kutu(x - 1, y - 37, 1, 3, TAS.y); t.kutu(x + 1, y - 31, 1, 3, TAS.p);
  kulah(t, x, y - 49, 10, 8, '#2f5f53', '#4d8a6f');
  t.kutu(x, y - 53, 1, 5, TAS.d); t.kutu(x + 1, y - 53, 5, 2, '#c9503a'); t.kutu(x + 1, y - 51, 3, 1, '#8f3428');
}

// Yuvarlak kapılı tepe evi
function tepeEvi(t, x, taban, rx, ry, kapi, r) {
  for (let j = 0; j <= ry; j++) {
    const yari = Math.round(rx * Math.sqrt(Math.max(0, 1 - ((ry - j) / ry) ** 2)));
    for (let i = -yari; i <= yari; i++) {
      const ust = j < 2 || Math.abs(i) > yari - 1;
      t.px(x + i, taban - ry + j, ust ? '#a3b85a' : i > yari * 0.45 ? '#6f9a4c' : (i * 7 + j * 13) % 17 === 0 ? '#86a951' : '#4b7d43');
    }
  }
  const dy = taban - 6, kr = 5;
  t.daire(x, dy, kr + 1, (i, j) => ((i + j) % 3 === 0 ? '#8d8567' : '#c4b78c'));
  t.daire(x, dy, kr, (i) => (i === 0 ? kapi[2] : i > 0 ? kapi[1] : kapi[0]));
  t.px(x + 2, dy, '#ffe08a'); t.px(x + 2, dy + 1, '#c48a2e');
  for (const s of [-1, 1]) {
    const px = x + s * Math.round(rx * 0.55);
    t.daire(px, dy - 1, 3, '#7b5a34'); t.daire(px, dy - 1, 2, '#ffd774');
    t.kutu(px, dy - 3, 1, 5, '#7b5a34'); t.kutu(px - 2, dy - 1, 5, 1, '#7b5a34');
    t.kutu(px - 3, dy + 3, 7, 1, '#3f6b38'); t.px(px - 2, dy + 3, '#e2704f'); t.px(px, dy + 3, '#fff1c9'); t.px(px + 2, dy + 3, '#e2704f');
  }
  const bx = x + Math.round(rx * 0.3);
  t.kutu(bx, taban - ry - 4, 4, 6, '#9a7a52'); t.kutu(bx, taban - ry - 4, 1, 6, '#6e5434'); t.kutu(bx - 1, taban - ry - 5, 6, 1, '#c4a070');
  for (let k = 0; k < 7; k++) {
    const sx = bx + 1 + Math.round(Math.sin(k * 0.9) * 2) + k, sy = taban - ry - 7 - k * 2;
    t.px(sx, sy, '#e9dfb8'); if (k > 1) t.px(sx + 1, sy, '#d7cda5'); if (k > 3) t.px(sx, sy - 1, '#d7cda5');
  }
}

function kopru(t, x0, x1, y) {
  const n = 3, g = (x1 - x0) / n;
  for (let x = x0; x <= x1; x++) {
    const u = (x - x0) / (x1 - x0), ust = y - Math.round(Math.sin(u * Math.PI) * 5);
    const m = ((x - x0) % g) / g - 0.5, kemer = Math.round(Math.sqrt(Math.max(0, 0.2 - m * m)) * 20);
    for (let yy = ust; yy <= y + 9; yy++) {
      if (yy > y + 9 - kemer) continue;
      t.px(x, yy, yy === ust ? '#f0dfb0' : yy === ust + 3 ? '#7a7358' : (x * 3 + yy * 7) % 9 < 2 ? '#8f8767' : '#b9ab82');
    }
    if ((x - x0) % 4 === 0) t.kutu(x, ust - 2, 2, 2, '#d8c594');
  }
}

function sahne() {
  const t = new Tuval(W, H), r = rng(7);
  t.gecis(0, 0, W, 300, [[0, '#122029'], [60, '#1b3438'], [110, '#2f5450'], [150, '#5a7a5e'], [185, '#97975e'], [212, '#d3a552'], [232, '#f0c46c'], [262, '#ffe6a3']]);
  // Yıldızlar (üst gökyüzü)
  for (let i = 0; i < 60; i++) t.px(r() * W, r() * 95, r() > 0.5 ? '#f2e8cf' : '#8fa79b');
  // Güneş (sol panelin sağ yanında, köprünün üstünde) ve hale
  const gx = 288, gy = 232;
  for (let j = -44; j <= 34; j++) for (let i = -60; i <= 60; i++) {
    const d = Math.hypot(i, j * 1.2);
    if (d < 58) t.tara(gx + i, gy + j, 0.75 * (1 - d / 58), '#ffe6a3');
  }
  t.daire(gx, gy, 13, (i, j) => (i * i + j * j > 120 ? '#ffd774' : '#fff6d8'));
  // Bulut şeritleri
  for (const [cx, cy, cw, c1, c2] of [[70, 168, 46, '#c9a866', '#e9c986'], [190, 142, 60, '#7f8f68', '#a9a56e'], [372, 158, 54, '#a59c66', '#cdb476'], [560, 146, 70, '#8a9569', '#b3a96f'], [470, 178, 40, '#d0ac68', '#f0cf8c'], [250, 190, 36, '#dcb56a', '#f6da98']]) {
    for (let i = 0; i < cw; i++) {
      const h = 1 + Math.round(2.4 * Math.sin((i / cw) * Math.PI) + ((i * 7) % 5 < 2 ? 1 : 0));
      t.kutu(cx - cw / 2 + i, cy - h, 1, h, c1); t.px(cx - cw / 2 + i, cy, c2);
    }
  }
  // Uzak kartallar
  for (const [x, y] of [[215, 205], [228, 199], [404, 214], [492, 204], [120, 150], [510, 128]]) {
    t.sprite(x, y, ['#...#', '.#.#.', '..#..'], { '#': '#2d3a30' });
  }
  // Karlı dağlar (güneş ortada: soldakilerin sağı, sağdakilerin solu ışıklı)
  for (const [x, y, g, y2] of [[30, 196, 52, 1], [88, 208, 40, 1], [205, 213, 40, 1], [168, 222, 34, 1], [340, 216, 40, -1], [388, 206, 48, -1], [455, 212, 46, -1], [590, 198, 56, -1], [505, 220, 38, -1], [640, 208, 44, -1]]) dag(t, x, y, 268, g, r, y2);
  // Vadi sisi
  for (let y = 248; y < 266; y++) for (let x = 0; x < W; x++) t.tara(x, y, 0.55 * (1 - Math.abs(y - 257) / 9), '#e8cf90');
  // Orta tepeler
  const orta = [[0, 252], [50, 258], [100, 250], [150, 262], [215, 256], [262, 266], [318, 264], [360, 256], [430, 262], [480, 252], [525, 246], [580, 254], [640, 248]];
  for (let x = 0; x < W; x++) {
    const y0 = Math.round(sirt(orta, x) + Math.sin(x * 0.21));
    for (let y = y0; y < 300; y++) t.px(x, y, y < y0 + 2 ? '#a9ad5c' : (x * 5 + y * 11) % 13 === 0 ? '#7f9a52' : '#5e8650');
  }
  for (let i = 0; i < 46; i++) {
    const x = Math.round(r() * W); if ((x > 116 && x < 196) || (x > 255 && x < 420) || (x > 500 && x < 535)) continue;
    cam(t, x, Math.round(sirt(orta, x)) + 5, 8 + Math.round(r() * 6), '#3b6547', '#7f9a52');
  }
  hisar(t, 146, 270);
  // İşaret kulesi (sağ panel, tepe üstünde) ve ateşi
  burc(t, 511, 222, 11, 28, false); burc(t, 508, 217, 17, 6, true);
  t.kutu(515, 228, 2, 4, TAS.y); t.kutu(515, 239, 2, 4, TAS.p);
  for (let j = 0; j < 9; j++) { const g = [0, 1, 1, 2, 3, 3, 4, 4, 3][j]; for (let i = -g; i <= g; i++) t.px(516 + i + (j < 3 ? 1 : 0), 207 + j, Math.abs(i) < g - 1 ? '#fff1c9' : j < 4 ? '#f08a38' : '#ffb84a'); }
  t.kutu(511, 215, 11, 2, '#4a3a28');
  // Yakın çayır
  const yakin = [[0, 270], [60, 266], [110, 270], [180, 272], [246, 270], [326, 270], [345, 270], [410, 272], [470, 268], [540, 264], [600, 270], [640, 266]];
  for (let x = 0; x < W; x++) {
    const y0 = Math.round(sirt(yakin, x));
    for (let y = y0; y < 300; y++) t.px(x, y, y < y0 + 2 ? '#8fa84f' : (x * 7 + y * 5) % 11 === 0 ? '#5f8b46' : '#3c6a3d');
  }
  // Nehir ve köprü
  for (let y = 262; y < 300; y++) {
    const u = (y - 262) / 38, cx = 286 + Math.sin(u * 3) * 8, g = 12 + u * 40;
    for (let x = Math.round(cx - g); x <= cx + g; x++) t.px(x, y, (Math.floor((x + y * 5) / 5) * 7 + y * 11) % 13 < 2 ? '#d9e8c9' : Math.abs(x - 288) < 9 && y % 2 ? '#ffd774' : (Math.floor((x + y * 3) / 6) * 5 + y * 7) % 9 < 3 ? '#5f9b93' : '#3f7a78');
  }
  kopru(t, 256, 322, 264);
  // Köy: yuvarlak kapılı üç tepe evi + patika + çit
  tepeEvi(t, 348, 276, 25, 17, ['#a8722a', '#e0a43e', '#7b4f1c'], r);
  tepeEvi(t, 396, 276, 24, 20, ['#2f6d5a', '#4fa083', '#1f4a3e'], r);
  tepeEvi(t, 478, 276, 25, 16, ['#8f3b2c', '#cf6446', '#662519'], r);
  for (let x = 420; x < 454; x += 5) { t.kutu(x, 270, 1, 6, '#8a6a42'); t.kutu(x, 272, 5, 1, '#a98654'); }
  agac(t, 534, 276, 15, ['#2f5a37', '#4f8040', '#b0b254']);
  agac(t, 212, 276, 9, ['#2f5a37', '#4f8040', '#b0b254']);
  agac(t, 98, 276, 12, ['#2f5a37', '#4f8040', '#b0b254']);
  for (const [x, b] of [[8, 34], [22, 42], [36, 30], [50, 38], [66, 28], [80, 22], [556, 26], [570, 36], [584, 28], [600, 42], [616, 34], [630, 46]]) cam(t, x, 278, b, '#24452f', '#5b8046');
  // Alt toprak: arayüzün arkasında kalan koyu katman
  t.gecis(0, 280, W, 80, [[280, '#22402a'], [310, '#16281c'], [360, '#0f1914']]);
  for (let i = 0; i < 260; i++) { const x = r() * W, y = 282 + r() * 70; t.px(x, y, '#2f5636'); t.px(x, y + 1, '#1a3021'); }
  return t;
}

// Figürlerin bastığı çim+taş yol karosu (64x4; figür ölçeğiyle büyür)
function yol() {
  const t = new Tuval(64, 4), r = rng(3);
  t.kutu(0, 0, 64, 1, '#8fa84f'); t.kutu(0, 1, 64, 1, '#5c8742'); t.kutu(0, 2, 64, 2, '#4a3a26');
  for (let x = 0; x < 64; x++) { if (r() < 0.3) t.px(x, 0, '#c2c66a'); if (r() < 0.4) t.px(x, 1, '#3c6a3d'); if (r() < 0.35) t.px(x, 2, '#5c8742'); if (r() < 0.2) t.px(x, 3, '#6b5436'); }
  return t;
}
// Yolun altı: taş örgü duvar (32x16)
function duvar() {
  const t = new Tuval(32, 16);
  t.kutu(0, 0, 32, 16, '#1b1a13');
  for (let s = 0; s < 2; s++) for (const [x, w] of s ? [[0, 6], [7, 12], [20, 11]] : [[0, 11], [12, 9], [22, 9]]) {
    t.kutu(x, s * 8, w, 7, '#38362a'); t.kutu(x, s * 8, w, 1, '#4d4a38'); t.kutu(x + w - 1, s * 8, 1, 7, '#2b2a20'); t.kutu(x, s * 8 + 6, w, 1, '#2b2a20'); t.px(x + 3, s * 8 + 3, '#45432f');
  }
  return t;
}
// Üst çubuk şeridi: alacakaranlıkta sırtlar ve çamlar (160x21, alttan hizalı)
function serit() {
  const t = new Tuval(160, 21), r = rng(11);
  for (let x = 0; x < 160; x++) {
    const a = 8 + Math.round(3 * Math.sin((x / 160) * Math.PI * 4) + 2 * Math.sin((x / 160) * Math.PI * 10));
    for (let y = a; y < 21; y++) t.px(x, y, '#1b2f23');
  }
  for (let x = 4; x < 158; x += 5 + Math.floor(r() * 6)) cam(t, x, 21, 6 + Math.floor(r() * 6), '#22402d', '#2b4f36');
  t.kutu(0, 20, 160, 1, '#2f5636');
  return t;
}
// Köşe süsü: altın yaprak kıvrımı (11x11, sol üst)
function kose() {
  const t = new Tuval(11, 11);
  t.sprite(0, 0, ['oooooooooo.', 'oaaaaaaabo.', 'oabbbbbboo.', 'oaboooo....', 'oabobbo....', 'oaboboo....', 'oabooo.....', 'oabo.......', 'obbo.......', 'oooo.......', '...........'], { o: '#1a1509', a: '#f2d68f', b: '#c9963c' });
  return t;
}
module.exports = { sahne, yol, duvar, serit, kose };
