'use strict';
// Vitrin piksel sanatı: 22 prop, 7 TV kanalı, 12 çiçek türü (4 aşama + çürüme), kesik çiçek ve oda arka planı.
// Kural: yalnızca ctx.fillStyle ve ctx.fillRect kullanılır (1x1 piksel ya da küçük dikdörtgen); gölgede yarı saydamlık ctx.globalAlpha ile.
// Sahne 256x144 tek ızgara: oda, eşyalar, TV ve karakterler aynı tuvalde, 1 mantıksal piksel = sahne ölçeği.
// HD eşya/karakter çizimleri (window.DCPropsHD, window.DCSpritesHD) varsa onlar kullanılır; yoksa eski çizim.
// Deterministik: aynı (t, rot, stage) her zaman aynı kareyi çizer. rastgele sayı üreteci YOK; rastgelelik hash() ile.
// Her çizim, çağıranın verdiği kutuya (box) kırpılır; kutu dışına hiçbir şey çizilmez.
// Koordinatlar (x,y) sol-üst köşedir, mantıksal piksel. Ölçekleme çağıranın işidir.
// Node'da (module.exports) ve tarayıcıda (window.DCArt) çalışır. Veri: showroom-data.js.
(function (g) {
  'use strict';

  // Veri: Node'da require, tarayıcıda window.DCVitrinData.
  let D = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { D = require('../../shared/showroom-data'); } catch (e) { D = null; }
  }
  if (!D) D = g.DCVitrinData;
  // Oda (showroom-rooms.js) ve oda varyantları (showroom-variants.js): tarayıcıda window, Node'da require (yoksa null).
  let RM_NODE = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { RM_NODE = require('../../shared/showroom-rooms'); } catch (e) { RM_NODE = null; }
  }
  const roomsApi = () => g.DCRooms || RM_NODE;
  // Pencere manzarası ve zemin lekesi (showroom-window.js): tarayıcıda window, Node'da require (yoksa null).
  let PN_NODE = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { PN_NODE = require('../../shared/showroom-window'); } catch (e) { PN_NODE = null; }
  }
  const penceresApi = () => g.DCPencere || PN_NODE;
  const variantsApi = () => g.DCVariants || null;
  // TV modelleri (showroom-tvmodels.js): tarayıcıda window.DCTvModels, Node'da require (yoksa null).
  let TVM_NODE = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { TVM_NODE = require('../../shared/showroom-tvmodels'); } catch (e) { TVM_NODE = null; }
  }
  const tvModelsApi = () => g.DCTvModels || TVM_NODE;
  // Serbest konum yardımcıları (showroom-layout.js): tarayıcıda window.DCVitrinLayout, Node'da require (yoksa null).
  let LY_NODE = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { LY_NODE = require('../../shared/showroom-layout'); } catch (e) { LY_NODE = null; }
  }
  const layoutApi = () => g.DCVitrinLayout || LY_NODE;
  // Eşya ölçeği (showroom-scale.js): gerçekçi cm → çizim çarpanı. Tarayıcıda window, Node'da require (yoksa null).
  let SC_NODE = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { SC_NODE = require('./showroom-scale'); } catch (e) { SC_NODE = null; }
  }
  const scaleApi = () => g.DCVitrinScale || SC_NODE;

  const FLOWER_SIZE = Object.freeze({ w: 16, h: 26 });
  const CUT_SIZE = Object.freeze({ w: 8, h: 16 });

  // ---- Yardımcılar: sayı / renk / kutu ----
  const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  const hasOwn = (o, k) => o !== null && o !== undefined && Object.prototype.hasOwnProperty.call(o, k);
  const clampN = (v, a, b) => { const n = Number(v); if (!Number.isFinite(n)) return a; return Math.min(b, Math.max(a, n)); };
  const finiteT = (t) => (Number.isFinite(Number(t)) ? Number(t) : 0);
  const mod = (a, n) => ((a % n) + n) % n;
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
  function box(ctx, x, y, w, h) {
    return { ctx, x: Math.round(x) || 0, y: Math.round(y) || 0, w, h };
  }
  // Tek piksel (kutuya kırpılı).
  function put(B, px, py, c) {
    const x = Math.round(px), y = Math.round(py);
    if (x < 0 || y < 0 || x >= B.w || y >= B.h) return;
    B.ctx.fillStyle = c;
    B.ctx.fillRect(B.x + x, B.y + y, 1, 1);
  }
  // Dikdörtgen (kutuya kırpılı).
  function fr(B, px, py, pw, ph, c) {
    const x = Math.round(px), y = Math.round(py), w = Math.round(pw), h = Math.round(ph);
    const x0 = Math.max(0, x), y0 = Math.max(0, y);
    const x1 = Math.min(B.w, x + w), y1 = Math.min(B.h, y + h);
    if (x1 <= x0 || y1 <= y0) return;
    B.ctx.fillStyle = c;
    B.ctx.fillRect(B.x + x0, B.y + y0, x1 - x0, y1 - y0);
  }
  // Dolu daire / elips (piksel merkezi kuralıyla).
  function disc(B, cx, cy, rx, ry, c) {
    if (rx <= 0 || ry <= 0) return;
    const y0 = Math.floor(cy - ry) - 1, y1 = Math.ceil(cy + ry) + 1;
    for (let y = y0; y <= y1; y++) {
      const dy = (y + 0.5 - cy) / ry;
      const q = 1 - dy * dy;
      if (q < 0) continue;
      const hw = rx * Math.sqrt(q);
      const xs = Math.ceil(cx - hw - 0.5), xe = Math.floor(cx + hw - 0.5);
      if (xe >= xs) fr(B, xs, y, xe - xs + 1, 1, c);
    }
  }
  // Bresenham çizgisi.
  function line(B, x0, y0, x1, y1, c) {
    let xa = Math.round(x0), ya = Math.round(y0);
    const xb = Math.round(x1), yb = Math.round(y1);
    const dx = Math.abs(xb - xa), sx = xa < xb ? 1 : -1;
    const dy = -Math.abs(yb - ya), sy = ya < yb ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 2000; guard++) {
      put(B, xa, ya, c);
      if (xa === xb && ya === yb) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; xa += sx; }
      if (e2 <= dx) { err += dx; ya += sy; }
    }
  }
  // İkinci dereceden Bezier eğrisi (kısa çizgi parçalarıyla).
  function curve(B, x0, y0, cx, cy, x1, y1, c) {
    let px = x0, py = y0;
    for (let i = 1; i <= 12; i++) {
      const u = i / 12, v = 1 - u;
      const nx = Math.round(v * v * x0 + 2 * v * u * cx + u * u * x1);
      const ny = Math.round(v * v * y0 + 2 * v * u * cy + u * u * y1);
      line(B, px, py, nx, ny, c);
      px = nx; py = ny;
    }
  }
  function bezierAt(x0, y0, cx, cy, x1, y1, u) {
    const v = 1 - u;
    return [v * v * x0 + 2 * v * u * cx + u * u * x1, v * v * y0 + 2 * v * u * cy + u * u * y1];
  }

  // =====================================================================
  // 1) PROPLAR (22 adet). Her biri w x h kutusunda; t yalnızca anim:true olanlarda kullanılır.
  // =====================================================================

  // Kitap yığını (10x8): üç kitap üst üste, sayfa kenarları açık.
  function pKitap(B) {
    fr(B, 0, 6, 10, 2, '#c8433b'); fr(B, 0, 7, 10, 1, '#7a2420'); fr(B, 7, 6, 2, 1, '#f2eee4');
    fr(B, 1, 4, 8, 2, '#3c5caf'); fr(B, 1, 5, 8, 1, '#23356b'); fr(B, 6, 4, 2, 1, '#f2eee4');
    fr(B, 2, 2, 6, 2, '#4c9a3a'); fr(B, 2, 3, 6, 1, '#2f6a24'); fr(B, 3, 2, 3, 1, '#f2e08a');
  }

  // Bitki saksısı (10x12): kısa gövde, yapraklar, kırmızı tomurcuk. Statik.
  function pSaksi(B) {
    line(B, 5, 7, 5, 2, '#3f9a46');
    fr(B, 3, 4, 2, 1, '#5cc060'); fr(B, 6, 3, 2, 1, '#5cc060');
    fr(B, 2, 6, 2, 1, '#3a8a3a'); fr(B, 6, 6, 2, 1, '#3a8a3a');
    fr(B, 4, 0, 3, 2, '#e8506a');
    fr(B, 1, 7, 8, 1, '#c8743f'); fr(B, 2, 8, 6, 1, '#3b2416');
    fr(B, 2, 9, 6, 3, '#a0522d'); fr(B, 3, 11, 4, 1, '#7a3b24');
  }

  // Masa lambası (9x14, anim): abajur ışığı titrer (flicker).
  function pLamba(B, t) {
    const k = clampN(0.82 + 0.12 * Math.sin(t * 9) + 0.06 * (hash(0, 0, Math.floor(t * 12)) * 2 - 1), 0.5, 1);
    const sh = mix('#6a4a20', '#ffe36a', k);
    fr(B, 1, 13, 7, 1, '#3a3a44'); fr(B, 3, 12, 3, 1, '#4a4a55');
    line(B, 4, 12, 6, 6, '#6a6a78');
    fr(B, 3, 2, 4, 1, sh); fr(B, 2, 3, 6, 1, sh); fr(B, 1, 4, 8, 1, mix(sh, '#6a4a20', 0.4));
    fr(B, 3, 5, 4, 1, mix('#fff3b0', '#ffe36a', k));
    for (let y = 6; y <= 8; y++) {
      const f = 0.25 * k * (1 - (y - 6) / 3);
      put(B, 2, y, mix('#2a2a33', '#ffe36a', f));
      put(B, 6, y, mix('#2a2a33', '#ffe36a', f));
    }
  }

  // Duvar saati (14x14, anim): yüz, rakamlar, akrep/yelkovan ve saniye ibresi (t'ye bağlı).
  function pSaat(B, t) {
    disc(B, 7, 7, 6.8, 6.8, '#5a3a1e');
    disc(B, 7, 7, 5.9, 5.9, '#f7f3e6');
    for (let k = 0; k < 12; k++) {
      const a = k * Math.PI / 6;
      put(B, Math.floor(7 + Math.sin(a) * 4.9), Math.floor(7 - Math.cos(a) * 4.9), '#5a3a1e');
    }
    const hand = (deg, len, c) => {
      const a = deg * Math.PI / 180;
      line(B, 7, 7, Math.floor(7 + Math.sin(a) * len), Math.floor(7 - Math.cos(a) * len), c);
    };
    hand(305, 3.6, '#2a2a33');
    hand(60 + t * 6, 5.2, '#2a2a33');
    hand(t * 60, 5.6, '#d6204a');
    fr(B, 6, 6, 2, 2, '#2a2a33');
  }

  // Kupa (10x12): kahveli, bantlı kırmızı kupa. Statik.
  function pKupa(B) {
    fr(B, 1, 3, 7, 7, '#e8404f');
    fr(B, 1, 3, 7, 1, '#7a1a24');
    fr(B, 1, 6, 7, 1, '#ffffff');
    fr(B, 8, 4, 2, 1, '#e8404f'); fr(B, 9, 5, 1, 3, '#e8404f'); fr(B, 8, 8, 2, 1, '#e8404f');
    fr(B, 1, 10, 7, 1, '#b03040');
    fr(B, 0, 11, 9, 1, '#4a2a22');
  }

  // Elektro gitar (12x30). Statik: kırmızı gövde, boyun, burgu, teller.
  function pGitar(B) {
    fr(B, 4, 0, 4, 4, '#2b1c14');
    put(B, 3, 1, '#c6c0b4'); put(B, 8, 1, '#c6c0b4'); put(B, 3, 3, '#c6c0b4'); put(B, 8, 3, '#c6c0b4');
    fr(B, 5, 4, 2, 12, '#a0643a');
    for (let y = 6; y <= 15; y += 3) fr(B, 5, y, 2, 1, '#e0e0e0');
    disc(B, 6, 20, 5.8, 6, '#5a0f08');
    disc(B, 6, 20, 5.1, 5.3, '#e8301f');
    disc(B, 6, 13, 3.9, 3.6, '#5a0f08');
    disc(B, 6, 13, 3.2, 2.9, '#e8301f');
    fr(B, 4, 16, 4, 1, '#1a1a1a'); fr(B, 4, 19, 4, 1, '#1a1a1a');
    put(B, 8, 22, '#f2eee4'); put(B, 3, 23, '#f2eee4');
    fr(B, 4, 24, 4, 1, '#c6c0b4');
    line(B, 5, 4, 5, 24, '#d8d8d8');
    line(B, 6, 4, 6, 24, '#c0c0c0');
  }

  // Retro radyo (14x10, anim): hoparlör, skala ibresi ve ekolayzer çubukları.
  function pRadyo(B, t) {
    fr(B, 0, 2, 14, 8, '#8a5a2a');
    fr(B, 0, 2, 14, 1, '#b07a40');
    fr(B, 1, 3, 7, 6, '#3a2414');
    for (let y = 4; y <= 8; y += 2) for (let x = 2; x <= 7; x += 2) put(B, x, y, '#7a5a3a');
    fr(B, 9, 3, 4, 3, '#f2e6c0');
    put(B, 9 + Math.round((0.5 + 0.5 * Math.sin(t * 0.9)) * 3), 4, '#c8433b');
    for (let i = 0; i < 3; i++) {
      const lvl = 1 + Math.round((0.5 + 0.5 * Math.sin(t * 6 + i * 2.3)) * 2);
      const bx = 9 + i * 2;
      for (let h = 0; h < 3; h++) put(B, bx, 8 - h, h < lvl ? '#4cff7a' : '#2a1a10');
    }
  }

  // Kar küresi (10x13, anim): cam kubbe, küçük ev, taban; kar taneleri düşer.
  function pKar(B, t) {
    fr(B, 1, 10, 8, 3, '#6a3a1e'); fr(B, 1, 10, 8, 1, '#8a5a30');
    disc(B, 5, 5.5, 4.9, 4.9, '#9fc4e0');
    disc(B, 5, 5.5, 4.3, 4.3, '#cfe9ff');
    fr(B, 3, 7, 4, 3, '#d9b070');
    fr(B, 2, 6, 6, 1, '#8a2a20'); fr(B, 3, 5, 4, 1, '#8a2a20');
    put(B, 4, 8, '#2a4a6a');
    for (let i = 0; i < 8; i++) {
      const sp = 0.6 + 0.8 * hash(i, 1, 0);
      const u = mod(hash(i, 0, 0) + t * 0.25 * sp, 1);
      const px = Math.floor(2 + hash(i, 2, 0) * 6 + Math.sin(t * 1.5 + i) * 0.6);
      const py = Math.floor(1 + u * 8);
      if (Math.pow(px + 0.5 - 5, 2) + Math.pow(py + 0.5 - 5.5, 2) <= 4.3 * 4.3) put(B, px, py, '#ffffff');
    }
    put(B, 2, 3, '#ffffff');
  }

  // Işık zinciri (36x10, anim): sarkan kablo, ampuller sırayla yanıp söner, renk kayar.
  function pIsik(B, t) {
    const cols = ['#ff4d4d', '#ffd23a', '#4cff7a', '#4da6ff', '#ff7ad9'];
    const sag = (x) => { const u = (x - 17.5) / 17.5; return 1 + Math.round(5 * (1 - u * u)); };
    for (let x = 0; x < 36; x++) put(B, x, sag(x), '#3a3a44');
    const k = Math.floor(finiteT(t) * 2);
    for (let i = 0; i < 9; i++) {
      const x = 2 + i * 4, y = sag(x) + 1;
      const on = mod(i + k, 3) !== 2;
      const c = on ? cols[mod(i + k, 5)] : '#3a3340';
      if (on) { const dim = mix(c, '#101018', 0.6); put(B, x - 1, y, dim); put(B, x + 1, y, dim); }
      put(B, x, y, c);
    }
  }

  // Kılıç ve kalkan (16x24). Statik.
  function pKilic(B) {
    disc(B, 5, 13, 5.2, 6, '#5a5a66');
    disc(B, 5, 13, 4.5, 5.3, '#9aa0b0');
    fr(B, 4, 9, 2, 9, '#c8433b');
    fr(B, 2, 12, 6, 2, '#c8433b');
    line(B, 14, 0, 9, 13, '#e8e8f0');
    line(B, 13, 0, 8, 13, '#9aa0b0');
    line(B, 5, 14, 11, 14, '#d6a046');
    line(B, 5, 15, 11, 15, '#b8862a');
    line(B, 9, 16, 7, 20, '#5a2e1a');
    put(B, 7, 21, '#d6a046');
  }

  // Lav lambası (8x15, anim): cam tüp, sıvı içinde yükselip alçalan toplar.
  function pLav(B, t) {
    fr(B, 1, 1, 6, 1, '#c6c0b4');
    fr(B, 1, 2, 6, 11, '#2a1a40');
    fr(B, 0, 2, 1, 11, '#8fa8c0'); fr(B, 7, 2, 1, 11, '#8fa8c0');
    fr(B, 1, 13, 6, 1, '#7a3a1a'); fr(B, 1, 14, 6, 1, '#3a2a22');
    for (let i = 0; i < 3; i++) {
      const u = mod(t * 0.22 + i * 0.33, 1);
      const cy = 11 - u * 8;
      const cx = 3.5 + Math.sin(t * 0.8 + i * 2) * 0.9;
      disc(B, cx, cy, 1.3, 1.5, i % 2 ? '#ffd23a' : '#ff5a8a');
    }
  }

  // Yay ve ok (12x24). Statik.
  function pYay(B) {
    for (let y = 0; y < 24; y++) {
      const x = 1 + Math.round(5 * Math.sin(Math.PI * y / 23));
      put(B, x, y, '#8a5a2a'); put(B, x + 1, y, '#a0703a');
    }
    line(B, 0, 0, 0, 23, '#e6e6e6');
    line(B, 1, 11, 10, 11, '#c6a06a');
    put(B, 11, 11, '#c6c0b4'); put(B, 10, 10, '#c6c0b4'); put(B, 10, 12, '#c6c0b4');
    fr(B, 0, 10, 2, 1, '#e8404f'); fr(B, 0, 12, 2, 1, '#e8404f');
  }

  // Dünya küresi (12x14, anim): küre sağa-sola döner, kıtalar ve okyanus bantları kayar.
  function pDunya(B, t) {
    fr(B, 3, 11, 6, 1, '#5a3a1e'); fr(B, 5, 9, 2, 2, '#5a3a1e');
    const R = 5.2, CX = 6, CY = 5.2, a = t * 0.5;
    for (let y = 0; y <= 10; y++) {
      for (let x = 0; x < 12; x++) {
        const nx = (x + 0.5 - CX) / R, ny = (y + 0.5 - CY) / R;
        const r2 = nx * nx + ny * ny;
        if (r2 > 1) continue;
        const nz = Math.sqrt(1 - r2);
        const xr = nx * Math.cos(a) + nz * Math.sin(a);
        const zr = -nx * Math.sin(a) + nz * Math.cos(a);
        const lon = Math.atan2(xr, zr), lat = Math.asin(-ny);
        const land = Math.sin(3 * lon + 0.8 * Math.sin(lat * 4)) + 0.6 * Math.sin(5 * lat + 1) > 0.6;
        let c = land ? '#3f9a46' : '#2a6aa8';
        if (nz < 0.35) c = land ? '#2f7a38' : '#1d4a78';
        else if (!land && nx < -0.4 && ny < -0.3 && nz > 0.5) c = '#7ab8ea';
        put(B, x, y, c);
      }
    }
  }

  // Neon kalp tabela (28x10, anim): tüp yanıp söner, kıvılcım parıltısı.
  function pNeon(B, t) {
    const inside = (px, py) => {
      const X = (px + 0.5 - 14) / 4.2, Y = (5.3 - py - 0.5) / 4.2;
      const q = X * X + Y * Y - 1;
      return q * q * q - X * X * Y * Y * Y <= 0;
    };
    const lit = hash(0, 1, Math.floor(t * 3)) > 0.12;
    const tube = lit ? '#ff4fa3' : '#5a2a48';
    for (let py = 0; py < 10; py++) {
      for (let px = 0; px < 28; px++) {
        if (!inside(px, py)) {
          if (inside(px - 1, py) || inside(px + 1, py) || inside(px, py - 1) || inside(px, py + 1)) {
            put(B, px, py, mix('#1a1020', tube, 0.35));
          }
          continue;
        }
        const edge = !inside(px - 1, py) || !inside(px + 1, py) || !inside(px, py - 1) || !inside(px, py + 1);
        put(B, px, py, edge ? tube : mix('#1a1020', tube, 0.15));
      }
    }
    if (Math.sin(t * 5) > 0.6) { put(B, 2, 1, '#ffffff'); put(B, 25, 8, '#ffffff'); }
  }

  // Lazer tabanca (14x9, anim): namlu ucunda parlama, LED sırası dönüyor.
  function pBlaster(B, t) {
    fr(B, 5, 3, 8, 3, '#5a5a66'); fr(B, 5, 3, 8, 1, '#8a8a96');
    fr(B, 3, 5, 4, 2, '#2a2a33');
    fr(B, 3, 6, 3, 3, '#2a2a33');
    put(B, 8, 6, '#c6c0b4');
    fr(B, 12, 3, 2, 3, '#22222a');
    const k = mod(Math.floor(t * 6), 3);
    for (let i = 0; i < 3; i++) put(B, 6 + i * 2, 4, i === k ? '#4da6ff' : '#1a2a40');
    put(B, 13, 4, mix('#4da6ff', '#ffffff', (0.5 + 0.5 * Math.sin(t * 5)) * 0.6));
  }

  // Disko topu (12x16, anim): fayanslar döner, parıltılar yanıp söner.
  function pDisko(B, t) {
    line(B, 6, 0, 6, 2, '#c6c0b4');
    const cx = 6, cy = 8.5;
    disc(B, cx, cy, 5.7, 5.7, '#5a5e70');
    disc(B, cx, cy, 5.1, 5.1, '#c6c8d8');
    const rot = mod(Math.floor(t * 4), 3);
    for (let y = 3; y <= 13; y++) {
      for (let x = 1; x <= 10; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > 5.1 * 5.1) continue;
        if (mod(x + rot, 3) === 0 && y % 2 === 0) put(B, x, y, '#8a90a8');
      }
    }
    const cell = Math.floor(t * 6);
    for (let k = 0; k < 3; k++) {
      put(B, 2 + Math.floor(hash(cell + k, k, 1) * 8), 4 + Math.floor(hash(cell + k, k, 2) * 8), '#ffffff');
    }
  }

  // Teleskop (16x30). Statik: eğik tüp, üç ayak, göz merceği.
  function pTeleskop(B) {
    line(B, 7, 12, 2, 29, '#4a4a55'); line(B, 8, 12, 13, 29, '#4a4a55'); line(B, 8, 13, 8, 29, '#3a3a44');
    fr(B, 6, 10, 4, 3, '#3a3a44');
    line(B, 3, 9, 12, 3, '#e6e6e6'); line(B, 3, 10, 12, 4, '#c6c6d0');
    put(B, 8, 6, '#2a5ac8'); put(B, 9, 5, '#2a5ac8');
    fr(B, 12, 2, 2, 3, '#8a8a96');
    line(B, 2, 10, 1, 13, '#2a2a33');
  }

  // Kristal (10x14, anim): iki kristal, yüzey tonu ve parıltı kayar.
  function pKristal(B, t) {
    const tint = 0.15 * (0.5 + 0.5 * Math.sin(t * 1.7));
    const cl = mix('#a6e8ff', '#ffffff', tint), cr = mix('#5ab8e8', '#ffffff', tint * 0.5);
    for (let y = 1; y <= 13; y++) {
      let hw;
      if (y <= 4) hw = 0.9 * (y - 1);
      else if (y <= 10) hw = 3.2;
      else hw = 3.2 * (13 - y) / 3;
      for (let x = 0; x < 10; x++) {
        const cxp = x + 0.5 - 5;
        if (Math.abs(cxp) > hw + 0.5) continue;
        put(B, x, y, cxp < 0 ? cl : cr);
      }
    }
    for (let y = 5; y <= 9; y++) put(B, 4, y, '#e8fbff');
    for (let y = 8; y <= 13; y++) { put(B, 1, y, '#9ad8f5'); if (y >= 9) put(B, 2, y, '#9ad8f5'); }
    const sp = Math.floor(t * 4);
    put(B, 3 + Math.floor(hash(sp, 0, 5) * 4), 3 + Math.floor(hash(sp, 1, 5) * 8), '#ffffff');
  }

  // Kum saati (8x14, anim): üst hazne kumu boşalır, boyun ve alt hazne dolar.
  function pKumSaati(B, t) {
    const GL = '#bfe6f5', SAND = '#e8c070', SANDD = '#c89840', WOOD = '#6a4a20';
    fr(B, 0, 0, 8, 1, WOOD); fr(B, 0, 13, 8, 1, WOOD);
    fr(B, 1, 1, 6, 1, '#8a6a3a'); fr(B, 1, 12, 6, 1, '#8a6a3a');
    fr(B, 1, 2, 6, 2, GL); fr(B, 2, 4, 4, 1, GL); fr(B, 2, 5, 4, 1, GL);
    fr(B, 3, 6, 2, 2, GL); fr(B, 2, 8, 4, 1, GL); fr(B, 2, 9, 4, 1, GL);
    fr(B, 1, 10, 6, 2, GL);
    const p = mod(t * 0.25, 1);
    const top = Math.round((1 - p) * 3), bot = Math.round(p * 3);
    if (top > 0) fr(B, 2, 6 - top, 4, top, SAND);
    if (bot > 0) fr(B, 1, 12 - bot, 6, bot, SANDD);
    put(B, 3, 6, SAND); put(B, 4, 6 + (Math.floor(t * 8) % 2), SAND);
  }

  // Çöl bayrağı (12x20, anim): direk ucunda top, kumaş rüzgârda dalgalanır (sütun başına kayma).
  function pColBayragi(B, t) {
    fr(B, 0, 0, 1, 20, '#6a4a2a');
    put(B, 0, 0, '#d6a046');
    fr(B, 0, 18, 3, 2, '#3a2a1a');
    for (let cx = 1; cx <= 11; cx++) {
      const d = Math.round(0.5 + 0.5 * Math.sin(t * 2.2 + cx * 0.7));
      const y0 = 1 + d;
      fr(B, cx, y0, 1, 8, '#e0a040');
      if (cx < 10) fr(B, cx, y0 + 3, 1, 2, '#c8553d');
    }
    disc(B, 6, 6, 1.4, 1.4, '#fff3c0');
    fr(B, 11, 2, 1, 1, '#e0a040');
  }

  // Işın kılıcı (8x28, anim): koyu kabza, sarı çapraz koruma, parlayan neon bıçak (nabız gibi ışır).
  function pIsinKilici(B, t) {
    const glow = 0.5 + 0.5 * Math.sin(t * 3);
    const core = mix('#e8fff9', '#ffffff', glow * 0.4);
    const edge = mix('#0a2a2a', '#4ef2d2', 0.35 + 0.35 * glow);
    fr(B, 2, 0, 1, 19, edge); fr(B, 5, 0, 1, 19, edge);
    fr(B, 3, 0, 2, 19, core);
    fr(B, 3, 0, 2, 1, '#ffffff');
    fr(B, 1, 19, 6, 1, '#d6a046'); fr(B, 0, 19, 1, 1, '#8a5a1c'); fr(B, 7, 19, 1, 1, '#8a5a1c');
    fr(B, 3, 20, 2, 6, '#2a2a33');
    for (let y = 20; y <= 25; y += 2) put(B, 2, y, '#4a4a56');
    fr(B, 3, 26, 2, 1, '#d6a046'); fr(B, 2, 27, 4, 1, '#b8862a');
  }

  // Robot yardımcı (12x18, anim): yuvarlak kafa, göz kırpar, antenin ucu ve göğüs ışıkları yanıp söner, paletler döner.
  function pRobot(B, t) {
    const blink = hash(Math.floor(t * 2), 0, 9) < 0.12;
    const ant = Math.floor(t * 2) % 2 ? '#ff4a4a' : '#5a1a1a';
    line(B, 6, 1, 6, 2, '#8a8a96');
    put(B, 6, 0, ant);
    fr(B, 3, 2, 6, 1, '#eef0f8');
    fr(B, 2, 3, 8, 5, '#c6c8d8');
    fr(B, 3, 4, 6, 3, '#1e2a3a');
    if (blink) { fr(B, 4, 5, 1, 1, '#4da6ff'); fr(B, 7, 5, 1, 1, '#4da6ff'); }
    else { fr(B, 4, 4, 1, 2, '#4da6ff'); fr(B, 7, 4, 1, 2, '#4da6ff'); }
    fr(B, 2, 8, 8, 1, '#5a5e70');
    fr(B, 4, 9, 4, 1, '#8a8a96');
    fr(B, 3, 10, 6, 4, '#9aa0b0');
    fr(B, 4, 11, 4, 2, '#2a2a33');
    const k = Math.floor(t * 3) % 3;
    for (let i = 0; i < 3; i++) put(B, 4 + i, 11, i === k ? '#5affa0' : '#1e4a30');
    const sw = Math.floor(t * 3) % 2;
    fr(B, 1, 10 + sw, 2, 3, '#7a8090'); fr(B, 9, 11 - sw, 2, 3, '#7a8090');
    fr(B, 2, 14, 8, 2, '#2a2a33');
    const tr = Math.floor(t * 4) % 2;
    for (let x = 2; x < 10; x++) if ((x + tr) % 2 === 0) put(B, x, 14, '#5a5e70');
    disc(B, 3, 15.5, 1.3, 1.3, '#4a4a55'); disc(B, 9, 15.5, 1.3, 1.3, '#4a4a55');
  }

  const PROP_FN = {
    'kum-saati': pKumSaati,
    'col-bayragi': pColBayragi,
    'isin-kilici': pIsinKilici,
    'robot-yardimci': pRobot,
    kitap: (B) => pKitap(B),
    saksi: (B) => pSaksi(B),
    lamba: pLamba,
    saat: pSaat,
    kupa: (B) => pKupa(B),
    gitar: (B) => pGitar(B),
    radyo: pRadyo,
    'kar-kuresi': pKar,
    'isik-zinciri': pIsik,
    kilic: (B) => pKilic(B),
    'lav-lambasi': pLav,
    yay: (B) => pYay(B),
    dunya: pDunya,
    neon: pNeon,
    blaster: pBlaster,
    'disko-topu': pDisko,
    teleskop: (B) => pTeleskop(B),
    kristal: pKristal,
  };

  // HD prop tanımı (vitrin props-hd ajanı): window.DCPropsHD.defs[id] = {w,h,anim,draw(ctx,x,y,t)}; (x,y)=alt-orta.
  // Yoksa ya da bozuksa eski PROP_FN çizimi kullanılır. Hiçbir zaman hata fırlatmaz.
  // Grafik kalitesi Düşük ise HD tanım yok sayılır (eski küçük eşya çizimi). DCGfx yoksa yüksek varsayılır.
  const gfxHigh = () => !g.DCGfx || g.DCGfx.isHigh();
  function hdDef(id) {
    const H = g.DCPropsHD;
    if (!gfxHigh() || !H || !H.defs || !hasOwn(H.defs, id)) return null;
    const d = H.defs[id];
    return d && typeof d.draw === 'function' && Number.isFinite(Number(d.w)) && Number.isFinite(Number(d.h)) ? d : null;
  }
  // Doğal (çizim tanımının) boyutu: HD tanımı (w,h,anim) varsa o, yoksa katalog. Bilinmeyen id: null.
  function natDims(id) {
    const d = hdDef(id);
    if (d) return { w: Math.round(Number(d.w)), h: Math.round(Number(d.h)), anim: !!d.anim };
    if (!hasOwn(D.PROP_BY_ID, id)) return null;
    const p = D.PROP_BY_ID[id];
    return { w: p.w, h: p.h, anim: !!p.anim };
  }
  // Doğal çizimin piksel yüksekliği (kayıt tuvaliyle ölçülür; HD ya da eski çizim yoluna göre). Önbellekli:
  // HD tanımı nesnesi başına bir kez. Ölçülemezse ya da 1 pikselden küçükse kutu yüksekliği (doğal h) kullanılır.
  const artCache = new WeakMap();
  const artCacheLegacy = new Map();
  function artHeight(id) {
    const d = natDims(id);
    if (!d) return null;
    const hd = hdDef(id);
    let v;
    if (hd) {
      v = artCache.get(hd);
      if (v === undefined) {
        v = measureRows((c) => hdDraw(hd, c, 0, 0, 0));
        artCache.set(hd, v);
      }
    } else {
      v = artCacheLegacy.get(id);
      if (v === undefined) {
        v = measureRows((c) => legacyProp(c, id, -Math.floor(d.w / 2), -d.h, 0));
        artCacheLegacy.set(id, v);
      }
    }
    return v >= 2 ? v : d.h;
  }
  // Kayıt tuvaline çizilen piksellerin dikey kapsamı (satır sayısı); çizim yoksa 0.
  function measureRows(paint) {
    let minY = Infinity, maxY = -Infinity;
    const rec = {
      fillStyle: '#000000',
      fillRect(x, y, w, h) {
        const y0 = Math.round(y), hh = Math.max(1, Math.round(h));
        if (y0 < minY) minY = y0;
        if (y0 + hh - 1 > maxY) maxY = y0 + hh - 1;
      },
    };
    try { paint(rec); } catch (e) { return 0; }
    return minY === Infinity ? 0 : maxY - minY + 1;
  }
  // Gerçekçi ölçek çarpanı (showroom-scale.js): hedef piksel / ölçülen çizim yüksekliği. Yoksa null: doğal boyut.
  function propScale(id) {
    const SC = scaleApi();
    const h = artHeight(id);
    const s = SC && typeof SC.scaleOf === 'function' && h !== null ? SC.scaleOf(id, h) : null;
    return typeof s === 'number' && Number.isFinite(s) && s > 0 ? s : null;
  }
  // Eşya boyutu (çizilen, ölçekli): yerleşim, gölge ve arayüz bunu kullanır. Bilinmeyen id: null.
  function propDims(id) {
    const d = natDims(id);
    if (!d) return null;
    const SC = scaleApi();
    const sd = SC && typeof SC.scaledDims === 'function' ? SC.scaledDims(d.w, d.h, propScale(id)) : null;
    return { w: sd ? sd.w : d.w, h: sd ? sd.h : d.h, anim: d.anim };
  }
  // Eski (küçük) çizim: (x,y) sol-üst, kutu = katalog w,h (doğal boyut).
  function legacyProp(ctx, id, x, y, t) {
    if (!hasOwn(D.PROP_BY_ID, id) || !hasOwn(PROP_FN, id)) return;
    const p = D.PROP_BY_ID[id];
    const B = box(ctx, x, y, p.w, p.h);
    PROP_FN[id](B, finiteT(t));
  }
  // Sol-üst köşeden çizim (geriye dönük). Kutu doğal boyuttadır; ölçekli çizim bu kutunun içinde kalır.
  function drawProp(ctx, id, x, y, t) {
    const d = natDims(id);
    if (!d) return;
    drawPropAt(ctx, id, x + Math.floor(d.w / 2), y + d.h, t);
  }
  function hdDraw(hd, ctx, ax, ay, t) {
    try { hd.draw(ctx, Math.round(ax), Math.round(ay), finiteT(t)); } catch (e) { /* bozuk HD çizimi sahneyi düşürmesin */ }
  }
  // Ölçekli çizim: paint(c) çizimi önce bir kayıt tuvaline (yalnız fillStyle/fillRect) yapar; her doğal piksel
  // sahnede (ax,ay) çapasına göre s kat değişir. Küçültmede (s<1) her kaynak piksel kendi hedef hücresine yazılır
  // (ince çizgiler kaybolmaz); büyütmede (s>=1) hedef pikseller kaynaktan en yakın komşuyla örneklenir (boşluksuz).
  // Bulanıklık yok: her hedef piksel tek renk, 1x1 fillRect. ctx bir sarmalayıcı da olabilir (remapCtx).
  function scaledPaint(ctx, ax, ay, s, paint, outline) {
    const entries = [];
    let cur = '#000000';
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const rec = {
      get fillStyle() { return cur; },
      set fillStyle(v) { cur = v; },
      fillRect(x, y, w, h) {
        const x0 = Math.round(x), y0 = Math.round(y);
        const ww = Math.max(1, Math.round(w)), hh = Math.max(1, Math.round(h));
        for (let j = y0; j < y0 + hh; j++) {
          for (let i = x0; i < x0 + ww; i++) {
            entries.push([i, j, cur]);
            if (i < minX) minX = i;
            if (i > maxX) maxX = i;
            if (j < minY) minY = j;
            if (j > maxY) maxY = j;
          }
        }
      },
    };
    paint(rec);
    if (entries.length === 0) return;
    // Hedef piksel listesi [tx, ty, renk] (tx, ty: çapaya göre ofset; sahne pikseli = ax+tx, ay+ty).
    const pix = [];
    if (s < 1) {
      const out = new Map();
      for (const e of entries) out.set(Math.floor((e[0] - ax) * s) + ',' + Math.floor((e[1] - ay) * s), e);
      for (const [key, e] of out) {
        const [tx, ty] = key.split(',').map(Number);
        pix.push([tx, ty, e[2]]);
      }
    } else {
      const cells = new Map();
      for (const e of entries) cells.set(e[0] + ',' + e[1], e[2]);
      const tx0 = Math.floor((minX - ax) * s), tx1 = Math.ceil((maxX + 1 - ax) * s);
      const ty0 = Math.floor((minY - ay) * s), ty1 = Math.ceil((maxY + 1 - ay) * s);
      for (let ty = ty0; ty < ty1; ty++) {
        const sy = ay + Math.floor((ty + 0.5) / s);
        for (let tx = tx0; tx < tx1; tx++) {
          const c = cells.get((ax + Math.floor((tx + 0.5) / s)) + ',' + sy);
          if (c === undefined) continue;
          pix.push([tx, ty, c]);
        }
      }
    }
    // Ölçekleme sonrası 1 px dış çizgi (outline verilmişse): dolu hedef pikselin dört komşusundan boş olanlar koyu renk (yalnız ay satırının üstünde).
    if (outline) {
      const occ = new Set(pix.map((p) => p[0] + ',' + p[1]));
      ctx.fillStyle = outline;
      for (const [tx, ty] of pix) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (ty + dy >= 0) continue; // taban çizgisi (ay) altına taşmaz: okunabilirlik tabanı değişmez
          const k = (tx + dx) + ',' + (ty + dy);
          if (occ.has(k)) continue;
          occ.add(k);
          ctx.fillRect(ax + tx + dx, ay + ty + dy, 1, 1);
        }
      }
    }
    for (const [tx, ty, c] of pix) {
      ctx.fillStyle = c;
      ctx.fillRect(ax + tx, ay + ty, 1, 1);
    }
  }
  // Sahne TV'si küçültmesi (dilimleme): doğal 64x56 kutudan sabit satır/sütunlar çıkarılır -> 54x45 (yükseklik ~%20 az).
  // Kesirli ölçek YOK: kalan her piksel 1:1'dir (kadran, köşe, panjur bozulmaz). Çıkarılanlar yalnız düz bölgelerdir:
  // ekran penceresinin sütun/satırları ve sehpa ayağının orta kısmı. Kanal resmi (34x22) hiç küçülmez; ekranın siyah payı daralır.
  const TV_CUT_X = Object.freeze([13, 17, 21, 25, 29, 34, 38, 42, 46, 50]);
  const TV_CUT_Y = Object.freeze([5, 7, 15, 24, 31, 32, 44, 45, 46, 47, 48]);
  const cutMap = (cut, v) => { let n = 0; for (const c of cut) if (c < v) n++; return v - n; }; // çıkarılan v: sonraki kalan hücre
  // Sahnedeki TV kutusu (alt-orta çapa TV_POS); isabet alanı ve gölge bunu kullanır.
  const TV_BOX = Object.freeze({
    x: D.TV_POS.ax - (D.TV_POS.w - TV_CUT_X.length) / 2, y: D.TV_POS.ay - (D.TV_POS.h - TV_CUT_Y.length),
    w: D.TV_POS.w - TV_CUT_X.length, h: D.TV_POS.h - TV_CUT_Y.length,
  });
  // paint(c): doğal kutuya (sol-üst ox,oy) çizer; sonuç dilimlenip TV_BOX'a 1x1 yazılır. keepCut: çıkarılan hücredeki
  // piksel, hedef boşsa kullanılır (çapraz anten/ayak çizgisi kopmasın); false: tamamen atılır (cam katmanı).
  // Aynı hücreye son yazılan geçerlidir; bu yüzden saydam cam katmanı gövde/ekranla AYNI kayda konmaz.
  function sliceTv(ctx, ox, oy, keepCut, paint) {
    const cells = new Map();
    let cur = '#000000', curA = 1;
    const rec = {
      get fillStyle() { return cur; },
      set fillStyle(v) { if (typeof v === 'string') cur = v; }, // tuval gibi: geçersiz renk yok sayılır
      get globalAlpha() { return curA; },
      set globalAlpha(v) { curA = v; },
      fillRect(x, y, w, h) {
        const x0 = Math.round(x) - ox, y0 = Math.round(y) - oy;
        const ww = Math.max(1, Math.round(w)), hh = Math.max(1, Math.round(h));
        for (let j = y0; j < y0 + hh; j++) {
          const cy = TV_CUT_Y.includes(j), ty = cutMap(TV_CUT_Y, j);
          for (let i = x0; i < x0 + ww; i++) {
            const soft = cy || TV_CUT_X.includes(i);
            if (soft && !keepCut) continue;
            const key = cutMap(TV_CUT_X, i) + ',' + ty;
            const e = cells.get(key);
            if (soft && e && !e[2]) continue;
            cells.set(key, [cur, curA, soft]);
          }
        }
      },
    };
    paint(rec);
    const prev = ctx.globalAlpha;
    for (const [key, e] of cells) {
      const k = key.indexOf(',');
      ctx.fillStyle = e[0];
      ctx.globalAlpha = e[1];
      ctx.fillRect(TV_BOX.x + Number(key.slice(0, k)), TV_BOX.y + Number(key.slice(k + 1)), 1, 1);
    }
    ctx.globalAlpha = prev;
  }
  // Sahne TV'si: gövde (dilimlenmiş) -> ekran ve kanal (hedef boyutta, 1:1) -> cam katmanı (saydam, ekranın üstüne harmanlanır).
  function drawSceneTv(ctx, channelId, t, on, theme, frame) {
    const P = D.TV_POS, S = P.screen;
    const ox = P.ax - P.w / 2, oy = P.ay - P.h;
    sliceTv(ctx, ox, oy, true, (c) => drawTvBody(c, ox, oy, channelId, t, theme, frame));
    const x1 = cutMap(TV_CUT_X, S.x), y1 = cutMap(TV_CUT_Y, S.y);
    const sw = cutMap(TV_CUT_X, S.x + S.w) - x1, sh = cutMap(TV_CUT_Y, S.y + S.h) - y1;
    drawTvScreen(ctx, TV_BOX.x + x1, TV_BOX.y + y1, sw, sh, channelId, t, on);
    if (on && frame && typeof frame.overlay === 'function') {
      sliceTv(ctx, ox, oy, false, (c) => frame.overlay(c, ox, oy, P.w, P.h, finiteT(t)));
    }
  }
  // Ölçekli ya da doğal çizim (alt-orta nokta tamsayıya yuvarlanır). paint(c): c'ye çizen fonksiyon.
  // Küçük siluetleri okunan üç eşya (kupa, saat, gitar): ölçekleme sonrası 1 px koyu dış çizgi.
  const OUTLINE_C = '#0b0710';
  const OUTLINE_IDS = new Set(['kupa', 'saat', 'gitar']);
  function paintScaled(ctx, id, ax, ay, paint, outline) {
    if (!ctx) return;
    const ix = Math.round(ax), iy = Math.round(ay);
    const s = propScale(id);
    const ol = outline ? OUTLINE_C : null;
    if (s === null || Math.abs(s - 1) < 1e-9) {
      if (ol) scaledPaint(ctx, ix, iy, 1, (c) => paint(c, ix, iy), ol);
      else paint(ctx, ix, iy);
      return;
    }
    scaledPaint(ctx, ix, iy, s, (c) => paint(c, ix, iy), ol);
  }
  // Alt-orta (ax,ay) noktasından çizim: sahne düzeni bunu kullanır. Gerçekçi ölçek uygulanır.
  function drawPropAt(ctx, id, ax, ay, t) {
    const d = natDims(id);
    if (!d) return;
    paintScaled(ctx, id, ax, ay, (c, ix, iy) => {
      const hd = hdDef(id);
      if (hd) { hdDraw(hd, c, ix, iy, t); return; }
      legacyProp(c, id, ix - Math.floor(d.w / 2), iy - d.h, t);
    }, OUTLINE_IDS.has(id));
  }

  // Gölge (ortak yardımcı): (cx,y) tabanın orta noktası, w genişlik. kind 'ground': yer elipsi; 'shelf' ve
  // 'contact': 1 px temas şeridi (raf, ince temas). Yarı saydamlık ctx.globalAlpha ile (renk hex kalır). Tamsayı koordinat; sahne dışı kırpılır.
  const SHADOW_C = '#0a0812';
  function shadow(ctx, cx, y, w, alpha, kind) {
    if (!ctx) return;
    const B = box(ctx, 0, 0, D.SCENE.w, D.SCENE.h);
    const X = Math.round(cx), Y = Math.round(y), W = Math.max(1, Math.round(Number(w) || 1));
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = clampN(alpha, 0, 1);
    if (kind === 'shelf' || kind === 'contact') fr(B, X - Math.floor(W / 2), Y, W, 1, SHADOW_C);
    else if (kind === 'wall') fr(B, X - Math.floor(W / 2), Y, W, 1, SHADOW_C); // duvar esyasi: duvarda ince gölge çizgisi
    else disc(B, X, Y, W / 2, Math.max(1, Math.round(W / 10)), SHADOW_C);
    ctx.globalAlpha = prev;
  }

  // Zemin teması (zemin rengine göre): floor = odanın zemin rengi. Koyu zeminde siyah gölge okunmaz; bu yüzden altına önce
  // zeminden biraz açık, saydam ince bir 'temas aydınlığı', sonra kademeli koyu gölge konur. Açık zeminde yalnız gölge.
  // (cx,y): tabanın orta noktası; hiçbir kademe y satırının üstüne çıkmaz (eşyanın arkasında leke görünmez).
  const DARK_FLOOR = 70; // luminans eşiği (0..255)
  const isDarkFloor = (floor) => { const q = rgbOf(floor); return 0.299 * q[0] + 0.587 * q[1] + 0.114 * q[2] < DARK_FLOOR; };
  function halfDisc(ctx, cx, y, w, h, alpha, c) {
    const B = box(ctx, 0, 0, D.SCENE.w, D.SCENE.h);
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = clampN(alpha, 0, 1);
    for (let k = 0; k < h; k++) {
      const u = (k + 0.5) / h, hw = Math.round((w / 2) * Math.sqrt(1 - u * u));
      fr(B, Math.round(cx) - hw, Math.round(y) + k, 2 * hw, 1, c);
    }
    ctx.globalAlpha = prev;
  }
  function groundContact(ctx, cx, y, w, floor, lifted) {
    if (!ctx) return;
    const k = lifted ? 0.5 : 1, W = Math.max(4, Math.round(w)) + (lifted ? 6 : 0);
    if (isDarkFloor(floor)) {
      halfDisc(ctx, cx, y, W + 8, 5, 0.42 * k, mix(floor, '#ffd9a8', 0.32));
      halfDisc(ctx, cx, y, W + 4, 4, 0.25 * k, SHADOW_C);
    } else halfDisc(ctx, cx, y, W + 6, 4, 0.22 * k, SHADOW_C);
    halfDisc(ctx, cx, y, W + 2, 3, 0.6 * k, SHADOW_C);
    halfDisc(ctx, cx, y, W * 0.75, 2, 0.6 * k, SHADOW_C);
  }

  // =====================================================================
  // 1b) ULTIMA DİYARI TEMASI (theme:'ultima'). Yalnızca tema aktifken kullanılır; varsayılan çizim değişmez.
  // Palet: parşömen krem, altın, zümrüt, bordo, kahve. Tüm çizimler orijinal; hiçbir marka/telif varlığı kullanılmaz.
  // =====================================================================
  const ULT = Object.freeze({
    stone: '#4e4638', stoneB: '#564d3e', stoneC: '#463f33', stoneHi: '#6b604e', mortar: '#25201a',
    moss: '#2f8f5b', beam: '#5a3a1e', beamD: '#2b1a0c', beamHi: '#7a5430',
    wood: '#6b4424', woodHi: '#8a6038', woodD: '#3f2612', skirt: '#4a2e18', skirtHi: '#8a5a2a',
    gold: '#d6a646', goldD: '#8a6428', bordo: '#7a1f2b', emerald: '#2f8f5b', parch: '#f4e7c9', kahve: '#1b0f09',
    iron: '#2a2420', ironD: '#1b1612', stoneFr: '#6b604e', sill: '#8a7d68',
    glassA: '#cfe6e0', glassB: '#9fc9c0', glassC: '#6aa39a',
    warm: '#ffd98a', flameA: '#e8a33a', flameB: '#f2c14e', core: '#fff1c4', glow: '#ffb347',
    spark: '#fff3c4',
  });
  const THEME_ULTIMA = 'ultima';
  const lumaOf = (r, gc, b) => 0.299 * r + 0.587 * gc + 0.114 * b;

  // Renk yeniden eşleme (ortak yardımcı). Luminans korunur; ton/doygunluk sıcak altın, zümrüt ya da bordoya kayar.
  // Geçersiz (hex olmayan) giriş olduğu gibi döner; hiçbir zaman hata fırlatmaz. Sonuç her zaman '#rrggbb'.
  const remapCache = new Map();
  function remapColor(c) {
    if (typeof c !== 'string' || !HEX_RE.test(c.trim())) return c;
    const key = c.trim().toLowerCase();
    if (remapCache.has(key)) return remapCache.get(key);
    const rgb = rgbOf(key);
    const r = rgb[0], gc = rgb[1], b = rgb[2];
    const Y = lumaOf(r, gc, b);
    const mx = Math.max(r, gc, b), mn = Math.min(r, gc, b);
    let tint;
    if (mx - mn < 18) tint = ULT.gold;                              // nötr: altın
    else if (gc >= r && gc >= b) tint = ULT.emerald;                // yeşil ağırlıklı: zümrüt
    else if (b > r && b >= gc) tint = ULT.emerald;                  // mavi ağırlıklı: zümrüt (serin ton)
    else tint = (r - Math.max(gc, b)) >= 40 ? ULT.bordo : ULT.gold; // kırmızı ağırlıklı: bordo, değilse altın
    if (Y > 150) tint = mix(tint, ULT.parch, clampN((Y - 150) / 100, 0, 1)); // parlak tonlar krem-altına
    const T = rgbOf(tint), tY = lumaOf(T[0], T[1], T[2]);
    const k = tY > 0 ? Y / tY : 0;
    // Çıktı = %20 gri(Y) + %80 (ton * Y/tonY): luminans doğrusal olarak Y'de kalır; yalnız ton değişir.
    const out = hexOf(0.2 * Y + 0.8 * T[0] * k, 0.2 * Y + 0.8 * T[1] * k, 0.2 * Y + 0.8 * T[2] * k);
    if (remapCache.size > 512) remapCache.clear();
    remapCache.set(key, out);
    return out;
  }
  // ctx sarmalayıcı: yalnız fillStyle atamasını yeniden eşler; fillRect ve diğer her şey aynen iletilir.
  function remapCtx(ctx) {
    return new Proxy(ctx, {
      get(t, k) { const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; },
      set(t, k, v) { t[k] = k === 'fillStyle' ? remapColor(v) : v; return true; },
    });
  }
  // Eşya adından sabit tohum (deterministik).
  function strSeed(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    return h >>> 0;
  }
  // Mum ışığı parıltısı: eşya başına yavaş döngü (6.5 sn); her döngünün ilk 0.6 sn'sinde 2-4 piksel, ust-sol vurgu.
  // Deterministik (t + eşya tohumu). reduced-motion'da hiç çizilmez.
  const SPARK_PERIOD = 6.5, SPARK_ON = 0.6;
  function sparkle(ctx, id, ax, ay, t) {
    const d = propDims(id);
    if (!d) return;
    const seed = strSeed(String(id));
    const tt = finiteT(t) + ((seed % 1000) / 1000) * SPARK_PERIOD;
    const n = Math.floor(tt / SPARK_PERIOD);
    if (tt - n * SPARK_PERIOD > SPARK_ON) return;
    const x0 = Math.round(ax) - Math.floor(d.w / 2), y0 = Math.round(ay) - d.h;
    const B = box(ctx, x0, y0, d.w, d.h);
    const cnt = 2 + Math.floor(hash(n, seed, 7) * 3);
    const spanX = Math.max(1, d.w - 4), spanY = Math.max(1, Math.floor(d.h / 3));
    for (let k = 0; k < cnt; k++) {
      const px = 2 + Math.floor(hash(n, seed, 11 + k * 2) * spanX);
      const py = 1 + Math.floor(hash(n, seed, 12 + k * 2) * spanY);
      put(B, px, py, ULT.spark);
    }
  }
  // Tema eşya çizimi: fillStyle yeniden eşlenir; tema aktifken parıltı eklenir (reduced-motion'da yok).
  function drawPropThemed(ctx, id, ax, ay, t, reduced) {
    drawPropAt(remapCtx(ctx), id, ax, ay, t);
    if (!reduced) sparkle(ctx, id, ax, ay, t);
  }

  // =====================================================================
  // 2) TV (44x40 kutu; ekran TV_POS.screen = 5,5,34,22). Kanallar ekran kutusuna çizilir.
  // =====================================================================

  // 3x5 piksel font (yalnızca "TEST" için).
  const GLYPH = {
    T: ['###', '.#.', '.#.', '.#.', '.#.'],
    E: ['###', '#..', '##.', '#..', '###'],
    S: ['###', '#..', '###', '..#', '###'],
  };

  // Araba: sabit gün batımı; güneş ufukta, araba perspektifle uzaklaşır (12 sn'de bir döngü).
  function chAraba(B, t) {
    const W = B.w, H = B.h, HZ = 14;
    for (let y = 0; y < HZ; y++) {
      const u = y / HZ;
      fr(B, 0, y, W, 1, u < 0.5 ? mix('#1b2a5a', '#7a3a6a', u * 2) : mix('#7a3a6a', '#ff8a3a', (u - 0.5) * 2));
    }
    disc(B, 17, HZ, 7, 7, '#ff9a4a');
    disc(B, 17, HZ, 5, 5, '#ffd23a');
    disc(B, 17, HZ, 3, 3, '#fff3b0');
    for (let x = 0; x < W; x++) {
      const hy = HZ - 1 - Math.round(1.5 * Math.sin(x * 0.4) + Math.sin(x * 0.9 + 1));
      fr(B, x, hy, 1, HZ - hy, '#3a1f3a');
    }
    fr(B, 0, HZ, W, H - HZ, '#3b3340');
    for (let y = HZ; y < H; y++) {
      const half = 1 + ((y - HZ) / (H - 1 - HZ)) * 11;
      fr(B, Math.round(17 - half), y, Math.round(half * 2), 1, '#2a2a33');
    }
    const off = mod(Math.floor(t * 12), 4);
    for (let y = HZ + 1; y < H; y++) if (mod(y + off, 4) < 2) put(B, 17, y, '#f2e6c0');
    // Araba: p=0 yakın ve büyük, p=1 ufukta ve küçük
    const p = mod(t / 12, 1);
    const s = 1 - 0.85 * p;
    const cw = Math.max(2, Math.round(10 * s)), chh = Math.max(2, Math.round(4 * s));
    const cxr = Math.round(17 + 5 * (1 - p));
    const cy = Math.round(HZ + 2 + 4 * (1 - p));
    const bx = cxr - Math.floor(cw / 2), by = cy - chh;
    const rh = Math.max(1, Math.round(chh * 0.7));
    fr(B, bx, by, cw, chh, '#c8433b');
    fr(B, bx + Math.round(cw * 0.25), by - rh, Math.max(1, Math.round(cw * 0.5)), rh, '#8a2a20');
    put(B, bx, by + 1, '#ff3b3b'); put(B, bx + cw - 1, by + 1, '#ff3b3b');
    put(B, bx, cy, '#111118'); put(B, bx + cw - 1, cy, '#111118');
  }

  // Yağmur: pencere ardında damlalar; çerçeve üstte.
  function chYagmur(B, t) {
    const W = B.w, H = B.h;
    fr(B, 0, 0, W, H, '#16233a');
    for (let i = 0; i < 12; i++) {
      put(B, Math.floor(hash(i, 8, 0) * W), 14 + Math.floor(hash(i, 9, 0) * 7), mix('#16233a', '#ffd27a', 0.3 + 0.3 * hash(i, 10, 0)));
    }
    for (let j = 0; j < 18; j++) {
      const sp = 0.8 + 0.6 * hash(j, 2, 0);
      const u = mod(hash(j, 1, 0) + t * sp * 0.9, 1);
      const x = Math.floor(hash(j, 3, 0) * W), y = Math.floor(u * H);
      put(B, x, y, '#9fd0ff'); put(B, x, y - 1, '#4a6a90'); put(B, x, y - 2, '#2a3f60');
    }
    fr(B, 16, 0, 2, H, '#2b2f3c');
    fr(B, 0, 10, W, 2, '#2b2f3c');
    for (let k = 0; k < 6; k++) put(B, 3 + k * 5, 3 + ((k * 7) % 5), '#8fb8e0');
  }

  // Uzay: kayan yıldızlar, gezegen halkası, dönen asteroit ve yukarı çıkan roket.
  function chUzay(B, t) {
    const W = B.w, H = B.h;
    fr(B, 0, 0, W, H, '#050818');
    for (let i = 0; i < 26; i++) {
      const sx = Math.floor(mod(hash(i, 0, 1) * W - t * (2 + 4 * hash(i, 1, 1)), W));
      const sy = Math.floor(hash(i, 2, 1) * H);
      put(B, sx, sy, mix('#2a3050', '#ffffff', 0.5 + 0.5 * Math.sin(t * 3 + i * 1.7)));
    }
    for (let a = 0; a < 360; a += 5) {
      const rad = a * Math.PI / 180;
      put(B, Math.floor(26 + Math.cos(rad) * 8), Math.floor(7 + Math.sin(rad) * 2), '#e8d8ff');
    }
    disc(B, 26, 7, 4.5, 4.5, '#7a4aa8');
    disc(B, 25, 6.5, 4, 4, '#c77dff');
    const ax = mod(t * 5, W + 10) - 5, ay = 15 + Math.round(3 * Math.sin(t * 0.7));
    disc(B, ax, ay, 2, 1.6, '#8a7a6a');
    put(B, Math.floor(ax) - 2, ay, '#5a4a3a');
    const rx = 22, ry = 20 - mod(t * 4, 24);
    fr(B, rx, ry - 3, 3, 6, '#e6e6e6');
    put(B, rx + 1, ry - 4, '#c8433b');
    put(B, rx + 1, ry - 1, '#2a6aa8');
    put(B, rx - 1, ry + 1, '#c8433b'); put(B, rx + 3, ry + 1, '#c8433b');
    fr(B, rx, ry + 3, 3, 2, mix('#ff7a1a', '#ffe36a', 0.5 + 0.5 * Math.sin(t * 20)));
    put(B, rx + 1, ry + 5, '#ff3b00');
  }

  // Akvaryum: su bantları, kum, sallanan yosun, kabarcık ve yüzen balıklar.
  function chAkvaryum(B, t) {
    const W = B.w, H = B.h;
    for (let y = 0; y < H; y++) fr(B, 0, y, W, 1, mix('#2a8ac8', '#0a2a5a', y / (H - 1)));
    fr(B, 0, H - 3, W, 3, '#d9b070');
    fr(B, 0, H - 3, W, 1, '#f0d090');
    const plants = [[4, 9, 0], [14, 7, 1], [27, 10, 2]];
    for (const [x0, hgt, s] of plants) {
      for (let y = 0; y < hgt; y++) {
        const px = x0 + Math.round(Math.sin(t * 1.3 + s + y * 0.3) * 1.2 * (y / hgt));
        put(B, px, H - 4 - y, mix('#2f7a3a', '#7acc6a', y / hgt));
      }
    }
    for (let i = 0; i < 6; i++) {
      const u = mod(hash(i, 3, 0) + t * 0.12 * (0.6 + hash(i, 4, 0)), 1);
      const by = Math.floor((H - 4) * (1 - u));
      const bx = Math.floor(hash(i, 5, 0) * W + Math.sin(t + i) * 0.5);
      put(B, bx, by, '#bfe6ff');
    }
    const FC = ['#ff9a3a', '#f2e36a', '#ff5a7a'];
    for (let f = 0; f < 3; f++) {
      const dir = f % 2 ? 1 : -1, spd = 3 + f;
      const pos = mod(hash(f, 6, 0) * (W + 10) + dir * t * spd, W + 10) - 5;
      const bx = Math.floor(pos), by = 4 + f * 5 + Math.round(Math.sin(t * 2 + f));
      fr(B, bx + 1, by, 4, 3, FC[f]);
      if (dir > 0) {
        put(B, bx, by, FC[f]); put(B, bx, by + 2, FC[f]); put(B, bx + 4, by + 1, '#111118');
      } else {
        put(B, bx + 5, by, FC[f]); put(B, bx + 5, by + 2, FC[f]); put(B, bx + 1, by + 1, '#111118');
      }
    }
  }

  // Test deseni: renk çubukları, "TEST" yazısı, kayan tarama çizgisi.
  function chTest(B, t) {
    const W = B.w, H = B.h;
    const bars = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
    const bw = Math.ceil(W / bars.length);
    for (let i = 0; i < bars.length; i++) fr(B, i * bw, 0, bw, 16, bars[i]);
    fr(B, 0, 16, W, H - 16, '#000000');
    const word = 'TEST';
    const x0 = Math.floor((W - (word.length * 4 - 1)) / 2), y0 = 17;
    for (let i = 0; i < word.length; i++) {
      const gl = GLYPH[word.charAt(i)];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 3; c++) {
          if (gl[r].charAt(c) === '#') put(B, x0 + i * 4 + c, y0 + r, '#f2e36a');
        }
      }
    }
    fr(B, 0, Math.floor(mod(t * 8, H)), W, 1, '#ffffff');
  }

  // Gece şehri: titreyen yıldızlar, hilal ay, siluet binalar ve yanıp sönen pencereler.
  function chSehir(B, t) {
    const W = B.w, H = B.h;
    fr(B, 0, 0, W, H, '#0b0f2a');
    for (let i = 0; i < 14; i++) {
      const x = Math.floor(hash(i, 11, 0) * W), y = Math.floor(hash(i, 12, 0) * 10);
      put(B, x, y, mix('#2a3060', '#ffffff', (0.5 + 0.5 * Math.sin(t * 2 + i * 1.7)) * 0.9));
    }
    disc(B, 28, 4, 3, 3, '#f2eee4');
    disc(B, 29.5, 3.2, 2.8, 2.8, '#0b0f2a');
    for (let i = 0; i < 9; i++) {
      const bx = i * 4;
      const hb = 8 + Math.floor(hash(i, 13, 0) * 9);
      const top = H - hb;
      fr(B, bx, top, 4, hb, '#1a1e3a');
      fr(B, bx, top, 4, 1, '#243050');
      for (let wy = top + 2; wy < H - 2; wy += 3) {
        const lit = hash(i * 7 + wy, Math.floor(t * 0.7 + hash(i, wy, 20) * 3), 3) > 0.45;
        put(B, bx + 1, wy, lit ? '#ffd27a' : '#2a2f50');
      }
    }
    fr(B, 0, H - 2, W, 2, '#070a18');
  }

  // Şömine: duvar, odun, dans eden alevler ve kıvılcımlar.
  function chAtes(B, t) {
    const W = B.w, H = B.h;
    fr(B, 0, 0, W, H, '#2a1410');
    for (let y = 2; y < H; y += 4) fr(B, 0, y, W, 1, '#3a1e16');
    fr(B, 4, 7, 26, 13, '#5a3a2a');
    fr(B, 7, 10, 20, 10, '#0a0606');
    fr(B, 9, 18, 16, 2, '#5a3018');
    line(B, 10, 17, 22, 19, '#7a4a24');
    for (let x = 8; x <= 25; x++) {
      const edge = 1 - Math.abs(x - 16.5) / 9;
      const hgt = Math.max(0, Math.round((6 + 4 * (0.5 + 0.5 * Math.sin(x * 0.7 + t * 7)) + 2 * (0.5 + 0.5 * Math.sin(x * 1.9 - t * 9))) * edge));
      for (let dy = 0; dy <= hgt; dy++) {
        const ratio = Math.min(1, dy / Math.max(1, hgt));
        const c = ratio < 0.5 ? mix('#c81e00', '#ff7a1a', ratio * 2) : mix('#ff7a1a', '#ffe36a', (ratio - 0.5) * 2);
        put(B, x, 17 - dy, c);
      }
    }
    for (let k = 0; k < 6; k++) {
      const u = mod(hash(k, 20, 0) + t * 0.6 * (0.5 + hash(k, 21, 0)), 1);
      const sx = 12 + Math.floor(hash(k, 22, 0) * 10) + Math.round(Math.sin(t * 3 + k));
      put(B, sx, Math.floor(17 - u * 14), '#ffd23a');
    }
    fr(B, 6, 20, 22, 2, '#3a3a40');
  }

  // Bilinmeyen / boş kanal: deterministik statik gürültü.
  function chNoise(B, t) {
    const f = Math.floor(t * 20);
    for (let y = 0; y < B.h; y++) {
      for (let x = 0; x < B.w; x++) {
        const v = Math.floor(hash(x, y, f) * 256);
        put(B, x, y, hexOf(v, v, v));
      }
    }
  }

  const CHANNEL_FN = {
    araba: chAraba, yagmur: chYagmur, uzay: chUzay, akvaryum: chAkvaryum,
    test: chTest, sehir: chSehir, ates: chAtes,
  };

  // TV: (x,y) sol-üst köşe; kutu 64x56 (TV_POS). on=false: kapalı cam.
  // Kanal içeriği 34x22 alanda (ekranın ortasında, x+6 y+4) 1:1 piksel çizilir; çevresi CRT siyahı.
  const TV_CH_OFF = Object.freeze({ w: 34, h: 22 });
  // frame (opsiyonel): oda varyantının TV çerçevesi ({draw(ctx,x,y,w,h,t)}); verilirse gövde/sehpa onunla çizilir.
  function drawTv(ctx, x, y, channelId, t, on, theme, frame) {
    const P = D.TV_POS, S = P.screen;
    drawTvBody(ctx, x, y, channelId, t, theme, frame);
    drawTvScreen(ctx, x + S.x, y + S.y, S.w, S.h, channelId, t, on);
    // Model overlay'i (cam yansıması, plazma/hologram ışığı): yalnız TV açıkken, ekran içeriğinin üstüne.
    if (on && frame && typeof frame.overlay === 'function') frame.overlay(ctx, x, y, P.w, P.h, finiteT(t));
  }
  // Gövde ve sehpa (ekran penceresi hariç; onu drawTvScreen boyar).
  function drawTvBody(ctx, x, y, channelId, t, theme, frame) {
    const P = D.TV_POS;
    const B = box(ctx, x, y, P.w, P.h);
    const ul = theme === THEME_ULTIMA;
    if (frame && typeof frame.draw === 'function') {
      // Kanal sırası (kadran ibresi için); bilinmeyen kanal -1.
      const chIdx = D.TV_CHANNELS.findIndex((c) => c.id === channelId);
      frame.draw(ctx, x, y, P.w, P.h, finiteT(t), chIdx);
    } else {
      // Gövde (64x38): dış çerçeve, üst parlak kenar, alt koyu kenar; boyun 38..39
      // Ultima: ahşap gövde + altın kenar çerçeve (aynı geometri, yalnız renk).
      fr(B, 0, 0, 64, 38, ul ? ULT.woodD : '#2b2b33');
      fr(B, 0, 0, 64, 1, ul ? ULT.gold : '#4a4a56');
      fr(B, 0, 0, 1, 38, ul ? ULT.goldD : '#3a3a46');
      fr(B, 63, 0, 1, 38, ul ? ULT.kahve : '#1a1a20');
      fr(B, 0, 37, 64, 1, ul ? ULT.kahve : '#1a1a20');
      // Sehpa: üst tabla 38..41 (gövdenin hemen altı: TV tabanı tablanın üst yüzeyine değer), ayaklar 42..55 (zemin satırı 55)
      fr(B, 4, 38, 56, 4, ul ? ULT.wood : '#6a4a2a');
      fr(B, 4, 38, 56, 1, ul ? ULT.woodHi : '#8a6a3a');
      fr(B, 4, 41, 56, 1, ul ? ULT.woodD : '#4a3018');
      fr(B, 6, 42, 3, 14, ul ? ULT.woodD : '#4a3018');
      fr(B, 55, 42, 3, 14, ul ? ULT.woodD : '#4a3018');
      if (ul) { // altın kenar cerceve: ekran çevresi (kanal içeriğine dokunmaz)
        fr(B, 1, 1, 62, 1, ULT.goldD);
        fr(B, 1, 35, 62, 1, ULT.goldD);
      }
    }
  }
  // Ekran: (x,y) sol-üst, w x h (doğal 46x30; sahnede 36x24). CRT siyahı zemin; kanal her zaman 34x22, ortalanmış ve 1:1.
  function drawTvScreen(ctx, x, y, w, h, channelId, t, on) {
    const SB = box(ctx, x, y, w, h);
    fr(SB, 0, 0, w, h, '#0b0b10');
    if (!on) {
      line(SB, 12, 12, 20, 6, '#2a3040');
      line(SB, 14, 14, 22, 8, '#222838');
      return;
    }
    const C = TV_CH_OFF;
    const CB = box(ctx, x + Math.floor((w - C.w) / 2), y + Math.floor((h - C.h) / 2), C.w, C.h);
    const fn = hasOwn(CHANNEL_FN, channelId) ? CHANNEL_FN[channelId] : chNoise;
    fn(CB, finiteT(t));
  }

  // =====================================================================
  // 3) ÇİÇEKLER (16x26). Saksı alt kısımda (12x7), bitki üstte.
  // rot = çürüme oranı: <0.4 canlı, 0.4-0.7 solgun, 0.7-1.0 kuru, >=1 çürük. Sürekli değer.
  // =====================================================================

  const DEAD = { a: '#3a2616', b: '#1e1410', c: '#5a4020' };
  // Taç yaprağı sayısı: yaprak tarzı türlerde yaprak düşmesi bu sayıya göre (sırayla) olur.
  const PET = { papatya: 8, lale: 3, gelincik: 4, gul: 4 };
  // Gövde eğimi (bükülme) miktarı.
  const BEND = { ayciceegi: 1, gelincik: 1, nergis: 1, orkide: 4 };
  // Yerde duran yaprakların sabit konumları (sırayla dolar).
  const FALL = [[1, 18], [13, 17], [3, 16], [11, 15], [5, 14], [9, 13], [2, 12], [12, 11]];

  function speciesOf(id) { return hasOwn(D.SPECIES_BY_ID, id) ? D.SPECIES_BY_ID[id] : null; }

  function drawPot(B) {
    fr(B, 2, 19, 12, 1, '#c8743f');
    fr(B, 3, 20, 10, 5, '#a0522d');
    fr(B, 4, 25, 8, 1, '#7a3b24');
    fr(B, 3, 20, 10, 1, '#b8643a');
  }

  // Çizgi-bağlantılı gövde (quadratic Bezier, bükülme parametreli).
  function stem(B, x0, y0, x1, y1, bend, c) {
    curve(B, x0, y0, (x0 + x1) / 2 + bend, (y0 + y1) / 2, x1, y1, c);
  }
  function leaf(B, x, y, dir, c) {
    put(B, x + dir, y, c); put(B, x + 2 * dir, y - 1, c); put(B, x + 3 * dir, y - 2, c); put(B, x + 2 * dir, y, c);
  }
  function bud(B, x, y, col) {
    disc(B, x, y, 1.6, 2.1, col.a);
    put(B, x - 1, y + 2, col.c); put(B, x + 1, y + 2, col.c);
  }

  // Çiçek başları (merkez cx,cy; sc ölçek; hid = düşmüş taç yaprağı sayısı; t = salınım/parıltı).
  function bSun(B, cx, cy, sc, c) {
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      disc(B, cx + Math.cos(a) * 3 * sc, cy + Math.sin(a) * 3 * sc, 1.5 * sc + 0.4, 1.5 * sc + 0.4, c.a);
    }
    disc(B, cx, cy, 2.2 * sc, 2.2 * sc, c.b);
    const dk = mix(c.b, '#000000', 0.35);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) put(B, cx + dx, cy + dy, dk);
  }
  function bDaisy(B, cx, cy, sc, c, hid) {
    for (let k = 0; k < 8; k++) {
      if (k < hid) continue;
      const a = k * Math.PI / 4;
      disc(B, cx + Math.cos(a) * 3 * sc, cy + Math.sin(a) * 3 * sc, 1.4 * sc + 0.3, 1.4 * sc + 0.3, c.a);
    }
    disc(B, cx, cy, 1.8 * sc + 0.2, 1.8 * sc + 0.2, c.b);
  }
  function bCactus(B, cx, cy, sc, c) {
    disc(B, cx, cy, 2.2 * sc + 0.3, 1.8 * sc + 0.3, c.a);
    put(B, cx, cy, c.b);
  }
  function bTulip(B, cx, cy, sc, c, hid) {
    const lobes = [[-2, -2, 2, 4], [-1, -3, 3, 5], [1, -2, 2, 4]];
    for (let i = 0; i < 3; i++) {
      if (i < hid) continue;
      const L = lobes[i];
      fr(B, cx + L[0], cy + L[1], L[2], L[3], c.a);
    }
    put(B, cx - 1, cy - 3, c.b);
  }
  function bPoppy(B, cx, cy, sc, c, hid) {
    const P = [[-2.4, 0], [2.4, 0], [0, -2.4], [0, 2.4]];
    for (let k = 0; k < 4; k++) {
      if (k < hid) continue;
      disc(B, cx + P[k][0] * sc, cy + P[k][1] * sc, 2 * sc + 0.6, 2 * sc + 0.6, c.a);
    }
    disc(B, cx, cy, 1.3 * sc + 0.4, 1.3 * sc + 0.4, c.b);
  }
  function bLotus(B, cx, cy, sc, c) {
    disc(B, cx, cy - 1, 1.7 * sc + 0.4, 3 * sc + 0.5, c.a);
    disc(B, cx - 2.6 * sc, cy + 0.6, 1.3 * sc + 0.3, 2 * sc + 0.4, c.a);
    disc(B, cx + 2.6 * sc, cy + 0.6, 1.3 * sc + 0.3, 2 * sc + 0.4, c.b);
    put(B, cx, cy + 1, c.b);
  }
  function bDaffodil(B, cx, cy, sc, c, hid) {
    for (let k = 0; k < 6; k++) {
      if (k < hid) continue;
      const a = k * Math.PI / 3;
      disc(B, cx + Math.cos(a) * 2.6 * sc, cy + Math.sin(a) * 2.6 * sc, 1.1 * sc + 0.4, 1.1 * sc + 0.4, c.a);
    }
    disc(B, cx, cy, 1.5 * sc + 0.3, 1.5 * sc + 0.3, c.b);
    put(B, cx, cy, mix(c.b, '#000000', 0.4));
  }
  function bRose(B, cx, cy, sc, c, hid) {
    const P = [[-2.6, 0], [2.6, 0], [0, -2.6], [0, 2.6]];
    for (let k = 0; k < 4; k++) {
      if (k < hid) continue;
      disc(B, cx + P[k][0] * sc, cy + P[k][1] * sc, 1.8 * sc + 0.4, 1.8 * sc + 0.4, c.a);
    }
    disc(B, cx, cy, 2.2 * sc, 2.2 * sc, c.a);
    disc(B, cx, cy, 1.4 * sc, 1.4 * sc, c.b);
    put(B, cx, cy, c.a);
  }
  function bOrchid(B, cx, cy, sc, c) {
    const F = [[cx - 3, cy + 1], [cx + 2, cy], [cx, cy - 3]];
    for (const f of F) {
      const fx = f[0], fy = f[1];
      put(B, fx - 1, fy, c.a); put(B, fx + 1, fy, c.a); put(B, fx, fy - 1, c.a); put(B, fx, fy + 1, c.a);
      put(B, fx - 1, fy - 1, c.a); put(B, fx + 1, fy + 1, c.a);
      put(B, fx, fy, c.b);
    }
  }
  function bMum(B, cx, cy, sc, c) {
    disc(B, cx, cy, 3 * sc + 0.2, 3 * sc + 0.2, c.a);
    for (let k = 0; k < 14; k++) {
      const a = k * Math.PI * 2 / 14;
      put(B, Math.floor(cx + Math.cos(a) * 3.6 * sc), Math.floor(cy + Math.sin(a) * 3.6 * sc), k % 2 ? c.b : c.a);
    }
    disc(B, cx, cy, 1.2 * sc + 0.2, 1.2 * sc + 0.2, c.b);
  }
  function bNight(B, cx, cy, sc, c, hid, t) {
    const glow = mix(c.a, '#0b1020', 0.7);
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      put(B, Math.floor(cx + Math.cos(a) * 5 * sc), Math.floor(cy + Math.sin(a) * 5 * sc), glow);
    }
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + k * 2 * Math.PI / 5;
      line(B, cx, cy, Math.round(cx + Math.cos(a) * 3.6 * sc), Math.round(cy + Math.sin(a) * 3.6 * sc), c.a);
    }
    disc(B, cx, cy, 1.4 * sc + 0.3, 1.4 * sc + 0.3, mix(c.b, '#ffffff', 0.3 + 0.3 * Math.sin(t * 2)));
  }
  function bCosmic(B, cx, cy, sc, c, hid, t) {
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3 - Math.PI / 2;
      disc(B, cx + Math.cos(a) * 2.6 * sc, cy + Math.sin(a) * 2.6 * sc, 1.5 * sc + 0.3, 1.5 * sc + 0.3, c.a);
    }
    disc(B, cx, cy, 1.8 * sc + 0.3, 1.8 * sc + 0.3, c.b);
    const k = mod(Math.floor(t * 2), 6);
    const a = k * Math.PI / 3 - Math.PI / 2;
    put(B, Math.floor(cx + Math.cos(a) * 4.8 * sc), Math.floor(cy + Math.sin(a) * 4.8 * sc), '#ffffff');
  }

  const BLOOM = {
    ayciceegi: bSun, papatya: bDaisy, kaktus: bCactus, lale: bTulip, gelincik: bPoppy, lotus: bLotus,
    nergis: bDaffodil, gul: bRose, orkide: bOrchid, kasimpati: bMum, gececicegi: bNight, kozmik: bCosmic,
  };
  function drawBloom(B, id, cx, cy, sc, c, hid, t) {
    if (hasOwn(BLOOM, id)) BLOOM[id](B, cx, cy, sc, c, hid, t);
  }

  // Kaktüs: yeşil gövde, kollar, üstte pembe çiçek (stemless).
  function drawCactus(B, st, w, col, tt) {
    const top = st === 1 ? 16 : st === 2 ? 12 : 11 + Math.round(w * 4);
    fr(B, 6, top, 5, 19 - top, col.c);
    put(B, 7, top + 2, '#e8e8c0'); put(B, 9, top + 4, '#e8e8c0');
    if (st === 3) {
      fr(B, 4, top + 4, 2, 2, col.c); fr(B, 4, top + 2, 1, 2, col.c);
      fr(B, 11, top + 5, 2, 2, col.c); fr(B, 12, top + 3, 1, 2, col.c);
      drawBloom(B, 'kaktus', 8, top - 1, 1, col, 0, tt);
    } else if (st === 2) {
      disc(B, 8, top - 1, 1.2, 1.4, col.a);
    } else {
      put(B, 8, top - 1, col.a);
    }
  }

  function drawFlower(ctx, x, y, speciesId, stage, rot, t) {
    const sp = speciesOf(speciesId);
    if (!sp) return;
    const B = box(ctx, x, y, FLOWER_SIZE.w, FLOWER_SIZE.h);
    const st = Math.round(clampN(stage, 0, 3));
    const r = clampN(rot, 0, 1.2);
    const tt = finiteT(t);
    const idx = Math.max(0, D.SPECIES.indexOf(sp));
    const w = clampN((r - 0.25) / 0.85, 0, 1);   // 0 canlı, 1 ölü
    const fall = clampN((r - 0.2) / 0.9, 0, 1);  // yaprak düşme oranı
    const col = {
      a: mix(sp.pal.a, DEAD.a, w),
      b: mix(sp.pal.b, DEAD.b, w),
      c: mix(sp.pal.c, DEAD.c, w),
    };
    const sway = Math.round(Math.sin(tt * 1.4 + idx * 0.9) * 0.6 * (1 - w));
    drawPot(B);
    if (st === 0) {
      put(B, 6, 18, sp.pal.b); put(B, 9, 18, mix(sp.pal.b, '#3b2416', 0.3)); put(B, 11, 18, sp.pal.b);
      return;
    }
    if (sp.id === 'kaktus') { drawCactus(B, st, w, col, tt); return; }
    const style = sp.rot;
    const droop = style === 'sarkma' ? Math.round(w * 4) : style === 'erime' ? Math.round(w * 5) : 0;
    const sc = style === 'buruş' ? 1 - 0.35 * w : style === 'erime' ? 1 - 0.3 * w : 1;
    const bend = BEND[sp.id] || 0;
    const hidN = hasOwn(PET, sp.id) ? Math.floor(fall * PET[sp.id]) : 0;
    if (st === 1) {
      const tx = 8 + sway, ty = 12 + droop;
      stem(B, 8, 18, tx, ty, bend * 0.5, col.c);
      leaf(B, 8, 16, -1, col.c); leaf(B, 8, 14, 1, col.c);
      put(B, tx, ty, col.c);
      return;
    }
    if (st === 2) {
      const hx = 8 + sway, hy = 10 + droop;
      stem(B, 8, 18, hx, hy, bend, col.c);
      bud(B, hx, hy, col);
      return;
    }
    // Aşama 3: tam açmış çiçek
    const hx = 8 + sway, hy = 8 + droop;
    stem(B, 8, 18, hx, hy, bend, col.c);
    leaf(B, 8, 16, -1, col.c); leaf(B, 8, 14, 1, col.c);
    if (sp.id === 'lotus') { disc(B, 3, 17, 2.2, 1, col.c); disc(B, 13, 17, 2.2, 1, col.c); }
    drawBloom(B, sp.id, hx, hy, sc, col, hidN, tt);
    for (let k = 0; k < hidN; k++) {
      const s = FALL[k % FALL.length];
      fr(B, s[0], s[1], 2, 1, col.a);
    }
    if (style === 'erime') {
      const n = Math.floor(w * 6);
      for (let i = 0; i < n; i++) {
        const dx = [-2, 2, -1, 1, 3, -3][i % 6];
        const yy = Math.min(18, hy + 3 + (i % 4) * 2);
        put(B, hx + dx, yy, mix(col.c, '#5a4020', 0.5));
      }
    }
  }

  // Kesik çiçek (8x16): küçük vazo ve tam açmış çiçek (statik).
  function drawCutFlower(ctx, x, y, speciesId) {
    const sp = speciesOf(speciesId);
    if (!sp) return;
    const B = box(ctx, x, y, CUT_SIZE.w, CUT_SIZE.h);
    const col = { a: sp.pal.a, b: sp.pal.b, c: sp.pal.c };
    line(B, 4, 10, 4, 5, col.c);
    drawBloom(B, sp.id, 4, 4, 0.55, col, 0, 0);
    fr(B, 1, 11, 6, 2, '#7fa8d8');
    fr(B, 2, 13, 4, 2, '#5a80b0');
    fr(B, 2, 15, 4, 1, '#4a6a94');
    put(B, 2, 12, '#c8e4ff');
  }

  // =====================================================================
  // 4) ODA ARKA PLANI (192x112). Renkler dışarıdan; gradyan yok, şeritler serbest.
  // =====================================================================
  // Oda (256x144). Geometri: duvar 0..87; supürgelik 88..91; zemin ufku HZ=92 (zemin 92..143).
  // Tek tahta raf 81..86 (eşya tabanı ay=83, iç yüzey 81..83); vazo rafı 56..61 (ay=58). Pencere 150..200 x 6..46.
  const GEOM = Object.freeze({ W: 256, H: 144, HZ: 92, SK: 88, SHELF_Y: 83, VASE_SHELF_Y: 58 });

  // Zemin lekesi (ortak): geometri ve çizim kuralı showroom-window.js zeminLeke ile paylaşılır (varsayılan, ultima,
  // ortaçağ ve saray odaları aynısını kullanır). Çağrı: zemin ve hali çizildikten sonra, eşyalardan önce.
  function huzmeZemin(ctx, B, o) {
    const P = penceresApi();
    if (!P || typeof P.zeminLeke !== 'function') return;
    const prevA = ctx.globalAlpha;
    P.zeminLeke((x, y, w, h, c, a) => { ctx.globalAlpha = a; fr(B, x, y, w, h, c); }, o);
    ctx.globalAlpha = prevA;
  }

  // Ultima odası: taş duvar, ahşap kiriş, mesaleler (titrer), kemerli taş pencere (korkuluklu), goblen (kalkan),
  // tahta zemin + bordo/altın hali seridi. Geometri varsayılanla aynı (HZ, SK, raflar, ışık huzmesi konumu).
  // Renkler sabit temadan gelir (colors yalnız varsayılan odada kullanılır). t: mesale titremesi; reduced: t=0.
  function drawRoomUltima(ctx, opts) {
    const { W, H, HZ, SK } = GEOM;
    const B = box(ctx, 0, 0, W, H);
    const o = opts || {};
    const tf = o.reduced ? 0 : finiteT(o.t);
    const prevA = ctx.globalAlpha;

    // Taş blok duvar (0..SK-1): derzler harç rengi, bloklar 24x12, alternatif sıralar kaydırmalı.
    fr(B, 0, 0, W, SK, ULT.mortar);
    for (let r = 0, y = 5; y < SK; r++, y += 12) {
      const off = (r % 2) * 12;
      const bh = Math.min(11, SK - y);
      for (let x = -off; x < W; x += 24) {
        const v = hash(r, x, 3);
        const shade = v < 0.4 ? ULT.stone : v < 0.75 ? ULT.stoneB : ULT.stoneC;
        fr(B, x, y, 23, bh, shade);
        fr(B, x, y, 23, 1, ULT.stoneHi);
        if (hash(r, x, 9) < 0.18) { // yosun/zümrüt leke (saydam)
          ctx.globalAlpha = 0.3;
          fr(B, x + 4 + Math.floor(hash(r, x, 10) * 12), y + 4 + Math.floor(hash(r, x, 11) * 4), 3, 1, ULT.moss);
          fr(B, x + 6, y + 5, 1, 1, ULT.moss);
          ctx.globalAlpha = prevA;
        }
      }
    }

    // Ahşap kirişler: üst bant, kiriş uçları koyu
    fr(B, 0, 0, W, 4, ULT.beam);
    fr(B, 0, 4, W, 1, ULT.beamD);
    fr(B, 0, 0, W, 1, ULT.beamHi);
    for (const bx of [0, 63, 127, 191, 252]) { fr(B, bx, 0, 4, 6, ULT.beamD); fr(B, bx, 0, 1, 4, ULT.beamHi); }

    // Kemerli taş pencere (merkez 175, kemer merkezi y=32): dış taş çerçeve yarıçap 24, cam yarıçap 21.
    const WX = 175, WY = 32;
    for (let y = 8; y <= 46; y++) {
      const dy = y - WY;
      const ro = y <= WY ? Math.sqrt(Math.max(0, 24 * 24 - dy * dy)) : 24;
      fr(B, Math.round(WX - ro), y, Math.round(2 * ro) + 1, 1, ULT.stoneFr);
    }
    // Kemerli cam: içinde temaya uygun dış manzara (kuş/gün batımı), çerçeve ve dikme bunun üstüne çizilir.
    if (g.DCPencere) g.DCPencere.drawSky((x, y, c) => fr(B, x, y, 1, 1, c), 'ultima', null, tf, false, (x, y, w, h, c) => fr(B, x, y, w, h, c));
    fr(B, WX - 1, 11, 2, 36, ULT.stoneFr);   // dikme
    fr(B, WX - 21, 27, 43, 2, ULT.stoneFr);  // yatay ayrac
    // Korkuluk (balkon): üst çubuk + dikey parmaklıklar
    fr(B, 150, 40, 50, 1, ULT.iron);
    for (let x = 150; x <= 200; x += 5) fr(B, x, 41, 1, 5, ULT.iron);
    // Pervaz ve alt gölge
    fr(B, 146, 46, 58, 2, ULT.sill);
    fr(B, 146, 48, 58, 1, ULT.kahve);

    // Işık: duvarda huzme yok; zemin lekesi hali sonrasında çizilir (aşağıda).
    const ulStyle = g.DCPencere ? g.DCPencere.beamStyle('ultima', null) : { color: ULT.warm, k: 1, dir: 1 };
    ctx.globalAlpha = prevA;

    // Goblen (bordo + altın çerçeve, zümrüt kalkan; orijinal sade desen)
    fr(B, 72, 14, 49, 44, ULT.gold);
    fr(B, 74, 16, 45, 40, ULT.bordo);
    for (let x = 74; x < 119; x += 2) put(B, x, 58, ULT.gold);
    const SX = 96;
    for (let y = 22; y <= 40; y++) {
      const hw = y <= 28 ? 8 : Math.max(0, Math.round(8 - (y - 28) * 0.5));
      fr(B, SX - hw - 1, y, 1, 1, ULT.gold);
      fr(B, SX - hw, y, 2 * hw + 1, 1, ULT.emerald);
      fr(B, SX + hw + 1, y, 1, 1, ULT.gold);
    }
    fr(B, SX, 22, 1, 18, ULT.gold);

    // Mesaleler (2): konsol sabit; alev t'ye bağlı titrer; sıcak hale duvara ve zemine düşük opaklıkla.
    const torches = [14, 216]; // duvar yuvası wall-a (x=50) ile çakışmasın
    for (let k = 0; k < torches.length; k++) {
      const tx = torches[k], ty = 34;
      ctx.globalAlpha = 0.12;
      disc(B, tx, ty - 2, 13, 11, ULT.glow);
      ctx.globalAlpha = 0.16;
      disc(B, tx, ty - 2, 6, 5, ULT.flameB);
      ctx.globalAlpha = 0.08;
      disc(B, tx, 104, 16, 3, ULT.glow);
      ctx.globalAlpha = prevA;
      const s = Math.floor(tf * 8);
      const lean = Math.round(Math.sin(tf * 4.1 + k * 2.3)) ; // -1..1: alevin yana eğilmesi
      const tipUp = hash(s, k, 6) > 0.6 ? 1 : 0;              // alev ucu bazen bir piksel yükselir
      fr(B, tx - 1, ty + 2, 3, 10, ULT.iron);                  // konsol (sabit)
      fr(B, tx - 4, ty, 9, 2, ULT.ironD);                      // mangal kâsesi
      fr(B, tx - 2 + lean, ty - 2, 5, 2, ULT.flameA);          // alev tabanı
      fr(B, tx - 1 + lean, ty - 3 - tipUp, 3, 1, ULT.flameB);
      fr(B, tx + lean, ty - 3, 1, 2, ULT.core);                // çekirdek
      put(B, tx + lean, ty - 4 - tipUp, ULT.flameA);           // uç
    }

    // Supürgelik: ahşap (açık üst, koyu gövde, alt gölge)
    fr(B, 0, SK, W, 1, ULT.skirtHi);
    fr(B, 0, SK + 1, W, 2, ULT.skirt);
    fr(B, 0, SK + 3, W, 1, ULT.kahve);

    // Zemin: tahta sıraları (ufuk HZ, ek yerleri x=128'de yakınsar) — varsayılanla aynı perspektif
    fr(B, 0, HZ, W, H - HZ, ULT.wood);
    const ys = [92, 95, 99, 104, 110, 117, 125, 134, 144];
    for (let i = 0; i < ys.length - 1; i++) {
      const y0 = ys[i], y1 = ys[i + 1];
      const near = i / (ys.length - 2);
      fr(B, 0, y0, W, y1 - y0, mix(ULT.wood, '#ffffff', 0.04 * near));
      fr(B, 0, y0, W, 1, ULT.woodD);
      const d = (y0 - HZ + 1) / (H - HZ);
      const off = (i % 2) * 18;
      for (let k = -8; k <= 8; k++) {
        const xs = Math.round(128 + (k * 36 + off) * d);
        fr(B, xs, y0 + 1, 1, y1 - y0 - 1, ULT.woodD);
      }
    }

    // Hali seridi: ufka doğru daralan bordo şerit, altın kenar ve iç altın çizgi
    for (let y = 100; y < H; y++) {
      const half = Math.round(6 + (y - HZ) * 0.35);
      fr(B, 128 - half, y, 2 * half, 1, ULT.bordo);
      fr(B, 128 - half, y, 1, 1, ULT.gold);
      fr(B, 128 + half - 1, y, 1, 1, ULT.gold);
      if (half > 9) { fr(B, 128 - half + 3, y, 1, 1, ULT.gold); fr(B, 128 + half - 4, y, 1, 1, ULT.gold); }
    }

    // Zemin lekesi: pencerenin 4 camı, zemin ve hali üstüne (eşyalardan önce)
    huzmeZemin(ctx, B, { CX: WX, HZ, hw0: 21, style: ulStyle });

    // Tek tahta raf (x 4..142) ve vazo rafı (x 206..254): ahşap
    const shelfTop = ULT.woodHi, shelfFront = ULT.woodD;
    fr(B, 4, 81, 139, 1, shelfTop);
    fr(B, 4, 82, 139, 2, ULT.wood);
    fr(B, 4, 84, 139, 1, shelfFront);
    fr(B, 4, 85, 139, 1, ULT.wood);
    fr(B, 4, 86, 139, 1, ULT.kahve);
    fr(B, 2, 81, 2, 6, shelfFront); fr(B, 140, 81, 2, 6, shelfFront);
    fr(B, 206, 56, 48, 1, shelfTop);
    fr(B, 206, 57, 48, 2, ULT.wood);
    fr(B, 206, 59, 48, 1, shelfFront);
    fr(B, 206, 60, 48, 1, ULT.wood);
    fr(B, 206, 61, 48, 1, ULT.kahve);
    fr(B, 204, 56, 2, 6, shelfFront); fr(B, 254, 56, 2, 6, shelfFront);
  }

  function drawRoom(ctx, colors, opts) {
    if (opts && opts.theme === THEME_ULTIMA) { drawRoomUltima(ctx, opts); return; }
    const c = colors || {};
    const wall = okHex(c.wall, '#3b4a6b');
    const wall2 = okHex(c.wall2, '#34425f');
    const floor = okHex(c.floor, '#8a5a3a');
    const floor2 = okHex(c.floor2, '#7a4e31');
    const trim = okHex(c.trim, '#2a1e18');
    const shelf = okHex(c.shelf, '#6a4a2a');
    const shadow = okHex(c.shadow, '#1b1a26');
    const shelfTop = mix(shelf, '#ffffff', 0.2);
    const { W, H, HZ, SK } = GEOM;
    const B = box(ctx, 0, 0, W, H);

    // Duvar kağıdı: dikey 16 px şeritler ve her karede küçük elmas deseni
    fr(B, 0, 0, W, SK, wall);
    const dot = mix(wall, wall2, 0.6);
    for (let x = 0; x < W; x += 16) fr(B, x, 0, 1, SK, wall2);
    for (let ty = 0; ty < SK; ty += 16) {
      for (let x = 0; x < W; x += 16) {
        fr(B, x + 8, ty + 5, 1, 1, dot);
        fr(B, x + 7, ty + 6, 3, 1, dot);
        fr(B, x + 8, ty + 7, 1, 1, dot);
      }
    }
    fr(B, 0, 0, W, 2, mix(wall, shadow, 0.35));

    // Pencere: çerçeve, cam (içinde temaya uygun dış manzara, showroom-window.js), haç ve pervaz
    fr(B, 150, 6, 50, 40, trim);
    if (g.DCPencere) g.DCPencere.drawSky((x, y, c) => fr(B, x, y, 1, 1, c), 'varsayilan', opts && opts.theme, opts && opts.t, !!(opts && opts.reduced), (x, y, w, h, c) => fr(B, x, y, w, h, c));
    fr(B, 174, 8, 2, 36, trim);
    fr(B, 152, 20, 46, 2, trim);
    const sill = mix(wall, '#ffffff', 0.15);
    fr(B, 146, 46, 58, 2, sill);
    fr(B, 146, 48, 58, 1, mix(wall, '#000000', 0.25));

    // Işık: duvarda huzme yok; zemin lekesi (4 cam) zemin çizildikten sonra eklenir (aşağıda).
    const prevA = ctx.globalAlpha;
    const dStyle = g.DCPencere ? g.DCPencere.beamStyle('varsayilan', opts && opts.theme) : { color: '#ffe6a8', k: 1, dir: 1 };
    const CX = 175;
    ctx.globalAlpha = prevA;

    // Supürgelik: açık üst kenar, koyu gövde, en alt gölge hattı
    fr(B, 0, SK, W, 1, mix(trim, '#ffffff', 0.2));
    fr(B, 0, SK + 1, W, 2, trim);
    fr(B, 0, SK + 3, W, 1, shadow);

    // Zemin: ufuktan öne doğru büyüyen tahta sıraları; dikey ek yerleri ufukta yakınsar (x=128)
    fr(B, 0, HZ, W, H - HZ, floor);
    const ys = [92, 95, 99, 104, 110, 117, 125, 134, 144];
    for (let i = 0; i < ys.length - 1; i++) {
      const y0 = ys[i], y1 = ys[i + 1];
      const near = i / (ys.length - 2);
      fr(B, 0, y0, W, y1 - y0, mix(floor, '#ffffff', 0.05 * near));
      fr(B, 0, y0, W, 1, floor2);
      const d = (y0 - HZ + 1) / (H - HZ);
      const off = (i % 2) * 18;
      for (let k = -8; k <= 8; k++) {
        const xs = Math.round(128 + (k * 36 + off) * d);
        fr(B, xs, y0 + 1, 1, y1 - y0 - 1, floor2);
      }
    }

    // Zemin lekesi: 4 cam gösteren eğik ışık (zemin çizildikten sonra, eşyalardan önce)
    huzmeZemin(ctx, B, { CX, HZ, hw0: 23, style: dStyle });
    ctx.globalAlpha = prevA;

    // Tek tahta raf (x 4..142): üst yüzey 81..83, ön kenar 84..85, alt gölge 86; uç kapaklar
    const shelfFront = mix(shelf, '#000000', 0.15);
    fr(B, 4, 81, 139, 1, shelfTop);
    fr(B, 4, 82, 139, 2, shelf);
    fr(B, 4, 84, 139, 1, shelfFront);
    fr(B, 4, 85, 139, 1, shelf);
    fr(B, 4, 86, 139, 1, shadow);
    fr(B, 2, 81, 2, 6, shelfFront); fr(B, 140, 81, 2, 6, shelfFront);

    // Vazo rafı (x 206..254): üst yüzey 56..58, ön kenar 59..60, alt gölge 61
    fr(B, 206, 56, 48, 1, shelfTop);
    fr(B, 206, 57, 48, 2, shelf);
    fr(B, 206, 59, 48, 1, shelfFront);
    fr(B, 206, 60, 48, 1, shelf);
    fr(B, 206, 61, 48, 1, shadow);
    fr(B, 204, 56, 2, 6, shelfFront); fr(B, 254, 56, 2, 6, shelfFront);
  }

  // Ortak sahne kompozisyonu (vitrin sekmesi ve arkadaş pop-up'ı): oda -> vazolar ve duvar eşyaları ->
  // raf gölgeleri + raf eşyaları -> TV (sehpa + gölge) -> zemin eşyaları (+gölge) -> karakterler (+gölge).
  // o: {colors, slots:{yuva:eşya}, tv:{on,ch}|null, cut:[{s}], skin:{k,c}|null, t}
  // Karakterler yalnız DCSpritesHD varsa bu tuvale çizilir; yoksa çağıran eski DOM önizlemesini kullanır.
  // TV ayakları (doğal kutu): [merkez sütun, temas genişliği]. Tabanı ortada olan modeller tek temas alır.
  const TV_FEET = Object.freeze({ modern: [[7, 12], [57, 12]], plazma: [[33, 26]], hologram: [[33, 20]] });
  function drawScene(ctx, o) {
    if (!ctx) return;
    const m = o || {};
    const t = finiteT(m.t);
    const red = !!m.reduced;
    // Oda: 'varsayilan' ya da bilinmeyen kimlik eski yol (tema güdümlü). Dört yeni oda DCRooms ile çizilir;
    // onlarda tema yalnız pencere manzarasına ve zemin lekesine gider (oda ve eşyalar temadan bağımsızdır, kendi
    // onaylı paletleri kullanılır; m.colors uygulanmaz: UI renkleri odayı boyamasın).
    const RMS = roomsApi();
    const room = typeof m.room === 'string' ? m.room : 'varsayilan';
    const newRoom = room !== 'varsayilan' && !!RMS && typeof RMS.has === 'function' && RMS.has(room);
    const theme = newRoom ? null : m.theme;
    const ul = theme === THEME_ULTIMA;
    // Oda varyantları (yalnız yeni odalarda, Düşük kalitede yok): eşya ya da TV çerçevesi varyantla çizilir.
    const VR = newRoom && gfxHigh() ? variantsApi() : null;
    // Eşya çizimi: varyant varsa o; tema aktifken yeniden eşlenmiş renk + parıltı; değilse eski yol aynen.
    const pDraw = (id, ax, ay) => {
      const vv = VR && typeof VR.get === 'function' ? VR.get(id, room) : null;
      if (vv) { paintScaled(ctx, id, ax, ay, (c, ix, iy) => vv.draw(c, ix, iy, t)); return; }
      if (ul) drawPropThemed(ctx, id, ax, ay, t, red); else drawPropAt(ctx, id, ax, ay, t);
    };
    // Zemin rengi: temas gölgesi/aydınlığı buna göre seçilir.
    const floorC = okHex(newRoom ? (typeof RMS.floorColor === 'function' ? RMS.floorColor(room) : null) : ul ? ULT.wood : (m.colors || {}).floor, '#8a5a3a');
    if (newRoom) RMS.drawRoom(ctx, room, { t, reduced: red, theme: m.theme });
    else drawRoom(ctx, m.colors, { theme, t, reduced: red });
    const slots = m.slots && typeof m.slots === 'object' ? m.slots : {};
    const cut = Array.isArray(m.cut) ? m.cut : [];
    const cs = CUT_SIZE;
    for (let i = 0; i < cut.length && i < D.VASES.length; i++) {
      const v = D.VASES[i];
      shadow(ctx, v.ax, v.ay, cs.w - 2, 0.5, 'shelf');
      drawCutFlower(ctx, v.ax - cs.w / 2, v.ay - cs.h, cut[i].s);
    }
    // Eşya yerleşimi: serbest konum (m.pos[eşya]) varsa o, yoksa yuva konumu. m.lift: sürüklenen eşya (2 px kalkık,
    // daha geniş ve daha saydam gölge). Çizim sırası y'ye göre (vitrin-layout zOrder); varsayılan yerleşimde yuva sırası aynı.
    const PL = m.pos && typeof m.pos === 'object' ? m.pos : {};
    const LY = layoutApi();
    const LIFT = 2;
    const placed = (slot) => {
      const pid = slots[slot.id];
      const d = propDims(pid);
      if (!d) return null;
      const p = hasOwn(PL, pid) ? PL[pid] : null;
      const free = !!p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y));
      return { pid, d, free, lifted: m.lift === pid, ax: free ? Number(p.x) : slot.ax, ay: free ? Number(p.y) : slot.ay };
    };
    const ordered = (kind) => {
      const items = [];
      for (const slot of D.SLOTS) {
        if (slot.kind !== kind) continue;
        const it = placed(slot);
        if (it) items.push({ id: it.pid, y: it.ay, it });
      }
      return (LY && LY.zOrder ? LY.zOrder(items) : items).map((x) => x.it);
    };
    for (const it of ordered('wall')) {
      // Serbest konumdaki duvar eşyası duvarda gölge bırakır (varsayılan yuvada değişmez).
      if (it.free) shadow(ctx, it.ax, it.ay + (it.lifted ? 3 : 1), Math.max(4, it.d.w - 6), it.lifted ? 0.4 : 0.25, 'wall');
      pDraw(it.pid, it.ax, it.ay - (it.lifted ? LIFT : 0));
    }
    const shelfY = GEOM.SHELF_Y; // raf gölgesi her zaman raf tahtasının y'sinde (serbest y yok)
    for (const it of ordered('shelf')) {
      const sw = Math.max(4, it.d.w - 4) + (it.lifted ? 6 : 0);
      shadow(ctx, it.ax, shelfY, sw, it.lifted ? 0.25 : 0.5, 'shelf');
      pDraw(it.pid, it.ax, shelfY - (it.lifted ? LIFT : 0));
    }
    const P = D.TV_POS;
    if (m.tv) {
      // TV modeli (seçili, 'modern' dışı) oda çerçevesinin önüne geçer; kaliteden bağımsız çalışır.
      // Model yoksa (modern/bilinmeyen) mevcut oda çerçevesi (yalnız Yüksek kalite) aynen kullanılır.
      const TMA = tvModelsApi();
      const tmId = typeof m.tv.tm === 'string' ? m.tv.tm : m.tv.model;
      const modelFrame = TMA && typeof TMA.frame === 'function' && typeof tmId === 'string' ? TMA.frame(tmId) : null;
      const tvFrame = VR && typeof VR.tvFrame === 'function' ? VR.tvFrame(room) : null;
      // Sehpa altı ortam gölgesi: geniş, hafif, zeminin koyu tonu (iki kademe); tablanın altındaki zemini kaplar.
      const amb = mix(floorC, '#000000', 0.6);
      const FB = box(ctx, 0, 0, D.SCENE.w, D.SCENE.h);
      const prevA = ctx.globalAlpha;
      ctx.globalAlpha = 0.3; disc(FB, P.ax, P.ay - 2, 34, 7, amb);
      ctx.globalAlpha = 0.4; disc(FB, P.ax, P.ay - 2, 26, 5, amb);
      ctx.globalAlpha = prevA;
      // Temas: her ayağın ALTINDA (satır >= P.ay). Ayak merkezi ve genişliği modele göre (doğal kutu sütunu).
      for (const [lx, fw] of (modelFrame && hasOwn(TV_FEET, tmId) ? TV_FEET[tmId] : TV_FEET.modern)) {
        groundContact(ctx, TV_BOX.x + cutMap(TV_CUT_X, lx), P.ay, fw, floorC);
      }
      drawSceneTv(ctx, m.tv.ch, t, m.tv.on, theme, modelFrame || tvFrame);
      const AT = g.DCVitrinAtari;
      if (AT && AT.RECT) groundContact(ctx, AT.RECT.x + AT.RECT.w / 2, AT.RECT.y + AT.RECT.h, AT.RECT.w, floorC);
      // Atari kabini: TV ile ayni kilit (yalniz m.tv); showroom-atari.js yoksa sessiz.
      if (g.DCVitrinAtari) g.DCVitrinAtari.draw(ctx, t, { high: gfxHigh(), reduced: red, idle: m.tv.on !== true });
    }
    for (const it of ordered('floor')) {
      // Zemine (ayak noktası) temas: zemin rengine göre; sürüklenirken daha geniş ve daha saydam.
      groundContact(ctx, it.ax, it.ay, Math.max(8, it.d.w), floorC, it.lifted);
      pDraw(it.pid, it.ax, it.ay - (it.lifted ? LIFT : 0));
    }
    // Düşük kalitede karakterler çizilmez; çağıran (vitrin-ui) DOM önizlemesini kullanır.
    const SH = g.DCSpritesHD;
    if (SH && typeof SH.draw === 'function' && m.skin && gfxHigh()) {
      for (const who of ['knight', 'chicken']) {
        const pos = D.AVATAR_POS[who];
        groundContact(ctx, pos.ax, pos.ay, who === 'knight' ? 18 : 14, floorC);
        const skin = m.skin[who === 'knight' ? 'k' : 'c'];
        SH.draw(ctx, who, skin, pos.ax, pos.ay, { size: 32, frame: Math.floor(t * 4), t, bob: 0, flip: false, sword: who === 'knight', costume: SH.isTema && SH.isTema(theme) ? theme : null });
      }
    }
  }

  // Dışa aktarım
  const api = {
    drawProp, drawPropAt, propDims, propScale, shadow, drawScene, drawTv, drawFlower, drawCutFlower, drawRoom, GEOM,
    remapColor, THEME_ULTIMA, sparkle, drawPropThemed,
    FLOWER_SIZE, CUT_SIZE,
    PROP_IDS: D.PROPS.map((p) => p.id),
    TV_SCREEN: D.TV_POS.screen, TV_BOX,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCArt = api;
})(typeof window !== 'undefined' ? window : globalThis);
