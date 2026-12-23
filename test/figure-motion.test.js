'use strict';
// Akıcı figür hareketi (figure-motion.js): kareler arası süreklilik, basan ayak, baş/eşya sırası, tüm skin ve kostümler.
const test = require('node:test');
const assert = require('node:assert/strict');

globalThis.window = globalThis;
globalThis.document = { documentElement: { dataset: {} }, hidden: false, createElement: () => ({ style: {}, getContext: () => ({}), remove() {} }) };
globalThis.requestAnimationFrame = () => 0;
globalThis.DCSkins = { knight: require('../src/shared/skins-knight.js').knight, chicken: require('../src/shared/skins-chicken.js').chicken };
globalThis.DCSkinAcc = require('../src/ui/characters/skins-acc.js');
const HD = globalThis.DCSpritesHD = require('../src/ui/characters/sprites-hd.js');
const FM = require('../src/ui/characters/figure-motion.js');
require('node:vm').runInThisContext(require('node:fs').readFileSync(require.resolve('../src/ui/characters/mascots.js'), 'utf8'));

const COSTUMES = [null, 'doom', 'xmas', 'ultima', 'ortadunya', 'ghetto', 'miami', 'despot'];
function pixels(who, skin, o) {
  const out = new Map();
  const ctx = { globalAlpha: 1, fillStyle: '', fillRect(x, y, w, h) { if (this.globalAlpha === 1) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.set((x + i) + ',' + (y + j), this.fillStyle); } };
  HD.draw(ctx, who, skin, 0, 0, Object.assign({ size: 48, mode: 'run', sword: who === 'knight', smooth: true, reduced: false }, o));
  return out;
}
const same = (a, b) => a.size === b.size && [...a].every(([k, c]) => b.get(k) === c);

test('60 skin ve tüm kostümler iki boyutta, üç durumda çizilir; hiçbir renk eksik kalmaz', () => {
  for (const who of ['knight', 'chicken']) {
    const looks = [...globalThis.DCSkins[who].map((s) => [s.id, null]), ...COSTUMES.map((c) => [null, c])];
    for (const [skin, costume] of looks) for (const size of [48, 32]) for (const mode of ['run', 'dance', 'idle']) {
      const px = pixels(who, skin, { size, mode, costume, t: 0.5 });
      assert.ok(px.size > 100, `${who} ${skin} ${costume}`);
      for (const c of px.values()) assert.match(c, /^#[0-9a-f]{6}$/i, `${who} ${skin} ${costume}`);
    }
  }
});

test('akıcı: 30 fps koşuda her kare öncekinden farklı; aynı an aynı çizim', () => {
  for (const who of ['knight', 'chicken']) {
    let before = pixels(who, null, { t: 0 });
    assert.ok(same(before, pixels(who, null, { t: 0 })));
    for (let i = 1; i < 60; i++) {
      const now = pixels(who, null, { t: i / 30 });
      assert.ok(!same(before, now), `${who} kare ${i}`);
      before = now;
    }
  }
});

test('kılıç: açı ve kol boyu vuruş dışında sıçramaz, üç vuruş farklıdır', () => {
  const dt = 0.002;
  for (let t = dt; t < FM.SWING * 3; t += dt) {
    const a = FM.swing('run', t - dt), b = FM.swing('run', t);
    const limit = a.strike || b.strike ? 0.2 : 0.06;
    assert.ok(Math.abs(b.angle - a.angle) < limit, `açı t=${t.toFixed(3)}: ${a.angle} -> ${b.angle}`);
    assert.ok(Math.abs(b.reach - a.reach) < 0.3, `kol t=${t.toFixed(3)}`);
  }
  const hit = [0, 1, 2].map((i) => FM.swing('run', FM.SWING * (i + 0.6)).angle.toFixed(1));
  assert.equal(new Set(hit).size, 3);
});

test('koşuda en az bir ayak yerde; hiçbir piksel zeminin altına inmez', () => {
  for (const who of ['knight', 'chicken']) for (const s of globalThis.DCSkins[who]) for (let i = 0; i < 12; i++) {
    const px = pixels(who, s.id, { t: i * 0.0371, sword: false });
    const rows = [...px.keys()].map((k) => Number(k.split(',')[1]));
    const low = Math.max(...rows);
    assert.ok(low >= -1 && low <= 0, `${s.id} t=${i} en alt satır ${low}`);
  }
});

test('azaltılmış hareket: zamana bağlı değil', () => {
  for (const who of ['knight', 'chicken']) assert.ok(same(pixels(who, 'viking', { t: 0.3, reduced: true }), pixels(who, 'viking', { t: 1.7, reduced: true })));
});

test('kilitli önizleme tek renk ve aynı siluet', () => {
  const open = pixels('knight', 'viking', { mode: 'idle', sword: false }), locked = pixels('knight', 'viking', { mode: 'idle', sword: false, mono: '#0c0b12' });
  assert.deepEqual([...locked.keys()].sort(), [...open.keys()].sort());
  assert.deepEqual([...new Set(locked.values())], ['#0c0b12']);
});

test('toz: geriye sürüklenir ve solar', () => {
  for (const p of FM.dust(0.4, 3)) { assert.ok(p.x < 0 && p.y < 0); assert.ok(p.alpha >= 0 && p.alpha <= 0.8); }
});
