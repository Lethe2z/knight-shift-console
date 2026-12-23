'use strict';
// Despot teması: sahneyle ortak çizimler (yönetici yüzü, etobur lahana, insancıklar) ve hareketli kareler. Özgün çizim.
// Sahne üreticisi (araclar/piksel-tema/despot.js) ile tarayıcı (theme-monsters.js katmanları) AYNI kodu kullanır.
// Saf çizim: hedef 't' yalnız px(x, y, renk), kutu(x, y, w, h, renk), sprite ve daire bilir. DOM ve rastgelelik yok.
(function (g) {
  'use strict';

  const SAHNE_W = 640, SAHNE_H = 360, ZEMIN_Y = 283; // ZEMIN_Y: maskotların bastığı çizgi
  // Ekran yüzü ve lahana ağzı: theme-despot-figurler.js aynı konumlara hareketli kareleri basar.
  const CAM = ['#0f2f3a', '#133a46']; // ana ekran camı
  const YUZ = { x: 160, y: 140, w: 74, h: 50 };
  const LAHANA = { x: 462, y: 214 };

  const R = {
    g0: '#140b19', g1: '#1e1226', g2: '#2a1a34', g3: '#382544', g4: '#4b3458', g5: '#66496f',
    z0: '#1b2038', z1: '#262e4e', z2: '#334066', z3: '#43557e', z4: '#5a7098',
    y0: '#0f2a2c', y1: '#184240', y2: '#22604f', y3: '#35835a', y4: '#5cb068', y5: '#a5d97a',
    p0: '#6e2348', p1: '#a83a5e', p2: '#e8607a', p3: '#ff9a9c', p4: '#ffd0bd',
    c0: '#17464f', c1: '#2b8290', c2: '#5fd4d6', c3: '#c8fff2',
    a0: '#8a4a34', a1: '#d8804a', a2: '#ffb870', a3: '#ffe6c0', k: '#100812',
  };

  const INSAN_PAL = { k: R.k, p: R.p2, l: R.p3, d: R.p1, w: '#e6edf2', s: '#9fb0c4', e: '#66789a', c: R.c2, C: R.c1, a: R.a2, A: R.a1, o: R.a0, y: R.y4, Y: R.y3, v: '#8d6bb0', V: '#5a3f7c', t: '#f7f0df', b: '#4a63ac', B: '#33457c' };
  // İnsancıklar (en çok 16x15): kendi silahlarıyla, hepsi farklı duruşta.
  const INSAN = {
    simit: ['...oaao.......', '..oa..ao..ll..', '..a.oa.a.lppl.', '..oaooao.lppl.', '...oaao...pp..', '......ld.dppp.', '.......pppppp.', '........dpppd.', '.........ppp.d', '.........ppp..', '.........p.pp.', '........pp..p.', '........p...pp', '.......dd...d.'],
    buzdolabi: ['.wwwwww.......', '.wsssse..ll...', '.wsssse.lppl..', '.wskssepppld..', '.wsksse.dpp...', '.eeeeeeppppd..', '.wsssse.pppd..', '.wskssepppp...', '.wsksse..ppp..', '.wsssse..pdp..', '.wsssse.pp.pp.', '.wsssse.p...p.', '.eeeeee.d...dd'],
    kilicli: ['.............s', '....ll......ss', '...lppl....sw.', '...lppk...sw..', '....pp...sw...', '..dpppp.sw....', '.d.pppppo.....', '.d.pppd.......', '...bbbb.......', '...bb.bb......', '..pp...p......', '..p....pp.....', '.dd.....d.....'],
    okcu: ['....ll..a.....', '...lppl..a....', '...lppk...a...', '....pp....a...', '...pppppppwwwt', '..dppp....a...', '..dppp...a....', '...VVV..a.....', '...VVVV.......', '...p..p.......', '..pp..pp......', '..p....p......', '.dd....d......'],
    buyucu: ['....v.........', '...vvv........', '..vVvvv...c...', '.VVVVVVV.ccc..', '...lppk...c...', '...lppl...o...', '..vVpVv...o...', '.vvvVvvvpppo..', '.p.vVv....o...', '...vVvv...o...', '..vvVvv...o...', '..vvVvvv..o...', '..dd..dd..o...'],
    kacan: ['p...ll...p....', '.p.lppl.p.....', '.d.lkkl.d.....', '..d.pp.d......', '...pppp.......', '...dppp.......', '...pppp.......', '...wwww.......', '..ppw.pp......', '.dp....pp.....', 'dd......pd....', '.........d....'],
    yatan: ['..............', '........ll....', '.pppppplppl...', 'ddpwwppplppk..', '..d.p..d.ll...'],
  };

  // Tek yaprak: sivri uç, damar, üst kenar ışığı
  function yaprak(t, x, y, boy, aci, ton) {
    const c = Math.cos(aci), s = Math.sin(aci), en = boy * 0.36;
    for (let u = 0; u <= boy; u += 0.5) {
      const g = en * Math.sin(Math.pow(u / boy, 0.75) * Math.PI);
      for (let v = -g; v <= g; v += 0.5) {
        const px = x + c * u - s * v, py = y + s * u + c * v;
        const isik = (-s * u * 0.2 - c * v) / en;
        t.px(px, py, Math.abs(v) < 0.4 && u < boy * 0.85 ? ton[0] : isik > 0.45 ? ton[3] : isik > -0.25 ? ton[2] : ton[1]);
      }
    }
  }
  const TON = [[R.y0, R.y1, R.y2, R.y3], [R.y1, R.y2, R.y3, R.y4], [R.k, R.y0, R.y1, R.y2]];

  // Ekran kasası: çerçeve, iç gölge, tarama çizgili cam
  function ekran(t, x, y, w, h, cam, cam2) {
    t.kutu(x - 4, y - 4, w + 8, h + 9, R.k); t.kutu(x - 3, y - 3, w + 6, h + 6, R.g4); t.kutu(x - 3, y - 3, w + 6, 1, R.g5); t.kutu(x - 3, y + h + 1, w + 6, 2, R.g3);
    t.kutu(x - 1, y - 1, w + 2, h + 2, R.k);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if ((i === 0 || i === w - 1) && (j === 0 || j === h - 1)) continue;
      t.px(x + i, y + j, j % 3 === 0 ? cam2 : cam);
    }
  }

  // Yönetici yüzü (kare: 0 sırıtma, 1 göz kırpma, 2 kahkaha). Yerel koordinat: YUZ kutusunun sol üstü.
  function yuz(t, x, y, kare) {
    const ic = R.c2, pr = R.c3, ko = R.c1;
    // Çatık, içe eğik gözler
    for (const s of [-1, 1]) {
      const gx = x + 37 + s * 17;
      for (let i = -10; i <= 10; i++) {
        const ust = y + 13 + Math.round(-s * i * 0.42);
        const h = kare === 1 ? 2 : Math.max(0, Math.round(9 - Math.abs(i) * 0.5));
        for (let j = 0; j < h; j++) t.px(gx + i, ust + j + (kare === 1 ? 4 : 0), j === 0 ? pr : ic);
      }
      if (kare !== 1) { t.kutu(gx - s * 3 - 2, y + 14, 4, 6, R.k); t.px(gx - s * 3 - 1, y + 15, R.p3); t.px(gx - s * 3, y + 15, R.p2); }
      for (let i = -11; i <= 11; i++) t.kutu(gx + i, y + 8 + Math.round(-s * i * 0.42), 1, 2, ko);
    }
    // Zikzak dişli geniş sırıtış
    const ac = kare === 2 ? 5 : 0;
    for (let i = -27; i <= 27; i++) {
      const yay = Math.round(9 * (1 - (i / 27) * (i / 27))), ust = y + 27 + Math.round(yay * 0.45), alt = y + 30 + yay + ac;
      for (let j = ust; j <= alt; j++) t.px(x + 37 + i, j, R.c0);
      const dis = 3 - Math.abs(((i + 270) % 6) - 3);
      for (let j = 0; j <= dis && ust + j <= alt; j++) { t.px(x + 37 + i, ust + j, pr); t.px(x + 37 + i, alt - j, ic); }
      t.px(x + 37 + i, ust - 1, ic); t.px(x + 37 + i, alt + 1, ko);
    }
  }

  // Etobur lahana (ac: çene açıklığı 0..3). cx: orta, ty: taban. govde: yalnız hareketli kısım (dış yaprak ve gölge sahnede kalır).
  function lahana(t, cx, ty, ac, govde) {
    const kat = (dx, dy, rx, ry, ton, faz) => {
      for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) {
        const a = Math.atan2(j / ry, i / rx), dal = 1 + 0.05 * Math.sin(a * 9 + faz) + 0.03 * Math.sin(a * 17);
        const d = Math.hypot(i / rx, j / ry) / dal;
        if (d > 1) continue;
        const damar = Math.abs(Math.sin(a * 5 + faz)) < 0.07 + (1 - d) * 0.05;
        const is = -(j / ry) * 0.7 - (i / rx) * 0.35;
        t.px(cx + dx + i, ty + dy + j, d > 0.93 ? ton[3] : damar ? ton[3] : is > 0.3 ? ton[2] : is > -0.25 ? ton[1] : ton[0]);
      }
    };
    // Yer gölgesi ve dış yapraklar
    if (!govde) for (let j = -7; j <= 7; j++) for (let i = -66; i <= 66; i++) if (Math.hypot(i / 66, j / 7) < 1) t.px(cx + i, ty + 14 + j, R.z0);
    if (!govde) for (const [a, b, u] of [[3.0, 60, 0], [-2.75, 64, 1], [0.12, 60, 0], [-0.4, 64, 1], [2.75, 48, 1], [0.45, 48, 1]]) yaprak(t, cx + Math.cos(a) * 14, ty + 2 + Math.sin(a) * 6, b, a, TON[u]);
    kat(-26, -12, 26, 28, [R.y0, R.y1, R.y2, R.y3], 1);
    kat(26, -12, 26, 28, [R.y0, R.y1, R.y2, R.y3], 2);
    kat(0, -34 - ac, 36, 26, [R.y1, R.y2, R.y3, R.y4], 0.4);
    kat(0, -8, 42, 22, [R.y1, R.y2, R.y3, R.y4], 2.2);
    // Ağız: koyu boğaz, dil, dişler
    const my = ty - 22, mw = 33, mh = 12 + ac * 2;
    for (let j = -mh; j <= mh; j++) for (let i = -mw; i <= mw; i++) {
      const d = Math.hypot(i / mw, j / mh);
      if (d <= 1.1) t.px(cx + i, my + j, d > 1 ? R.p0 : d > 0.86 ? R.p1 : d > 0.62 ? '#4a1636' : R.k);
    }
    for (let i = -17; i <= 17; i++) { const yy = my + mh * 0.38 + Math.abs(i) * 0.12, h = 5 + Math.round(Math.sqrt(Math.max(0, 289 - i * i)) * 0.14); t.kutu(cx + i, yy, 1, h, Math.abs(i) < 1 ? R.p1 : R.p2); t.px(cx + i, yy, R.p3); }
    for (let k = -5; k <= 5; k++) for (const s of [-1, 1]) {
      const x0 = cx + k * 6, kenar = mh * Math.sqrt(Math.max(0, 1 - Math.pow((k * 6) / mw, 2))), b = (Math.abs(k) % 2 ? 8 : 6) - (Math.abs(k) > 4 ? 3 : 0);
      for (let j = 0; j < b; j++) { const g = Math.round((1 - j / b) * 2.4); for (let i = -g; i <= g; i++) t.px(x0 + i, my + s * (kenar - j + 1), i === g && g > 0 ? '#b7a4ae' : j < 2 ? '#e8d6cf' : '#fff6e6'); }
    }
    // Küçük kızgın gözler (yaprak kıvrımında)
    for (const [ex, r] of [[-17, 4], [15, 5]]) { const ey = ty - 45 - ac; t.daire(cx + ex, ey, r + 1, R.y0); t.daire(cx + ex, ey, r, (i, j) => (i + j < -r * 0.6 ? '#fff8c8' : R.a2)); t.kutu(cx + ex - 1, ey - 1, 2, r, R.k); for (let i = -r - 1; i <= r + 1; i++) t.kutu(cx + ex + i, ey - r + Math.round(ex < 0 ? i * 0.45 : -i * 0.45), 1, 2, R.y1); }
    // Salya
    t.kutu(cx - 14, my + mh - 1, 1, 7, R.y5); t.px(cx - 14, my + mh + 7, R.y5); t.kutu(cx + 19, my + mh - 3, 1, 5, R.y5);
  }


  // ---- Hareketli kareler: her kare bir kez [x, y, w, renk] şeritlerine çevrilir, sonra yalnız dolgu basılır ----
  function serit(ciz) {
    const m = new Map();
    const px = (x, y, c) => m.set(Math.round(y) * 4096 + Math.round(x) + 512, c);
    const t = {
      px,
      kutu(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); },
      daire(cx, cy, r, f) { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r + r * 0.6) { const c = typeof f === 'function' ? f(i, j) : f; if (c) px(cx + i, cy + j, c); } },
      sprite(x, y, rows, pal, ayna) { rows.forEach((s, j) => [...s].forEach((ch, i) => { if (pal[ch]) px(x + (ayna ? s.length - 1 - i : i), y + j, pal[ch]); })); },
    };
    ciz(t);
    const out = [];
    for (const k of [...m.keys()].sort((a, b) => a - b)) {
      const y = Math.floor(k / 4096), x = k % 4096 - 512, c = m.get(k), s = out[out.length - 1];
      if (s && s[1] === y && s[0] + s[2] === x && s[3] === c) s[2]++; else out.push([x, y, 1, c]);
    }
    return out;
  }
  const kasa = {};
  const kare = (ad, ciz) => kasa[ad] || (kasa[ad] = serit(ciz));
  function bas(ctx, seritler, dx, dy) { for (const [x, y, w, c] of seritler) { ctx.fillStyle = c; ctx.fillRect(x + dx, y + dy, w, 1); } }
  const mod = (a, n) => ((a % n) + n) % n;

  // Yönetici: çoğu zaman sahnedeki sırıtışıyla durur; arada göz kırpar, 11 sn'de bir kahkaha atar.
  const YUZ_TUR = 11;
  function yuzKare(t) {
    const u = mod(t, YUZ_TUR);
    if ((u > 2.2 && u < 2.36) || (u > 5.1 && u < 5.26) || (u > 5.4 && u < 5.52)) return 1;
    return u > 7.6 && u < 9.4 ? (Math.floor((u - 7.6) / 0.15) % 2 ? 0 : 2) : 0;
  }
  // Lahana: 7 sn'de bir iki kez ısırır.
  const ISIR_TUR = 7, ISIR = [1, 2, 3, 3, 1, 0, 2, 3, 3, 1];
  function lahanaKare(t) { const u = mod(t, ISIR_TUR) - 4; return u < 0 ? 0 : ISIR[Math.floor(u / 0.11)] || 0; }
  const DUVAR_UST = 134, DUVAR_ALT = 236;
  function duvarCiz(ctx, t) {
    const y = yuzKare(t), a = lahanaKare(t);
    if (y) bas(ctx, kare('yuz' + y, (h) => { for (let j = 0; j < YUZ.h; j++) h.kutu(1, j, YUZ.w - 2, 1, j % 3 === 0 ? CAM[1] : CAM[0]); yuz(h, 0, 0, y); }), YUZ.x, YUZ.y - DUVAR_UST);
    if (a) bas(ctx, kare('lahana' + a, (h) => lahana(h, 100, 80, a, true)), LAHANA.x - 100, LAHANA.y - 80 - DUVAR_UST);
  }

  // Kaçış: üç insancık önde, dişli yavru lahana zıplayarak peşlerinde. 26 sn'de bir soldan sağa geçerler.
  const KOS = [
    ['p..ll....p...', '.plppl..p....', '..lkkl.d.....', '...pp.d......', '..pppp.......', '..dppp.......', '..wwww.......', '..ppwpp......', '.pp...pp.....', 'dp.....p.....', 'd......dd....'],
    ['..ll...p.....', '.lppl.p......', 'plkklp.......', '.dppp........', '.dpppp.......', '..dppp.......', '..wwww.......', '..dpp........', '..dpp........', '...pp........', '...ddd.......'],
  ];
  const YAVRU = [
    ['....y..Y......', '.Yyyyyyyy.....', 'YyyyyyyyyyY...', 'yyakyyyakyy...', 'yyyyyyyyyyy...', 'ywkwkwkwkwy...', 'Ykdddddddky...', 'Ywkwkwkwkwy...', '.Yyyyyyyyy....', '..YY...YY.....'],
    ['....y..Y......', '.Yyyyyyyy.....', 'YyyyyyyyyyY...', 'yyakyyyakyy...', 'yyyyyyyyyyy...', 'Ywwwwwwwwwy...', 'Yyyyyyyyyyy...', '.Yyyyyyyyy....', '..YY...YY.....'],
  ];
  const KOS_TUR = 26, KOS_SURE = 15, KOS_UST = 222, KOS_ALT = 249, KOS_EN = 120;
  // Geçiş yolu: 0..1 (ekranda değilse -1)
  function kosU(t) { const u = mod(t, KOS_TUR); return u < KOS_SURE ? u / KOS_SURE : -1; }
  function kosCiz(ctx, t, durgun) {
    const u = durgun ? 0.35 : kosU(t);
    if (u < 0) return;
    const x0 = Math.round(-KOS_EN + u * (SAHNE_W + KOS_EN)), taban = KOS_ALT - KOS_UST - 3;
    const golge = (x, w) => { ctx.fillStyle = R.z0; ctx.fillRect(x, taban + 1, w, 1); };
    [[92, 0], [68, 0.09], [46, 0.17]].forEach(([dx, faz]) => {
      const k = Math.floor((t + faz) / 0.13) % 2, rows = KOS[k];
      golge(x0 + dx + 1, 8);
      bas(ctx, kare('kos' + k, (h) => h.sprite(0, 0, rows, INSAN_PAL)), x0 + dx, taban - rows.length + 1 - k);
    });
    const z = durgun ? 0 : Math.abs(Math.sin(t * 6)), k = z > 0.45 ? 0 : 1, rows = YAVRU[k];
    golge(x0 + 6, 10);
    bas(ctx, kare('yavru' + k, (h) => h.sprite(0, 0, rows, INSAN_PAL)), x0 + 5, taban - rows.length + 1 - Math.round(z * 7));
  }

  const api = { SAHNE_W, SAHNE_H, ZEMIN_Y, CAM, YUZ, LAHANA, R, INSAN, INSAN_PAL, TON, KOS, YAVRU, yaprak, ekran, yuz, lahana,
    DUVAR_UST, DUVAR_ALT, KOS_UST, KOS_ALT, KOS_TUR, KOS_SURE, YUZ_TUR, ISIR_TUR, yuzKare, lahanaKare, kosU, duvarCiz, kosCiz };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DespotFigurler = api;
})(typeof window !== 'undefined' ? window : globalThis);
