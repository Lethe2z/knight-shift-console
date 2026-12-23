'use strict';
// Vitrin / çiçek / prop / TV kanalı kataloğu ve ayarlanabilir sayı tabloları (SAF veri, kod yok).
// Node'da (module.exports) ve tarayıcıda (window.DCVitrinData) çalışır. Tüm seviye/XP sayıları BURADA:
// dengeyi değiştirmek için yalnızca bu dosyadaki tablolar düzenlenir.
(function (g) {
  const HOUR = 3600 * 1000;

  // ---- Ayarlanabilir kurallar ----
  const RULES = Object.freeze({
    WINDOW_MS: 5 * HOUR,        // sulama penceresi: yapay zekâ kullanım sıfırlama süresi (5 saat); epoch ızgarası
    WATER_XP: 3,                // büyüme evresindeki her sulama (pencere başına bir)
    COMBO_BASE_XP: 3,           // tam büyümüş (çiçek açmış) canlı çiçeğin sulama XP'si, katlanır
    COMBO_STEP: 3,              // her 3 art arda tam-büyüme sulamasında çarpan 2 katına çıkar
    COMBO_MULT_CAP: 8,          // çarpan tavanı (1,2,4,8)
    CUT_XP: 10,                 // çiçeği kesip vitrine koyma
    MAX_STAGE: 3,               // 0 tohum, 1 filiz, 2 tomurcuk, 3 çiçek (maksimum büyüme)
    DECAY_ALIVE: 0.4,           // çürüme oranı (geçen/çürüme süresi) < 0.4 canlı
    DECAY_WILT: 0.7,            // < 0.7 solgun (sulanırsa kombo SÜRER)
    DECAY_DRY: 1.0,             // < 1.0 kuru (sulanırsa canlanır ama kombo SIFIRLANIR); >= 1.0 çürük (ölü)
    MAX_CUT: 4,                 // vitrindeki kesilmiş çiçek sayısı
    MAX_OFFLINE_MS: 14 * 24 * HOUR, // uygulama kapalıyken sayılan en çok süre
    SLEEP_CAP_MS: 18 * HOUR,    // çalışırken tek adımda kabul edilen en büyük saat sıçraması (uyku/uyanma)
    CLOCK_TOLERANCE_MS: 2 * 60 * 1000, // duvar saati ile tek-yönlü saat arasındaki kabul edilen fark
    POTS_BY_LEVEL: [[1, 1], [7, 2], [15, 3]], // [seviye, saksı sayısı]
    HABIT_FREQUENT_TOKENS: 50000, // ortalama günlük token >= bu: 'sik'
    HABIT_NORMAL_TOKENS: 8000,    // >= bu: 'orta'; altı: 'seyrek'
    ASSUMED_ACTIVE_MIN_PER_DAY: 120, // kullanım günü kaydı yokken tahmin: günde ~2 aktif saat
    SHARE_MIN_INTERVAL_MS: 5000,  // aynı kişiye vitrin cevabı en sık 5 sn'de bir
  });

  // ---- Yuvalar (sahne 256x144 mantıksal piksel, tek ızgara; ax,ay = nesnenin ALT-ORTA noktası) ----
  // Geometri (showroom-art.js drawRoom ile birlikte): duvar 0..87, supürgelik 88..91, zemin ufku y=92.
  // Raf tahtası 81..86 (eşya tabanı ay=83), vazo rafı 56..61 (ay=58). Duvar yuvası 48x48 (ay=48, en üst 0).
  // Zemin yuvası 48 boy (ay=140, en üst 92). Raf yuvaları arası 44 piksel.
  const SCENE = Object.freeze({ w: 256, h: 144 });
  const SLOTS = Object.freeze([
    { id: 'wall-a', kind: 'wall', ax: 50, ay: 48 },
    { id: 'wall-b', kind: 'wall', ax: 120, ay: 48 },
    { id: 'wall-c', kind: 'wall', ax: 228, ay: 48 }, // pencerenin sağı (pencere 150..199, sill 146..203)
    { id: 'shelf-a', kind: 'shelf', ax: 30, ay: 83 },
    { id: 'shelf-b', kind: 'shelf', ax: 74, ay: 83 },
    { id: 'shelf-c', kind: 'shelf', ax: 118, ay: 83 },
    { id: 'floor-a', kind: 'floor', ax: 30, ay: 140 },
    // Atari kabininin (vitrin-atari RECT x 210..225) sağında. 240: 28 px'e kadar eşya kabine değmez ve
    // 32 px'lik katalog kutusu sahnede kalır (sürükleme kenetlemesiyle aynı sınır).
    { id: 'floor-b', kind: 'floor', ax: 240, ay: 140 },
  ]);
  // Sahnede TV dilimlenerek 54x45 çizilir (showroom-art.js TV_BOX); buradaki değerler doğal çizim kutusudur.
  // TV + sehpa sabit konumda (ayrı yuva değil; TV prop'u açılınca görünür): alt-orta (176, 134), kutu 64x56.
  // Gövde 0..37, sehpa tablası 38..41 (gövdenin hemen altı), ayaklar 42..55 (zemin satırı 55 = ay-1).
  // Ekran 46x30 (ekran içinde 34x22 kanal alanı ortalanır: x+6, y+4).
  const TV_POS = Object.freeze({ ax: 176, ay: 134, w: 64, h: 56, screen: { x: 9, y: 4, w: 46, h: 30 } });
  // Kesilmiş çiçek vazoları (mini sprite 8x16, alt-orta); vazo rafı üzerinde (ay=58)
  const VASES = Object.freeze([
    { id: 'vase-a', ax: 214, ay: 58 }, { id: 'vase-b', ax: 226, ay: 58 },
    { id: 'vase-c', ax: 238, ay: 58 }, { id: 'vase-d', ax: 250, ay: 58 },
  ]);
  // Avatarlar (şövalye ve tavuk) zeminde, alt-orta = ayak hizası
  const AVATAR_POS = Object.freeze({ knight: { ax: 88, ay: 138 }, chicken: { ax: 122, ay: 140 } });

  // ---- Proplar (level = açılış seviyesi; kind = yerleşebileceği yuva türü; w,h mantıksal piksel; anim = animasyonlu mu) ----
  const PROPS = Object.freeze([
    { id: 'kitap',       name: tr('Kitap yığını'),     kind: 'shelf', level: 1,  w: 28, h: 20, anim: false },
    { id: 'saksi',       name: tr('Bitki saksısı'),    kind: 'shelf', level: 2,  w: 28, h: 36, anim: false },
    { id: 'lamba',       name: tr('Masa lambası'),     kind: 'shelf', level: 3,  w: 28, h: 44, anim: true },
    { id: 'saat',        name: tr('Duvar saati'),      kind: 'wall',  level: 4,  w: 32, h: 32, anim: true },
    { id: 'kupa',        name: tr('Kupa'),             kind: 'shelf', level: 5,  w: 28, h: 32, anim: false },
    { id: 'gitar',       name: tr('Elektro gitar'),    kind: 'floor', level: 6,  w: 24, h: 48, anim: false },
    { id: 'radyo',       name: tr('Retro radyo'),      kind: 'shelf', level: 6,  w: 40, h: 28, anim: true },
    { id: 'kar-kuresi',  name: tr('Kar küresi'),       kind: 'shelf', level: 7,  w: 32, h: 40, anim: true },
    { id: 'isik-zinciri', name: tr('Işık zinciri'),    kind: 'wall',  level: 8,  w: 64, h: 16, anim: true },
    { id: 'kilic',       name: tr('Kılıç ve kalkan'),  kind: 'wall',  level: 10, w: 40, h: 48, anim: false },
    { id: 'lav-lambasi', name: tr('Lav lambası'),      kind: 'shelf', level: 11, w: 28, h: 44, anim: true },
    { id: 'yay',         name: tr('Yay ve ok'),        kind: 'wall',  level: 12, w: 36, h: 48, anim: false },
    { id: 'dunya',       name: tr('Dünya küresi'),     kind: 'shelf', level: 13, w: 32, h: 36, anim: true },
    { id: 'neon',        name: tr('Neon tabela'),      kind: 'wall',  level: 14, w: 48, h: 20, anim: true },
    { id: 'blaster',     name: tr('Lazer tabanca'),    kind: 'shelf', level: 15, w: 32, h: 20, anim: true },
    { id: 'disko-topu',  name: tr('Disko topu'),       kind: 'wall',  level: 17, w: 32, h: 40, anim: true },
    { id: 'teleskop',    name: tr('Teleskop'),         kind: 'floor', level: 20, w: 32, h: 48, anim: false },
    { id: 'kristal',     name: tr('Kristal'),          kind: 'shelf', level: 24, w: 28, h: 36, anim: true },
    { id: 'kum-saati',   name: tr('Kum saati'),        kind: 'shelf', level: 27, w: 28, h: 40, anim: true },
    { id: 'col-bayragi', name: tr('Çöl bayrağı'),      kind: 'wall',  level: 28, w: 36, h: 48, anim: true },
    { id: 'isin-kilici', name: tr('Işın kılıcı'),      kind: 'floor', level: 29, w: 12, h: 44, anim: true },
    { id: 'robot-yardimci', name: tr('Robot yardımcı'), kind: 'floor', level: 30, w: 32, h: 40, anim: true },
  ]);
  const TV_UNLOCK_LEVEL = 3;

  // ---- TV kanalları (level = açılış seviyesi) ----
  const TV_CHANNELS = Object.freeze([
    { id: 'araba',    name: tr('Gün batımı yolu'),   level: 3 },
    { id: 'yagmur',   name: tr('Yağmurlu pencere'),  level: 7 },
    { id: 'uzay',     name: tr('Uzay yolculuğu'),    level: 10 },
    { id: 'akvaryum', name: tr('Akvaryum'),          level: 14 },
    { id: 'test',     name: tr('Test deseni'),       level: 18 },
    { id: 'sehir',    name: tr('Gece şehri'),        level: 22 },
    { id: 'ates',     name: tr('Şömine'),            level: 26 },
  ]);

  // ---- Çiçek türleri ----
  // habit: 'sik' (çürüme 24 sa) | 'orta' (48 sa) | 'seyrek' (72 sa). rot: çürüme animasyon stili.
  const HABITS = Object.freeze({
    sik:    { id: 'sik',    rotHours: 24, label: tr('Sık kullananlar için'), desc: tr('Sık sulama ister: sulanmazsa 24 saatte çürür') },
    orta:   { id: 'orta',   rotHours: 48, label: tr('Düzenli kullananlar için'), desc: tr('Günde bir iki kez bakmak yeter: 48 saatte çürür') },
    seyrek: { id: 'seyrek', rotHours: 72, label: tr('Az kullananlar için'), desc: tr('2-3 günde bir sulama yeter: 72 saatte çürür') },
  });
  const SPECIES = Object.freeze([
    { id: 'ayciceegi', name: tr('Ayçiçeği'),      habit: 'sik',    level: 1,  rot: 'sarkma',  pal: { a: '#f2c230', b: '#8a5a1c', c: '#4c9a3a' } },
    { id: 'papatya',   name: tr('Papatya'),       habit: 'orta',   level: 1,  rot: 'yaprak',  pal: { a: '#f7f7f0', b: '#f2c230', c: '#4c9a3a' } },
    { id: 'kaktus',    name: tr('Çiçekli kaktüs'), habit: 'seyrek', level: 1,  rot: 'buruş',   pal: { a: '#ff7aa8', b: '#3f8f4a', c: '#2c6a38' } },
    { id: 'lale',      name: tr('Lale'),          habit: 'orta',   level: 4,  rot: 'yaprak',  pal: { a: '#e8404f', b: '#ff9aa6', c: '#3f9a46' } },
    { id: 'gelincik',  name: tr('Gelincik'),      habit: 'sik',    level: 6,  rot: 'yaprak',  pal: { a: '#e8301f', b: '#201418', c: '#4c8a3a' } },
    { id: 'lotus',     name: 'Lotus',         habit: 'seyrek', level: 8,  rot: 'erime',   pal: { a: '#ffb3d1', b: '#ff7aa8', c: '#3f9a7a' } },
    { id: 'nergis',    name: tr('Nergis'),        habit: 'orta',   level: 9,  rot: 'sarkma',  pal: { a: '#ffe36a', b: '#ff9f1c', c: '#4c9a3a' } },
    { id: 'gul',       name: tr('Gül'),           habit: 'sik',    level: 12, rot: 'yaprak',  pal: { a: '#d6204a', b: '#8c1030', c: '#3f8a3a' } },
    { id: 'orkide',    name: tr('Orkide'),        habit: 'seyrek', level: 16, rot: 'erime',   pal: { a: '#c77dff', b: '#f2e6ff', c: '#3f9a6a' } },
    { id: 'kasimpati', name: tr('Kasımpatı'),     habit: 'sik',    level: 22, rot: 'buruş',   pal: { a: '#ff9f1c', b: '#ffd27a', c: '#4c8a3a' } },
    { id: 'gececicegi', name: tr('Gece çiçeği'),  habit: 'seyrek', level: 24, rot: 'erime',   pal: { a: '#8fd0ff', b: '#e8f4ff', c: '#3f7a9a' } },
    { id: 'kozmik',    name: tr('Kozmik çiçek'),  habit: 'orta',   level: 26, rot: 'buruş',   pal: { a: '#7aa2ff', b: '#c77dff', c: '#2c6a8a' } },
  ]);
  const STAGE_NAMES = Object.freeze(['tohum', 'filiz', 'tomurcuk', tr('çiçek')]);
  const DECAY_NAMES = Object.freeze([tr('canlı'), 'solgun', 'kuru', tr('çürük')]);

  const byId = (list) => { const m = {}; for (const x of list) m[x.id] = x; return Object.freeze(m); };
  const PROP_BY_ID = byId(PROPS);
  const SLOT_BY_ID = byId(SLOTS);
  const SPECIES_BY_ID = byId(SPECIES);
  const CHANNEL_BY_ID = byId(TV_CHANNELS);

  const api = {
    RULES, SCENE, SLOTS, TV_POS, VASES, AVATAR_POS, PROPS, TV_UNLOCK_LEVEL, TV_CHANNELS, HABITS, SPECIES,
    STAGE_NAMES, DECAY_NAMES, PROP_BY_ID, SLOT_BY_ID, SPECIES_BY_ID, CHANNEL_BY_ID,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCVitrinData = api;
})(typeof window !== 'undefined' ? window : globalThis);
