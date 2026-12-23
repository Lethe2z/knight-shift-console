'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/shared/flower-utils');
const D = require('../src/shared/showroom-data');

const H = 3600 * 1000;
const T0 = Date.UTC(2026, 0, 5, 3, 0, 0); // pencere izgarasi: epoch/5sa
const R = D.RULES;

// Sahte saat: wall ve mono elle surulur
function fakeClock(persisted) {
  const c = { wall: T0, mono: 1000 };
  const clock = F.createClock({ wall: () => c.wall, mono: () => c.mono, persisted });
  return { c, clock, adv(ms) { c.wall += ms; c.mono += ms; return clock.now(); } };
}

test('katalog: tur ve prop kimlikleri benzersiz, tur sinifi gecerli, rot suresi 24/48/72', () => {
  const ids = D.SPECIES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of D.SPECIES) assert.ok(D.HABITS[s.habit], s.id);
  assert.deepEqual(Object.values(D.HABITS).map((h) => h.rotHours).sort((a, b) => a - b), [24, 48, 72]);
  assert.equal(D.PROPS.length, new Set(D.PROPS.map((p) => p.id)).size);
  // Her aliskanlik sinifinda seviye 1'de en az bir tur var
  for (const h of Object.keys(D.HABITS)) assert.ok(D.SPECIES.some((s) => s.habit === h && s.level === 1), h);
});

test('saat: normal akis, geri alma dondurur, ileri sicrama sinirlanir, monoton', () => {
  const k = fakeClock();
  const t1 = k.adv(10 * 60 * 1000);
  assert.equal(t1, T0 + 10 * 60 * 1000);
  // Saat 3 gun geri alindi: etkin zaman geri gitmez, gercek gecen sure kadar ilerler
  k.c.wall -= 3 * 24 * H; k.c.mono += 60 * 1000;
  const t2 = k.clock.now();
  assert.equal(t2, t1 + 60 * 1000);
  // Saat 30 gun ileri sicradi (mono 1 dk): en cok mono + SLEEP_CAP
  k.c.wall += 30 * 24 * H; k.c.mono += 60 * 1000;
  const t3 = k.clock.now();
  assert.equal(t3, t2 + 60 * 1000 + R.SLEEP_CAP_MS);
  // Uyku/uyanma: 8 saat, mono ilerlemedi: kabul edilir
  k.c.wall += 8 * H;
  assert.equal(k.clock.now(), t3 + 8 * H);
  // Hic geriye gitmez
  let prev = k.clock.now();
  for (const d of [-5 * H, 2 * 60 * 1000, -1, 0, 400 * H]) { k.c.wall += d; k.c.mono += 1000; const n = k.clock.now(); assert.ok(n >= prev); prev = n; }
});

test('saat: acilista kapali kalma suresi sayilir ama sinirlidir; geri alinmis saat dondurulur', () => {
  const p = T0;
  const a = F.createClock({ wall: () => T0 + 5 * H, mono: () => 1, persisted: p });
  assert.equal(a.snapshot(), T0 + 5 * H);
  const b = F.createClock({ wall: () => T0 + 400 * 24 * H, mono: () => 1, persisted: p });
  assert.equal(b.snapshot(), T0 + R.MAX_OFFLINE_MS);
  const c = F.createClock({ wall: () => T0 - 2 * H, mono: () => 1, persisted: p });
  assert.equal(c.snapshot(), T0); // geri: dondur
  const d = F.createClock({ wall: () => T0 - 100 * 24 * H, mono: () => 1, persisted: p });
  assert.equal(d.snapshot(), T0 - 100 * 24 * H); // asiri gelecek kaydi: sifirla
  const e = F.createClock({ wall: () => 777, mono: () => 1, persisted: undefined });
  assert.equal(e.snapshot(), 777);
});

test('pencere: 5 saatlik izgara; sulama pencere basina bir kez', () => {
  assert.equal(F.windowIndex(0), 0);
  assert.equal(F.windowIndex(5 * H - 1), 0);
  assert.equal(F.windowIndex(5 * H), 1);
  let g = F.defaultGarden();
  let r = F.plant(g, 'p1', 'papatya', 1, T0);
  assert.ok(r.ok); g = r.garden;
  const w1 = F.water(g, 'p1', 1, T0 + 60 * 1000);
  assert.ok(w1.ok);
  const w2 = F.water(w1.garden, 'p1', 1, T0 + 120 * 1000);
  assert.equal(w2.ok, false);
  assert.equal(w2.reason, 'already');
  assert.equal(w2.retryAt, F.nextWindowAt(T0 + 120 * 1000));
  // Sonraki pencerede tekrar
  const w3 = F.water(w1.garden, 'p1', 1, w2.retryAt + 1);
  assert.ok(w3.ok);
});

test('buyume: 3 sulamada cicek acar (tohum->filiz->tomurcuk->cicek), her biri WATER_XP', () => {
  let g = F.plant(F.defaultGarden(), 'p1', 'ayciceegi', 1, T0).garden;
  const stages = [];
  let t = T0;
  for (let i = 0; i < 3; i++) {
    t += 5 * H + 1;
    const r = F.water(g, 'p1', 1, t);
    assert.ok(r.ok); assert.equal(r.xp, R.WATER_XP); assert.equal(r.grew, true);
    stages.push(r.stage); g = r.garden;
  }
  assert.deepEqual(stages, [1, 2, 3]);
});

function bloomed(species) {
  let g = F.plant(F.defaultGarden(), 'p1', species, 30, T0).garden;
  let t = T0;
  for (let i = 0; i < 3; i++) { t += 5 * H + 1; g = F.water(g, 'p1', 30, t).garden; }
  return { g, t };
}

test('kombo XP: tam buyumede katlanir (1,1,1,2,2,2,4,4,4,8), tavan 8', () => {
  let { g, t } = bloomed('kaktus');
  const xps = [];
  for (let i = 0; i < 14; i++) {
    t += 5 * H + 1;
    const r = F.water(g, 'p1', 30, t);
    assert.ok(r.ok, 'sulama ' + i);
    xps.push(r.xp / R.COMBO_BASE_XP); g = r.garden;
  }
  assert.deepEqual(xps, [1, 1, 1, 2, 2, 2, 4, 4, 4, 8, 8, 8, 8, 8]);
  assert.equal(Math.max(...xps), R.COMBO_MULT_CAP);
});

test('kombo: zamaninda sulama surer; kuru evrede sulama kombo ve carpani sifirlar; curuk olur', () => {
  let { g, t } = bloomed('papatya'); // 48 saat tur: kuru 0.7*48=33.6sa
  assert.equal(g.pots[0].combo, 3);
  // 20 saat sonra (solgun, 0.41) sulama: kombo surer
  t += 20 * H;
  let r = F.water(g, 'p1', 30, t); assert.ok(r.ok); assert.equal(r.combo, 4); g = r.garden;
  // 40 saat sonra (kuru: 0.83): canlanir ama kombo 1'e doner
  t += 40 * H;
  const view = F.potView(g.pots[0], t);
  assert.equal(view.decay, 2);
  r = F.water(g, 'p1', 30, t); assert.ok(r.ok); assert.equal(r.combo, 1);
  assert.equal(r.xp, R.COMBO_BASE_XP); // carpan sifirlandi
  g = r.garden;
  // 49 saat: curuk -> sulama reddedilir, kalici olu
  t += 49 * H;
  r = F.water(g, 'p1', 30, t);
  assert.equal(r.ok, false); assert.equal(r.reason, 'dead');
  const g2 = F.refresh(g, t);
  assert.equal(g2.pots[0].dead, true);
  // Saat geri alinsa da olu kalir
  const v = F.potView(g2.pots[0], t - 200 * H);
  assert.equal(v.decay, 3);
});

test('curume suresi: hizli 24 sa, orta 48 sa, seyrek 72 sa; evre esikleri', () => {
  for (const [sp, hours] of [['ayciceegi', 24], ['papatya', 48], ['kaktus', 72]]) {
    const g = F.plant(F.defaultGarden(), 'p1', sp, 1, T0).garden;
    const p = g.pots[0];
    const at = (f) => F.potView(p, T0 + hours * H * f);
    assert.equal(at(0.1).decay, 0);
    assert.equal(at(0.5).decay, 1);
    assert.equal(at(0.8).decay, 2);
    assert.equal(at(1.0).decay, 3);
    assert.equal(F.rotMs(sp), hours * H);
  }
});

test('kesme: yalniz acmis ve canli; kombo etiketi; vitrin siniri; XP', () => {
  let { g, t } = bloomed('lale');
  for (let i = 0; i < 4; i++) { t += 5 * H + 1; g = F.water(g, 'p1', 30, t).garden; }
  assert.equal(g.pots[0].combo, 7);
  const early = F.plant(F.defaultGarden(), 'p1', 'lale', 30, T0).garden;
  assert.equal(F.cut(early, [], 'p1', T0).reason, 'not_ready');
  const r = F.cut(g, [], 'p1', t + 1000);
  assert.ok(r.ok); assert.equal(r.xp, R.CUT_XP);
  assert.equal(r.item.combo, 7);
  assert.equal(r.garden.pots[0].species, null);
  const lab = F.comboLabel(7);
  assert.equal(lab.windows, 7); assert.equal(lab.days, 1.5); assert.match(lab.text, /7 pencere/);
  // dolu vitrin
  const full = new Array(R.MAX_CUT).fill(0).map((_, i) => ({ id: 'c' + i, species: 'lale', combo: 1, cutAt: 1 }));
  assert.equal(F.cut(g, full, 'p1', t + 1000).reason, 'cut_full');
  // curumus cicek kesilemez
  assert.equal(F.cut(g, [], 'p1', t + 100 * H).reason, 'not_ready');
});

test('saksi ve tur kilitleri seviyeye gore; dolu/olu saksi; clearPot', () => {
  assert.equal(F.potsAllowed(1), 1); assert.equal(F.potsAllowed(7), 2); assert.equal(F.potsAllowed(15), 3);
  const g = F.defaultGarden();
  assert.equal(F.plant(g, 'p2', 'papatya', 1, T0).reason, 'pot_locked');
  assert.equal(F.plant(g, 'p1', 'gul', 5, T0).reason, 'species_locked');
  assert.equal(F.plant(g, 'p9', 'papatya', 5, T0).reason, 'bad_pot');
  assert.equal(F.plant(g, 'p1', 'bilinmeyen', 5, T0).reason, 'bad_species');
  const p = F.plant(g, 'p1', 'papatya', 1, T0).garden;
  assert.equal(F.plant(p, 'p1', 'lale', 9, T0).reason, 'occupied');
  assert.equal(F.clearPot(p, 'p1', T0).reason, 'alive');
  const dead = F.clearPot(p, 'p1', T0 + 100 * H);
  assert.ok(dead.ok); assert.equal(dead.garden.pots[0].species, null);
  assert.equal(F.speciesAvailable(1).length, 3);
});

test('girdi durumu degismez (saf); sanitize bozuk girdiyi duzeltir', () => {
  const g = F.plant(F.defaultGarden(), 'p1', 'papatya', 1, T0).garden;
  const snap = JSON.stringify(g);
  F.water(g, 'p1', 1, T0 + 1000); F.cut(g, [], 'p1', T0); F.refresh(g, T0 + 999 * H);
  assert.equal(JSON.stringify(g), snap);
  const s = F.sanitizeGarden({ pots: [{ species: 'papatya', stage: 99, lastWaterAt: 'x', combo: -5, dead: 'evet', seenRot: 99 }, null, { species: '<b>', stage: 2 }] });
  assert.equal(s.pots.length, 3);
  assert.equal(s.pots[0].stage, 3); assert.equal(s.pots[0].combo, 0); assert.equal(s.pots[0].dead, false); assert.equal(s.pots[0].seenRot, 1.2);
  assert.equal(s.pots[2].species, null);
  assert.deepEqual(F.sanitizeCut([{ species: 'gul', combo: 3, id: 'a' }, { species: 'x' }, 5]).map((c) => c.species), ['gul']);
  assert.equal(F.sanitizeGarden(null).pots.length, 3);
});

test('aliskanlik onerisi gunluk tokene gore', () => {
  assert.equal(F.suggestHabit(0), 'seyrek');
  assert.equal(F.suggestHabit(R.HABIT_NORMAL_TOKENS), 'orta');
  assert.equal(F.suggestHabit(R.HABIT_FREQUENT_TOKENS), 'sik');
  assert.equal(F.suggestHabit(NaN), 'seyrek');
});

test('uygulama kapaliyken curume: kaydedilen etkin zamandan sayilir (sahte saatle)', () => {
  const g = F.plant(F.defaultGarden(), 'p1', 'ayciceegi', 1, T0).garden;
  const k = F.createClock({ wall: () => T0 + 30 * H, mono: () => 5, persisted: T0 + 2 * H });
  const now = k.snapshot(); // 2sa + 28sa
  assert.equal(now, T0 + 30 * H);
  assert.equal(F.potView(F.refresh(g, now).pots[0], now).decay, 3); // 24 saatlik tur curumus
});
