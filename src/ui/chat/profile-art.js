'use strict';
// Profil pozları çizimi (pixel-art, kodla). Tuval mantıksal 64x56 piksel; çağıran tam sayı ölçekler.
// Şövalye ve tavuk Mascots.drawLook ile çizilir; arka plan ve yardımcılar (kılıç, yumurta, taç, nota, '!',
// flaş, ejderha silueti, yıldırım, rüzgâr çizgileri) bu dosyada ellerle çizilir.
// drawPose(ctx, poseId, look, t): look = {k, c} skin kimlikleri (null = klasik). t yalnız hafif bob/yanıp sönme
// için kullanılır; çağıran reduced-motion'da t=0 verir. Math.random YOK: aynı girdi aynı kareyi üretir.
// Node'da (module.exports, test için) ve tarayıcıda (window.DCProfileArt) çalışır.
(function (g) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const W = 64, H = 56;
  const GROUND = 39;               // zemin çizgisi (gölgeler ve dokunan uçlar)
  const BLADE = '#e1e6f0', GOLD = '#d6a046', GRIP = '#6e4628';
  const EGG = '#f2eee4', EGG_S = '#c6c0b4', RED = '#ff3b30', YEL = '#ffd23a', WHITE = '#fff7c2';
  const SHADOW = 'rgba(0,0,0,0.35)';
  const MA = () => g.Mascots || null;

  // Ölçekli tuval (scaled) kendi pikseline yuvarlar; klasik tuvalde tam hücreye yuvarlanır.
  const rect = (ctx, x, y, w, h, c) => { ctx.fillStyle = c; if (ctx.n) ctx.fillRect(x, y, w, h); else ctx.fillRect(Math.round(x), Math.round(y), w, h); };
  const dot = (ctx, x, y, c) => rect(ctx, x, y, 1, 1, c);
  const shadow = (ctx, x, w) => rect(ctx, x, GROUND, w, 1, SHADOW);
  // Çizgi (Bresenham benzeri, tam sayı adımlar).
  function line(ctx, x0, y0, x1, y1, c) {
    const dx = x1 - x0, dy = y1 - y0;
    const n = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 0; i <= n; i++) dot(ctx, Math.round(x0 + (dx * i) / n), Math.round(y0 + (dy * i) / n), c);
  }

  // Geliştirici kaydı: debugAnchors açıkken sprite konumları burada toplanır (üretimde null).
  let REC = null;
  // Sprite'lar: Mascots yoksa (test ortamı) sade bir kutu çizilir; görünüm yine de deterministik kalır.
  function knight(ctx, skin, x, y, o) {
    const M = MA();
    const opt = o || {};
    if (REC) REC.push({ who: 'knight', x, y: y + (opt.bob | 0), frame: opt.legFrame | 0, armless: !!opt.armless, headOffset: 0 });
    if (M && typeof M.drawLook === 'function') M.drawLook(ctx, 'knight', skin, x, y, opt);
    else rect(ctx, x, y, 10, 16, '#bec3cd');
  }
  function chicken(ctx, skin, x, y, o) {
    const M = MA();
    const opt = o || {};
    if (REC) REC.push({ who: 'chicken', x, y, frame: opt.legFrame | 0, armless: false, headOffset: opt.headOffset ? 1 : 0 });
    if (M && typeof M.drawLook === 'function') M.drawLook(ctx, 'chicken', skin, x, y, opt);
    else rect(ctx, x, y, 8, 10, '#f2eee4');
  }

  // ---- Tutulan eşyalar. grip = eşya içindeki TUTUŞ hücresi (sol-üst (0,0)'a göre). Eşya sol-üst = el noktası - grip,
  // yani grip hücresi el (ya da headMount) hücresine oturur. Kılıçların kabzası: grip = kabzanın orta hücresi.
  const ITEMS = {
    // Telefon 3x5: alt-orta hücre tutuş. Ekran sağ sütunda (tavuğa/kameraya dönük).
    telefon: { w: 3, h: 5, grip: { x: 1, y: 4 }, draw(ctx, ox, oy) {
      rect(ctx, ox, oy, 3, 5, '#1a1a1f');
      rect(ctx, ox + 2, oy + 1, 1, 2, '#7fd3ff');
    } },
    // Yere saplı kılıç: kabza 3 px, siper 5 px, bıçak 7 px. Uç GROUND-1'de (destansı poz).
    'kilic-asagi': { w: 5, h: 11, grip: { x: 2, y: 1 }, draw(ctx, ox, oy) {
      rect(ctx, ox + 2, oy, 1, 3, GRIP);
      rect(ctx, ox, oy + 3, 5, 1, GOLD);
      rect(ctx, ox + 2, oy + 4, 1, 7, BLADE);
    } },
    // Dik kılıç: bıçak 22 px, siper, kabza 3 px. Kabzanın orta hücresi tutuş.
    'kilic-yukari': { w: 5, h: 26, grip: { x: 2, y: 24 }, draw(ctx, ox, oy) {
      rect(ctx, ox + 2, oy, 1, 22, BLADE);
      rect(ctx, ox, oy + 22, 5, 1, GOLD);
      rect(ctx, ox + 2, oy + 23, 1, 3, GRIP);
    } },
    // Taç (6x5): taban ortası tutuş = headMount hücresi (tavuk ibiğinin hemen üstü).
    tac: { w: 6, h: 5, grip: { x: 3, y: 4 }, draw(ctx, ox, oy) { crown(ctx, ox, oy + 1); } },
  };
  // Yerleşim: eşyanın sol-üst noktası (tam sayı). Geçersiz eşya kimliği null.
  function placeItem(itemId, px0, py0) {
    const it = Object.prototype.hasOwnProperty.call(ITEMS, itemId) ? ITEMS[itemId] : null;
    if (!it) return null;
    return { it, x: Math.round(px0) - it.grip.x, y: Math.round(py0) - it.grip.y };
  }
  // Eşyayı tutuş noktasına (el hücresi) çizer. Kol, çağıran tarafından eşyanın üstüne çizilir (el kabzayı örter).
  function holdItem(ctx, itemId, hand) {
    const p = placeItem(itemId, hand.x, hand.y);
    if (p) p.it.draw(ctx, p.x, p.y);
    return p ? { x: p.x, y: p.y } : null;
  }
  // Kafa taşıyıcı (taç, şapka): headMount hücresi eşyanın grip hücresine oturur. holdItem ile aynı kural.
  function mountOnHead(ctx, itemId, mount) { return holdItem(ctx, itemId, mount); }
  // Pozda kullanılan sağ kol pozları (sprite-yerel): omuz (8,8) = sağ omuz hücresi; el = tutuş hücresi.
  // Tutuş (el) noktası Mascots.anchors({pose}).handR ile hesaplanır; yoksa buradaki değer kullanılır.
  const ARM = {
    selfie: { shoulder: { x: 8, y: 8 }, hand: { x: 12, y: 7 } },
    'destansi-bakis': { shoulder: { x: 8, y: 8 }, hand: { x: 11, y: 9 } },
    'kilic-selami': { shoulder: { x: 8, y: 8 }, hand: { x: 11, y: 5 } },
    'son-savas': { shoulder: { x: 8, y: 8 }, hand: { x: 11, y: 6 } },
  };
  // Tuval üzerinde el noktası (sprite sol-üst x,y'ye göre).
  function handAt(id, x, y) {
    const M = MA();
    const a = M && typeof M.anchors === 'function' ? M.anchors('knight', { pose: ARM[id] }).handR : null;
    const p = a || ARM[id].hand;
    return { x: x + p.x, y: y + p.y };
  }
  // Tavuk headMount'u (tuval). Mascots yoksa aynı kuralın sabit değeri: kafa x=5 + 1, ibik üstü y=-1.
  function mountAt(who, x, y) {
    const M = MA();
    const a = M && typeof M.anchors === 'function' ? M.anchors(who, {}).headMount : null;
    const p = a || { x: 6, y: -1 };
    return { x: x + p.x, y: y + p.y };
  }
  // Şövalye sağ kolu (omuz-el zinciri) skin paletiyle. Mascots yoksa çizilmez (test ortamı).
  function armDraw(ctx, skin, x, y, id) {
    const M = MA();
    if (M && typeof M.drawPoseArm === 'function') M.drawPoseArm(ctx, skin, x, y, ARM[id]);
  }

  // Nota: sap + iki piksel kafa.
  function note(ctx, x, y, c) { rect(ctx, x + 1, y, 1, 4, c); rect(ctx, x, y + 3, 2, 2, c); }
  // Taç (üç uçlu): x, y = tabanın sol üst köşesi.
  function crown(ctx, x, y) {
    rect(ctx, x, y + 2, 6, 2, YEL);
    rect(ctx, x, y, 1, 2, YEL); rect(ctx, x + 2, y - 1, 1, 3, YEL); rect(ctx, x + 5, y, 1, 2, YEL);
    dot(ctx, x + 3, y + 2, '#c8433b');
  }
  // Yıldırım / parlama: noktalı zigzag çizgi.
  function bolt(ctx, pts, c) {
    for (let i = 0; i + 1 < pts.length; i++) line(ctx, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c);
  }
  // Ejderha siluet ızgarası: '#' gövde, 'e' göz, 'f' alev.
  const DRAGON = [
    '.......##.....',
    '......####....',
    '....#######...',
    '..#########..f',
    '.###########ff',
    '#####e#######f',
    '#############.',
    '.###########..',
    '..#########...',
    '...#######....',
    '..##....##....',
    '.##......##...',
    '##........##..',
  ];
  function dragon(ctx, x, y) {
    for (let r = 0; r < DRAGON.length; r++) {
      const row = DRAGON[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === '#') dot(ctx, x + c, y + r, '#2a0f12');
        else if (ch === 'e') dot(ctx, x + c, y + r, YEL);
        else if (ch === 'f') dot(ctx, x + c, y + r, '#ff8a1f');
      }
    }
  }

  // ---- Pozlar ----
  // Her poz: (ctx, s) — s: {k, c, t, bob, f} (f: 0/1 ayrıksı kare; t>0 değilse 0).
  const POSE_DRAW = {
    // Tavuk şövalyenin kafasında oturur.
    'tavuk-bindirme'(ctx, s) {
      shadow(ctx, 18, 14);
      knight(ctx, s.k, 20, 22, { legFrame: 0 });
      // Tavuk ayakları şövalyenin headMount satırında (miğfer üstü); x: ayak ortası = headMount.x.
      chicken(ctx, s.c, 21, 15, { legFrame: s.bob ? 1 : 0 });
      if (s.bob) { dot(ctx, 33, 9, YEL); dot(ctx, 19, 10, YEL); }
    },
    // Kol uzanmış, telefon; tavuk yanında. Flaş bir kare yanıp söner.
    'selfie'(ctx, s) {
      shadow(ctx, 4, 40);
      const kx = 6, ky = 22;
      knight(ctx, s.k, kx, ky, { legFrame: 0, armless: true });
      chicken(ctx, s.c, 30, 24, { legFrame: s.bob ? 1 : 0 });
      const hand = handAt('selfie', kx, ky);
      const ph = holdItem(ctx, 'telefon', hand);          // telefon el hücresinde (alt-orta tutuş)
      armDraw(ctx, s.k, kx, ky, 'selfie');                // kol omuzdan ele
      if (!s.t || Math.floor(s.t * 2) % 2 === 0) {        // flaş: telefonun hemen üstünde
        const fx = ph.x + 1, fy = ph.y - 3;
        dot(ctx, fx, fy, WHITE); dot(ctx, fx - 1, fy, YEL); dot(ctx, fx + 1, fy, YEL);
        dot(ctx, fx, fy - 1, YEL); dot(ctx, fx, fy + 1, YEL);
      }
    },
    // Tavuk yumurta bırakmış; şövalyenin üstünde '!'.
    'yumurta-saskinligi'(ctx, s) {
      shadow(ctx, 6, 36);
      knight(ctx, s.k, 8, 22, { legFrame: 0 });
      chicken(ctx, s.c, 24, 24, { legFrame: 0 });
      rect(ctx, 26, 35, 4, 4, EGG); rect(ctx, 26, 38, 4, 1, EGG_S);  // yumurta
      rect(ctx, 14, 12, 2, 5, RED); rect(ctx, 14, 18, 2, 2, RED);      // '!'
      rect(ctx, 11, 22, 1, 2, '#7fd3ff');                              // ter damlası
    },
    // İkisi de zıplıyor; etrafta notalar.
    'dans-ikilisi'(ctx, s) {
      const b = s.bob;
      shadow(ctx, 4, 40);
      knight(ctx, s.k, 6, 22 - b * 2, { legFrame: b ? 1 : 3 });
      chicken(ctx, s.c, 30, 24 - (1 - b) * 2, { legFrame: b ? 2 : 0 });
      note(ctx, 20, 8 - b, '#ff3b30');
      note(ctx, 26, 4 + b, YEL);
      note(ctx, 40, 10 - b, '#7fd3ff');
    },
    // Şövalye tavuğun arkasına saklanmış; tavuk kabarık (tüy çıkıntıları).
    'tavuk-kalkani'(ctx, s) {
      shadow(ctx, 2, 22);
      knight(ctx, s.k, 2, 22, { legFrame: 0 });
      const cx = 11, cy = 24;
      chicken(ctx, s.c, cx, cy, { legFrame: 0, headOffset: 1 });
      for (const [x, y] of [[10, 25], [10, 29], [19, 25], [19, 29], [13, 22], [16, 22], [15, 35], [11, 35]]) {
        dot(ctx, x, y, EGG);
      }
      dot(ctx, 21, 27, YEL);
    },
    // Kılıç yere dayalı, tavuk yanında kararlı; arkada rüzgârlı ışık.
    'destansi-bakis'(ctx, s) {
      rect(ctx, 40, 0, 3, GROUND, 'rgba(255,210,58,0.12)');
      rect(ctx, 50, 0, 2, GROUND, 'rgba(255,210,58,0.10)');
      shadow(ctx, 4, 40);
      const kx = 6, ky = 20;
      knight(ctx, s.k, kx, ky, { legFrame: 0, armless: true });
      holdItem(ctx, 'kilic-asagi', handAt('destansi-bakis', kx, ky)); // kılıç uçu GROUND-1'de, kabza elde
      armDraw(ctx, s.k, kx, ky, 'destansi-bakis');
      chicken(ctx, s.c, 28, 24, { legFrame: 0 });
      const d = s.bob;                                   // rüzgâr çizgileri
      rect(ctx, 34, 10 + d, 10, 1, '#c6c0b4');
      rect(ctx, 36, 14, 8, 1, '#c6c0b4');
      rect(ctx, 33, 18 - d, 6, 1, '#c6c0b4');
    },
    // Kılıç dik tutulmuş; tavuk başını eğip selam veriyor.
    'kilic-selami'(ctx, s) {
      shadow(ctx, 4, 34);
      const kx = 6, ky = 20;
      knight(ctx, s.k, kx, ky, { legFrame: 0, armless: true });
      holdItem(ctx, 'kilic-yukari', handAt('kilic-selami', kx, ky)); // dik kılıç, kabza elde
      armDraw(ctx, s.k, kx, ky, 'kilic-selami');
      dot(ctx, 15, 1, YEL); dot(ctx, 19, 1, YEL); dot(ctx, 17, 0, WHITE);  // selam kıvılcımı
      chicken(ctx, s.c, 27, 28, { legFrame: 0, headOffset: 1 }); // baş eğik: hafif öne kaymış kafa
    },
    // Arkada büyük ejderha silueti ve alev kızılı gökyüzü; ikisi cesurca bakıyor.
    'ejderha-golgesi'(ctx, s) {
      rect(ctx, 0, 0, W, 12, '#3a0d1a');
      rect(ctx, 0, 12, W, 12, '#6b1d1f');
      rect(ctx, 0, 24, W, 8, '#9a3a1a');
      rect(ctx, 0, 32, W, 8, '#c4601f');
      dragon(ctx, 36, 3);
      shadow(ctx, 2, 60);
      knight(ctx, s.k, 6, 22, { legFrame: 0 });
      chicken(ctx, s.c, 28, 28, { legFrame: 0 });
    },
    // Şövalye diz çökmüş (eğik duruş), tavuğun başında taç.
    'tavuk-krali'(ctx, s) {
      shadow(ctx, 8, 46);
      knight(ctx, s.k, 12, 22, { legFrame: 1, bob: 1 });
      chicken(ctx, s.c, 30, 28, { legFrame: 0 });
      mountOnHead(ctx, 'tac', mountAt('chicken', 30, 28)); // taç tavuğun headMount'unda (ibik üstü)
    },
    // Sırt sırta; kılıç yukarıda, yıldırım ve parlama.
    'son-savas'(ctx, s) {
      const flash = !s.t || Math.floor(s.t * 6) % 2 === 0;
      if (flash) {
        rect(ctx, 36, 0, 12, 24, 'rgba(255,255,200,0.12)');
        bolt(ctx, [[46, 0], [43, 5], [47, 8], [42, 14], [45, 17], [40, 24]], WHITE);
      }
      shadow(ctx, 4, 42);
      const kx = 8, ky = 22;
      knight(ctx, s.k, kx, ky, { legFrame: 0, armless: true });
      holdItem(ctx, 'kilic-yukari', handAt('son-savas', kx, ky)); // yukarı kılıç, kabza elde
      armDraw(ctx, s.k, kx, ky, 'son-savas');
      chicken(ctx, s.c, 30, 28, { legFrame: 0 });
      if (flash) { dot(ctx, 31, 0, WHITE); dot(ctx, 30, 1, YEL); dot(ctx, 32, 1, YEL); }
    },
  };
  const DEFAULT_POSE = 'destansi-bakis';

  // ---- Akıcı pozlar (yüksek grafik kalitesi) ----
  // Figürler figure-motion.js ile çizilir ve her karede hareket eder; koordinatlar yine 64x56 tuvale göredir.
  // s: {n (ölçek 2|3), k, c, t, hd, p (n katı çizen tuval)}. x, y: figürün sol-üst hücresi (klasik pozlarla aynı).
  const TAU = Math.PI * 2;
  const wave = (t, sec, phase) => Math.sin((t / sec) * TAU + (phase || 0));
  function figure(s, who, x, y, o) {
    const A = s.hd.SRC.ANCHOR[who], opt = Object.assign({ mode: 'idle' }, o);
    s.hd.draw(s.ctx, who, who === 'knight' ? s.k : s.c, Math.round((x + A.ax) * s.n), Math.round((y + A.bot + 1) * s.n),
      Object.assign(opt, { size: s.n === 2 ? 32 : 48, t: s.t + (opt.lag || 0), smooth: true, reduced: false, sword: !!opt.hold }));
  }
  const spark = (p, x, y, power) => {
    if (power <= 0.15) return;
    dot(p, x, y, WHITE);
    if (power > 0.45) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) dot(p, x + a, y + b, YEL);
  };
  // Rüzgâr çizgisi: soldan sağa akar, kenarlarda kaybolur.
  function gust(p, t, y, len, sec, phase) {
    const u = (t / sec + phase) % 1, x = 30 + u * 34;
    rect(p, x, y, Math.min(len, W - x), 1 / p.n, `rgba(198,192,180,${(0.7 * Math.sin(Math.PI * u)).toFixed(2)})`);
  }
  // Tacın pikselleri (tavuk kafasının üstü), figürün alt-orta noktasına göre.
  function crownPixels(n, A) {
    const out = [], ctx = { fillStyle: '', fillRect(x, y, w, h) {
      for (let j = 0; j < h * n; j++) for (let i = 0; i < w * n; i++) out.push({ x: x * n + i - Math.round(A.ax * n), y: y * n + j - (A.bot + 1) * n, c: this.fillStyle });
    } };
    ITEMS.tac.draw(ctx, 6 - ITEMS.tac.grip.x, -1 - ITEMS.tac.grip.y);
    return out;
  }
  const SMOOTH_DRAW = {
    'tavuk-bindirme'(s) {
      shadow(s.p, 18, 14);
      const hop = Math.max(0, wave(s.t, 1.6)) * 1.2;
      figure(s, 'knight', 20, 22, {});
      figure(s, 'chicken', 21, 14 - hop, { lag: 0.4 });
      spark(s.p, 34, 9, wave(s.t, 1.6)); spark(s.p, 18, 10, wave(s.t, 1.6, 2));
    },
    'selfie'(s) {
      shadow(s.p, 4, 40);
      const lift = 0.5 * wave(s.t, 3.2), hand = { x: 13, y: 6 + lift };
      rect(s.p, 6 + hand.x - 1, 22 + hand.y - 5, 3, 6, '#8a93a8');
      rect(s.p, 6 + hand.x - 1 + 1 / s.n, 22 + hand.y - 5 + 1 / s.n, 3 - 2 / s.n, 5, '#1a1a1f');
      rect(s.p, 6 + hand.x + 1 - 1 / s.n, 22 + hand.y - 4, 1, 3, '#7fd3ff');
      figure(s, 'knight', 6, 22, { hold: { ...hand, empty: true } });
      figure(s, 'chicken', 30, 31, { lag: 0.7 });
      const u = (s.t % 2.4) / 2.4;                         // flaş: patlar, söner
      spark(s.p, 6 + hand.x, 22 + hand.y - 8, 1 - u * 4);
      if (s.t && u < 0.1) rect(s.p, 0, 0, W, GROUND, `rgba(255,255,255,${(0.35 * (1 - u * 10)).toFixed(2)})`);
    },
    'yumurta-saskinligi'(s) {
      shadow(s.p, 6, 36);
      const u = (s.t % 1.8) / 1.8, jump = u < 0.3 ? Math.sin((u / 0.3) * Math.PI) * 3 : 0, tilt = u > 0.5 ? 0.4 * wave(s.t, 0.3) : 0;
      figure(s, 'knight', 8, 22 - jump, {});
      figure(s, 'chicken', 32, 30, { lag: 0.3 });
      rect(s.p, 27 + tilt, 34, 2, 1, EGG); rect(s.p, 26 + tilt, 35, 4, 3, EGG); rect(s.p, 26 + tilt, 38, 4, 1, EGG_S);
      const y = 11 - jump * 1.3;
      rect(s.p, 14, y, 2, 5, RED); rect(s.p, 14, y + 6, 2, 2, RED);
      rect(s.p, 20, 23 + u * 6, 1, 2, `rgba(127,211,255,${(1 - u).toFixed(2)})`);
    },
    'dans-ikilisi'(s) {
      shadow(s.p, 4, 40);
      figure(s, 'knight', 8 + 1.5 * wave(s.t, 1), 22 - 1.5 * Math.abs(wave(s.t, 1)), { mode: 'dance' });
      figure(s, 'chicken', 32 - 1.5 * wave(s.t, 1), 30 - 2 * Math.abs(wave(s.t, 1, 1.6)), { mode: 'dance' });
      [['#ff3b30', 18, 0], [YEL, 26, 0.33], ['#7fd3ff', 42, 0.66]].forEach(([c, x, ph]) => {
        const u = (s.t / 2.6 + ph + 0.3) % 1;              // notalar süzülerek yükselir
        note(s.p, x + 2 * wave(s.t, 1.3, ph * 6), 17 - u * 15, c);
      });
    },
    'tavuk-kalkani'(s) {
      shadow(s.p, 4, 26);
      const shake = s.t ? Math.round(wave(s.t, 0.16)) / s.n : 0;
      figure(s, 'knight', 5 + shake, 22, { crouch: 2 });
      figure(s, 'chicken', 14, 30, { lag: 0.5 });
      const puff = 0.6 + 0.6 * wave(s.t, 1.2);             // kabaran tüyler
      for (const [x, y, a, b] of [[12, 33, -1, 0], [12, 36, -1, 0.4], [23, 33, 1, 0], [23, 36, 1, 0.4], [15, 28, -0.6, -1], [21, 28, 0.6, -1]]) dot(s.p, x + a * puff, y + b * puff, EGG);
      spark(s.p, 27, 30, wave(s.t, 1.2));
    },
    'destansi-bakis'(s) {
      const glow = 0.02 * wave(s.t, 4);
      rect(s.p, 40 + wave(s.t, 9), 0, 3, GROUND, `rgba(255,210,58,${(0.12 + glow).toFixed(3)})`);
      rect(s.p, 50 - wave(s.t, 11), 0, 2, GROUND, `rgba(255,210,58,${(0.1 - glow).toFixed(3)})`);
      shadow(s.p, 4, 40);
      gust(s.p, s.t, 10, 10, 2.6, 0.2); gust(s.p, s.t, 14, 8, 2, 0.55); gust(s.p, s.t, 18, 6, 3.1, 0.75);
      figure(s, 'knight', 6, 22, { hold: { x: 12, y: 6, angle: Math.PI / 2 } });
      figure(s, 'chicken', 28, 30, { lag: 0.6 });
    },
    'kilic-selami'(s) {
      shadow(s.p, 4, 34);
      const sway = 0.07 * wave(s.t, 3), nod = Math.max(0, wave(s.t, 3)) * 0.8;
      figure(s, 'knight', 6, 22, { hold: { x: 11.5, y: 5.5, angle: -Math.PI / 2 + sway, bend: 0.5 * wave(s.t, 3, -0.8) } });
      figure(s, 'chicken', 27 + nod, 30, { lag: 0.2 });
      spark(s.p, 18 + sway * 12, 14, wave(s.t, 1.5)); spark(s.p, 25, 19, wave(s.t, 1.5, 2.4));
    },
    'ejderha-golgesi'(s) {
      rect(s.p, 0, 0, W, 12, '#3a0d1a'); rect(s.p, 0, 12, W, 12, '#6b1d1f');
      rect(s.p, 0, 24, W, 8, '#9a3a1a'); rect(s.p, 0, 32, W, 8, '#c4601f');
      dragon(s.p, 36 + 1.5 * wave(s.t, 5), 3 + 1.2 * wave(s.t, 2.6));
      for (let i = 0; i < 9; i++) {                        // yükselen kıvılcımlar
        const u = (s.t / 3 + i * 0.37) % 1;
        rect(s.p, (i * 23 + 7) % W + 2 * wave(s.t, 2, i), 38 - u * 34, 2 / s.n, 2 / s.n, `rgba(255,170,60,${(1 - u).toFixed(2)})`);
      }
      shadow(s.p, 2, 60);
      figure(s, 'knight', 6, 22, { hold: { x: 11, y: 8, angle: -0.6 + 0.05 * wave(s.t, 2.6) } });
      figure(s, 'chicken', 28, 30, { lag: 0.5 });
    },
    'tavuk-krali'(s) {
      shadow(s.p, 8, 46);
      figure(s, 'knight', 12, 22, { crouch: 2 + 0.4 * wave(s.t, 3.4) });
      figure(s, 'chicken', 32, 30, { hat: crownPixels(s.n, s.hd.SRC.ANCHOR.chicken) });
      spark(s.p, 43, 23, wave(s.t, 1.8)); spark(s.p, 32, 22, wave(s.t, 1.8, 2.6));
    },
    'son-savas'(s) {
      const u = (s.t % 2.2) / 2.2, flash = !s.t || u < 0.09 || (u > 0.14 && u < 0.2);
      if (flash) {
        rect(s.p, 36, 0, 12, 24, 'rgba(255,255,200,0.12)');
        bolt(s.p, [[46, 0], [43, 5], [47, 8], [42, 14], [45, 17], [40, 24]], WHITE);
      }
      shadow(s.p, 4, 42);
      figure(s, 'knight', 8, 22, { hold: { x: 11.5, y: 5, angle: -1.25 + 0.16 * wave(s.t, 1.7), bend: 0.8 * wave(s.t, 1.7, -0.9) } });
      figure(s, 'chicken', 30, 30, { lag: 0.8 });
      if (flash) spark(s.p, 24, 13, 1);
    },
  };
  // Tuval pikseline yuvarlayarak n kat büyük çizen küçük sarmal.
  const scaled = (ctx, n) => ({
    n,
    get fillStyle() { return ctx.fillStyle; },
    set fillStyle(v) { ctx.fillStyle = v; },
    fillRect(x, y, w, h) { const X = Math.round(x * n), Y = Math.round(y * n); ctx.fillRect(X, Y, Math.max(1, Math.round((x + w) * n) - X), Math.max(1, Math.round((y + h) * n) - Y)); },
  });
  // Akıcı çizim ölçeği: istenen kat (2 ya da 3); düşük kalitede ya da HD yokken 1 (klasik 16 px çizim).
  function detail(want) {
    return g.DCSpritesHD && g.DCFigure && (!g.DCGfx || g.DCGfx.isHigh()) ? want : 1;
  }

  // Kare çizimi. t: animasyon zamanı; t=0 ya da yok: sabit kare. n: detail() ölçeği (tuval W*n x H*n); 1 ya da yok: klasik.
  function drawPose(ctx, poseId, look, t, n) {
    if (!ctx) return;
    const fn = Object.prototype.hasOwnProperty.call(POSE_DRAW, poseId) ? POSE_DRAW[poseId] : POSE_DRAW[DEFAULT_POSE];
    const L = look && typeof look === 'object' ? look : {};
    const tt = Number.isFinite(t) && t > 0 ? t : 0;
    if (n > 1) {
      const draw = Object.prototype.hasOwnProperty.call(SMOOTH_DRAW, poseId) ? SMOOTH_DRAW[poseId] : SMOOTH_DRAW[DEFAULT_POSE];
      ctx.clearRect(0, 0, W * n, H * n);
      draw({ n, ctx, p: scaled(ctx, n), hd: g.DCSpritesHD, k: L.k || 'klasik', c: L.c || 'klasik', t: tt });
      return;
    }
    const bob = tt > 0 ? Math.floor(tt * 3) % 2 : 0;
    ctx.clearRect(0, 0, W, H);
    fn(ctx, { k: L.k || 'klasik', c: L.c || 'klasik', t: tt, bob });
  }

  // Geliştirici (uygulamada kullanılmaz): 10 pozu 5x2 ızgarada yan yana çizer; hücre 64x56*scale, tam sayı ölçek.
  function sheet(ctx, look, x, y, scale) {
    const s = Math.max(1, Math.floor(scale || 1));
    Object.keys(POSE_DRAW).forEach((id, i) => {
      ctx.save();
      ctx.translate(Math.round(x) + (i % 5) * W * s, Math.round(y) + Math.floor(i / 5) * H * s);
      ctx.scale(s, s);
      drawPose(ctx, id, look, 0);
      ctx.restore();
    });
  }
  // Geliştirici: tek pozda ankraj noktalarını işaretler (handR kırmızı, handL mavi, head yeşil, headMount sarı).
  function debugAnchors(ctx, poseId, look, x, y, scale) {
    const s = Math.max(1, Math.floor(scale || 1));
    const M = MA();
    REC = [];
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(s, s);
    drawPose(ctx, poseId, look, 0);
    const recs = REC;
    REC = null;
    if (M && typeof M.anchors === 'function') {
      for (const r of recs) {
        const opt = { frame: r.frame };
        if (r.armless && ARM[poseId]) opt.pose = ARM[poseId];
        if (r.headOffset) opt.headOffset = true;
        const a = M.anchors(r.who, opt);
        const marks = [[a.handR, '#ff3b30'], [a.handL, '#3a7bff'], [a.head, '#3fbf4f'], [a.headMount, YEL]];
        for (const [p, c] of marks) if (p) dot(ctx, r.x + p.x, r.y + p.y, c);
      }
    }
    ctx.restore();
  }

  const api = { W, H, GROUND, POSE_IDS: Object.keys(POSE_DRAW), drawPose, detail, ITEMS, ARM, placeItem, holdItem, mountOnHead, sheet, debugAnchors };
  if (isNode) module.exports = api;
  else g.DCProfileArt = api;
})(typeof window !== 'undefined' ? window : globalThis);
