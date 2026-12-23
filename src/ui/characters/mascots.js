'use strict';
/* Piksel maskotlar: şövalye + tavuk (kovalamaca / dans) ve DOOM savaş sahnesi.
   Her sahne kendi canvas'ında LOJİK piksel boyutunda çizilir; ekrana tam sayı ölçekle basılır.
   Tüm sprite'lar kodla çizilir (özgün, görsel varlık kopyalanmaz). */
(function (g) {
  'use strict';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, u) => a + (b - a) * u;

  // ---- Sprite verisi: satır başına tek karakter = tek piksel, '.' boş ----
  const KNIGHT_TOP = [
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
  // Kılıç modunda sağ kol (H, sütun 8, satır 8-10) bu gövdeden çıkarılır; kolu drawSwordArm çizer.
  const KNIGHT_TOP_NOARM = KNIGHT_TOP.map((row, i) => (i >= 8 && i <= 10 ? row.slice(0, 8) + '.' + row.slice(9) : row));
  const KNIGHT_LEGS = [
    ['..LLLl.....', '.ll...LL...', 'll.....LL..', 'l.......L..', 'F.......FF.'],
    ['...LlLLL...', '...l...LLF.', '...l.......', '...l.......', '...FF......'],
    ['..lLLL.....', '.LL...ll...', 'LL.....ll..', 'L.......l..', 'F.......FF.'],
    ['...lLlll...', '...L...llF.', '...L.......', '...L.......', '...FF......'],
  ];
  const CH_HEAD = ['.R.', 'WWWR', 'WEWY', '.WWR'];
  const CH_BODY = ['W.....W.', 'WW.WWWWW', '.WWwwwWW', '..WWWWW.'];
  const CH_LEGS = [['Y..Y', 'YY.YY'], ['.YY.', '.YYY.'], ['Y..Y', 'YY.YY'], ['.YY.', 'YYY..']];
  const CYBER_HEAD = ['.K.', 'KKKK', 'KEKY', '.KK.'];
  const HEAD_BOB = [2, 1, 0, 1];

  // Özgün imp (14x16, yan görünüm). Satır 13-15 ayak karesi.
  const IMP = [
    '...K....K.....',
    '..KK....KK....',
    '...dddddd.....',
    '..dddddddd....',
    '..dYdddddYd...',
    '..dddddddd....',
    '..dEEEEEEd....',
    '...dbbbbbd....',
    '..dbbbbbbbd...',
    '..dbbbbbbbd...',
    '..dddbbbbdd...',
    '.ddddddddddd..',
    '..dddddddd....',
  ];
  const IMP_FEET = [
    ['..dd....dd....', '.dd......dd...', 'CC........CC..'],
    ['..dd...dd.....', '.dd.....dd....', 'CC.......CC...'],
  ];
  const IMP_BODY = IMP.slice(0, 13);
  const IMP_BOTTOM = IMP.slice(8, 13).concat(IMP_FEET[0]);
  const IMP_PAL = { K: '#e8dcc0', d: '#7a3b24', b: '#a8603a', Y: '#ffd23a', E: '#141216', C: '#d9c9a0' };
  const SLAYER_PAL = {
    H: '#3f7a3a', h: '#24491f', V: '#ffb000', T: '#24491f', G: '#8a6a2a', L: '#3f7a3a', l: '#24491f',
    F: '#2b1c14', W: '#f2eee4', w: '#c6c0b4', R: '#d6a046', Y: '#f2a528', E: '#141216',
  };

  const themeCache = { tabard: '#3c5caf' };
  function theme() { return document.documentElement.dataset.theme || 'gece'; }
  // Yeni tema kostümleri (Orta Dünya, Miami, Ghetto): HD zemin/taş tonları. Diğer temalar bu tabloya girmez.
  const TEMA_ZEMIN = {
    ortadunya: { zemin: '#2a3726', cizgi: '#2f3d2b', tas: '#4a402f' },
    miami: { zemin: '#14193a', cizgi: '#2bf0ff', tas: '#ff8ae6', seffaf: true },
    ghetto: { zemin: '#1e1430', cizgi: '#f0cba4', tas: '#d8b090', seffaf: true },
    despot: { zemin: '#1b2038', cizgi: '#8fa8cc', tas: '#e8d6cf', seffaf: true },
  };
  function refreshTheme() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--tabard').trim();
    if (v) themeCache.tabard = v;
  }

  function px(ctx, x, y, c) {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  function spr(ctx, rows, pal, x, y) {
    const ox = Math.round(x), oy = Math.round(y);
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        const col = ch === '.' ? null : pal[ch];
        if (col) {
          ctx.fillStyle = col;
          ctx.fillRect(ox + c, oy + r, 1, 1);
        }
      }
    }
  }

  // ---- Skin (kıyafet) seçimi: DCSkins (skins-knight.js / skins-chicken.js) yoksa klasik çizim ----
  const skinSel = { knight: 'klasik', chicken: 'klasik' };
  const DEF_ACC_PAL = { a: '#ffd23a', b: '#c8433b', c: '#f2eee4', d: '#2b2b30' };
  function skinList(who) {
    const l = g.DCSkins && g.DCSkins[who];
    return Array.isArray(l) ? l : [];
  }
  function skinOf(who, id) {
    return skinList(who).find((s) => s && s.id === id) || null;
  }
  function curSkin(who) { return skinOf(who, skinSel[who]); }
  // Skin paletini (yalnız bildiğimiz tek harfli anahtarlar) temel palete yazar.
  function mergeSkinPal(pal, sk) {
    if (sk && sk.pal) {
      for (const k of Object.keys(sk.pal)) {
        if (k.length === 1 && typeof sk.pal[k] === 'string') pal[k] = sk.pal[k];
      }
    }
    return pal;
  }
  // Aksesuar satırları (skins-acc.js); bulunamazsa null.
  function accEntry(who, id) {
    const t = g.DCSkinAcc && g.DCSkinAcc.ACC;
    const e = t && Object.prototype.hasOwnProperty.call(t, id) ? t[id] : null;
    const s = e && e[who];
    if (!s || !Array.isArray(s.rows)) return null;
    return { ox: s.ox | 0, oy: s.oy | 0, rows: s.rows, back: !!e.back };
  }
  function accLookFor(who, sk) {
    if (!sk || !sk.acc) return null;
    const e = accEntry(who, sk.acc);
    return e ? { e, accPal: sk.accPal || DEF_ACC_PAL } : null;
  }
  function liveAcc(who) { return accLookFor(who, curSkin(who)); }
  function drawAcc(ctx, la, x, y) { spr(ctx, la.e.rows, la.accPal, x + la.e.ox, y + la.e.oy); }
  // Şekilli tema kostümü (costume-themes.js, sprites-hd.js üzerinden): kayıt ya da null; bir katmanını çizer.
  function kostumMod() { return (g.DCSpritesHD && g.DCSpritesHD.KT) || null; }
  function giy(ctx, tema, who, z, kare, x, y) {
    const K = tema ? kostumMod() : null;
    if (K) for (const p of K.katman(tema, who, z, kare)) spr(ctx, p.rows, p.pal, x + p.ox, y + p.oy);
  }
  // Seçili skin'in aksesuarı; tema kostümü aynı yeri kaplıyorsa null (accKalir).
  function costumeAcc(who, sk, tema) {
    const K = tema ? kostumMod() : null;
    return K && sk && sk.acc && !K.accKalir(tema, sk.acc) ? null : accLookFor(who, sk);
  }
  // Şövalye şekli (skins-knight-shape.js): seçili/verilen skin ve kostüm için {bas, govde}; şekilsizse null.
  function sekilMod() { return g.DCSkinSekil || (g.DCSpritesHD && g.DCSpritesHD.KS) || null; }
  function sekilOf(sk, costume) {
    const S = sekilMod();
    return S ? S.coz(sk ? sk.id : 'klasik', costume || null) : null;
  }
  const KILIT = '#0c0b12'; // kilitli siluet rengi
  function silPal(pal) {
    const o = {};
    for (const k of Object.keys(pal)) o[k] = KILIT;
    return o;
  }

  function knightBase(xmas) {
    return {
      H: '#bec3cd', h: '#787d8a', V: '#19161e', P: '#cd322d', p: '#961e1e',
      T: xmas ? '#2f4a42' : themeCache.tabard, G: xmas ? '#d8a84a' : '#d6a046',
      L: '#afb4c0', l: '#696e7a', F: '#463a32', W: '#f2eee4', w: '#c6c0b4',
      R: '#dc2d28', Y: '#f2a528', E: '#141216',
    };
  }
  // Doom ve yılbaşı özel kostümleri skin paletini EZMEZ (korunur).
  function knightPal(doom, xmas) {
    if (doom) return SLAYER_PAL;
    const p = knightBase(xmas);
    return xmas ? p : mergeSkinPal(p, curSkin('knight'));
  }
  function chickenBase() {
    return { R: '#dc2d28', W: '#f2eee4', w: '#c6c0b4', E: '#141216', Y: '#f2a528' };
  }
  function chickenPal(doom, xmas) {
    if (doom) return { K: '#1a1416', R: '#7a0d0d', E: '#ff2a2a', Y: '#f2a528', W: '#f2eee4', w: '#c6c0b4' };
    const p = chickenBase();
    return xmas ? p : mergeSkinPal(p, curSkin('chicken'));
  }

  // look (önizleme): {pal, acc, kos} (kos: tema kostümü kimliği) verilirse skin yerine o kullanılır. Aksesuar kafa ankrajına göre çizilir.
  function drawChicken(ctx, cx, cy, cf, hb, doom, xmas, look) {
    const pal = look ? look.pal : chickenPal(doom, xmas);
    const la = look ? look.acc : (doom || xmas ? null : liveAcc('chicken'));
    const kos = look ? look.kos : null;
    giy(ctx, kos, 'chicken', 'arka', cf, cx, cy);
    spr(ctx, CH_LEGS[cf], pal, cx + 2, cy + 7);
    giy(ctx, kos, 'chicken', 'bacak', cf, cx, cy);
    const hx = cx + 5 + hb;
    if (la && la.e.back) drawAcc(ctx, la, hx, cy);
    spr(ctx, CH_BODY, pal, cx, cy + 3);
    if (hb > 1) px(ctx, hx, cy + 3, pal.W); // boyun: kafa öndeyken kalan delik ikinci göz gibi görünürdü
    if (doom) {
      spr(ctx, CYBER_HEAD, pal, hx, cy);
    } else if (xmas) {
      spr(ctx, CH_HEAD.slice(1), pal, hx, cy + 1);
      px(ctx, hx, cy, '#c8433b'); px(ctx, hx + 1, cy, '#c8433b');
      px(ctx, hx + 1, cy - 1, '#c8433b'); px(ctx, hx + 2, cy - 1, '#f2eee4');
    } else {
      spr(ctx, CH_HEAD, pal, hx, cy);
    }
    giy(ctx, kos, 'chicken', 'on', cf, cx, cy);
    if (la && !la.e.back) drawAcc(ctx, la, hx, cy);
    giy(ctx, kos, 'chicken', 'bas', cf, hx, cy);
  }

  // Şövalye gövdesi: arka aksesuar (pelerin/kanat) önce, ön aksesuar (şapka vb.) en sonda.
  // armless: kılıç modu (sağ kol ayrı çizilir). Diğer çağrılarda davranış değişmez.
  // kos: şekilli tema kostümü kimliği (costume-themes.js); katman sırası sprites-hd.js sourceCells ile aynı.
  // sek: {s, t, tek} şekilli skin/kostüm (sekilOf); verilirse gövdenin tamamı odur. tek: tek renk siluet.
  function paintKnight(ctx, kx, ky, pal, legFrame, headless, la, armless, kos, sek) {
    if (sek && sek.s) {
      const hs = sekilMod().hucreler(sek.s, legFrame, pal, { kolsuz: armless, t: sek.t, reduced: reducedMotion() });
      for (const h of hs.values()) px(ctx, kx + h.x, ky + h.y, sek.tek || h.c);
      return;
    }
    giy(ctx, kos, 'knight', 'arka', legFrame, kx, ky);
    if (la && la.e.back) drawAcc(ctx, la, kx, ky);
    const top = armless ? KNIGHT_TOP_NOARM : KNIGHT_TOP;
    if (headless) spr(ctx, top.slice(2), pal, kx, ky + 2);
    else spr(ctx, top, pal, kx, ky);
    spr(ctx, KNIGHT_LEGS[legFrame], pal, kx, ky + 12);
    giy(ctx, kos, 'knight', 'bacak', legFrame, kx, ky);
    giy(ctx, kos, 'knight', 'on', legFrame, kx, ky);
    if (la && !la.e.back) drawAcc(ctx, la, kx, ky);
    giy(ctx, kos, 'knight', 'bas', legFrame, kx, ky);
  }

  // Kılıç ve kol geometrisi (kaynak 16 px kafes). Açı/uzunluk kuralı sprites-hd.js ile AYNI (drift testi bakar).
  // Koşu 0.62 sn döngüde 3 faz: hazirlik (yukarıdan öne), vurus (öne sabit, uzar), toparlanma (geri yukarı).
  const ARM_SHOULDER = { x: 8, y: 8 }; // sağ omuz hücresi (kx+8, ky+8): kol 'H' sütunu
  function swordGeom(mode, t) {
    if (mode === 'run') {
      const p = (t % 0.62) / 0.62;
      if (p < 0.33) return { ang: lerp(-2.1, 0.17, p / 0.33), len: 9 };
      if (p < 0.66) return { ang: 0.05, len: 9 + Math.round(((p - 0.33) / 0.33) * 2) };
      return { ang: lerp(0.35, -1.75, (p - 0.66) / 0.34), len: 9 };
    }
    if (mode === 'dance') return { ang: -1.1 + Math.sin(t * 6) * 0.4, len: 8 };
    return { ang: 0.17, len: 8 }; // idle (ve azaltılmış hareket)
  }
  function swordPhase(mode, t) {
    if (mode === 'run') {
      const p = (t % 0.62) / 0.62;
      return p < 0.33 ? 'hazirlik' : p < 0.66 ? 'vurus' : 'toparlanma';
    }
    return mode === 'dance' ? 'dance' : 'idle';
  }
  // Bresenham çizgisi (iki uç dahil). Ardışık noktalar 8-komşudur: kesintisiz zincir.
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
  // Kol + el pozu. reduced => idle (sabit). Omuz: vuruşta 1 px gövdeye doğru. El: omuzdan kılıç yönünde
  // 2 px (vuruşta 3 px). arm: omuzdan ele kesintisiz zincir (son nokta el).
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
  const SW_COL = { blade: '#e1e6f0', grip: '#6e4628', guard: '#d6a046' };
  // Kılıç ofsetleri (el hücresine göre): bıçak, kabza, siper. HD swordSource ile AYNI sıra ve yuvarlama.
  function swordSource(mode, t) {
    const gm = swordGeom(mode, t);
    const cs = Math.cos(gm.ang), sn = Math.sin(gm.ang);
    const out = [];
    for (let i = 1; i <= gm.len; i++) out.push({ x: Math.round(cs * i), y: Math.round(sn * i), kind: 'blade' });
    out.push({ x: Math.round(-cs), y: Math.round(-sn), kind: 'grip' });
    out.push({ x: Math.round(-sn), y: Math.round(cs), kind: 'guard' });
    out.push({ x: Math.round(sn), y: Math.round(-cs), kind: 'guard' });
    return out;
  }
  // Kılıç (orijinal 16 px): (sx,sy) = el hücresi. Bıçak 1 px çizgi.
  // tema: şekilli kostümün eldeki eşyası (costume-themes.js silah); yoksa klasik kılıç.
  // s, pal: şekilli skinin kendi eşyası (skins-knight-shape.js silah).
  // bas: {hx, hy (el hücresi), kare}: eşya başın arkasından geçer, baş hücrelerine yazılmaz (HD ile aynı).
  function drawSword(ctx, sx, sy, mode, t, tema, s, pal, bas) {
    if (s) {
      const dolu = bas ? sekilMod().basHucre(s, bas.kare, pal, { kolsuz: true, t, reduced: reducedMotion() }) : null;
      for (const h of sekilMod().silah(s, swordGeom(mode, t), pal)) {
        if (!dolu || !dolu.has((bas.hx + h.x) + ',' + (bas.hy + h.y))) px(ctx, sx + h.x, sy + h.y, h.c);
      }
      return;
    }
    const K = tema ? kostumMod() : null;
    const ozel = K ? K.silah(tema, swordSource(mode, t)) : null;
    if (ozel) {
      const dolu = bas ? K.basHucre(tema, KNIGHT_TOP, bas.kare) : null;
      for (const s of ozel) if (!dolu || !dolu.has((bas.hx + s.x) + ',' + (bas.hy + s.y))) px(ctx, sx + s.x, sy + s.y, s.c);
      return;
    }
    for (const s of swordSource(mode, t)) px(ctx, sx + s.x, sy + s.y, SW_COL[s.kind]);
  }
  // Kol ve el (kılıç modu): omuz-el zinciri; yukarı kalkan kısım 'h', el 'G', geri kalan 'H'. Renk skin paletinden.
  // kol: tema kostümünün kol ağzı rengi (omuz hücresi); yoksa skin rengi.
  // s: şekilli skin; kol ve eldiven rengi oradan gelir.
  // geride: baş hücreleri; kol dikeyin gerisine yatınca el başın arkasında kalır (tema kostümleri).
  function drawSwordArm(ctx, kx, ky, pal, pose, kol, s, geride) {
    if (s && pose.ang != null) { // eşya tutan kol: kalın kol + yumruk (HD ile aynı hücreler)
      for (const c of sekilMod().tutus(s, pose, pal)) px(ctx, kx + c.x, ky + c.y, c.c);
      return;
    }
    const k = s ? sekilMod().kolRenk(s, pal) : null;
    const last = pose.arm.length - 1;
    pose.arm.forEach((c, i) => {
      if (geride && pose.ang < -Math.PI / 2 && geride.has(c.x + ',' + c.y)) return;
      const ch = i === last ? 'G' : c.y < pose.shoulder.y ? 'h' : 'H';
      px(ctx, kx + c.x, ky + c.y, k ? (ch === 'G' ? k.el : ch === 'h' ? k.alt : k.ust) : (i === 0 && kol) || pal[ch] || pal.H);
    });
  }
  // Profil pozu kolu: omuzdan ele kesintisiz zincir (linePx), skin paleti. Renk kuralı drawSwordArm ile aynı.
  // x,y: sprite sol-üst (drawLook ile aynı). pose: {shoulder:{x,y}, hand:{x,y}} (sprite-yerel). Şövalye sağ kolu.
  function drawPoseArm(ctx, skinId, x, y, pose) {
    const pal = mergeSkinPal(knightBase(false), skinOf('knight', skinId));
    const sh = pose.shoulder, hd = pose.hand;
    const arm = linePx(sh.x, sh.y, hd.x, hd.y);
    drawSwordArm(ctx, Math.round(x), Math.round(y), pal, { shoulder: sh, arm }, null, sekilOf(skinOf('knight', skinId)));
  }
  // Ankraj noktaları (saf: DOM ve rastgelelik yok). Koordinat: sprite sol-üst (0,0), 16 px kafes, bob dahil.
  // Şövalye: handR = sağ kolun son pikseli (kılıç/eşya tutuşu), handL = sol kol ucu (1,10), head = miğfer merkez-üst
  // hücresi (5,2), headMount = miğferin hemen üstü (5,1; boş hücre). Tavuk: head = göz hücresi, headMount = ibik
  // üstü (y=-1). Tavuk kanatları el değildir: handR/handL null. headless: şövalyenin head/headMount'u null.
  // opt: {frame 0..3, bob (tek karede -1 px), mode, t, reduced, headless, headOffset (tavuk kafa +1), pose}.
  function anchors(who, opt) {
    const o = opt || {};
    const fr = ((o.frame | 0) % 4 + 4) % 4;
    const bobOn = !!o.bob && !o.reduced;
    if (who === 'chicken') {
      const hb = o.headOffset ? 1 : bobOn ? HEAD_BOB[fr] : 0;
      return { handR: null, handL: null, head: { x: 6 + hb, y: 2 }, headMount: { x: 6 + hb, y: -1 } };
    }
    const dy = bobOn && (fr & 1) === 1 ? -1 : 0;
    const pose = o.pose || swordPose(o.mode || 'idle', o.t || 0, !!o.reduced);
    const handR = { x: pose.hand.x, y: pose.hand.y + dy };
    if (!o.pose) handR.angle = pose.ang;
    return {
      handR,
      handL: { x: 1, y: 10 + dy },
      head: o.headless ? null : { x: 5, y: 2 + dy },
      headMount: o.headless ? null : { x: 5, y: 1 + dy },
    };
  }

  // Geliştirici kare serisi için saf çizim (headless yok, tavuk yok): skin paleti + aksesuar + kol + kılıç.
  // Bob (koşu tek px yukarı, dans ara kareleri) Chase.draw ile aynı kuralla. skinId null => seçili skin.
  function drawKnightSword(ctx, skinId, kx, ky, mode, t) {
    const sk = skinId == null ? curSkin('knight') : skinOf('knight', skinId);
    const pal = mergeSkinPal(knightBase(false), sk);
    const la = accLookFor('knight', sk);
    const m = mode || 'idle', tt = t || 0;
    const fr = m === 'run' ? Math.floor(tt / 0.07) % 4 : m === 'dance' ? Math.floor(tt * 4) % 4 : 0;
    const bob = m === 'run' ? fr % 2 === 1 : m === 'dance' ? Math.floor(tt * 2) % 2 === 1 : false;
    const by = ky + (bob ? -1 : 0);
    const pose = swordPose(m, tt, false);
    const s = sekilOf(sk);
    paintKnight(ctx, kx, by, pal, fr, false, la, true, null, { s, t: tt });
    drawSwordArm(ctx, kx, by, pal, pose, null, s);
    drawSword(ctx, kx + pose.hand.x, by + pose.hand.y, m, tt, null, s, pal, { hx: pose.hand.x, hy: pose.hand.y, kare: fr });
    if (s) drawSwordArm(ctx, kx, by, pal, pose, null, s); // el sapın önünde
  }

  // ---- Ortak sahne altyapısı ----
  const reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reducedMotion = () => !!(reduceMq && reduceMq.matches);
  // Azaltılmış hareket: kovalamaca idle'a düşer (hareketsiz poz), diğer sahneler düşük kare hızına.
  const effMode = (s) => (reducedMotion() ? 'idle' : s.mode);

  const stages = new Set();
  // Duraklatma kancası (setPaused): açıkken hiçbir sahne güncellenmez/çizilmez. Varsayılan: kapalı.
  let paused = false;
  let globalSpeed = 1;
  let userSpeed = 1; // Temalar > Görünüm > Karakter hızı (anim-speed-utils.js)
  let lastFrame = 0;
  // Tek döngü: gizli sahne ya da gizli belge çizilmez; kare hızı sahne başına sınırlanır.
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    if (document.hidden || dt <= 0 || paused) return;
    for (const s of stages) {
      if (!s.host.isConnected) { s.dispose(); continue; }
      if (!s.visible || s.userPaused) continue; // önbelleğe alınmış görünürlük (ResizeObserver) / tek katman duraklatma (MovingLayers)
      if (s.frozen) continue; // Düzen: donmuş sahne CPU harcamaz, son karede kalır
      s.acc += dt;
      const cap = s.frameCap();
      if (cap && s.acc < 1 / cap) continue;
      const step = s.acc;
      s.acc = 0;
      s.update(step * globalSpeed * userSpeed * s.speed);
      if (s.needsDraw && !s.needsDraw()) continue;
      s.draw();
    }
  }
  requestAnimationFrame(loop);

  const MAX_FPS = 60; // hızlı ekranlarda (120-144 Hz) figürler gereğinden sık çizilmesin
  class Stage {
    constructor(host, lw, lh, o) {
      o = o || {};
      this.host = host;
      this.lw = lw;
      this.lh = lh;
      this.min = o.min || 1;
      this.max = o.max || 12;
      this.fixed = o.scale || 0;
      this.fitH = !!o.fitH;
      this.fps = o.fps || 0; // 0 = sınırsız
      this.smooth = !!o.smooth; // akıcı figürlü sahne (figureSize)
      this.res = 1; // tuval pikseli / mantıksal piksel
      this.speed = 1;
      this.t = 0;
      this.acc = 0;
      this.scale = 1;
      this.dead = false;
      this.visible = false;
      this.frozen = false; // setHostPaused ile
      this.canvas = document.createElement('canvas');
      this.canvas.width = lw;
      this.canvas.height = lh;
      this.canvas.className = 'px-stage';
      this.ctx = this.canvas.getContext('2d');
      this.ctx.imageSmoothingEnabled = false;
      host.appendChild(this.canvas);
      this.ro = new ResizeObserver(() => this.fit());
      this.ro.observe(host);
      stages.add(this);
      this.fit();
    }
    fit() {
      // Görünürlük ve boyut önbelleği: döngüde DOM okuması yapılmaz.
      this.visible = this.host.offsetWidth > 0;
      let s = this.fixed;
      if (!s) {
        s = Math.floor(this.host.clientWidth / this.lw);
        if (this.fitH && this.host.clientHeight) s = Math.min(s, Math.floor(this.host.clientHeight / this.lh));
        s = clamp(s, this.min, this.max);
        if (this.smooth && s > 1 && s % 2 && s % 3) s--; // figür pikseli ekranda tam sayı katı olsun
      }
      this.scale = s;
      this.canvas.style.width = this.lw * s + 'px';
      this.canvas.style.height = this.lh * s + 'px';
      // Zemin satırlarının ekran yüksekliği: piksel temalar (theme-*.css) yolu bununla figürlerin ayağına hizalar.
      if (this.host.style && this.host.style.setProperty) this.host.style.setProperty('--px-zemin', this.zeminSatir * s + 'px');
    }
    get zeminSatir() { return 1; }
    frameCap() {
      if (reducedMotion()) return 2;
      return this.fps;
    }
    update() {}
    draw() {}
    // Akıcı figürlü sahnede bir mantıksal piksele düşen figür pikseli (2 ya da 3); 1: klasik 16 px çizim (Düşük kalite).
    figureSize() {
      const on = this.smooth && g.DCFigure && g.DCSpritesHD && (!g.DCGfx || g.DCGfx.isHigh());
      return !on ? 1 : this.scale % 3 === 0 ? 3 : this.scale % 2 === 0 ? 2 : 1;
    }
    // Sahneyi mantıksal birimlerle çizdirir; tuval çözünürlüğü figür pikseline göre seçilir.
    drawScaled(paint) {
      const ctx = this.ctx, n = this.figureSize();
      if (n !== this.res) {
        this.res = n;
        this.canvas.width = this.lw * n;
        this.canvas.height = this.lh * n;
        ctx.imageSmoothingEnabled = false;
      }
      if (n === 1) { paint(ctx, null); return; }
      ctx.save();
      ctx.scale(n, n);
      // figure(kim, skin, x, y, seçenek): klasik çizimin sol üst köşesi (x, y) yerine akıcı figür
      paint(ctx, (who, skin, x, y, o) => {
        const HD = g.DCSpritesHD, A = HD.SRC.ANCHOR[who];
        ctx.restore();
        HD.draw(ctx, who, skin, Math.round((x + A.ax) * n), Math.round((y + A.bot + 1) * n), Object.assign({ size: n * 16, t: this.t, smooth: true, reduced: reducedMotion() }, o));
        ctx.save();
        ctx.scale(n, n);
      });
      ctx.restore();
    }
    setMode() {}
    dispose() {
      if (this.dead) return;
      this.dead = true;
      stages.delete(this);
      try { this.ro.disconnect(); } catch (e) { /* yoksay */ }
      this.canvas.remove();
    }
  }

  // Tema kostümü paleti (klasik 16 px çizim): sprites-hd palFor ile aynı kaynak; yoksa null (çağıran klasik paleti kullanır).
  function miniCostumePal(who, costume) {
    const R = g.Mascots && g.Mascots._hd;
    return R ? R.palFor(who, null, costume) : null;
  }

  // ---- Kovalamaca sahnesi (56x20) ----
  class Chase extends Stage {
    constructor(host, o) {
      super(host, 56, 20, Object.assign({}, o, { smooth: true }));
      this.focus = o.focus || '';
      this.mode = o.mode || 'run'; // run | idle | dance
      this.stones = [3, 15, 27, 38, 49].map((x) => ({ x }));
      this.dust = [];
      this.lastStep = -1;
      // Tema kostümü (mini-look-utils.js): üst çubuk ve yuva mini sahnesinde açık; dans sahnesi etkilenmez.
      this.temaLook = !!o.temaLook;
    }
    setMode(m) { this.mode = m; }
    frameCap() {
      if (reducedMotion()) return 2;
      // Boşta (idle) kovalamaca 15 fps'e düşer.
      if (this.mode === 'idle') return this.fps ? Math.min(this.fps, 15) : 15;
      return this.fps || MAX_FPS;
    }
    update(dt) {
      this.t += dt;
      const m = effMode(this);
      const sp = m === 'run' ? 46 : m === 'dance' ? 14 : 0;
      for (const s of this.stones) {
        s.x -= sp * dt;
        if (s.x < -2) s.x += 56;
      }
      const kx = this.focus === 'knight' ? 22 : 8;
      const step = Math.floor(this.t / 0.07);
      if (m === 'run' && step !== this.lastStep) {
        this.lastStep = step;
        if (step % 2 === 0) this.dust.push({ x: kx + 2, y: 17, life: 0.4 });
      }
      for (const d of this.dust) { d.life -= dt; d.x -= 9 * dt; d.y -= 3 * dt; }
      this.dust = this.dust.filter((d) => d.life > 0);
    }
    draw() { this.drawScaled((ctx, figure) => this.paint(ctx, figure)); }
    paint(ctx, figure) {
      const t = this.t;
      const th = theme(), doom = th === 'doom', xmas = th === 'yilbasi', cth = th === 'cthulhu', stp = th === 'steampunk', cyb = th === 'cyberpunk';
      const kx = this.focus === 'knight' ? 22 : 8;
      const cx = this.focus === 'chicken' ? 22 : 35;
      const showK = this.focus !== 'chicken', showC = this.focus !== 'knight';
      const mode = effMode(this);
      // Tema kostümü (yalnız temaLook ve Yüksek kalite): zemin ve taş tonları konsol HD sahnesiyle aynı.
      const mc = this.temaLook && g.DCMiniLook ? g.DCMiniLook.miniCostume(th, g.DCGfx ? g.DCGfx.get() : null) : null;
      const tk = mc && TEMA_ZEMIN[mc] ? TEMA_ZEMIN[mc] : null;
      ctx.clearRect(0, 0, 56, 20);
      ctx.fillStyle = doom ? '#3a0f08' : cth ? '#0f2a24' : stp ? '#2a1a0e' : cyb ? '#1a1033' : tk ? tk.zemin : '#1b1622';
      ctx.fillRect(0, 19, 56, 1);
      ctx.fillStyle = doom ? '#7a2a14' : cth ? '#27483f' : stp ? '#6e4b2a' : cyb ? '#32295c' : tk ? tk.tas : '#4a4256';
      for (const s of this.stones) ctx.fillRect(Math.floor(s.x), 19, 2, 1);
      ctx.fillStyle = doom ? '#ff6a1a' : cth ? '#3fbf8f' : stp ? '#ffb347' : cyb ? '#00f0ff' : '#6b6373';
      for (const d of this.dust) ctx.fillRect(Math.floor(d.x), Math.floor(d.y), 1, 1);

      if (figure) {
        const costume = doom ? 'doom' : xmas ? 'xmas' : mc;
        if (showK) {
          ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(kx, 19, 11, 1);
          figure('knight', null, kx, 2, { mode, costume, headless: xmas, sword: true });
        }
        if (showC) figure('chicken', null, cx, 10, { mode, costume });
        return;
      }
      let frame = 0, bob = 0;
      if (mode === 'run') { frame = Math.floor(t / 0.07) % 4; bob = frame % 2 === 1 ? -1 : 0; }
      else if (mode === 'dance') { frame = Math.floor(t * 4) % 4; bob = Math.floor(t * 2) % 2 ? -1 : 0; }
      const ky = 2 + bob;

      if (showK) {
        const pal = (mc && miniCostumePal('knight', mc)) || knightPal(doom, xmas);
        const headless = doom || xmas;
        const s = sekilOf(curSkin('knight'), doom ? 'doom' : xmas ? 'xmas' : mc);
        if (s) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(kx, 19, 11, 1); } // ayak gölgesi
        const kr = mc && kostumMod() ? kostumMod().al(mc, 'knight') : null; // şekilli kostüm kaydı
        const pose = swordPose(mode, t, false); // mode zaten effMode (azaltılmış hareket => idle)
        paintKnight(ctx, kx, ky, pal, frame, headless || !!(kr && kr.tuysuz), headless ? null : costumeAcc('knight', curSkin('knight'), mc), true, mc, { s, t });
        drawSwordArm(ctx, kx, ky, pal, pose, kr && kr.kol, s, kr && kostumMod().basHucre(mc, KNIGHT_TOP, frame));
        drawSword(ctx, kx + pose.hand.x, ky + pose.hand.y, mode, t, mc, s, pal, { hx: pose.hand.x, hy: pose.hand.y, kare: frame });
        if (s) drawSwordArm(ctx, kx, ky, pal, pose, null, s); // el sapın önünde
      }
      if (showC) {
        let cf = 0, cy = 10, hb = 0;
        if (mode === 'run') {
          cf = Math.floor(t / 0.11) % 4; cy = 10 + (cf % 2); hb = HEAD_BOB[cf];
        } else if (mode === 'dance') {
          cf = Math.floor(t * 8) % 4; cy = 10 - (Math.floor(t * 4) % 2) * 2; hb = HEAD_BOB[cf];
        }
        const cpal = mc && miniCostumePal('chicken', mc);
        drawChicken(ctx, cx, cy, cf, hb, doom, xmas, cpal ? { pal: cpal, acc: costumeAcc('chicken', curSkin('chicken'), mc), kos: mc } : undefined);
      }
    }
  }

  // ---- HD kovalamaca (konsol panelleri): 176x64 mantıksal sahne, 48 px sprite'lar (sprites-hd.js) ----
  const HD_W = 176, HD_H = 64, HD_GROUND = 60;
  class ChaseHD extends Stage {
    constructor(host, o) {
      super(host, HD_W, HD_H, o);
      this.focus = o.focus || '';
      this.mode = o.mode || 'run'; // run | idle | dance
      this.stones = [6, 46, 86, 128, 166].map((x) => ({ x }));
    }
    get zeminSatir() { return HD_H - HD_GROUND; }
    setMode(m) { this.mode = m; }
    frameCap() {
      if (reducedMotion()) return 2;
      if (this.mode === 'idle') return this.fps ? Math.min(this.fps, 15) : 15;
      return this.fps || MAX_FPS;
    }
    update(dt) {
      this.t += dt;
      const m = effMode(this);
      const sp = m === 'run' ? 120 : m === 'dance' ? 30 : 0;
      for (const s of this.stones) {
        s.x -= sp * dt;
        if (s.x < -6) s.x += HD_W + 12;
      }
    }
    draw() {
      const HD = g.DCSpritesHD;
      if (!HD) return;
      const ctx = this.ctx, t = this.t;
      const th = theme(), doom = th === 'doom', xmas = th === 'yilbasi', cth = th === 'cthulhu', stp = th === 'steampunk', cyb = th === 'cyberpunk';
      const mode = effMode(this);
      const ult = th === 'ultima';
      // Yeni temalar (Orta Dünya, Miami, Ghetto): kostüm + zemin/taş tonları. Diğer temalar değişmez.
      const tk = TEMA_ZEMIN[th] || null;
      const costume = doom ? 'doom' : xmas ? 'xmas' : ult ? 'ultima' : tk ? th : null;
      ctx.clearRect(0, 0, HD_W, HD_H);
      // Zemin: ince şerit + her 8 pikselde bir açık taş dokusu (seffaf: yol panel boyunca CSS'te çizilir)
      const yolCss = !!(tk && tk.seffaf);
      ctx.fillStyle = doom ? '#3a0f08' : cth ? '#0f2a24' : stp ? '#2a1a0e' : cyb ? '#1a1033' : tk ? tk.zemin : '#1b1622';
      if (!yolCss) ctx.fillRect(0, HD_GROUND, HD_W, HD_H - HD_GROUND);
      ctx.fillStyle = doom ? '#5a1a12' : cth ? '#1f3d35' : stp ? '#4a3018' : cyb ? '#241a4a' : tk ? tk.cizgi : '#302a3a';
      if (!yolCss) for (let x = 0; x < HD_W; x += 8) ctx.fillRect(x, HD_GROUND, 4, 1);
      // Taşlar (kayan)
      ctx.fillStyle = doom ? '#7a2a14' : cth ? '#27483f' : stp ? '#6e4b2a' : cyb ? '#32295c' : tk ? tk.tas : '#4a4256';
      for (const s of this.stones) { ctx.fillRect(Math.floor(s.x), HD_GROUND + 2, yolCss ? 3 : 5, yolCss ? 1 : 2); }
      ctx.fillStyle = doom ? '#ff6a1a' : cth ? '#3fbf8f' : stp ? '#ffb347' : cyb ? '#00f0ff' : '#6b6373';
      const kAx = this.focus === 'knight' ? 88 : 60;
      if (mode === 'run' && g.DCFigure) {
        for (const d of g.DCFigure.dust(t, 3)) { ctx.globalAlpha = d.alpha; ctx.fillRect(kAx + d.x, HD_GROUND + d.y, 2, 2); }
        ctx.globalAlpha = 1;
      }

      let cAx = 124;
      // Tavuk kaçar: koşuda ileri-geri salınan açıklık (kovalama hissi)
      if (mode === 'run') cAx = 124 + Math.round(4 * Math.sin(t * 1.7));
      if (this.focus === 'chicken') cAx = 88;
      const showK = this.focus !== 'chicken', showC = this.focus !== 'knight';
      // Ayak golgesi: yari saydam koyu yatay sekiller
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      if (showK) { ctx.fillRect(kAx - 12, HD_GROUND, 24, 1); ctx.fillRect(kAx - 9, HD_GROUND + 1, 18, 1); }
      if (showC) { ctx.fillRect(cAx - 12, HD_GROUND, 24, 1); ctx.fillRect(cAx - 9, HD_GROUND + 1, 18, 1); }

      const look = { size: 48, t, mode, costume, smooth: true, reduced: reducedMotion() };
      if (showK) HD.draw(ctx, 'knight', null, kAx, HD_GROUND, Object.assign({ headless: xmas, sword: true }, look));
      if (showC) HD.draw(ctx, 'chicken', null, cAx, HD_GROUND, look);
    }
  }

  // ---- DOOM savaş sahnesi (120x40) ----
  const B = { SX: 16, CX: 44, CY: 27, PX: 108, PY: 22, GROUND: 36 };
  class Battle extends Stage {
    constructor(host, o) {
      super(host, 120, 40, Object.assign({}, o, { smooth: true }));
      this.imps = [];
      this.parts = [];
      this.booms = [];
      this.rockets = [];
      this.eggs = [];
      this.balls = [];
      this.spawnT = 0.3;
      this.shotT = 0.9;
      this.chickT = 1.6;
      this.alt = false;
      this.flash = 0;
      this.recoil = 0;
      this.pump = 0;
      this.cut = 0;
      this.trace = null;
    }
    nearest(minX) {
      let best = null;
      for (const im of this.imps) if (im.x > minX && (!best || im.x < best.x)) best = im;
      return best;
    }
    addParts(x, y, n, kind, color) {
      for (let i = 0; i < n; i++) {
        const soul = kind === 'soul';
        this.parts.push({
          kind, x, y,
          vx: (Math.random() - 0.5) * (soul ? 4 : 26),
          vy: soul ? -(4 + Math.random() * 4) : -Math.random() * 18,
          life: 0.5 + Math.random() * 0.6,
          c: color,
        });
      }
    }
    boom(x, y, r) {
      this.booms.push({ x, y, r, t: 0 });
      for (const im of this.imps.slice()) {
        if (Math.hypot(im.x + 7 - x, im.y + 8 - y) < r + 7) this.kill(im);
      }
    }
    kill(im) {
      this.imps = this.imps.filter((i) => i !== im);
      this.addParts(im.x + 7, im.y + 8, 14, 'blood', Math.random() < 0.5 ? '#ff5a1a' : '#a0161a');
      this.addParts(im.x + 7, im.y + 5, 5, 'soul', '#e9e4d0');
    }
    slice(im) {
      this.imps = this.imps.filter((i) => i !== im);
      this.parts.push({ kind: 'half', top: true, x: im.x, y: im.y, vx: -6, vy: -20, life: 1.0, c: '' });
      this.parts.push({ kind: 'half', top: false, x: im.x, y: im.y + 8, vx: 8, vy: -10, life: 1.0, c: '' });
      this.addParts(im.x + 7, im.y + 8, 16, 'blood', '#ff5a1a');
    }
    update(dt) {
      this.t += dt;
      const t = this.t;

      // Portaldan imp çıkışı
      this.spawnT -= dt;
      if (this.spawnT <= 0 && this.imps.length < 3) {
        this.imps.push({ x: B.PX - 6, y: 20, state: 'walk', cd: 1.2 });
        this.addParts(B.PX, B.PY, 8, 'spark', '#ffd23a');
        this.spawnT = 1.6;
      }
      for (const im of this.imps) {
        if (im.x > B.SX + 16) {
          im.x -= 9 * dt;
        } else {
          im.x = B.SX + 16;
          im.state = 'attack';
          im.cd -= dt;
          if (im.cd <= 0) { im.cd = 2.2; this.balls.push({ x: im.x - 1, y: 23, vx: -34 }); }
        }
      }
      // Imp ateş topları
      for (const b of this.balls) b.x += b.vx * dt;
      this.balls = this.balls.filter((b) => {
        if (b.x <= B.SX + 12) { this.addParts(b.x, b.y, 6, 'spark', '#ff6a1a'); return false; }
        return true;
      });

      // Slayer: silah sırası 5 sn'de bir değişir (0 = şotgun, 1 = testere)
      this.shotT -= dt;
      this.pump = Math.max(0, this.pump - dt);
      this.flash = Math.max(0, this.flash - dt);
      this.recoil = Math.max(0, this.recoil - dt * 10);
      this.cut = Math.max(0, this.cut - dt);
      if (this.trace) { this.trace.life -= dt; if (this.trace.life <= 0) this.trace = null; }
      const weapon = Math.floor(t / 5) % 2;
      const near = this.nearest(B.SX + 12);
      if (weapon === 0) {
        // Şotgun yalnız yaklaşan imp'e ateş eder; yeni doğanlar önce yürür
        if (near && near.x < 76 && this.shotT <= 0) {
          this.shotT = 1.0; this.pump = 0.45; this.flash = 0.08; this.recoil = 2.5;
          this.trace = { x1: B.SX + 22, x2: near.x + 7, y: near.y + 7, life: 0.08 };
          this.kill(near);
        }
      } else if (near && near.x < B.SX + 26) {
        this.cut = 0.25;
        this.slice(near);
      }

      // Tavuk: dönüşümlü roket ve yumurta bombası
      this.chickT -= dt;
      if (this.chickT <= 0) {
        const tgt = this.nearest(B.CX + 3);
        if (tgt) {
          this.chickT = 2.0;
          if (this.alt) {
            this.rockets.push({ x: B.CX + 8, y: B.CY + 1, tgt, tx: tgt.x + 7, ty: tgt.y + 8, life: 3, smoke: 0 });
          } else {
            this.eggs.push({ x0: B.CX + 9, y0: B.CY + 1, x1: tgt.x + 7, t: 0, dur: 1.0 });
          }
          this.alt = !this.alt;
        } else {
          this.chickT = 0.25;
        }
      }
      this.rockets = this.rockets.filter((r) => {
        if (this.imps.includes(r.tgt)) { r.tx = r.tgt.x + 7; r.ty = r.tgt.y + 8; }
        const dx = r.tx - r.x, dy = r.ty - r.y, d = Math.hypot(dx, dy);
        r.life -= dt;
        if (d < 2.5 || r.life <= 0) { this.boom(r.x, r.y, 6); return false; }
        const sp = 70 * dt;
        r.x += (dx / d) * sp;
        r.y += (dy / d) * sp;
        r.smoke -= dt;
        if (r.smoke <= 0) {
          r.smoke = 0.05;
          this.parts.push({ kind: 'smoke', x: r.x, y: r.y, vx: -3, vy: -2, life: 0.7, c: '#9a9aa0' });
        }
        return true;
      });
      this.eggs = this.eggs.filter((e) => {
        e.t += dt;
        if (e.t >= e.dur) { this.boom(e.x1, 32, 4); return false; }
        return true;
      });

      // Booms ve parçacıklar
      for (const b of this.booms) b.t += dt;
      this.booms = this.booms.filter((b) => b.t < 0.32);
      for (const p of this.parts) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind !== 'soul') p.vy += 40 * dt;
      }
      this.parts = this.parts.filter((p) => p.life > 0 && p.y < 38);
    }
    draw() { this.drawScaled((ctx, figure) => this.paint(ctx, figure)); }
    paint(ctx, figure) {
      const t = this.t, { SX, CX, CY, PX, PY } = B;
      ctx.clearRect(0, 0, 120, 40);

      // Kızıl taş zemin + lav çatlakları
      for (let x = 0; x < 120; x++) {
        ctx.fillStyle = '#5a1a12'; ctx.fillRect(x, 36, 1, 1);
        ctx.fillStyle = (x * 37) % 23 < 2 ? '#ff6a1a' : '#3a100b';
        ctx.fillRect(x, 37, 1, 3);
      }

      // Portal: dönen turuncu-mor girdap
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2 + t * 1.6;
        const r = 7 + Math.sin(a * 3 + t * 5) * 1.2;
        const col = (i + Math.floor(t * 8)) % 3 === 0 ? '#ffd23a' : i % 2 ? '#ff6a1a' : '#7a2bb0';
        px(ctx, PX + Math.cos(a) * r, PY + Math.sin(a) * r * 1.3, col);
      }
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        if (dx * dx + dy * dy <= 12) px(ctx, PX + dx, PY + dy, '#12040c');
      }

      // İmp'ler
      const f = Math.floor(t * 6) % 2;
      for (const im of this.imps) {
        spr(ctx, IMP_BODY, IMP_PAL, im.x, im.y);
        spr(ctx, IMP_FEET[f], IMP_PAL, im.x, im.y + 13);
      }

      // Slayer (DOOM kostümü): şotgun ya da testere
      const pal = SLAYER_PAL;
      const ky = 19;
      if (figure) figure('knight', null, SX, ky, { mode: 'idle', costume: 'doom' });
      else paintKnight(ctx, SX, ky, pal, 0, true, null, false, null, { s: sekilOf(null, 'doom'), t });
      const gx = SX + 9 - Math.round(this.recoil);
      const hy = ky + 8;
      if (Math.floor(t / 5) % 2 === 0) {
        ctx.fillStyle = '#2b2b30'; ctx.fillRect(gx, hy, 11, 1);
        ctx.fillStyle = '#5a3a22'; ctx.fillRect(gx - 4, hy + 1, 4, 1);
        ctx.fillStyle = '#8a6a3a'; ctx.fillRect(gx + 5 - (this.pump > 0 ? 1 : 0), hy + 1, 2, 1);
        if (this.flash > 0) {
          px(ctx, gx + 12, hy, '#ffd23a'); px(ctx, gx + 13, hy, '#ff6a1a');
          px(ctx, gx + 12, hy - 1, '#ffb000'); px(ctx, gx + 12, hy + 1, '#ffb000');
        }
      } else {
        const vib = this.cut > 0 ? Math.floor(t * 40) % 2 : 0;
        ctx.fillStyle = '#6a6a70'; ctx.fillRect(gx, hy + vib, 9, 1);
        ctx.fillStyle = '#2b2b30'; ctx.fillRect(gx - 3, hy + 1 + vib, 3, 1);
        for (let x = 0; x < 9; x++) {
          ctx.fillStyle = (x + Math.floor(t * 30)) % 2 ? '#d8d8d8' : '#444';
          ctx.fillRect(gx + x, hy - 1 + vib, 1, 1);
        }
      }

      // Cyber-tavuk (kırmızı vizör, beyaz gövde)
      const hb = this.chickT < 0.15 ? 2 : 0;
      if (figure) figure('chicken', null, CX, CY, { mode: 'dance', costume: 'doom' });
      else drawChicken(ctx, CX, CY, Math.floor(t * 4) % 4, hb, true, false);

      // Ateş topları
      for (const b of this.balls) {
        px(ctx, b.x, b.y, '#ff6a1a'); px(ctx, b.x + 1, b.y, '#ff6a1a');
        px(ctx, b.x, b.y + 1, '#ff6a1a'); px(ctx, b.x + 1, b.y + 1, '#ffd23a');
      }
      // Roketler (duman izli)
      for (const r of this.rockets) {
        px(ctx, r.x - 1, r.y, '#ffd23a'); px(ctx, r.x - 2, r.y, '#ff6a1a');
        px(ctx, r.x, r.y, '#f2eee4'); px(ctx, r.x + 1, r.y, '#dc2d28');
      }
      // Yumurta bombaları (yay çizer)
      for (const e of this.eggs) {
        const u = e.t / e.dur;
        const x = e.x0 + (e.x1 - e.x0) * u;
        const y = e.y0 + (32 - e.y0) * u - Math.sin(u * Math.PI) * 16;
        px(ctx, x, y, '#f2eee4'); px(ctx, x + 1, y, '#f2eee4');
        px(ctx, x, y + 1, '#c6c0b4'); px(ctx, x + 1, y + 1, '#c6c0b4');
      }
      // Şotgun izi
      if (this.trace) {
        for (let x = this.trace.x1; x <= this.trace.x2; x += 2) {
          px(ctx, x, this.trace.y + (x % 4 ? 0 : -1), '#ffd23a');
        }
      }
      // Patlamalar: 6 kare
      for (const b of this.booms) {
        const r = Math.min(b.r, 1 + Math.floor(b.t / 0.05));
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > r + 0.3) continue;
          const c = d < r * 0.45 ? '#ffd23a' : d < r * 0.8 ? '#ff6a1a' : '#7a1d0a';
          px(ctx, b.x + dx, b.y + dy, c);
        }
      }
      // Parçalar: kan, ruh, kıvılcım, duman, ikiye bölünmüş imp
      for (const p of this.parts) {
        ctx.globalAlpha = clamp(p.life, 0, 1);
        if (p.kind === 'half') {
          spr(ctx, p.top ? IMP.slice(0, 8) : IMP_BOTTOM, IMP_PAL, p.x, p.y);
        } else {
          px(ctx, p.x, p.y, p.c);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  // ---- Skin önizlemesi (karakter ekranı / kilit ızgarası): 24x24 kendi canvas'ı ----
  // idle: hafif nefes (1 px) ve tavuk ibik sallanması; azaltılmış hareketde statik.
  // locked: koyu siluet (aksesuarsız).
  const PV = 24;
  class Preview extends Stage {
    constructor(host, who, sk, o) {
      super(host, PV, PV, { scale: o.scale, smooth: true });
      this.who = who;
      this.sk = sk;
      this.locked = !!o.locked;
      this.idle = (o.pose || 'idle') === 'idle';
      this.t = 0;
      this.dirty = true;
    }
    anim() { return this.idle && !reducedMotion(); }
    frameCap() { return this.anim() ? 15 : 2; }
    needsDraw() { return this.anim() || this.dirty; }
    update(dt) { if (this.anim()) this.t += dt; }
    draw() {
      this.dirty = false;
      this.drawScaled((ctx, figure) => this.paint(ctx, figure));
    }
    paint(ctx, figure) {
      const t = this.t, anim = this.anim();
      ctx.clearRect(0, 0, PV, PV);
      if (figure) {
        const chicken = this.who === 'chicken';
        if (!chicken) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(7, PV - 1, 11, 1); }
        figure(this.who, this.sk ? this.sk.id : 'klasik', chicken ? 8 : 7, chicken ? 11 : 6, { mode: 'idle', mono: this.locked ? KILIT : null });
        return;
      }
      const bob = anim && Math.floor(t * 1.6) % 2 ? -1 : 0;
      const la = this.locked ? null : accLookFor(this.who, this.sk);
      if (this.who === 'chicken') {
        const base = chickenBase();
        const pal = this.locked ? silPal(base) : mergeSkinPal(base, this.sk);
        const hb = anim && Math.floor(t * 1.2) % 4 === 3 ? 1 : 0;
        drawChicken(ctx, 8, 11 + bob, 0, hb, false, false, { pal, acc: la });
      } else {
        const base = knightBase(false);
        const pal = this.locked ? silPal(base) : mergeSkinPal(base, this.sk);
        const s = sekilOf(this.sk);
        // Şekilli skin: bir sütun sağda (arka parçalara yer), altında ayak gölgesi. Kilitliyken kendi silueti tek renk.
        if (s) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(7, PV - 1, 11, 1); }
        paintKnight(ctx, s ? 7 : 6, 6 + bob, pal, 0, false, la, false, null, { s, t, tek: this.locked ? KILIT : null });
      }
    }
  }

  // Verilen skin kimliğiyle (seçili skin DEĞİL) bir pozda çizer; tuval koordinatları Preview ile aynı.
  // who: 'knight' | 'chicken'. opts: {legFrame (şövalye 0-3 / tavuk 0-3), bob (dikey kayma), headOffset (tavuk kafa 0|1), armless (şövalye sağ kolu gövdeden çıkar; kolu drawPoseArm çizer)}.
  // Aksesuar ve palet skin'den gelir; skin bulunamazsa klasik çizim. 'flip' desteklenmez (görmezden gelinir).
  function drawLook(ctx, who, skinId, x, y, opts) {
    const o = opts || {};
    const w = who === 'chicken' ? 'chicken' : 'knight';
    const sk = skinOf(w, skinId);
    const la = accLookFor(w, sk);
    const bx = Math.round(x), by = Math.round(y + (o.bob | 0));
    if (w === 'chicken') {
      const pal = mergeSkinPal(chickenBase(), sk);
      drawChicken(ctx, bx, by, clamp(o.legFrame | 0, 0, CH_LEGS.length - 1), o.headOffset ? 1 : 0, false, false, { pal, acc: la });
    } else {
      const pal = mergeSkinPal(knightBase(false), sk);
      paintKnight(ctx, bx, by, pal, clamp(o.legFrame | 0, 0, KNIGHT_LEGS.length - 1), false, la, !!o.armless, null, { s: sekilOf(sk), t: 0 });
    }
  }
  function setPaused(v) { paused = !!v; }
  function isPaused() { return paused; }
  // Hareketli katmanların kısa listesi: [{id, kind}] (yalnız ekranda bağlı olanlar). id: oturum içi sayı.
  const layerIdOf = new WeakMap();
  let layerSeq = 0;
  function layerIds() {
    const out = [];
    for (const s of stages) {
      if (!s.host || !s.host.isConnected) continue;
      if (!layerIdOf.has(s)) layerIdOf.set(s, ++layerSeq);
      out.push({ id: 'mascot-' + layerIdOf.get(s), kind: String(s.constructor && s.constructor.name || 'stage').toLowerCase() });
    }
    return out;
  }

  // Tek katmanı duraklat/sürdür: id, layerIds()'ten gelen 'mascot-N'. Dönüş: bulundu mu.
  function setLayerPaused(id, v) {
    layerIds();
    for (const s of stages) {
      if (layerIdOf.has(s) && 'mascot-' + layerIdOf.get(s) === String(id)) { s.userPaused = !!v; return true; }
    }
    return false;
  }

  // Skin önizlemesi. Dönüş: {dispose()}. Tam sayı ölçek (varsayılan 3).
  function preview(hostEl, who, skinId, opts) {
    const o = opts || {};
    if (!hostEl) return { dispose() {} };
    const w = who === 'chicken' ? 'chicken' : 'knight';
    const st = new Preview(hostEl, w, skinOf(w, skinId), {
      scale: Math.max(1, Math.floor(o.scale || 3)),
      pose: o.pose,
      locked: o.locked,
    });
    return { dispose() { st.dispose(); } };
  }
  function setSkins(o) {
    if (!o) return;
    if (typeof o.knight === 'string') skinSel.knight = o.knight;
    if (typeof o.chicken === 'string') skinSel.chicken = o.chicken;
  }
  // Seçilebilir skin kimlikleri; DCSkins yoksa yalnız 'klasik'.
  function skinIds(who) {
    const l = skinList(who === 'chicken' ? 'chicken' : 'knight');
    return l.length ? l.map((s) => s.id) : ['klasik'];
  }

  g.Mascots = {
    Stage,
    Chase,
    Battle,
    chase(host, o) { return new Chase(host, o || {}); },
    // HD kovalamaca: DCSpritesHD yoksa ya da grafik kalitesi Düşük ise eski chase'e düşer (HD sınıfı hiç kurulmaz).
    chaseHD(host, o) {
      const hdOn = !!g.DCSpritesHD && (!g.DCGfx || g.DCGfx.isHigh());
      return hdOn ? new ChaseHD(host, o || {}) : new Chase(host, o || {});
    },
    // Grafik kalitesi ('high' | 'low'): DCGfx'e yazar; dinleyiciler (renderer, vitrin) kendi sahnelerini yeniden kurar.
    setQuality(v) { return g.DCGfx ? g.DCGfx.set(v) : 'high'; },
    battle(host, o) { return new Battle(host, o || {}); },
    // sprites-hd.js'in palet ve aksesuar çözümü (skin sistemi burada kalır).
    _hd: {
      palFor(who, skinId, costume) {
        const w = who === 'chicken' ? 'chicken' : 'knight';
        if (costume === 'doom') return w === 'chicken' ? chickenPal(true, false) : knightPal(true, false);
        if (costume === 'xmas') return w === 'chicken' ? chickenPal(false, true) : knightPal(false, true);
        const sk = skinId == null ? curSkin(w) : skinOf(w, skinId);
        // Tema kostümü: skin korunur, yalnız tema anahtarları (sprites-hd costumePal) uyarlanır.
        if (costume && (costume === 'ultima' || TEMA_ZEMIN[costume]) && g.DCSpritesHD) {
          const base = w === 'chicken' ? mergeSkinPal(chickenBase(), sk) : mergeSkinPal(knightBase(false), sk);
          return g.DCSpritesHD.costumePal(costume, w, base);
        }
        return w === 'chicken' ? mergeSkinPal(chickenBase(), sk) : mergeSkinPal(knightBase(false), sk);
      },
      // Şövalye şeklinin skin kimliği (bilinmeyen kimlik: klasik). Tavukta şekil yok.
      sekilFor(who, skinId) {
        if (who === 'chicken') return null;
        const sk = skinId == null ? curSkin('knight') : skinOf('knight', skinId);
        return sk ? sk.id : 'klasik';
      },
      accFor(who, skinId, costume) {
        const w = who === 'chicken' ? 'chicken' : 'knight';
        if (costume && costume !== 'ultima' && !TEMA_ZEMIN[costume]) return null;
        const sk = skinId == null ? curSkin(w) : skinOf(w, skinId);
        const la = costumeAcc(w, sk, costume);
        return la ? { ox: la.e.ox, oy: la.e.oy, rows: la.e.rows, back: la.e.back, pal: la.accPal } : null;
      },
    },
    setSpeed(v) { globalSpeed = v; },
    setUserSpeed(v) { userSpeed = Number.isFinite(v) && v > 0 ? v : 1; },
    // Düzen: host elemanına bağlı sahneleri dondur (p=true: döngü atlar, son kare kalır).
    setHostPaused(hostEl, p) {
      if (!hostEl) return;
      for (const s of stages) if (s.host === hostEl) s.frozen = !!p;
    },
    setSkins,
    skinIds,
    preview,
    drawLook,
    drawPoseArm,
    anchors,
    setPaused,
    setLayerPaused,
    isPaused,
    layerIds,
    refreshTheme,
    _sprites: { KNIGHT_TOP, KNIGHT_LEGS, CH_HEAD, CH_BODY, CH_LEGS, CYBER_HEAD, HEAD_BOB, IMP, IMP_FEET },
    // Kılıç geometrisi ve geliştirici yardımcıları (testler ve sprites-hd drift kontrolü; uygulamada gerekmez).
    _swordPose: swordPose,
    _swordSource: swordSource,
    _drawKnightSword: drawKnightSword,
  };
})(window);
