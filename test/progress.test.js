'use strict';
// Çalıştır: node --test test/progress.test.js  (worktree kökünden)
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/shared/progress-utils');

const clone = (o) => JSON.parse(JSON.stringify(o));

test('xpForLevel: L=1 -> 0, formül ve artan eğri', () => {
  assert.equal(P.xpForLevel(1), 0);
  assert.equal(P.xpForLevel(2), 45);
  assert.equal(P.xpForLevel(3), Math.round(45 * 2 ** 1.7));
  assert.equal(P.xpForLevel(30), Math.round(45 * 29 ** 1.7));
  for (let L = 2; L <= 30; L++) assert.ok(P.xpForLevel(L) > P.xpForLevel(L - 1));
});

test('levelInfo: seviye, taban, sonraki, ilerleme yüzdesi', () => {
  const i0 = P.levelInfo(0);
  assert.equal(i0.level, 1);
  assert.equal(i0.floorXp, 0);
  assert.equal(i0.nextXp, 45);
  assert.equal(i0.pct, 0);
  const i = P.levelInfo(45);
  assert.equal(i.level, 2);
  assert.equal(i.into, 0);
  assert.equal(i.need, P.xpForLevel(3) - 45);
  const mid = P.levelInfo(44);
  assert.equal(mid.level, 1);
  assert.ok(mid.pct > 0.9 && mid.pct < 1);
});

test('levelInfo: MAX seviyede nextXp/need null, pct 1; negatif/NaN xp güvenli', () => {
  const max = P.levelInfo(1e9);
  assert.equal(max.level, 30);
  assert.equal(max.nextXp, null);
  assert.equal(max.need, null);
  assert.equal(max.pct, 1);
  assert.equal(P.levelInfo(-50).level, 1);
  assert.equal(P.levelInfo(NaN).level, 1);
});

test('defaultState: beklenen şekil ve değerler', () => {
  const d = P.defaultState();
  assert.equal(d.v, 1);
  assert.equal(d.xp, 0);
  assert.equal(d.level, 1);
  assert.deepEqual(d.satiety, { knight: 70, chicken: 70 });
  assert.equal(d.food, 3);
  assert.deepEqual(d.skin, { knight: 'klasik', chicken: 'klasik' });
  assert.deepEqual(d.unlocked, { themes: [], knightSkins: ['klasik'], chickenSkins: ['klasik'] });
  assert.deepEqual(d.carry, { minutes: 0, tokens: 0 });
});

test('addActiveMinutes: dakika başına 1 XP * çarpan; kesir carry\'de birikir', () => {
  let s = P.defaultState(); // tokluk 70 -> çarpan 1.25
  s = P.addActiveMinutes(s, 1);
  assert.equal(s.xp, 1);
  assert.equal(s.minutesTotal, 1);
  s = P.addActiveMinutes(s, 3); // toplam 1 + 3.75 = 4.75 + carry'den
  assert.equal(s.xp, 5);
  assert.ok(s.carry.minutes >= 0 && s.carry.minutes < 1);
});

test('addActiveMinutes: düşük tokluk çarpanı (0.3) ile XP yine birikir', () => {
  let s = P.defaultState();
  s.satiety = { knight: 5, chicken: 5 };
  s = P.addActiveMinutes(P.sanitize(s), 1);
  s = P.addActiveMinutes(s, 1);
  s = P.addActiveMinutes(s, 1);
  s = P.addActiveMinutes(s, 1); // 4 * 0.3 = 1.2
  assert.equal(s.xp, 1);
});

test('addActiveMinutes: her 3 dakikada iki karakter tokluğu -1; her 15 dakikada +1 yemek (en çok 30)', () => {
  let s = P.defaultState();
  s = P.addActiveMinutes(s, 3);
  assert.deepEqual(s.satiety, { knight: 69, chicken: 69 });
  let t = P.defaultState();
  t = P.addActiveMinutes(t, 15);
  assert.equal(t.food, 4);
  let u = P.defaultState();
  u.food = 30;
  u = P.addActiveMinutes(u, 15);
  assert.equal(u.food, 30);
});

test('addActiveMinutes: geçersiz n güvenli (0 ya da negatif dakika yok sayılır)', () => {
  const s = P.defaultState();
  assert.deepEqual(P.addActiveMinutes(s, 0), s);
  assert.deepEqual(P.addActiveMinutes(s, -5), s);
});

test('addActiveMinutes: seviye atlar ve girdi durumunu değiştirmez', () => {
  const s = P.defaultState();
  const before = clone(s);
  const out = P.addActiveMinutes(s, 100);
  assert.deepEqual(s, before);
  assert.equal(out.level, P.levelInfo(out.xp).level);
  assert.ok(out.level >= 2);
});

test('addTokens: 1000 token = 1 XP * çarpan; kalan token carry\'de', () => {
  let s = P.defaultState(); // çarpan 1.25
  s = P.addTokens(s, 800);
  assert.equal(s.xp, 0);
  assert.equal(s.carry.tokens, 800);
  s = P.addTokens(s, 400); // 1200 -> base 1 -> floor(1.25) = 1
  assert.equal(s.xp, 1);
  assert.equal(s.carry.tokens, 200);
  assert.equal(s.tokensTotal, 1200);
});

test('addTokens: tur başına en çok 200 XP; her çağrı +1 yemek', () => {
  let s = P.defaultState();
  s.food = 0;
  s = P.addTokens(s, 10_000_000);
  assert.equal(s.xp, 200);
  assert.equal(s.food, 1);
  let t = P.defaultState();
  t.food = 30;
  t = P.addTokens(t, 5000);
  assert.equal(t.food, 30);
});

test('addTokens: düşük tokluk çarpanı uygulanır', () => {
  const s = P.defaultState();
  s.satiety = { knight: 0, chicken: 0 };
  const out = P.addTokens(P.sanitize(s), 10_000); // base 10 * 0.3 = 3
  assert.equal(out.xp, 3);
});

test('addTokens: geçersiz token (negatif, NaN) 0 sayılır', () => {
  const s = P.defaultState();
  assert.equal(P.addTokens(s, -500).xp, 0);
  assert.equal(P.addTokens(s, NaN).tokensTotal, 0);
});

test('moodMultiplier: ortalama tokluğa göre sınırlar', () => {
  const m = (k, c) => P.moodMultiplier({ satiety: { knight: k, chicken: c } });
  assert.equal(m(70, 70), 1.25);
  assert.equal(m(100, 70), 1.25);
  assert.equal(m(69, 69), 1.0);
  assert.equal(m(30, 30), 1.0);
  assert.equal(m(29, 29), 0.6);
  assert.equal(m(10, 10), 0.6);
  assert.equal(m(9, 9), 0.3);
  assert.equal(m(0, 0), 0.3);
});

test('moodLabel: tokluk etiketleri', () => {
  assert.equal(P.moodLabel(100), 'tok');
  assert.equal(P.moodLabel(60), 'iyi');
  assert.equal(P.moodLabel(20), 'aç');
  assert.equal(P.moodLabel(5), 'çok aç');
});

test('feed: normal besleme tokluk +20, +4 XP, yemek -1', () => {
  const s = P.defaultState();
  const r = P.feed(s, 'knight');
  assert.equal(r.ok, true);
  assert.equal(r.vomited, false);
  assert.equal(r.xpGained, 4);
  assert.equal(r.state.satiety.knight, 90);
  assert.equal(r.state.satiety.chicken, 70);
  assert.equal(r.state.food, 2);
  assert.equal(r.state.xp, 4);
  assert.equal(r.state.feeds, 1);
  assert.equal(s.food, 3); // girdi değişmedi
});

test('feed: tokluk 80 + 20 tam 100 olur, 100 uzerine cikmaz', () => {
  const s = P.defaultState();
  s.satiety = { knight: 80, chicken: 70 };
  const r = P.feed(P.sanitize(s), 'knight');
  assert.equal(r.state.satiety.knight, 100);
});

test('feed: yemek yoksa no_food, değişiklik yok', () => {
  const s = P.defaultState();
  s.food = 0;
  const r = P.feed(s, 'chicken');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no_food');
  assert.equal(r.state.food, 0);
});

test('feed: geçersiz hedef reddedilir', () => {
  const r = P.feed(P.defaultState(), 'dragon');
  assert.equal(r.ok, false);
});

test('feed: tokluk 81+ iken onaysız would_vomit, hiçbir şey değişmez', () => {
  const s = P.defaultState();
  s.satiety = { knight: 81, chicken: 70 };
  const sanitized = P.sanitize(s);
  const r = P.feed(sanitized, 'knight');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'would_vomit');
  assert.deepEqual(r.state, sanitized);
});

test('feed: tokluk 80 iken onaysız besleme kusmaz (80+20 = 100 sınır)', () => {
  const s = P.defaultState();
  s.satiety = { knight: 80, chicken: 70 };
  const r = P.feed(P.sanitize(s), 'knight');
  assert.equal(r.ok, true);
  assert.equal(r.vomited, false);
  assert.equal(r.state.satiety.knight, 100);
});

test('feed: onaylı kusma tokluk 35, XP -25, seviye düşmez, XP seviye tabanının altına inmez', () => {
  const s = P.defaultState();
  s.xp = 200;
  s.level = P.levelInfo(200).level;
  s.satiety = { knight: 90, chicken: 70 };
  const base = P.levelInfo(200).floorXp;
  const r = P.feed(P.sanitize(s), 'knight', { confirmed: true });
  assert.equal(r.ok, true);
  assert.equal(r.vomited, true);
  assert.equal(r.state.satiety.knight, 35);
  assert.equal(r.state.xp, Math.max(base, 200 - 25));
  assert.equal(r.state.level, P.levelInfo(200).level);
  assert.equal(r.state.vomits, 1);
  assert.equal(r.state.food, 2);
});

test('feed: kusma seviye tabanında XP\'yi eksiltmez', () => {
  const s = P.defaultState();
  const floor = P.xpForLevel(5);
  s.xp = floor;
  s.level = 5;
  s.satiety = { knight: 95, chicken: 70 };
  const r = P.feed(P.sanitize(s), 'knight', { confirmed: true });
  assert.equal(r.state.xp, floor);
  assert.equal(r.state.level, 5);
  assert.equal(r.xpLost, 0);
});

test('grantUnlocks: seviyeye göre skinler kalıcı açılır; temalar seviye istemez', () => {
  const lists = {
    knight: ['klasik', 'gumus-ay', 'pijama', 'x4'],
    chicken: ['klasik', 'ay-tavugu'],
  };
  let s = P.defaultState();
  s.xp = P.xpForLevel(4);
  s.level = 4;
  const r = P.grantUnlocks(s, lists);
  assert.equal('newThemes' in r, false);
  assert.deepEqual(r.newKnightSkins, ['gumus-ay', 'pijama', 'x4']);
  assert.deepEqual(r.newChickenSkins, ['ay-tavugu']);
  // İkinci çağrı yeni bir şey eklemez
  const r2 = P.grantUnlocks(r.state, lists);
  assert.deepEqual(r2.newKnightSkins, []);
});

test('grantUnlocks: n. skin n. seviyede açılır (1. skin seviye 1)', () => {
  const r = P.grantUnlocks(P.defaultState(), { knight: ['a', 'b', 'c'], chicken: [] });
  assert.deepEqual(r.newKnightSkins, ['a']);
  assert.deepEqual(r.state.unlocked.knightSkins, ['klasik', 'a']);
});

test('kalıcılık: XP/seviye düşse de kilit kapanmaz', () => {
  let s = P.defaultState();
  s.xp = P.xpForLevel(12);
  s.level = 12;
  s.unlocked.themes = ['wukong']; // eski sürümün kaydı da korunur
  s = P.grantUnlocks(s, { knight: ['klasik', 'b'], chicken: [] }).state;
  assert.ok(s.unlocked.knightSkins.includes('b'));
  s.xp = 0;
  s.level = 1;
  const reSanitized = P.sanitize(s);
  assert.equal(reSanitized.level, 1);
  assert.ok(reSanitized.unlocked.knightSkins.includes('b'));
  assert.deepEqual(reSanitized.unlocked.themes, ['wukong']);
});

test('temalar seviye istemez: tema kilidi hiçbir katmanda yok', () => {
  const rd = (f) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', f), 'utf8');
  for (const f of ['src/shared/progress-utils.js', 'src/main/progress-main.js', 'src/ui/characters/progress-ui.js', 'src/ui/themes/themes.js', 'src/ui/themes/themes-extra.css', 'src/main/main.js']) {
    assert.doesNotMatch(rd(f), /THEME_UNLOCK|themeUnlock|isThemeUnlocked|setLocker|setUnlockLevels|isLocked|th-lock|UNLOCK_ALL/, f);
  }
  assert.equal(P.isThemeUnlocked, undefined);
});

test('setSkin: açık skin seçilir, kilitli skin reddedilir', () => {
  let s = P.defaultState();
  const bad = P.setSkin(s, 'knight', 'gumus-ay');
  assert.equal(bad.ok, false);
  assert.equal(bad.state.skin.knight, 'klasik');
  s.level = 2;
  s.xp = 45;
  s = P.grantUnlocks(P.sanitize(s), { knight: ['klasik', 'gumus-ay'], chicken: [] }).state;
  const ok = P.setSkin(s, 'knight', 'gumus-ay');
  assert.equal(ok.ok, true);
  assert.equal(ok.state.skin.knight, 'gumus-ay');
  assert.equal(ok.state.skin.chicken, 'klasik');
  assert.equal(P.setSkin(ok.state, 'chicken', 'gumus-ay').ok, false);
  assert.equal(P.setSkin(ok.state, 'dragon', 'klasik').ok, false);
});

test('sanitize: null / bozuk tipler varsayılana döner', () => {
  const d = P.defaultState();
  assert.deepEqual(P.sanitize(null), d);
  assert.deepEqual(P.sanitize(undefined), d);
  assert.deepEqual(P.sanitize('abc'), d);
  assert.deepEqual(P.sanitize([1, 2]), d);
});

test('sanitize: sınırları kırpar, bilinmeyen alanları atar, dizileri temizler', () => {
  const out = P.sanitize({
    xp: -100,
    level: 999,
    satiety: { knight: 500, chicken: -3 },
    food: 9999,
    minutesTotal: NaN,
    tokensTotal: 'çok',
    feeds: 2.7,
    vomits: -1,
    skin: { knight: 'yok', chicken: 'klasik' },
    unlocked: { themes: ['ay', 'ay', 'gece', 42, 'kozmik'], knightSkins: ['klasik', 'klasik', null], chickenSkins: 'x' },
    carry: { minutes: 7, tokens: 5000 },
    hacker: 'evet',
  });
  assert.equal(out.level, 30);
  assert.equal(out.xp, P.xpForLevel(30));
  assert.deepEqual(out.satiety, { knight: 100, chicken: 0 });
  assert.equal(out.food, 30);
  assert.equal(out.minutesTotal, 0);
  assert.equal(out.tokensTotal, 0);
  assert.equal(out.feeds, 2);
  assert.equal(out.vomits, 0);
  assert.equal(out.skin.knight, 'klasik');
  assert.deepEqual(out.unlocked.themes, ['ay', 'kozmik']);
  assert.deepEqual(out.unlocked.knightSkins, ['klasik']);
  assert.deepEqual(out.unlocked.chickenSkins, ['klasik']);
  assert.ok(out.carry.minutes < 1);
  assert.ok(out.carry.tokens < 1000);
  assert.equal('hacker' in out, false);
});

test('sanitize: XP seviye tabanının altındaysa yükseltir; seviye xp\'den türetilir', () => {
  const out = P.sanitize({ xp: 0, level: 5 });
  assert.equal(out.level, 5);
  assert.ok(out.xp >= P.xpForLevel(5));
});

test('sanitize: girdi nesnesi değişmez ve çıktı yeni nesnedir', () => {
  const raw = { xp: 10, unlocked: { themes: ['ay'], knightSkins: ['klasik'], chickenSkins: [] } };
  const before = clone(raw);
  const out = P.sanitize(raw);
  assert.deepEqual(raw, before);
  out.unlocked.themes.push('sakura');
  assert.deepEqual(raw, before);
});

test('sabitler beklenen değerlerde', () => {
  assert.equal(P.MAX_LEVEL, 30);
  assert.equal(P.FEED_XP, 4);
  assert.equal(P.FEED_SATIETY, 20);
  assert.equal(P.VOMIT_XP, 25);
  assert.equal(P.VOMIT_SATIETY, 35);
  assert.equal(P.STOCK_MAX, 30);
});
