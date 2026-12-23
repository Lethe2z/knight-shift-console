'use strict';
// Vitrin atari kabini: TV'nin hemen yaninda, 16x26 sahne pikselinde dik lacivert arcade makinesi.
// Siluet onden okunur: genis marquee kutusu, iceride kalan ekran bolumu, tam genislikte one cikan kontrol paneli,
// dar alt govde ve iki ayak (koseler bos: arkadaki oda gorunur). Ekranda oyunun kendisi: tek kacis noktali gece yolu,
// akan kesik cizgi, stop lambalari yanip sonen beyaz araba. Yazi YOK. Dusuk kalite ayni silueti sade cizer.
// Donanim (govde, jeton kapagi, dugmeler, joystick tabani ve topu) HER kalitede ve HER durumda cizilir.
// opts.idle (kabin bosta, TV kapali): yalniz isiklar sonuk: marquee, ekran, stop lambalari ve bulbs koyu renge gecer; hareket durur.
// Tarayicida window.DCVitrinAtari, Node'da module.exports.
// Cizim sahne (256x144) mantiksal pikselleriyle yapilir; showroom-art.js yalniz TV ile ayni kilitte cagirir.
// Etiket/ipucu YOK (easter egg). Isabet dikdortgeni (RECT) showroom-ui.js tarafindan gorunmez dugme icin kullanilir.
(function (g) {
  'use strict';

  // Sol-ust koseli dikdortgen (sahne piksel). TV kutusu x 144..208; atari 210..226 (TV ile floor-b arasi), zemin ufku altinda: y 114..140.
  const RECT = Object.freeze({ x: 210, y: 114, w: 16, h: 26 });

  const C = Object.freeze({
    out: '#05060f',      // koyu dis hat
    body: '#1a2250',     // dik lacivert govde
    rim: '#4a5fb8',      // acik kenar vurgusu (sol kenar)
    hood: '#2a3a8c',     // kaput alt cizgisi
    magenta: '#ff3d9a',  // marquee
    cyan: '#3dd6ff',     // marquee
    gold: '#ffd23f',     // ince sari cizgi
    frame: '#2c3566',    // ekran cercevesi
    scr: '#06101e',      // ekran zemini
    scrGlow: '#1e3d6b',  // ekran ust parlaklik
    road: '#1b2a44',     // yol
    lane: '#2f6bd9',     // mavi yol seridi
    dash: '#f2f2f2',     // kayan beyaz kesikli cizgi
    stop: '#ff3b3b',     // kirmizi stop noktasi
    panel: '#0b0e22',    // koyu kontrol paneli
    panelHi: '#2a3366',  // panel ust cizgisi
    stick: '#e6e6e6',    // joystick cubugu
    ball: '#e0302b',     // joystick topu
    btnA: '#ffd23f',     // dugme
    btnB: '#27ae60',     // dugme
    coin: '#9aa0a6',     // jeton yuvasi
    base: '#080a16',     // alt taban
  });

  // Sonuk (bosta) palet: yalniz isiklar ve ekran koyulasir; donanim C'den aynen gelir.
  const DIM = Object.freeze(Object.assign({}, C, {
    scr: '#04080f',
    scrGlow: '#0c1a2c',
    road: '#0f1828',
    lane: '#1a2c4a',
    dash: '#3a4050',
    magenta: '#4a1c3a',
    cyan: '#1c3644',
    gold: '#4a3c18',
    stop: '#4a1218',
  }));

  function finiteT(t) {
    const n = Number(t);
    return Number.isFinite(n) ? n : 0;
  }

  // Yerel (0..w, 0..h) koordinatlarda tek dikdortgen; sahne koordinatina (RECT.x,y) eklenir.
  function px(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(RECT.x + x, RECT.y + y, w, h);
  }

  // Govde silueti (dis hat), marquee, alt govde, jeton kapagi ve ayaklar. K: aktif palet (C ya da DIM).
  function drawBody(ctx, K, t, high) {
    // Dis hat: marquee y0..4, ekran bolumu y5..12, panel y13..16, alt govde y17..24, ayaklar y25
    px(ctx, 1, 0, 14, 1, C.out);
    px(ctx, 0, 1, 16, 4, C.out);
    px(ctx, 1, 5, 14, 8, C.out);
    px(ctx, 0, 13, 16, 4, C.out);
    px(ctx, 1, 17, 14, 8, C.out);
    px(ctx, 2, 25, 3, 1, C.out);
    px(ctx, 11, 25, 3, 1, C.out);
    // Marquee: isikli kutu (sonukken koyu), ortasinda soyut serit; altinda 1 px koyu golge
    px(ctx, 1, 1, 14, 3, K.magenta);
    px(ctx, 3, 2, 10, 1, K.cyan);
    px(ctx, 1, 4, 14, 1, C.base);
    // Alt govde; kontrol paneli altinda 1 px koyu golge
    px(ctx, 2, 17, 12, 7, C.body);
    px(ctx, 2, 17, 12, 1, C.base);
    px(ctx, 2, 23, 12, 1, C.base);
    // Jeton kapagi (donanim): cerceve, iki yuva ve iade agzi
    px(ctx, 5, 18, 6, 5, C.frame);
    px(ctx, 6, 19, 1, 2, C.gold);
    px(ctx, 9, 19, 1, 2, C.gold);
    px(ctx, 7, 22, 2, 1, C.out);
    if (!high) return;
    const phase = Math.floor(t * 6);
    for (let x = 1; x < 15; x++) if ((x + phase) % 4 === 0) px(ctx, x, 1, 1, 1, K.gold);   // yuruyen ampuller
    px(ctx, 2, 17, 1, 6, C.rim);
    px(ctx, 2, 24, 12, 1, K.cyan);   // zemin isigi
  }

  // Ekran: cerceve x2..13 y5..12; ic ekran x3..12 y5..11. Yol yarigenisligi satir basina 1 piksel acilir (kacis noktasi ust orta).
  function drawScreen(ctx, K, t, high) {
    px(ctx, 2, 5, 12, 8, C.frame);
    if (high) px(ctx, 2, 5, 1, 8, C.rim);
    px(ctx, 3, 5, 10, 7, K.scr);
    px(ctx, 3, 5, 10, 1, K.scrGlow);
    px(ctx, 3, 6, 10, 1, K.magenta);   // ufuk
    const off = Math.floor(t * 10) % 5;
    for (let r = 0; r < 5; r++) {
      const half = r + 1;
      px(ctx, 8 - half, 7 + r, half * 2, 1, K.road);
      if (high && half > 1) {
        px(ctx, 8 - half, 7 + r, 1, 1, K.lane);
        px(ctx, 7 + half, 7 + r, 1, 1, K.lane);
      }
      if ((r - off + 5) % 5 < 2) px(ctx, 7, 7 + r, 2, 1, K.dash);
    }
    // Oyuncu arabasi: beyaz govde, iki stop lambasi (t = 0 iken yanik)
    px(ctx, 7, 9, 2, 1, C.out);
    px(ctx, 6, 10, 4, 1, K.dash);
    if (!high || Math.floor(t * 2) % 2 === 0) {
      px(ctx, 6, 10, 1, 1, K.stop);
      px(ctx, 9, 10, 1, 1, K.stop);
    }
  }

  // Kontrol paneli (donanim): joystick tabani, topu (2x2, ekran kenarina degmez) ve dugmeler HER kalitede cizilir.
  function drawPanel(ctx, high) {
    px(ctx, 1, 13, 14, 1, C.panelHi);
    px(ctx, 1, 14, 14, 2, C.panel);
    px(ctx, 4, 11, 1, 3, C.stick);   // cubuk: toptan panele
    px(ctx, 4, 9, 2, 2, C.ball);     // top 2x2; ekran iç alanının içinde, kenarından 1 px uzak
    px(ctx, 3, 15, 3, 1, C.coin);    // joystick tabani
    px(ctx, 9, 14, 1, 2, C.btnA);
    px(ctx, 11, 14, 1, 2, C.btnB);
    px(ctx, 13, 14, 1, 2, C.btnA);
    if (!high) return;
    px(ctx, 1, 13, 1, 3, C.rim);
  }

  // Kabin: opts.high (varsayilan true), opts.reduced (t sabitlenir), opts.idle (sonuk palet, hareket yok).
  function draw(ctx, t, opts) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    const o = opts && typeof opts === 'object' ? opts : {};
    const high = o.high !== false;
    const idle = o.idle === true;
    const K = idle ? DIM : C;
    const tt = o.reduced === true || idle ? 0 : finiteT(t);
    drawBody(ctx, K, tt, high);
    drawScreen(ctx, K, tt, high);
    drawPanel(ctx, high);
  }

  const api = { RECT, COLORS: C, draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCVitrinAtari = api;
})(typeof window !== 'undefined' ? window : globalThis);
