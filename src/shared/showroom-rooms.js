'use strict';
// Vitrin odaları: 4 özgün oda arka planı (somine, hippi, ortacag, saray). SAF modül; yalnız çizim yapar.
// Kural: yalnız ctx.fillStyle, ctx.fillRect ve ctx.globalAlpha kullanılır; sert piksel, gradyan, yumuşatma YOK.
// Rastgelelik YOK: hiçbir rastgele sayı üreteci kullanılmaz; serpinti ve desenler hash() ile (aynı girdi, aynı çıktı).
// Animasyon t parametresine bağlıdır; reduced=true ise t=0 kabul edilir (kare sabit kalır).
// Geometri showroom-art.js GEOM ile aynıdır: duvar 0..SK, supürgelik SK..HZ, zemin HZ..144, raf SHELF_Y=83.
// Oda yalnız KENDİ nesnelerini (şömine, kürk hali, minder, sütun, meşale, avize...) çizer.
// Vitrin yuvalarına (SLOTS) ve TV alanına eşya konmaz; eşyalar showroom-art.js tarafından sonradan çizilir.
// Node'da (module.exports) ve tarayıcıda (window.DCRooms) çalışır.
(function (g) {
  'use strict';

  // Veri (yalnız önizleme için): Node'da require, tarayıcıda window.DCVitrinData.
  let D = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { D = require('./showroom-data'); } catch (e) { D = null; }
  }
  if (!D) D = g.DCVitrinData;
  // Pencere dışı gökyüzü (showroom-window.js): Node'da require, tarayıcıda window.DCPencere (yoksa atlanır).
  let PN = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { PN = require('./showroom-window'); } catch (e) { PN = null; }
  }

  const GEOM = Object.freeze({ W: 256, H: 144, HZ: 92, SK: 88, SHELF_Y: 83, VASE_SHELF_Y: 58 });
  const IDS = Object.freeze(['somine', 'hippi', 'ortacag', 'saray']);
  const NAMES = Object.freeze({ somine: tr('Şömineli oda'), hippi: tr('Hippi odası'), ortacag: tr('Ortaçağ odası'), saray: tr('Saray odası') });
  // Animasyonlu bölgeler (kutular). Yalnız bu kutular içindeki çizimler t ile değişir.
  const ANIM = Object.freeze({
    somine: Object.freeze([{ x: 212, y: 50, w: 40, h: 42 }]),
    hippi: Object.freeze([{ x: 0, y: 0, w: 256, h: 88 }, { x: 0, y: 0, w: 8, h: 90 }]),
    ortacag: Object.freeze([{ x: 136, y: 36, w: 30, h: 30 }, { x: 0, y: 36, w: 26, h: 30 }, { x: 166, y: 10, w: 21, h: 30 }]),
    saray: Object.freeze([{ x: 112, y: 0, w: 33, h: 20 }, { x: 174, y: 12, w: 21, h: 27 }]),
  });

  // Pencereli odalarda dış gökyüzü: P.drawSky pencere çerçevesine (hole) ve zone dışına yazmaz.
  // theme: seçili tema (yalnız manzara türünü ve huzme rengini belirler; oda duvarı/eşyası etkilenmez).
  function sky(B, key, T, run, theme) {
    const P = PN || g.DCPencere;
    if (P && typeof P.drawSky === 'function') P.drawSky((x, y, c) => fr(B, x, y, 1, 1, c), key, theme, T, false, run);
  }
  // Zemin lekesi (pencerenin 4 camını gösteren eğik ışık, showroom-window.js zeminLeke): varsayılan odadakiyle
  // aynı kurallar; pencere konumu ve genişliğinden hizalanır. Çağrı: zemin ve hali çizildikten sonra, eşyalardan önce.
  function zeminLekesi(B, key, theme) {
    const P = PN || g.DCPencere;
    if (!P || typeof P.zeminLeke !== 'function' || typeof P.zeminGeometri !== 'function') return;
    const geo = P.zeminGeometri(key);
    if (!geo) return;
    P.zeminLeke((x, y, w, h, c, a) => withAlpha(B, a, () => fr(B, x, y, w, h, c)),
      { CX: geo.CX, HZ: GEOM.HZ, hw0: geo.hw0, style: P.beamStyle(key, theme) });
  }

  // Palet: her oda kendi tonları. colors ile yalnız geçerli #hex değerler üzerine yazılır.
  const PAL = Object.freeze({
    somine: Object.freeze({
      wall: '#8a5a30', wall2: '#74482a', seam: '#3f2612', floor: '#6a4028', floor2: '#5e381f',
      trim: '#2b1a0c', shelf: '#6a4a2a', shadow: '#1b1a26', stone: '#6e665a', stoneHi: '#8a8274',
      mortar: '#4a443c', mantel: '#3f3a33', interior: '#1a1210', back: '#3a1a0c', ash: '#3a322b',
      log: '#5a3a1e', logDark: '#3a2412', flameOut: '#c8431a', flameMid: '#f2a33a', flameIn: '#ffd84a',
      core: '#fff3c4', spark: '#ffe08a', glow: '#ff9a2e', fur: '#a0683a', furDark: '#6e4424', furLight: '#c08a52',
      steel: '#c9d2dc', steelHi: '#eef3f7', steelD: '#7d8794', hilt: '#b08a3a', shieldR: '#7a2e2e',
    }),
    hippi: Object.freeze({
      wall: '#3e1f52', wall2: '#7d4a9a', accent: '#2fb3a8', bloom: '#ff5fa2', sun: '#ffd23f', cream: '#f4e1b0',
      dark: '#2a1630', panel: '#1d0f24', seam: '#3f2612', floor: '#7a4e31', floor2: '#6e4429',
      trim: '#140a18', shelf: '#6a4a2a', shadow: '#1b1a26',
    }),
    ortacag: Object.freeze({
      wall: '#5e5a52', wall2: '#686359', floor: '#7a7262', floor2: '#655e50', seam: '#3a342c', straw: '#c9a24e',
      hi: '#7a7468', mortar: '#38342d', beam: '#5a3a1e', beamHi: '#7a5430', beamD: '#2b1a0c',
      frame: '#6b604e', glassA: '#cfe6e0', glassB: '#9fc9c0', glassC: '#6aa39a', sill: '#8a7d68',
      iron: '#2a2420', wood: '#5a3a1e', flameOut: '#c8501e', flameMid: '#f2a33a', flameIn: '#ffe08a',
      core: '#fff1c4', glow: '#ffb347', shieldC: '#7a2e2e', gold: '#d6a646', emblem: '#e8d7a0', steel: '#c9d2dc',
      trim: '#3a342c', shelf: '#3a2412', shelfHi: '#9a7a4a', shadow: '#1b1a26',
    }),
    saray: Object.freeze({
      wall: '#e6d9b8', wall2: '#d8cba6', floor: '#ece7df', floor2: '#cfc7bb', seam: '#b5ab9c',
      gold: '#d6a646', goldD: '#8a6428', shaft: '#f2ead6', flute: '#d8ccaa', shade: '#b8aa84',
      vein: '#a89c8c', red: '#8c1f2e', redHi: '#a8303f', redDark: '#5e1420', glassA: '#bfe0ff', glassB: '#8fc6ef',
      candle: '#fff3e0', flame: '#ffb347', core: '#fff7d6', glow: '#ffd98a',
      trim: '#8a6428', shelf: '#efe6d2', shelfHi: '#fff8ea', shelfEdge: '#d6a646', shadow: '#1b1a26',
    }),
  });
  // Meşale/avize tonları ve hippi boncuk/halka renkleri (sabit dizi).
  const RING = Object.freeze(['#e0703a', '#ff5fa2', '#2fb3a8', '#ffd23f', '#6a3a8a', '#f4e1b0']);
  const BEADS = Object.freeze(['#e0703a', '#ff5fa2', '#2fb3a8', '#ffd23f', '#f4e1b0']);
  const FLOOR_YS = Object.freeze([92, 95, 99, 104, 110, 117, 125, 134, 144]);

  // ---- Yardımcılar (sayı, renk, deterministik karıştırma) ----
  const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  const finiteT = (t) => (Number.isFinite(Number(t)) ? Number(t) : 0);
  const clampN = (v, a, b) => { const n = Number(v); if (!Number.isFinite(n)) return a; return Math.min(b, Math.max(a, n)); };
  function okHex(c, def) { return typeof c === 'string' && HEX_RE.test(c.trim()) ? c.trim() : def; }
  function rgbOf(c) {
    let s = c.slice(1);
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    const n = parseInt(s, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function hexOf(r, gc, b) {
    const q = (v) => Math.max(0, Math.min(255, Math.round(v)));
    return '#' + ((1 << 24) | (q(r) << 16) | (q(gc) << 8) | q(b)).toString(16).slice(1);
  }
  // İki hex rengi karıştırır (u=0 -> a, u=1 -> b). Sonuç her zaman '#rrggbb'.
  function mix(a, b, u) {
    const A = rgbOf(a), B2 = rgbOf(b), k = clampN(u, 0, 1);
    return hexOf(A[0] + (B2[0] - A[0]) * k, A[1] + (B2[1] - A[1]) * k, A[2] + (B2[2] - A[2]) * k);
  }
  // Deterministik sahte-rastgele [0,1): tamsayı girdilerden hash (üreteç değil).
  function hash(a, b, c) {
    let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x165667b1, 0x27d4eb2f);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  function has(id) { return typeof id === 'string' && Object.prototype.hasOwnProperty.call(PAL, id); }

  // Dikdörtgen (sert kenarlı, sahne sınırına kırpılmış). B = {ctx, w, h}; sahne 0..w, 0..h.
  function fr(B, px, py, pw, ph, c) {
    const x = Math.round(px), y = Math.round(py), w = Math.round(pw), h = Math.round(ph);
    const x0 = Math.max(0, x), y0 = Math.max(0, y);
    const x1 = Math.min(B.w, x + w), y1 = Math.min(B.h, y + h);
    if (x1 <= x0 || y1 <= y0) return;
    B.ctx.fillStyle = c;
    B.ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
  // Dolu elips: her satır yatay bir koşu (yumuşatma yok). cx,cy merkez; rx,ry yarıçap.
  function ell(B, cx, cy, rx, ry, c) {
    const r = Math.max(0, Math.round(ry)), d = r + 1;
    for (let dy = -r; dy <= r; dy++) {
      const k = 1 - (dy * dy) / (d * d);
      if (k <= 0) continue;
      const hw = Math.round(rx * Math.sqrt(k));
      fr(B, cx - hw, cy + dy, 2 * hw + 1, 1, c);
    }
  }
  function inEll(cx, cy, rx, ry, x, y) {
    if (rx <= 0 || ry <= 0) return false;
    const u = (x - cx) / rx, v = (y - cy) / ry;
    return u * u + v * v <= 1;
  }
  // Yarı saydam çizim: globalAlpha geçici olarak ayarlanır, sonra eski değere dönülür.
  function withAlpha(B, a, fn) {
    const ctx = B.ctx, prev = ctx.globalAlpha;
    ctx.globalAlpha = clampN(a, 0, 1);
    fn();
    ctx.globalAlpha = prev;
  }
  // Temas gölgesi: yarı saydam koyu elips (eşyanın oturduğu zemin).
  function contact(B, cx, cy, rx, ry, c, a) { withAlpha(B, a, () => ell(B, cx, cy, rx, ry, c)); }
  // Basamaklı sıcak halo: steps = [[x, y, w, h, alpha], ...]; sert kenarlı halkalar.
  function glow(B, c, steps) {
    const ctx = B.ctx, prev = ctx.globalAlpha;
    for (const s of steps) { ctx.globalAlpha = clampN(s[4], 0, 1); fr(B, s[0], s[1], s[2], s[3], c); }
    ctx.globalAlpha = prev;
  }

  // ---- Ortak iskelet parçaları ----
  // Supürgelik: açık üst kenar, koyu gövde, en alt gölge hattı (showroom-art.js ile aynı satırlar).
  function skirting(B, p) {
    const { W, SK } = GEOM;
    fr(B, 0, SK, W, 1, mix(p.trim, '#ffffff', 0.2));
    fr(B, 0, SK + 1, W, 2, p.trim);
    fr(B, 0, SK + 3, W, 1, p.shadow);
  }
  // Ahşap doşeme: ufukta ince, önde kalın çizgiler; ek yerleri ufukta yakınsar (x=128).
  function floorPlanks(B, a, b, seam) {
    const { W, HZ, H } = GEOM;
    for (let i = 0; i < FLOOR_YS.length - 1; i++) {
      const y0 = FLOOR_YS[i], y1 = FLOOR_YS[i + 1];
      fr(B, 0, y0, W, y1 - y0, i % 2 ? b : a);
    }
    // Perspektif tahta ayrımları: ufuk noktasından (128, HZ) yayılan sürekli çizgiler.
    // Uzakta (ufka yakın) çizilmez/seyrek; yakında kalın (2 px), uzakta ince (1 px).
    for (let y = HZ + 1; y < H; y++) {
      const d = (y - HZ) / (H - HZ), S = 36 * d;
      if (S < 4) continue;
      const wd = d > 0.5 ? 2 : 1;
      for (let k = -8; k <= 8; k++) fr(B, Math.round(128 + k * S), y, wd, 1, seam);
    }
    for (let i = 0; i < FLOOR_YS.length - 1; i++) fr(B, 0, FLOOR_YS[i], W, i >= 5 ? 2 : 1, seam);
  }
  // Tahta raf tahtası: y0 üst yüzey; ön kenar ve alt gölge. Ana raf y0=81 (SHELF_Y civarı), vazo rafı y0=56.
  function shelfBoard(B, p, x0, len, y0) {
    const top = p.shelfHi || mix(p.shelf, '#ffffff', 0.2), front = p.shelfEdge || mix(p.shelf, '#000000', 0.15);
    fr(B, x0, y0, len, 1, top);
    fr(B, x0, y0 + 1, len, 1, p.shelf);
    fr(B, x0, y0 + 2, len, 1, front);
    fr(B, x0, y0 + 3, len, 1, p.shadow);
    fr(B, x0 - 2, y0, 2, 4, front);
    fr(B, x0 + len, y0, 2, 4, front);
    // Destek konsolları: rafı duvara bağlar; raf altındaki duvar bandında (y0+4..y0+6) durur
    for (const cx of [x0 + 10, x0 + len - 16]) fr(B, cx, y0 + 4, 6, 3, p.trim);
  }
  function shelves(B, p, x0) {
    const sx = x0 === undefined ? 4 : x0; // ana raf sol kenarı (varsayılan 4; sağ kenar 143 sabit)
    shelfBoard(B, p, sx, 143 - sx, GEOM.SHELF_Y - 2);
    shelfBoard(B, p, 206, 48, GEOM.VASE_SHELF_Y - 2);
  }

  // Kılıç: iki uç arasında 2x2 sert kare zincir; üst uçta kabza (pommel) ve koruma (guard).
  function swordLine(B, x0, y0, x1, y1, p) {
    const L = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= L; i++) {
      const px = Math.round(x0 + ((x1 - x0) * i) / L), py = Math.round(y0 + ((y1 - y0) * i) / L);
      fr(B, px, py, 2, 2, p.steel);
      fr(B, px, py, 1, 1, p.steelHi);
    }
    const gi = Math.round(L * 0.2);
    const gx = Math.round(x0 + ((x1 - x0) * gi) / L), gy = Math.round(y0 + ((y1 - y0) * gi) / L);
    fr(B, gx - 3, gy - 1, 7, 2, p.hilt);
    fr(B, x0 - 1, y0 - 1, 3, 3, p.hilt);
  }
  // Şömine odasının kılıç panosu: koyu gölge, ahşap pano, çerçeve, dört çivi, iki çapraz kılıç, orta kalkan.
  function roomSomineSwords(B, p) {
    withAlpha(B, 0.35, () => fr(B, 158, 12, 38, 31, p.shadow));
    fr(B, 156, 10, 38, 31, p.trim);
    fr(B, 157, 11, 36, 29, p.shelf);
    for (const y of [17, 27, 37]) fr(B, 158, y, 34, 1, p.logDark);
    for (const [x, y] of [[159, 12], [190, 12], [159, 38], [190, 38]]) fr(B, x, y, 1, 1, p.steelD);
    swordLine(B, 161, 14, 189, 37, p);
    swordLine(B, 189, 14, 161, 37, p);
    // Kalkan: dış çerçeve (koyu), çelik halka, kırmızı gövde, altın amblem; çaprazın üstünde
    ell(B, 175, 25, 6, 6, p.trim);
    ell(B, 175, 25, 5, 5, p.steelD);
    ell(B, 175, 25, 4, 4, p.shieldR);
    fr(B, 175, 21, 1, 9, p.hilt);
    fr(B, 171, 25, 9, 1, p.hilt);
  }

  // ---- Oda 1: Şömineli oda ----
  function roomSomine(B, T, p) {
    const { W, SK } = GEOM;
    // Lambri: dikey ahşap şeritler (12 px), ek çizgileri ve üç ray
    for (let x = 0; x < W; x += 12) {
      fr(B, x, 0, 12, SK, (x / 12) % 2 ? p.wall : p.wall2);
      fr(B, x, 0, 1, SK, p.seam);
    }
    fr(B, 0, 0, W, 2, p.trim);
    fr(B, 0, 46, W, 1, p.trim);
    fr(B, 0, 72, W, 1, p.trim);
    skirting(B, p);
    floorPlanks(B, p.floor, p.floor2, p.seam);
    // Sıcak ışık halesi: şömineden yayılan üç basamak (zemin ve duvar üstünde)
    glow(B, p.glow, [[206, 58, 50, 58, 0.06], [212, 66, 38, 42, 0.10], [216, 74, 30, 26, 0.16]]);
    // Kürk hali: gölge, dış kenar, iç kürk ve tüy noktaları (sabit, t'den bağımsız)
    const cx = 124, cy = 124, rx = 50, ry = 15;
    contact(B, cx + 2, cy + 3, rx + 1, ry + 1, p.shadow, 0.35);
    ell(B, cx, cy, rx, ry, p.furDark);
    ell(B, cx, cy - 1, rx - 2, ry - 2, p.fur);
    // İç gölge: alt kenarda koyu hilal, üstte açık kürk şeridi (iki ton)
    ell(B, cx, cy + 1, rx - 5, ry - 4, p.furDark);
    ell(B, cx, cy - 2, rx - 6, ry - 5, p.fur);
    // Sert kenar: kenar boyunca deterministik tüy tirtikleri (alt koyu, üst açık)
    for (let x = cx - rx + 2; x <= cx + rx - 2; x += 3) {
      const u = (x - cx) / rx, e = Math.round((ry - 1) * Math.sqrt(Math.max(0, 1 - u * u)));
      if (hash(x, 5, 93) < 0.7) fr(B, x, cy + e, 2, 2, p.furDark);
      if (hash(x, 6, 93) < 0.6) fr(B, x, cy - e - 1, 2, 2, p.furLight);
    }
    for (let i = 0; i < 70; i++) {
      const x = cx - rx + Math.floor(hash(i, 1, 11) * (2 * rx + 1));
      const y = cy - ry + Math.floor(hash(i, 2, 11) * (2 * ry + 1));
      if (inEll(cx, cy - 1, rx - 3, ry - 3, x, y)) fr(B, x, y, 1, 1, p.furLight);
    }
    // Şömine: üst saçak, taş gövde (tuğla sıraları), ocak ağzı, kütükler ve alevler
    // Tas silme (konsol): üst saçak; alt tas silme gövdeye doğrudan oturur; iki destek konsolu altta
    fr(B, 210, 64, 44, 4, p.mantel);
    fr(B, 210, 64, 44, 1, mix(p.mantel, '#ffffff', 0.2));
    fr(B, 210, 68, 44, 2, mix(p.mantel, '#000000', 0.25));
    fr(B, 213, 70, 38, 21, p.stone);
    fr(B, 213, 70, 38, 1, p.stoneHi);
    for (let r = 0; r < 5; r++) {
      const y0 = 70 + r * 4, off = (r % 2) * 5;
      fr(B, 213, y0 + 3, 38, 1, p.mortar);
      for (let x = 213 + off; x < 251; x += 10) fr(B, x, y0, 1, 3, p.mortar);
      for (let x = 214 + off; x < 249; x += 10) if (hash(r, x, 61) < 0.5) fr(B, x, y0, 4, 1, p.stoneHi);
    }
    fr(B, 213, 90, 38, 1, p.mortar);
    fr(B, 211, 70, 3, 4, p.trim);
    fr(B, 248, 70, 3, 4, p.trim);
    fr(B, 220, 75, 22, 17, p.mortar);
    fr(B, 221, 76, 20, 15, p.interior);
    fr(B, 223, 78, 16, 11, p.back);
    fr(B, 221, 89, 20, 1, p.ash);
    fr(B, 223, 86, 16, 2, p.log);
    fr(B, 223, 88, 16, 1, p.logDark);
    // Alevler: sütun başına yükseklik sinüsle değişir; kenarlar kısa, orta uzun. reduced'da T=0.
    for (let x = 223; x <= 238; x++) {
      const i = x - 223, edge = Math.min(i, 238 - x);
      const wave = Math.sin(T * 5 + i * 0.9) + 0.5 * Math.sin(T * 11 + i * 2.3);
      const hgt = Math.max(1, Math.min(8, Math.round(2 + edge * 0.8 + wave * 1.6)));
      fr(B, x, 85 - hgt, 1, hgt, p.flameOut);
      if (hgt > 2) fr(B, x, 85 - hgt + 2, 1, hgt - 2, p.flameMid);
      if (hgt > 4) fr(B, x, 85 - hgt + 4, 1, hgt - 4, p.flameIn);
      if (edge >= 3) fr(B, x, 84, 1, 1, p.core);
    }
    // Kıvılcımlar: her biri t ile yükselir, sütun ve yükseklik deterministik
    for (let k = 0; k < 4; k++) {
      const period = 20, ph = T * 9 + k * 6;
      const rise = ((Math.floor(ph) % period) + period) % period;
      const cycle = Math.floor(ph / period);
      const x = 224 + Math.round(hash(k, cycle, 3) * 14);
      fr(B, x, 76 - rise, 1, 1, rise < 8 ? p.flameIn : p.spark);
    }
    // Kılıç panosu (yalnız bu odanın dekoru, yuvadan bağımsız): x 156..193, y 10..40; wall-a/wall-b dışında
    roomSomineSwords(B, p);
    shelves(B, p);
  }

  // ---- Oda 2: Hippi odası ----
  // Hippi duvar halısı (eski pencere/pano yerine): fosforlu neon tonlarda (magenta, cyan, lime, sarı) piksel mandala
  // ve saçaklı kenar. Duvar: deterministik parlayan yıldızlar; halı çevresinde nabız atan neon halka.
  // Animasyon yalnız T ile (reduced'da T=0 sabit kare). Düşük grafik kalitesinde yıldız ve halka yok: yalnız statik halı.
  const HALI = Object.freeze({ x: 152, y: 4, w: 50, h: 42 }); // alan [x, x+w) x [y, y+h); çerçeve dışta 1 px
  const NEON = Object.freeze(['#ff2fd6', '#2ff6ff', '#b6ff2f', '#ffe62f']);
  const NEON_FIELD = '#2a0f3a', NEON_GLOW = '#ffffff';
  // Halo kademeleri: [en büyük uzaklık (px), renk, alfa]
  const HALO = Object.freeze([[2, '#ff2fd6', 0.5], [4, '#ff2fd6', 0.34], [6, '#a86bff', 0.27], [8, '#2ff6ff', 0.17], [10.3, '#2ff6ff', 0.09]]);
  const STAR_N = 9; // yıldız sayısı: net, seyrek; her biri 3x3 artı (merkez parıltı rengi, kollar neon)
  function hippiHali(B, T, p) {
    const lowQ = !!(g.DCGfx && typeof g.DCGfx.isHigh === 'function' && !g.DCGfx.isHigh());
    const { x: X, y: Y, w: Wd, h: Ht } = HALI;
    const cx = X + 25, cy = Y + 21;
    const inHali = (px, py) => px >= X - 3 && px < X + Wd + 3 && py >= Y - 3 && py < Y + Ht + 3;
    // Yıldızlar her kalitede ve hareket azaltmada statik artı olarak görünür (3x3 artı: merkez + 4 kol).
    // Parıltı anında merkez saf beyaz olur; diğer zamanlarda merkez kol rengindedir. Halı alanı dışında.
    for (let k = 0; k < STAR_N; k++) {
      const sx = 2 + Math.floor(hash(k, 31, 7) * (GEOM.W - 4)), sy = 2 + Math.floor(hash(k, 32, 7) * (GEOM.SK - 5));
      if (inHali(sx, sy)) continue;
      const per = 1.6 + hash(k, 33, 7) * 1.6;
      const frac = lowQ ? 0 : (((T + hash(k, 34, 7) * per) / per) % 1 + 1) % 1;
      const col = NEON[k % NEON.length];
      // Işıltı halkası (elmas, |dx|+|dy| = r): parlama anında dar ve güçlü, sonra genişleyip söner; aralarda soluk sabit halka.
      const [rr, ra] = lowQ || frac >= 0.45 ? [2, 0.16] : frac < 0.15 ? [2, 0.55] : frac < 0.3 ? [3, 0.38] : [4, 0.2];
      withAlpha(B, ra, () => {
        for (let dy = -rr; dy <= rr; dy++) {
          const dx = rr - Math.abs(dy);
          if (sy + dy >= GEOM.SK) continue; // supürgeliğe taşmaz
          fr(B, sx - dx, sy + dy, 1, 1, col);
          if (dx > 0) fr(B, sx + dx, sy + dy, 1, 1, col);
        }
      });
      fr(B, sx - 1, sy, 3, 1, col);
      fr(B, sx, sy - 1, 1, 3, col);
      fr(B, sx, sy, 1, 1, frac < 0.15 ? NEON_GLOW : col);
    }
    // Floresan parıltı: halının dışında, uzaklığa göre beş kademeli saydam halo (içte magenta, dışta cyan; 10 px).
    // Alt yönde uzaklık yavaş artar: ışık duvardan aşağı dökülür (~16 px). Her piksel tek kademeye girer (üst üste binme yok).
    // Yüksek kalitede nabız (üç seviye sinüsle); düşük kalite ve hareket azaltma: sabit.
    const lv = lowQ ? 2 : Math.min(2, Math.floor((Math.sin(T * 2.2) + 1) * 1.5));
    const pulse = [0.7, 0.85, 1][lv];
    const bandOf = (px, py) => {
      const dx = Math.max(X - 1 - px, px - (X + Wd), 0);
      const dy = Math.max(Y - 1 - py, (py - (Y + Ht)) * 0.62, 0);
      const d = Math.sqrt(dx * dx + dy * dy);
      return d <= 0 ? -1 : HALO.findIndex((b) => d <= b[0]);
    };
    const xEnd = Math.min(GEOM.W, X + Wd + 12);
    for (let y = 0; y < Y + Ht + 18; y++) {
      for (let x = X - 12; x < xEnd;) {
        const b = bandOf(x, y);
        let e = x + 1;
        while (e < xEnd && bandOf(e, y) === b) e++;
        if (b >= 0) withAlpha(B, HALO[b][2] * pulse, () => fr(B, x, y, e - x, 1, HALO[b][1]));
        x = e;
      }
    }
    // Halı: kenar çerçevesi (1 px, renkler 2 px'lik koşularla döner), koyu mor alan, saçak
    fr(B, X - 1, Y - 1, Wd + 2, Ht + 2, p.trim);
    for (let x = X; x < X + Wd; x += 2) {
      const c = NEON[(x >> 1) % NEON.length];
      fr(B, x, Y, 2, 1, c); fr(B, x, Y + Ht - 1, 2, 1, NEON[((x >> 1) + 2) % NEON.length]);
    }
    for (let y = Y; y < Y + Ht; y += 2) {
      fr(B, X, y, 1, 2, NEON[(y >> 1) % NEON.length]);
      fr(B, X + Wd - 1, y, 1, 2, NEON[((y >> 1) + 2) % NEON.length]);
    }
    fr(B, X + 1, Y + 1, Wd - 2, Ht - 2, NEON_FIELD);
    // Mandala: iç içe elmaslar (|dx|+|dy| = r), merkezde sarı artı ve beyaz nokta
    for (const r of [3, 6, 9, 12, 15]) {
      const c = NEON[(r / 3) % NEON.length];
      for (let dy = -r; dy <= r; dy++) {
        const dx = r - Math.abs(dy);
        fr(B, cx - dx, cy + dy, 1, 1, c);
        if (dx > 0) fr(B, cx + dx, cy + dy, 1, 1, c);
      }
    }
    fr(B, cx - 2, cy, 5, 1, NEON[3]); fr(B, cx, cy - 2, 1, 5, NEON[3]);
    fr(B, cx, cy, 1, 1, NEON_GLOW);
    // Nakış noktaları: ızgara üzerinde seyrek, mandalanın dışında
    for (let y = Y + 3; y < Y + Ht - 3; y += 4) {
      for (let x = X + 3; x < X + Wd - 3; x += 4) {
        if (((x + y) >> 2) % 2 !== 0) continue;
        if (Math.abs(x - cx) + Math.abs(y - cy) <= 17) continue;
        fr(B, x, y, 1, 1, NEON[((x + y) >> 2) % NEON.length]);
      }
    }
    // Saçak: halının altında kısa, renkli püskül çizgileri (2–3 px)
    for (let x = X; x < X + Wd; x += 2) {
      const len = 2 + (((x >> 1) % 3) === 0 ? 1 : 0);
      fr(B, x, Y + Ht, 1, len, NEON[(x >> 1) % NEON.length]);
    }
  }

  function roomHippi(B, T, p) {
    const { W, SK } = GEOM;
    // Renkli geometrik duvar: mor zemin; her karoda turuncu elmas. Tek sıralarda turkuaz nokta,
    // çift sıralarda pembe-sarı çiçek.
    fr(B, 0, 0, W, SK, p.wall);
    // Desen sakin: elmas ve çiçekler seyrek, elmas tonu duvara yakın (orta karışım); kontrast düşük.
    const diaC = mix(p.wall, p.wall2, 0.45);
    for (let row = 0; row * 16 < SK; row++) {
      const y0 = row * 16, off = (row % 2) * 8;
      for (let x0 = off - 16; x0 < W; x0 += 16) {
        const cx = x0 + 8, cy = y0 + 8;
        const col = Math.floor((x0 + 16) / 16);
        // Elmas: altı karede bir
        if ((row + col) % 6 === 0) {
          for (let dy = -4; dy <= 4; dy++) {
            const hw = 4 - Math.abs(dy);
            fr(B, cx - hw, cy + dy, 2 * hw + 1, 1, diaC);
          }
        }
        if (row % 2 === 0) {
          if (col % 2 === 0) fr(B, cx, cy, 1, 1, p.accent);
        } else if (col % 3 === 0) {
          fr(B, cx - 2, cy, 1, 1, p.bloom);
          fr(B, cx + 2, cy, 1, 1, p.bloom);
          fr(B, cx, cy - 2, 1, 1, p.bloom);
          fr(B, cx, cy + 2, 1, 1, p.bloom);
          fr(B, cx, cy, 1, 1, p.sun);
        }
        if ((row + col) % 3 === 0) fr(B, x0 + 1, y0 + 1, 1, 1, p.cream);
      }
    }
    fr(B, 0, 0, W, 2, p.dark);
    skirting(B, p);
    // Supürgelik: koyu gövde üstüne belirgin açık vurgu çizgisi
    fr(B, 0, SK, W, 1, mix(p.trim, '#ffffff', 0.5));
    floorPlanks(B, p.floor, p.floor2, p.seam);
    // Kürk yerine tie-dye halı: dış halkadan içe doğru altı renk halkası; gölgesi altta
    // Halı sehpa ayaklarının altına binmez: merkez sola kaydırıldı (sağ kenar ayak sütunlarının solunda kalır).
    const cx = 106, cy = 124;
    contact(B, cx + 2, cy + 3, 45, 15, p.shadow, 0.35);
    for (let k = 0; k < RING.length; k++) {
      ell(B, cx, cy, 44 - k * 7, 14 - k * 2, RING[k]);
    }
    // Minderler (zeminde 3 renkli yuvarlak): temas gölgesi, açık üst, koyu alt kenar.
    // Sağdaki iki minder sehpa ayaklarının (TV alanı x 150..210) dışına, zemin satırına yakın taşındı.
    // Üçüncü minder (eski x 222) atari kabininin (vitrin-atari RECT x 210..225) üstüne biniyordu: arkaya, x 243 y 106'ya
    // taşındı (floor-b yuvası x 240 y 140'taki eşyanın altında da kalmaz).
    const cushions = [[64, 128, 9, 5, RING[0]], [182, 139, 8, 4, RING[2]], [243, 106, 6, 3, RING[1]]];
    for (const c of cushions) {
      const [x, y, rx, ry, col] = c;
      contact(B, x, y + ry, rx, 1, p.shadow, 0.35);
      ell(B, x, y, rx, ry, col);
      ell(B, x - 1, y - 1, rx - 3, ry - 2, mix(col, '#ffffff', 0.25));
      fr(B, x - rx + 2, y + ry, 2 * rx - 3, 1, mix(col, '#000000', 0.3));
    }
    // Pencere yerine neon duvar halısı (parlayan yıldızlar ve nabız halkası dahil)
    hippiHali(B, T, p);
    // Boncuk perde (sol kenar): ince üst çubuk (1 px) ve üç boncuk dizisi; diziler arasında 1 px boşluk
    // (sütun aralığı 5 px, boncuk 2 px, salınım -1..+1 bu boşluğu korur). Her boncuk yatayda t ile hafifçe salınır.
    fr(B, 0, 1, 16, 1, p.sun);
    for (let s = 0; s < 3; s++) {
      for (let y = 3; y + 2 <= SK; y += 3) {
        const sway = Math.round(Math.sin(T * 1.6 + y * 0.15 + s));
        const col = BEADS[(Math.floor(y / 3) + s) % BEADS.length];
        fr(B, s * 5 + 2 + sway, y, 2, 2, col);
      }
    }
    shelves(B, p, 18); // hippi: raf boncuk perdenin (x 0..15) sağından başlar
  }

  // ---- Oda 3: Ortaçağ odası ----
  // Taş duvar bloğu (8 px sıra, 16 px blok, her sırada yarım kayma), ahşap kirişler, iki meşale,
  // kemerli pencere, üst köşede kalkan ve çapraz kılıçlar; zemin taş döşeme.
  // Meşale halesi: üç kademeli yarı saydam daire (dış çok seyrek, iç daha opak). Her kademe yuvarlak
  // ell ile çizilir; kare blok veya kare kenar izi yok, yumuşatma yok (sert kenarlı basamaklar).
  function halo(B, cx, cy, r, c) {
    withAlpha(B, 0.05, () => ell(B, cx, cy, r, r, c));
    withAlpha(B, 0.09, () => ell(B, cx, cy, Math.round(r * 0.75), Math.round(r * 0.75), c));
    withAlpha(B, 0.15, () => ell(B, cx, cy, Math.round(r * 0.5), Math.round(r * 0.5), c));
  }
  function torch(B, x, y, T, p, k) {
    // Tutucu (demir), odun sap; alev 5 px geniş: dış sarı-turuncu, orta kırmızı, çekirdek açık sarı
    fr(B, x - 2, y, 5, 1, p.iron);
    fr(B, x - 1, y - 8, 3, 8, p.wood);
    const h = Math.max(5, Math.round(7 + 2 * Math.sin(T * 9 + k * 1.7)));
    const top = y - 8 - h;
    fr(B, x - 2, top + 2, 5, h - 2, p.flameMid);
    fr(B, x - 1, top + 1, 3, h - 1, p.flameOut);
    fr(B, x, top + 3, 1, Math.max(1, h - 5), p.flameIn);
    fr(B, x, top, 1, 1, p.core);
  }
  // Taş döşeme: sıra başına blok genişliği ufukta ince, yakında geniş; derzler ufuk noktasına (128, HZ) yakınsar.
  function stonePaving(B, p) {
    const { W, HZ, H } = GEOM;
    for (let i = 0; i < FLOOR_YS.length - 1; i++) {
      const y0 = FLOOR_YS[i], y1 = FLOOR_YS[i + 1];
      const d = (y0 - HZ + 1) / (H - HZ), sh = (i % 2) * 12;
      fr(B, 0, y0, W, y1 - y0, p.floor);
      for (let k = -10; k <= 10; k++) {
        const xa = Math.round(128 + (k * 24 + sh) * d), xb = Math.round(128 + ((k + 1) * 24 + sh) * d);
        if (hash(i, k, 77) < 0.35) fr(B, xa + 1, y0 + 1, Math.max(1, xb - xa - 1), y1 - y0 - 1, p.floor2);
        fr(B, xa, y0 + 1, 1, y1 - y0 - 1, p.seam);
      }
      fr(B, 0, y0, W, i >= 5 ? 2 : 1, p.seam);
    }
    // Yalnız iki saman demeti (accent)
    fr(B, 40, 120, 8, 2, p.straw);
    fr(B, 44, 118, 4, 1, p.straw);
    fr(B, 190, 130, 9, 2, p.straw);
    fr(B, 194, 128, 4, 1, p.straw);
  }
  function roomOrtacag(B, T, p, theme) {
    const { W, SK } = GEOM;
    // Taş bloklar: derz zemini, her blok 14x7 iç; ton ve üst vurgu deterministik
    fr(B, 0, 0, W, SK, p.mortar);
    for (let r = 0; r * 8 < SK; r++) {
      const y0 = r * 8, off = (r % 2) * 8;
      for (let x0 = off - 16; x0 < W; x0 += 16) {
        fr(B, x0 + 1, y0 + 1, 14, 7, hash(r, x0, 71) < 0.5 ? p.wall : p.wall2);
        fr(B, x0 + 1, y0 + 1, 14, 1, p.hi);
      }
    }
    // Ahşap kirişler: üst yatay kiriş; sol ve orta dikey destekler (duvar yuvalarının dışında)
    fr(B, 0, 0, W, 5, p.beam);
    fr(B, 0, 0, W, 1, p.beamHi);
    fr(B, 0, 4, W, 1, p.beamD);
    fr(B, 0, 5, 6, SK - 5, p.beam);
    fr(B, 0, 5, 1, SK - 5, p.beamHi);
    fr(B, 5, 5, 1, SK - 5, p.beamD);
    fr(B, 196, 5, 6, SK - 5, p.beam);
    fr(B, 196, 5, 1, SK - 5, p.beamHi);
    fr(B, 201, 5, 1, SK - 5, p.beamD);
    // Pencere: çerçeve, cam (içinde temaya göre dış manzara), haç ve pervaz
    fr(B, 164, 8, 25, 34, p.frame);
    sky(B, 'ortacag', T, (x, y, w, h, c) => fr(B, x, y, w, h, c), theme);
    fr(B, 176, 10, 1, 30, p.frame);
    fr(B, 166, 22, 21, 2, p.frame);
    fr(B, 160, 42, 33, 2, p.sill);
    // Meşaleler (iki duvar meşalesi): sıcak halo, sonra tutucu ve alev
    halo(B, 150, 56, 13, p.glow);
    halo(B, 12, 56, 13, p.glow);
    torch(B, 150, 60, T, p, 0);
    torch(B, 12, 60, T, p, 1);
    // Kalkan (sağ üst köşe): altın kenar, kırmızı gövde, açık amblem; arkasında çapraz kılıçlar
    for (let i = 0; i <= 27; i++) {
      fr(B, 222 + i, 5 + i, 1, 1, p.steel);
      fr(B, 249 - i, 5 + i, 1, 1, p.steel);
    }
    const scx = 236, sy = 8;
    for (let dy = 0; dy < 20; dy++) {
      const hw = dy <= 10 ? 6 : 6 - (dy - 10);
      if (hw < 0) continue;
      fr(B, scx - hw - 1, sy + dy, 2 * hw + 3, 1, p.gold);
      fr(B, scx - hw, sy + dy, 2 * hw + 1, 1, p.shieldC);
    }
    fr(B, scx, sy + 3, 1, 12, p.emblem);
    fr(B, scx - 3, sy + 8, 7, 1, p.emblem);
    // Duvar taşları ve yüzeyi tamam; alt kısım: taş süpürgelik ve taş döşeme
    skirting(B, p);
    // Taş döşeme: perspektifli bloklar ve derzler
    stonePaving(B, p);
    zeminLekesi(B, 'ortacag', theme);
    shelves(B, p);
  }

  // ---- Oda 4: Saray odası ----
  // Krem duvar, altın friz, iki kenar sütunu, kadife perdeli pencere, üst ortada avize,
  // mermer damalı zemin ve kırmızı hali (altın kenar).
  function column(B, x0, p) {
    fr(B, x0 - 1, 4, 12, 3, p.gold);
    fr(B, x0 - 1, 7, 12, 1, p.goldD);
    fr(B, x0, 8, 10, 2, p.gold);
    fr(B, x0 + 1, 10, 8, 72, p.shaft);
    fr(B, x0 + 3, 10, 1, 72, p.flute);
    fr(B, x0 + 6, 10, 1, 72, p.flute);
    fr(B, x0 + 8, 10, 1, 72, p.shade);
    fr(B, x0, 82, 10, 2, p.gold);
    fr(B, x0 - 1, 84, 12, 3, p.gold);
    fr(B, x0 - 1, 87, 12, 1, p.goldD);
  }
  function roomSaray(B, T, p, theme) {
    const { W, SK, HZ, H } = GEOM;
    fr(B, 0, 0, W, SK, p.wall);
    // Dikey pilastr çizgileri ve alt pano bandı
    for (let x = 0; x < W; x += 32) fr(B, x, 10, 1, 62, p.wall2);
    fr(B, 0, 72, W, SK - 72, p.wall2);
    // Altın friz: üst şerit ve noktalı bordür
    fr(B, 0, 0, W, 4, p.gold);
    fr(B, 0, 4, W, 1, p.goldD);
    for (let x = 2; x < W; x += 6) fr(B, x, 1, 2, 2, p.goldD);
    // Pencere (ortada-sağda), iki kadife perde; perde toplanmış ortada, altın püskül ile biter
    fr(B, 172, 10, 25, 31, p.gold);
    sky(B, 'saray', T, (x, y, w, h, c) => fr(B, x, y, w, h, c), theme);
    fr(B, 184, 12, 1, 27, p.gold);
    fr(B, 174, 24, 21, 1, p.gold);
    fr(B, 170, 41, 29, 2, p.gold);
    fr(B, 156, 5, 56, 1, p.gold);
    for (let y = 6; y <= 46; y++) {
      const u = Math.abs(y - 26) / 20;
      const w = 6 + Math.round(u * 5);
      fr(B, 160, y, w, 1, p.red);
      fr(B, 160 + w - 1, y, 1, 1, p.redDark);
      if (y % 3 === 0) fr(B, 162, y, 1, 1, p.redHi);
      fr(B, 208 - w + 1, y, w, 1, p.red);
      fr(B, 208 - w + 1, y, 1, 1, p.redDark);
      if (y % 3 === 0) fr(B, 206, y, 1, 1, p.redHi);
    }
    fr(B, 165, 26, 3, 2, p.gold);
    fr(B, 166, 28, 1, 5, p.goldD);
    fr(B, 202, 26, 3, 2, p.gold);
    fr(B, 203, 28, 1, 5, p.goldD);
    // Avize (üst orta): zincir, taşıyıcı çubuk, dört mum; alevler t ile titreşir (reduced'da sabit)
    // Avize tümü y 0..14 bandında: ince zincir, koyu altın ana hat ve taşıyıcı çubuk, krem mum gövdeleri.
    glow(B, p.glow, [[112, 2, 33, 12, 0.08]]);
    fr(B, 128, 5, 1, 3, p.goldD);
    fr(B, 116, 8, 25, 1, p.goldD);
    fr(B, 116, 9, 25, 1, p.gold);
    fr(B, 124, 10, 9, 1, p.goldD);
    [118, 124, 132, 138].forEach((cxc, k) => {
      fr(B, cxc, 10, 2, 3, p.candle);
      const h = 2 + Math.round(1.2 * Math.sin(T * 7 + k * 1.1));
      fr(B, cxc, 10 - h, 2, h, p.flame);
      fr(B, cxc, 10 - h, 1, 1, p.core);
    });
    // Sütunlar (sol ve sağ kenar)
    column(B, 0, p);
    column(B, 246, p);
    // Taban: altın süpürgelik
    skirting(B, p);
    // Mermer damalar: yatay satırlar (ufukta ince) ve perspektif kareler; damar çizgileri
    for (let i = 0; i < FLOOR_YS.length - 1; i++) {
      const y0 = FLOOR_YS[i], y1 = FLOOR_YS[i + 1];
      const d = (y0 - HZ + 1) / (H - HZ);
      fr(B, 0, y0, W, y1 - y0, p.floor);
      for (let k = -8; k < 8; k++) {
        if ((k + i) % 2 !== 1) continue;
        const x0 = Math.round(128 + k * 32 * d), x1 = Math.round(128 + (k + 1) * 32 * d);
        fr(B, x0, y0, x1 - x0, y1 - y0, p.floor2);
      }
      // Derzler ufuk noktasına (128, HZ) yakınsayan perspektif çizgileri
      for (let k = -8; k <= 8; k++) fr(B, Math.round(128 + k * 32 * d), y0 + 1, 1, y1 - y0 - 1, p.seam);
      fr(B, 0, y0, W, i >= 5 ? 2 : 1, p.seam);
    }
    for (let n = 0; n < 5; n++) {
      const vx = Math.floor(hash(n, 0, 51) * W), vy = HZ + 4 + Math.floor(hash(n, 1, 51) * 44);
      for (let s = 0; s < 14; s++) fr(B, vx + s, vy + (s >> 2), 1, 1, p.vein);
    }
    // Kırmızı hali (zemin ortası, altın kenar): gölge önce, sonra satır satır genişleyen şerit
    for (let y = 110; y < H; y++) {
      const hw = Math.round(12 + (y - 110) * 0.6);
      withAlpha(B, 0.3, () => fr(B, 128 - hw + 2, y + 2, 2 * hw, 1, p.shadow));
    }
    for (let y = 110; y < H; y++) {
      const hw = Math.round(12 + (y - 110) * 0.6);
      fr(B, 128 - hw, y, 2 * hw, 1, p.red);
      fr(B, 128 - hw, y, 1, 1, p.gold);
      fr(B, 128 + hw - 1, y, 1, 1, p.gold);
      fr(B, 128 - hw + 3, y, 1, 1, p.goldD);
      fr(B, 128 + hw - 3, y, 1, 1, p.goldD);
    }
    zeminLekesi(B, 'saray', theme);
    shelves(B, p);
  }

  const ROOMS = Object.freeze({ somine: roomSomine, hippi: roomHippi, ortacag: roomOrtacag, saray: roomSaray });

  // Palet: yalnız geçerli #hex değerler colors'tan alınır; dizi/diğer alanlar sabit kalır.
  function palOf(id, colors) {
    const base = PAL[id], o = colors && typeof colors === 'object' ? colors : {};
    const out = {};
    for (const k of Object.keys(base)) out[k] = okHex(o[k], base[k]);
    return out;
  }

  // Odanın zemin rengi (temas gölgesi seçimi için); bilinmeyen oda: null.
  function floorColor(id) { return has(id) ? PAL[id].floor : null; }

  // Odayı çizer. opts: {t, reduced, colors}. Bilinmeyen id'de hiçbir şey çizmez ve false döner.
  function drawRoom(ctx, roomId, opts) {
    if (!ctx || !has(roomId)) return false;
    const o = opts && typeof opts === 'object' ? opts : {};
    const T = o.reduced ? 0 : finiteT(o.t);
    const B = { ctx, w: GEOM.W, h: GEOM.H };
    const prev = ctx.globalAlpha;
    ROOMS[roomId](B, T, palOf(roomId, o.colors), o.theme);
    ctx.globalAlpha = prev;
    return true;
  }

  // Geliştirici önizlemesi: odayı çizer; opts.items true ise (DCArt ve DCSpritesHD varsa) gerçek
  // eşyaları, TV'yi ve karakterleri de çizer. Modüller yoksa (node testi) yalnız odayı çizer.
  const SLOT_ITEMS = Object.freeze({
    'wall-a': 'kilic', 'wall-b': 'neon', 'shelf-a': 'kitap', 'shelf-b': 'lamba',
    'shelf-c': 'kristal', 'floor-a': 'teleskop', 'floor-b': 'robot-yardimci',
  });
  // opts.variants true ve DCVariants varsa: eşyalarda DCVariants.get(id, roomId), TV'de tvFrame(roomId)
  // kullanılır (varyant yoksa normal çizim). Varsayılan false: mevcut çağrılar aynen çalışır.
  function preview(ctx, roomId, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    if (!drawRoom(ctx, roomId, { t: o.t, reduced: o.reduced, colors: o.colors })) return false;
    if (!o.items) return true;
    const A = g.DCArt, SH = g.DCSpritesHD, DV = D;
    if (!A || typeof A.drawPropAt !== 'function' || !DV) return true;
    const t = finiteT(o.t);
    const VR = o.variants && g.DCVariants && typeof g.DCVariants.get === 'function' ? g.DCVariants : null;
    for (const slot of DV.SLOTS) {
      const id = SLOT_ITEMS[slot.id];
      if (!id) continue;
      const d = typeof A.propDims === 'function' ? A.propDims(id) : null;
      if (d && typeof A.shadow === 'function') {
        A.shadow(ctx, slot.ax, slot.ay, Math.max(4, d.w - 4), 0.5, slot.kind === 'shelf' ? 'shelf' : 'ground');
      }
      const vv = VR ? VR.get(id, roomId) : null;
      if (vv) vv.draw(ctx, slot.ax, slot.ay, t);
      else A.drawPropAt(ctx, id, slot.ax, slot.ay, t);
    }
    if (typeof A.drawTv === 'function') {
      const P = DV.TV_POS;
      if (typeof A.shadow === 'function') A.shadow(ctx, P.ax, P.ay, P.w - 8, 0.4, 'ground');
      A.drawTv(ctx, P.ax - P.w / 2, P.ay - P.h, 'uzay', t, true, undefined);
      // TV gövde varyantı ekran penceresine dokunmaz: ekran içeriği yukarıdaki drawTv'den kalır
      const tvf = VR && typeof VR.tvFrame === 'function' ? VR.tvFrame(roomId) : null;
      if (tvf) tvf.draw(ctx, P.ax - P.w / 2, P.ay - P.h, P.w, P.h, t);
    }
    if (SH && typeof SH.draw === 'function') {
      SH.draw(ctx, 'knight', 'klasik', DV.AVATAR_POS.knight.ax, DV.AVATAR_POS.knight.ay, { size: 32 });
      SH.draw(ctx, 'chicken', 'klasik', DV.AVATAR_POS.chicken.ax, DV.AVATAR_POS.chicken.ay, { size: 32 });
    }
    return true;
  }

  const api = { IDS, NAMES, GEOM, ANIM, HALI, has, floorColor, drawRoom, preview };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCRooms = api;
})(typeof window !== 'undefined' ? window : globalThis);
