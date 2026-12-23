'use strict';
// Yüksek detaylı piksel-art sprite'lar: şövalye ve tavuk, 48 px (konsol, N=3) ve 32 px (vitrin, N=2).
// TÜREV UPSCALE: sprite'lar elle çizilmez. Kaynak, mascots.js'teki 16 px sprite'ların birleşimidir
// (SRC: AYNEN kopya; test mascots.js metniyle eşleşmesini doğrular). Her kaynak piksel N×N bloğa bölünür.
// Blok içi sert 3 ton (ana / vurgu / gölge, sol-üst ışık): üst-sol kenar vurgu, alt-sağ kenar gölge.
// Küçük detaylar (perçin, kıvrım, tüy, kanat çizgisi, gaga) yalnız blok içinde kalır; silüet değişmez.
// Göz bloğu tek ve düz kalır (parıltı yok): tavukta gözün tek blok olması istenir.
// Dış kontur 1 hi-res px, OUT rengi. Kutu boyutu: kaynak genişlik×N + 2 px.
// Aksesuarlar (skins-acc.js) 16 px ızgarada, ORİJİNAL koordinatında kaynak ızgarasına konur.
// (x,y) = ALT-ORTA nokta. Saf kısım Node'da da çalışır (module.exports); tarayıcıda window.DCSpritesHD.
// Rastgelelik YOK: çıktı yalnız (who, size, frame, o, palet) girdisine bağlıdır.
// tone / DIGIT_KEY (eski rakam-S-K kuralı) geriye dönük API olarak kalır; yeni çizim kullanmaz.
(function (g) {
  'use strict';
  // Tema kostümü şekilleri (costume-themes.js). Yoksa yalnız palet değişir.
  const KT = typeof module !== 'undefined' && module.exports ? require('./costume-themes.js') : g.DCTemaKostum || null;
  // Şövalye skin ve eski kostüm şekilleri (skins-knight-shape.js). Yoksa klasik gövde + aksesuar çizilir.
  const KS = typeof module !== 'undefined' && module.exports ? require('./skins-knight-shape.js') : g.DCSkinSekil || null;

  // Akıcı hareket (figure-motion.js). Yoksa kare kare çizim sürer.
  const FM = typeof module !== 'undefined' && module.exports ? require('./figure-motion.js') : g.DCFigure || null;

  // ---- Renk yardımcıları: HSL üzerinden ± açıklık (golge = koyulaştır, vurgu = aydınlat) ----
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  function parseHex(hex) {
    const s = String(hex || '').trim().replace('#', '');
    const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
    if (full.length !== 6) return null;
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function toHex(r, gg, b) {
    const p = (v) => Math.round(clamp01(v / 255) * 255).toString(16).padStart(2, '0');
    return '#' + p(r) + p(gg) + p(b);
  }
  function rgbToHsl(r0, g0, b0) {
    const r = r0 / 255, gg = g0 / 255, b = b0 / 255;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    const l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = (gg - b) / d + (gg < b ? 6 : 0);
      else if (mx === gg) h = (b - r) / d + 2;
      else h = (r - gg) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function hslToRgb(h, s, l) {
    if (s === 0) return [l * 255, l * 255, l * 255];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const f = (t0) => {
      let t = t0;
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
  }
  // Parlaklığı amt kadar değiştirir (HSL L). Geçersiz renk olduğu gibi döner.
  function shiftL(hex, amt) {
    const c = parseHex(hex);
    if (!c) return hex;
    const hsl = rgbToHsl(c[0], c[1], c[2]);
    const rgb = hslToRgb(hsl[0], hsl[1], clamp01(hsl[2] + amt));
    return toHex(rgb[0], rgb[1], rgb[2]);
  }
  function shade(hex, amt) { return shiftL(hex, -(amt == null ? 0.14 : amt)); }
  // Sıcak (kor/mum ışığı) kayması: yalnız açık tonlara (L > 0.5) orantılı kırmızı-sarı ekler, mavi azaltır.
  function warmHex(hex, k) {
    const c = parseHex(hex);
    if (!c || !k) return hex;
    const hsl = rgbToHsl(c[0], c[1], c[2]);
    if (hsl[2] <= 0.5) return hex;
    const d = Math.round(k * (hsl[2] - 0.5) * 2);
    return toHex(c[0] + d, c[1] + Math.round(d / 2), c[2] - d);
  }
  function light(hex, amt, warm) {
    const c = shiftL(hex, amt == null ? 0.14 : amt);
    return warm ? warmHex(c, warm) : c;
  }

  // ---- Ton çözümü: sprite karakteri -> renk ----
  const BLADE = '#e1e6f0';
  const OUT = '#14101a';          // 1 px dış kontur
  const DIGIT_KEY = { 1: 'H', 2: 'L', 3: 'T', 4: 'G', 5: 'P', 6: 'W', 7: 'R', 8: 'Y', 9: 'V', 0: 'F' };
  function toneRaw(ch, pal) {
    if (!ch || ch === '.') return null;
    if (ch >= '0' && ch <= '9') {
      const base = pal[DIGIT_KEY[ch]];
      return base ? light(base) : null;
    }
    if (ch === 'S') return pal.S || BLADE;
    const up = ch.toUpperCase();
    if (ch === up) return pal[ch] || null;            // ana ton (büyük harf)
    if (pal[ch]) return pal[ch];                      // açık küçük harf anahtarı (h, p, l, w)
    const base = pal[up];                             // yoksa ana tonun gölgesi
    return base ? shade(base) : null;
  }
  // warm > 0: çözülmüş tona sıcak kayma (ultima temasında kor/mum ışığı). Varsayılan: kayma yok.
  function tone(ch, pal, warm) {
    const c = toneRaw(ch, pal);
    return c && warm ? warmHex(c, warm) : c;
  }

  // ---- Varsayılan paletler (Mascots yokken, ör. Node testleri) ----
  const KN_BASE = {
    H: '#bec3cd', h: '#787d8a', V: '#19161e', P: '#cd322d', p: '#961e1e',
    T: '#3c5caf', G: '#d6a046', L: '#afb4c0', l: '#696e7a', F: '#463a32',
    W: '#f2eee4', w: '#c6c0b4', R: '#dc2d28', Y: '#f2a528', E: '#141216',
  };
  const KN_XMAS = Object.assign({}, KN_BASE, { T: '#2f4a42', G: '#d8a84a' });
  const KN_DOOM = {
    H: '#3f7a3a', h: '#24491f', V: '#ffb000', P: '#2b1c14', p: '#2b1c14', T: '#24491f', G: '#8a6a2a',
    L: '#3f7a3a', l: '#24491f', F: '#2b1c14', W: '#f2eee4', w: '#c6c0b4', R: '#d6a046', Y: '#f2a528', E: '#141216',
  };
  const CH_BASE = { R: '#dc2d28', W: '#f2eee4', w: '#c6c0b4', E: '#141216', Y: '#f2a528' };
  const CH_DOOM = { K: '#1a1416', R: '#7a0d0d', E: '#ff2a2a', Y: '#f2a528', W: '#f2eee4', w: '#c6c0b4' };
  const DEF_ACC = { a: '#ffd23a', b: '#c8433b', c: '#f2eee4', d: '#2b2b30' };
  // Ultima Diyarı tema uyarlaması (özgün palet: parşömen, altın, zümrüt, bordo).
  // Yalnız aşağıdaki anahtarlar ezilir (tabard, tüy, altın detay); diğer skin anahtarları korunur.
  const ULT = { gold: '#d6a646', gold2: '#f0d080', emerald: '#2f8f5b', emeraldDark: '#1f6b41', bordo: '#7a1f2b' };
  const ULT_WARM = 6; // kor/mum ışığı kayma şiddeti (yalnız açık tonlar)
  function ultimaPal(who, pal) {
    const o = Object.assign({}, pal);
    if (who === 'chicken') { o.O = ULT.gold; return o; }
    o.T = ULT.emerald; o.P = ULT.emerald; o.p = ULT.emeraldDark;
    o.G = ULT.gold; o.B = ULT.bordo; o.O = ULT.gold2;
    return o;
  }
  // Yeni tema kostümleri (Orta Dünya, Miami, Ghetto): yalnız tema anahtarları ezilir; skin korunur.
  // warm: kor/mum benzeri sıcak kayma şiddeti (0 = yok). Miami neon: sıcak kayma yok.
  const TEMA_KOSTUM = {
    ultima: { warm: ULT_WARM },
    ortadunya: {
      warm: 3,
      knight: { T: '#2f6b45', P: '#3f8a52', p: '#245236', G: '#e0b460', B: '#c9b27a', O: '#e8dcb8' },
      chicken: { R: '#8a6a3a', O: '#d6a646', Y: '#d6a646' },
    },
    miami: {
      warm: 0,
      knight: { V: '#ff4fd8', T: '#ff4fd8', P: '#2bf0ff', p: '#16a9b8', G: '#ffb8ec', B: '#2bf0ff', O: '#ffd23f' },
      chicken: { R: '#ff4fd8', O: '#2bf0ff', Y: '#2bf0ff' },
    },
    ghetto: {
      warm: 4,
      knight: { T: '#2a2d36', P: '#1b1d24', p: '#101216', G: '#f08a38', B: '#f08a38', O: '#f08a38' },
      chicken: { R: '#3a3f4a', O: '#f08a38', Y: '#f08a38' },
    },
    despot: {
      warm: 0,
      knight: { V: '#1b2038', T: '#e8607a', P: '#5cb068', p: '#35835a', G: '#e8607a', B: '#4a63ac', O: '#ffb870' },
      chicken: { R: '#35835a', O: '#ffb870', Y: '#ffb870' },
    },
  };
  const isTema = (c) => !!c && Object.prototype.hasOwnProperty.call(TEMA_KOSTUM, c);
  const warmOf = (c) => (isTema(c) ? TEMA_KOSTUM[c].warm : 0);
  // Tema kostümü paleti: ultima eski ultimaPal ile aynı; diğerleri TEMA_KOSTUM tablosundan. Bilinmeyen: pal aynen.
  function costumePal(costume, who, pal) {
    if (!isTema(costume)) return pal;
    if (costume === 'ultima') return ultimaPal(who, pal);
    const keys = TEMA_KOSTUM[costume][who === 'chicken' ? 'chicken' : 'knight'];
    return Object.assign({}, pal, keys);
  }

  // ---- Kaynak veri: mascots.js'teki 16 px sprite'ların AYNEN kopyası (drift testi mascots.js metnine bakar) ----
  // Şövalye: KN_TOP (0,0) + KN_LEGS[kare] (0,12). Tavuk: CH_BODY (0,3), CH_HEAD (5+hb,0), CH_LEGS[kare] (2,7).
  const KN_TOP = [
    '..PP.......',
    '.PPpP......',
    '...HHHH....',
    '..HHHHHH...',
    '..HHhVVV...',
    '..HHHHHH...',
    '...hhhh....',
    '..GHHHHG...',
    '.HTTTTTTH..',
    '.HTTGTTTH..',
    '.HTTTTTTH..',
    '..FGGGGF...',
  ];
  const KN_LEGS = [
    ['..LLLl.....', '.ll...LL...', 'll.....LL..', 'l.......L..', 'F.......FF.'],
    ['...LlLLL...', '...l...LLF.', '...l.......', '...l.......', '...FF......'],
    ['..lLLL.....', '.LL...ll...', 'LL.....ll..', 'L.......l..', 'F.......FF.'],
    ['...lLlll...', '...L...llF.', '...L.......', '...L.......', '...FF......'],
  ];
  const CH_HEAD = ['.R.', 'WWWR', 'WEWY', '.WWR'];
  const CH_BODY = ['W.....W.', 'WW.WWWWW', '.WWwwwWW', '..WWWWW.'];
  const CH_LEGS = [['Y..Y', 'YY.YY'], ['.YY.', '.YYY.'], ['Y..Y', 'YY.YY'], ['.YY.', 'YYY..']];
  const CH_CYBER = ['.K.', 'KKKK', 'KEKY', '.KK.']; // doom tavuk başı (mascots CYBER_HEAD)
  const HEAD_BOB = [2, 1, 0, 1];
  // Kılıç modunda sağ kol (H, sütun 8, satır 8-10) gövdeden çıkarılır; kolu armCells çizer (mascots ile aynı).
  const KN_TOP_NOARM = KN_TOP.map((row, i) => (i >= 8 && i <= 10 ? row.slice(0, 8) + '.' + row.slice(9) : row));
  // Ankraj: ax = gövde merkezi (sürekli sütun koordinatı), bot = ayağın son satırı (kaynak ızgarası).
  const ANCHOR = { knight: { ax: 5.5, bot: 16 }, chicken: { ax: 4, bot: 8 } };
  const SRC = { KN_TOP, KN_LEGS, CH_HEAD, CH_BODY, CH_LEGS, CH_CYBER, HEAD_BOB, ANCHOR };

  // ---- Kaynak ızgarası: her kare {c, r, ch, col, part, det}. part: leg | up | acc | ovl ----
  const cellKey = (c, r) => c + ',' + r;
  // rows'u (x0,y0) konumuna yazar; sonra yazılan kare öncekini ezer (katman sırası = çizim sırası).
  function stamp(cells, rows, x0, y0, part, colOf, detOf) {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === '.' || ch === ' ') continue;
        const col = colOf(ch);
        if (!col) continue;
        cells.set(cellKey(x0 + c, y0 + r), { c: x0 + c, r: y0 + r, ch, col, part, det: detOf ? detOf(ch, c, r) : null });
      }
    }
  }
  // Detay işaretleri (yerel koordinat). Tek adım: yalnız blok içinde, silüet değişmez.
  function detKnight(ch, c, r) {
    if (ch === 'H' && r === 3 && (c === 3 || c === 6)) return 'perc';  // miğfer perçinleri
    if (ch === 'V' && r === 4 && c === 6) return 'yarik';              // vizör ince açık yarık
    if (ch === 'T' && c === 6) return 'kivrim';                        // tabard kumaş kıvrımı
    if (ch === 'G' && r === 9 && c === 4) return 'tokali';             // kemer tokası parıltısı
    if (ch === 'P' && (c + r) % 2 === 1) return 'tuy';                 // tüy dokusu
    return null;
  }
  function detHead(ch, c, r) {
    if (ch === 'R' && r === 0 && c === 1) return 'ibik';               // ibik vurgusu
    if (ch === 'Y' && r === 2 && c === 3) return 'gaga';               // gaga koyu çizgi
    return null;
  }
  function detBody(ch, c, r) { return ch === 'W' && (r === 1 || r === 2) && c % 3 === 0 ? 'kanat' : null; }
  function detLeg(ch, c, r) { return ch === 'Y' && r === 0 ? 'eklem' : null; }
  // Doğrudan renkli hücreler ([c, r, renk]): palete bağlı olmayan yılbaşı ögeleri için.
  function putCells(cells, list, part) {
    for (const [c, r, col] of list) cells.set(cellKey(c, r), { c, r, ch: '#', col, part, det: null });
  }
  // Çizilecek şövalye şekli ({bas, govde}) ya da null (klasik gövde; Orta Dünya, Ghetto, Miami).
  const sekilOf = (o) => (KS ? KS.coz(o.sekil, o.costume) : null);

  // Kaynak ızgarası (mascots.js çizim sırası). o: {costume, headless, flip}; fr: 0..3; bob: tavuk kafa kayması.
  // o.sekil: skin kimliği (skins-knight-shape.js); doom/xmas/ultima kostümünün şekli kimliksiz de çizilir.
  // Dönüş: Map("c,r" -> kare). Acc: skins-acc.js kaydı ({ox, oy, rows, back, pal}) ya da null.
  function sourceCells(who, fr, o, pal, acc, bob) {
    const cells = new Map();
    for (const layer of sourceLayers(who, fr, o, pal, acc, bob)) for (const [key, cell] of layer.cells) cells.set(key, cell);
    if (!o.flip) return cells;
    // Gövde merkezi etrafında ayna: sütun c -> M - c (M = 2*ax - 1).
    const M = Math.round(2 * ANCHOR[who].ax) - 1;
    const f = new Map();
    for (const cell of cells.values()) { cell.c = M - cell.c; f.set(cellKey(cell.c, cell.r), cell); }
    return f;
  }
  // Aynı ızgara, çizim sırasına göre katmanlar hâlinde: [{name: cloth|rigid|legs|body|head|arm, front, cells, flicker?}].
  // front: bacakların önünde. Hareketli çizim (figure-motion.js) her katmanı ayrı oynatır.
  function sourceLayers(who, fr, o, pal, acc, bob) {
    const layers = [];
    let cells;
    const layer = (name) => {
      const last = layers[layers.length - 1];
      if (!last || last.name !== name) layers.push({ name, front: layers.some((l) => l.name === 'legs') && name !== 'legs', cells: new Map() });
      cells = layers[layers.length - 1].cells;
    };
    const bodyCol = (ch) => pal[ch] || null;
    const accCol = (ch) => (acc && acc.pal ? acc.pal[ch] || null : null);
    const accAt = (hx, hy) => { if (acc) stamp(cells, acc.rows, hx + acc.ox, hy + acc.oy, 'acc', accCol, null); };
    const kos = KT ? KT.al(o.costume, who) : null; // şekilli tema kostümü (Orta Dünya, Ghetto, Miami)
    const giy = (z, x0, y0) => {
      if (kos) for (const p of KT.katman(o.costume, who, z, fr)) stamp(cells, p.rows, x0 + p.ox, y0 + p.oy, z === 'arka' || z === 'bacak' ? 'leg' : 'up', (ch) => p.pal[ch] || null, null);
    };
    const ult = isTema(o.costume); // tema kostümleri: altın yaka/parıltı ve tabard kenarı (yalnız anahtar renkleri değişir)
    if (who === 'chicken') {
      const hb = bob ? HEAD_BOB[fr] : 0;
      const hx = 5 + hb, hy = 0;
      layer('cloth');
      giy('arka', 0, 0);
      layer('legs');
      stamp(cells, CH_LEGS[fr], 2, 7, 'leg', bodyCol, detLeg);
      giy('bacak', 0, 0);
      layer('body');
      if (acc && acc.back) accAt(hx, hy);
      stamp(cells, CH_BODY, 0, 3, 'up', bodyCol, detBody);
      if (hb > 1) stamp(cells, ['W'], hx, 3, 'up', bodyCol, null); // boyun: kafa öndeyken kalan delik ikinci göz gibi görünürdü
      layer('head');
      if (o.costume === 'doom') stamp(cells, CH_CYBER, hx, hy, 'up', bodyCol, null);
      else if (o.costume === 'xmas') {
        // Yılbaşı: mascots xmas kafası = CH_HEAD.slice(1) (cy+1) + kırmızı şapka (ayrı renkler, palete girmez).
        stamp(cells, CH_HEAD.slice(1), hx, hy + 1, 'up', bodyCol, (ch, c, r) => detHead(ch, c, r + 1));
        putCells(cells, [[hx, 0, '#c8433b'], [hx + 1, 0, '#c8433b'], [hx + 1, -1, '#c8433b'], [hx + 2, -1, '#f2eee4']], 'up');
      } else stamp(cells, CH_HEAD, hx, hy, 'up', bodyCol, detHead);
      if (ult && !kos) {
        stamp(cells, ['O'], hx + 1, -1, 'ovl', bodyCol, null); // ibik üstü altın parıltı
        layer('chest');
        stamp(cells, ['OO'], 5, 4, 'ovl', bodyCol, null);      // altın yaka
      }
      layer('chest');
      giy('on', 0, 0);
      layer('head');
      if (acc && !acc.back) accAt(hx, hy);
      giy('bas', hx, hy);
    } else if (sekilOf(o)) {
      const s = sekilOf(o);
      for (const k of KS.katmanlar(s, fr, pal, { kolsuz: !!o.armPose, t: o.t, reduced: o.reduced })) {
        layer(k.ad);
        if (k.titrek) layers[layers.length - 1].flicker = true;
        for (const h of k.hucreler) cells.set(cellKey(h.x, h.y), { c: h.x, r: h.y, ch: h.ch, col: h.c, mal: h.m, part: h.part, det: null });
      }
      if (o.armPose && !o.noArm) {
        layer('arm');
        for (const a of KS.tutus(s, o.armPose, pal)) {
          cells.set(cellKey(a.x, a.y), { c: a.x, r: a.y, ch: a.el ? 'G' : 'H', col: a.c, mal: a.el ? 'el' : 'kol', part: 'arm', det: null });
        }
      }
    } else {
      layer('cloth');
      giy('arka', 0, 0);
      layer('legs');
      stamp(cells, KN_LEGS[fr], 0, 12, 'leg', bodyCol, null);
      giy('bacak', 0, 0);
      layer('back');
      if (acc && acc.back) accAt(0, 0);
      layer('body');
      // Başsız: mascots.js ile aynı (tüy satırları 0..1 atılır).
      const top0 = o.armPose ? KN_TOP_NOARM : KN_TOP; // kılıç modu: sağ kol kaldırılır (kolu aşağıda armCells koyar)
      const top = o.headless || (kos && kos.tuysuz) ? top0.map((row, i) => (i < 2 ? '' : row)) : top0;
      stamp(cells, top.map((row, i) => (i < 7 ? '' : row)), 0, 0, 'up', bodyCol, detKnight);
      layer('head');
      stamp(cells, top.slice(0, 7), 0, 0, 'up', bodyCol, detKnight);
      layer('chest');
      giy('on', 0, 0);
      layer('head');
      if (acc && !acc.back) accAt(0, 0);
      giy('bas', 0, 0);
      // Kol ve el (yalnız kılıç modu): gövdeden sonra, palet anahtarıyla (H, h, G).
      if (o.armPose && !o.noArm) {
        layer('arm');
        const geride = kos && o.armPose.ang < -Math.PI / 2 ? KT.basHucre(o.costume, KN_TOP, fr) : null; // el de başın arkasında
        armCells(o.armPose).forEach((a, i) => {
          if (geride && geride.has(cellKey(a.x, a.y))) return;
          const col = i === 0 && kos && kos.kol ? kos.kol : pal[a.ch]; // omuz: kostümün kol ağzı
          if (col) cells.set(cellKey(a.x, a.y), { c: a.x, r: a.y, ch: a.ch, col, part: 'arm', det: null });
        });
      }
    }
    return layers;
  }

  // ---- Palet ve aksesuar çözümü ----
  function skinRec(opt) { return opt && opt.skin ? opt.skin : null; }
  // Temel palet: costume 'doom' ve 'xmas' skin paletini EZMEZ (mascots.js ile aynı kural).
  // costume 'ultima': skin korunur, yalnız ULT anahtarları (tabard, tüy, altın) uyarlanır.
  function basePal(who, sk, costume) {
    if (who === 'knight') {
      if (costume === 'doom') return Object.assign({}, KN_DOOM);
      if (costume === 'xmas') return Object.assign({}, KN_XMAS);
      if (isTema(costume)) return costumePal(costume, 'knight', mergeSkin(Object.assign({}, KN_BASE), sk));
      return mergeSkin(Object.assign({}, KN_BASE), sk);
    }
    if (costume === 'doom') return Object.assign({}, CH_DOOM);
    if (costume === 'xmas') return Object.assign({}, CH_BASE);
    if (isTema(costume)) return costumePal(costume, 'chicken', mergeSkin(Object.assign({}, CH_BASE), sk));
    return mergeSkin(Object.assign({}, CH_BASE), sk);
  }
  function mergeSkin(pal, sk) {
    if (sk && sk.pal) {
      for (const k of Object.keys(sk.pal)) {
        if (k.length === 1 && typeof sk.pal[k] === 'string') pal[k] = sk.pal[k];
      }
    }
    return pal;
  }
  // Aksesuar (16 px veri): {ox, oy, rows, back, pal}. Skin yok ya da doom/xmas costume'u varsa null (ultima'da skin aksesuarı korunur;
  // şekilli tema kostümünde yalnız kostümün boş bıraktığı yerdeki aksesuar kalır, bkz. costume-themes.js accKalir).
  function accBySkin(who, sk, costume) {
    if (!sk || !sk.acc || (costume && !isTema(costume))) return null;
    if (KT && !KT.accKalir(costume, sk.acc)) return null;
    const t = g.DCSkinAcc && g.DCSkinAcc.ACC;
    const e = t && Object.prototype.hasOwnProperty.call(t, sk.acc) ? t[sk.acc] : null;
    const s = e && e[who];
    if (!s || !Array.isArray(s.rows)) return null;
    return { ox: s.ox | 0, oy: s.oy | 0, rows: s.rows, back: !!e.back, pal: sk.accPal || DEF_ACC };
  }
  // Mascots._hd varsa (tarayıcı) palet ve aksesuarı oradan alınır; yoksa skin kaydından.
  function resolve(who, opt, skinId) {
    const R = g.Mascots && g.Mascots._hd;
    if (R && !opt.skin) {
      return { pal: R.palFor(who, skinId, opt.costume || null), acc: R.accFor(who, skinId, opt.costume || null), sekil: R.sekilFor(who, skinId) };
    }
    const sk = skinRec(opt);
    return { pal: basePal(who, sk, opt.costume || null), acc: accBySkin(who, sk, opt.costume || null), sekil: who === 'knight' ? (sk && sk.id) || 'klasik' : null };
  }

  // ---- Detay tonu (blok içi, tek adım): null dönerse kenar kuralı geçerli ----
  function detTone(det, base, i, j, n) {
    const m = n >> 1;
    switch (det) {
      case 'perc': return i === m && j === m ? light(base, 0.22) : null;
      case 'yarik': return i === m && j === m ? light(base, 0.35) : null;
      case 'kivrim': return j === m ? shade(base, 0.12) : null;
      case 'tokali': return i === 0 && j === 0 ? light(base, 0.3) : null;
      case 'tuy': return i === m && j === m ? shade(base, 0.12) : null;
      case 'ibik': return i === 0 && j === 0 ? light(base, 0.3) : null;
      case 'gaga': return i === m ? shade(base, 0.14) : null;
      case 'kanat': return i === m ? shade(base, 0.1) : null;
      case 'eklem': return i === m && j === 0 ? shade(base, 0.12) : null;
      default: return null;
    }
  }

  // Dış kontur: dolu bir hücrenin 4-komşusu olan boş hücreler (1 hi-res px, renk verilmezse OUT).
  const NB4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function outlineOf(list, renk) {
    const occ = new Set(list.map((p) => p.x + ',' + p.y));
    const seen = new Set();
    const out = [];
    for (const p of list) {
      for (const d of NB4) {
        const x = p.x + d[0], y = p.y + d[1];
        const k = x + ',' + y;
        if (occ.has(k) || seen.has(k)) continue;
        seen.add(k);
        out.push({ x, y, c: renk || OUT });
      }
    }
    return out;
  }

  // ---- Kılıç: mascots.js drawSword ile AYNI açı/uzunluk/zaman kuralı. Kaynak ızgarasında 1 px çizgi gibi
  // hesaplanır (Math.round, orijinalle aynı), her kaynak hücre N×N bloğa büyür. Blade 2 ton, kabza/siper düz.
  const SW = { blade: '#e1e6f0', bladeHi: '#f4f7fc', grip: '#6e4628', guard: '#d6a046' };
  const lerpN = (a, b, u) => a + (b - a) * u;
  function swordGeom(mode, t) {
    if (mode === 'run') {
      const p = (t % 0.62) / 0.62;
      if (p < 0.33) return { ang: lerpN(-2.1, 0.17, p / 0.33), len: 9 };
      if (p < 0.66) return { ang: 0.05, len: 9 + Math.round(((p - 0.33) / 0.33) * 2) };
      return { ang: lerpN(0.35, -1.75, (p - 0.66) / 0.34), len: 9 };
    }
    if (mode === 'dance') return { ang: -1.1 + Math.sin(t * 6) * 0.4, len: 8 };
    return { ang: 0.17, len: 8 }; // idle (ve azaltılmış hareket)
  }
  // Kol + el pozu (mascots swordPose ile AYNI). Omuz (8,8) vuruşta 1 px gövdeye doğru; el omuzdan
  // kılıç yönünde 2 px (vuruşta 3 px). arm: omuzdan ele 8-bitişik zincir (son nokta el).
  const ARM_SHOULDER = { x: 8, y: 8 };
  function swordPhase(mode, t) {
    if (mode === 'run') {
      const p = (t % 0.62) / 0.62;
      return p < 0.33 ? 'hazirlik' : p < 0.66 ? 'vurus' : 'toparlanma';
    }
    return mode === 'dance' ? 'dance' : 'idle';
  }
  // Bresenham çizgisi (iki uç dahil); ardışık noktalar 8-komşudur.
  function linePx(x0, y0, x1, y1) {
    const out = [];
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy, x = x0, y = y0;
    for (;;) {
      out.push({ x, y });
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
    return out;
  }
  function swordPose(mode, t, reduced) {
    const m = reduced ? 'idle' : mode;
    const gm = swordGeom(m, t);
    const phase = swordPhase(m, t);
    const strike = phase === 'vurus';
    const shoulder = { x: ARM_SHOULDER.x - (strike ? 1 : 0), y: ARM_SHOULDER.y };
    const reach = strike ? 3 : 2;
    const hand = {
      x: shoulder.x + Math.round(Math.cos(gm.ang) * reach),
      y: shoulder.y + Math.round(Math.sin(gm.ang) * reach),
    };
    return { ang: gm.ang, len: gm.len, phase, shoulder, hand, arm: linePx(shoulder.x, shoulder.y, hand.x, hand.y) };
  }
  // Kol hücreleri (kaynak ızgarası): yukarı kalkan kısım 'h', el 'G', geri kalan 'H' (renkler palet anahtarı).
  function armCells(pose) {
    const last = pose.arm.length - 1;
    return pose.arm.map((c, i) => ({ x: c.x, y: c.y, ch: i === last ? 'G' : c.y < pose.shoulder.y ? 'h' : 'H' }));
  }

  // Kaynak hücreleri, el hücresine göre ofset (x,y) + tür. Sıra: bıçak, kabza, siper (sonra gelen üstüne yazar).
  function swordSource(mode, t) { return swordCells(swordGeom(mode, t)); }
  function swordCells(gm) {
    const cs = Math.cos(gm.ang), sn = Math.sin(gm.ang);
    const out = [];
    for (let i = 1; i <= gm.len; i++) out.push({ x: Math.round(cs * i), y: Math.round(sn * i), kind: 'blade' });
    out.push({ x: Math.round(-cs), y: Math.round(-sn), kind: 'grip' });
    out.push({ x: Math.round(-sn), y: Math.round(cs), kind: 'guard' });
    out.push({ x: Math.round(sn), y: Math.round(-cs), kind: 'guard' });
    return out;
  }
  // ---- Eşya esnekliği: çok hafif, balonumsu. Yalnız HD çizimde; şekil elde sabit, uca doğru artar. ----
  // esneklik(mode, t) -> {bukum (-1,8..1,8, uç geride kalır; duruşta en çok 0,3), uzama (boy oranı; en ters yönde şişer/incelir)}.
  // t'nin saf fonksiyonu; koşu döngüsünde faz sınırlarında ve döngü başında süreklidir.
  const ESNEK_UC = 3; // bukum 1 iken uç bu kadar HD piksel (48 px boyda; 1 kaynak hücre) kayar
  const SAVUR = 1.8;  // ileri savururken geriye bükülme (vuruş aynı değerden sönmeye başlar)
  function esneklik(mode, t) {
    if (mode === 'run') {
      const p = (t % 0.62) / 0.62;
      if (p < 0.33) { const u = p / 0.33; return { bukum: -SAVUR * Math.sin(u * Math.PI / 2), uzama: 0.06 * Math.sin(u * Math.PI) }; }
      if (p < 0.66) {
        const u = (p - 0.33) / 0.33; // vuruş: geride kalan uç sönerek titrer
        return { bukum: -SAVUR * Math.cos(u * Math.PI * 2.5) * Math.exp(-1.9 * u), uzama: 0.09 * Math.sin(u * Math.PI * 3) * Math.exp(-1.2 * u) };
      }
      const u = (p - 0.66) / 0.34;
      return { bukum: Math.sin(u * Math.PI) * 1.1, uzama: 0.05 * Math.sin(u * Math.PI) };
    }
    if (mode === 'dance') return { bukum: -Math.cos(t * 6 - 0.5), uzama: 0.06 * Math.sin(t * 12) };
    return { bukum: 0.3 * Math.sin(t * 2.4), uzama: 0.03 * Math.sin(t * 2.4) };
  }
  // Eşya piksellerini (konturdan önce) büker ve şişirir: her hedef piksel ters dönüşümle kaynağından okunur (delik kalmaz).
  function esnet(body, n, hx, hy, ang, es) {
    if (!es || (!es.bukum && !es.uzama)) return body;
    const kaynak = new Map(body.map((p) => [p.x + ',' + p.y, p.c]));
    const cs = Math.cos(ang), sn = Math.sin(ang), mx = hx + (n - 1) / 2, my = hy + (n - 1) / 2, L = 11 * n;
    const xs = body.map((p) => p.x), ys = body.map((p) => p.y), out = [];
    const B = es.bukum * ESNEK_UC * n / 3, boy = 1 + es.uzama, en = 1 - es.uzama * 1.4;
    for (let y = Math.min(...ys) - 8; y <= Math.max(...ys) + 8; y++) for (let x = Math.min(...xs) - 8; x <= Math.max(...xs) + 8; x++) {
      const dx = x - mx, dy = y - my, a1 = dx * cs + dy * sn, b1 = dy * cs - dx * sn;
      const a = a1 > 0 ? a1 / boy : a1, u = Math.max(0, a) / L;
      const b = (b1 - B * u * u) / (a > 0 ? en : 1);
      const c = kaynak.get(Math.round(mx + a * cs - b * sn) + ',' + Math.round(my + a * sn + b * cs));
      if (c) out.push({ x, y, c });
    }
    return out;
  }
  // Kılıç çizim listesi (kontur dahil). hx,hy: el hücresinin HD blok sol-üst noktası (ALT-ORTA'ya göre).
  // costume: şekilli tema kostümünün eldeki eşyası (costume-themes.js silah); yoksa klasik kılıç.
  // s, pal: şekilli skinin kendi eşyası (skins-knight-shape.js silah).
  // es: esneklik() sonucu (isteğe bağlı; yoksa eşya katıdır).
  function swordPx(size, mode, t, hx, hy, costume, s, pal, es) {
    const n = size === 32 ? 2 : 3;
    const blocks = new Map();
    if (s) return sekilSilahPx(n, KS.silah(s, swordGeom(mode, t), pal), hx, hy, KS.kontur(s, pal), (b) => esnet(b, n, hx, hy, swordGeom(mode, t).ang, es));
    const src = swordSource(mode, t);
    const ozel = KT ? KT.silah(costume, src) : null;
    for (const s of ozel || src) {
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x = hx + s.x * n + j, y = hy + s.y * n + i;
        const c = ozel ? (i === 0 ? s.hi : s.c) : s.kind === 'blade' ? (i === 0 ? SW.bladeHi : SW.blade) : s.kind === 'grip' ? SW.grip : SW.guard;
        blocks.set(x + ',' + y, { x, y, c });
      }
    }
    const body = esnet(Array.from(blocks.values()), n, hx, hy, swordGeom(mode, t).ang, es);
    return outlineOf(body).concat(body);
  }
  // Şekilli eşya: üstü boş hücrenin ilk sırası ışık, altı boş hücrenin son sırası gölge.
  function sekilSilahPx(n, hucreler, hx, hy, kon, donustur) {
    const dolu = new Set(hucreler.map((h) => cellKey(h.x, h.y)));
    const body = [];
    for (const h of hucreler) {
      const ust = !dolu.has(cellKey(h.x, h.y - 1)), alt = !dolu.has(cellKey(h.x, h.y + 1));
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const c = i === 0 && ust ? light(h.c, 0.1) : i === n - 1 && alt ? shade(h.c, 0.1) : h.c;
        body.push({ x: hx + h.x * n + j, y: hy + h.y * n + i, c });
      }
    }
    const son = donustur ? donustur(body) : body;
    return kon ? outlineOf(son, kon).concat(son) : son;
  }
  // Sovalyenin el bloğunun HD konumu (ALT-ORTA'ya göre). Kural render ile AYNI: bob (koşuda tek kaynak px yukarı)
  // ve nefes (tek hi-res px). Kılıç gövdeyle birlikte oynar.
  function swordAnchor(frame, size, o) {
    const opt = o || {};
    const n = size === 32 ? 2 : 3;
    const A = ANCHOR.knight;
    const fr = ((frame | 0) % 4 + 4) % 4;
    const rd = !!opt.reduced;
    const bob = !!opt.bob && !rd;
    const breath = !!opt.breath && !rd && (fr & 1) === 1;
    const dyAll = bob && (fr & 1) === 1 ? -n : 0;
    // El hücresi: verilmediyse kol pozunun eli (mode/t ile; reduced => idle).
    const hand = opt.hand || swordPose(opt.mode || 'idle', opt.t || 0, rd).hand;
    return {
      x: hand.x * n - Math.round(A.ax * n),
      y: (hand.y - A.bot - 1) * n + dyAll + (breath ? 1 : 0),
    };
  }
  // ---- HD ankrajları: mascots.anchors ile AYNI noktalar (kaynak hücresi), N katsayısıyla. Merkez: hücre*N + floor(N/2).
  // ALIGN: kare başına HD piksel düzeltmesi (varsayılan 0). anchorsAt: çizim (x,y) ALT-ORTA noktasına göre mutlak konum.
  const ALIGN = {
    knight: { handR: { x: 0, y: 0 }, handL: { x: 0, y: 0 }, head: { x: 0, y: 0 }, headMount: { x: 0, y: 0 } },
    chicken: { head: { x: 0, y: 0 }, headMount: { x: 0, y: 0 } },
  };
  // Kaynak (16 px) koordinatında noktalar; mascots.anchors ile aynı kural (bob, headless, headOffset, pose).
  function srcAnchors(w, o) {
    const fr = ((o.frame | 0) % 4 + 4) % 4;
    const bobOn = !!o.bob && !o.reduced;
    if (w === 'chicken') {
      const hb = o.headOffset ? 1 : bobOn ? HEAD_BOB[fr] : 0;
      return { handR: null, handL: null, head: { x: 6 + hb, y: 2 }, headMount: { x: 6 + hb, y: -1 } };
    }
    const dy = bobOn && (fr & 1) === 1 ? -1 : 0;   // swordAnchor ile aynı: tek karede gövde 1 kaynak px yukarı
    const pose = o.pose || swordPose(o.mode || 'idle', o.t || 0, !!o.reduced);
    return {
      handR: { x: pose.hand.x, y: pose.hand.y + dy },
      handL: { x: 1, y: 10 + dy },
      head: o.headless ? null : { x: 5, y: 2 + dy },
      headMount: o.headless ? null : { x: 5, y: 1 + dy },
    };
  }
  // Kutu koordinatları (kaynak (0,0) = sol-üst, N katsayılı). skinId: API uyumu için (nokta konumu palete bağlı değil).
  function anchors(who, skinId, opt) {
    const o = opt || {};
    const w = who === 'chicken' ? 'chicken' : 'knight';
    const n = o.size === 32 ? 2 : 3, fl = Math.floor(n / 2);
    const src = srcAnchors(w, o);
    const out = {};
    for (const k of ['handR', 'handL', 'head', 'headMount']) {
      const p = src[k];
      const al = (ALIGN[w] && ALIGN[w][k]) || { x: 0, y: 0 };
      out[k] = p ? { x: p.x * n + fl + al.x, y: p.y * n + fl + al.y } : null;
    }
    return out;
  }
  // Mutlak HD konumu: draw(ctx, who, skinId, x, y, o) ile AYNI kutu kuralı (sütun c*N - round(ax*N), satır (r-bot-1)*N).
  function anchorsAt(who, skinId, x, y, opt) {
    const w = who === 'chicken' ? 'chicken' : 'knight';
    const A = ANCHOR[w];
    const n = (opt && opt.size === 32) ? 2 : 3;
    const bx = Math.round(x) - Math.round(A.ax * n), by = Math.round(y) - (A.bot + 1) * n;
    const a = anchors(w, skinId, opt);
    const out = {};
    for (const k of Object.keys(a)) out[k] = a[k] ? { x: bx + a[k].x, y: by + a[k].y } : null;
    return out;
  }

  // Kılıcı çizer. x,y: el bloğunun MUTLAK HD konumu (swordAnchor + sprite konumu). o: {size, reduced}.
  // reduced => idle (sabit açı). Dönüş: çizilen piksel listesi uzunluğu.
  function drawSword(ctx, x, y, mode, t, o) {
    const opt = o || {};
    const m = opt.reduced ? 'idle' : mode;
    const list = swordPx(opt.size === 32 ? 32 : 48, m, t, Math.round(x), Math.round(y));
    for (const p of list) { ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, 1, 1); }
    return list.length;
  }

  // Kaynak hücreleri -> gölgeli HD pikseller (kontursuz), ALT-ORTA noktaya göre. shiftY(hücre): dikey kayma (HD px).
  function layerPixels(grid, who, n, warm, shiftY) {
    const A = ANCHOR[who], axHi = Math.round(A.ax * n), px = new Map();
    for (const cell of grid.values()) {
      const base = warm ? warmHex(cell.col, warm) : cell.col;
      const at = (dx, dy) => grid.get(cellKey(cell.c + dx, cell.r + dy));
      // Kenar: renk değişimi; şekilli skinlerde malzeme değişimi (tonlar zaten elle konur, blok blok kabarmaz).
      const fark = (k) => !k || (cell.mal ? k.mal !== cell.mal : k.col !== cell.col);
      const eU = fark(at(0, -1)), eL = fark(at(-1, 0)), eD = fark(at(0, 1)), eR = fark(at(1, 0));
      const hi = light(base, 0.12), sh = shade(base, 0.12);
      const x0 = cell.c * n - axHi;
      const y0 = (cell.r - A.bot - 1) * n + (shiftY ? shiftY(cell) : 0);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          let c = base;
          if (i === 0 && eU) c = hi;
          else if (j === 0 && eL) c = hi;
          else if (i === n - 1 && eD) c = sh;
          else if (j === n - 1 && eR) c = sh;
          if (cell.det) { const d = detTone(cell.det, base, i, j, n); if (d) c = d; }
          px.set((x0 + j) + ',' + (y0 + i), { x: x0 + j, y: y0 + i, c });
        }
      }
    }
    return Array.from(px.values());
  }
  // Hareketli çizimin kol ve eşya takımı: { arm: renkler, weapon: {reach, half, glow, at(boy, en)} }. Eşya yatay (açı 0) okunur.
  function armKit(rs, opt, n) {
    const s = sekilOf({ sekil: rs.sekil, costume: opt.costume }), pal = rs.pal;
    const kos = KT ? KT.al(opt.costume, 'knight') : null;
    const k = s ? KS.kolRenk(s, pal) : { ust: (kos && kos.kol) || pal.H, el: pal.G };
    const flat = { ang: 0, len: 9 }, src = swordCells(flat);
    const cells = s ? KS.silah(s, flat, pal) : (KT && KT.silah(opt.costume, src)) || src.map((q) => ({ x: q.x, y: q.y, c: q.kind === 'blade' ? SW.blade : SW[q.kind] }));
    const list = sekilSilahPx(n, cells, -(n >> 1), -(n >> 1), null, null), px = new Map(list.map((p) => [p.x * 256 + p.y, p.c]));
    const tip = cells.reduce((a, b) => (b.x > a.x ? b : a));
    return {
      arm: { light: light(k.ust, 0.1), main: k.ust, dark: shade(k.ust), hand: k.el, handLight: light(k.el, 0.1), handDark: shade(k.el) },
      weapon: { reach: (tip.x + 0.5) * n, half: Math.max(...list.map((p) => Math.abs(p.y))), glow: light(tip.c, 0.2), at: (a, b) => px.get(a * 256 + b) },
    };
  }
  function outlineColor(rs, opt) {
    const s = sekilOf({ sekil: rs.sekil, costume: opt.costume });
    return s ? KS.kontur(s, rs.pal) : OUT;
  }

  // Bir karenin çizim listesi (kontur dahil, ilk sırada). Koordinatlar ALT-ORTA noktaya göre (0,0).
  // o: {frame, bob, breath, reduced, headless, costume, flip}. size 48 => N=3, 32 => N=2.
  function render(who, size, opt, pal, acc) {
    const w = who === 'chicken' ? 'chicken' : 'knight';
    const n = size === 32 ? 2 : 3;
    const A = ANCHOR[w];
    const fr = ((opt.frame | 0) % 4 + 4) % 4;
    const rd = !!opt.reduced;
    const bob = !!opt.bob && !rd;
    const breath = !!opt.breath && !rd && (fr & 1) === 1;
    const warm = warmOf(opt.costume);
    const grid = sourceCells(w, fr, opt, pal, acc, bob);
    // Şövalye koşuda tüm gövdesiyle 1 kaynak px yukarı (mascots ChaseHD ile aynı kural).
    const dyAll = w === 'knight' && bob && (fr & 1) === 1 ? -n : 0;
    const body = layerPixels(grid, w, n, warm, (cell) => dyAll + (breath && cell.part !== 'leg' ? 1 : 0));
    const s = w === 'knight' ? sekilOf(opt) : null;
    return outlineOf(body, s && KS.kontur(s, pal)).concat(body);
  }

  // Tek sprite çizimi. (x,y) = ALT-ORTA nokta (ayak hizası). o.size 48 | 32.
  // skinId: skin kimliği (null => seçili skin). o.skin verilirse (test/önizleme) o kayıt kullanılır.
  function draw(ctx, who, skinId, x, y, o) {
    const opt = o || {};
    const size = opt.size === 32 ? 32 : 48;
    const w = who === 'chicken' ? 'chicken' : 'knight';
    const rs = resolve(w, opt, skinId);
    const reduced = opt.reduced != null ? !!opt.reduced : !!(g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches);
    // Akıcı hareket (sahneler): figure-motion.js aynı şekilleri kareler arasında yumuşak oynatır.
    if (opt.smooth && FM) return FM.draw(api, ctx, w, rs, x, y, Object.assign({}, opt, { size, reduced }));
    // Kılıç modu (vitrin: idle; ChaseHD: koşu/dans/boşta): sağ kol gövdeden çıkar, kol+el+kılıç eklenir.
    const sw = !!opt.sword && w === 'knight';
    const sm = reduced ? 'idle' : (opt.mode || 'idle');
    const pose = sw ? swordPose(sm, opt.t || 0, false) : null;
    const list = render(w, size, Object.assign({}, opt, { reduced, armPose: pose, sekil: rs.sekil }), rs.pal, rs.acc);
    if (sw) {
      // El noktası gövdeyle aynı kaydırma kuralında (bob/nefes).
      const h = swordAnchor(((opt.frame | 0) % 4 + 4) % 4, size, Object.assign({}, opt, { reduced, mode: sm, hand: pose.hand }));
      const s = sekilOf({ sekil: rs.sekil, costume: opt.costume }), n = size === 32 ? 2 : 3;
      // Şekilli skin: el eşyanın önünde durur; kol ve yumruk hücrelerine eşya (ve konturu) yazılmaz.
      const kol = new Set(s ? KS.tutus(s, pose, rs.pal).map((a) => cellKey(a.x, a.y)) : []);
      // Eşya başın arkasından geçer: baş hücrelerine ve başın 1 px konturuna da yazılmaz.
      const bas = s ? KS.basHucre(s, opt.frame, rs.pal, { kolsuz: true, t: opt.t, reduced }) : KT ? KT.basHucre(opt.costume, KN_TOP, opt.frame) : new Set();
      const es = reduced ? null : esneklik(sm, opt.t || 0);
      const hucre = (px, py) => cellKey(pose.hand.x + Math.floor((px - h.x) / n), pose.hand.y + Math.floor((py - h.y) / n));
      for (const p of swordPx(size, sm, opt.t || 0, h.x, h.y, opt.costume, s, rs.pal, es)) {
        if (kol.has(hucre(p.x, p.y)) || bas.has(hucre(p.x, p.y)) || (bas.size && NB4.some((d) => bas.has(hucre(p.x + d[0], p.y + d[1]))))) continue;
        list.push(p);
      }
    }
    const X = Math.round(x), Y = Math.round(y);
    for (const p of list) {
      ctx.fillStyle = p.c;
      ctx.fillRect(X + p.x, Y + p.y, 1, 1);
    }
    return list.length;
  }

  // Orijinal 16 px sprite'ın ham (detaysız, gölgesiz) çizimi: k katı, ALT-ORTA (x,y). Dönüş: piksel sayısı.
  function drawRaw(ctx, who, skinId, x, y, o) {
    const opt = Object.assign({}, o || {}, { costume: null, bob: false, breath: false, reduced: true, flip: false });
    const w = who === 'chicken' ? 'chicken' : 'knight';
    const k = opt.size === 32 ? 2 : 3;
    const rs = resolve(w, opt, skinId);
    const grid = sourceCells(w, ((opt.frame | 0) % 4 + 4) % 4, Object.assign(opt, { sekil: rs.sekil }), rs.pal, rs.acc, false);
    const A = ANCHOR[w];
    const axK = Math.round(A.ax * k), X0 = Math.round(x), Y0 = Math.round(y);
    let cnt = 0;
    for (const cell of grid.values()) {
      ctx.fillStyle = cell.col;
      for (let i = 0; i < k; i++) {
        for (let j = 0; j < k; j++) {
          ctx.fillRect(X0 + cell.c * k - axK + j, Y0 + (cell.r - A.bot - 1) * k + i, 1, 1);
          cnt++;
        }
      }
    }
    return cnt;
  }

  // Geliştirici karşılaştırması: SOLDA orijinal (ham), SAĞDA yeni sürüm (x + gap). Uygulamada kullanılmaz.
  function compare(ctx, who, skinId, x, y, opts) {
    const o = Object.assign({ size: 48, gap: 40 }, opts || {});
    const gap = o.gap;
    const orig = drawRaw(ctx, who, skinId, x - gap, y, o);
    const hd = draw(ctx, who, skinId, x + gap, y, o);
    return { orig, hd };
  }

  // Kare seridi (geliştirici): üstte orijinal, altta yeni; aynı ölçek. Diziliş: idle, sonra kare 0..3.
  // idle = kare 0, hareketsiz, nefes yok. Alt-orta noktalar: sıra başına x, üst sıra y, alt sıra y+rowGap.
  function strip(ctx, who, skinId, x, y, opts) {
    const o = Object.assign({ size: 48, cell: 0, rowGap: 0 }, opts || {});
    const n = o.size === 32 ? 2 : 3;
    const cellW = o.cell || 14 * n;
    const rowGap = o.rowGap || 20 * n;
    const frames = [{ frame: 0, bob: false, breath: false, idle: true }, { frame: 0, bob: true }, { frame: 1, bob: true }, { frame: 2, bob: true }, { frame: 3, bob: true }];
    let orig = 0, hd = 0;
    frames.forEach((f, i) => {
      const fx = Math.round(x + i * cellW);
      orig += drawRaw(ctx, who, skinId, fx, y, Object.assign({}, o, f));
      hd += draw(ctx, who, skinId, fx, y + rowGap, Object.assign({}, o, f));
    });
    return { orig, hd, frames: frames.length };
  }

  // Geliştirici kare serisi (uygulamada kullanılmaz). Üst sıra: orijinal 16 px (Mascots._drawKnightSword),
  // alt sıra: HD (aynı N). Sütunlar: koşudan 8 örnek (t = 0..0.62), boşta 1, dans 2. Yer çizgisi: her sıranın kendi
  // alt kenarı (orijinal: ky=0 için satır 16 => y+17N; HD: alt-orta nokta). scale 2 => N=2 (32 px), aksi 3 (48 px).
  function swordSheet(ctx, skinId, x, y, opts) {
    const o = Object.assign({}, opts || {});
    const n = o.scale === 2 ? 2 : 3;
    const size = n === 2 ? 32 : 48;
    const M = g.Mascots;
    const cols = [];
    for (let i = 0; i < 8; i++) cols.push({ mode: 'run', t: (i * 0.62) / 8 });
    cols.push({ mode: 'idle', t: 0 }, { mode: 'dance', t: 0.2 }, { mode: 'dance', t: 0.45 });
    const cellW = 22 * n, rowGap = 20 * n, ground = 17 * n;
    const Y = Math.round(y);
    let orig = 0, hd = 0;
    cols.forEach((c, i) => {
      const X = Math.round(x + i * cellW);
      if (M && typeof M._drawKnightSword === 'function') {
        // Mantıksal (1 px) çizimi N×N bloğa büyüten sarmalayıcı: orijinal ile HD aynı piksel boyunda.
        const sc = {
          get fillStyle() { return ctx.fillStyle; },
          set fillStyle(v) { ctx.fillStyle = v; },
          fillRect(lx, ly, w, h) { orig++; ctx.fillRect(X + lx * n, Y + ly * n, w * n, h * n); },
        };
        M._drawKnightSword(sc, skinId, 2, 0, c.mode, c.t);
      }
      const fr = c.mode === 'run' ? Math.floor(c.t / 0.07) % 4 : c.mode === 'dance' ? Math.floor(c.t * 4) % 4 : 0;
      const bob = c.mode === 'run' ? true : c.mode === 'dance' ? Math.floor(c.t * 2) % 2 === 1 : false;
      hd += draw(ctx, 'knight', skinId, X + Math.round(7.5 * n), Y + rowGap + ground,
        { size, frame: fr, t: c.t, bob, breath: false, reduced: false, sword: true, mode: c.mode });
    });
    return { orig, hd, cols: cols.length };
  }

  const api = {
    draw, render, compare, strip, resolve, tone, shade, light, warmHex, outlineOf, basePal, accBySkin, ultimaPal, costumePal, isTema, warmOf, TEMA_KOSTUM,
    sourceCells, sourceLayers, layerPixels, armKit, outlineColor, SRC, SIZES: [48, 32], FRAMES: 4, OUT, DEF_ACC, DIGIT_KEY, ULT, ULT_WARM,
    drawSword, swordAnchor, swordSource, swordPx, esneklik, swordGeom, swordPose, armCells, swordSheet, SW, KN_TOP_NOARM,
    anchors, anchorsAt, ALIGN, KT, KS,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCSpritesHD = api;
})(typeof window !== 'undefined' ? window : globalThis);
