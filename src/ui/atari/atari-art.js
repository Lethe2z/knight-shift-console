'use strict';
// Atari piksel sanatı: 80ler/90lar anime gece otoyolu, ARKADAN 3. ŞAHIS perspektif.
// Oyun mantığı top-down kalır (snapshot.cars[i].y, snapshot.x, snapshot.roadOffset); izdüşüm YALNIZ burada.
// Mantıksal çözünürlük 160x120; tuval tam sayı ölçekle, görüntü yumuşatma kapalı (çağıran ayarlar).
// Kural: yalnızca ctx.fillStyle ve ctx.fillRect kullanılır (1 piksel ya da küçük dikdörtgen). Yazı YOK.
//
// IZDUSUM (ekran y, mantiksal 160x120), TEK FORMUL: project(ofs, e) -> {x, y, s}
//   e = derinlik (temas çizgisinden uzaklık). s = Z0 / (Z0 + e). Uzak = küçük s.
//   y = ysAt(e) = HZ + (CONTACT_Y - HZ) * s  (e < 0: temasın altı, doğrusal).
//   x = CX + ofs * s, ofs = dünyadaki yanal konum. Yükseklik h: ekran y - h * s.
//   Sabit ofs ve sabit yükseklikteki her çizgi kaçış noktasına, VP = (CX, HZ) = (80, 44), yönelir.
//   Yol kenarı, bariyer, şerit kesikleri, lamba, tabela, trafik ve oyuncu HEPSİ project kullanır.
//   Sahne x = 80 eksenine göre piksel piksel simetriktir (sağ taraf = 160 - sol taraf).
// Oyuncu ve trafik görseli çarpışma kutusundan (14x22) GENİŞTİR (en çok 24 px < 30 px şerit); kutu değişmez.
//
// drawFrame(ctx, snap, t, opts): snap = atari-game-utils snapshot() (snap.theme: 'night' | 'sunset').
// opts.calm = true ise animasyonlu katmanlar (yıldız titremesi, neon nabzı, yağış, ışık halesi,
// fren ışığı izi, yansıma) ÇİZİLMEZ; şerit/yol/tabela akışı korunur. opts.onLayer(ad) her katmanda çağrılır.
// opts.scenery = true: yalnız manzara (araba yok); skor tablosunun arka planı.
// opts.noMoon = true: ay çizilmez (menüde başlık harflerinin arkasına denk gelir).
// Node’da module.exports; tarayıcıda window.DCAtariArt.
(function (g) {
  'use strict';

  const W = 160;
  const H = 120;
  const HZ = 44;             // ufuk çizgisi (ekran y)
  const CONTACT_Y = 118;     // temas çizgisi (ekran y): e = 0 olan zemin
  const CX = 80;             // yol merkezi (ekran x)
  const VP_X = CX;           // kaçış noktası (ekran)
  const VP_Y = HZ;
  const Z0 = 26;             // perspektif sabiti
  const K_NEG = (CONTACT_Y - HZ) / Z0;
  const ROAD_HALF = 60;      // yol yarı genişliği (mantıksal, s = 1)
  const EDGE_OFS = 57;       // düz beyaz kenar çizgisi (merkez)
  const EDGE_HW = 0.8;       // kenar çizgisi yarı genişliği
  const DASH_HW = 3.6;       // kesik yarı genişliği: temasta 7-8 px, uzaklaştıkça daralır, ufukta 1 px
  const WALL_H = 13;         // beton bariyer yüksekliği
  const LAMP_OFF = 61.2;     // direk, üst geçit ayağı ve levha direği: bariyer kapağının ÜSTÜNE oturur
  const LAMP_HEAD = 43;      // lamba başlığı (kol yolun üstüne uzanır)
  const LAMP_H = 90;         // direk yüksekliği (kameradan yüksek: başlıklar ufkun ÜSTÜNDE dizilir)
  const LAMP_GAP = 44;       // dünya birimi: lamba çiftleri
  const SIGN_IN = 56;        // levhanın iç kenarı; levha direkten dışa doğru uzanır
  const SIGN_GAP = 110;      // dünya birimi: tabela aralığı
  const SIGN_PHASE = 62;     // lambalarla çakışmasın
  const GANTRY_H = 84;       // üst geçit levhası yüksekliği
  const DASH_P = 32;         // şerit kesik periyodu (dünya)
  const DASH_L = 18;         // kesik uzunluğu (dünya)
  const BAND_P = 16;         // asfalt bant periyodu (dünya)
  const POST_P = LAMP_GAP / 2;   // bariyer dikmesi periyodu (dünya): her ikinci dikme sokak lambasıyla aynı fazda; panel birleşim dikişi iki dikmenin ortasında
  const POST_UP = 3;         // dikme başlığının kapaktan taşması
  const SKY_BANDS = 8;       // gökyüzü ton sayısı
  const E_FAR = 150;         // çizim derinlik üst sınırı
  const E_NEAR = -12.5;      // temasın altı: nesneler ekrandan kendiliğinden çıkana dek çizilir
  const E_SPAWN = 104;       // bu derinliğin ötesinde araba çizilmez (ufuk sisi)
  const PLAYER_E = 4;        // oyuncu görseli bu derinlikte: altında stop yansımasına yer kalır
  const PLAYER_Y_DEF = 92;
  // Oyuncunun stop yansıması: [satır (tekerin altı), ilk sütun, parça, adım, ton]; sol yarı, sağ yarı aynası
  const WET_ROWS = [[1, -3, 3, 4, 0], [2, -1, 2, 4, 0], [3, 0, 2, 4, 1], [5, 1, 1, 3, 1]];

  // Rastgelelik yok: tamsayı karma (aynı girdi aynı çıktı).
  function h01(n) {
    let x = (n | 0) ^ 61;
    x = (x ^ (x >>> 16)) | 0;
    x = (x + (x << 3)) | 0;
    x = Math.imul(x ^ (x >>> 4), 0x27d4eb2d);
    x = x ^ (x >>> 15);
    return (x >>> 0) / 4294967296;
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pmod(a, b) { return ((a % b) + b) % b; }

  // ---------- Renk yardımcıları ----------
  function hexToRgb(hx) {
    const n = parseInt(hx.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbHex(r, gg, b) {
    const to = function (v) { const s = Math.round(clamp(v, 0, 255)).toString(16); return s.length < 2 ? '0' + s : s; };
    return '#' + to(r) + to(gg) + to(b);
  }
  function mixHex(a, b, t) {
    const A = hexToRgb(a);
    const B = hexToRgb(b);
    const k = clamp(t, 0, 1);
    return rgbHex(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k);
  }
  // stops: [[konum 0..1, '#hex'], ...] artan konum; t 0..1 arası renk.
  function stopColor(stops, t) {
    if (t <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        const a = stops[i - 1];
        const b = stops[i];
        return mixHex(a[1], b[1], (t - a[0]) / (b[0] - a[0]));
      }
    }
    return stops[stops.length - 1][1];
  }

  // ---------- Temalar ----------
  // Lamba, asfalt ve bariyer ailesi iki temada da soğuk (camgöbeği / mavi); yalnız gökyüzü, şehir ve su değişir.
  const COOL = {
    asphaltFar: '#30408c', asphalt: '#1b2f66', asphaltAlt: '#172857', shoulder: '#122048',
    edge: '#b9d2ff', edgeFar: '#7f8fd8', dash: '#f2f6ff', dashFar: '#5a66b8',
    wall: '#2f62c8', wallFar: '#4a56b4', wallLo: '#16306e', wallCap: '#9cc6ff', wallCapFar: '#8c9cf0', wallSeam: '#1d418f',
    lampPole: '#33498c', lampPoleLit: '#6fa8e6', lampCore: '#eaffff', lampGlow: '#4df3ff',
    lampHalo: ['rgba(77,243,255,0.07)', 'rgba(77,243,255,0.15)', 'rgba(140,250,255,0.30)'],
    lampPool: 'rgba(56,226,255,0.105)',
    post: '#7f92c4', postLo: '#4a5c96', postHi: '#cfe0ff', plate: '#8fa6dc', speck: 'rgba(170,215,255,0.34)', speckDark: 'rgba(4,8,34,0.36)', glint: 'rgba(150,225,255,0.20)',
    car: null, boards: ['#14804e', '#2159c4'], boardHi: ['#7fe8b4', '#a4c8ff'],
    brakeGlow: ['rgba(255,38,66,0.46)', 'rgba(255,38,66,0.27)', 'rgba(255,38,66,0.13)'], brakeHalo: 'rgba(255,40,70,0.26)',
    flare: ['rgba(255,60,110,0.26)', 'rgba(255,120,160,0.62)'],
    beam: 'rgba(190,225,255,0.05)', shadow: 'rgba(3,5,18,0.62)',
    signShade: 'rgba(3,5,24,0.42)',
    antenna: '#ff3b52', antennaDim: '#7a2238',
  };
  const THEMES = {
    night: Object.assign({}, COOL, {
      sky: [[0, '#070a26'], [0.35, '#0e1448'], [0.62, '#231c68'], [0.82, '#46267f'], [1, '#7a3696']],
      fog: '#3c3688',
      star: '#dcecff', starDim: '#7486c8', starCount: 18,
      far: '#3a2f7e', farWin: '#6d5cb8', near: '#17174c', nearEdge: '#414aa8',
      windows: ['#ffd58a', '#7fe6ff', '#ffd58a', '#ff9ad8'],
      neon: ['#4df3ff', '#ff4fd0', '#ff7ab8', '#8f7bff'],
      cloud: '#5a3690',
      shore: '#0d0f34',
      water: [[0, '#5a3390'], [0.1, '#34297a'], [0.32, '#1a1d58'], [1, '#0b1034']],
      ripple: 'rgba(130,170,255,0.30)',
      fall: 'rgba(170,205,255,0.26)',
      sun: null,
      moon: { x: 79, y: 30, r: 6, body: '#ffe8f4', shade: '#e0b4e0', dark: '#4b3188' },   // yolun ucundaki açık vadide, HUD'un altında
    }),
    sunset: Object.assign({}, COOL, {
      sky: [[0, '#141040'], [0.28, '#3a1c66'], [0.52, '#8a2c80'], [0.72, '#d8487c'], [0.88, '#ff8058'], [1, '#ffc070']],
      fog: '#8a4a92',
      star: '#ffe6f0', starDim: '#a070b4', starCount: 14,
      // Ufuktan gelen sıcak ışık: uzak yol, çizgi ve bariyer kapağı gül/amber; oyuncuya doğru soğuk maviye döner
      ramps: {
        road: [[0, '#e8687c'], [0.12, '#b04c84'], [0.34, '#64387e'], [0.66, '#33306e'], [1, '#20306c']],
        alt: [[0, '#dc6078'], [0.12, '#a2447e'], [0.34, '#583276'], [0.66, '#2b2a64'], [1, '#1b2a60']],
        wall: [[0, '#f07c88'], [0.2, '#b8589a'], [0.5, '#6c52b4'], [1, '#3a62c4']],
        cap: [[0, '#ffd08a'], [0.3, '#ff9c92'], [0.62, '#f0a0c8'], [1, '#b0c0ff']],
        edge: [[0, '#ffc890'], [0.4, '#ffc0b8'], [1, '#d0ccff']],
        dash: [[0, '#e88a88'], [0.16, '#ffc8a8'], [0.5, '#ffeade'], [1, '#fff4f4']],
      },
      // Araçlar ufuk ışığını yansıtır: tavan/kapak vurgusu amber-mercan, camda gökyüzü, gövdede hafif pembe
      car: { hi: '#ffc48c', hiK: 0.72, body: '#ff8c98', bodyK: 0.2, shade: '#7a3c8c', shadeK: 0.3, glass: '#5c2460', sheen: '#ffd08a' },
      glint: 'rgba(255,170,130,0.22)', speck: 'rgba(255,205,200,0.34)', speckDark: 'rgba(20,6,44,0.36)',
      far: '#8c3c80', farWin: '#e08890', near: '#32184e', nearEdge: '#c2527e',
      windows: ['#ffd58a', '#ffe9b0', '#7fe6ff', '#ff9ac0'],
      neon: ['#4df3ff', '#ff5fc4', '#ffd27a', '#ff86a8'],
      cloud: '#ff9a7a',
      shore: '#2a1444',
      water: [[0, '#f08468'], [0.08, '#b84a7c'], [0.26, '#5e2c74'], [0.6, '#2c1c58'], [1, '#171240']],
      ripple: 'rgba(255,170,160,0.34)',
      fall: 'rgba(255,190,214,0.62)',
      sun: { stops: [[0, '#fff6c4'], [0.45, '#ffd076'], [1, '#ff6a66']], glow: 'rgba(255,190,120,0.13)' },
      moon: null,
    }),
  };

  // Gövde renkleri: [gövde, gölge, vurgu, (isteğe bağlı) kuşak]. Plaka yok.
  const BODIES = [
    ['#e4709c', '#8e3a68', '#ffb8d4'],
    ['#eda52c', '#a4621c', '#ffdc8a'],
    ['#3f7be8', '#2549a0', '#9cc6ff', '#dfeaff'],
    ['#8d55d2', '#54318c', '#d0a8ff'],
    ['#22a898', '#156a68', '#86f0e0'],
    ['#cbb491', '#80695f', '#f8e8c4', '#e0603c'],
  ];
  const PLAYER_BODY = ['#dfeaff', '#7f97cc', '#ffffff'];
  const OUTLINE = '#080a22';
  const GLASS = '#101a44';
  const GLASS_SHEEN = '#8fd8ff';
  const TINT = '#1c1a52';      // koyu arka cam (çivit)
  const PILLAR = '#0f1136';    // C sütunu
  const EXHAUST = '#9aa8cc';   // egzoz ucu
  const TIRE = '#0b0e22';
  const RIM = '#4c5a94';
  const BUMPER = '#1a2148';
  const STOP_CORE = '#ffd0d4';
  const STOP_RED = '#ff2440';
  const STOP_DARK = '#a01030';
  const SIGN_SYM = '#f4f8ff';  // tabela simgesi

  // ---------- Arabalar: SOL YARI çizilir, sağ yarı aynalanır (her ölçekte simetrik) ----------
  // Karakterler: o kontur, b gövde, s gölge, h vurgu, g/V cam, G çapraz cam parlaması, C sütun, p stop çekirdeği,
  // r parlak stop, R koyu stop, k lastik, m jant (trafikte kuşak), x tampon, E egzoz, . boş.
  const HALF = {
    coupe: [
      '......oooooo', '.....ohhhhhh', '....obgggggg', '....obgggggg', '...obggggggg', '..obbggggggg',
      '.ohhhhhhhhhh', 'ohbbbbbbbbbb', 'obbbbbbbbbbb', 'orrrrRRRRRRR', 'orpprRRRRRRR', 'osssssssssss',
      'oxxxxxxxxxxx', 'okkkkooooooo', '.kkkk.......'],
    sedan: [
      '....ooooooo', '...ohhhhhhh', '...obgggggg', '...obgggggg', '..obggggggg', '..obggggggg', '.ohhhhhhhhh',
      'ohbbbbbbbbb', 'obbbbbbbbbb', 'orrrobbbbbb', 'orpprobbbbb', 'oRrrRobbbbb', 'ossssssssss', 'oxxxxxxxxxx',
      'oxxxxxxxxxx', 'okkkooooooo', '.kkk.......'],
    hatch: [
      '...ooooooo', '..ohhhhhRR', '..obgggggg', '..obgggggg', '..obgggggg', '.obbgggggg', '.ohhhhhhhh',
      'orpbbbbbbb', 'orpbbbbbbb', 'orrbbbbbbb', 'oRRbbbbbbb', 'osssssssss', 'oxxxxxxxxx', 'okkkoooooo', '.kkk......'],
    van: [
      '..ooooooooo', '.ohhhhhhhhh', '.obbbbbbbbb', '.obgggggggg', '.obgggggggg', '.obgggggggg', '.obgggggggg',
      '.obbbbbbbbb', 'ohmmmmmmmms', 'orrbbbbbbbs', 'oppbbbbbbbs', 'orrbbbbbbbs', 'oRRbbbbbbbs', 'obbbbbbbbbs',
      'ossssssssss', 'oxxxxxxxxxx', 'oxxxxxxxxxx', 'okkkooooooo', '.kkk.......'],
    truck: [
      'oooooooooooo', 'ohhhhhhhhhhh', 'orbbbbbbbbbs', 'obbbbbbbbbbs', 'obbbbbbbbbbs', 'obmmmmmmmmms', 'obmmmmmmmmms',
      'obbbbbbbbbbs', 'obbbbbbbbbbs', 'obbbbbbbhbbs', 'obbbbbbbhbbs', 'obbbbbbbhbbs', 'obbbbbbbbbbs', 'obbbbbbbbbbs',
      'osssssssssss', 'oooooooooooo', 'oxxxxxxxxxxx', 'orpprxxxxxxx', 'orrrRxxxxxxx', 'oxxxxxxxxxxx', 'okkkkooooooo',
      '.kkkk.......'],
  };
  // Oyuncu: alçak 80ler spor coupe (ince tavan, ince spoiler, geniş arka çamurluk omuzları, çift egzoz). Plaka yok.
  const PLAYER_HALF = [
    '......oooooo', '.....ohhhhhh', '....oCVVVVVV', '....oCVVVVVV', '...oCVVVVVVV', '...oCVVVVVVV',
    '.hhhhhhhhhhh', '.oosssssssss', 'ohhbbbbbbbbb', 'obbbbbbbbbbb', 'orpppRoooooo', 'orrrrRoxxxxx',
    'obssssssssss', 'oxxxxxEoExxx', 'okmmkooooooo', '.kmmk.......', '.kkkk.......'];

  function mirror(half) { return half + half.split('').reverse().join(''); }
  // Çapraz cam parlaması: 1 px, her satırda bir sola kayar (yalnız cam hücreleri).
  function addSheen(rows, at) {
    let c = at;
    return rows.map(function (row) {
      if (!/[gV]{4}/.test(row)) return row;
      const ch = row[c];
      const out = (ch === 'g' || ch === 'V') ? row.slice(0, c) + 'G' + row.slice(c + 1) : row;
      c -= 1;
      return out;
    });
  }
  function buildTemplate(type) {
    const rows = HALF[type].map(mirror);
    return addSheen(rows, Math.round(rows[0].length * 0.66));
  }
  // Oyuncu görseli 14x13 (sol yarı 7 sütun, küçültme ile): şerit içinde (perspektifte ~26 px) kalır; genişlik > yükseklik.
  const PLAYER_ROWS = Object.freeze(addSheen(downscale(PLAYER_HALF, 14, 13), 9));
  const PLAYER_STOP_ROW = PLAYER_ROWS.findIndex(function (r) { return /[pr]/.test(r); });

  // Küçültme (yalnız sol yarı, sonra ayna): ışıklar öncelikli, kontur zayıf ağırlıklı (küçükte leke olmasın).
  function downscale(half, w, h) {
    const hw = w / 2;
    const H0 = half.length;
    const W0 = half[0].length;
    const out = [];
    for (let r = 0; r < h; r++) {
      const r0 = Math.floor(r * H0 / h);
      const r1 = Math.max(r0 + 1, Math.floor((r + 1) * H0 / h));
      let line = '';
      for (let c = 0; c < hw; c++) {
        const c0 = Math.floor(c * W0 / hw);
        const c1 = Math.max(c0 + 1, Math.floor((c + 1) * W0 / hw));
        const cnt = {};
        let empty = 0;
        let full = 0;
        for (let rr = r0; rr < r1; rr++) {
          for (let cc = c0; cc < c1; cc++) {
            const ch = half[rr][cc];
            if (ch === '.') { empty++; continue; }
            full++;
            cnt[ch] = (cnt[ch] || 0) + (ch === 'o' ? 0.45 : ch === 'p' || ch === 'r' ? 2.2 : 1);
          }
        }
        let pick = '.';
        if (full >= empty && full > 0) {
          let best = -1;
          for (const k in cnt) if (cnt[k] > best) { best = cnt[k]; pick = k; }
        }
        line += pick;
      }
      out.push(line);
    }
    // En küçük kademelerde stop ışığı örneklemede kaybolursa kendi satırının dış pikseline geri konur.
    if (!out.some(function (r) { return /[pr]/.test(r); })) {
      const src = half.findIndex(function (r) { return r.indexOf('p') >= 0; });
      const r = Math.min(h - 1, Math.floor(src * h / H0));
      out[r] = 'r' + out[r].slice(1);
    }
    return out.map(mirror);
  }

  const TYPES = ['coupe', 'sedan', 'van', 'hatch', 'truck'];
  // Renk indeksi (0..5) -> gövde tipi; böylece aynı renk hep aynı araç, altı ayrı araç görünür.
  const TYPE_OF_COLOR = ['sedan', 'coupe', 'van', 'coupe', 'hatch', 'truck'];
  // Her tip için kademeler: tam boydan 4 px'e kadar ikişer piksel (ölçek adımları zıplamaz).
  const TEMPLATES = {};
  const TIER_SIZES = {};
  for (const ty of TYPES) {
    const base = buildTemplate(ty);
    const w0 = base[0].length;
    TEMPLATES[ty] = [base];
    TIER_SIZES[ty] = [[w0, base.length]];
    for (let w = w0 - 2; w >= 4; w -= 2) {
      const h = Math.max(3, Math.round(base.length * w / w0));
      TIER_SIZES[ty].push([w, h]);
      const small = downscale(HALF[ty], w, h);
      TEMPLATES[ty].push(w >= 14 ? addSheen(small, Math.round(w * 0.66)) : small);
    }
  }
  // Her kademede stop ışığının satırı (yatay parlama buraya oturur; kamyonun üst köşe lambaları sayılmaz)
  const LIGHT_ROW = {};
  for (const ty of TYPES) {
    LIGHT_ROW[ty] = TEMPLATES[ty].map(function (rows) {
      const i = rows.findIndex(function (r, j) { return j > rows.length * 0.3 && /^o?[pr]/.test(r); });
      return i >= 0 ? i : Math.round(rows.length * 0.6);
    });
  }
  const CAR_ROWS = Object.freeze(TEMPLATES.coupe[0]);

  // Şablon -> birleştirilmiş dikdörtgenler [x, y, w, h, karakter] (kare başına fillRect sayısını düşürür).
  function compile(rows) {
    const used = rows.map(function (r) { return new Array(r.length).fill(false); });
    const out = [];
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        const ch = rows[y][x];
        if (ch === '.' || used[y][x]) continue;
        let w = 1;
        while (x + w < rows[y].length && rows[y][x + w] === ch && !used[y][x + w]) w++;
        let h = 1;
        for (; y + h < rows.length; h++) {
          let same = true;
          for (let i = 0; i < w && same; i++) same = rows[y + h][x + i] === ch && !used[y + h][x + i];
          if (!same) break;
        }
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) used[y + j][x + i] = true;
        out.push([x, y, w, h, ch]);
      }
    }
    return out;
  }
  const RECTS = {};
  for (const ty of TYPES) RECTS[ty] = TEMPLATES[ty].map(compile);
  // Oyuncu: düz, sola ve sağa yatık (şerit değiştirirken kabin 1 px kayar).
  const PLAYER_RECTS = [-1, 0, 1].map(function (d) {
    return compile(PLAYER_ROWS.map(function (row, r) {
      if (!d || r > 5) return row;
      return d < 0 ? row.slice(1) + '.' : '.' + row.slice(0, -1);
    }));
  });

  // Rakam desenleri (yalnız tabela; 1 = dolu hücre).
  const GLYPH = [
    ['111', '101', '101', '101', '111'], ['010', '110', '010', '010', '111'], ['111', '001', '111', '100', '111'],
    ['111', '001', '111', '001', '111'], ['101', '101', '111', '001', '001'], ['111', '100', '111', '001', '111'],
    ['111', '100', '111', '101', '111'], ['111', '001', '010', '010', '010'], ['111', '101', '111', '101', '111'],
    ['111', '101', '111', '001', '111'],
  ];

  function fillRect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }

  function drawRects(ctx, rects, x0, y0, colors) {
    for (const r of rects) {
      if (y0 + r[1] < H) fillRect(ctx, x0 + r[0], y0 + r[1], r[2], r[3], colors[r[4]]);
    }
  }

  // Gövde renk haritası; fog (0..1) uzak araçlarda ufuk rengine karıştırır. Stop ışıkları sisten geçer.
  const COLOR_CACHE = {};
  function carColors(key, body, fogCol, fog, tone) {
    const q = Math.round(fog * 10);
    const id = key + '|' + fogCol + '|' + q;   // sis rengi temaya özgü: ton da onunla ayrışır
    if (COLOR_CACHE[id]) return COLOR_CACHE[id];
    const f = function (c) { return q > 0 ? mixHex(c, fogCol, q / 10) : c; };
    const w = tone || { hi: body[2], hiK: 0, body: body[0], bodyK: 0, shade: body[1], shadeK: 0, glass: null, sheen: GLASS_SHEEN };
    const map = {
      o: f(OUTLINE), b: f(mixHex(body[0], w.body, w.bodyK)), s: f(mixHex(body[1], w.shade, w.shadeK)),
      h: f(mixHex(body[2], w.hi, w.hiK)), g: f(w.glass || GLASS), G: f(w.sheen), V: f(w.glass || TINT),
      C: f(PILLAR), E: f(EXHAUST), k: f(TIRE), m: f(body[3] || RIM), x: f(BUMPER),
      p: STOP_CORE, r: STOP_RED, R: STOP_DARK,
    };
    COLOR_CACHE[id] = map;
    return map;
  }

  // ---------- Perspektif: TEK izdüşüm ----------
  // s = Z0 / (Z0 + e). e < 0 (temasın altı) için s üst sınırla: yaklaşık 1, aşırı büyümez.
  function scaleAt(e) { return Z0 / (Z0 + Math.max(e, -Z0 / 2)); }
  function ysAt(e) { return e >= 0 ? HZ + (CONTACT_Y - HZ) * Z0 / (Z0 + e) : CONTACT_Y - e * K_NEG; }
  // Yanal konum: ofs * s. Tüm yatay konumlar yalnızca bu fonksiyondan (project) geçer.
  function latX(ofs, s) { return CX + ofs * s; }
  function project(ofs, e) {
    const s = scaleAt(e);
    return { x: latX(ofs, s), y: ysAt(e), s: s };
  }
  function projectS(e) { return scaleAt(e); }
  function depthOfRowScale(s) { return Z0 * (1 / Math.max(s, 0.001) - 1); }
  function rowScale(y) { return (y + 0.5 - HZ) / (CONTACT_Y - HZ); }

  // Yüksekliği h olan bir çizginin ekran satırı y'deki derinliği (h = 0: zemin).
  function rowDepth(y, h) { return depthOfRowScale((y + 0.5 - HZ) / (CONTACT_Y - HZ - (h || 0))); }

  // Tekneler (n gövde, k gövde altı, h güverte, c kabin, w pencere, m direk, s/t yelken, r seyir ışığı)
  const BOATS = [
    { x: 24, y: 52, wet: [[3, 1, 5, 's'], [2, 3, 4, 's'], [4, 5, 3, 't']], rows: [
      '......r.....', '.....sm.....', '....ssmt....', '...sssmt....', '...sssmtt...', '..ssssmttt..', '.sssssmttt..', '......m.....',
      'hhhhhhhhhhhh', '.nnnnnnnnnn.', '..kkkkkkkk..'] },
    { x: 128, y: 49, wet: [[4, 1, 7, 'w'], [6, 3, 5, 'w'], [3, 5, 4, 'h']], rows: [
      '.........r.....', '.........m.....', '......cccccc...', '....cccccccc...', '...cwwcwwcwc...', 'hhhhhhhhhhhhhhh', '.nnnnnnnnnnnnnn',
      '..nwnnwnnwnnnn.', '...kkkkkkkkkkk.'] },
  ].map(function (b) { return Object.assign(b, { w: b.rows[0].length, h: b.rows.length, rects: compile(b.rows) }); });

  // ---------- Önceden hesaplanan sahne (tema başına bir kez) ----------
  const SCENE_CACHE = {};
  function sceneOf(name) {
    if (SCENE_CACHE[name]) return SCENE_CACHE[name];
    const th = THEMES[name];
    const S = { sky: [], disc: [], moon: [], city: [], neon: [], beacons: [], streaks: [], shore: [], water: [], road: [], roadAlt: [], wall: [], cap: [], capLit: [], wallLit: [], wallAlt: [], capAlt: [], edge: [], dash: [] };
    const push = function (arr, x, y, w, h, c) {
      const a = Math.max(0, x);
      const b = Math.min(W, x + w);
      if (b > a && h > 0) arr.push([a, y, b - a, h, c]);
    };
    // Gökyüzü: SKY_BANDS düz ton; komşu tonlar bant sınırında satır satır (yatay dither) iç içe geçer.
    const bandOf = function (y) {
      const q = (y + 0.5) * SKY_BANDS / HZ;
      const i = Math.floor(q);
      const left = Math.ceil((i + 1) * HZ / SKY_BANDS - 0.5) - y;   // sınıra kalan satır
      return clamp(left === 2 ? i + 1 : i, 0, SKY_BANDS - 1);
    };
    for (let y = 0; y < HZ;) {
      const i = bandOf(y);
      let n = 1;
      while (y + n < HZ && bandOf(y + n) === i) n++;
      push(S.sky, 0, y, W, n, stopColor(th.sky, (i + 0.5) / SKY_BANDS));
      y += n;
    }

    // Güneş ya da ay (satır satır disk)
    const disc = function (cx, cy, r, yMax, colorAt, list) {
      for (let y = Math.floor(cy - r); y < Math.min(yMax, cy + r); y++) {
        const dy = y + 0.5 - cy;
        const half = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
        const col = half > 0 ? colorAt(y) : null;
        if (col) push(list || S.disc, cx - half, y, half * 2, 1, col);
      }
    };
    if (th.sun) {
      const cy = HZ - 5;
      disc(CX, cy, 25, HZ, function () { return th.sun.glow; });
      disc(CX, cy, 21, HZ, function () { return th.sun.glow; });
      disc(CX, cy, 17, HZ, function (y) {
        if (y > cy - 6 && (y - cy + 60) % 4 === 0) return null;   // retro çizgiler
        return stopColor(th.sun.stops, (y - (cy - 17)) / 22);
      });
    }
    if (th.moon) {
      // Net hilal: disk satırlarının solu aydınlık, kaydırılmış ikinci diskin örttüğü sağ üst yan koyu ton.
      const m = th.moon;
      for (let y = m.y - m.r; y < m.y + m.r; y++) {
        const dy = y + 0.5 - m.y;
        const half = Math.round(Math.sqrt(m.r * m.r - dy * dy));
        const cy = dy + 2;
        const cut = Math.abs(cy) < m.r ? Math.round(4 - Math.sqrt(m.r * m.r - cy * cy)) : half;
        const lit = clamp(cut, -half, half);
        push(S.moon, m.x - half, y, half + lit, 1, dy > 3 ? m.shade : m.body);
        push(S.moon, m.x + lit, y, half - lit, 1, m.dark);
      }
    }
    // Bulutlar: düz gövde satırı, üstte kısa tepe, altta aralıklı (yatay dither) satır; ay ve güneş diskine değmez
    for (const c of [[36, 26, 20], [97, 24, 22], [128, 27, 22]]) {
      push(S.disc, c[0] + 5, c[1] - 1, c[2] >> 1, 1, th.cloud);
      push(S.disc, c[0], c[1], c[2], 1, th.cloud);
      push(S.disc, c[0] - 3, c[1], 2, 1, th.cloud);
      push(S.disc, c[0] + c[2] + 1, c[1], 2, 1, th.cloud);
      for (let k = 2; k < c[2] - 2; k += 5) push(S.disc, c[0] + k, c[1] + 1, 3, 1, th.cloud);
    }

    // Şehir: ortada alçalan vadi (kaçış noktası ve güneş açık kalır), kenarlarda yükselir.
    const env = function (x) { return 0.24 + 0.76 * Math.pow(clamp(Math.abs(x - CX) / 66, 0, 1), 0.9); };
    let x = -2;
    for (let i = 0; x < W; i++) {
      const w = 5 + Math.floor(h01(900 + i) * 5);
      const h = Math.round((12 + h01(940 + i) * 15) * env(x + w / 2)) + 2;
      push(S.city, x, HZ - h, w, h, th.far);
      if (h > 9) for (let k = 0; k < 2; k++) push(S.city, x + 1 + Math.floor(h01(i * 7 + k) * (w - 2)), HZ - h + 2 + k * 3, 1, 1, th.farWin);
      x += w;
    }
    // Uzak kafes kule (genel siluet): solda bir odak
    push(S.city, 45, 13, 1, 6, th.far); push(S.city, 44, 19, 3, 6, th.far); push(S.city, 43, 25, 5, 2, th.nearEdge);
    push(S.city, 43, 27, 2, 17, th.far); push(S.city, 46, 27, 2, 17, th.far); push(S.city, 44, 33, 3, 1, th.nearEdge);
    S.beacons.push([45, 12]);
    x = -3;
    for (let i = 0; x < W; i++) {
      const w = 8 + Math.floor(h01(500 + i * 3) * 6);
      const mid = x + w / 2;
      const h = Math.round((13 + h01(501 + i * 3) * 19) * env(mid)) + 1;
      const top = HZ - h;
      push(S.city, x, top, w, h, th.near);
      push(S.city, x, top, w, 1, th.nearEdge);
      push(S.city, mid < CX ? x + w - 1 : x, top + 1, 1, h - 1, th.nearEdge);   // güneşe/merkeze bakan kenar ışığı
      const wc = th.windows[Math.floor(h01(600 + i) * th.windows.length)];
      for (let wy = top + 3; wy < HZ - 1; wy += 3) {
        for (let wx = x + 2; wx < x + w - 2; wx += 2) {
          const r = h01(i * 977 + wy * 31 + wx * 7);
          if (r > 0.735) push(S.city, wx, wy, 1, 1, r > 0.93 ? th.windows[1] : wc);
        }
      }
      const nc = th.neon[i % th.neon.length];
      if (h > 13 && i % 2 === 0) {
        // Dikey neon tabela: soyut bölmeli (yazı yok), çevresinde yumuşak ışıma
        const nx = mid < CX ? x + w - 4 : x + 2;
        S.neon.push([nx, top + 3, 2, Math.min(9, h - 6), nc, i]);
        S.streaks.push([nx, nc, 13]);
      } else if (h > 9) {
        S.neon.push([x + 2, top - 3, w - 5, 2, nc, i]);
        S.streaks.push([x + 3, nc, 9]);
      }
      if (i % 2) S.streaks.push([x + Math.floor(w / 2), wc, 6 + Math.floor(h01(i + 77) * 6)]);
      if (h > 22 && i % 2) S.beacons.push([x + (w >> 1), top - 5, 1]);
      x += w + (h01(700 + i) > 0.6 ? 2 : 0);
    }

    // Koyda iki uzak tekne: solda yelkenli, sağda kabinli motor yat; altlarında kısa kırık yansıma
    const boatCol = {
      n: th.near, k: th.shore, h: th.nearEdge, c: mixHex(th.star, th.far, 0.4), w: th.windows[0], m: th.starDim,
      s: mixHex(th.star, th.far, 0.18), t: mixHex(th.star, th.far, 0.58), r: th.antenna,
    };
    for (const b of BOATS) {
      for (const r of b.rects) push(S.shore, b.x + r[0], b.y + r[1], r[2], r[3], boatCol[r[4]]);
      const y = b.y + b.h;
      const wet = stopColor(th.water, (y - HZ) / (H - HZ));
      push(S.shore, b.x - 1, y, b.w + 2, 1, mixHex(th.star, wet, 0.72));       // su hattı köpüğü
      for (const q of b.wet) push(S.shore, b.x + q[0], y + q[1], q[2], 1, mixHex(boatCol[q[3]], wet, 0.5 + 0.08 * q[1]));
    }

    // Su: ufukta parlak, yaklaştıkça derin; 1 px'ten kalınlaşan bantlar
    for (let y = HZ; y < H;) {
      const bh = y < HZ + 6 ? 1 : y < HZ + 24 ? 2 : 4;
      push(S.water, 0, y, W, Math.min(bh, H - y), stopColor(th.water, (y - HZ) / (H - HZ)));
      y += bh;
    }
    // Yol, bariyer ve çizgi renkleri: uzakta sise karışır
    for (let y = HZ; y < H; y++) {
      const k = Math.pow(1 - clamp((y - HZ) / (CONTACT_Y - HZ), 0, 1), 2.2);
      S.road[y] = mixHex(th.asphalt, th.asphaltFar, k);
      S.roadAlt[y] = mixHex(th.asphaltAlt, th.asphaltFar, k);
      S.wall[y] = mixHex(th.wall, th.wallFar, k);
      S.cap[y] = mixHex(th.wallCap, th.wallCapFar, Math.min(1, k * 1.25));
      S.capLit[y] = mixHex(S.cap[y], th.lampCore, 0.72);     // lamba dibinde camgöbeği kenar ışığı
      S.wallLit[y] = mixHex(S.wall[y], th.lampGlow, 0.34);
      S.edge[y] = mixHex(th.edge, th.edgeFar, k);
      S.dash[y] = mixHex(th.dash, th.dashFar, k);
      if (th.ramps) {
        // Gün batımı: uzak yol ufkun mercan/magenta tonunda, oyuncuya doğru soğuk maviye iner
        const u = clamp((y - HZ) / (CONTACT_Y - HZ), 0, 1);
        S.road[y] = stopColor(th.ramps.road, u);
        S.roadAlt[y] = stopColor(th.ramps.alt, u);
        S.wall[y] = stopColor(th.ramps.wall, u);
        S.cap[y] = stopColor(th.ramps.cap, u);
        S.capLit[y] = mixHex(S.cap[y], th.lampCore, 0.6);
        S.wallLit[y] = mixHex(S.wall[y], th.lampGlow, 0.3);
        S.edge[y] = stopColor(th.ramps.edge, u);
        S.dash[y] = stopColor(th.ramps.dash, u);
      }
      S.wallAlt[y] = mixHex(S.wall[y], th.wallLo, 0.34);     // akan panel şeridinin koyu eşi
      S.capAlt[y] = mixHex(S.cap[y], S.wall[y], 0.42);
    }
    // Sonradan çizilen tek bir dikdörtgenin tümüyle örttüğü şehir parçaları atılır (görüntü aynı, çizim az).
    S.city = S.city.filter(function (r, i) {
      return !S.city.some(function (q, j) {
        return j > i && q[0] <= r[0] && q[1] <= r[1] && q[0] + q[2] >= r[0] + r[2] && q[1] + q[3] >= r[1] + r[3];
      });
    });
    SCENE_CACHE[name] = S;
    return S;
  }

  function drawList(ctx, list) {
    for (const r of list) fillRect(ctx, r[0], r[1], r[2], r[3], r[4]);
  }

  // Yön okları: üç el yapımı kademe (3, 5 ve 9 piksel); ara boyda en yakın küçük kademe net kalır, 18+ iki kat çizilir.
  const ARROWS = [
    { n: 3, up: ['.#.', '#.#', '...'], right: ['#..', '.#.', '#..'] },
    { n: 5, up: ['..#..', '.###.', '#.#.#', '..#..', '..#..'], right: ['..#..', '...#.', '#####', '...#.', '..#..'] },
    { n: 9,
      up: ['....#....', '...###...', '..#####..', '.###.###.', '##..#..##', '....#....', '....#....', '....#....', '....#....'].map(function (r, i) {
        return i > 2 ? r.slice(0, 3) + '###' + r.slice(6) : r;
      }),
      right: null },
  ];
  ARROWS[2].right = ARROWS[2].up.map(function (_, y) {   // yukarı ok 90 derece döner
    return ARROWS[2].up.map(function (_r, x) { return ARROWS[2].up[8 - x][y]; }).join('');
  });
  for (const a of ARROWS) a.left = a.right.map(function (r) { return r.split('').reverse().join(''); });

  function drawBits(ctx, rows, x, y, d, color) {
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        if (rows[r][c] !== '#') continue;
        let e = c + 1;
        while (rows[r][e] === '#') e++;
        fillRect(ctx, x + c * d, y + r * d, (e - c) * d, d, color);
        c = e;
      }
    }
  }

  // Tek levha: koyu dış hat + altta kalınlık gölgesi (arkadaki şehir, su ve levhadan ayırır), ince açık çerçeve, dolgu;
  // içinde ok ya da iki haneli sayı. board: 0 yol kenarı (yeşil), 1 üst geçit (mavi). haze: uzaklık sisi (0..1).
  function drawBoard(ctx, th, x, y, w, h, board, kind, num, haze) {
    const f = function (c) { return haze > 0 ? mixHex(c, th.fog, haze) : c; };
    const SYM = f(SIGN_SYM);
    fillRect(ctx, x - 1, y - 1, w + 2, h + (h >= 11 ? 3 : 2), f(OUTLINE));
    fillRect(ctx, x, y, w, h, f(w >= 11 ? th.boardHi[board] : th.boards[board]));
    if (w >= 11) fillRect(ctx, x + 1, y + 1, w - 2, h - 2, f(th.boards[board]));
    if (kind !== 'num') {
      const a = ARROWS[h >= 11 ? 2 : h >= 7 ? 1 : 0];
      const d = h >= 22 ? 2 : 1;
      const lift = a.n === 3 && kind === 'up' ? 1 : 0;
      drawBits(ctx, a[kind], x + ((w - a.n * d) >> 1), y + ((h - a.n * d) >> 1) + lift, d, SYM);
      return;
    }
    const d = Math.max(1, Math.floor((h - (h > 8 ? 4 : 2)) / 5));
    const digits = String(num);
    if (h < 7 || w < 9) {   // uzakta sayı aynı yerde ve aynı renkte iki ince satır
      const bw = Math.max(2, Math.round(w / 2));
      fillRect(ctx, x + ((w - bw) >> 1), y + 1, bw, 1, SYM);
      if (h > 4) fillRect(ctx, x + ((w - bw) >> 1), y + 3, bw - 1, 1, SYM);
      return;
    }
    let gx = x + Math.floor((w - (digits.length * 4 - 1) * d) / 2);
    const gy = y + Math.floor((h - 5 * d) / 2);
    for (let i = 0; i < digits.length; i++) {
      const gl = GLYPH[digits.charCodeAt(i) - 48];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 3; c++) {
          if (gl[r][c] !== '1') continue;
          let e = c;
          while (e < 2 && gl[r][e + 1] === '1') e++;
          fillRect(ctx, gx + c * d, gy + r * d, (e - c + 1) * d, d, SYM);
          c = e;
        }
      }
      gx += 4 * d;
    }
  }

  const LAYERS = ['sky', 'stars', 'twinkle', 'skyline', 'neonPulse', 'ground', 'road', 'specks', 'barriers', 'dashes',
    'lamps', 'lampHalo', 'signs', 'rain', 'traffic', 'brakeGlow', 'player', 'reflect'];
  const ANIMATED_LAYERS = ['twinkle', 'neonPulse', 'specks', 'lampHalo', 'rain', 'brakeGlow', 'reflect'];
  const SUNSET_LAYERS = ['sun'];

  function drawFrame(ctx, snap, t, opts) {
    const o = opts || {};
    const calm = !!o.calm;
    const mark = function (name) { if (typeof o.onLayer === 'function') o.onLayer(name); };
    const themeName = snap && snap.theme === 'sunset' ? 'sunset' : 'night';
    const th = THEMES[themeName];
    const S = sceneOf(themeName);
    const geom = (snap && snap.geom) || {};
    const playerY = geom.PLAYER_Y == null ? PLAYER_Y_DEF : geom.PLAYER_Y;
    const tt = Number(t) || 0;
    const D = snap ? (Number(snap.roadOffset) || 0) : 0;
    const px = snap && typeof snap.x === 'number' ? snap.x : 65;
    const cars = (snap && snap.cars && !o.scenery) ? snap.cars : [];
    // Ayna çizimi: sol taraftaki [x, x + w) dikdörtgeni ve sağdaki eşi.
    const both = function (x, y, w, h, c) {
      fillRect(ctx, x, y, w, h, c);
      fillRect(ctx, W - x - w, y, w, h, c);
    };

    const pair = function (x1, x2, y, w, h, c) {
      fillRect(ctx, x1, y, w, h, c);
      fillRect(ctx, x2, y, w, h, c);
    };
    // Montaj: direğin bariyer kapağına oturduğu taban plakası ve duvara inen braket (iki yanda)
    const mount = function (x, foot, pw, s) {
      const big = s > 0.6;
      if (foot >= H) return;
      both(x - 1, foot - 1, pw + 2, big ? 2 : 1, th.plate);
      if (big) both(x, foot + 1, pw, 3, th.postLo);
    };

    // 1) Gökyüzü, güneş/ay, bulutlar
    mark('sky');
    drawList(ctx, S.sky);

    // 2) Yıldızlar (sabit konum; titreme yalnız calm değilken)
    mark('stars');
    if (!calm) mark('twinkle');
    for (let i = 0; i < th.starCount; i++) {
      const sx = Math.floor(h01(i * 2 + 1) * W);
      const sy = Math.floor(Math.pow(h01(i * 2 + 2), 1.4) * (HZ - 16));
      const lit = calm ? i % 3 !== 0 : Math.sin(tt * 2.2 + i) > 0;
      fillRect(ctx, sx, sy, 1, 1, lit ? th.star : th.starDim);
    }
    if (th.sun) mark('sun');
    if (!o.noMoon) drawList(ctx, S.moon);
    drawList(ctx, S.disc);

    // 3) Şehir silueti: uzak katman, kule, yakın katman, pencereler, soyut neon tabelalar
    mark('skyline');
    drawList(ctx, S.city);
    if (!calm) mark('neonPulse');
    for (const n of S.neon) {
      const on = calm || Math.sin(tt * 2.6 + n[5] * 1.7) > -0.86;
      fillRect(ctx, n[0], n[1], n[2], n[3], on ? n[4] : th.nearEdge);
      if (n[3] > 4) for (let y = n[1] + 2; y < n[1] + n[3] - 1; y += 3) fillRect(ctx, n[0], y, n[2], 1, th.near);
      else fillRect(ctx, n[0] + 1, n[1] + 2, 1, 1, th.nearEdge);
    }
    for (const b of S.beacons) {
      if (b[2]) fillRect(ctx, b[0], b[1] + 1, 1, 4, th.near);
      fillRect(ctx, b[0], b[1], 1, 1, !calm && Math.sin(tt * 3 + b[0]) > 0 ? th.antenna : th.antennaDim);
    }

    // 4) Yol dışı: koy suyu, kıyı şeridi, şehir ışıklarının yansıması, dünyayla akan dalga parıltıları
    mark('ground');
    drawList(ctx, S.water);
    fillRect(ctx, 0, HZ, W, 1, th.shore);
    for (let x = 3; x < W; x += 7) fillRect(ctx, x, HZ, 2, 1, th.windows[(x * 3) % 4]);
    for (let i = 0; i < S.streaks.length; i++) {
      const q = S.streaks[i];
      let y = HZ + 2;
      for (let j = 0; y < HZ + 2 + q[2] * 1.5; j++) {
        const sway = calm ? (j & 1) : Math.round(Math.sin(tt * 2 + j * 1.9 + i));
        const sx = clamp(q[0] + sway, 0, W - 3);
        const sw = j < 2 ? 2 : 3;
        const half = ROAD_HALF * rowScale(y) - 1;   // yolun altında kalacak parça çizilmez
        if (sx < CX - half || sx + sw > CX + half) {
          fillRect(ctx, sx, y, sw, 1, mixHex(q[1], stopColor(th.water, (y - HZ) / (H - HZ)), 0.42 + 0.09 * j));
        }
        y += 2 + (j >> 1);
      }
    }
    for (let k = Math.ceil((D + E_NEAR) / 7); k <= (D + 74) / 7; k++) {
      const e = k * 7 - D;
      for (const side of [-1, 1]) {
        const p = project(side * (80 + h01(k * 5 + side) * 130), e);
        const w = Math.max(1, Math.round((6 + 9 * h01(k * 11 + side)) * p.s));
        const x = Math.round(p.x - w / 2);
        if (p.y < H && x + w > 0 && x < W) fillRect(ctx, x, Math.round(p.y), w, 1, th.ripple);
      }
    }

    drawList(ctx, S.shore);

    // 5) Asfalt: derin soğuk mavi; derinliğe göre akan bantlar, banket ve düz kenar çizgisi
    mark('road');
    for (let y = HZ; y < H; y++) {
      const e = rowDepth(y);
      const x0 = Math.round(project(-ROAD_HALF, e).x);
      const w = W - 2 * x0;
      if (w <= 0) continue;
      fillRect(ctx, x0, y, w, 1, pmod(e + D, BAND_P) < BAND_P / 2 ? S.roadAlt[y] : S.road[y]);
      const a = Math.round(project(-EDGE_OFS - EDGE_HW, e).x);
      const b = Math.max(a + 1, Math.round(project(-EDGE_OFS + EDGE_HW, e).x));
      if (y > HZ + 8) both(a, y, b - a, 1, S.edge[y]);   // ufukta duvarla birleşir
    }
    // Lambaların asfalta düşen camgöbeği ışık havuzları (iç içe üç basamak; yolla birlikte kayar)
    const lk0 = Math.ceil((D + E_NEAR) / LAMP_GAP);
    const lk1 = Math.floor((D + E_FAR) / LAMP_GAP);
    for (let k = lk1; k >= lk0; k--) {
      const e = k * LAMP_GAP - D;
      for (let lv = 0; lv < 3; lv++) {
        const re = 13 - lv * 4;
        const y0 = Math.round(project(0, e + re).y);
        const y1 = Math.min(H, Math.round(project(0, Math.max(e - re, E_NEAR)).y));
        const step = Math.max(1, Math.ceil((y1 - y0) / 7));
        for (let y = Math.max(HZ + 2, y0); y < y1; y += step) {
          const hh = Math.min(step, y1 - y);
          const ey = rowDepth(y + (hh - 1) / 2);
          const d = (ey - e) / re;
          const hw = (27 - lv * 8) * Math.sqrt(Math.max(0, 1 - d * d));
          const a = Math.round(project(-34 - Math.min(hw, 21), ey).x);
          const b = Math.min(CX, Math.round(project(-34 + hw, ey).x));
          if (b > a) both(a, y, b - a, hh, th.lampPool);
        }
      }
    }

    // Asfalt benekleri: dünyaya sabit, perspektif ışını boyunca akar ve yaklaştıkça uzar (hız hissi)
    if (!calm) {
      mark('specks');
      for (let k = Math.ceil((D - 1) / 6); k <= (D + 56) / 6; k++) {
        const e = k * 6 - D;
        const ofs = (h01(k * 7 + 5) - 0.5) * 106;
        const p = project(ofs, e);
        const y = Math.round(p.y);
        const c = k & 1 ? th.speckDark : th.speck;
        if (y < H) fillRect(ctx, Math.round(p.x), y, 1, p.s > 0.6 ? 2 : 1, c);
        if (p.s > 0.6 && y < H - 2) fillRect(ctx, Math.round(project(ofs, e - 0.8).x), y + 2, 1, 2, c);
      }
      // Islak parıltı: lamba havuzlarının ARASINDA, merkeze yakın kısa dikey çizgiler (gece camgöbeği, gün batımı amber)
      for (let k = lk0; k <= lk0 + 2; k++) {
        for (let j = 0; j < 2; j++) {
          const e = k * LAMP_GAP + LAMP_GAP / 2 + (j - 0.5) * 8 - D;
          if (e < 0) continue;
          const p = project((h01(k * 13 + j * 5) - 0.5) * 70, e);
          const h = Math.max(1, Math.round(9 * p.s));
          fillRect(ctx, Math.round(p.x), Math.round(p.y) - h, p.s > 0.5 ? 2 : 1, h, th.glint);
        }
      }
    }

    // 6) Bariyerler: gerçek yükseklikli duvar. Taban, gövde ve kapak çizgilerinin her biri project ile
    //    kaçış noktasına gider; duvar ekranın alt kenarına kadar kesintisiz sürer.
    mark('barriers');
    for (let y = HZ + 1; y < H; y++) {
      const xBase = Math.round(project(-ROAD_HALF, rowDepth(y, 0)).x);
      const xFoot = Math.round(project(-ROAD_HALF, rowDepth(y, WALL_H * 0.2)).x);
      const xCap = Math.round(project(-ROAD_HALF, rowDepth(y, WALL_H * 0.8)).x);
      const xTop = Math.min(xCap - 1, Math.round(project(-ROAD_HALF - 1.5, rowDepth(y, WALL_H)).x));
      if (xBase > xFoot && y > HZ + 13) both(Math.max(0, xFoot), y, xBase - Math.max(0, xFoot), 1, th.wallLo);
      // Reflektör şeritleri: dikme aralığının yarısı açık, yarısı koyu; dünyaya bağlı olduğundan yolla akar.
      const alt = function (h) { return y > HZ + 12 && pmod(rowDepth(y, h) + D, POST_P) >= POST_P / 2; };
      const lit = Math.abs(pmod(rowDepth(y, WALL_H) + D + LAMP_GAP / 2, LAMP_GAP) - LAMP_GAP / 2) < 5;
      if (xFoot > xCap) both(Math.max(0, xCap), y, xFoot - Math.max(0, xCap), 1, lit ? S.wallLit[y] : alt(WALL_H * 0.5) ? S.wallAlt[y] : S.wall[y]);
      if (xCap > 0) both(Math.max(0, xTop), y, xCap - Math.max(0, xTop), 1, lit ? S.capLit[y] : alt(WALL_H) ? S.capAlt[y] : S.cap[y]);
    }
    // Dikmeler (tam adım) ve panel birleşim dikişleri (yarım adım): boy, en ve aralık project ölçeğiyle küçülür.
    for (let j = Math.floor((D + 100) / POST_P * 2); j >= (D + E_NEAR) / POST_P * 2; j--) {
      const p = project(-ROAD_HALF, j * POST_P / 2 - D);
      const s = p.s;
      const x = Math.round(p.x);
      const y1 = Math.min(H, Math.round(p.y - WALL_H * 0.1 * s));
      if (j & 1) {
        const y0 = Math.round(p.y - WALL_H * 0.95 * s);
        if (s > 0.3 && x > 0 && y1 > y0) both(x - 1, y0, 1, y1 - y0, th.wallSeam);
        continue;
      }
      const y0 = Math.round(p.y - (WALL_H + POST_UP) * s);
      const w = Math.max(1, Math.round(4 * s));
      if (y1 - y0 < 3 || x <= 0) continue;
      both(x - w, y0, w, y1 - y0, w > 1 ? th.wallSeam : th.postLo);
      if (w > 1) {
        both(x - 1, y0, 1, y1 - y0, th.post);          // yola bakan aydınlık kenar
        both(x - w, y0, w, 1, th.postHi);              // başlık
      }
      if (s > 0.3) both(x - Math.max(1, w - 1), y0 + Math.round(6 * s), Math.max(1, w >> 1), Math.max(1, w >> 1), j & 2 ? '#ffb347' : th.lampGlow);
    }

    // 7) Şerit kesikleri (ofs -30, 0, 30): her kesiğin SOL ve SAĞ kenarı ayrı ışınla izdüşer (gerçek yamuk).
    //    Sağ şerit solun aynasıdır; üçü de aynı satırlarda başlar, biter ve ekranın alt kenarına kadar sürer.
    mark('dashes');
    {
      // Üç şerit TEK formül: kesiğin iki kenarı ofs ± DASH_HW ışınları (yarım piksel eksene doğru yuvarlanır: simetrik).
      const dashSpan = function (ofs, e) {
        const a = Math.round(project(ofs - DASH_HW, e).x);
        const b = Math.ceil(project(ofs + DASH_HW, e).x - 0.5);
        return [a, Math.max(a + 1, b)];
      };
      const run = {};
      const flush = function (id) {
        const r = run[id];
        if (r) fillRect(ctx, r.x, r.y, r.w, r.h, r.c);
        run[id] = null;
      };
      const put = function (id, x, y, w, c) {
        const r = run[id];
        if (r && r.x === x && r.w === w && r.y + r.h === y && r.h < 6) { r.h += 1; return; }
        flush(id);
        run[id] = { x: x, y: y, w: w, h: 1, c: c };
      };
      for (let y = HZ + 2; y < H; y++) {
        const e = rowDepth(y);
        if (e > E_FAR || pmod(e + D, DASH_P) >= DASH_L) continue;
        const l = dashSpan(-30, e);
        const w = l[1] - l[0];
        put('l', l[0], y, w, S.dash[y]);
        put('r', W - l[1], y, w, S.dash[y]);
        const m = dashSpan(0, e);
        put('m', m[0], y, m[1] - m[0], S.dash[y]);
      }
      flush('l'); flush('r'); flush('m');
    }

    // 8) Sokak lambaları: çift sıra; kavisli kol yolun üstüne uzanır, başlıklar gökyüzünde kaçış noktasına dizilir
    mark('lamps');
    const heads = [];
    const drawLamp = function (k) {
      const e = k * LAMP_GAP - D;
      const p = project(-LAMP_OFF, e);
      const s = p.s;
      const hx = Math.round(project(-LAMP_HEAD, e).x);
      const top = Math.round(p.y - LAMP_H * s);
      const x = Math.round(p.x);
      const pw = s > 0.75 ? 2 : 1;
      const foot = Math.min(H, Math.round(p.y - WALL_H * s * 0.95));
      const bend = Math.round(5 * s);
      if (x + pw > 0) {
        both(x, top + bend, pw, Math.max(1, foot - top - bend), th.lampPole);
        if (pw > 1) both(x + 1, top + bend, 1, Math.max(1, foot - top - bend), th.lampPoleLit);
      }
      if (s > 0.3) mount(x, foot, pw, s);
      const ax = x + pw;
      if (bend > 1) {
        const mid = Math.round((ax + hx) / 2);
        both(ax, top + Math.round(bend / 2), Math.max(1, mid - ax), pw, th.lampPole);
        both(mid, top, Math.max(1, hx - mid), pw, th.lampPoleLit);
      }
      const hw = Math.max(1, Math.round(8 * s));
      const hh = s > 0.55 ? 2 : 1;
      both(hx - (hw >> 1), top + pw, hw, hh, th.lampGlow);
      if (hw > 2) both(hx - (hw >> 1) + 1, top + pw, hw - 2, 1, th.lampCore);
      heads.push([hx - (hw >> 1), top + pw, hw, hh, s]);
    };
    const drawHalos = function () {
      for (const q of calm ? [] : heads) {
        for (let lv = 0; lv < 3; lv++) {
          const r = Math.round((8 - lv * 3) * q[4]);
          if (r < 1 || (lv === 0 && q[4] < 0.3)) continue;
          const cut = Math.max(1, r >> 1);
          both(q[0] - r, q[1] - r + cut, q[2] + 2 * r, q[3] + 2 * (r - cut), th.lampHalo[lv]);
          both(q[0] - r + cut, q[1] - r, q[2] + 2 * (r - cut), q[3] + 2 * r, th.lampHalo[lv]);
        }
        if (q[2] > 2) both(q[0] + 1, q[1], q[2] - 2, 1, th.lampCore);   // hale çekirdeği boğmasın
      }
      heads.length = 0;
    };
    // Lambalar ve levhalar TEK z sırasında: önce en uzak levhanın arkasındaki lambalar, kalanı levhaların arasına girer.
    let lampK = lk1;
    const lampsBehind = function (e) {
      while (lampK >= lk0 && lampK * LAMP_GAP - D >= e) drawLamp(lampK--);
      drawHalos();
    };
    const signFar = Math.floor((D + E_FAR - SIGN_PHASE) / SIGN_GAP);
    if (!calm) mark('lampHalo');
    lampsBehind(signFar * SIGN_GAP + SIGN_PHASE - D);

    // 9) Tabelalar: yeşil/mavi çıkış levhası (yalnız ok ya da sayı) ve üst geçit levhaları
    mark('signs');
    for (let i = signFar; i >= (D + E_NEAR - SIGN_PHASE) / SIGN_GAP; i--) {
      const e = i * SIGN_GAP + SIGN_PHASE - D;
      lampsBehind(e);
      const haze = clamp((e - 24) / 260, 0, 0.32);   // uzak levha ufuk sisine karışır, yakın levha doygun kalır
      const num = 10 + Math.floor(h01(i * 17 + 9) * 89);
      if (pmod(i, 3) === 1) {
        // Üst geçit: iki ayak, kiriş, düz ve sağa çıkış levhası
        const p = project(-LAMP_OFF, e);
        const s = p.s;
        const x = Math.round(p.x);
        const yb = Math.round(p.y - GANTRY_H * s);
        const pw = Math.max(1, Math.round(2.4 * s));
        const foot = Math.min(H, Math.round(p.y - WALL_H * s * 0.95));
        if (x + pw > 0 && foot > yb) {
          both(x, yb, pw, foot - yb, th.postLo);
          if (pw > 1) both(x + pw - 1, yb, 1, foot - yb, th.postHi);   // yola bakan ince speküler kenar
          mount(x, foot, pw, s);
        }
        // Kirişin asfalta düşen gölgesi: üst geçidin derinliğini yola bağlar
        const ry = Math.round(p.y);
        const rx = Math.max(0, Math.round(project(-ROAD_HALF, e).x));
        if (ry < H) fillRect(ctx, rx, ry, W - 2 * rx, Math.min(H - ry, Math.max(1, Math.round(4 * s))), th.signShade);
        const bx = Math.max(0, x);
        fillRect(ctx, bx, yb, W - 2 * bx, pw, th.post);
        fillRect(ctx, bx, yb + pw * 3, W - 2 * bx, Math.max(1, pw >> 1), th.postLo);
        const bw = Math.max(7, Math.round(30 * s));
        const bh = Math.max(5, Math.round(17 * s));
        const by = yb - Math.round(3 * s);
        const l = Math.round(project(-36, e).x - bw / 2);
        if (by + bh > 0) {
          drawBoard(ctx, th, l, by, bw, bh, 1, 'up', num, haze);
          drawBoard(ctx, th, W - l - bw, by, bw, bh, 1, 'right', num, haze);
        }
        continue;
      }
      const side = h01(i * 29 + 3) < 0.5 ? -1 : 1;
      const p = project(side * LAMP_OFF, e);
      const s = p.s;
      const bw = Math.max(7, Math.round(34 * s));
      const bh = Math.max(5, Math.round(22 * s));
      const cx = Math.round(p.x);
      const top = Math.round(p.y - 58 * s);
      if (cx + 6 * s < 0 || cx - 6 * s > W) continue;
      const pw = Math.max(1, Math.round(2 * s));
      const foot = Math.min(H, Math.round(p.y - WALL_H * s * 0.95));
      if (foot > top + bh) {
        fillRect(ctx, cx - (pw >> 1), top + bh, pw, foot - top - bh, th.post);
        fillRect(ctx, cx - (pw >> 1) - 1, foot - 1, pw + 2, s > 0.6 ? 2 : 1, th.plate);
      }
      const inner = Math.round(project(side * SIGN_IN, e).x);
      const kind = h01(i * 13 + 7) < 0.45 ? 'num' : side < 0 ? 'left' : 'right';
      drawBoard(ctx, th, side < 0 ? inner - bw : inner, top, bw, bh, 0, kind, num, haze);
    }
    lampsBehind(-Infinity);

    // 10) Yağış: gece ince çisenti, gün batımında uçuşan pembe yapraklar (yalnız calm değilken)
    if (!calm) {
      mark('rain');
      const petal = themeName === 'sunset';
      for (let i = 0; i < 10; i++) {
        const v = petal ? 16 + 14 * h01(i + 300) : 170;
        const x = Math.floor(pmod(h01(i + 100) * W - tt * (petal ? 9 : 26) + (petal ? 5 * Math.sin(tt * 1.6 + i) : 0), W));
        const y = Math.floor(pmod(h01(i + 200) * H + tt * v, H));
        fillRect(ctx, x, y, petal ? 1 + (i & 1) : 1, petal ? 1 : 3, th.fall);
      }
    }

    // 11) Trafik: uzaktan yakına; tip ve renk tohumdan (color) gelir, boy project ölçeğini izler
    mark('traffic');
    const visible = [];
    for (const c of cars.slice().sort(function (a, b) { return a.y - b.y; })) {
      const e = playerY - c.y;
      if (e > E_SPAWN || e < E_NEAR) continue;
      const p = project(c.lane * 30 - 45, e);
      const ci = pmod(c.color | 0, BODIES.length);
      const type = TYPE_OF_COLOR[ci];
      const sizes = TIER_SIZES[type];
      const tier = clamp(Math.round((sizes[0][0] * (1 - p.s)) / 2), 0, sizes.length - 1);
      const sz = sizes[tier];
      const bottom = Math.round(p.y);
      const top = bottom - sz[1];
      if (bottom <= HZ || top >= H) continue;
      const x0 = Math.round(p.x - sz[0] / 2);
      if (bottom < H) {
        fillRect(ctx, x0 - 1, bottom - 1, sz[0] + 2, 1, th.shadow);
        fillRect(ctx, x0 + 1, bottom, sz[0] - 2, sz[0] > 12 ? 2 : 1, th.shadow);
      }
      drawRects(ctx, RECTS[type][tier], x0, top, carColors(ci, BODIES[ci], th.fog, clamp((e - 22) / 110, 0, 0.6), th.car));
      visible.push([x0, sz[0], bottom, p.s, top + LIGHT_ROW[type][tier]]);
    }
    if (!calm) {
      mark('brakeGlow');
      for (const v of visible) {
        const lw = Math.max(1, Math.round(4 * v[3]));
        const fx = Math.round(4 * v[3]);
        if (fx > 1) pair(v[0] + 1 - fx, v[0] + v[1] - 1 - lw - fx, v[4], lw + 2 * fx, 1, th.flare[0]);
        // Islak yol yansıması: lambanın altında yatay iki ince satır (ikincisi kısa ve silik)
        const ry = v[2] + 1;
        const rw = lw + (v[3] > 0.4 ? 2 : 0);
        if (ry < H) pair(v[0], v[0] + v[1] - rw, ry, rw, 1, th.brakeGlow[0]);
        if (v[3] > 0.4 && ry + 2 < H) pair(v[0] + 1, v[0] + v[1] - 1 - lw, ry + 2, lw, 1, th.brakeGlow[1]);
      }
    }

    // 12) Oyuncu arabası: far huzmesi, temas gölgesi, gövde, asfaltta kademeli stop yansıması
    mark('player');
    if (o.scenery) return;
    const pp = project(px - CX, PLAYER_E);
    const pw = PLAYER_ROWS[0].length;
    const ph = PLAYER_ROWS.length;
    const px0 = Math.round(pp.x - pw / 2);
    const py1 = Math.round(pp.y);
    const py0 = py1 - ph;
    for (let j = 0; j < 5; j++) {
      const q = project(px - CX, PLAYER_E + 9 + j * 5);
      const y0 = Math.round(project(0, PLAYER_E + 14 + j * 5).y);
      const hw = Math.round((13 + j * 2.4) * q.s);
      fillRect(ctx, Math.round(q.x) - hw, y0, hw * 2, Math.max(1, Math.round(q.y) - y0), th.beam);
    }
    // Temas gölgesi: basamaklı elips (yanlara doğru incelir)
    fillRect(ctx, px0 - 1, py1 - 3, pw + 2, 1, th.shadow);
    fillRect(ctx, px0 - 2, py1 - 2, pw + 4, 2, th.shadow);
    fillRect(ctx, px0, py1, pw, 1, th.shadow);
    fillRect(ctx, px0 + 4, py1 + 1, pw - 8, 1, th.shadow);
    const drift = snap && typeof snap.lane === 'number' && geom.LANE_W
      ? geom.ROAD_X0 + geom.LANE_W * (snap.lane + 0.5) - px : 0;
    const lean = drift > 4 ? 2 : drift < -4 ? 0 : 1;
    // Süspansiyon: tekerlekler yerde kalır, gövde ara ara 1 px çöker (calm'da kapalı)
    const bob = !calm && Math.sin(tt * 11) + Math.sin(tt * 6.7 + 1) > 0.9 ? 1 : 0;
    const paint = carColors('player', PLAYER_BODY, th.fog, 0, th.car);
    const tireRow = ph - 4;
    drawRects(ctx, PLAYER_RECTS[lean].filter(function (r) { return r[1] >= tireRow; }), px0, py0, paint);
    drawRects(ctx, PLAYER_RECTS[lean].filter(function (r) { return r[1] < tireRow; }), px0, py0 + bob, paint);
    if (!calm) {
      mark('reflect');
      for (const lx of [px0 + 1, px0 + pw - 6]) {
        // Hale, iki katmanlı yatay anime parlaması ve beyaz-sıcak çekirdek
        const ly = py0 + PLAYER_STOP_ROW + bob;
        fillRect(ctx, lx - 1, ly - 1, 7, 4, th.brakeHalo);
        fillRect(ctx, lx - 6, ly, 17, 1, th.flare[0]);
        fillRect(ctx, lx - 3, ly + 1, 11, 1, th.flare[0]);
        fillRect(ctx, lx - 2, ly, 9, 1, th.flare[1]);
        fillRect(ctx, lx + 1, ly, 3, 1, '#fff4ee');
      }
      // Islak asfalt yansıması: yatay geniş, taramalı (dither) ince satırlar; aşağı indikçe daralır, seyrelir, söner
      for (const q of WET_ROWS) {
        for (let x = q[1]; x < pw / 2; x += q[3]) {
          const w = Math.min(q[2], pw / 2 - x);
          pair(px0 + x, px0 + pw - x - w, py1 + q[0], w, 1, th.brakeGlow[q[4]]);
        }
      }
    }
  }

  const api = {
    drawFrame: drawFrame,
    buildTemplate: buildTemplate,
    TEMPLATES: TEMPLATES,
    TIER_SIZES: TIER_SIZES,
    TYPE_OF_COLOR: TYPE_OF_COLOR,
    CAR_ROWS: CAR_ROWS,
    PLAYER_ROWS: PLAYER_ROWS,
    BODIES: BODIES,
    PAL: THEMES.night,
    THEMES: THEMES,
    LAYERS: LAYERS,
    ANIMATED_LAYERS: ANIMATED_LAYERS,
    SUNSET_LAYERS: SUNSET_LAYERS,
    project: project,
    projectS: projectS,
    vanishingPoint: { x: VP_X, y: VP_Y },
    projection: { scaleAt: scaleAt, ysAt: ysAt, latX: latX, project: project, HZ: HZ, CONTACT_Y: CONTACT_Y, Z0: Z0, VP: { x: VP_X, y: VP_Y } },
    WIDTH: W,
    HEIGHT: H,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (g) g.DCAtariArt = api;
})(typeof window !== 'undefined' ? window : null);
