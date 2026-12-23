'use strict';
// Tema canavar katmanları (orijinal piksel sanatı): 'col' (Çöl Gezegeni), 'galaksi' (Galaksi Savaşı)
// 'ultima' (ortaçağ diyarı: ejderha yavrusu, iskelet, goblin) 'ghetto' (sokak insanları, artçılı motorlar) ve 'despot' (sırıtan ekran, etobur lahana, kaçan insancıklar) temalarında hareketli arka plan katmanları oluşur; diğer temalarda hepsi kaldırılır
// (DOM'da kalıntı yok, rAF durur). Her katman tek sabit konumlu şeffaf <canvas> (pointer-events:none,
// aria-hidden, z-index 0: arka plan efektinin üstünde, arayüzün (z-index 1) altında) ve MovingLayers'a
// benzersiz kimlikle kayıt olur. Düşük piksel ölçeği (buffer küçük, CSS ile büyütülür), ≤30 fps,
// belge gizliyken çizim yok, prefers-reduced-motion: hareket yok, tek sabit kare (yarı saydam).
// Saf yardımcılar (wormPhase, shipX, ...) Node'da module.exports ile test edilir.
// Adlandırma: kum canavarı genel "dev kum canavarı", gemi genel "yıldız gemisi" (telif/marka yok).
(function (g) {
  'use strict';

  // ---- Sabitler (süreler saniye) ----
  const WORM_PERIOD_S = 300;   // dev kum canavarı: 5 dakikada bir tur
  const WORM_ACTIVE = 0.16;    // turun bu oranı kadarı görünür (~48 sn çıkış/dönüş/dalış)
  const SHIP_PERIOD_S = 150;   // yıldız gemisi: 150 sn'de bir geçiş; geçişin ardından bekleme
  const SHIP_W = 16;           // gemi sprite genişliği (tampon piksel)
  const CRAWL_PERIOD_S = 60;   // kum böceği: dakikada bir geçiş
  const ROBOT_PERIOD_S = 50;   // robot: gidip gelme döngüsü
  const BEAST_PERIOD_S = 240;  // uzay canavarı: yavaş süzülme
  const FRAME_MS = 33;         // ≤30 fps
  const STATIC_T = 40;         // hareket azaltma modunda sabit kare zamanı (sn)

  // ---- Yardımcılar ----
  const finite = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  // ---- Saf zaman/konum fonksiyonları (test edilebilir) ----
  // Dev kum canavarı: u = döngü oranı; yalnızca u < WORM_ACTIVE iken görünür.
  // rise 0..1..0 (çıkıp gömülür), bend yanal salınım, x yatay konum oranı (0.25..0.75).
  function wormPhase(t, period) {
    const P = period > 0 ? period : WORM_PERIOD_S;
    const u = mod(finite(t), P) / P;
    if (u >= WORM_ACTIVE) return { on: false, rise: 0, bend: 0, x: 0.5 };
    const k = u / WORM_ACTIVE;
    return {
      on: true,
      rise: Math.sin(Math.PI * k),
      bend: Math.sin(Math.PI * 2 * k),
      x: 0.25 + 0.5 * k,
    };
  }
  // Yıldız gemisi: döngünün ilk yarısında soldan sağa geçer, ikinci yarısında yok.
  function shipOn(t, period) {
    const P = period > 0 ? period : SHIP_PERIOD_S;
    return mod(finite(t), P) / P < 0.5;
  }
  function shipX(t, w, period) {
    const P = period > 0 ? period : SHIP_PERIOD_S;
    const f = clamp01((mod(finite(t), P) / P) / 0.5);
    return -SHIP_W + (finite(w) + SHIP_W) * f;
  }
  function shipY(t, h) {
    return Math.round(finite(h) * 0.12 + Math.sin(finite(t) * 0.4) * finite(h) * 0.03);
  }
  // Kum böceği: aynı kalıp, kendi periyodu; geçiş yarısı görünür.
  function crawlOn(t) { return shipOn(t, CRAWL_PERIOD_S); }
  function crawlX(t, w) { return shipX(t, w, CRAWL_PERIOD_S); }
  // Robot: üçgen dalga ile 0..range arasında gidip gelir.
  function robotX(t, range) {
    const f = mod(finite(t), ROBOT_PERIOD_S) / ROBOT_PERIOD_S;
    const tri = f < 0.5 ? f * 2 : (1 - f) * 2;
    return tri * Math.max(0, finite(range));
  }
  // Uzay canavarı: merkez x'i soldan (dışarıdan) sağa yavaşça süzülür.
  function beastX(t, w, r) {
    const f = mod(finite(t), BEAST_PERIOD_S) / BEAST_PERIOD_S;
    const R = Math.max(0, finite(r));
    return -R + (finite(w) + 2 * R) * f;
  }
  // ultima: ejderha yavrusu sağdan sola değil soldan sağa süzülür; iskelet soldan sağa, goblin sağdan sola koşar.
  function dragonOn(t) { return mod(finite(t), DRAGON_PERIOD_S) / DRAGON_PERIOD_S < 0.6; }
  function dragonX(t, w) {
    const f = clamp01((mod(finite(t), DRAGON_PERIOD_S) / DRAGON_PERIOD_S) / 0.6);
    return -DRAGON_W + (finite(w) + DRAGON_W) * f;
  }
  function dragonY(t, h) {
    return Math.round(finite(h) * 0.1 + Math.sin(finite(t) * 0.3) * finite(h) * 0.02);
  }
  // Ağız alevi: geçişin kısa bir penceresinde (yaklaşık 4 sn).
  function dragonPuff(t) {
    const u = mod(finite(t), DRAGON_PERIOD_S) / DRAGON_PERIOD_S;
    return u >= 0.3 && u < 0.34;
  }
  function skeletonOn(t) { return mod(finite(t), SKEL_PERIOD_S) / SKEL_PERIOD_S < 0.5; }
  function skeletonX(t, w) {
    const f = clamp01((mod(finite(t), SKEL_PERIOD_S) / SKEL_PERIOD_S) / 0.5);
    return -SKEL_W + (finite(w) + SKEL_W) * f;
  }
  function goblinOn(t) { return mod(finite(t), GOB_PERIOD_S) / GOB_PERIOD_S < 0.75; }
  function goblinX(t, w) {
    const f = clamp01((mod(finite(t), GOB_PERIOD_S) / GOB_PERIOD_S) / 0.75);
    return finite(w) - (finite(w) + GOB_W) * f;
  }

  // Temaya göre olması gereken katman kimlikleri.
  const LAYERS_BY_THEME = Object.freeze({
    col: Object.freeze(['monster-sandworm', 'monster-crawler']),
    galaksi: Object.freeze(['monster-ship', 'monster-robot', 'monster-spacebeast']),
    ultima: Object.freeze(['monster-dragonling', 'monster-skeleton', 'monster-goblin']),
    ghetto: Object.freeze(['monster-riders', 'monster-street']),
    despot: Object.freeze(['monster-wall', 'monster-runners']),
  });
  function layerIdsFor(themeId) {
    return hasOwn(LAYERS_BY_THEME, themeId) ? LAYERS_BY_THEME[themeId].slice() : [];
  }
  function hasOwn(o, k) { return o !== null && o !== undefined && Object.prototype.hasOwnProperty.call(o, k); }

  // ---- Piksel sprite'ları (satır uzunlukları eşit; harf -> renk; '.' boş) ----
  const SHIP_ROWS = [
    '.......hh.......',
    '......hhhh......',
    '..hhhhccchhh....',
    'hhhhhhhhhhhhhhhh',
    'dddddddddddddddd',
    '..dddddddddddd..',
    '....ee....ee....',
  ];
  const SHIP_PAL = { h: '#c6c8d8', d: '#5a5e70', c: '#4da6ff', e: '#ffb347' };
  const CRAWL_ROWS = ['.bbbbbb.', 'bebbbbeb', 'bbbbbbbb'];
  const CRAWL_LEGS = ['k.k..k.k', '.k.kk.k.']; // yürüyüş karesi: iki bacak düzeni dönüşümlü
  const CRAWL_PAL = { b: '#8a5a2a', e: '#ffe36a', k: '#3a2416' };
  const ROBOT_ROWS = [
    '......a.....',
    '......s.....',
    '...hhhhhh...',
    '..hkkkkkkh..',
    '..hkekkekh..',
    '..hkkkkkkh..',
    '...hhhhhh...',
    '....bbbb....',
    '..bbbgbbbb..',
    '.bbbdbbdbbb.',
    '.bbbbbbbbbb.',
    '..dddddddd..',
  ];
  const ROBOT_TREADS = ['w.w.w.w.w.w.', '.w.w.w.w.w.w'];
  const ROBOT_PAL = { h: '#c6c8d8', k: '#1e2a3a', e: '#4da6ff', s: '#8a8a96', b: '#9aa0b0', d: '#5a5e70', w: '#2a2a33', g: '#5affa0' };
  const ROBOT_W = 12;
  const ROBOT_H = 13; // 12 gövde satırı + 1 palet satırı
  // ultima teması (ortaçağ diyarı) sabitleri
  const DRAGON_PERIOD_S = 110; // ejderha yavrusu: geçiş yarısı görünür
  const DRAGON_W = 40, DRAGON_H = 24;
  const SKEL_PERIOD_S = 120;   // iskelet: yarım döngü yürüyüş
  const SKEL_W = 24, SKEL_H = 36;
  const GOB_PERIOD_S = 60;     // goblin: döngünün ilk %75'inde koşar
  const GOB_W = 20, GOB_H = 24;

  // Tampon piksel düzeyinde dikdörtgen (kırpılı).
  function rect(ctx, x, y, w, h, c) {
    if (w <= 0 || h <= 0) return;
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  }
  function hdisc(ctx, cx, cy, r, c) {
    if (r <= 0) return;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      const dy = y + 0.5 - cy;
      const w = Math.sqrt(r * r - dy * dy);
      if (!(w > 0)) continue;
      const x0 = Math.round(cx - w), x1 = Math.round(cx + w);
      rect(ctx, x0, y, x1 - x0, 1, c);
    }
  }
  function sprite(ctx, rows, pal, x0, y0) {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch !== '.' && hasOwn(pal, ch)) rect(ctx, Math.round(x0) + c, Math.round(y0) + r, 1, 1, pal[ch]);
      }
    }
  }

  // ---- Çizimler: (ctx, bw, bh, t). Her biri kendi tamponunu temizlemeden önce çağrılır ----
  // Dev kum canavarı: kumdan çıkan halkalı gövde, ağızda dişli baş; alt kenar sahnenin altı.
  function drawWorm(ctx, bw, bh, t) {
    const P = wormPhase(t);
    if (!P.on || P.rise <= 0.01) return;
    const xc = bw * (0.15 + 0.7 * P.x);
    const H = P.rise * bh * 0.82;
    const ground = bh - 1;
    const N = 9;
    const rHead = Math.max(3, Math.round(bh * 0.17));
    hdisc(ctx, xc, bh, rHead * 1.6, '#c89a5a'); // kum tümseği
    for (let i = 0; i <= N; i++) {
      const f = i / N;
      const cy = ground - H * f;
      const cx = xc + P.bend * bw * 0.035 * Math.sin(f * Math.PI);
      if (i === N) {
        hdisc(ctx, cx, cy, rHead, '#b07a52');
        hdisc(ctx, cx, cy, rHead * 0.55, '#2a1410');
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          rect(ctx, Math.round(cx + Math.cos(a) * rHead * 0.6), Math.round(cy + Math.sin(a) * rHead * 0.6), 1, 1, '#f2eee4');
        }
      } else {
        const r = rHead * (0.85 - 0.4 * f);
        hdisc(ctx, cx, cy, r, i % 2 ? '#6a4228' : '#8a5a3a');
      }
    }
  }
  // Kum böceği: alt şeritte yürüyüp geçer.
  function drawCrawler(ctx, bw, bh, t) {
    if (!crawlOn(t)) return;
    const x = Math.round(crawlX(t, bw));
    const y = bh - 6;
    sprite(ctx, CRAWL_ROWS, CRAWL_PAL, x, y);
    sprite(ctx, [CRAWL_LEGS[Math.floor(t * 6) % 2]], CRAWL_PAL, x, y + 3);
  }
  // Yıldız gemisi: üst bölgeden yavaşça geçer.
  function drawShip(ctx, bw, bh, t) {
    if (!shipOn(t)) return;
    const x = Math.round(shipX(t, bw));
    const y = shipY(t, bh);
    const pal = Object.assign({}, SHIP_PAL, { e: Math.floor(t * 8) % 2 ? '#ffb347' : '#ff7a3a' });
    sprite(ctx, SHIP_ROWS, pal, x, y);
  }
  // Robot yardımcı: alt köşede gidip gelir, antenin ucu ve göğüs ışıkları yanıp söner.
  function drawRobot(ctx, bw, bh, t) {
    const x = Math.round(robotX(t, bw - ROBOT_W));
    const y = bh - ROBOT_H;
    const k = Math.floor(t * 3) % 3;   // göğüs ışıkları sırayla
    const pal = Object.assign({}, ROBOT_PAL, {
      a: Math.floor(t * 2) % 2 === 1 ? '#ff4a4a' : '#5a1a1a', // anten ucu
      e: Math.floor(t * 0.7) % 9 === 0 ? '#1e2a3a' : '#4da6ff', // ara sıra göz kırpma
      g: k === 0 ? '#5affa0' : '#1e4a30',
    });
    sprite(ctx, ROBOT_ROWS.concat([ROBOT_TREADS[Math.floor(t * 4) % 2]]), pal, x, y);
  }
  // Uzay canavarı: arkada çok yavaş süzülen büyük siluet ve dokunaçlar (düşük opaklık CSS'te).
  function drawBeast(ctx, bw, bh, t) {
    const R = Math.max(6, Math.round(bh * 0.22));
    const cx = beastX(t, bw, R);
    const cy = bh * 0.35 + Math.sin(t * 0.05) * bh * 0.03;
    hdisc(ctx, cx, cy, R, '#4a2a6a');
    hdisc(ctx, cx, cy - R * 0.25, R * 0.7, '#5a3a7a');
    for (let k = 0; k < 5; k++) {
      const bx = cx - R + (k + 0.5) * (2 * R / 5);
      for (let s = 0; s < R; s++) {
        const x = bx + Math.sin(s * 0.35 + t * 0.6 + k) * 2;
        const y = cy + R * 0.6 + s * 1.2;
        rect(ctx, Math.round(x), Math.round(y), 2, 1, s % 4 === 3 ? '#a070c0' : '#6a3a8a');
      }
    }
  }

  // ---- ultima teması sprite'ları (orijinal) ----
  // Satır RLE: '31.5o4.' = 31 boş, 5 'o', 4 boş. Açılışta genişletilir (tek kaynak, satır uzunluğu testte denetlenir).
  const rle = (s) => s.replace(/(\d+)(\D)/g, (_, n, c) => c.repeat(Number(n)));
  const expandRows = (arr) => arr.map(rle);
  // Bacak satırları: her bacak {x, w, len}; kısa len = kalkık bacak. Son satır koyu ayak.
  function legRows(W, n, spots, main, shade) {
    const out = [];
    for (let r = 0; r < n; r++) {
      const row = new Array(W).fill('.');
      for (const s of spots) {
        if (r < n - s.len) continue;
        for (let k = 0; k < s.w; k++) row[s.x + k] = k === s.w - 1 ? shade : main;
        row[s.x - 1] = 'o';
        row[s.x + s.w] = 'o';
        if (r === n - 1) for (let k = 0; k < s.w; k++) row[s.x + k] = 'k';
      }
      out.push(row.join(''));
    }
    return out;
  }
  // Ejderha yavrusu (40x24): gövde ve kafa; kanatlar ayrı 8 satırlık üst katman (çırpınma).
  const DRAGON_PAL = { o: '#1a0f1c', m: '#2aa86a', M: '#7ff0b4', g: '#15633f', R: '#b8405e', w: '#7a1f3a', W: '#9c3a58', k: '#0e0a12', y: '#ffd34d', f: '#ff8a3a', F: '#ffd18a' };
  const DRAGON_BODY = expandRows([
    '40.', '40.', '40.', '40.', '40.', '40.', '40.', '40.',
    '31.5o4.',
    '30.1o4m1o4.',
    '29.1o1m1k2m1o5.',
    '18.1o11M1o9.',
    '17.1o1M10m1g1o9.',
    '16.1o1M12m1g1o8.',
    '14.1o1M14m1g1o8.',
    '11.1o2R13m1g1o11.',
    '3.1o3R18m1g1o13.',
    '1.1o3R20m1o14.',
    '9.1o2g1o7.1o2g1o16.',
    '9.1o2g1o7.1o2g1o16.',
    '8.1o3g1o7.1o3g1o15.',
    '7.1o5k1o7.1o5k1o12.',
    '40.', '40.',
  ]);
  const DRAGON_WING_UP = expandRows([
    '5.2o33.', '4.1o1W1w1o32.', '3.1o1W2w1o32.', '3.1o1W4w1o30.',
    '2.1o1W6w1o29.', '2.1o2W7w1o27.', '3.1o2W6w1o27.', '8.1o2w1o28.',
  ]);
  const DRAGON_WING_DN = expandRows([
    '40.', '40.', '40.', '6.1o33.',
    '5.1o1W1w1o31.', '4.1o1W2w1o31.', '3.1o1W4w1o30.', '3.1o1W6w1o28.',
  ]);
  const DRAGON_PUFF = ['.F.', 'FfF', '.f.'];
  // İskelet savaşçı (24x36): üst gövde 20 satır (kafa, göğüs, kalça), bacaklar 16 satır (2 kare).
  const SKEL_PAL = { o: '#1c1a24', b: '#e8e2cc', h: '#fffbe9', d: '#a89f84', k: '#14101c', m: '#9aa3b5', M: '#d8dfee', n: '#5a6276', w: '#8a5a2a', y: '#d9a441' };
  const SKEL_UPPER = expandRows([
    '9.6o9.', '7.1o1h6b1o8.', '7.1o7b1o8.', '7.1o1b2k1b2k1b1o8.', '8.1o6b1o8.',
    '8.1o1h1d1h1d1h1d1o8.', '9.1o4d1o9.', '10.1o2d1o10.', '11.1o1d1o10.', '6.1o1M7m1o8.',
    '5.1o1M9m1o7.', '5.1o1m1d1b1d1b1d1b1d1b1d1m1o6.', '5.1o1m1b1d1b1d1b1d1b1d1b1m1o6.',
    '5.1o1m1d1b1d1b1d1b1d1b1d1m1o6.', '6.1o1m1M1m1M1m1M1m1M1m1o7.', '7.1o7d1o8.',
    '8.1o6d1o8.', '8.1o1b1o1b1o1b1o9.', '9.1o1d1o1d1o10.', '9.1o1d1o1d1o10.',
  ]);
  const SKEL_LEGS = [
    legRows(24, 16, [{ x: 9, w: 3, len: 16 }, { x: 13, w: 3, len: 13 }], 'b', 'd'),
    legRows(24, 16, [{ x: 9, w: 3, len: 13 }, { x: 13, w: 3, len: 16 }], 'b', 'd'),
  ];
  // Goblin (20x24): üst gövde 11 satır (kafa, kulak, tunik, bel kesesi), bacaklar 13 satır (4 kare koşu).
  const GOB_PAL = { o: '#1c1a24', g: '#5aa84a', G: '#2e6a2e', e: '#ffe36a', x: '#f0ecd8', k: '#1e1a14', c: '#6b4a2b', C: '#4a3018', u: '#9a6a3a', v: '#5a3a1a' };
  const GOB_UPPER = expandRows([
    '7.6o7.', '5.1o8g1o5.', '5.1o1g1e2g1e1g1o7.', '5.1o2g2x1g1o8.', '6.1o6g1o6.',
    '7.1o4g1o7.', '6.1o6c1o6.', '6.1o1C4c1C1o6.', '6.1o1c1v3c1v1o6.', '6.1o1C2u2C1u1o6.',
    '7.1o4C1o7.',
  ]);
  const GOB_LEGS = [
    legRows(20, 13, [{ x: 6, w: 2, len: 13 }, { x: 11, w: 2, len: 10 }], 'g', 'G'),
    legRows(20, 13, [{ x: 6, w: 2, len: 10 }, { x: 11, w: 2, len: 13 }], 'g', 'G'),
    legRows(20, 13, [{ x: 5, w: 2, len: 12 }, { x: 12, w: 2, len: 11 }], 'g', 'G'),
    legRows(20, 13, [{ x: 7, w: 2, len: 11 }, { x: 12, w: 2, len: 12 }], 'g', 'G'),
  ];
  // Yarı saydam gölge: düzenli desen (x+y çift) ile koyu elips; tek renk, HEX.
  function shadowEllipse(ctx, cx, cy, rx, ry) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      const dy = (y + 0.5 - cy) / ry;
      const w = rx * Math.sqrt(Math.max(0, 1 - dy * dy));
      if (!(w > 0)) continue;
      for (let x = Math.round(cx - w); x < Math.round(cx + w); x++) {
        if (((x + y) & 1) === 0) rect(ctx, x, y, 1, 1, '#0b0814');
      }
    }
  }
  // Ejderha yavrusu: üst bölgede yavaşça süzülür, kanat iki karede çırpılır, kısa ağız alevi.
  function drawDragon(ctx, bw, bh, t) {
    if (!dragonOn(t)) return;
    const x = Math.round(dragonX(t, bw));
    const y = dragonY(t, bh);
    sprite(ctx, DRAGON_BODY, DRAGON_PAL, x, y);
    sprite(ctx, Math.floor(t * 1.5) % 2 === 0 ? DRAGON_WING_UP : DRAGON_WING_DN, DRAGON_PAL, x, y);
    if (dragonPuff(t)) sprite(ctx, DRAGON_PUFF, DRAGON_PAL, x + DRAGON_W - 2, y + 9);
  }
  // İskelet savaşçı: alt şeritte yavaş yürür, bacaklar iki karede değişir; gölge zeminde.
  function drawSkeleton(ctx, bw, bh, t) {
    if (!skeletonOn(t)) return;
    const x = Math.round(skeletonX(t, bw));
    const y = bh - SKEL_H;
    shadowEllipse(ctx, x + SKEL_W / 2, bh - 1, SKEL_W * 0.4, 2);
    sprite(ctx, SKEL_UPPER, SKEL_PAL, x, y);
    sprite(ctx, SKEL_LEGS[Math.floor(t * 3) % 2], SKEL_PAL, x, y + SKEL_UPPER.length);
  }
  // Goblin: iskeletin ters yönünde koşar, 4 kare; kemer kesesi üst gövdede.
  function drawGoblin(ctx, bw, bh, t) {
    if (!goblinOn(t)) return;
    const x = Math.round(goblinX(t, bw));
    const y = bh - GOB_H;
    shadowEllipse(ctx, x + GOB_W / 2, bh - 1, GOB_W * 0.4, 1.5);
    sprite(ctx, GOB_UPPER, GOB_PAL, x, y);
    sprite(ctx, GOB_LEGS[Math.floor(t * 6) % 4], GOB_PAL, x, y + GOB_UPPER.length);
  }

  // ---- ghetto teması: üst sokaktaki insanlar + öndeki yolda klasik motorlar (theme-ghetto-figurler.js) ----
  // İki katman sahne koordinatında çizer ve dikeyde ayrı şeritlerdir: figür kutuları hiçbir anda kesişmez.
  const GF = typeof module !== 'undefined' && module.exports ? require('./theme-ghetto-figurler') : g.GhettoFigurler;
  // Sahne ölçeği (CSS px / sahne pikseli): theme-ghetto.css içindeki background-size eşikleriyle aynı olmalı.
  function sahneOlcek(vw, vh) {
    if (vw > 3840 || vh > 2160) return 6;
    if (vw > 2880 || vh > 1620) return 4;
    if (vw > 1920 || vh > 1080) return 3;
    return 2;
  }
  // Sahnenin alttan taşma payı (CSS px): ön kaldırım her ölçekte maskotların bastığı çizgiye (alttan 229 px) denk gelir.
  // theme-ghetto.css'teki background-position değerleriyle aynıdır.
  // Kısa pencerede (<= 760 px) "Bir şey yaz" satırı gizlenir, zemin 40 px daha alçaktır.
  const sahneKay = (o, vh) => Math.round(120.5 * o - 229) + (vh <= 760 ? 40 : 0);

  // ---- despot teması: duvardaki ekran yüzü ve etobur lahana + zeminden geçen kaçış (theme-despot-figurler.js) ----
  const DF = typeof module !== 'undefined' && module.exports ? require('./theme-despot-figurler') : g.DespotFigurler;
  // Ölçek ve alttan kayma theme-despot.css'teki background-size / background-position eşikleriyle aynıdır.
  const DESPOT_SAHNE = Object.freeze({
    w: DF.SAHNE_W, h: DF.SAHNE_H,
    olcek: (vw, vh) => (vw > 2560 || vh > 1440 ? 6 : vw > 1920 || vh > 1080 ? 4 : 3),
    kay: (o, vh) => Math.round((DF.SAHNE_H - DF.ZEMIN_Y) * o - 229) + (vh <= 760 ? 40 : 0),
  });
  const GHETTO_SAHNE = Object.freeze({ w: GF.SAHNE_W, h: GF.SAHNE_H, olcek: sahneOlcek, kay: sahneKay });

  // Katman tanımları: piksel ölçeği (px), konum bölgesi, CSS opaklığı, çizim.
  const SPEC = Object.freeze({
    'monster-sandworm': { kind: 'canavar', px: 3, zone: 'bottom', h: 200, hVh: 0.3, draw: drawWorm },
    'monster-crawler': { kind: 'canavar', px: 2, zone: 'bottom', h: 40, draw: drawCrawler },
    'monster-ship': { kind: 'canavar', px: 3, zone: 'top', h: 140, hVh: 0.3, draw: drawShip },
    'monster-robot': { kind: 'yardimci', px: 2, zone: 'corner', w: 64, h: 56, draw: drawRobot },
    'monster-spacebeast': { kind: 'canavar', px: 4, zone: 'full', opacity: 0.22, draw: drawBeast },
    'monster-dragonling': { kind: 'canavar', px: 2, zone: 'top', h: 120, hVh: 0.3, draw: drawDragon },
    'monster-skeleton': { kind: 'canavar', px: 2, zone: 'bottom', h: 72, hVh: 0.3, draw: drawSkeleton },
    'monster-goblin': { kind: 'canavar', px: 2, zone: 'bottom', h: 48, hVh: 0.3, draw: drawGoblin },
    'monster-riders': { kind: 'canavar', zone: 'sahne', y0: GF.YOL_UST, y1: GF.YOL_ALT, stillOpacity: 1, draw: (ctx, bw, bh, t) => GF.yolCiz(ctx, finite(t), false), still: (ctx) => GF.yolCiz(ctx, 0, true) },
    'monster-street': { kind: 'canavar', zone: 'sahne', y0: GF.SOKAK_UST, y1: GF.SOKAK_ALT, stillOpacity: 1, draw: (ctx, bw, bh, t) => GF.sokakCiz(ctx, finite(t), false), still: (ctx) => GF.sokakCiz(ctx, 0, true) },
    'monster-wall': { kind: 'canavar', zone: 'sahne', sahne: DESPOT_SAHNE, y0: DF.DUVAR_UST, y1: DF.DUVAR_ALT, stillOpacity: 1, draw: (ctx, bw, bh, t) => DF.duvarCiz(ctx, finite(t)), still: (ctx) => DF.duvarCiz(ctx, 0) },
    'monster-runners': { kind: 'canavar', zone: 'sahne', sahne: DESPOT_SAHNE, y0: DF.KOS_UST, y1: DF.KOS_ALT, stillOpacity: 1, draw: (ctx, bw, bh, t) => DF.kosCiz(ctx, finite(t), false), still: (ctx) => DF.kosCiz(ctx, 0, true) },
  });

  // Sahne kutusu (CSS px). bar: alt mini oynatıcının yüksekliği.
  function cssRect(spec, vw, vh, bar) {
    if (spec.zone === 'full') return { left: 0, top: 0, w: vw, h: vh };
    // sahne: arka plan resmiyle aynı yer ve ölçek (yatay ortalı, alttan hizalı); y0..y1 sahne satırları
    if (spec.zone === 'sahne') {
      const s = spec.sahne || GHETTO_SAHNE, o = s.olcek(vw, vh);
      return { left: (vw - s.w * o) / 2, top: vh + s.kay(o, vh) - (s.h - spec.y0) * o, w: s.w * o, h: (spec.y1 - spec.y0) * o, px: o };
    }
    if (spec.zone === 'top') {
      return { left: 0, top: 0, w: vw, h: Math.min(spec.h, Math.round(vh * (spec.hVh || 1))) };
    }
    if (spec.zone === 'bottom') {
      const h = Math.min(spec.h, Math.round(vh * (spec.hVh || 1)));
      return { left: 0, top: Math.max(0, vh - bar - h), w: vw, h };
    }
    // corner: sol alt köşe, bar'ın hemen üstünde
    return { left: 8, top: Math.max(0, vh - bar - spec.h - 4), w: spec.w, h: spec.h };
  }

  // Denetleyici: env = { doc, win, raf(fn)->id, caf(id), ML (MovingLayers|null), now() sn, reduced() bool }
  function createMonsters(env) {
    const doc = env.doc, win = env.win;
    const raf = env.raf, caf = env.caf;
    const ML = env.ML || null;
    const layers = new Map();   // id -> katman durumu
    const pausedIds = new Set(); // kullanıcı duraklattıysa yeniden kurulumda da duraklı kalır

    const reduced = () => (typeof env.reduced === 'function' ? !!env.reduced() : false);
    const lowGfx = () => (typeof env.lowGfx === 'function' ? !!env.lowGfx() : false);
    const now = () => (typeof env.now === 'function' ? finite(env.now()) : Date.now() / 1000);
    // Sabit kare modu: hareket azaltma, ya da düşük grafikte 'still' tanımlı katman (motorcu parkı).
    function frozen(L) { return reduced() || (!!L.spec.still && lowGfx()); }
    function barH() {
      const el = doc.getElementById ? doc.getElementById('miniplayer') : null;
      return el && el.offsetHeight ? el.offsetHeight : 0;
    }
    function running(L) {
      return !L.destroyed && !L.paused && !frozen(L) && !doc.hidden;
    }
    function ensureLoop(L) {
      if (!L.raf && running(L)) {
        L.last = 0;
        L.raf = raf(() => onFrame(L, now()));
      }
    }
    function drawFrame(L, t) {
      L.ctx.clearRect(0, 0, L.bw, L.bh);
      const fn = frozen(L) && L.spec.still ? L.spec.still : L.spec.draw;
      fn(L.ctx, L.bw, L.bh, t);
    }
    function onFrame(L, nowSec) {
      L.raf = 0;
      if (!running(L)) return;
      // Bir sonraki kare, bu kare çizilemese bile istenir (ritim sürsün)
      L.raf = raf(() => onFrame(L, now()));
      const ms = nowSec * 1000;
      if (L.last && ms - L.last < FRAME_MS) return;
      L.last = ms;
      drawFrame(L, nowSec);
    }
    function layout(L) {
      const vw = finite(win.innerWidth) || 1280, vh = finite(win.innerHeight) || 800;
      const r = cssRect(L.spec, vw, vh, barH());
      const cs = L.canvas.style;
      cs.left = r.left + 'px'; cs.top = r.top + 'px';
      cs.width = r.w + 'px'; cs.height = r.h + 'px';
      const px = r.px || L.spec.px;
      const bw = Math.max(1, Math.ceil(r.w / px)), bh = Math.max(1, Math.ceil(r.h / px));
      if (L.bw !== bw || L.bh !== bh) {
        L.bw = bw; L.bh = bh;
        L.canvas.width = bw; L.canvas.height = bh;
      }
      cs.opacity = String(reduced() ? (L.spec.stillOpacity || 0.5) : (L.spec.opacity || 1));
    }
    function setPaused(L, p) {
      L.paused = !!p;
      if (L.paused) { pausedIds.add(L.id); if (L.raf) caf(L.raf); L.raf = 0; } else { pausedIds.delete(L.id); ensureLoop(L); }
    }
    function makeLayer(id) {
      const spec = SPEC[id];
      const canvas = doc.createElement('canvas');
      canvas.className = 'theme-monster';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.setAttribute('data-monster', id);
      canvas.style.position = 'fixed';
      canvas.style.zIndex = '0';
      canvas.style.pointerEvents = 'none';
      const anchor = doc.getElementById ? doc.getElementById('fx') : null;
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(canvas, anchor.nextSibling);
      else doc.body.appendChild(canvas);
      const L = { id, spec, canvas, ctx: canvas.getContext('2d'), bw: 0, bh: 0, raf: 0, last: 0, paused: pausedIds.has(id), destroyed: false, unreg: null };
      if (L.ctx) L.ctx.imageSmoothingEnabled = false;
      layout(L);
      if (ML && typeof ML.register === 'function') {
        L.unreg = ML.register(id, spec.kind, { setPaused: (p) => setPaused(L, p) });
      }
      layers.set(id, L);
      if (frozen(L)) drawFrame(L, STATIC_T);
      else ensureLoop(L);
      return L;
    }
    function destroyLayer(L) {
      L.destroyed = true;
      if (L.raf) caf(L.raf);
      L.raf = 0;
      if (L.unreg) L.unreg();
      L.unreg = null;
      if (L.canvas.remove) L.canvas.remove();
      else if (L.canvas.parentNode) L.canvas.parentNode.removeChild(L.canvas);
      layers.delete(L.id);
    }
    // Tema değişince: istenmeyen katmanlar kaldırılır, eksikler kurulur.
    function sync(themeId) {
      const want = new Set(layerIdsFor(themeId));
      for (const L of Array.from(layers.values())) if (!want.has(L.id)) destroyLayer(L);
      for (const id of want) if (!layers.has(id)) makeLayer(id);
    }
    function relayout() {
      for (const L of layers.values()) {
        layout(L);
        if (frozen(L)) drawFrame(L, STATIC_T);
        else ensureLoop(L);
      }
    }
    function onVisibility() { for (const L of layers.values()) ensureLoop(L); }

    if (win.addEventListener) win.addEventListener('resize', relayout);
    if (doc.addEventListener) doc.addEventListener('visibilitychange', onVisibility);
    return {
      sync,
      relayout,
      ids: () => Array.from(layers.keys()).sort(),
      isPaused: (id) => !!(layers.get(id) && layers.get(id).paused),
      setLayerPaused: (id, p) => { const L = layers.get(id); if (!L) return false; setPaused(L, p); return true; },
      destroyAll: () => { for (const L of Array.from(layers.values())) destroyLayer(L); },
    };
  }

  // ---- Tarayıcıda otomatik kurulum ----
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
    const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const ctl = createMonsters({
      doc: document,
      win: window,
      raf: (fn) => window.requestAnimationFrame(fn),
      caf: (id) => window.cancelAnimationFrame(id),
      ML: g.MovingLayers || null,
      now: () => Date.now() / 1000,
      reduced: () => !!(mq && mq.matches),
      lowGfx: () => !!((g.DCGfx && typeof g.DCGfx.get === 'function' && g.DCGfx.get() === 'low') || document.documentElement.dataset.gfx === 'low'),
    });
    const current = () => document.documentElement.getAttribute('data-theme') || '';
    ctl.sync(current());
    // themes.js henüz yüklenmemiş olabilir (bu dosya önce yüklenir): MutationObserver asıl kaynak.
    if (typeof MutationObserver === 'function') {
      new MutationObserver(() => ctl.sync(current())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      // Grafik kalitesi değişince (Düşük <-> normal) sabit kare / hareket yeniden kurulur.
      new MutationObserver(() => ctl.relayout()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-gfx'] });
    }
    if (g.Themes && typeof g.Themes.onChange === 'function') g.Themes.onChange(() => ctl.sync(current()));
    if (mq && mq.addEventListener) mq.addEventListener('change', () => ctl.relayout());
    g.ThemeMonsters = { createMonsters, layerIdsFor, ctl };
  }

  const api = {
    WORM_PERIOD_S, WORM_ACTIVE, SHIP_PERIOD_S, SHIP_W, ROBOT_PERIOD_S, BEAST_PERIOD_S, STATIC_T,
    wormPhase, shipOn, shipX, shipY, crawlOn, crawlX, robotX, beastX,
    dragonOn, dragonX, dragonY, dragonPuff, skeletonOn, skeletonX, goblinOn, goblinX,
    DRAGON_PERIOD_S, SKEL_PERIOD_S, GOB_PERIOD_S, DRAGON_W, DRAGON_H, SKEL_W, SKEL_H, GOB_W, GOB_H,
    layerIdsFor, createMonsters, cssRect, SPEC, SHIP_ROWS, CRAWL_ROWS, CRAWL_LEGS, ROBOT_ROWS, ROBOT_TREADS,
    DRAGON_BODY, DRAGON_WING_UP, DRAGON_WING_DN, DRAGON_PUFF, SKEL_UPPER, SKEL_LEGS, GOB_UPPER, GOB_LEGS,
    DRAGON_PAL, SKEL_PAL, GOB_PAL,
    sahneOlcek, sahneKay, DESPOT_SAHNE,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.ThemeMonsters = Object.assign(g.ThemeMonsters || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
