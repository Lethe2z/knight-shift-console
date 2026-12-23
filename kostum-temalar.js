'use strict';
// Tema kostümleri (şekil verisi): Orta Dünya, Ghetto, Miami, Despot için şövalye ve tavuk giysileri. Özgün çizim.
// Saf veri + saf yardımcılar: Node'da module.exports, tarayıcıda window.DCTemaKostum. DOM ve rastgelelik yok.
// Tek kaynak: hem HD çizim (sprites-hd.js) hem klasik 16 px mini çizim (mascots.js) bu tabloyu okur.
//
// KOSTUM[tema][kim] = { tuysuz?, kol?, pal, parcalar: [{ z, ox, oy, rows | kareler }] }
//  - Izgara: 16 px kaynak ızgarası. Şövalye ankrajı (0,0) = gövdenin sol-üstü. Tavukta z 'bas' olan parçanın
//    ankrajı kafanın sol-üstü (kafa sallanmasıyla oynar), diğerlerininki gövdenin sol-üstüdür.
//  - z: 'arka' (her şeyin arkası), 'bacak' (bacakların üstü), 'on' (gövdenin üstü), 'bas' (kafanın üstü, en son).
//  - rows: her karede aynı; kareler: 4 yürüyüş karesi için ayrı satırlar. '.' boş, harfler bu kostümün pal'i.
//  - tuysuz: miğfer tüyü (0..1. satır) çizilmez, yerine başlık gelir. kol: kılıç kolunun omuz (kol ağzı) rengi.
// Skin kuralı: skin paleti (zırh, tüy rengi) korunur; skin aksesuarı, kostümün DOLU yerine denk geliyorsa çizilmez.
(function (g) {
  'use strict';

  // Skin aksesuarlarının vücuttaki yeri (skins-acc.js kimlikleri). Tabloda olmayan aksesuar 'bas' sayılır.
  const ACC_YER = { shades: 'goz', mask: 'goz', goggles: 'goz', scarf: 'boyun', wings: 'sirt', cape: 'sirt' };

  // İki farklı bacak pozu 0/2 (açık adım) ve 1/3 (kapalı adım): kısa yazım.
  const adim = (acik, kapali) => [acik, kapali, acik, kapali];

  const KOSTUM = {
    // Gezgin: sivri kapüşon, savrulan yol pelerini, yaprak broş, deri yelek ve uzun çizme.
    ortadunya: {
      dolu: ['bas', 'sirt', 'boyun'],
      silah: 'yaprak',
      knight: {
        tuysuz: true,
        kol: '#6f8048',
        pal: { k: '#6f8048', d: '#455431', l: '#98a868', s: '#1d2418', b: '#f0c860', y: '#7fc26a', t: '#80552f', u: '#5a3a20', c: '#6b4526', C: '#8a5c34' },
        parcalar: [
          { z: 'arka', ox: -3, oy: 7, kareler: [
            ['....kkk', '...dkkk', '...dkkk', '..ddkkk', '..dkkkd', '.ddkkd.', '.dkkd..', 'dd.d...'],
            ['....kkk', '...dkkk', '..ddkkk', '.ddkkkk', '.dkkkkd', 'ddkkkd.', 'dkkdd..', '.dd....'],
            ['....kkk', '..ddkkk', '.ddkkkk', '.dkkkkd', 'ddkkkd.', 'dkkkd..', '.dd....', '.......'],
            ['....kkk', '...dkkk', '..ddkkk', '..dkkkk', '.ddkkkd', '.dkkkd.', 'dd.kd..', '...d...'],
          ] },
          { z: 'bacak', ox: 0, oy: 14, kareler: adim(
            ['CC.....CC..', 'c.......C..', 'c.......cc.'],
            ['...C.......', '...c.......', '...cc......']) },
          { z: 'on', ox: 0, oy: 7, rows: [
            '.kkkkbykk..',
            '.kktyyttk..',
            '.kkttttt...',
            '.dkttttt...',
            '..uubbuu...',
          ] },
          { z: 'bas', ox: 0, oy: 0, rows: [
            '.dkkk......',
            'd.kkkkkl...',
            '..kkkkkkl..',
            '.kkkssssl..',
            '.kks....k..',
            '.kks....k..',
            '.dkkssskk..',
          ] },
        ],
      },
      chicken: {
        pal: { k: '#7a5a34', d: '#543b22', l: '#9c7846', b: '#f0c860', y: '#7fc26a', g: '#6f8048', G: '#455431', c: '#6b4526' },
        parcalar: [
          { z: 'on', ox: 0, oy: 3, rows: ['.....gg.', '..ggggby', '.Gggggg.', '..GGgG..'] },
          { z: 'bas', ox: -1, oy: -4, rows: ['dk....', '.dkk..', '..kkl.', '.bbyb.', 'dkkkkl'] },
        ],
      },
    },
    // Sokak: ters kep, bandana, kalın zincir, şişme yelek, bol kot ve beyaz spor ayakkabı.
    ghetto: {
      dolu: ['bas', 'boyun'],
      silah: 'sopa',
      knight: {
        tuysuz: true,
        kol: '#2f9d94',
        pal: { r: '#e0562e', R: '#a83a1e', o: '#f08a38', w: '#f4efe4', g: '#ffd34a', G: '#c98f1e', v: '#2f9d94', V: '#1f6e6a', t: '#1f222c', j: '#4a6896', J: '#33496e', s: '#f7f5ef', S: '#e0562e' },
        parcalar: [
          { z: 'bacak', ox: 0, oy: 12, kareler: adim(
            ['..jjjj.....', '.Jjj.jjj...', 'JJj....jj..', 's.......s..', 'SSs.....sSS'],
            ['...jjjjj...', '...Jj.jjss.', '...Jj...S..', '...s.......', '...SsS.....']) },
          { z: 'on', ox: 0, oy: 7, rows: [
            '..Vg..gV...',
            '.vvgttgvv..',
            '.VVtggtVV..',
            '.vvtgGtvv..',
            '..VJJJJV...',
          ] },
          { z: 'bas', ox: -1, oy: 0, rows: [
            '....rrrr...',
            '...rrwrrr..',
            '..rrrrrrr..',
            'RRRowowow..',
            '.oo........',
            'o..........',
          ] },
        ],
      },
      chicken: {
        pal: { r: '#e0562e', R: '#a83a1e', o: '#f08a38', w: '#f4efe4', g: '#ffd34a', G: '#c98f1e', v: '#2f9d94', V: '#1f6e6a', s: '#f7f5ef', S: '#e0562e' },
        parcalar: [
          { z: 'bacak', ox: 1, oy: 7, kareler: [['.s..s.', '.SS.SS'], ['..ss..', '..SSS.'], ['.s..s.', '.SS.SS'], ['..ss..', '.SSS..']] },
          { z: 'on', ox: 0, oy: 4, rows: ['..vvvgg.', '.vVvVvgG', '..vVvV..'] },
          { z: 'bas', ox: -2, oy: -2, rows: ['..rrr..', '..rrwr.', 'RRowow.'] },
        ],
      },
    },
    // Sahil: kabarık saç + güneş siperliği, iri güneş gözlüğü, çiçekli gömlek, beyaz şort.
    miami: {
      dolu: ['bas', 'goz'],
      silah: 'neon',
      knight: {
        tuysuz: true,
        kol: '#ff4fd8',
        pal: { h: '#ffd23f', H: '#e09a2a', c: '#2bf0ff', C: '#16a9b8', o: '#17142e', x: '#ff8ae6', p: '#ff4fd8', P: '#c22fa6', y: '#ffd23f', w: '#ffffff', a: '#2bf0ff', s: '#f6f3ff', S: '#c4bfe0' },
        parcalar: [
          { z: 'bacak', ox: 0, oy: 12, kareler: adim(
            ['..ssss.....', '.Sss.sss...'],
            ['...sssss...', '...Ss.ss...']) },
          { z: 'on', ox: 0, oy: 7, rows: [
            '..w....w...',
            '.ppw..wpp..',
            '.wpyppapp..',
            '..ppPwyp...',
            '..PyppPp...',
          ] },
          { z: 'bas', ox: 0, oy: -1, rows: [
            '..h.hh.h...',
            '.hhhhhhhh..',
            'hhHhhHhhH..',
            '.Hccccccc..',
            'hHCCCCCCccc',
            '.hooxoooxo.',
            '.H..oo..oo.',
          ] },
        ],
      },
      chicken: {
        pal: { h: '#ffd23f', H: '#e09a2a', c: '#2bf0ff', C: '#16a9b8', o: '#17142e', x: '#ff8ae6', p: '#ff4fd8', P: '#c22fa6', y: '#ffd23f', w: '#ffffff' },
        parcalar: [
          { z: 'on', ox: 0, oy: 4, rows: ['..pypww.', '.PpwpyP.', '..pPpp..'] },
          { z: 'bas', ox: -1, oy: -3, rows: ['.h.hh..', 'hhhhhh.', 'hHhHhh.', 'Hcccccc', '.......', '.oxo...', '..o....'] },
        ],
      },
    },
  };

  // Labirent deneği: başta ters tencere, numaralı atlet, kısa şort, çıplak bacak, yeşil terlik; elde dev bayat simit.
  // Tavuk: etobur lahana kılığı (dişli yaprak başlık, yaprak yaka).
  KOSTUM.despot = {
    dolu: ['bas'],
    silah: 'simit',
    knight: {
      tuysuz: true,
      kol: '#e8607a',
      pal: { p: '#e8607a', P: '#b03f62', l: '#ff9a9c', t: '#f7f0df', T: '#cbbfc9', n: '#33457c', b: '#4a63ac', B: '#33457c', g: '#5cb068', G: '#35835a', s: '#9fb0c4', S: '#66789a', w: '#e6edf2', o: '#d8804a' },
      parcalar: [
        { z: 'bacak', ox: 0, oy: 12, kareler: adim(
          ['..bbbb.....', '.Bbb.bbb...', 'Pp.....pp..', 'P.......p..', 'gGg.....ggG'],
          ['...bbbbb...', '...Bb.bbgg.', '...Pp...G..', '...P.......', '...ggG.....']) },
        { z: 'on', ox: 0, oy: 7, rows: [
          '..tP..Pt...',
          '.lttttttp..',
          '.pTtnntTp..',
          '.pttnnttp..',
          '..TbbbbT...',
        ] },
        { z: 'bas', ox: -1, oy: 0, rows: [
          '....SSSS...',
          '...wsssss..',
          '...wssssS..',
          'oooSSSSSSS.',
        ] },
      ],
    },
    chicken: {
      pal: { y: '#5cb068', Y: '#35835a', k: '#22604f', l: '#a5d97a', w: '#fff6e6', a: '#ffb870', r: '#a83a5e' },
      parcalar: [
        { z: 'on', ox: 0, oy: 3, rows: ['....yYy.', '..YylyyY', '.kYyYyk.', '...k.k..'] },
        { z: 'bas', ox: -2, oy: -4, rows: ['..y..Y..', '.YylyyY.', 'YylyyayY', 'kyyyyyyy', 'krwrwrwr', '.w.....w'] },
      ],
    },
  };

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const kimOf = (who) => (who === 'chicken' ? 'chicken' : 'knight');
  // Kostüm kaydı; şekilli kostümü olmayan tema (ultima, gece...) için null.
  function al(tema, who) { return tema && has(KOSTUM, tema) ? KOSTUM[tema][kimOf(who)] : null; }
  // Bir z katmanının, verilen yürüyüş karesindeki parçaları: [{ox, oy, rows, pal}].
  function katman(tema, who, z, kare) {
    const k = al(tema, who);
    if (!k) return [];
    const f = ((kare | 0) % 4 + 4) % 4;
    return k.parcalar.filter((p) => p.z === z).map((p) => ({ ox: p.ox, oy: p.oy, rows: p.kareler ? p.kareler[f] : p.rows, pal: k.pal }));
  }
  // Şövalyenin baş hücreleri ("x,y" kümesi): miğfer (gövde satırları 0..6) + kostümün 'bas' parçaları.
  // Kaldırılan eşya başın arkasından geçer, bu hücrelere yazılmaz. top: klasik gövde satırları (KN_TOP).
  function basHucre(tema, top, kare) {
    const out = new Set(), k = al(tema, 'knight');
    if (!k) return out;
    const koy = (rows, x0, y0) => rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') out.add((x0 + x) + ',' + (y0 + y)); }));
    koy(top.slice(k.tuysuz ? 2 : 0, 7), 0, k.tuysuz ? 2 : 0);
    for (const p of katman(tema, 'knight', 'bas', kare)) koy(p.rows, p.ox, p.oy);
    return out;
  }
  // Skin aksesuarı bu tema kostümüyle birlikte çizilir mi? (yeri kostümce doluysa hayır; kostümsüz temada hep evet)
  function accKalir(tema, accId) {
    if (!tema || !has(KOSTUM, tema)) return true;
    return !KOSTUM[tema].dolu.includes(has(ACC_YER, accId) ? ACC_YER[accId] : 'bas');
  }

  // Eldeki eşya: kılıç hücrelerini (swordSource: bıçak uçtan kabzaya sıralı, sonra kabza, siper) temaya uyarlar.
  // Dönüş: [{x, y, c, hi}] (hi: HD bloğun üst sıra vurgusu). Şekil yalnız bıçak doğrultusuna bağlıdır; tema yoksa null.
  function silah(tema, src) {
    if (!tema || !has(KOSTUM, tema)) return null;
    const bicak = src.filter((s) => s.kind === 'blade'), kabza = src.filter((s) => s.kind === 'grip'), siper = src.filter((s) => s.kind === 'guard');
    const n = bicak.length, uc = bicak[n - 1];
    const yatay = Math.abs(uc.x) >= Math.abs(uc.y);
    const yan = (s) => ({ x: s.x + (yatay ? 0 : 1), y: s.y + (yatay ? 1 : 0) }); // kalınlık: doğrultuya dik komşu
    const out = [];
    const koy = (s, c, hi) => out.push({ x: s.x, y: s.y, c, hi: hi || c });
    const tur = KOSTUM[tema].silah;
    if (tur === 'sopa') {
      // Beyzbol sopası: sarılı ince sap, uca doğru kalın ağaç gövde; siper yok.
      bicak.forEach((s, i) => { if (i >= 3) koy(yan(s), '#a8703a'); });
      bicak.forEach((s, i) => (i < 2 ? koy(s, '#2b2f3a', '#4a5162') : koy(s, '#d9a05c', '#f0c488')));
      kabza.forEach((s) => koy(s, '#e0562e'));
    } else if (tur === 'neon') {
      // Neon tüp: pembe ışık, beyaz çekirdek, camgöbeği duy.
      bicak.forEach((s, i) => koy(s, i === n - 1 ? '#ff8ae6' : '#ff4fd8', '#fff0fb'));
      kabza.forEach((s) => koy(s, '#16a9b8'));
      siper.forEach((s) => koy(s, '#2bf0ff'));
    } else if (tur === 'simit') {
      // Dev simit: bıçak ekseni ortadaki örgü; iki yanında birer koyu delik (dolu: esnerken biçim dağılmasın), üstünde tuz taneleri. Altı çubuk sap.
      const g = Math.min(5, n - 1), bas = n - g;
      const dik = (s, v) => ({ x: s.x + (yatay ? 0 : v), y: s.y + (yatay ? v : 0) });
      bicak.forEach((s, i) => {
        if (i < bas) { koy(s, '#8a4a34', '#d8804a'); return; }
        const u = i - bas, kenar = u === 0 || u === g - 1;
        koy(s, u % 2 ? '#d8804a' : '#ffb870', u === 2 ? '#fff6e6' : '#ffd39a');
        for (const v of [-1, 1]) {
          if (kenar) koy(dik(s, v), v < 0 ? '#ffb870' : '#d8804a', '#ffd39a');
          else { koy(dik(s, v), '#5a2622'); koy(dik(s, 2 * v), v < 0 ? '#ffb870' : '#b8683a', u === 2 ? '#fff6e6' : '#ffb870'); }
        }
      });
      kabza.forEach((s) => koy(s, '#8a4a34'));
    } else {
      // Yaprak biçimli gezgin kılıcı: ortası geniş bıçak, altın siper, yeşil sarılı kabza.
      bicak.forEach((s, i) => { if (i >= 2 && i <= n - 4) koy(yan(s), '#8fb7a0'); });
      bicak.forEach((s) => koy(s, '#d3ebdc', '#f4fff8'));
      kabza.forEach((s) => koy(s, '#455431'));
      siper.forEach((s) => koy(s, '#f0c860'));
    }
    return out;
  }

  const api = { KOSTUM, ACC_YER, TEMALAR: Object.keys(KOSTUM), al, katman, accKalir, basHucre, silah };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCTemaKostum = api;
})(typeof window !== 'undefined' ? window : globalThis);
