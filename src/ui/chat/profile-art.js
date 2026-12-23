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

  const rect = (ctx, x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };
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

  // Kare çizimi. t: animasyon zamanı (yalnız bob/yanıp sönme); t=0 ya da yok: sabit kare.
  function drawPose(ctx, poseId, look, t) {
    if (!ctx) return;
    const fn = Object.prototype.hasOwnProperty.call(POSE_DRAW, poseId) ? POSE_DRAW[poseId] : POSE_DRAW[DEFAULT_POSE];
    const L = look && typeof look === 'object' ? look : {};
    const tt = Number.isFinite(t) && t > 0 ? t : 0;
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

  const api = { W, H, GROUND, POSE_IDS: Object.keys(POSE_DRAW), drawPose, ITEMS, ARM, placeItem, holdItem, mountOnHead, sheet, debugAnchors };
  if (isNode) module.exports = api;
  else g.DCProfileArt = api;
})(typeof window !== 'undefined' ? window : globalThis);
