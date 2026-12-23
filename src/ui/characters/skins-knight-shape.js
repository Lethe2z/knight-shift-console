'use strict';
// Şövalye skinlerinin ŞEKİL verisi: 30 skin + üç eski tema kostümü (doom, xmas, ultima). Özgün çizim.
// Saf veri + saf yardımcılar: Node'da module.exports, tarayıcıda window.DCSkinSekil. DOM ve rastgelelik yok.
// Kimlik, ad, seviye ve palet skins-knight.js'te kalır; burada yalnız siluet, giysi parçaları ve eldeki eşya vardır.
// Tek kaynak: HD çizim (sprites-hd.js) ve klasik 16 px çizim (mascots.js) aynı hücreleri okur.
//
// SEKIL[id] = { mal, ek?, bas, ust, bacak, arka?, sal?, kol, el, silah }
//  - Izgara 16 px kaynak ızgarası; (0,0) = gövdenin sol-üstü. bas ve ust satırları sütun -2'den başlar.
//  - bas: satır -2'den (en çok 9 satır, boyuna kadar). ust: satır 7'den (gövde; 12. satırdan sonrası etek/kuşak).
//  - bacak: BACAK tablosundan biçim adı (4 yürüyüş karesi, satır 12..16).
//  - arka: gövdenin arkasındaki parçalar [{ox, oy, rows | kareler, bas?}] (bas: başlığa ait, ultima'da kalır).
//  - sal: zamanla iki hâl arasında salınan parçalar [{ox, oy, hiz, rows: [a, b]}] (azaltılmış harekette ilk hâl).
//  - kol: sağ kolun malzeme harfi (A..F). el: el/eldiven karakteri.
//  - silah: SILAH tablosundaki biçim; harfleri skinin malzemeleriyle boyanır.
// Malzeme: her malzemenin 4 tonu vardır (ışık, ana, gölge, derin); ışık sol üstten gelir.
//   A: '1' 'A' 'a' '!'   B: '2' 'B' 'b' '@'   C: '3' 'C' 'c' '#'
//   D: '4' 'D' 'd' '$'   E: '5' 'E' 'e' '%'   F: '6' 'F' 'f' '^'
//   mal değeri '#rrggbb' ya da '@H' (skin paletinin o anahtarı). Ana ton verilen rengin kendisidir.
// Sabit karakterler: o göz/yarık, w parıltı, SszZ çelik, TtuU ahşap; ek: skine özel tek renkler.
(function (g) {
  'use strict';
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // ---- Ton üretimi ----
  const MALZEME = { A: '1Aa!', B: '2Bb@', C: '3Cc#', D: '4Dd$', E: '5Ee%', F: '6Ff^' };
  const SABIT = {
    o: '#1a1526', w: '#fbf7ea',
    S: '#f7faff', s: '#d3dbe9', z: '#98a3bb', Z: '#5c6682',
    T: '#cf9a5e', t: '#a06f3e', u: '#70482a', U: '#472c1d',
  };
  const SAHNE = [20, 16, 26]; // kontur kökü (#14101a): saf siyah değil, koyu sahne tonu
  const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const hexOf = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const kar = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
  const tonBellek = new Map();
  // Dört ton: ışık sıcak beyaza, gölgeler koyu mor sahne tonuna kayar (tek ışık, tek ortam rengi).
  function tonlar(hex) {
    if (!tonBellek.has(hex)) {
      const c = rgbOf(hex);
      const parlak = (c[0] * 3 + c[1] * 5 + c[2] * 2) / 2550;
      tonBellek.set(hex, [
        hexOf(kar(c, [255, 250, 232], parlak < 0.3 ? 0.24 : 0.42)), hex,
        hexOf(kar(c, [44, 26, 66], 0.3)), hexOf(kar(c, [30, 20, 48], 0.58)),
      ]);
    }
    return tonBellek.get(hex);
  }

  // ---- Ortak parçalar ----
  // Bir malzemenin harflerini başka malzemeye çevirir (ortak pelerin gibi parçalar B ile yazılır).
  const cevir = (kareler, hedef) => kareler.map((rows) => rows.map((r) => [...r].map((ch) => {
    const i = MALZEME.B.indexOf(ch);
    return i < 0 ? ch : MALZEME[hedef][i];
  }).join('')));
  const PELERIN = [
    ['....2BB', '...2BBB', '...2BBb', '..2BBBb', '..2BBb@', '.2BBb@.', '.BBb@..', 'bb@b...'],
    ['....2BB', '...2BBB', '..2BBBb', '.2BBBBb', '.2BBBb@', '2BBBb@.', 'bBb@...', '.b@....'],
    ['....2BB', '..2BBBB', '.2BBBBb', '.2BBBb@', '2BBBb@.', 'bBBb@..', '.b@....', '.......'],
    ['....2BB', '...2BBB', '..2BBBb', '..2BBBb', '.2BBBb@', '.2BBb@.', 'bb.Bb..', '...b...'],
  ];
  const ATKI = [
    ['...22BB', '2BBBbb.', 'b@..2B.', '..2Bb..', '..b@...'],
    ['.2BB2BB', '2Bbbbb.', 'b..2BB.', '.2Bb@..', '.b@....'],
    ['.....BB', '.22BBb.', '2Bbb2B.', 'b@.2Bb.', '...b@..'],
    ['...2BBB', '.2BBbb.', '2Bb2B..', 'b@2Bb..', '..b@...'],
  ];
  const pelerin = (m) => ({ ox: -3, oy: 7, kareler: cevir(PELERIN, m) });
  const atki = (m) => ({ ox: -5, oy: 6, kareler: cevir(ATKI, m) });

  // Bacaklar: açık adım ve kapalı adım yazılır; 2. ve 3. karede yakın bacak ile uzak bacağın tonu yer değiştirir.
  // Yakın bacak '4' 'D', bot '5' 'E'; uzak bacak 'd' '$', bot 'e' '%'.
  const DEGIS = { 4: 'd', D: '$', d: '4', $: 'D', 5: 'e', E: '%', e: '5', '%': 'E' };
  const takas = (rows) => rows.map((r) => [...r].map((ch) => DEGIS[ch] || ch).join(''));
  const adim = (acik, kapali) => [acik, kapali, takas(acik), takas(kapali)];
  const BACAK = {
    // Levhalı zırh: dizlik ve sivri çelik burun.
    zirh: adim(
      ['..ddd44D...', '.dd$..4DD..', '.dd...3C4D.', 'd$......4D.', 'ee%.....5EE'],
      ['..ddd44D...', '...dd.4DD..', '..dd$..3C5.', '...d$....E.', '...ee%.....']),
    // Uzun çizme: diz altından katlı ağız.
    cizme: adim(
      ['..ddd44D...', '.dd$..4DD..', 'eee...555E.', 'ee%.....5E.', 'e%......5EE'],
      ['..ddd44D...', '...dd.4DD..', '..eee..55E.', '...e%...5E.', '...ee%.....']),
    // Bol şalvar / hakama: dizde kabarık, bilekte dar.
    bol: adim(
      ['.dddd444D..', '.ddd$.4DDD.', 'dddd$..4DDD', '.d$.....4D.', 'ee%.....5EE'],
      ['..ddd444D..', '..dddd4DDD.', '..ddd$.4D5.', '...d$....E.', '...ee%.....']),
    // Yere yakın cüppe: yalnız ayak uçları görünür.
    cuppe: adim(
      ['.2BBBBBb...', '.2BBBBBBb..', '2BBbBBbBb..', '2Bb@BBb@Bb.', '.ee%....5E.'],
      ['.2BBBBBb...', '.2BBBBBb...', '.2BbBBbBb..', '..Bb@Bb@b..', '...ee%.5E..']),
    // Tombul kısa bacak (şişme giysi, gövde uzun).
    tombul: adim(
      ['...........', '.dddd44DD..', '.ddd$.4DDD.', 'eee%...55E.', 'ee%.....5EE'],
      ['...........', '..ddd44DD..', '..ddd$4DD5.', '...ee%..5E.', '...ee%.....']),
    // Perdeli ayak: ince bacak, geniş yassı palet.
    palet: adim(
      ['..ddd44D...', '..dd$.4DD..', '.dd$...4D..', '.5e.....5E.', 'eee%...5EEE'],
      ['..ddd44D...', '...dd.4DD..', '...dd..4D5.', '...e%...55E', '..eeee%..E.']),
    // Piston bacak: eklem topları ve kutu ayak.
    piston: adim(
      ['..zZ.sz....', '.d$...4D...', '.zZ....sz..', 'd$......4D.', 'eee%...55EE'],
      ['...zZsz....', '...d$.4D...', '...zZ..sz5.', '...d$...5E.', '..eee%.....']),
    // Tahta bacak: yakın bacak çizmeli, uzak bacak yontma ahşap (kare 2 ve 3'te de ahşap kalır).
    tahta: [
      ['..ddd44D...', '.dd$..4DD..', '.tu...555E.', '.tu.....5E.', '.uU.....5EE'],
      ['..ddd44D...', '...dd.4DD..', '...tu..55E.', '...tu...5E.', '...uU......'],
      ['..44Dddd...', '.4DD..dd$..', '555E...tu..', '5E......tu.', '5EE.....uU.'],
      ['..44Dddd...', '...4D.dd$..', '..555E.tu..', '...5E...tu.', '...5EE.....'],
    ],
  };

  // ---- Eldeki eşya ----
  // Satırlar kabzadan uca doğru; sütun 2 = el (u = 0), orta satır = bıçak ekseni. '.' boş.
  // Bıçak uzarsa (vuruş) 4. sütun (sap) tekrarlanır. Açı ne olursa olsun ters eşlemeyle delik kalmaz.
  const SILAH = {
    kilic: ['..3........', 'Cc.sSSSSSSs', '..czzzzzz..'],
    hilal: ['........sSS', '.......sSw.', 'tu.TtTtsSz.', '.......zsS.', '........zss'],
    yastik: ['...1AAAAAA1', '..1AAAaAAAA', '..aAAAAAAaA', '..aAaAAAAAa', '...aaaaaaa.'],
    katana: ['...3.....Ss', 'uU.cSSSSSs.', '...#zzzz...'],
    supurge: ['.......TTTT', '......CTtTt', 'tu.TtTCtTtT', '......ctutu', '.......uuuu'],
    zipkin: ['.......3CC3', '......3c...', 'Cc.3CCCCCC3', '......3c...', '.......cccc'],
    tava: ['.......zzz.', '......zZZZz', 'uu.zzzZZZZz', '......zZZZz', '.......zzz.'],
    pala: ['........SSs', '...3..SSSSS', 'uU.CsSSSSz.', '...cszzz...', '...........'],
    kement: ['......TTTT.', '.....T....T', 'tt.TtT....t', '.....t....t', '......tttt.'],
    klavye: ['...AAAAAAAA', '...AgAgAgAg', 'Aa.aAAgAAAA', '...AgAgAgAg', '...aaaaaaaa'],
    asa: ['............', '........33..', 'Cc.3CCCC33C.', '........Cc..', '............'],
    balta: ['.....sSS...', '......sSSS.', '......zSSSS', 'tu.TtTtTtt.', '......zSSSS', '......zsss.', '.....zss...'],
    zincir: ['.........Ss', 'uU.zszszSSs', '.........zz'],
    kazma: ['.......Ss..', '........Ss.', '........sS.', 'uu.TtTttsS.', '........sS.', '........zs.', '.......zz..'],
    kristal: ['........gG.', '.......3gwg', 'tu.TtTt3GgG', '.......cGGg', '........cG.'],
    anahtar: ['.......sS..', '......sSS..', 'zz.sSsSs...', '......zss..', '.......zz..'],
    firca: ['.......C...', '......CCoo.', 'tT.TTTcoooo', '......ccoo.', '.......c...'],
    bayrak: ['....CCCCCC.', '....CCwCCc.', '....cCCCc..', 'zz.sSsSsSss', '...........'],
    baston: ['........CwC', '........w.w', 'wC.CwwCCwCC', '...........', '...........'],
    somun: ['.......zSs.', '......sS.SS', 'Cc.sSsSs...', '......sS.SS', '.......zzs.'],
    neon: ['...C.......', 'oo.CGGGGGGw', '...cgggggg.'],
    alev: ['.....g..g..', '....gGg.Gg.', 'uU.CGwGwGwg', '....gGggGg.', '......g..g.'],
    mizrak: ['.......3S..', '......3SSS.', 'Cc.3CCCSwSS', '......cSSS.', '.......cs..'],
    goz: ['.......CC..', '......Cc.C.', 'tu.TtTcggoC', '......cggg.', '.......cc..'],
    kuyruklu: ['......w.gg.', '....g..gGGg', 'Cc.3CCggGwG', '....g..gGGg', '......w.gg.'],
    peynirbicagi: ['......SSSS.', '...cSSS.SSS', 'uU.cSSSSSS.', '...czzz.zz.', '...........'],
    pompa: ['........cC.', '.......cCC.', 'tT.TTTTCCC.', '.......cCC.', '........cC.'],
    kraliyet: ['.......3.3.', '......3CCC.', 'Cc.3CCCggC3', '......cCCc.', '.......c.c.'],
    ulu: ['..33.......', '...CSSSSSs.', 'Cc.CwwwwwwS', '...cssssss.', '..cc.......'],
    testere: ['....S.S.S.S', '...sssssssZ', 'AA.ZgZgZgZs', '...zzzzzzzZ', '....z.z.z.z'],
    yildiz: ['........g..', '.......GwG.', 'tu.TtTgwGwg', '.......GwG.', '.......g.g.'],
    rune: ['..33.......', '...CsSSSSS.', 'uU.CgSgSgSs', '...czzzzz..', '..cc.......'],
  };

  // ---- Skin şekilleri ----
  const SEKIL = {
    // Kuyruklu tüy, yarıklı miğfer, omuzluk, armalı kalkan.
    klasik: {
      mal: { A: '@H', B: '@T', C: '@G', D: '@L', E: '@F', F: '@P' }, ek: { v: '@V' },
      bas: ['....66F.......', '..66FFFF......', '.6FFff^FF.....', '.Ff^.11Aa.....', 'Ff^.11AAAa....', 'f^..1AAAAAa...', '^...1Aavvvv...', '....1AAa!a!...', '.....aAAAa....'],
      ust: ['..11Aa3C1Aa...', '..1AaBB2Bba...', '333CCB3Cb.....', '3B2BcBCBb.....', '3BCBcCC3c.....', 'cBBb#B2Bb.....', '.cb#.b.2B.....'],
      bacak: 'zirh', kol: 'A', el: 'C', silah: 'kilic',
    },
    // Hilal sorguç, omuzdan yere yıldızlı pelerin, ince zırh.
    'gumus-ay': {
      mal: { A: '@H', B: '#3f5388', C: '#c9d8f6', D: '@L', E: '@F' }, ek: { g: '#a9ccff' },
      bas: ['.....3CCC.....', '....3CC.......', '....3C........', '....3CC1Aa....', '....cCCCCAa...', '....11AAAAa...', '....1ooogogo..', '....1AAaAAa...', '....2bAAab....'],
      ust: ['..22BBCCBBb...', '..2Bw11Aab....', '..BBb1CAa.....', '..BwbaAAa.....', '..2Bb3CCc.....', '..BBb@aAa.....', '..Bwb.........', '..bB@.........'],
      arka: [{ ox: -3, oy: 7, kareler: cevir(PELERIN, 'B').map((k, i) => k.map((r, j) => (j === 3 + (i & 1) ? r.replace(/B(?=[Bb])/, 'w') : r))) }],
      bacak: 'zirh', kol: 'A', el: 'a', silah: 'hilal',
    },
    // Sarkan ponponlu uyku başlığı, uykulu yüz, çizgili pijama, elde yastık.
    pijama: {
      mal: { A: '@T', B: '#a9c4ff', C: '#e6ebf8', D: '#a9c4ff', E: '#e98aa8', F: '#f0bd97' }, ek: { k: '#d9785f' },
      bas: ['.....11A......', '...11AAAa.....', '..1AAaAAAa....', '.1Aa1AAAAAa...', '1Aa.3CCCCCCc..', 'Aa..66FFFFFf..', '33C.6FooFoo...', 'CCc.6kFFFkf...', '.c...fFFff....'],
      ust: ['...2B3BB3Bb...', '..2BA2BA2Bb...', '..2BA2BABb....', '..6FA2BAbA....', '...bA2BAb.....', '...2BA2BAb....'],
      bacak: 'bol', kol: 'B', el: 'F', silah: 'yastik',
      malSilah: { A: '#f1ecdf' },
    },
    // Geniş enselikli kabuto, çiçek alınlık, plakalı omuz, bol hakama.
    'sakura-samuray': {
      mal: { A: '@T', B: '#e4d6e6', C: '@P', D: '#9c4068', E: '@F', F: '#f0c6a4' },
      bas: ['...3C....3C...', '....3C..3C....', '.....CwwC.....', '....11CCAa....', '...11AAAAAa...', '..11AAAAAAAa..', '.1AAaF6oFoF...', '1AAa!fFFFFf...', 'aa!..!aaa!....'],
      ust: ['.3CC2BBBBCCc..', '.1Aac2B2cAAa..', '.3Cc#B2Bb.....', '.1AacbBcb.....', '..6F3CCCc.....', '..2Bb@2Bb.....'],
      arka: [{ ox: -4, oy: 5, rows: ['C....', '3C..C', '.c.C.', '.....', 'C....'] }],
      bacak: 'bol', kol: 'B', el: 'F', silah: 'katana',
    },
    // Baş aşağı teneke kova, göz delikleri, yamalı tulum, süpürge.
    'kova-kafa': {
      mal: { A: '#a7b1c2', B: '@T', C: '@P', D: '#7d6a52', E: '@F' }, ek: { k: '#d9a441' },
      bas: ['....1AAAAa....', '...1a!!!!aa...', '...1AAAAAAa...', '...3CCCCCCc...', '..11AAAAAAAa..', '..1AowAAowAa..', '..1AooAAooAa..', '.11AAAAAAAAa..', '.1aaaaaaaaaa!.'],
      ust: ['.z..2BBBBb..z.', '.z.2BkkBBBb.z.', '..zzzkkzzzzz..', '...BbBBCCb....', '...bTtTtTu....', '...2BbBBBb....', '....b..b......'],
      bacak: 'bol', kol: 'B', el: 'B', silah: 'supurge',
    },
    // Küre dalgıç başlığı, yuvarlak lomboz, hava tüpü, palet, zıpkın.
    'mercan-dalgic': {
      mal: { A: '#f08a5c', B: '@T', C: '@G', D: '@L', E: '@P' }, ek: { k: '#8fe9ff', K: '#3f9fc4' },
      bas: ['.....3CCc.....', '....11AAa.....', '..11AAAAAAa...', '.11AAA3CCCca..', '.1AAA3kwkkKc..', '.1AAACkokoKc..', '.AAAaCkkkKKc..', '..AAaacCCcca..', '...aaAAAAa....'],
      ust: ['..3CCCCCCCCc..', '..2BBBCCBBb...', '..2BbB3cBb....', '..3CbBBBBb....', '...bCCzCCc....', '...2BBBBBb....'],
      arka: [{ ox: -3, oy: 5, rows: ['..zz', '.zZ.', '3CCc', 'sszZ', 'sszZ', 'sszZ', 'sszZ', '3CCc'] }],
      bacak: 'palet', kol: 'B', el: 'C', silah: 'zipkin',
    },
    // Kabarık aşçı kepi, burma bıyık, çift düğmeli ceket, önlük, tava.
    sef: {
      mal: { A: '#f3eee2', B: '#dcd9e6', C: '#d5402f', D: '@T', E: '@F', F: '#efb88c' },
      bas: ['...11A.1Aa....', '..1AAAAAAAaa..', '..AAAaAAaAAa..', '..aAAaAAaAa!..', '....aAaAaA....', '....1AAAAAa...', '....6FoFFo....', '....FuUFuUu...', '.....fFFFf....'],
      ust: ['...233CCCcb...', '..2BB2CcBBb...', '..2BboBBoB....', '..6FbBBBBb....', '...bboBBob....', '...1AAAAAa....', '...1AAaAAa....', '...1AaAAa.....', '...aAAaa......'],
      bacak: 'bol', kol: 'B', el: 'F', silah: 'tava',
    },
    // Katlı sarık, yüzü örten eşarp, savrulan uç, uzun cübbe, pala.
    'vaha-bedevi': {
      mal: { A: '#f3dfb4', B: '@T', C: '@P', D: '@L', E: '@F', F: '#b9794a' }, ek: { k: '@G' },
      bas: ['.....11Aa.....', '...11AAAAAa...', '..1AAaaAAaAa..', '..1aAAAAaaAAa.', '..AAAAkkAAAa..', '...3C6FFFFf...', '...3CFoFFoF...', '..3CCC3CCCCc..', '.3CCccCCCCc...'],
      ust: ['3CCc2B3CCBb...', '3Cc2BBACBBb...', 'Cc.2BbABBb....', 'c..6FbABBb....', '...kkkkkkk....'],
      bacak: 'cuppe', kol: 'B', el: 'F', silah: 'pala',
    },
    // Kalkık kenarlı geniş şapka, boyunluk, yelek, yıldız rozet, kement.
    kovboy: {
      mal: { A: '#a5673a', B: '#7a4526', C: '#d8432f', D: '#5f79ad', E: '#6b3f22', F: '#efb88c' }, ek: { g: '#ffd65a', k: '#f0e2c4', K: '#c9b48e' },
      bas: ['....11A.1Aa...', '....1AAaAAa...', '....1AAAAAa...', '1A..3CCCCCc.1A', '1AAAAAAAAAAAAa', '.aaaaaaaaaaaa.', '....6FoFFo....', '...3CCFFFfC...', '...33CCCCCc...'],
      ust: ['..k2B3CCcBb...', '.kk2BkCckBbk..', '.kKBbkkkgBb...', '..6FbkkkBb....', '...uukgkuu....', '....d44Du.....', '....!..!......'],
      bacak: 'cizme', kol: 'F', kolRenk: '#f0e2c4', el: 'F', silah: 'kement',
    },
    // Derin kapüşon, karanlık yüzde ışıyan kod, kulaklık, antenli sırt çantası.
    hacker: {
      mal: { A: '#4d6652', B: '#2f5a40', C: '@P', D: '#3a4b58', E: '#22362c' }, ek: { g: '@P', k: '#0c2417' },
      bas: ['....11AAa.....', '...1AAAAAAa...', '..1AAAAAAAAa..', '..1AA!kkkk!a..', '.3CAakgkkgka..', '.3CAakkkkkka..', '..cAakgkgkg...', '..aAA!kkkk!...', '...aaAaAAa....'],
      ust: ['...2BAaaABb...', '..2BBbwBwBb...', '..2BbBgBBb....', '..BBbgggBb....', '...bBBBBBb....', '...bb@bb@b....'],
      arka: [{ ox: -3, oy: 1, rows: ['.g..', '.z..', '.z..', '.z..', '.z..', '.z..', '4DDd', '4DgD', '4DDd', 'dDgd', 'd$$$'] }],
      bacak: 'bol', kol: 'A', el: 'a', silah: 'klavye',
      malSilah: { A: '#4f5b6b' },
    },
    // Üç köşeli şapka, göz bandı, sakal, uzun redingot, tahta bacak, geniş pala.
    korsan: {
      mal: { A: '#3b3550', B: '#33549c', C: '@G', D: '#cbb393', E: '#4a3428', F: '#e8a87c' }, ek: { k: '#c8372b', K: '#8e2a2f', g: '#fff2b8' },
      bas: ['......1Aa.....', '..1A.1AAAa.1A.', '..1AA1AwAAAAa.', '..AAAAwwwAAAa.', '..3CCCCCCCCCc.', '...k6FooooF...', '..kK6FFooFo...', '..K.uuFFFuu...', '....uUuuuUu...'],
      ust: ['..2BBCuuCBBb..', '..2BC3wwCBBb..', '..2BbCwwCb....', '..3CbkkkkK....', '..2BbCCgCb....', '..BBb@d4bB....', '..BBb..4BBb...', '..bb@...bb@...'],
      bacak: 'tahta', kol: 'B', el: 'F', silah: 'pala',
    },
    // Kürklü yanaklı maymun yüzü, yaprak taç, omuz atkısı, kıvrık kuyruk, iki ucu altın sırık.
    wukong: {
      mal: { A: '#c98236', B: '@T', C: '#ffcf4a', D: '#e0a83a', E: '@F', F: '#f4cf9e' }, ek: { g: '#e8402b' },
      bas: ['.....3..3..3..', '.....3C3C.C...', '....3CCgCCc...', '..1A1AAAAAAa..', '.1A6AFFAFFAa..', '.1Af6FoFoFFa..', '.aAA6FFFFFf...', '..aAA6FffF....', '....aAFFf.....'],
      ust: ['.2BBC3CC3Cb...', '2BBbCAACAAa...', '.BbA3CAACc....', '..6A2BCBBb....', '...3CCCCCc....', '...2BbCBBb....', '...bb..Bb.....'],
      arka: [{ ox: -5, oy: 4, kareler: [
        ['.1AA..', '1a.a..', 'A.....', 'Aa....', '.Aa...', '.1Aa..', '..1AAA', '...aaa'],
        ['1AA...', 'a.1a..', '..A...', '.1A...', '.Aa...', '.1Aa..', '..1AAA', '...aaa'],
        ['.1AA..', '1a.a..', 'A.....', 'Aa....', '.Aa...', '.1Aa..', '..1AAA', '...aaa'],
        ['..1AA.', '.1a.a.', '.A....', '.Aa...', '..Aa..', '..1Aa.', '...1AA', '....aa'],
      ] }],
      bacak: 'bol', kol: 'A', el: 'F', silah: 'sirik',
    },
    // Kalın boynuzlu miğfer, örgülü kızıl sakal, kürk omuz, yuvarlak kalkan, çift ağızlı balta.
    viking: {
      mal: { A: '@H', B: '#8a5a38', C: '#e7d8b4', D: '#6f5a4a', E: '@F', F: '#d9682c' }, ek: { k: '#efb88c', g: '@G', r: '#b63a2e' },
      bas: ['.3C........3C.', '3C..........3C', '3Cc..11Aa..3Cc', '.CCc11AAAa3Cc.', '..ccAAgAAac...', '....gggggg....', '....6koFko....', '...6FkkFkkF...', '...6FFffFFf...'],
      ust: ['.3C3CFFFFC3Cc.', '3CCcfFFfFcCCc.', '.zzzzFfFb.....', 'zrrwwzfBb.....', 'zrgwwz3Cg.....', 'zwwrrz2Bb.....', '.zzzz..b......'],
      bacak: 'cizme', kol: 'B', el: 'E', silah: 'balta', kolRenk: '#efb88c',
    },
    // Sıkı sargılı başlık, tek göz yarığı, uçuşan iki kuyruklu atkı, sırtta kılıç, zincir ve hançer.
    ninja: {
      mal: { A: '#4a5070', B: '#c5283a', C: '#7c86a8', D: '#3b4060', E: '#262a40', F: '#efb88c' },
      bas: ['', '', '....11AAa.....', '...11AAAAa....', '...1AAACCCc...', '...1Aa!6FFFf..', '...1Aa!wowo...', '...1AAaaAAa...', '....2BBBBb....'],
      ust: ['...2BBBBBBb...', '..1AAbBbAAa...', '..1Aa1AaAa....', '..CCa!AaAa....', '...2BBBBBb....', '...aA!aA!.....', '...a...a......'],
      arka: [{ ox: -2, oy: 2, rows: ['3C.', 'Cc.', '.uU', '..z', '...', '...'] }, atki('B')],
      bacak: 'ince', kol: 'A', el: 'C', silah: 'zincir',
    },
    // Kürk çerçeveli kocaman kapüşon, kar gözlüğü, şişme mont, rulo matlı sırt çantası, kazma.
    'kutup-kasifi': {
      mal: { A: '#2a93a8', B: '#2a93a8', C: '#f4ead6', D: '#5a7f96', E: '#8a5a3c', F: '#f0bd97' }, ek: { k: '#ffb347', K: '#e07a2f' },
      bas: ['....11AAAa....', '..11AAAAAAAa..', '.1AAA3CCCC3C..', '.1AA3C6FFFFC3.', '.1AACC!!!!!!C.', '.1AACC!kK!kKC.', '.AAAC36FFFFCc.', '.aAAaC3CfFCc..', '..aaaaCCCCc...'],
      ust: ['..22BBbCCbBb..', '..2BBBB2BBBb..', '.22BBbBcBBb...', '..5EbBBcBBb...', '..2BBBB2BBb...', '..2BkkkkkBb...', '..3CCCCCCCc...'],
      arka: [{ ox: -6, oy: -2, rows: ['.TT.', 'Tz.T', 'TtTt', 'T.zt', 'TtTt', 'T.zt', '.tu.', '..u.', '..u.'] }, { ox: -4, oy: 6, rows: ['.3KkK', '.cKkK', '5EEe.', '5EEEe', '5EeEe', '5EEEe', 'eEEe%'] }],
      bacak: 'tombul', kol: 'B', el: 'E', silah: 'kazma',
    },
    // Geriye kıvrılan sivri şapka, geniş kenar, uzun ak sakal, yıldızlı cübbe, kristalli asa.
    buyucu: {
      mal: { A: '#5b45a8', B: '#6b4fb0', C: '#ffd166', D: '@L', E: '#4a3560', F: '#ece8f6' }, ek: { g: '#c084fc', G: '#8b4fd1', k: '#efb88c' },
      bas: ['.1AAa.........', '1Aa1AAa.......', 'a..1AwAAa.....', '....1AAAAa....', '...3CCgCCCc...', '.11AAAAAAAAAa.', '1aaaaaaaaaaaaa', '....6kokkoF...', '....6FkkkFF...'],
      ust: ['...26FFFFFb...', '..2BbFFFFfb...', '..2Bw6FFFb....', '..3CbFFFf.....', '...2BFFfBb....', '...2BbFf......', '......f.......'],
      bacak: 'cuppe', kol: 'B', el: 'k', silah: 'kristal',
    },
    // Kutu kafa, tek geniş ekran, çatal anten, göğüs paneli, piston bacak, kıskaç anahtar.
    robot: {
      mal: { A: '#aab8c9', B: '#5f7f9e', C: '@G', D: '@L', E: '#4d5a70' }, ek: { g: '#6df2ff', k: '#12303f', r: '@P' },
      bas: ['....r.....r...', '....z.....z...', '....zz...zz...', '..11AAAAAAAa..', 'zz1AkkkkkkkAzz', 'zZ1AkgkkkgkAzZ', '..1AkgkkkgkA..', '..AakkgggkkA..', '..aaaaaaaaa!..'],
      ust: ['.CC..zZzZ..CC.', '.3C2BBBBBBb3C.', '.zZ2BkkkCBb...', '.zZBBkrgCBb...', '.sSbBkkkCBb...', '...bbbbbbb@...'],
      bacak: 'piston', kol: 'A', el: 'z', silah: 'anahtar',
    },
    // Hasır koni şapka, mürekkep damlatan siyah kimono, uçuşan kuşak, dev fırça.
    'murekkep-usta': {
      mal: { A: '#e3cf9d', B: '#2e2b45', C: '@P', D: '#d9d2c0', E: '#4a3a30', F: '#efc49c' },
      bas: ['......1.......', '.....11A......', '...11AaAAa....', '..1AaAAaAaA...', '.1AAaAAaAAaAa.', '1AaAAAaAAAaAAa', '...!^F^FFF!...', '....fFwwwwf...', '.....fwwwf....'],
      ust: ['..22BBwwwBBb..', '.2BBB2wwBBBBb.', '.2BBb@BwBb....', '.BBb@bBBBb....', '..6F3CCCCc....', '...2Bb2BBb....', '..2BBb@BBb....', '..bB@.bBb@....', '...o....o.....'],
      arka: [atki('C')].map((p) => ({ ox: -4, oy: 10, kareler: p.kareler.map((k) => k.slice(0, 4)) })),
      bacak: 'bol', kol: 'B', el: 'F', silah: 'firca',
    },
    // Dev cam küre, yaşam destek çantası, şişme beyaz tulum, bayrak direği.
    astronot: {
      mal: { A: '#e9edf4', B: '#dfe4ee', C: '@P', D: '#cfd6e2', E: '#8390a8', F: '#efb88c' }, ek: { k: '#2b4f86', K: '#1d3563', g: '#7fd3ff', y: '#ffd166' },
      bas: ['...11AAAAa....', '..1AkkkkkkAa..', '.1AkwwkkkkkAa.', '.1kwwkkkkkkKa.', '.1kwkoffofkKa.', '.1kkkwfffwkKa.', '.AAkkkkkkKKAa.', '..AAKKKKKKAa..', '...aaaaaaaa...'],
      ust: ['..3CCAAAAACCc.', '..2BBBBBBBBb..', '.22BgkkCyBBb..', '.EEbkkkkkBb...', '..BBb2BBBb....', '..3CCCCCCCc...', '..2BBB2BBBb...'],
      arka: [{ ox: -4, oy: 1, rows: ['y..', '.z.', '.z.', '.z.'] }, { ox: -4, oy: 5, rows: ['.1AAA', '1AAAA', '1ACCa', '1AAAa', '1AkAa', '1AAAa', 'aAAa!', '.ee%.'] }],
      bacak: 'tombul', kol: 'B', el: 'C', silah: 'bayrak',
      malSilah: { C: '#2f6fd1' },
    },
    // Ponponlu kırmızı başlık, bulut sakal, göbekli kaftan, sırtta hediye çuvalı, şeker baston.
    'noel-baba': {
      mal: { A: '@H', B: '#c8433b', C: '#f6f1e6', D: '#b03a36', E: '#3a2a2c', F: '#f0b48e' }, ek: { g: '#ffd166', k: '#d9785f' },
      bas: ['....11AAa.....', '..11AAAAAAa...', '.1AAa1AAAAa...', '33C.1AAAAAAa..', 'CCc3CCCCCCCCc.', '....6FFFFFf...', '...36oFkFoC...', '...3C3CCC3C...', '...3CCCCCCc...'],
      ust: ['..2B3CCCCCcb..', '.22BB3CCCcBBb.', '.2BBBb3CcBBb..', '.5EbBB3CBBBb..', '..oooogggoo...', '..2BBB3CBBb...', '..3CCCCCCCCc..'],
      arka: [{ ox: -7, oy: 4, kareler: [0, 1, 0, 1].map((i) => (i
        ? ['.....gg..', '...TTTt..', '..TTttttt', '.TTttttuu', '.Ttttttuu', '.Tttttuu.', '.ttttuuU.', '..uuuUU..']
        : ['....gg...', '..TTTt...', '.TTttttt.', 'TTttttuuu', 'Ttttttuuu', 'Tttttuuu.', 'ttttuuU..', '.uuuUU...'])) }],
      bacak: 'tombul', kol: 'B', el: 'C', silah: 'baston',
      malSilah: { C: '#e0453c' },
    },
    // Gözlüklü silindir şapka, dişli omuz, bacalı kazan sırtlığı, deri önlük, dev somun anahtarı.
    'buhar-muhendisi': {
      mal: { A: '#5c463a', B: '#8a5c3a', C: '@G', D: '#6f6552', E: '#4a3324', F: '#e8ae84' }, ek: { k: '#7fe0d0', K: '#3a8f8a', m: '#e9e4dc', n: '#b9b2ae', g: '#fff2b8' },
      bas: ['....1AAAAa....', '....1AAaAa....', '....1AAaAa....', '...3CC3CCCc...', '...Ckk#CkkC...', '..11AAAAAAAAa.', '....6FoFFo....', '....FuuuuuF...', '.....fFFFf....'],
      ust: ['.3.32B1AABb...', '3CCCcB1ACBb...', '.C#CcbACAb....', '3CCCcbAACb....', '.c.cbCCgCc....', '...2BBABBb....', '...bBbABb.....'],
      arka: [{ ox: -5, oy: 3, rows: ['.33CC.', '..cC..', '..cC..', '.3CCCc', '3CCCCC', '3CkCCc', 'cCCCCc', '3CCCCc', 'cccc#.'] }],
      sal: [{ ox: -6, oy: -2, hiz: 3, rows: [['..mm...', '.mmmn..', '..mn...', '..mm...'], ['mm.....', 'mn.mm..', '.mmmn..', '...mm..']] }],
      bacak: 'cizme', kol: 'B', el: 'E', silah: 'somun',
    },
    // Yüksek at kuyruğu, tek parça neon vizör, çapraz yakalı uzun palto, tek omuz plakası, ışık bıçağı.
    'siber-ronin': {
      mal: { A: '#dfe3f5', B: '#4a3d96', C: '@G', D: '#3a3170', E: '#8f86d8', F: '#e3b79a' }, ek: { g: '@P', G: '#a8fbff' },
      bas: ['...1AA........', '..1AAAa.......', '..AaCC........', '..a.1CAAa.....', '....1AAAAAa...', '...1AAAaAAAa..', '...1AaAFFaFf..', '...AagggggGGG.', '...a.fFFFFf...'],
      ust: ['.55EE2BFCBb...', '5EEEeBBCBBb...', '.eeeb2CBBb....', '...BbCBBBb....', '..FooooooC....', '..2BBBb2BBb...', '..2BBb..BBb...', '..CCc...CCC...'],
      arka: [{ ox: -5, oy: 0, kareler: [
        ['....1A', '..1AAa', '.1Aa..', '1Aa...', 'Aa....', '.a....'], ['...11A', '.1AAAa', '1Aa...', 'Aa....', 'a.....', '......'],
        ['....1A', '.11AAa', '1AAa..', 'Aa....', '......', '......'], ['....1A', '..1AAa', '.1AAa.', '1Aa...', '.Aa...', '......'],
      ], bas: true }, pelerin('B')],
      bacak: 'ince', kol: 'B', el: 'F', silah: 'neon',
    },
    // Geriye kıvrık dev boynuzlar, korlu yüz, dikenli omuz, çatlaklarından lav sızan zırh, alev kılıç.
    'cehennem-katili': {
      mal: { A: '#5f8a48', B: '#7a2a1c', C: '#e8d8b0', D: '#4a6b3c', E: '#3a2620' }, ek: { g: '#ffb52e', G: '#ff7a1a', k: '#2a1410' },
      bas: ['3C..........3C', '3Cc........3Cc', '.3CCc....3CCc.', '..cCCc11ACCc..', '....c1AAAAc...', '...11AAAAAAa..', '...1AkgkkgkA..', '...1AAkGGkAa..', '....aGgGgGa...'],
      ust: ['3.C1AAAAAA1C.3', '.3AAaAAgAAAa3.', '.1Aaa2Gg2ba...', '..Aa!BgGBb....', '..CCbBBgBb....', '...3aCCCaC....', '...b@bGb@b....', '....@..@......'],
      sal: [{ ox: 1, oy: -1, hiz: 9, rows: [['...g...', '..gGg..'], ['....g..', '..gGG..']] }],
      bacak: 'zirh', kol: 'A', el: 'C', silah: 'alev',
    },
    // Açık tüylü kanatlar, hale, açık yüzlü altın miğfer, beyaz etek, ışık mızrağı.
    'semavi-sovalye': {
      mal: { A: '@H', B: '#3f55b0', C: '#f7f4ea', D: '@L', E: '#a87a2a', F: '#f3c39c' }, ek: { g: '#fff0a0' },
      bas: ['...ggggggg....', '..g.......g...', '...ggggggg....', '....11AAa.....', '...11AACAAa...', '..CC1AAAAAa...', '...CAFoFFoF...', '....aFFFFFf...', '.....aFFf.....'],
      ust: ['..11A3CC3AAa..', '..1Aa2CCBAa...', '..CCb2BBBb....', '..AAbB3Bb.....', '...33CCCCc....', '...3CcC3Cc....', '...3Cc.3Cc....', '...cc...c.....'],
      arka: [{ ox: -7, oy: 2, kareler: [0, 1, 0, 1].map((i) => (i
        ? ['3C.......', '3CC......', '.3CC3C...', '.3CCCCC..', '..3CCcCCC', '..3CCcCCc', '...cCcCc.', '....ccc..']
        : ['.........', '33C......', '3CCC3C...', '.3CCCCC..', '3CCCcCCCC', '.3CCcCCcc', '..cCCcCc.', '...cccc..'])) }],
      bacak: 'zirh', kol: 'A', el: 'A', silah: 'mizrak',
    },
    // Şişkin mürekkep balığı başı, dokunaç sakal, yakalı cüppe, gözlü asa.
    'cthulhu-rahibi': {
      mal: { A: '@H', B: '@T', C: '#a98bff', D: '@L', E: '#2f4f58' }, ek: { g: '#ffe27a', k: '#7fe7d0' },
      bas: ['....11AAAa....', '..11AAAAAAAa..', '.1AAkAAAAAAAa.', '.1AAAAAkAAAAa.', '.1AkAAAAAAAAa.', '..AAAgg!Agg!..', '..aAAA!AAA!a..', '...aA1A1A1Aa..', '..CCA1AaAaA...'],
      ust: ['.3CCbA1A1AaC..', '..2B1A1aA.Ab..', '..2BA.Aa1AA...', '..1AbkaBab....', '...2B3CCBb....'],
      arka: [{ ox: -4, oy: 10, kareler: [
        ['..1AA', '.1Aa.', '1A...', 'Aa.1A', '.aAa.'], ['...1A', '.1AAa', '1Aa..', 'A....', 'a....'],
        ['..1AA', '1AAa.', 'Aa...', 'A.A..', '.a...'], ['...1A', '..1Aa', '.1Aa.', '.Aa..', '..aA.'],
      ] }, { ox: -2, oy: 4, rows: ['3C.', 'CCc', '.Cc'] }],
      bacak: 'cuppe', kol: 'B', el: 'A', silah: 'goz',
    },
    // Halkalı gezegen kafa, yıldız tozu pelerin, kuyruklu yıldız asası.
    'kozmik-gezgin': {
      mal: { A: '#8a5fd6', B: '#3c2c86', C: '#ffb86b', D: '#5a3fa6', E: '#e060b8' }, ek: { g: '#ff9ae2', G: '#ffd36e', k: '#5a3596' },
      bas: ['....11AAa.....', '...1gAAAAa....', '..1AAggAAAa...', '..1AAAAAAAAa..', '33AkwkAkwkAa33', '3C3kwkAkwk33CC', '.CCCCCCCCCCCc.', '...accccccaa..', '....aAAAa.....'],
      ust: ['..2BBCCCBBb...', '..2BwBBBBBb...', '..BBbBBGBb....', '..EEbwBBBb....', '...3CCCCCc....', '...2BBwBBb....', '...b@bBbB.....'],
      arka: [{ ox: -3, oy: 7, kareler: PELERIN.map((k, i) => k.map((r, j) => ((j + i) % 3 === 1 ? r.replace(/BB/, 'Bg') : (j + i) % 4 === 2 ? r.replace(/BB/, 'wB') : r))) }],
      bacak: 'cizme', kol: 'B', el: 'E', silah: 'kuyruklu',
    },
    // Delikli dev peynir dilimi kafa, tekerlek gövde, peynir bıçağı.
    'peynir-sovalye': {
      mal: { A: '@H', B: '#f0a93a', C: '#fff3b8', D: '#e0962e', E: '@F' }, ek: { k: '#b8701e', r: '#d8432f' },
      bas: ['............3.', '.........33CC.', '......33CCAAA.', '...33CCAAAAAA.', '.3CCAAkkAAAAA.', '.1AAAAkkAoAAo.', '.1AkAAAAAoAAo.', '.1AAAAAkAAAAA.', '.aaaaaaaaaaaa.'],
      ust: ['...2BBrrBBb...', '..2BBBBBrBBb..', '..BBkkBBBBb...', '..CCkkBBkBb...', '..BBBBBBBBb...', '...bBkBBbb....'],
      bacak: 'tombul', kol: 'A', el: 'C', silah: 'peynirbicagi',
    },
    // Tombul ördek tulumu: gaga siperli başlık, kıvrık kuyruk, can simidi, perdeli ayak, pompa.
    'lastik-ordek': {
      mal: { A: '@H', B: '#ffc21f', C: '@T', D: '#ff8c1a', E: '#ff7a14', F: '#f4c098' }, ek: { r: '#e8402b', k: '#ffffff' },
      bas: ['.....1.1......', '....11AAa.....', '...1AAAAAa....', '..1AAAAAAAa...', '..1AAkoAAAa...', '..1AAooA3CCCC.', '..1AAAACCCCCc.', '..AAA!FoFFo...', '...aAafFFf....'],
      ust: ['..22BBBBBBb...', '.2BBBBBBBBBb..', '.2BaaBBBBBb...', '.BB1AabBBBb...', '.kkrrkkrrkkr..', 'kkrrkkrrkkrrk.', '..bbBBBBBb@...'],
      arka: [{ ox: -4, oy: 7, rows: ['.1....', '.1A...', '1AAa..', '.AAAA.', '..aAAA'] }],
      bacak: 'palet', kol: 'B', el: 'B', silah: 'pompa',
      malSilah: { C: '#e8402b' },
    },
    // Yüksek taç, gür sakal, benekli kürk yaka, yere değen mor pelerin, asa.
    kral: {
      mal: { A: '#9d63e6', B: '#7a3fc4', C: '@P', D: '#5f3a9c', E: '#c9a030', F: '#efb88c' }, ek: { g: '#ff4d6d', k: '#f6f1e6', K: '#cfc6d8', h: '#8a5636', H: '#5f3826' },
      bas: ['...3..3C..3...', '...3C.3C.3C...', '...3CC3CC3C...', '...3CgCCgCCc..', '...cCCCCCCcc..', '...h66FFFFF...', '...h6FoFFoF...', '...hhFhhhhf...', '...Hhhhhhh....'],
      ust: ['..kkkkhhhkkk..', '.kKokkhhkokK..', '.2KkokkkKb....', '..6F3CgCAa....', '...3CCgCCc....', '...1AaCAAa....', '...kkKckkK....'],
      arka: [{ ox: -3, oy: 8, kareler: PELERIN.map((k) => k.map((r) => r.replace(/[2Bb@]/, 'k'))) }],
      bacak: 'cizme', kol: 'B', el: 'F', silah: 'kraliyet',
    },
    // Güneş ışını taç, kanatlı omuz, baştan ayağa altın levha, güneş kalkanı, ulu kılıç.
    'efsane-altin': {
      mal: { A: '#ffcf1f', B: '#b5661a', C: '#fff0a6', D: '#dd9c22', E: '#8f5a1c', F: '#c8371f' }, ek: { v: '#3a2410', g: '#ff6a3a' },
      bas: ['', '', '......3C......', '....11AAAa....', '...11AACAAa...', '...1AACCCAa...', '...1Aavvvvv...', '...1AAaAvAa...', '....aAAAAa....'],
      ust: ['..1AA3CC3AAa..', '.1Aab1AACAAa..', '1AAAa1CCCa....', '1AgAa1ACAa....', '1gwgAF3CFf....', 'aAgAa1A1Aa....', '.aAa.1a.Aa....', '..a...........'],
      arka: [{ ox: -3, oy: -2, bas: true, rows: ['...3..3..3..3..', '....C.CCC.C....', '..3.CBBBBBC.3..', '...CBBBBBBBC...', '.3CBBBBBBBBBC3.', '...CBBBBBBBC...', '.3CBBBBBBBBC...', '...CbbbbbC.....', '..3.CCCCC......'] }, pelerin('F')],
      bacak: 'zirh', kol: 'A', el: 'C', silah: 'ulu',
    },
  };
  BACAK.ince = adim(
    ['..dddDD....', '.dd$..4D...', '.d$....4D..', 'd$......4D.', 'ee%.....5EE'],
    ['..dddDD....', '...dd.4DD..', '...d$..4D5.', '...d$....E.', '...ee%.....']);
  SILAH.sirik = ['...........', '...........', '3C.CttttC3C', '...........', '...........'];

  // ---- Eski tema kostümleri ----
  const KOSTUM = {
    // Kor vizörlü ağır avcı zırhı: kemik dikenli omuz, sırtta kızgın egzoz, mermi kuşağı, testere kılıç.
    doom: {
      mal: { A: '#5c8a3c', B: '#46682f', C: '#c9a24a', D: '#4f7434', E: '#4a3428', F: '#d9c8a0' }, ek: { g: '#ffb000', G: '#ff6a1a', k: '#3a1c14' },
      bas: ['', '.....11AAa....', '...11AAAAAa...', '...1AA1AAAAa..', '..11Aa!!!!!a..', '..1AAkgggGGG..', '..1AAakkkkk!..', '..aAAzZzZzZ...', '...aa!zZz!....'],
      ust: ['.6.1AAaaA1Aa6.', '.F1AAAaAAAAaF.', '.1AAa3CbBAa...', '..AabB3CBb....', '..EEbBB3Cb....', '..CCkCCkCC....', '...2Bb@BBb....'],
      arka: [{ ox: -4, oy: 5, rows: ['.zZ..', '.GZ..', '5EEz.', '5EGEe', '5EgEe', '5EGEe', 'eEEe%', '.%%..'] }],
      sal: [{ ox: -5, oy: 1, hiz: 11, rows: [['..g.', '.gG.', '.Gg.', '..G.'], ['.g..', '..g.', '.gG.', '..G.']] }],
      bacak: 'cizme', kol: 'A', el: 'E', silah: 'testere',
    },
    // Kış bekçisi: zırh üstüne Noel başlığı, uçuşan çizgili atkı, çam işlemeli kazak, yıldız asa.
    xmas: {
      mal: { A: '#c8433b', B: '#2f6b4f', C: '#f2eee4', D: '#bec3cd', E: '#8a4a32', F: '#bec3cd' }, ek: { v: '#241d2e', g: '#ffd166', G: '#ffb02e' },
      bas: ['.....11Aa.....', '...11AAAAa....', '..1AAAaAAAa...', '..Aa33CCCCCc..', '....cCcCcCc...', '....6FFFFFf...', '....6Fvvvvv...', '....6FfFfFf...', '..AACCAACCAa..'],
      ust: ['..aCCAACCAAc..', '..2BBBgBBBb...', '..2BbCBCBb....', '..CCbCCCCb....', '...bCCuCCb....', '...3CACACc....', '...2BbBBb.....'],
      arka: [{ ox: -5, oy: 6, kareler: ATKI.map((k) => k.map((r, j) => [...cevir([[r]], 'A')[0][0]].map((ch, i) => (ch !== '.' && (i + j) % 4 > 1 ? 'C' : ch)).join(''))) }],
      sal: [{ ox: -3, oy: 0, hiz: 5, bas: true, rows: [['...A.', '33A..', 'CCc..'], ['....A', '..Aa.', '33C..', 'CCc..']] }],
      bacak: 'zirh', kol: 'B', el: 'A', silah: 'yildiz',
    },
    // Diyar muhafızı: zümrüt cübbe-zırh, bordo pelerin, altın yaka ve kuşak, runeli kılıç. Başlık skinden gelir.
    ultima: {
      mal: { A: '#d6a646', B: '#2f8f5b', C: '#d6a646', D: '@L', E: '@F', F: '#7a1f2b' }, ek: { g: '#5fe0a0', k: '#f0e2bc' },
      bas: ['...3..C..3....', '...3C.C.3C....', '...cCCCCCc....', '....66FFFf....', '...6FFFFFFf...', '...6F3CCCCc...', '...6Fooooo....', '...6FfFfFf....', '....fFFFf.....'],
      ust: ['.11AA3CC3AAa..', '.1Aa2BBkBAa...', '.F.2BBkBBb....', '..AAC2BkBb....', '..33CCCgCCc...', '..C2BbkBBbc...', '..C2Bb.2BbC...', '..cCc...cCc...'],
      arka: [pelerin('F')],
      bacak: 'zirh', kol: 'C', el: 'C', silah: 'rune',
    },
  };
  const KOSTUMLER = Object.keys(KOSTUM);

  // ---- Çözüm ----
  function al(id) { return id && has(SEKIL, id) ? SEKIL[id] : null; }
  // Çizilecek şekil: {bas, govde} (iki kayıt). Şekilsiz durumda null.
  //  - Orta Dünya / Ghetto / Miami: null (o kostümler costume-themes.js ile eski gövdeye giydirilir).
  //  - doom / xmas: kostümün tamamı. ultima: skinin başlığı + kostümün gövdesi. Kostüm yoksa skin.
  function coz(id, costume) {
    if (costume && !has(KOSTUM, costume)) return null;
    const sk = al(id);
    if (!costume) return sk ? { bas: sk, govde: sk } : null;
    const k = KOSTUM[costume];
    return { bas: costume === 'ultima' && sk ? sk : k, govde: k };
  }
  // Karakterin rengi ve malzeme kimliği. pal: skin paleti ('@H' gibi başvurular için).
  function boya(rec, ch, pal, silah) {
    for (const m of Object.keys(MALZEME)) {
      const i = MALZEME[m].indexOf(ch);
      if (i < 0) continue;
      const v = (silah && rec.malSilah && rec.malSilah[m]) || rec.mal[m];
      if (!v) return null;
      return { c: tonlar(renk(v, pal))[i], m };
    }
    const ek = rec.ek && rec.ek[ch];
    if (ek) return { c: renk(ek, pal), m: ch };
    if (!has(SABIT, ch)) return null;
    return { c: SABIT[ch], m: 'SszZ'.includes(ch) ? 'celik' : 'TtuU'.includes(ch) ? 'ahsap' : ch };
  }
  const renk = (v, pal) => (v[0] === '@' ? (pal && pal[v[1]]) || '#8a8f9c' : v);

  // Şeklin hücreleri: Map("x,y" -> {x, y, c, m, ch, part}). part: 'leg' (nefeste sabit) | 'up'.
  // o: {kolsuz (kılıç modu: sağ kolu çağıran çizer), t (salınan parçalar), reduced}
  function hucreler(s, kare, pal, o) {
    const out = new Map();
    for (const k of katmanlar(s, kare, pal, o)) for (const h of k.hucreler) out.set(h.x + ',' + h.y, h);
    return out;
  }
  // Aynı hücreler, çizim sırasına göre katmanlar: [{ad: cloth|rigid|legs|body|head, titrek, hucreler}].
  // cloth: kareleri olan kumaş (pelerin, atkı); titrek: zamanla iki hâl arasında değişen parça. o.t null: ikinci hâl.
  function katmanlar(s, kare, pal, o) {
    const f = ((kare | 0) % 4 + 4) % 4, op = o || {}, out = [];
    const koy = (ad, rec, tag, rows, x0, y0, part, titrek) => {
      const liste = [];
      for (let r = 0; r < rows.length; r++) for (let i = 0; i < rows[r].length; i++) {
        if (rows[r][i] === '.') continue;
        const b = boya(rec, rows[r][i], pal);
        if (b) liste.push({ x: x0 + i, y: y0 + r, c: b.c, m: tag + b.m, ch: rows[r][i], part });
      }
      out.push({ ad, titrek: !!titrek, hucreler: liste });
    };
    const arka = (rec, tag, bas) => (rec.arka || []).filter((p) => !!p.bas === bas).forEach((p) => koy(p.kareler ? 'cloth' : bas ? 'head' : 'rigid', rec, tag, p.kareler ? p.kareler[f] : p.rows, p.ox, p.oy, 'up'));
    const hal = (p) => (op.t === null || (!op.reduced && Math.sin((op.t || 0) * p.hiz) > 0) ? 1 : 0);
    const sal = (rec, tag, bas) => (rec.sal || []).filter((p) => !!p.bas === bas).forEach((p) => koy(bas ? 'head' : 'cloth', rec, tag, p.rows[hal(p)], p.ox, p.oy, 'up', true));
    arka(s.govde, 'g', false);
    if (s.bas === s.govde || s.bas.arka) arka(s.bas, 'b', true);
    sal(s.govde, 'g', false);
    koy('legs', s.govde, 'g', BACAK[s.govde.bacak][f], 0, 12, 'leg');
    koy('body', s.govde, 'g', s.govde.ust, -2, 7, 'up');
    if (!op.kolsuz) {
      const k = kolRenk(s, pal);
      out.push({ ad: 'body', hucreler: [k.ust, k.alt, k.el].map((c, i) => ({ x: 8, y: 8 + i, c, m: i === 2 ? 'el' : 'kol', ch: 'H', part: 'up' })) });
    }
    koy('head', s.bas, 'b', s.bas.bas, -2, -2, 'up');
    sal(s.bas, 'b', true);
    return out;
  }
  // Sağ kol renkleri: ust (omuz), alt (kalkık/gölge), el.
  function kolRenk(s, pal) {
    const rec = s.govde;
    const t = tonlar(rec.kolRenk || renk(rec.mal[rec.kol], pal));
    return { ust: t[1], alt: t[2], el: boya(rec, rec.el, pal).c };
  }
  // Kontur: koyu sahne tonuna gövde malzemesinden hafif renk katılır.
  function kontur(s, pal) { return hexOf(kar(SAHNE, rgbOf(renk(s.govde.mal.B, pal)), 0.1)); }

  // Eldeki eşya: el hücresine göre [{x, y, c}]. geom: {ang, len} (swordGeom); el hücresi (0,0) boş bırakılır.
  // Eşyayı tutan kol: omuzdan ele 2 hücre kalın kol ve yumruk. Eşyanın sapı bu hücrelerin ARKASINDA kalır.
  // pose: swordPose çıktısı (arm zinciri + ang). Kalınlık kol yatayken alta, dikken dışa (sağa) verilir.
  function tutus(s, pose, pal) {
    const k = kolRenk(s, pal), elAlt = tonlar(k.el)[2];
    const yatay = Math.abs(Math.cos(pose.ang)) >= Math.abs(Math.sin(pose.ang));
    const son = pose.arm.length - 1, out = new Map();
    pose.arm.forEach((c, i) => {
      const el = i === son || (i === son - 1 && son >= 2);
      const x2 = c.x + (yatay ? 0 : 1), y2 = c.y + (yatay ? 1 : 0);
      out.set(x2 + ',' + y2, { x: x2, y: y2, c: el ? elAlt : k.alt, el });
    });
    pose.arm.forEach((c, i) => {
      const el = i === son || (i === son - 1 && son >= 2);
      out.set(c.x + ',' + c.y, { x: c.x, y: c.y, c: el ? k.el : k.ust, el });
    });
    // Kol dikeyin gerisine yatınca el de başın arkasına geçer (yüzü örtmez).
    const geride = pose.ang < -Math.PI / 2, bas = s.bas.bas;
    return [...out.values()].filter((c) => !geride || ((bas[c.y + 2] || '')[c.x + 2] || '.') === '.');
  }
  // Baş hücreleri ("x,y" kümesi): kaldırılan eşya başın ARKASINDAN geçer, bu hücrelere yazılmaz.
  function basHucre(s, kare, pal, o) {
    const out = new Set();
    for (const [key, h] of hucreler(s, kare, pal, o)) if (h.m[0] === 'b') out.add(key);
    return out;
  }
  function silah(s, geom, pal) {
    const rec = s.govde, rows = SILAH[rec.silah];
    const orta = (rows.length - 1) >> 1, uzat = geom.len - 8;
    const cs = Math.cos(geom.ang), sn = Math.sin(geom.ang), R = geom.len + 5;
    const out = [];
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      if (!x && !y) continue;
      let u = Math.round(x * cs + y * sn);
      const v = Math.round(y * cs - x * sn) + orta;
      if (u > 2) u = Math.max(2, u - uzat);
      const ch = rows[v] && rows[v][u + 2];
      const b = ch && ch !== '.' ? boya(rec, ch, pal, true) : null;
      if (b) out.push({ x, y, c: b.c });
    }
    return out;
  }

  const api = { SEKIL, KOSTUM, KOSTUMLER, BACAK, SILAH, MALZEME, SABIT, tonlar, al, coz, hucreler, katmanlar, kolRenk, tutus, basHucre, kontur, silah };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCSkinSekil = api;
})(typeof window !== 'undefined' ? window : globalThis);
