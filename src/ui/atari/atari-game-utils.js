'use strict';
// Atari oyunu çekirdeği (SAF, deterministik): gece otoyolu, 4 şerit, trafik, hız, skor.
// Sabit adım 1/60 sn; tohumlu rng (mulberry32). Aynı tohum + aynı girdi = aynı sonuç.
// Girdi: { left, right } basılı tuşlar. Sol/sağ KENAR algılanır: her basış bir şerit.
// Hız kayması yalnız saf formülle belirlenir; çizim (atari-art.js) bu durumu okur.
// Oyun yolu (road distance D) trafik sırası arasında her zaman geçilebilir bir yol bırakır:
//   her sıra en az bir boş şerit bırakır ve her boş şerit bir sonraki sırada bir boş şeride
//   (aynı ya da ±1 şerit) bağlıdır. Böylece yolun hangi noktasında olunursa olsun ilerlemek mümkündür.
// Skor sınırı: state.score <= floor(MAX_SCORE_PER_SEC * t + SCORE_BASE) her karede zorlanır.
// Koordinatlar mantıksal piksel (160x120). Node’da module.exports; tarayıcıda window.DCAtariGame.
(function (g) {
  'use strict';

  const LOGICAL_W = 160;
  const LOGICAL_H = 120;
  const LANES = 4;
  const ROAD_X0 = 20;
  const LANE_W = 30;
  const ROAD_W = LANES * LANE_W; // 120
  const CAR_W = 14;
  const CAR_H = 22;
  const PLAYER_Y = 92;            // oyuncu arabasının üst kenarı (ekranın alt kısmı)
  const TICK_MS = 1000 / 60;      // sabit adım (ms)
  const TICK_S = 1 / 60;          // sabit adım (sn)
  const MAX_STEP_MS = 250;        // bir çağrıda en fazla bu kadar ilerler (sekme takılması)
  const V_MIN = 60;               // px/sn: başlangıç yol hızı
  const V_MAX = 150;              // px/sn: üst sınır (hız asla bunu aşmaz)
  const V_TAU = 45;               // sn: hızlanma eğrisinin zaman sabiti
  const CAR_RATIO = 0.5;          // trafik ekranda yolun bu oranında iner
  const ROW_GAP_D = 90;           // iki trafik sırası arası yol mesafesi (px, yol uzayı)
  const ROW_EXTRA_D = 120;        // ek rastgele aralık (0..ROW_EXTRA_D)
  const START_D = 200;            // ilk sıra bu yol mesafesinde
  const SLIDE_K = 8;              // şerit kayma yumuşatma hızı (1/sn)
  const NEAR_GAP = 6;             // px: kenar boşluğu bu değerin altındaysa yakın geçiş
  const NEAR_BONUS = 10;          // yakın geçiş puanı (kombo ile çarpılır)
  const COMBO_MAX = 4;            // kombo çarpanı üst sınırı
  const COMBO_WINDOW = 2.5;       // sn: bu süre içinde art arda yakın geçiş kombo sayar
  const DIST_PER_PT = 10;         // 10 px yol = 1 puan
  const MAX_SCORE_PER_SEC = 60;   // skor azami oranı (puan/sn)
  const SCORE_BASE = 600;         // skor taban payı
  const COLOR_COUNT = 6;          // trafik gövde renk indeksi 0..5

  function laneCenter(i) {
    const k = Math.max(0, Math.min(LANES - 1, i | 0));
    return ROAD_X0 + LANE_W * k + LANE_W / 2;
  }

  // Hız: hızlanır, yumuşak eğri, [V_MIN, V_MAX) aralığında, t’de monoton artan.
  function speedAt(t) {
    const x = Math.max(0, Number(t) || 0);
    return V_MIN + (V_MAX - V_MIN) * (1 - Math.exp(-x / V_TAU));
  }

  function scoreCap(t) {
    return Math.floor(MAX_SCORE_PER_SEC * Math.max(0, Number(t) || 0) + SCORE_BASE);
  }

  function mulberry32(seed) {
    let a = (Number(seed) >>> 0) || 0x9e3779b9;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Geçilebilirlik: önceki boş şeritlerin her biri, sonraki boş şeritlerden birine en fazla 1 şerit uzaklıktadır.
  function isPassable(prevFree, free) {
    if (!free.length) return false;
    return prevFree.every(function (f) {
      return free.some(function (g) { return Math.abs(f - g) <= 1; });
    });
  }

  // Trafik sırası planlayıcısı (tohumlu rng ile). Her sıra { blocked, free } döner.
  function createRowPlanner(rng) {
    let prevFree = [0, 1, 2, 3];
    function shuffled() {
      const a = [0, 1, 2, 3];
      for (let i = 3; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
      }
      return a;
    }
    return {
      next() {
        let pick = null;
        for (let attempt = 0; attempt < 30 && !pick; attempt++) {
          const r = rng();
          const k = r < 0.2 ? 0 : r < 0.55 ? 1 : r < 0.85 ? 2 : 3; // en çok 3 engelli: her zaman en az 1 boş şerit
          const lanes = shuffled();
          const blocked = lanes.slice(0, k).sort(function (a, b) { return a - b; });
          const free = [0, 1, 2, 3].filter(function (i) { return blocked.indexOf(i) < 0; });
          if (isPassable(prevFree, free)) pick = { blocked: blocked, free: free };
        }
        if (!pick) pick = { blocked: [], free: [0, 1, 2, 3] }; // hepsi boş: her zaman geçilebilir
        prevFree = pick.free;
        return pick;
      },
      get prevFree() { return prevFree.slice(); },
    };
  }

  function toSeed(seed) {
    const n = Number(seed);
    return Number.isFinite(n) ? (n >>> 0) : 1;
  }

  // Tema (yalnız görünüm): tohumdan türetilir, rng akışını TÜKETMEZ; aynı tohum aynı tema.
  function themeOf(seed) {
    let x = toSeed(seed);
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
    x ^= x >>> 16;
    return (x & 1) ? 'night' : 'sunset';
  }

  function createGame(opts) {
    const o = opts || {};
    let S = null;
    let rng = null;
    let planner = null;
    let acc = 0;

    function init(seed) {
      const sd = toSeed(seed);
      rng = mulberry32(sd);
      planner = createRowPlanner(rng);
      acc = 0;
      S = {
        seed: sd,
        theme: themeOf(sd),
        ticks: 0,
        t: 0,
        over: false,
        durSec: 0,
        lane: 1,                 // hedef şerit
        x: laneCenter(1),        // kayan gerçek konum (çarpışma bunu kullanır)
        prevLeft: false,
        prevRight: false,
        D: 0,                    // yol mesafesi (px)
        dist: 0,                 // mesafe puanı kaynağı (px)
        v: speedAt(0),
        nextRowD: START_D,
        cars: [],
        bonus: 0,
        combo: 0,
        lastNearT: null,
        nearCount: 0,
        raw: 0,
        score: 0,
      };
    }

    function spawnRow() {
      const row = planner.next();
      for (const ln of row.blocked) {
        S.cars.push({
          lane: ln,
          Ds: S.nextRowD,
          y: -CAR_H,
          color: Math.floor(rng() * COLOR_COUNT),
          seenRow: false,
          minGap: Infinity,
          judged: false,
        });
      }
      S.nextRowD += ROW_GAP_D + Math.floor(rng() * ROW_EXTRA_D);
    }

    function addNear() {
      if (S.lastNearT !== null && S.t - S.lastNearT <= COMBO_WINDOW + 1e-9) S.combo = Math.min(S.combo + 1, 99);
      else S.combo = 1;
      S.lastNearT = S.t;
      S.bonus += NEAR_BONUS * Math.min(S.combo, COMBO_MAX);
      S.nearCount += 1;
    }

    function tick(inp) {
      const v = speedAt(S.ticks * TICK_S);
      S.v = v;
      if (inp.left && !S.prevLeft) S.lane = Math.max(0, S.lane - 1);
      if (inp.right && !S.prevRight) S.lane = Math.min(LANES - 1, S.lane + 1);
      S.prevLeft = inp.left;
      S.prevRight = inp.right;
      S.x += (laneCenter(S.lane) - S.x) * (1 - Math.exp(-SLIDE_K * TICK_S));

      const adv = v * TICK_S;
      S.D += adv;
      S.dist += adv;
      while (S.D >= S.nextRowD) spawnRow();

      S.ticks += 1;
      S.t = S.ticks * TICK_S;

      const px = S.x - CAR_W / 2;
      let hit = false;
      for (const c of S.cars) {
        c.y = CAR_RATIO * (S.D - c.Ds) - CAR_H;
        const cx = laneCenter(c.lane) - CAR_W / 2;
        const vert = c.y < PLAYER_Y + CAR_H && c.y + CAR_H > PLAYER_Y;
        if (vert) {
          c.seenRow = true;
          const gap = Math.max(cx - (px + CAR_W), px - (cx + CAR_W));
          if (gap < 0) hit = true;
          if (gap < c.minGap) c.minGap = gap;
        } else if (c.seenRow && !c.judged) {
          // Araba oyuncunun yanından tamamen geçti: en yakın kenar boşluğu dar ve çarpmadıysa yakın geçiş.
          c.judged = true;
          if (c.minGap >= 0 && c.minGap <= NEAR_GAP) addNear();
        }
      }
      S.cars = S.cars.filter(function (c) { return c.y < LOGICAL_H + 2; });

      S.raw = Math.floor(S.dist / DIST_PER_PT) + S.bonus;
      S.score = Math.min(S.raw, scoreCap(S.t));
      if (hit) {
        S.over = true;
        S.durSec = S.t;
      }
    }

    function step(input, dtMs) {
      if (!S || S.over) return S;
      let ms = Number(dtMs);
      if (!(ms > 0)) return S; // 0 ya da geçersiz: ilerleme yok (duraklatma)
      if (ms > MAX_STEP_MS) ms = MAX_STEP_MS;
      acc += ms;
      const inp = { left: !!(input && input.left), right: !!(input && input.right) };
      while (acc + 1e-6 >= TICK_MS && !S.over) {
        acc -= TICK_MS;
        tick(inp);
      }
      if (S.over) acc = 0;
      return S;
    }

    function snapshot() {
      return {
        geom: {
          W: LOGICAL_W, H: LOGICAL_H, LANES: LANES, ROAD_X0: ROAD_X0, LANE_W: LANE_W,
          CAR_W: CAR_W, CAR_H: CAR_H, PLAYER_Y: PLAYER_Y,
        },
        t: S.t,
        over: S.over,
        theme: S.theme,
        score: S.score,
        durSec: S.durSec,
        lane: S.lane,
        x: S.x,
        speed: S.v,
        roadOffset: S.D,
        combo: S.combo,
        near: S.nearCount,
        cars: S.cars.map(function (c) { return { lane: c.lane, y: c.y, color: c.color }; }),
      };
    }

    init(o.seed);
    return {
      get state() { return S; },
      step: step,
      restart: function (seed) { init(seed === undefined ? S.seed : seed); return S; },
      snapshot: snapshot,
    };
  }

  const api = {
    createGame: createGame,
    createRowPlanner: createRowPlanner,
    isPassable: isPassable,
    speedAt: speedAt,
    scoreCap: scoreCap,
    laneCenter: laneCenter,
    mulberry32: mulberry32,
    themeOf: themeOf,
    LOGICAL_W: LOGICAL_W,
    LOGICAL_H: LOGICAL_H,
    LANES: LANES,
    ROAD_X0: ROAD_X0,
    LANE_W: LANE_W,
    ROAD_W: ROAD_W,
    CAR_W: CAR_W,
    CAR_H: CAR_H,
    PLAYER_Y: PLAYER_Y,
    TICK_MS: TICK_MS,
    TICK_S: TICK_S,
    V_MIN: V_MIN,
    V_MAX: V_MAX,
    CAR_RATIO: CAR_RATIO,
    ROW_GAP_D: ROW_GAP_D,
    NEAR_GAP: NEAR_GAP,
    NEAR_BONUS: NEAR_BONUS,
    COMBO_MAX: COMBO_MAX,
    COMBO_WINDOW: COMBO_WINDOW,
    DIST_PER_PT: DIST_PER_PT,
    MAX_SCORE_PER_SEC: MAX_SCORE_PER_SEC,
    SCORE_BASE: SCORE_BASE,
    COLOR_COUNT: COLOR_COUNT,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (g) g.DCAtariGame = api;
})(typeof window !== 'undefined' ? window : null);
