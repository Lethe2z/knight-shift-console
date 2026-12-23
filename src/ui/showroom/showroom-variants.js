'use strict';
// Vitrin oda varyantları: belirli oda + eşya çiftinde eşyanın ortama göre farklı çizimi.
// Eşya her yerde normal çizilir; bu modül yalnız seçili (oda, eşya) çiftlerinde alternatif tanım sunar.
// Kayıt: DCVariants.table[propId][roomId] = { w, h, anim, draw(ctx, x, y, t) }.
// w/h/anim NORMAL HD eşyayla birebir aynıdır (yuva uyumu). (x,y) anlamı normal HD eşyayla aynı:
//   eşya için ALT-ORTA nokta (kutu x-floor(w/2)..x+ceil(w/2)-1, y-h..y-1);
//   TV gövdesi için SOL-ÜST nokta (kutu 64x56; ekran penceresi 9,4,46,30 dokunulmaz).
// tvFrame(roomId) yalnız TV gövdesi/sehpa yan detaylarını değiştirir; ekran içeriği aynı kalır.
// Kalite kuralı: DCGfx varsa ve isHigh() false ise get/tvFrame null döner (Düşük kalitede varyant yok).
// Kural: yalnız ctx.fillStyle ve ctx.fillRect (1x1) kullanılır; sert piksel, gradyan, yumuşatma YOK.
// Deterministik: rastgele sayı üreteci YOK; hareket yalnız t (saniye) ile.
// Node'da module.exports, tarayıcıda window.DCVariants.
(function (g) {
  'use strict';

  const ROOMS = Object.freeze(['somine', 'hippi', 'ortacag', 'saray']);
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const fin = (t) => (Number.isFinite(t) ? t : 0);

  // Normal HD tanımları (yalnız strip önizlemesi için): Node'da doğrudan yüklenir, tarayıcıda DCPropsHD.
  let NORMAL_DEFS = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try {
      const A = require('./showroom-props-hd-a');
      const B = require('./showroom-props-hd-b');
      NORMAL_DEFS = Object.assign({}, A.defs, B.defs);
    } catch (e) { NORMAL_DEFS = null; }
  }
  function normalDef(id) {
    const defs = NORMAL_DEFS || (g.DCPropsHD && g.DCPropsHD.defs);
    return defs && hasOwn(defs, id) ? defs[id] : null;
  }

  // ---- Renk yardımcıları (sabit onaltılık; karıştırma deterministik) ----
  function hx(c) { return [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)); }
  function mixc(a, b, f) {
    const A = hx(a), B = hx(b);
    return '#' + A.map((v, k) => Math.round(v + (B[k] - v) * f).toString(16).padStart(2, '0')).join('');
  }
  // 3 ton + kontur: sol-üst ışık, sağ-alt gölge.
  function tones(base) {
    return { o: '#1a1410', d: mixc(base, '#000000', 0.38), b: base, l: mixc(base, '#ffffff', 0.32) };
  }

  // ---- Kutu: yerel (0,0) = sol-üst; kutu dışı ve skip() ile işaretli pikseller atlanır ----
  function mk(ctx, L, T, w, h, skip) {
    const B = { w, h };
    B.put = (i, j, c) => {
      i = Math.round(i); j = Math.round(j);
      if (i < 0 || j < 0 || i >= w || j >= h) return;
      if (skip && skip(i, j)) return;
      ctx.fillStyle = c;
      ctx.fillRect(L + i, T + j, 1, 1);
    };
    B.rect = (i0, j0, i1, j1, c) => {
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) B.put(i, j, c);
    };
    B.frame = (i0, j0, i1, j1, c) => {
      for (let i = i0; i <= i1; i++) { B.put(i, j0, c); B.put(i, j1, c); }
      for (let j = j0; j <= j1; j++) { B.put(i0, j, c); B.put(i1, j, c); }
    };
    // Bresenham çizgisi; th=2 ise yatay olarak bir piksel kalın.
    B.line = (i0, j0, i1, j1, c, th) => {
      const dx = Math.abs(i1 - i0), sx = i0 < i1 ? 1 : -1;
      const dy = -Math.abs(j1 - j0), sy = j0 < j1 ? 1 : -1;
      let err = dx + dy, i = i0, j = j0;
      for (let guard = 0; guard < 400; guard++) {
        B.put(i, j, c);
        if (th > 1) B.put(i + 1, j, c);
        if (i === i1 && j === j1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; i += sx; }
        if (e2 <= dx) { err += dx; j += sy; }
      }
    };
    B.disc = (cx, cy, r, c) => {
      for (let j = cy - r; j <= cy + r; j++) {
        for (let i = cx - r; i <= cx + r; i++) {
          if ((i - cx) * (i - cx) + (j - cy) * (j - cy) <= r * r) B.put(i, j, c);
        }
      }
    };
    return B;
  }
  // Eşya kutusu: (x,y) alt-orta.
  const propBox = (ctx, x, y, w, h) => mk(ctx, Math.round(x) - Math.floor(w / 2), Math.round(y) - h, w, h);

  // =====================================================================
  // LAMBA (28x44, t ile değişir)
  // =====================================================================
  // Somine: pirinç gaz lambası; cam kule içinde titreyen sıcak alev.
  function gasLamp(b, t) {
    const tt = fin(t), P = tones('#c9a04a');
    b.rect(5, 39, 22, 41, P.b); b.rect(5, 39, 22, 39, P.l); b.rect(5, 41, 22, 41, P.d); b.frame(5, 39, 22, 41, P.o);
    b.rect(13, 22, 14, 38, P.b); b.rect(14, 22, 14, 38, P.d);
    b.rect(10, 4, 17, 5, P.b); b.rect(10, 4, 17, 4, P.l); b.frame(10, 4, 17, 5, P.o);
    b.rect(9, 6, 18, 19, '#5d7480'); b.rect(10, 7, 17, 18, '#cfe9f2'); b.rect(10, 7, 11, 18, '#eef9fc');
    const fh = 4 + (Math.floor(tt * 6) % 3); // alev boyu 4..6, t ile titrer
    for (let k = 0; k <= fh; k++) {
      const j = 18 - k;
      if (k === 0) { b.put(13, j, '#ff7a1a'); b.put(14, j, '#ff7a1a'); }
      else if (k === 1) { b.put(13, j, '#fff2a0'); b.put(14, j, '#fff2a0'); }
      else { b.put(13, j, '#ffb030'); if (k < fh - 1) b.put(14, j, '#ffb030'); }
    }
  }
  // Hippi: lav lambası; konik cam, pembe-turuncu akışkan, t ile yükselen kabarcıklar.
  const coneHW = (j) => 2 + Math.floor(((j - 8) * 5) / 30);
  function lavaLamp(b, t) {
    const tt = fin(t), M = tones('#4a4f5a');
    b.rect(5, 39, 22, 41, M.b); b.rect(5, 39, 22, 39, M.l); b.rect(5, 41, 22, 41, M.d); b.frame(5, 39, 22, 41, M.o);
    b.rect(12, 37, 15, 38, M.d);
    b.rect(11, 6, 16, 7, M.b); b.rect(11, 6, 16, 6, M.l); b.frame(11, 6, 16, 7, M.o);
    for (let j = 8; j <= 38; j++) {
      const hw = coneHW(j), L = 13 - hw, R = 14 + hw;
      const fill = j >= 28 ? '#ff8c3a' : j >= 18 ? '#ff4fa3' : '#f6e0ec';
      for (let i = L + 1; i <= R - 1; i++) b.put(i, j, fill);
      b.put(L, j, '#6e4a62'); b.put(R, j, '#6e4a62');
    }
    for (let k = 0; k < 3; k++) {
      const bj = 36 - ((Math.floor(tt * 5) + k * 9) % 18);
      b.put(12 + k * 2, bj, '#ffe9f4');
    }
  }
  // Ortaçağ: demir şamdan, üç mum; alevler t ile titrer.
  function candelabra(b, t) {
    const tt = fin(t), M = tones('#4b4f57');
    b.rect(6, 39, 21, 41, M.b); b.rect(6, 39, 21, 39, M.l); b.rect(7, 41, 20, 41, M.d); b.frame(6, 39, 21, 41, M.o);
    b.rect(13, 20, 14, 38, M.b); b.rect(14, 20, 14, 38, M.d);
    b.rect(5, 22, 23, 23, M.b); b.rect(5, 22, 23, 22, M.l); b.frame(5, 22, 23, 23, M.o);
    for (const cx of [6, 14, 22]) {
      b.rect(cx - 1, 15, cx + 1, 21, '#efe2b8');
      for (let j = 15; j <= 21; j++) b.put(cx + 1, j, '#b9a77a');
      const fh = 2 + Math.round((0.5 + 0.5 * Math.sin(tt * 9 + cx)) * 1.5);
      for (let k = 0; k <= fh; k++) {
        const j = 14 - k;
        if (k === 0) { b.put(cx - 1, j, '#ff7a1a'); b.put(cx, j, '#ffb020'); b.put(cx + 1, j, '#ff7a1a'); }
        else b.put(cx, j, k === 1 ? '#ffb020' : '#fff2a0');
      }
    }
  }
  // Saray: masa üstü altın kristal avize lambası (28x44). Üstte altın kapak, altta kademeli kaide;
  // gövde içinde ampul (t ile nabız), altın yatay bar ve barın altından sarkan üç kristal damla
  // (açık mavi gövde, koyu mavi kontur, sert beyaz vurgu). Parıltı t ile değişir.
  const CRYS = Object.freeze({ body: '#bfe6fa', edge: '#3a9fd0', shine: '#ffffff' });
  function crystalLamp(b, t) {
    const tt = fin(t), G = tones('#d4a83a');
    // Üst altın kapak (kısa zincir ucu dahil)
    b.rect(13, 0, 14, 1, G.d);
    b.rect(10, 2, 17, 4, G.b); b.rect(10, 2, 17, 2, G.l); b.rect(10, 4, 17, 4, G.d); b.frame(10, 2, 17, 4, G.o);
    // Gövde: altın, orta satırlar geniş, uçlar dar; sol açık, sağ koyu ton
    for (let j = 5; j <= 17; j++) {
      const hw = j <= 6 || j >= 16 ? 4 : 6;
      b.rect(14 - hw, j, 13 + hw, j, G.b);
      b.put(14 - hw, j, G.o); b.put(13 + hw, j, G.o);
      b.put(15 - hw, j, G.l); b.put(12 + hw, j, G.d);
    }
    // Ampul: gövde içinde nabız atan sıcak nokta (t ile renk değişir)
    const pulse = 0.5 + 0.5 * Math.sin(tt * 3);
    b.disc(14, 11, 2, mixc('#ffe9a0', '#ffffff', 0.5 * pulse));
    // Boyun ve yatay altın bar (kristal damlalar bu barın altından sarkar)
    b.rect(13, 18, 14, 22, G.b); b.rect(14, 18, 14, 22, G.d);
    b.rect(4, 23, 23, 25, G.b); b.rect(4, 23, 23, 23, G.l); b.rect(4, 25, 23, 25, G.d); b.frame(4, 23, 23, 25, G.o);
    // Üç kristal damla: sert kontur (k=4 uç ve kenarlar), ortada beyaz vurgu
    const hws = [0, 1, 1, 1, 0];
    [[6, 26], [14, 26], [21, 26]].forEach(([cx, top], idx) => {
      for (let k = 0; k < 5; k++) {
        for (let dx = -hws[k]; dx <= hws[k]; dx++) {
          const edge = k === 4 || (Math.abs(dx) === hws[k] && hws[k] > 0);
          b.put(cx + dx, top + k, edge ? CRYS.edge : CRYS.body);
        }
      }
      b.put(cx, top + 1, CRYS.shine);
      if (Math.floor(tt * 4 + idx) % 3 === 0) b.put(cx - 1, top + 2, CRYS.shine);
    });
    // Alt kaide: boyun, üç kademeli altın taban (üst açık, alt koyu, kontur)
    b.rect(12, 31, 15, 32, G.b);
    b.rect(9, 33, 18, 35, G.b); b.rect(9, 33, 18, 33, G.l); b.frame(9, 33, 18, 35, G.o);
    b.rect(7, 36, 20, 39, G.b); b.rect(7, 36, 20, 36, G.l); b.rect(7, 39, 20, 39, G.d); b.frame(7, 36, 20, 39, G.o);
    b.rect(5, 40, 22, 43, G.b); b.rect(5, 40, 22, 40, G.l); b.rect(5, 43, 22, 43, G.d); b.frame(5, 40, 22, 43, G.o);
  }

  // =====================================================================
  // KİTAP (28x20)
  // =====================================================================
  // Halka çizgisi (1px kalınlık): merkez (cx,cy), yarıçap r; yalnız d² ∈ [(r-0.5)², (r+0.5)²) pikselleri.
  function ringPx(b, cx, cy, r, c) {
    for (let j = cy - r - 1; j <= cy + r + 1; j++) {
      for (let i = cx - r - 1; i <= cx + r + 1; i++) {
        const d2 = (i - cx) * (i - cx) + (j - cy) * (j - cy);
        if (d2 >= (r - 0.5) * (r - 0.5) && d2 < (r + 0.5) * (r + 0.5)) b.put(i, j, c);
      }
    }
  }
  // Hippi: siyah plak yığını (kitap değil). Alt kısım: üst üste üç koyu plak kenarı (yatay uzun
  // şeritler, aralarda gri ayırıcı). En üstte disk yüzü: siyah daire, 1px yivler, renkli etiket,
  // köşede turuncu vurgu. 28x20, sabit (anim yok).
  function vinylStack(b) {
    const RIM = '#08080b', GROOVE = '#3a3a44', SLAB = '#15151c', DISC = '#101016';
    b.rect(0, 12, 27, 18, SLAB);
    b.rect(0, 14, 27, 14, GROOVE);
    b.rect(0, 16, 27, 16, GROOVE);
    b.rect(0, 12, 27, 12, '#2a2a34');
    b.frame(0, 12, 27, 18, RIM);
    b.put(26, 18, '#ff8a3d');
    const cx = 13, cy = 8;
    b.disc(cx, cy, 7, DISC);
    ringPx(b, cx, cy, 6, GROOVE);
    ringPx(b, cx, cy, 4, GROOVE);
    ringPx(b, cx, cy, 7, RIM);
    b.put(9, 3, '#4a4a56'); b.put(8, 4, '#4a4a56');
    b.disc(cx, cy, 2, '#ff4fa3');
    b.put(cx, cy, DISC);
  }
  // Ciltli kitap şeridi: sırt, parlak/gölge kenarlar, süs çizgileri, opsiyonel toka.
  function bookV(b, i0, j0, bw, base, o) {
    const T = tones(base), i1 = i0 + bw - 1, j1 = j0 + 5;
    b.rect(i0, j0, i1, j1, T.b);
    b.rect(i0 + 1, j0 + 1, i0 + 2, j1 - 1, T.l);
    b.rect(i1 - 2, j0 + 1, i1 - 1, j1 - 1, T.d);
    b.rect(i0 + 3, j0 + 1, i1 - 3, j0 + 1, o.lines);
    b.rect(i0 + 3, j1 - 1, i1 - 3, j1 - 1, o.lines);
    const mid = i0 + (bw >> 1);
    b.rect(mid - 2, j0 + 3, mid + 2, j0 + 3, o.plate);
    if (o.clasp) b.rect(i1 - 4, j0 + 2, i1 - 3, j0 + 4, o.clasp);
    b.frame(i0, j0, i1, j1, T.o);
  }
  // Ortaçağ: deri ciltler, pirinç tokalı, parşömen kenarlı.
  function leatherBooks(b) {
    const o = { lines: '#c9a24a', plate: '#e2c879', clasp: '#c9a24a' };
    bookV(b, 0, 14, 28, '#6b3f22', o);
    bookV(b, 2, 8, 24, '#7a4a2a', o);
    bookV(b, 4, 2, 22, '#5a3218', o);
  }
  // Saray: bordo ve lacivert ciltler, altın sırt çizgileri ve altın etiket.
  function goldBooks(b) {
    const o = { lines: '#d4a83a', plate: '#f0cf6a', clasp: null };
    bookV(b, 0, 14, 28, '#7a1e2e', o);
    bookV(b, 2, 8, 24, '#1e2d5e', o);
    bookV(b, 4, 2, 22, '#7a1e2e', o);
  }

  // =====================================================================
  // TELESKOP (32x48, zemin)
  // =====================================================================
  // P: { tube, tubeD, hi, ring, leg, legD, lens }
  function scope(b, P) {
    const leg = (x0, y0, x1, y1) => { b.line(x0 + 1, y0, x1 + 1, y1, P.legD, 1); b.line(x0, y0, x1, y1, P.leg, 1); };
    leg(16, 25, 4, 46); leg(16, 25, 28, 46); leg(16, 25, 16, 46);
    b.rect(2, 46, 5, 47, P.legD); b.rect(26, 46, 29, 47, P.legD); b.rect(14, 46, 17, 47, P.legD);
    b.rect(13, 22, 18, 25, P.legD); b.rect(14, 22, 17, 22, P.ring);
    for (let i = 0; i <= 20; i++) {
      const cx = 6 + i, cy = Math.round(21 - 0.6 * i);
      b.put(cx, cy - 2, P.hi);
      b.rect(cx, cy - 1, cx, cy + 1, P.tube);
      b.put(cx, cy + 2, P.tubeD);
    }
    for (const i of [6, 13, 19]) {
      const cx = 6 + i, cy = Math.round(21 - 0.6 * i);
      b.rect(cx, cy - 3, cx + 1, cy + 3, P.ring);
    }
    b.rect(3, 19, 5, 23, P.tubeD); b.put(3, 19, P.hi);
    b.disc(28, 8, 3, P.tubeD);
    b.disc(28, 8, 2, P.lens);
    b.put(27, 7, '#e6f6ff');
  }
  const SCOPE_ORTACAG = { tube: '#c7a24a', tubeD: '#7a5a22', hi: '#f3dca0', ring: '#e2c070', leg: '#7a4a24', legD: '#3e2412', lens: '#7fb8c9' };
  const SCOPE_SARAY = { tube: '#e0b84a', tubeD: '#8a6a18', hi: '#fff0b8', ring: '#f5d878', leg: '#2e2418', legD: '#15100a', lens: '#8fd6f0' };

  // =====================================================================
  // NEON / TABLO (48x20, duvar)
  // =====================================================================
  // Hippi: parlak neon poster; kenar ve renkli bantlar t ile kayar.
  function neonPoster(b, t) {
    const ph = Math.floor(fin(t) * 4) % 4;
    const RB = ['#ff4fb0', '#ffd23f', '#5ff0ff', '#7dff8a'];
    b.rect(0, 0, 47, 19, '#1d1030');
    b.frame(0, 0, 47, 19, '#0d0716');
    for (let i = 2; i <= 45; i++) { b.put(i, 2, RB[(i + ph) % 4]); b.put(i, 17, RB[(i + ph + 2) % 4]); }
    for (let j = 3; j <= 16; j++) { b.put(2, j, RB[(j + ph) % 4]); b.put(45, j, RB[(j + ph + 2) % 4]); }
    for (let j = 5; j <= 14; j++) b.rect(8, j, 39, j, RB[(Math.floor(j / 2) + ph) % 4]);
    b.disc(14, 10, 2, '#ffe066');
    b.put(14, 10, '#ff4fb0');
    b.disc(34, 10, 3, '#ff8a3d');
  }
  // Ortaçağ: bordo kumaş goblen, altın motif, kısa saçak; saçakta t ile kayan altın parıltı.
  function tapestry(b, t) {
    const glint = Math.floor(fin(t) * 4) % 16;
    b.rect(0, 0, 47, 17, '#6b1f2a');
    b.frame(0, 0, 47, 17, '#c9a24a');
    b.frame(2, 2, 45, 15, '#8a3a1f');
    for (let j = 4; j <= 13; j++) {
      for (let i = 4; i <= 43; i++) {
        const k = (i + 2 * j) % 10;
        if (k === 0) b.put(i, j, '#c9a24a');
        else if (k === 5) b.put(i, j, '#8a3a1f');
      }
    }
    for (let i = 1; i <= 46; i += 3) { b.put(i, 18, '#c9a24a'); b.put(i, 19, '#c9a24a'); }
    const gx = 1 + glint * 3;
    b.put(gx, 18, '#fff3c0');
    b.put(gx, 19, '#fff3c0');
  }
  // Saray: varak çerçeveli yağlıboya; gökyüzü, tepe, güneş; çerçevede t ile kayan varak parıltısı.
  function gildedPainting(b, t) {
    const glint = Math.floor(fin(t) * 5) % 44;
    b.rect(0, 0, 47, 19, '#8a6a18');
    b.frame(0, 0, 47, 19, '#f0cf6a');
    b.frame(1, 1, 46, 18, '#d4a83a');
    b.rect(3, 3, 44, 16, '#3a5a7a');
    b.disc(35, 7, 2, '#ffd978');
    for (let i = 3; i <= 44; i++) {
      const top = 12 + Math.round(2 * Math.sin(i / 5));
      b.rect(i, top, i, 16, '#4f7d4a');
    }
    b.rect(10, 9, 12, 12, '#2e4a2a');
    b.put(3 + glint, 1, '#fff3c0');
  }

  // =====================================================================
  // TV GÖVDESİ (64x56, sol-üst nokta). Ekran penceresi (9,4,46,30) hiç boyanmaz.
  // =====================================================================
  const SCR = { x: 9, y: 4, w: 46, h: 30 };
  const inScreen = (i, j) => i >= SCR.x && i < SCR.x + SCR.w && j >= SCR.y && j < SCR.y + SCR.h;
  // P: { body, hi, dark, edge, top, leg, extra(B) }
  function tvBody(B, P) {
    B.rect(0, 0, 63, 37, P.body);
    B.rect(0, 0, 63, 1, P.hi);
    B.rect(0, 36, 63, 37, P.dark);
    B.frame(0, 0, 63, 37, P.edge);
    B.rect(27, 38, 36, 39, P.dark);
    B.rect(4, 40, 59, 43, P.top);
    B.rect(4, 43, 59, 43, P.dark);
    B.rect(6, 44, 8, 55, P.leg);
    B.rect(55, 44, 57, 55, P.leg);
    if (P.extra) P.extra(B);
  }
  const TV = {
    // Şömine: ahşap kaplama tüp TV; damar çizgileri kenarlarda.
    somine: {
      body: '#5b3a1e', hi: '#7a5230', dark: '#3a2412', edge: '#2a1a0c', top: '#7a5230', leg: '#3a2412',
      extra: (B) => { for (const j of [6, 16, 26, 34]) B.rect(1, j, 62, j, '#4a2e16'); },
    },
    // Hippi: 70'ler turuncu/turkuaz TV; düğmeler ve ızgara.
    hippi: {
      body: '#e8772e', hi: '#ffa25a', dark: '#b5501a', edge: '#5a2a10', top: '#2fb7b0', leg: '#5a2a10',
      extra: (B) => {
        B.rect(0, 34, 63, 36, '#2fb7b0');
        B.disc(59, 10, 2, '#f4e3c0');
        B.disc(59, 20, 2, '#2fb7b0');
        B.rect(56, 28, 61, 29, '#5a2a10');
      },
    },
    // Ortaçağ: taş/demir oymalı büyülü ayna çerçevesi (içerik aynı kalır).
    ortacag: {
      body: '#4b4f57', hi: '#6e737d', dark: '#2b2e34', edge: '#1c1e22', top: '#5b6068', leg: '#2b2e34',
      extra: (B) => {
        for (const [i, j] of [[3, 2], [60, 2], [3, 35], [60, 35]]) B.put(i, j, '#c9c2b0');
        for (let i = 14; i <= 49; i += 4) B.put(i, 1, '#8a909a');
      },
    },
    // Saray: yaldızlı oymalı çerçeve.
    saray: {
      body: '#b8912a', hi: '#e0bb55', dark: '#7a5e16', edge: '#4a3a10', top: '#c9a227', leg: '#7a5e16',
      extra: (B) => { for (let i = 4; i <= 59; i += 4) B.put(i, 1, '#f0cf6a'); },
    },
  };

  // ---- Varyant tablosu (w/h/anim normal HD eşyayla birebir) ----
  const v = (w, h, anim, draw) => ({ w, h, anim, draw });
  const TABLE = {
    lamba: {
      somine: v(28, 44, true, (ctx, x, y, t) => gasLamp(propBox(ctx, x, y, 28, 44), t)),
      hippi: v(28, 44, true, (ctx, x, y, t) => lavaLamp(propBox(ctx, x, y, 28, 44), t)),
      ortacag: v(28, 44, true, (ctx, x, y, t) => candelabra(propBox(ctx, x, y, 28, 44), t)),
      saray: v(28, 44, true, (ctx, x, y, t) => crystalLamp(propBox(ctx, x, y, 28, 44), t)),
    },
    kitap: {
      hippi: v(28, 20, false, (ctx, x, y) => vinylStack(propBox(ctx, x, y, 28, 20))),
      ortacag: v(28, 20, false, (ctx, x, y) => leatherBooks(propBox(ctx, x, y, 28, 20))),
      saray: v(28, 20, false, (ctx, x, y) => goldBooks(propBox(ctx, x, y, 28, 20))),
    },
    teleskop: {
      ortacag: v(32, 48, false, (ctx, x, y) => scope(propBox(ctx, x, y, 32, 48), SCOPE_ORTACAG)),
      saray: v(32, 48, false, (ctx, x, y) => scope(propBox(ctx, x, y, 32, 48), SCOPE_SARAY)),
    },
    neon: {
      hippi: v(48, 20, true, (ctx, x, y, t) => neonPoster(propBox(ctx, x, y, 48, 20), t)),
      ortacag: v(48, 20, true, (ctx, x, y, t) => tapestry(propBox(ctx, x, y, 48, 20), t)),
      saray: v(48, 20, true, (ctx, x, y, t) => gildedPainting(propBox(ctx, x, y, 48, 20), t)),
    },
  };

  // Kalite kapısı: Düşük kalitede varyant yok.
  function blocked() {
    return !!(g.DCGfx && typeof g.DCGfx.isHigh === 'function' && !g.DCGfx.isHigh());
  }

  function get(propId, roomId) {
    if (blocked()) return null;
    if (typeof propId !== 'string' || typeof roomId !== 'string') return null;
    if (!hasOwn(TABLE, propId) || !hasOwn(TABLE[propId], roomId)) return null;
    return TABLE[propId][roomId];
  }
  function has(propId, roomId) { return get(propId, roomId) !== null; }
  function list() {
    const out = [];
    for (const propId of Object.keys(TABLE)) {
      for (const roomId of Object.keys(TABLE[propId])) out.push({ propId, roomId });
    }
    return out;
  }

  const TV_FRAMES = {};
  for (const r of ROOMS) {
    if (!hasOwn(TV, r)) continue;
    const P = TV[r];
    TV_FRAMES[r] = Object.freeze({
      draw(ctx, x, y, w, h, t) {
        void t;
        const B = mk(ctx, Math.round(fin(x)), Math.round(fin(y)), w, h, inScreen);
        tvBody(B, P);
      },
    });
  }
  function tvFrame(roomId) {
    if (blocked()) return null;
    if (typeof roomId !== 'string' || !hasOwn(TV_FRAMES, roomId)) return null;
    return TV_FRAMES[roomId];
  }

  // ---- Önizleme (geliştirici): her varyantlı eşya bir sütun; üst satır normal, alt satırlar 4 oda ----
  // Hücre 40x56 sanal px (TV sütunu 68 px). Eşya alt-orta noktası hücre tabanına hizalanır.
  function strip(ctx, x, y, opts) {
    const o = opts || {};
    const t = fin(o.t);
    const x0 = fin(x), y0 = fin(y);
    const cols = [...Object.keys(TABLE), 'tv'];
    let cx = x0;
    for (const id of cols) {
      const isTv = id === 'tv';
      const stride = isTv ? 68 : 40;
      for (let r = 0; r < 5; r++) {
        const room = r === 0 ? null : ROOMS[r - 1];
        const cy = y0 + r * 56;
        if (isTv) {
          if (r === 0) {
            const A = g.DCArt;
            if (A && typeof A.drawTv === 'function') A.drawTv(ctx, cx + 2, cy, o.channel || null, t, true, undefined);
          } else {
            const f = tvFrame(room);
            if (f) {
              f.draw(ctx, cx + 2, cy, 64, 56, t);
              ctx.fillStyle = '#0b0b10';
              ctx.fillRect(cx + 2 + SCR.x, cy + SCR.y, SCR.w, SCR.h);
            }
          }
          continue;
        }
        if (r === 0) {
          const d = normalDef(id);
          if (d) d.draw(ctx, cx + 20, cy + 56, t);
        } else {
          const vv = get(id, room);
          if (vv) vv.draw(ctx, cx + 20, cy + 56, t);
        }
      }
      cx += stride;
    }
    return cx - x0;
  }

  const api = { IDS: ROOMS, table: TABLE, get, has, list, tvFrame, strip };
  g.DCVariants = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
