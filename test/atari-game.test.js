'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../src/ui/atari/atari-game-utils');

// Test botu (ileri bakışlı): sabit hızda 0.1 sn adımlarla şerit uzayını tarar, kayma süresini hesaba katar.
// Yalnız snapshot okur; oyun durumunu değiştirmez. Her tick bir girdi döner (basılı tuşlar, kenar tek tick).
const BOT_STEP_S = 0.1;
const BOT_K = 36;
const BOT_SLIDE = 4;
function botOccupancy(snap) {
  const occ = [];
  for (let k = 0; k <= BOT_K + BOT_SLIDE; k++) {
    const row = [false, false, false, false];
    const dy = G.CAR_RATIO * snap.speed * BOT_STEP_S * k;
    for (const c of snap.cars) {
      const y = c.y + dy;
      if (y < G.PLAYER_Y + G.CAR_H + 6 && y + G.CAR_H > G.PLAYER_Y - 6) row[c.lane] = true;
    }
    occ.push(row);
  }
  return occ;
}
function bot(snap, last) {
  const occ = botOccupancy(snap);
  const reach = [[snap.lane]];
  const parent = [[]];
  for (let k = 1; k <= BOT_K; k++) {
    const cur = [];
    const par = {};
    for (const l of reach[k - 1]) {
      for (const d of [-1, 0, 1]) {
        const n = l + d;
        if (n < 0 || n > 3 || occ[k][n]) continue;
        if (d !== 0) {
          let bad = false;
          for (let j = k; j <= k + BOT_SLIDE; j++) if (occ[j][n]) bad = true;
          if (bad) continue;
        }
        if (!(n in par)) { par[n] = l; cur.push(n); }
      }
    }
    if (!cur.length) break;
    reach.push(cur);
    parent.push(par);
  }
  const last2 = reach.length - 1;
  const endL = reach[last2].slice().sort((a, b) => Math.abs(a - snap.lane) - Math.abs(b - snap.lane))[0];
  const path = [endL];
  for (let k = last2; k >= 1; k--) path.unshift(parent[k][path[0]]);
  const want = path.length > 1 ? path[1] : snap.lane;
  const out = { left: false, right: false };
  if (want < snap.lane && !last.left) out.left = true;
  if (want > snap.lane && !last.right) out.right = true;
  return out;
}

// Bir arabayı şu anki y’ye yerleştirir (y ekran üst kenarı). Ds, car.y = CAR_RATIO*(D - Ds) - CAR_H eşitliğinden.
function carAt(g, lane, y, extra) {
  const S = g.state;
  const Ds = S.D - (y + G.CAR_H) / G.CAR_RATIO;
  return Object.assign({ lane: lane, Ds: Ds, y: y, color: 0, seenRow: false, minGap: Infinity, judged: false }, extra || {});
}

test('a) hız: [V_MIN, V_MAX) içinde, zamanla monoton artar, üst sınırı aşmaz', () => {
  let prev = -Infinity;
  for (let t = 0; t <= 300; t += 0.5) {
    const v = G.speedAt(t);
    assert.ok(v >= G.V_MIN && v < G.V_MAX, `t=${t} hız aralık dışı: ${v}`);
    assert.ok(v >= prev, `t=${t} hız azaldı`);
    prev = v;
  }
  assert.ok(G.speedAt(300) > G.V_MAX - 1, 'uzun süre sonra üst sınıra yaklaşmalı');
  assert.equal(G.speedAt(-5), G.speedAt(0), 'negatif zaman başlangıç hızına kenetlenir');
});

test('b) geçilebilirlik: planlayıcı 200 tohum x 400 sırada her zaman boş şerit ve ardışık bağlantı bırakır', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const planner = G.createRowPlanner(G.mulberry32(seed));
    let prev = [0, 1, 2, 3];
    let blockedRows = 0;
    for (let i = 0; i < 400; i++) {
      const row = planner.next();
      assert.ok(row.free.length >= 1, `seed ${seed} sıra ${i}: boş şerit yok`);
      assert.ok(row.blocked.length <= 3, `seed ${seed} sıra ${i}: 3'ten fazla engel`);
      assert.equal(row.blocked.length + row.free.length, G.LANES, `seed ${seed} sıra ${i}: şerit sayısı tutmuyor`);
      for (const f of prev) {
        const ok = row.free.some((g2) => Math.abs(f - g2) <= 1);
        assert.ok(ok, `seed ${seed} sıra ${i}: boş şerit ${f} sonraki sırada bağlı değil`);
      }
      if (row.blocked.length) blockedRows++;
      prev = row.free;
    }
    assert.ok(blockedRows > 100, `seed ${seed}: çok az engelli sıra (${blockedRows})`);
  }
});

test('c) isPassable: boş küme ve kopuk bağlantı reddedilir', () => {
  assert.equal(G.isPassable([0, 1, 2, 3], []), false);
  assert.equal(G.isPassable([0], [3]), false);
  assert.equal(G.isPassable([0], [1]), true);
  assert.equal(G.isPassable([0, 3], [1]), false, '3 şeridi 1 ile bağlı değil (uzaklık 2)');
});

test('d) aynı tohum + aynı girdi = birebir aynı durum (deterministik)', () => {
  const run = () => {
    const g = G.createGame({ seed: 99 });
    const snaps = [];
    for (let i = 0; i < 1500; i++) {
      const inp = { left: i % 97 === 0, right: i % 131 === 0 };
      g.step(inp, 1000 / 60);
      if (i % 50 === 0) snaps.push(JSON.stringify(g.snapshot()));
      if (g.state.over) break;
    }
    return { snaps: snaps, over: g.state.over, score: g.state.score, ticks: g.state.ticks };
  };
  const a = run();
  const b = run();
  assert.deepEqual(a, b);
  const other = G.createGame({ seed: 100 });
  for (let i = 0; i < 300; i++) other.step({ left: false, right: false }, 1000 / 60);
  const same = G.createGame({ seed: 99 });
  for (let i = 0; i < 300; i++) same.step({ left: false, right: false }, 1000 / 60);
  assert.notDeepEqual(other.snapshot().cars, same.snapshot().cars, 'farklı tohum aynı trafik üretmemeli');
});

test('e) dtMs = 0 (duraklatma) ilerleme yapmaz; dtMs üst sınırla kırpılır', () => {
  const g = G.createGame({ seed: 5 });
  g.step({ left: false, right: false }, 0);
  g.step({ left: false, right: false }, NaN);
  assert.equal(g.state.ticks, 0);
  assert.equal(g.state.t, 0);
  g.step({ left: false, right: false }, 10000);
  assert.ok(g.state.ticks <= 16, `tek çağrıda çok fazla adım: ${g.state.ticks}`);
  assert.ok(g.state.ticks >= 14, 'kırpılmış dt yine de ilerletmeli');
});

test('f) serit kayması: sağa basış hedef şeridi değiştirir, konum yumuşakça kayar', () => {
  const g = G.createGame({ seed: 3 });
  const start = g.state.x;
  g.step({ left: false, right: true }, 1000 / 60);
  assert.equal(g.state.lane, 2, 'bir basış bir şerit');
  g.step({ left: false, right: true }, 1000 / 60);
  assert.equal(g.state.lane, 2, 'basılı tutmak ikinci şerit değiştirmez (kenar)');
  g.step({ left: false, right: false }, 1000 / 60);
  g.step({ left: false, right: true }, 1000 / 60);
  assert.equal(g.state.lane, 3, 'yeni basış yeni şerit');
  const mid = g.state.x;
  assert.ok(mid > start && mid < G.laneCenter(3), 'konum ara değerde');
  for (let i = 0; i < 60; i++) g.step({ left: false, right: false }, 1000 / 60);
  assert.ok(Math.abs(g.state.x - G.laneCenter(3)) < 0.5, 'bir saniyede hedefe oturur');
  for (let i = 0; i < 10; i++) g.step({ left: true, right: false }, 1000 / 60);
  assert.equal(g.state.lane, 2, 'sol basış geri alır');
});

test('g) çarpışma: aynı şeritte araba oyuncunun üstüne gelirse oyun biter', () => {
  const g = G.createGame({ seed: 11 });
  const S = g.state;
  S.cars.push(carAt(g, S.lane, G.PLAYER_Y - 5));
  g.step({ left: false, right: false }, 1000 / 60);
  assert.equal(g.state.over, true, 'çarpışmada oyun bitmeli');
  assert.ok(g.state.durSec > 0 && g.state.durSec < 0.1, 'süre bir tick kadar');
  assert.ok(g.state.score <= G.scoreCap(g.state.t), 'bitişte skor sınırı geçerli');
  const before = JSON.stringify(g.state);
  g.step({ left: true, right: false }, 1000 / 60);
  assert.equal(JSON.stringify(g.state), before, 'bitince adım ilerlemez');
  g.restart(12);
  assert.equal(g.state.over, false, 'restart yeni oyun başlatır');
});

test('h) yakın geçiş ve kombo: dar boşlukla geçilen arabalar puan verir, kombo üst sınırlı, pencere dışında sıfırlanır', () => {
  const g = G.createGame({ seed: 21 });
  const S = g.state;
  // Beş araba aynı anda "geçti" ve dar boşluk (3 px < NEAR_GAP) kaydetti; hiçbiri çarpmadı.
  for (let i = 0; i < 5; i++) {
    S.cars.push(carAt(g, (i % 3), G.PLAYER_Y + G.CAR_H + 5, { seenRow: true, minGap: 3, judged: false }));
  }
  g.step({ left: false, right: false }, 1000 / 60);
  assert.equal(g.state.over, false);
  assert.equal(g.state.nearCount, 5);
  assert.equal(g.state.bonus, 10 + 20 + 30 + 40 + 40, 'kombo 1,2,3,4,4 ile çarpar (üst sınır 4)');
  assert.equal(g.state.combo, 5, 'kombo sayacı ham değer tutar, çarpan sınırlıdır');

  // Pencere (COMBO_WINDOW) dışında yeni yakın geçiş kombo başlatır.
  for (let i = 0; i < 180 * 3; i++) g.step({ left: false, right: false }, 1000 / 60);
  S.cars.push(carAt(g, 0, G.PLAYER_Y + G.CAR_H + 5, { seenRow: true, minGap: 2, judged: false }));
  const beforeBonus = g.state.bonus;
  g.step({ left: false, right: false }, 1000 / 60);
  assert.equal(g.state.combo, 1, 'pencere dışında kombo sıfırlanır');
  assert.equal(g.state.bonus - beforeBonus, G.NEAR_BONUS, 'yeni kombo 1. kademede (+10)');
});

test('i) yakın geçiş yalnız dar boşlukta: geniş boşluk ve çarpan yok', () => {
  const g = G.createGame({ seed: 22 });
  const S = g.state;
  S.cars.push(carAt(g, 2, G.PLAYER_Y + G.CAR_H + 5, { seenRow: true, minGap: 14, judged: false }));
  g.step({ left: false, right: false }, 1000 / 60);
  assert.equal(g.state.nearCount, 0);
  assert.equal(g.state.bonus, 0);
});

test('j) skor sınırı: her karede score <= floor(60*t + 600) ve skor asla azalmaz', () => {
  const g = G.createGame({ seed: 2 });
  let last = { left: false, right: false };
  let prevScore = 0;
  let ticks = 0;
  while (!g.state.over && ticks < 18000) {
    const inp = bot(g.snapshot(), last);
    last = inp;
    g.step(inp, 1000 / 60);
    ticks++;
    const s = g.state;
    assert.ok(s.score <= G.scoreCap(s.t), `t=${s.t.toFixed(2)} skor sınırı aştı: ${s.score}`);
    assert.ok(s.score >= prevScore, 'skor azaldı');
    prevScore = s.score;
  }
  assert.ok(ticks >= 17990, `300 sn simülasyon beklenen süreye ulaşmadı (${ticks} adım, oyun bitti: ${g.state.over})`);
  const dur = Math.ceil(g.state.over ? g.state.durSec : g.state.t);
  assert.ok(g.state.score <= dur * G.MAX_SCORE_PER_SEC + G.SCORE_BASE, 'sunucu formülü: skor <= dur*60+600');
});

test('k) en iyi oynayan bot 300 sn: birkaç tohumda skor sunucu sınırının altında, süre uzun', () => {
  let longest = 0;
  for (const seed of [2, 4, 6]) {
    const g = G.createGame({ seed: seed });
    let last = { left: false, right: false };
    let n = 0;
    while (!g.state.over && n < 18000) {
      last = bot(g.snapshot(), last);
      g.step(last, 1000 / 60);
      n++;
    }
    const s = g.state;
    const dur = Math.ceil(s.over ? s.durSec : s.t);
    assert.ok(s.score <= dur * G.MAX_SCORE_PER_SEC + G.SCORE_BASE, `seed ${seed}: skor ${s.score} > ${dur}*60+600`);
    assert.ok(s.score >= 0);
    longest = Math.max(longest, s.t);
  }
  assert.ok(longest >= 299, `hiçbir bot 300 sn ayakta kalamadı (en uzun ${longest.toFixed(1)} sn)`);
});

test('l) snapshot şekli: geometri, şeritler, trafik alanları; skor sınır formülü dışa aktarılan sabitlerle uyumlu', () => {
  const g = G.createGame({ seed: 8 });
  for (let i = 0; i < 400; i++) g.step({ left: false, right: false }, 1000 / 60);
  const snap = g.snapshot();
  assert.equal(snap.geom.LANES, 4);
  assert.equal(snap.geom.PLAYER_Y, G.PLAYER_Y);
  assert.ok(typeof snap.x === 'number' && snap.x > 0);
  for (const c of snap.cars) {
    assert.ok(c.lane >= 0 && c.lane < 4);
    assert.ok(Number.isFinite(c.y));
    assert.ok(c.color >= 0 && c.color < G.COLOR_COUNT);
  }
  assert.equal(G.scoreCap(0), G.SCORE_BASE);
  assert.equal(G.scoreCap(10), 10 * G.MAX_SCORE_PER_SEC + G.SCORE_BASE);
});

test('m) tema: aynı tohum aynı tema; farklı tohumlarda iki tema da çıkar; snapshot taşır', () => {
  assert.equal(G.themeOf(77), G.themeOf(77), 'aynı tohum aynı tema');
  const seen = { night: 0, sunset: 0 };
  for (let s = 1; s <= 200; s++) seen[G.themeOf(s)]++;
  assert.ok(seen.night > 0 && seen.sunset > 0, `iki tema da çıkmalı: ${JSON.stringify(seen)}`);
  const g = G.createGame({ seed: 31337 });
  assert.equal(g.snapshot().theme, G.themeOf(31337));
});
