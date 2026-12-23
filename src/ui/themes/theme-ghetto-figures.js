'use strict';
// Ghetto teması figürleri (özgün piksel çizim, kod üretir): yayalar, ateş başındakiler, artçılı klasik motorlar.
// Koordinatlar sahne pikselidir (960x540; tools/pixel-themes/ghetto.js ile ortak). İki ayrı derinlik şeridi vardır ve dikeyde kesişmez:
//   sokak şeridi  y [SOKAK_UST, SOKAK_ALT)  -> insanlar, varil (arkadaki üst kaldırım)
//   yol şeridi    y [YOL_UST, YOL_ALT)      -> motorlar (öndeki yol)
// Yayalar ayrıca yalnız iki geçit ağzı arasında yürür (BOLGELER); sabit duranların alanına (SABIT) girmez.
(function (g) {
  const SAHNE_W = 960, SAHNE_H = 540;
  const SOKAK_Y = 374, YOL_Y = 413;                       // ayak / tekerlek tabanı
  const SOKAK_UST = 318, SOKAK_ALT = 375, YOL_UST = 375, YOL_ALT = 418;
  const BOLGELER = Object.freeze([Object.freeze({ a: 149, b: 365 }), Object.freeze({ a: 492, b: 708 })]);
  const VARIL_X = 428;
  const DONGU_S = 1800;                                   // programlar 30 dakikada bir başa döner
  const KONTUR = '#1a1030';

  const mod = (a, n) => ((a % n) + n) % n;
  function rng(seed) { // tekrarlanabilir (mulberry32)
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  function kar(a, b, u) { const p = rgb(a), q = rgb(b); return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * u).toString(16).padStart(2, '0')).join(''); }
  const koyu = (c) => kar(c, KONTUR, 0.38), acik = (c) => kar(c, '#ffd9a0', 0.36);

  // ---- Küçük çizim kafesi ----
  class Kafes {
    constructor(w, h) { this.w = w; this.h = h; this.d = new Array(w * h).fill(null); }
    px(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c; }
    al(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : null; }
    kutu(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c); }
    // Kalın uzuv: r yarıçaplı kapsül; sol/üst kenar açık, sağ/alt kenar koyu isteğe bağlı
    uzuv(x0, y0, x1, y1, r, c) {
      const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy || 1;
      for (let y = Math.floor(Math.min(y0, y1) - r); y <= Math.max(y0, y1) + r; y++) for (let x = Math.floor(Math.min(x0, x1) - r); x <= Math.max(x0, x1) + r; x++) {
        const u = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L));
        if (Math.hypot(x - x0 - dx * u, y - y0 - dy * u) <= r) this.px(x, y, c);
      }
    }
    satirlar(x, y, rows, pal) { rows.forEach((s, j) => { for (let i = 0; i < s.length; i++) if (pal[s[i]]) this.px(x + i, y + j, pal[s[i]]); }); }
    // Dış hat: dolu piksellerin 4-komşusu
    kontur(c) {
      const e = this.d.slice();
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        if (e[y * this.w + x]) continue;
        const v = (i, j) => (i >= 0 && j >= 0 && i < this.w && j < this.h ? e[j * this.w + i] : null);
        if (v(x - 1, y) || v(x + 1, y) || v(x, y - 1) || v(x, y + 1)) this.d[y * this.w + x] = c;
      }
      return this;
    }
    // Kenar ışığı: ışığa bakan dış kenar ısınır (yon: ışık +x tarafındaysa 1)
    kenar(yon, renk, guc) {
      const e = this.d.slice();
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        const c = e[y * this.w + x]; if (!c || c === KONTUR) continue; // göz ve çizgiler koyu kalır
        const k = e[y * this.w + x + yon], k2 = e[y * this.w + x + 2 * yon];
        if (!k || x + yon < 0 || x + yon >= this.w) this.d[y * this.w + x] = kar(c, renk, guc); else if (!k2) this.d[y * this.w + x] = kar(c, renk, guc * 0.45);
      }
      return this;
    }
    // Yatay koşular: [x, y, genişlik, renk]; ayna = sola bakan
    kosular(ayna) {
      const out = [];
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w;) {
        const c = this.d[y * this.w + x]; let n = 1;
        while (x + n < this.w && this.d[y * this.w + x + n] === c) n++;
        if (c) out.push([ayna ? this.w - x - n : x, y, n, c]);
        x += n;
      }
      return Object.freeze(out);
    }
  }
  const iki = (k) => Object.freeze({ w: k.w, h: k.h, sag: k.kosular(false), sol: k.kosular(true) });
  function bas(ctx, s, x, y, yon) { for (const r of yon < 0 ? s.sol : s.sag) { ctx.fillStyle = r[3]; ctx.fillRect(x + r[0], y + r[1], r[2], 1); } }

  // ---- İnsan ----
  const KISI_W = 26, KISI_H = 32;
  // Diz (ters kinematik): kalça-ayak arası, diz öne bükülür
  function diz(hx, hy, fx, fy, a, b, yon) {
    const dx = fx - hx, dy = fy - hy, d = Math.min(a + b - 0.01, Math.hypot(dx, dy)), u = (a * a - b * b + d * d) / (2 * d), v = Math.sqrt(Math.max(0, a * a - u * u));
    return [hx + (dx / d) * u + (dy / d) * v * yon, hy + (dy / d) * u - (dx / d) * v * yon];
  }
  function bacak(k, hx, hy, fx, fy, c, ayk, ten, kisa, boy) {
    const [kx, ky] = diz(hx, hy, fx, fy, boy || 6.1, boy || 6.2, 1);
    k.uzuv(kx, ky, fx, fy - 0.6, 1, kisa ? ten : c); k.uzuv(hx, hy, kx, ky, 1.5, c);
    k.kutu(Math.round(fx) - 1, Math.round(fy), 4, 1, ayk); k.kutu(Math.round(fx) - 1, Math.round(fy) + 1, 5, 1, kar(ayk, '#ffffff', 0.45));
  }
  // Kafa: yandan; saç / kep / hasır şapka / bere / uzun saç / kapüşon
  function kafa(k, x, y, o) {
    const t = o.ten, s = koyu(t), h = o.sac, hi = kar(h, '#ffc27a', 0.28), e = o.bas || '#cc4a42', ei = acik(e), ed = koyu(e);
    const pal = { t, s, h, i: hi, e, E: ei, d: ed, g: '#1a1030' };
    const YUZ = ['.ttttt.', '.tttgt.', 'sttttts', '.stttt.', '..sst..'];
    k.satirlar(x - 3, y - 1, YUZ, pal);
    if (o.tip === 'kep') k.satirlar(x - 4, y - 4, ['..eEEe...', '.eeEEee..', '.eeeeeedd', '.hh......', '.hs......'], pal);
    else if (o.tip === 'hasir') k.satirlar(x - 6, y - 5, ['....eEEe....', '...eeEEee...', '...dddddd...', '.eEEEEEEEEe.', '...hh.......', '...hs.......'], pal);
    else if (o.tip === 'bere') k.satirlar(x - 4, y - 5, ['...EE....', '..eeEEe..', '.eeeeEEe.', '.dEdEdEd.', '.hh......', '.hs......'], pal);
    else if (o.tip === 'uzun') k.satirlar(x - 5, y - 4, ['...hiih...', '..hhiihh..', '..hhhhhh..', '.hhhh.....', '.hhh......', '.hhh......', '.hhih.....', '..hh......'], pal);
    else if (o.tip === 'topuz') k.satirlar(x - 6, y - 4, ['....hiih...', '.hh.hiihh..', 'hihhhhhhh..', '.hh.hh.....', '....h......'], pal);
    else if (o.tip === 'kapsonlu') k.satirlar(x - 5, y - 5, ['...eEEe...', '..eeEEEe..', '.eeeeeeee.', '.eeed.....', '.eed......', '.eed......', '.eeed.....', '..eeeee...'], pal);
    else k.satirlar(x - 4, y - 4, ['..hiih...', '.hhhiih..', '.hhhhhh..', '.hh......', '.hs......'], pal);
  }
  // Gövde ve kollar. el/arka: [dx, dy] el konumu (omuza göre)
  function kol(k, sx, sy, el, c, ten, kisa) {
    const [ex, ey] = diz(sx, sy, sx + el[0], sy + el[1], 4.4, 4.6, -1);
    k.uzuv(ex, ey, sx + el[0], sy + el[1], 0.8, kisa ? ten : c); k.uzuv(sx, sy, ex, ey, 1.1, c); k.kutu(Math.round(sx + el[0]), Math.round(sy + el[1]), 2, 2, ten);
  }
  function govde(k, x, y, o) { // x: orta, y: omuz üstü; 9 satır
    const c = o.ust, i = acik(c), d = koyu(c);
    k.satirlar(x - 4, y, ['..dcci..', '.dccccci', '.dccccci', '.dccccci', '.dcccci.', '.dcccci.', '.dcccci.', '.dcccci.', '.dcccci.'], { c, i, d });
    if (o.cizgi) { k.kutu(x - 2, y + 3, 5, 1, o.cizgi); k.kutu(x - 2, y + 5, 5, 1, o.cizgi); }
    if (o.yelek) { k.kutu(x - 3, y + 1, 3, 8, o.yelek); k.kutu(x + 2, y + 1, 1, 8, o.yelek); }
  }
  // Yürüyüş: f 0..7. Ayak yerde sabit kayar (duruş 10 px), havada kavisle döner: bir döngü 20 px yol.
  const ADIM = 20, KARE = 8;
  function yuruyen(o, f) {
    const k = new Kafes(KISI_W, KISI_H), cx = 12, p = f / KARE;
    const ayak = (q) => { q = mod(q, 1); return q < 0.5 ? [5 - q * 20, 0] : [-5 + (q - 0.5) * 20, -Math.sin((q - 0.5) * 2 * Math.PI) * 3.2]; };
    const [ax, ay] = ayak(p), [bx, by] = ayak(p + 0.5), alcal = Math.abs(ax) > 3.5 ? 1 : 0, hy = 18 + alcal, oy = 9 + alcal, sal = -ax * 0.72;
    kol(k, cx, oy + 1, [-sal + 1, 7.4], koyu(o.ust), koyu(o.ten), o.kisaKol);
    bacak(k, cx, hy, cx + bx, KISI_H - 2 + by, koyu(o.alt), koyu(o.ayk), koyu(o.ten), o.sort);
    if (o.canta === 'sirt') { k.kutu(cx - 7, oy + 1, 4, 8, o.cantaRenk); k.kutu(cx - 7, oy + 1, 4, 1, acik(o.cantaRenk)); k.kutu(cx - 7, oy + 5, 3, 3, koyu(o.cantaRenk)); }
    bacak(k, cx, hy, cx + ax, KISI_H - 2 + ay, o.alt, o.ayk, o.ten, o.sort);
    govde(k, cx, oy, o);
    if (o.etek) { for (let j = 0; j < 9; j++) { const w = 3 + j * 0.42, kay = Math.round((ax > 0 ? 1 : -1) * j * 0.08); for (let i = -Math.floor(w); i <= w; i++) k.px(cx + i + kay, hy - 1 + j, i > w - 1.5 ? acik(o.ust) : (i + (f >> 1)) % 3 === 0 && j > 3 ? koyu(o.ust) : o.ust); } k.kutu(cx - 3, hy - 1, 6, 1, o.cizgi || koyu(o.ust)); }
    kol(k, cx, oy + 1, [sal + 1, 7.4], o.ust, o.ten, o.kisaKol);
    const ex = Math.round(cx + sal + 1), ey = oy + 9;
    if (o.canta === 'file') { k.kutu(ex - 2, ey + 1, 6, 6, o.cantaRenk); k.kutu(ex - 2, ey + 1, 1, 6, acik(o.cantaRenk)); k.kutu(ex + 3, ey + 2, 1, 5, koyu(o.cantaRenk)); k.px(ex - 1, ey, '#7fae4a'); k.px(ex + 1, ey, '#e8823c'); k.px(ex + 2, ey - 1, '#7fae4a'); }
    if (o.canta === 'omuz') { k.uzuv(cx + 1, oy + 1, cx - 3, hy - 1, 0.5, koyu(o.cantaRenk)); k.kutu(cx - 6, hy - 3, 5, 5, o.cantaRenk); k.kutu(cx - 6, hy - 3, 5, 1, acik(o.cantaRenk)); }
    kafa(k, cx, 5 + alcal, o);
    return k.kontur(KONTUR);
  }
  // Ayakta: el = ön el, el2 = arka el; bas = kafa kayması; f nefes
  function ayakta(o, p) {
    const k = new Kafes(KISI_W, KISI_H), cx = 12, n = p.nefes || 0, oy = 9 + n, hy = 19;
    kol(k, cx, oy + 1, p.el2, koyu(o.ust), koyu(o.ten), o.kisaKol);
    bacak(k, cx, hy, cx - 2.4, KISI_H - 2, koyu(o.alt), koyu(o.ayk), koyu(o.ten), o.sort, 5.7); bacak(k, cx + 0.5, hy, cx + 2, KISI_H - 2, o.alt, o.ayk, o.ten, o.sort, 5.62);
    k.kutu(cx - 3, 17, 6, 3, o.alt); govde(k, cx, oy, o);
    if (o.etek) for (let j = 0; j < 9; j++) { const w = 3 + j * 0.36; for (let i = -Math.floor(w); i <= w; i++) k.px(cx + i, hy - 1 + j, i > w - 1.5 ? acik(o.ust) : i % 3 === 0 && j > 3 ? koyu(o.ust) : o.ust); }
    kol(k, cx, oy + 1, p.el, o.ust, o.ten, o.kisaKol);
    kafa(k, cx + (p.bas || 0), 5 + n + (p.egik || 0), o);
    return k;
  }
  // Kasada oturan
  function oturan(o, p) {
    const k = new Kafes(KISI_W, KISI_H), cx = 9, n = p.nefes || 0, oy = 14 + n;
    k.kutu(3, 24, 12, 8, '#9a5c34'); k.kutu(3, 24, 12, 1, '#d8904e'); k.kutu(3, 27, 12, 1, '#5a3028'); k.kutu(3, 30, 12, 1, '#5a3028'); k.kutu(3, 24, 1, 8, '#c07a42'); k.kutu(14, 24, 1, 8, '#5a3028');
    kol(k, cx + 1, oy + 1, p.el2, koyu(o.ust), koyu(o.ten), o.kisaKol);
    k.uzuv(cx, 22.5, cx + 7, 22, 1.4, koyu(o.alt)); k.uzuv(cx + 7, 22, cx + 7, 29, 1, koyu(o.alt)); k.kutu(cx + 6, 30, 4, 2, koyu(o.ayk));
    k.uzuv(cx, 23, cx + 6, 23, 1.5, o.alt); k.uzuv(cx + 6, 23, cx + 5, 29, 1, o.alt); k.kutu(cx + 4, 30, 5, 1, o.ayk); k.kutu(cx + 4, 31, 5, 1, kar(o.ayk, '#ffffff', 0.4));
    govde(k, cx, oy, o); kol(k, cx + 1, oy + 1, p.el, o.ust, o.ten, o.kisaKol); kafa(k, cx + 1 + (p.bas || 0), 10 + n, o);
    return k;
  }
  const YURUYEN = Object.freeze([
    { ad: tr('kırmızı kep, sarı tişört'), ten: '#9a6444', sac: '#2a1a24', tip: 'kep', bas: '#d8483e', ust: '#f0b83c', kisaKol: true, alt: '#3a5a9a', ayk: '#d8d0c8' },
    { ad: tr('uzun saç, turkuaz elbise, omuz çantası'), ten: '#cf946c', sac: '#3a2028', tip: 'uzun', ust: '#38a8a4', cizgi: '#f4e4c8', etek: true, alt: '#cf946c', sort: true, kisaKol: true, ayk: '#c85a3a', canta: 'omuz', cantaRenk: '#c8803c' },
    { ad: tr('mor kapüşonlu, sırt çantası'), ten: '#7a4c38', sac: '#1e1420', tip: 'kapsonlu', bas: '#8a5cc0', ust: '#8a5cc0', alt: '#b8a488', ayk: '#e8e0d8', canta: 'sirt', cantaRenk: '#e07a3a' },
    { ad: tr('hasır şapka, beyaz gömlek, pazar filesi'), ten: '#dca880', sac: '#c8c0c0', tip: 'hasir', bas: '#e0b868', ust: '#e8dcc8', yelek: '#8a5a48', alt: '#6a4a54', ayk: '#5a3a34', canta: 'file', cantaRenk: '#e8d8a8' },
  ].map(Object.freeze));
  const YURUYEN_KARE = Object.freeze(YURUYEN.map((o) => Object.freeze(Array.from({ length: KARE }, (_, f) => iki(yuruyen(o, f))))));

  // Sabit duranlar: x = orta (sahne), yon = bakış; kareler sırayla oynar. Alanları BOLGELER ile kesişmez.
  const ATES = '#ffab4a';
  const pozlar = (o, tur, ps, isik) => Object.freeze(ps.map((p) => { const k = (tur === 'otur' ? oturan : ayakta)(o, p); if (isik) k.kenar(1, ATES, 0.62); return iki(k.kontur(KONTUR)); }));
  const SABIT = Object.freeze([
    { ad: tr('bereli, zeytin mont (ateşe el uzatır)'), x: 408, yon: 1, hiz: 2.2, faz: 0, k: pozlar({ ten: '#8a5840', sac: '#241820', tip: 'bere', bas: '#e8823c', ust: '#7a8a4a', alt: '#4a4a72', ayk: '#8a6048' }, 'ayak', [{ el: [7, 4], el2: [6, 5.5] }, { el: [7.4, 3.4], el2: [6.4, 5] }, { el: [6.4, 4.4], el2: [6.6, 4.6], nefes: 1 }, { el: [7, 4.8], el2: [7, 4], nefes: 1 }], true) },
    { ad: tr('topuzlu, kırmızı hırka (sohbet eder)'), x: 448, yon: -1, hiz: 1.6, faz: 1, k: pozlar({ ten: '#d09a74', sac: '#30202c', tip: 'topuz', ust: '#c84a4a', cizgi: '#f0c890', alt: '#3c4a7c', ayk: '#d0b8a8' }, 'ayak', [{ el: [6.6, 4], el2: [4, 7] }, { el: [6, 1], el2: [4, 7] }, { el: [7, -0.6], el2: [4.4, 6.6], bas: 1 }, { el: [6, 2], el2: [4, 7], nefes: 1 }], true) },
    { ad: 'kasada oturan, mavi kot ceket', x: 466, yon: -1, hiz: 1.3, faz: 2, k: pozlar({ ten: '#74483a', sac: '#1e1420', tip: 'kisa', ust: '#4a7cb8', yelek: '#35588c', alt: '#8a7a68', ayk: '#e0d8d0' }, 'otur', [{ el: [6, 5], el2: [6.6, 4] }, { el: [6.4, 4.4], el2: [6, 5] }, { el: [6, 5.4], el2: [6.4, 4.4], nefes: 1 }, { el: [6, 5], el2: [6.6, 4], bas: 1 }], true) },
    { ad: tr('pazar dönüşü komşu'), x: 738, yon: 1, hiz: 1.4, faz: 0, k: pozlar({ ten: '#a06a4c', sac: '#c0b8bc', tip: 'kisa', ust: '#e8dcc8', cizgi: '#4a86cc', alt: '#5a4468', ayk: '#6a4438', kisaKol: true }, 'ayak', [{ el: [4, 7], el2: [2, 7.6] }, { el: [5.6, 4], el2: [2, 7.6] }, { el: [6.6, 1.6], el2: [2, 7.6] }, { el: [5.6, 4.6], el2: [2, 7.6], nefes: 1 }], false) },
    { ad: tr('pembe elbiseli komşu'), x: 757, yon: -1, hiz: 1.1, faz: 2, k: pozlar({ ten: '#7e5040', sac: '#241620', tip: 'topuz', ust: '#e0708a', etek: true, alt: '#7e5040', sort: true, ayk: '#f0d8b0', kisaKol: true }, 'ayak', [{ el: [3.4, 6], el2: [4.4, 5.4] }, { el: [3.4, 6], el2: [4.4, 5.4], nefes: 1 }, { el: [5.4, 3], el2: [4.4, 5.4], bas: 1 }, { el: [3.4, 6], el2: [4.4, 5.4] }], false) },
  ].map(Object.freeze));

  // ---- Varil ve ateş ----
  const VARIL = (() => {
    const k = new Kafes(13, 15), c = ['#c87a4a', '#8a4a3a', '#6a3844', '#4a2a40', '#341e38'];
    for (let x = 0; x < 13; x++) k.kutu(x, 1, 1, 14, x < 1 ? c[0] : x < 4 ? c[1] : x < 8 ? c[2] : x < 11 ? c[3] : c[4]);
    for (const y of [4, 10]) { k.kutu(0, y, 13, 1, '#a8604a'); k.kutu(0, y + 1, 13, 1, c[4]); }
    k.kutu(0, 0, 13, 1, '#ffd08a'); k.kutu(1, 1, 11, 1, '#ff8a3a');
    for (const [x, y] of [[2, 7], [6, 7], [10, 7], [4, 13], [8, 13]]) { k.kutu(x, y, 2, 1, '#ffd24a'); k.px(x, y + 1, '#f0702a'); }
    return iki(k);
  })();
  const ALEV_KARE = 8;
  const ALEV = Object.freeze(Array.from({ length: ALEV_KARE }, (_, f) => {
    const k = new Kafes(15, 18), a = (f / ALEV_KARE) * Math.PI * 2;
    for (const [m, g, h, c] of [[7, 6.4, 15, '#e0502a'], [7, 5, 12, '#f8902e'], [7, 3.6, 9, '#ffd04a'], [7, 2, 5, '#fff6cc']]) for (let x = 0; x < 15; x++) {
      const u = (x - m) / g; if (Math.abs(u) >= 1) continue;
      const boy = h * (1 - u * u) * (0.62 + 0.2 * Math.sin(x * 1.5 + a) + 0.18 * Math.sin(x * 0.8 - a * 2 + 1));
      for (let j = 0; j < boy; j++) k.px(x + Math.round(Math.sin(a + j * 0.5) * (j / 9)), 17 - j, c);
    }
    return iki(k);
  }));

  // ---- Yaya programı: her bölge kendi sırasında, bir anda tek yaya ----
  function yayaProgrami(seed) {
    return Object.freeze(BOLGELER.map((b, n) => {
      const r = rng(seed + n * 97), out = []; let t = 2 + n * 17 + r() * 6, son = -1;
      for (;;) {
        const hiz = 12 + r() * 4, sure = (b.b - b.a + KISI_W) / hiz; if (t + sure > DONGU_S - 1) break;
        let kit = Math.floor(r() * YURUYEN.length); if (kit === son) kit = (kit + 1) % YURUYEN.length; son = kit;
        out.push(Object.freeze({ bolge: n, bas: t, son: t + sure, hiz, kit, yon: r() < 0.5 ? 1 : -1 }));
        t += sure + 9 + r() * 16;
      }
      return Object.freeze(out);
    }));
  }
  const YAYALAR = yayaProgrami(20261223);
  // O andaki yayalar: x = sprite sol kenarı; kare yürünen yola bağlıdır (ayak kaymaz)
  function yayaAnlik(t) {
    const s = mod(t, DONGU_S), out = [];
    for (const l of YAYALAR) for (const p of l) if (s >= p.bas && s < p.son) {
      const b = BOLGELER[p.bolge], yol = (s - p.bas) * p.hiz, x = Math.round(p.yon > 0 ? b.a - KISI_W + yol : b.b - yol);
      out.push({ p, x, y: SOKAK_Y - KISI_H, w: KISI_W, h: KISI_H, kare: Math.floor((yol / ADIM) * KARE) % KARE, a: b.a, b: b.b });
    }
    return out;
  }
  // Geçit ağzında kırpılarak girip çıkar (duvarın arkasına döner)
  function basKirp(ctx, s, x, y, yon, a, b) {
    for (const r of yon < 0 ? s.sol : s.sag) { const x0 = Math.max(a, x + r[0]), x1 = Math.min(b, x + r[0] + r[2]); if (x1 > x0) { ctx.fillStyle = r[3]; ctx.fillRect(x0, y + r[1], x1 - x0, 1); } }
  }
  function golge(ctx, x, y, w) { ctx.globalAlpha = 0.38; ctx.fillStyle = '#140a28'; ctx.fillRect(x, y, w, 1); ctx.globalAlpha = 1; }

  function sokakCiz(ctx, t, dur) {
    const oy = -SOKAK_UST, ky = SOKAK_Y + oy;
    // ateş ışığı: titreyen yumuşak hale (dört halka)
    const tit = dur ? 0 : Math.sin(t * 7) * 0.5 + Math.sin(t * 11.3) * 0.5;
    for (const [q, al] of [[34, 0.05], [26, 0.07], [18, 0.1], [11, 0.14]]) { const rr = q + tit; ctx.globalAlpha = al; ctx.fillStyle = '#ff9a3c'; for (let j = -Math.floor(rr); j <= rr; j++) { const y = ky - 20 + j; if (y < 0 || y > SOKAK_ALT - SOKAK_UST - 1) continue; const g = Math.round(Math.sqrt(Math.max(0, rr * rr - j * j))); ctx.fillRect(VARIL_X - g, y, g * 2 + 1, 1); } }
    ctx.globalAlpha = 1;
    if (!dur) for (let k = 0; k < 5; k++) { // duman
      const u = mod(t * 0.16 + k / 5, 1), y = Math.round(ky - 32 - u * 22); if (y < 1) continue;
      ctx.globalAlpha = 0.26 * (1 - u); ctx.fillStyle = '#b89ab0'; const g = 2 + Math.floor(u * 4); ctx.fillRect(VARIL_X - (g >> 1) + Math.round(Math.sin(u * 6 + k) * 3 + u * 5), y, g, 2);
    }
    ctx.globalAlpha = 1;
    // sabit duranlar
    for (const s of SABIT) { golge(ctx, s.x - 7, ky, 15); bas(ctx, s.k[dur ? 0 : Math.floor(t * s.hiz + s.faz) % s.k.length], s.x - (s.yon > 0 ? 12 : KISI_W - 13), ky - KISI_H, s.yon); }
    // alev + varil
    bas(ctx, ALEV[dur ? 0 : Math.floor(t * 9) % ALEV_KARE], VARIL_X - 7, ky - 14 - 17, 1); golge(ctx, VARIL_X - 8, ky, 17); bas(ctx, VARIL, VARIL_X - 6, ky - 15, 1);
    if (!dur) for (let k = 0; k < 6; k++) { const u = mod(t * (0.34 + k * 0.03) + k * 0.37, 1), y = Math.round(ky - 24 - u * 28); if (y > 0) { ctx.fillStyle = u > 0.55 ? '#f0702a' : '#ffd24a'; ctx.fillRect(VARIL_X + Math.round(Math.sin(k * 2.1 + t * 2) * (2 + u * 5)), y, 1, 1); } }
    if (!dur) for (const y of yayaAnlik(t)) { const g0 = Math.max(y.a, y.x + 6), g1 = Math.min(y.b, y.x + 20); if (g1 > g0) golge(ctx, g0, ky, g1 - g0); basKirp(ctx, YURUYEN_KARE[y.p.kit][y.kare], y.x, ky - KISI_H, y.p.yon, y.a, y.b); }
  }

  // ---- Klasik küçük motor ----
  const MOTOR_W = 46, MOTOR_H = 38, TEKER_R = 6, ARKA_T = 11, ON_T = 36;
  const TEKER = Object.freeze(Array.from({ length: 6 }, (_, f) => { // telli jant: 6 kare = 30 derece
    const k = new Kafes(13, 13), th = (f / 6) * (Math.PI / 4);
    for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) {
      const d = Math.hypot(i, j); if (d > 6.35) continue;
      let c = null;
      if (d > 5.1) c = i + j < -4 ? '#4a4058' : '#1c1428'; else if (d > 4.1) c = i + j < 0 ? '#f0e4e0' : '#a898a8'; else if (d < 1.3) c = '#d8c0a8';
      else for (let q = 0; q < 4; q++) { const a = th + (q * Math.PI) / 4; if (Math.abs(-i * Math.sin(a) + j * Math.cos(a)) < 0.42) c = q % 2 ? '#d8ccd0' : '#9a8a9c'; }
      if (c) k.px(6 + i, 6 + j, c);
    }
    return iki(k);
  }));
  function motorGovde(m) {
    const k = new Kafes(MOTOR_W, MOTOR_H), K = '#e8dcdc', G = '#a08c9c', D = '#3a2c44', b = m.boya, bi = acik(b), bd = koyu(b), ty = MOTOR_H - 7;
    // kadro
    k.uzuv(31, 18, 27, 31, 0.6, D); k.uzuv(27, 32, 17, 32, 0.6, D); k.uzuv(17, 32, 15, 20, 0.6, D); k.uzuv(17, 31, ARKA_T, ty, 0.7, G);
    // arka amortisör (yay) ve ön çatal
    for (let j = 0; j < 9; j++) { const x = 14 - j * 0.3; k.px(x, 21 + j, j % 2 ? K : D); k.px(x + 1, 21 + j, j % 2 ? G : D); }
    k.uzuv(ON_T, ty, 32, 17, 0.6, K); k.uzuv(ON_T - 1, ty, 31, 18, 0.3, G);
    // çamurluklar
    for (const [cx, a0, a1] of [[ARKA_T, -3.0, -0.75], [ON_T, -2.7, -0.55]]) for (let a = a0; a <= a1; a += 0.05) { k.px(cx + Math.cos(a) * 7.4, ty + Math.sin(a) * 7.4, a < -1.9 ? K : bi); k.px(cx + Math.cos(a) * 6.7, ty + Math.sin(a) * 6.7, b); }
    // motor bloğu: kanatçıklı silindir + yuvarlak karter
    k.kutu(21, 21, 7, 6, G); for (let j = 0; j < 6; j += 2) k.kutu(20, 21 + j, 9, 1, K); for (let j = 1; j < 6; j += 2) k.kutu(21, 21 + j, 7, 1, '#5a4a62');
    for (let j = -4; j <= 4; j++) for (let i = -5; i <= 5; i++) if ((i * i) / 27 + (j * j) / 17 <= 1) k.px(22 + i, 29 + j, i + j < -3 ? K : i * i + j * j < 5 ? '#c8b4b8' : i + j > 4 ? '#5a4a62' : G);
    k.kutu(18, 22, 3, 3, '#4a3a52'); // karbüratör
    // yan egzoz: önden iner, boydan boya arkaya
    k.uzuv(28, 24, 30, 28, 0.6, K); k.uzuv(30, 28, 26, 33, 0.6, G); k.uzuv(26, 33, 17, 33, 0.6, K); k.kutu(7, 32, 12, 1, '#fff6ea'); k.kutu(6, 33, 13, 1, G); k.px(6, 33, '#2a1c34'); k.px(6, 32, '#5a4a62');
    // damla depo
    k.satirlar(20, 13, ['......iiii...', '...iiibbbbi..', '..ibbbbbbbbb.', '.bbbsssssbbbb', '.bbbbbbbbbbbd', '..dddddddddd.'], { i: bi, b, d: bd, s: '#f8ecd0' }); k.kutu(27, 12, 2, 1, K);
    // yan kapak
    k.satirlar(14, 20, ['bbbbb', '.bsb.', '.ddd.'], { b, d: bd, s: '#f8ecd0' });
    // uzun tek parça sele + arka tasiyici + stop
    k.kutu(6, 15, 16, 1, '#7a4a48'); k.kutu(5, 16, 17, 2, '#3a2234'); k.kutu(5, 18, 15, 1, '#d8b890'); k.px(5, 15, '#7a4a48');
    k.kutu(0, 15, 6, 1, K); k.kutu(0, 14, 1, 2, K); k.uzuv(1, 16, 6, 21, 0.3, G); k.kutu(2, 19, 2, 2, '#ff3a3a'); k.px(1, 19, '#ffa090');
    // gidon, ayna, yuvarlak far
    k.uzuv(32, 17, 31, 11, 0.5, G); k.uzuv(31, 11, 27, 10, 0.5, K); k.kutu(26, 9, 3, 2, D); k.kutu(31, 7, 1, 4, G); k.kutu(30, 6, 3, 2, K); k.px(31, 6, '#8ac8e8');
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (i * i + j * j <= 10) k.px(36 + i, 15 + j, i >= 1 ? '#fff6c8' : i + j < -2 ? '#ffffff' : i === 0 ? G : K);
    k.kutu(39, 14, 1, 3, '#ffe08a'); k.kutu(33, 12, 2, 1, '#f08a38'); // sinyal
    k.kutu(19, 30, 5, 1, D); // basamak
    return k.kontur(KONTUR);
  }
  // Kask: yandan (retro açık yüz, tam yüz, yarım + gözlük)
  function kask(k, x, y, o) {
    const p = { c: o.kask, i: acik(o.kask), d: koyu(o.kask), s: o.serit, t: o.ten, g: '#1a1030', v: '#6ac8e0', V: '#2a5a8a', h: o.sac || '#241620' };
    if (o.kaskTip === 'tam') k.satirlar(x - 4, y - 4, ['..ciii..', '.cccciic', 'csssssss', 'dcccvvvv', 'dcccVvvv', 'dccccccd', '.ddcccd.'], p);
    else if (o.kaskTip === 'yarim') k.satirlar(x - 4, y - 4, ['..ciii..', '.ccccii.', 'cssssssc', 'ddddgvvg', '.hhttggt', '.htttttt', '..tttt..'], p);
    else k.satirlar(x - 4, y - 4, ['..ciii..', '.cssccii', 'cccssccc', 'dcccttgt', 'dcccctt.', '.dccttt.', '..dtt...'], p);
  }
  // Binici çifti: f 0..3 (rüzgâr + sallanma); atkı/etek ucu dalgalanır
  function biniciler(m, f) {
    const k = new Kafes(MOTOR_W, MOTOR_H), s1 = [0, 0, 1, 0][f], s2 = [0, 1, 0, 0][f], A = m.artci, S = m.surucu;
    // artçı: arka bacak yok (tek yan görünür), gövde dik, kol sürücünün beline
    const ax = 10, ay = 5 + s2;
    k.uzuv(ax, 14, ax + 7, 19, 1.6, A.alt); k.uzuv(ax + 7, 19, ax + 5, 27, 1.1, A.alt); k.kutu(ax + 4, 28, 5, 2, A.ayk);
    k.satirlar(ax - 4, ay + 2, ['..dccc.', '.dccccc', '.dccccc', '.dccccc', '.dcccci', '.dcccc.', '.dcccc.', '.dcccc.', '..dccc.'], { c: A.ust, i: acik(A.ust), d: koyu(A.ust) });
    if (A.desen) { k.kutu(ax - 2, ay + 5, 5, 1, A.desen); k.kutu(ax - 2, ay + 7, 5, 1, A.desen); }
    if (A.canta) { k.kutu(ax - 7, ay + 3, 4, 8, A.canta); k.kutu(ax - 7, ay + 3, 4, 1, acik(A.canta)); k.kutu(ax - 7, ay + 7, 3, 3, koyu(A.canta)); }
    if (A.atki) for (let i = 0; i < 9; i++) { const y = ay + 2 + Math.round(Math.sin(i * 0.9 - f * Math.PI / 2) * (i / 6)); k.kutu(ax - 2 - i, y, 1, i > 6 ? 1 : 2, i % 3 === 2 ? acik(A.atki) : A.atki); }
    else { const e = [0, 1, 2, 1][f]; k.kutu(ax - 4 - e, 12, e + 1, 2, A.ust); k.px(ax - 5 - e, 12 + (f >> 1), koyu(A.ust)); } // rüzgârda etek ucu
    kask(k, ax, 4 + s2, A);
    // sürücü: hafif öne eğik, dirsek kırık, el gidonda, diz depoda
    const sx = 19, sy = 5 + s1;
    k.uzuv(sx, 15, sx + 8, 19, 1.7, S.alt); k.uzuv(sx + 8, 19, sx + 4, 27, 1.2, S.alt); k.kutu(sx + 3, 28, 5, 2, S.ayk); k.kutu(sx + 3, 29, 6, 1, kar(S.ayk, '#ffffff', 0.3));
    k.uzuv(sx + 2, sy + 4, sx, 14, 2.6, S.ust); k.uzuv(sx - 0.6, sy + 4, sx - 2.4, 14, 0.6, koyu(S.ust)); k.uzuv(sx + 4.2, sy + 5, sx + 2.4, 13, 0.4, acik(S.ust));
    if (S.desen) for (let j = 0; j < 9; j += 3) k.kutu(sx - 1, sy + 4 + j, 5, 1, S.desen);
    if (S.yelek) { k.uzuv(sx, sy + 4, sx - 1.6, 13, 1.2, S.yelek); }
    k.uzuv(sx + 2, sy + 4, sx + 4, 13, 1.1, koyu(S.ust)); k.uzuv(sx + 2, sy + 4, sx + 4, 12.6, 0.8, S.kol || S.ust); k.uzuv(sx + 4, 12.6, sx + 8, 10.4, 0.8, S.kisaKol ? S.ten : S.kol || S.ust); k.kutu(sx + 8, 9, 2, 2, S.ten);
    kask(k, sx + 3, 4 + s1, S);
    // artçının kolu sürücünün belinde (önde)
    k.uzuv(ax + 1, ay + 4, ax + 4, ay + 8.6, 0.9, acik(A.ust)); k.uzuv(ax + 4, ay + 8.6, ax + 10, ay + 8, 0.8, A.kisaKol ? A.ten : A.ust); k.kutu(ax + 10, ay + 7, 2, 2, A.ten);
    return k.kontur(KONTUR);
  }
  const EKIP = Object.freeze([
    { ad: tr('kırmızı motor: krem kask, kiremit mont'), boya: '#c8382e', surucu: { kaskTip: 'acik', kask: '#f0e0c0', serit: '#d8583a', ten: '#a06a4c', ust: '#c86a38', alt: '#3c4a7c', ayk: '#5a3a34' }, artci: { kaskTip: 'acik', kask: '#e8b040', serit: '#f8ecd0', ten: '#b87c58', ust: '#e8dcc8', desen: '#4a86cc', alt: '#6a4a7a', ayk: '#d8d0c8', atki: '#e0506a' } },
    { ad: tr('turkuaz motor: tam yüz kask, kot yelek'), boya: '#2a9a94', surucu: { kaskTip: 'tam', kask: '#3a78c0', serit: '#f8ecd0', ten: '#7a4c38', ust: '#e8e0d8', yelek: '#3a5488', kisaKol: true, alt: '#4a4258', ayk: '#e0d8d0' }, artci: { kaskTip: 'tam', kask: '#e8823c', serit: '#fff2be', ten: '#8a5840', ust: '#8a5cc0', alt: '#b8a488', ayk: '#5a3a34', canta: '#d8483e' } },
    { ad: tr('mavi motor: yarım kask ve gözlük, kareli gömlek'), boya: '#3c62c0', surucu: { kaskTip: 'yarim', kask: '#4a4058', serit: '#e8b040', ten: '#8a5840', sac: '#241620', ust: '#4f9a5a', desen: '#2c6a48', alt: '#8a6a54', ayk: '#3a2434' }, artci: { kaskTip: 'acik', kask: '#e0708a', serit: '#f8ecd0', ten: '#7e5040', ust: '#f0b83c', kisaKol: true, alt: '#3a5a9a', ayk: '#f0e4d8' } },
  ].map(Object.freeze));
  const EKIP_KARE = Object.freeze(EKIP.map((m) => Object.freeze({ govde: iki(motorGovde(m)), kisi: Object.freeze([0, 1, 2, 3].map((f) => iki(biniciler(m, f)))) })));

  // Program: aynı anda tek motor; iki yön, üç ekip
  const MOTOR_PX = 1; // sprite kenar payı
  function motorProgrami(seed) {
    const r = rng(seed), out = []; let t = 6 + r() * 5, kit = Math.floor(r() * 3);
    for (;;) {
      const hiz = 48 + r() * 16, sure = (SAHNE_W + MOTOR_W + 2 * MOTOR_PX) / hiz; if (t + sure > DONGU_S - 1) break;
      out.push(Object.freeze({ bas: t, son: t + sure, hiz, kit, yon: r() < 0.5 ? 1 : -1, faz: r() * 4 }));
      kit = (kit + 1 + Math.floor(r() * 2)) % 3; t += sure + 14 + r() * 22;
    }
    return Object.freeze(out);
  }
  const MOTORLAR = motorProgrami(20261222);
  function motorAnlik(t) {
    const s = mod(t, DONGU_S);
    for (const p of MOTORLAR) if (s >= p.bas && s < p.son) { const yol = (s - p.bas) * p.hiz; return { p, yol, x: Math.round(p.yon > 0 ? yol - MOTOR_W - MOTOR_PX : SAHNE_W + MOTOR_PX - yol), y: YOL_Y - MOTOR_H, w: MOTOR_W, h: MOTOR_H }; }
    return null;
  }
  function motorCizAt(ctx, kit, x, yon, yol, faz, dur) {
    const y = YOL_Y - MOTOR_H - YOL_UST, e = EKIP_KARE[kit], sag = yon > 0, sars = dur ? 0 : [0, 0, 1, 0, 0, 0, 1, 0][Math.floor(yol / 7) % 8];
    const X = (dx, w) => x + (sag ? dx : MOTOR_W - dx - w);
    ctx.globalAlpha = 0.4; ctx.fillStyle = '#140a28'; ctx.fillRect(X(3, 41), y + MOTOR_H - 1, 41, 2); ctx.fillRect(X(8, 31), y + MOTOR_H + 1, 31, 1); ctx.globalAlpha = 1;
    const wf = Math.floor((yol / TEKER_R) / (Math.PI / 24)) % 6;
    // Yön aynasında tel dönüşü de aynalanır (sola giderken doğru yöne döner)
    bas(ctx, TEKER[wf], X(ARKA_T - 6, 13), y + MOTOR_H - 13, yon); bas(ctx, TEKER[wf], X(ON_T - 6, 13), y + MOTOR_H - 13, yon);
    bas(ctx, e.govde, x, y + sars, yon); // yol pürüzünde gövde 1 px iner, tekerler zeminde kalır
    bas(ctx, e.kisi[dur ? 0 : Math.floor(yol / 6 + faz) % 4], x, y + sars, yon);
    // far konisi + yoldaki ışık
    for (let i = 0; i < 34; i += 2) { const g = 1 + i * 0.2, my = y + 15 + i * 0.36; ctx.globalAlpha = 0.34 * (1 - i / 34); ctx.fillStyle = '#ffe9a8'; const h = Math.min(YOL_ALT - YOL_UST - Math.round(my - g), Math.round(g * 2)); if (h > 0) ctx.fillRect(X(40 + i, 2), Math.round(my - g), 2, h); }
    ctx.globalAlpha = 0.3; ctx.fillStyle = '#ffe9a8'; ctx.fillRect(X(52, 30), y + MOTOR_H - 1, 30, 1); ctx.fillRect(X(56, 24), y + MOTOR_H, 24, 1); ctx.fillStyle = '#ff4a3a'; ctx.fillRect(X(-3, 3), y + 19, 3, 2);
    // egzoz dumanı
    if (!dur) for (let k = 0; k < 3; k++) { const u = mod(yol / 26 + k / 3, 1); ctx.globalAlpha = 0.34 * (1 - u); ctx.fillStyle = '#c8b4c4'; const g = 1 + Math.floor(u * 3); ctx.fillRect(X(4 - Math.round(u * 12) - g, g), y + 33 - Math.round(u * 5), g, g); }
    ctx.globalAlpha = 1;
  }
  function yolCiz(ctx, t, dur) {
    if (dur) { motorCizAt(ctx, 0, 520, 1, 0, 0, true); return; } // durgun: kaldırım kenarında bekleyen tek motor
    const m = motorAnlik(t); if (m) motorCizAt(ctx, m.p.kit, m.x, m.p.yon, m.yol, m.p.faz, false);
  }

  const api = Object.freeze({
    SAHNE_W, SAHNE_H, SOKAK_Y, YOL_Y, SOKAK_UST, SOKAK_ALT, YOL_UST, YOL_ALT, BOLGELER, VARIL_X, DONGU_S,
    KISI_W, KISI_H, ADIM, KARE, YURUYEN, YURUYEN_KARE, SABIT, VARIL, ALEV, YAYALAR, yayaProgrami, yayaAnlik, sokakCiz,
    MOTOR_W, MOTOR_H, TEKER, EKIP, EKIP_KARE, MOTORLAR, motorProgrami, motorAnlik, motorCizAt, yolCiz,
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else g.GhettoFigurler = api;
})(typeof window !== 'undefined' ? window : globalThis);
