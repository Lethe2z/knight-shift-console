'use strict';
// Vitrin TV modelleri: TV gövdesinin ekran dışındaki görünümünü değiştirir
// (modern, eski tüplü, antenli retro, plazma, hologram). Ekran içeriği (kanal) ortak kalır.
// frame(id) -> null (modern: mevcut drawTv gövdesi) veya {draw(ctx,x,y,w,h,t), extraH, overlay?(ctx,x,y,w,h,t)}.
//   draw: gövde + sehpa/ayak + yan detaylar çizer; EKRAN PENCERESİ (9,4,46,30) HİÇ boyanmaz.
//   overlay (opsiyonel): ekran içeriği çizildikten SONRA üstüne cam yansıması / tarama çizgisi (yalnız ekran içinde).
// bounds(id) -> {top,left,right,bottom}: (x,y)'ye göre taşma kutusu. right/bottom DAHİL DEĞİL (yarı açık); top negatif olabilir.
// drawTv, frame verildiğinde gövdeyi/sehpayı bu modelle çizer; sehpa dahil her şey modelin draw'ındadır.
// Kural: yalnız ctx.fillStyle ve ctx.fillRect; sert piksel; gradyan/yumuşatma YOK.
// Yarı saydam öğeler yalnız ctx.globalAlpha ile (1-2 kademe) ve eski değer geri yüklenerek çizilir.
// Deterministik: rastgele sayı üreteci YOK; hareket yalnız t (saniye) ile.
// Node'da module.exports, tarayıcıda window.DCTvModels.
(function (g) {
  'use strict';

  // Veri (kanal sayısı için): tarayıcıda window.DCVitrinData, Node'da require.
  let DATA = g.DCVitrinData || null;
  if (!DATA && typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { DATA = require('./showroom-data'); } catch (e) { DATA = null; }
  }

  const IDS = Object.freeze(['modern', 'tup', 'antenli', 'plazma', 'hologram']);
  // Kumanda türü: 'dial' = eski (tüplü/antenli) TV, sahnede donen kanal kadranı; 'remote' = yeni nesil TV,
  // kumandadaki CH-/CH+ tuşları. Listede olmayan (ileride eklenen) model 'remote' sayılır.
  const CONTROL = Object.freeze({ modern: 'remote', tup: 'dial', antenli: 'dial', plazma: 'remote', hologram: 'remote' });
  const NAMES = Object.freeze({
    modern: 'Modern TV',
    tup: tr('Eski tüplü TV'),
    antenli: tr('Antenli retro TV'),
    plazma: tr('Plazma TV'),
    hologram: 'Hologram TV',
  });
  // Ekran penceresi (drawTv ile aynı; dahil sınırlar).
  const SCR = Object.freeze({ x0: 9, y0: 4, x1: 54, y1: 33 });
  const BOUNDS = Object.freeze({
    modern: Object.freeze({ top: 0, left: 0, right: 64, bottom: 56 }),
    tup: Object.freeze({ top: 0, left: 0, right: 64, bottom: 56 }),
    antenli: Object.freeze({ top: -12, left: 0, right: 64, bottom: 56 }),
    plazma: Object.freeze({ top: 0, left: 0, right: 64, bottom: 56 }),
    hologram: Object.freeze({ top: 0, left: 0, right: 64, bottom: 56 }),
  });

  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const fin = (t) => (Number.isFinite(t) ? t : 0);
  const mod = (n, m) => ((n % m) + m) % m;

  // Boyayıcı: yerel (0,0) = gövde sol-üst. Kutu (bounds) dışı ve ekran penceresi kırpılır.
  // Büyük dikdörtgenler ekran penceresi etrafında parçalanarak tek fillRect ile çizilir.
  function painter(ctx, x, y, b) {
    const X = Math.round(fin(x)), Y = Math.round(fin(y));
    const rect = (i0, j0, i1, j1, c) => {
      const a0 = Math.max(i0, b.left), r0 = Math.max(j0, b.top);
      const a1 = Math.min(i1, b.right - 1), r1 = Math.min(j1, b.bottom - 1);
      if (a1 < a0 || r1 < r0) return;
      const emit = (xa, ya, xb, yb) => {
        if (xb < xa || yb < ya) return;
        ctx.fillStyle = c;
        ctx.fillRect(X + xa, Y + ya, xb - xa + 1, yb - ya + 1);
      };
      const sa = Math.max(r0, SCR.y0), sb = Math.min(r1, SCR.y1);
      if (sa > sb) { emit(a0, r0, a1, r1); return; }
      emit(a0, r0, a1, sa - 1);
      emit(a0, sa, Math.min(a1, SCR.x0 - 1), sb);
      emit(Math.max(a0, SCR.x1 + 1), sa, a1, sb);
      emit(a0, sb + 1, a1, r1);
    };
    const px = (i, j, c) => rect(i, j, i, j, c);
    // Dolu elips (inner yok) ya da halka (d >= inner eşiği; d = normalize kare uzaklık).
    const ell = (cx, cy, rx, ry, c, inner) => {
      const k = inner || 0;
      for (let j = Math.floor(cy - ry) - 1; j <= Math.ceil(cy + ry) + 1; j++) {
        for (let i = Math.floor(cx - rx) - 1; i <= Math.ceil(cx + rx) + 1; i++) {
          const d = ((i - cx) * (i - cx)) / (rx * rx) + ((j - cy) * (j - cy)) / (ry * ry);
          if (d <= 1 && d >= k) px(i, j, c);
        }
      }
    };
    // Bresenham çizgisi (1 px).
    const line = (i0, j0, i1, j1, c) => {
      const dx = Math.abs(i1 - i0), sx = i0 < i1 ? 1 : -1;
      const dy = -Math.abs(j1 - j0), sy = j0 < j1 ? 1 : -1;
      let err = dx + dy, i = i0, j = j0;
      for (let guard = 0; guard < 400; guard++) {
        px(i, j, c);
        if (i === i1 && j === j1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; i += sx; }
        if (e2 <= dx) { err += dx; j += sy; }
      }
    };
    return { rect, px, ell, line };
  }

  // globalAlpha'yı geçici değiştirir; her durumda eski değere döner.
  function alpha(ctx, a, fn) {
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = a;
    try { fn(); } finally { ctx.globalAlpha = prev; }
  }

  // Kanal kadranı (eski modeller): merkez (cx,cy) etrafında 8 konumlu ibre. chIdx: kanal sırası (0..N-1);
  // geçersiz ise 0. İbre konumu kanal sırasına göre 8 hücreden birine oturur; düğme gövdesi knob rengi.
  const DIAL_RING = Object.freeze([[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]);
  function dial(p, cx, cy, body, tick, chIdx) {
    p.ell(cx, cy, 2, 2, body);
    const n = Math.max(1, channelCount());
    const k = Number.isInteger(chIdx) && chIdx >= 0 ? Math.min(n - 1, chIdx) : 0;
    const slot = DIAL_RING[Math.round((k * (DIAL_RING.length - 1)) / Math.max(1, n - 1))];
    p.px(cx + slot[0], cy + slot[1], tick);
  }
  // Kanal sayısı (ibre hesabı için; showroom-data.js TV_CHANNELS uzunluğu). Veri yoksa 7 varsayılır.
  const channelCount = () => (DATA && Array.isArray(DATA.TV_CHANNELS) && DATA.TV_CHANNELS.length) || 7;

  // ---- Eski tüplü TV: ahşap kasa, sağda kontrol paneli, kısa ahşap ayaklar ----
  const TUP = {
    wood: '#7a4e2c', woodD: '#4e2e16', woodL: '#8e5e36', edge: '#2a180c', bez: '#1a120c',
    panel: '#3a2212', knob: '#c8b08a', knobD: '#5a3a1e', vent: '#1a0e06',
    tab: '#96693e', tabHi: '#b88c5c', leg: '#4a3018', neck: '#2b1a0e', gap: '#140a04',
  };
  function drawTup(ctx, x, y, chIdx) {
    const p = painter(ctx, x, y, BOUNDS.tup), C = TUP;
    p.rect(0, 0, 63, 37, C.wood);
    // Tahıl: 4 satırda bir koyu çizgi, arada açık çizgi
    for (let j = 2; j <= 36; j += 4) {
      p.rect(0, j, 63, j, C.woodD);
      p.rect(0, j + 2, 63, j + 2, C.woodL);
    }
    p.rect(0, 0, 63, 0, C.woodL);
    p.rect(0, 37, 63, 37, C.edge);
    p.rect(0, 0, 0, 37, C.edge);
    p.rect(63, 0, 63, 37, C.edge);
    // Yuvarlak köşeli ekran bezeli (köşe pikselleri bırakılır)
    p.rect(7, 2, 56, 2, C.bez);
    p.rect(6, 3, 57, 34, C.bez);
    p.rect(7, 35, 56, 35, C.bez);
    // Sağ kontrol paneli: iki yuvarlak düğme + havalandırma panjuru
    p.rect(58, 6, 62, 30, C.panel);
    p.ell(60, 20, 2, 2, C.knob); p.px(60, 20, C.knobD);
    for (const j of [25, 27, 29]) p.rect(58, j, 62, j, C.vent);
    // Sehpa tablası: gövdeden 1 px koyu ara çizgiyle (satır 38) ayrılır; tablası gövdeden daha geniş (x 1..62)
    // ve farklı tonda (açık ahşap). Üst yüzey satır 39, alt kenar satır 42; ayaklar satır 55'e (zemin) iner.
    p.rect(1, 38, 62, 38, C.gap);
    p.rect(1, 39, 62, 42, C.tab);
    p.rect(1, 39, 62, 39, C.tabHi);
    p.rect(1, 42, 62, 42, C.leg);
    p.rect(6, 43, 9, 55, C.leg);
    p.rect(54, 43, 57, 55, C.leg);
    // Kanal kadranı (eski TV): sağ panelin üst düğmesi; ibre kanal sırasına göre döner (çizim frame'de)
    dial(p, 60, 12, C.knob, C.knobD, chIdx);
  }
  // Tüp cam yansıması: sol üst açık köşe + ince tarama çizgileri (alfa 0.08)
  function tupOverlay(ctx, x, y) {
    const X = Math.round(fin(x)), Y = Math.round(fin(y));
    alpha(ctx, 0.08, () => {
      ctx.fillStyle = '#000000';
      for (let j = SCR.y0; j <= SCR.y1; j += 2) ctx.fillRect(X + SCR.x0, Y + j, SCR.x1 - SCR.x0 + 1, 1);
      ctx.fillStyle = '#ffffff';
      for (let j = SCR.y0; j <= SCR.y1; j++) {
        for (let i = SCR.x0; i <= SCR.x1; i++) {
          if ((i - SCR.x0) + (j - SCR.y0) < 7) ctx.fillRect(X + i, Y + j, 1, 1);
        }
      }
    });
  }

  // ---- Antenli retro TV: kırmızı-turuncu plastik kasa, V anten, sağda panel ----
  const ANT = {
    body: '#d9482b', hi: '#ff7a4a', dark: '#8f2a18', edge: '#5a1a10', bez: '#2b1a12',
    panel: '#b8402a', knob: '#3a1a10', metal: '#cfd3d8', ball: '#f0f0f0', vent: '#5a1a10',
  };
  function drawAntenli(ctx, x, y, chIdx) {
    const p = painter(ctx, x, y, BOUNDS.antenli), C = ANT;
    // Anten (sabit): gövde çizilmeden önce, taban gövde altında kalır
    p.line(32, 0, 18, -10, C.metal);
    p.line(32, 0, 46, -10, C.metal);
    p.ell(18, -10, 1.5, 1.5, C.ball);
    p.ell(46, -10, 1.5, 1.5, C.ball);
    p.rect(0, 0, 63, 37, C.body);
    p.rect(0, 0, 63, 2, C.hi);
    p.rect(0, 33, 63, 37, C.dark);
    p.rect(0, 3, 0, 32, C.edge);
    p.rect(63, 3, 63, 32, C.edge);
    // Ekran bezeli
    p.rect(7, 1, 56, 1, C.bez);
    p.rect(6, 2, 57, 34, C.bez);
    p.rect(7, 35, 56, 35, C.bez);
    // Sağ panel: iki düğme + panjur
    p.rect(58, 6, 62, 30, C.panel);
    p.ell(60, 19, 2, 2, C.knob); p.px(59, 18, C.ball);
    for (const j of [23, 25, 27]) p.rect(58, j, 62, j, C.vent);
    // Ayaklar: gövdenin altından zemine (satır 55)
    p.rect(8, 38, 12, 55, C.dark);
    p.rect(52, 38, 56, 55, C.dark);
    dial(p, 60, 11, C.knob, C.ball, chIdx); // ibre açık renk (koyu düğmede okunur)
  }

  // ---- Plazma TV: ince gümüş/siyah çerçeve, alt ortada yeşil led, V ayaklı stand ----
  const PLZ = {
    sil: '#8a9099', silHi: '#c9ced6', blk: '#0c0c10', metal: '#5a606a',
    led: ['#0f3a1c', '#1f7a3a', '#2fc75a', '#59ff8a'],
  };
  function drawPlazma(ctx, x, y, t) {
    const p = painter(ctx, x, y, BOUNDS.plazma), C = PLZ;
    p.rect(4, 0, 59, 37, C.sil);
    p.rect(4, 0, 59, 0, C.silHi);
    p.rect(5, 1, 58, 36, C.blk);
    // Led: yavaş yanıp sönme, 4 sabit seviye (sert renk basamakları)
    const lvl = Math.min(3, Math.floor((Math.sin(t * 0.9) + 1) * 2));
    p.rect(31, 35, 32, 35, C.led[lvl]);
    // Stand: boyun + V ayak + taban
    p.rect(31, 37, 32, 46, C.sil);
    p.line(32, 46, 21, 55, C.sil);
    p.line(33, 46, 44, 55, C.sil);
    p.rect(20, 55, 45, 55, C.metal);
  }
  // Plazma cam parlaması: çapraz açık şeritler (alfa 0.06)
  function plazmaOverlay(ctx, x, y) {
    const X = Math.round(fin(x)), Y = Math.round(fin(y));
    alpha(ctx, 0.06, () => {
      ctx.fillStyle = '#ffffff';
      for (let j = SCR.y0; j <= SCR.y1; j++) {
        for (let i = SCR.x0; i <= SCR.x1; i++) {
          if (mod(i + j, 14) < 3) ctx.fillRect(X + i, Y + j, 1, 1);
        }
      }
    });
  }

  // ---- Hologram TV: gövde yok; ekran çevresi cyan çerçeve, altta disk kaide, yukarı ışın ----
  const HOLO = { cy: '#38f0ff', bright: '#bff8ff', metal: '#2a2e36', ring: '#22e6ff' };
  function drawHologram(ctx, x, y, t) {
    const p = painter(ctx, x, y, BOUNDS.hologram), C = HOLO;
    // Yarı saydam cyan çerçeve çizgileri (alfa 0.5)
    alpha(ctx, 0.5, () => {
      p.rect(7, 2, 56, 2, C.cy);
      p.rect(7, 35, 56, 35, C.cy);
      p.rect(7, 3, 7, 34, C.cy);
      p.rect(56, 3, 56, 34, C.cy);
    });
    // Açık köşe braketleri
    p.rect(7, 2, 12, 2, C.bright); p.rect(7, 2, 7, 7, C.bright);
    p.rect(51, 2, 56, 2, C.bright); p.rect(56, 2, 56, 7, C.bright);
    p.rect(7, 30, 7, 35, C.bright); p.rect(7, 35, 12, 35, C.bright);
    p.rect(56, 30, 56, 35, C.bright); p.rect(51, 35, 56, 35, C.bright);
    // Işın: iki yan sütun yarı saydam, akan 1 px noktalar (t ile)
    alpha(ctx, 0.25, () => {
      p.rect(31, 34, 31, 43, C.cy);
      p.rect(33, 34, 33, 43, C.cy);
    });
    const k = Math.floor(t * 10);
    alpha(ctx, 0.8, () => {
      for (let n = 0; n < 4; n++) p.px(32, 34 + mod(k + n * 3, 10), C.bright);
    });
    // Disk kaide: koyu metal + cyan led halkası
    p.ell(32, 52, 9, 3, C.metal);
    p.ell(32, 52, 10, 3.5, C.ring, 0.7);
  }
  // Hologram: yatay tarama çizgileri (t ile kayar) + kenar/iç glitch pikseli (t'ye bağlı, deterministik)
  function hologramOverlay(ctx, x, y, t) {
    const X = Math.round(fin(x)), Y = Math.round(fin(y));
    const k = Math.floor(t * 6);
    alpha(ctx, 0.1, () => {
      ctx.fillStyle = '#38f0ff';
      for (let j = SCR.y0; j <= SCR.y1; j++) {
        if (mod(j + k, 4) === 0) ctx.fillRect(X + SCR.x0, Y + j, SCR.x1 - SCR.x0 + 1, 1);
      }
    });
    const g3 = Math.floor(t * 3);
    if (mod(g3, 4) === 0) {
      alpha(ctx, 1, () => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(X + SCR.x0 + mod(g3 * 5, 40), Y + SCR.y0 + mod(g3 * 7, 30), 6, 1);
        ctx.fillStyle = '#7ff8ff';
        ctx.fillRect(X + SCR.x1, Y + SCR.y0 + mod(g3 * 11, 30), 1, 1);
      });
    }
  }

  const MODELS = {
    tup: { draw: (c, x, y, t, k) => drawTup(c, x, y, k), overlay: tupOverlay },
    antenli: { draw: (c, x, y, t, k) => drawAntenli(c, x, y, k), overlay: null },
    plazma: { draw: drawPlazma, overlay: plazmaOverlay },
    hologram: { draw: drawHologram, overlay: hologramOverlay },
  };

  // Kumanda türü: 'dial' | 'remote'. Bilinmeyen ya da yeni model 'remote'.
  function control(id) {
    return typeof id === 'string' && hasOwn(CONTROL, id) ? CONTROL[id] : 'remote';
  }

  // Çerçeve nesnesi (drawTv'nin frame parametresi). modern için null.
  // draw(ctx,x,y,w,h,t,chIdx): chIdx kanal sırası (kadran ibresi için); yoksa -1.
  function frame(id) {
    if (typeof id !== 'string' || !hasOwn(MODELS, id)) return null;
    const M = MODELS[id];
    const extraH = Math.max(0, BOUNDS[id].bottom - 56);
    const out = {
      draw(ctx, x, y, w, h, t, chIdx) {
        void w; void h;
        M.draw(ctx, x, y, fin(t), Number.isInteger(chIdx) ? chIdx : -1);
      },
      extraH,
    };
    if (M.overlay) {
      out.overlay = (ctx, x, y, w, h, t) => {
        void w; void h;
        M.overlay(ctx, x, y, fin(t));
      };
    }
    return Object.freeze(out);
  }

  function has(id) {
    return typeof id === 'string' && hasOwn(NAMES, id);
  }

  function bounds(id) {
    if (typeof id !== 'string' || !hasOwn(BOUNDS, id)) return null;
    const b = BOUNDS[id];
    return { top: b.top, left: b.left, right: b.right, bottom: b.bottom };
  }

  // ---- Önizleme (geliştirici): 5 modeli yan yana (hücre 80x72) çizer ----
  // drawTv varsa her hücrede kanal 'uzay' ekranını model gövdesiyle birlikte çizer, sonra overlay uygular.
  const CELL_W = 80;
  function strip(ctx, x, y, opts) {
    const o = opts || {};
    const t = fin(o.t);
    const x0 = Math.round(fin(x)), y0 = Math.round(fin(y));
    const A = g.DCArt;
    IDS.forEach((id, i) => {
      const cx = x0 + i * CELL_W + 8, cy = y0 + 14;
      const f = frame(id);
      if (A && typeof A.drawTv === 'function') {
        A.drawTv(ctx, cx, cy, o.channel || 'uzay', t, true, undefined, f || undefined);
      } else {
        if (f) f.draw(ctx, cx, cy, 64, 56, t);
        ctx.fillStyle = '#0b0b10';
        ctx.fillRect(cx + SCR.x0, cy + SCR.y0, SCR.x1 - SCR.x0 + 1, SCR.y1 - SCR.y0 + 1);
      }
      if (f && f.overlay) f.overlay(ctx, cx, cy, 64, 56, t);
    });
    return IDS.length * CELL_W;
  }

  const api = { IDS, NAMES, CONTROL, has, control, frame, bounds, strip };
  g.DCTvModels = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
