'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/ui/settings/settings-layout');

test('needsMore: taşma yoksa ya da en alttaysa ipucu yok', () => {
  assert.equal(L.needsMore(0, 400, 400), false);
  assert.equal(L.needsMore(0, 400, 401), false);
  assert.equal(L.needsMore(0, 400, 900), true);
  assert.equal(L.needsMore(300, 400, 900), true);
  assert.equal(L.needsMore(500, 400, 900), false);
  assert.equal(L.needsMore(NaN, 400, 900), false);
});
test('strays: baş, gövde, alt çubuk ve ipucu dışındakiler gövdeye taşınır', () => {
  const mk = (c) => ({ className: c });
  const kids = [mk('settings-head'), mk('settings-body'), mk('settings-foot'), mk('sl-more'), mk('st-setperm'), mk('lobi-sec'), mk('')];
  assert.deepEqual(L.strays(kids).map((x) => x.className), ['st-setperm', 'lobi-sec', '']);
});
test('index.html betiği ve css bağlı; kaynak DOM metnini textContent ile yazar', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'src/ui/index.html'), 'utf8');
  assert.ok(html.includes('settings/settings-layout.js') && html.includes('app/alignment.css'));
  assert.ok(!/\.innerHTML\s*=/.test(fs.readFileSync(path.join(root, 'src/ui/settings/settings-layout.js'), 'utf8')));
});

test('gözlemci kendi değişikliğini tetiklemez (sonsuz döngü yok): çalışırken durdurulur, yalnız değişince yazılır', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/settings/settings-layout.js'), 'utf8');
  assert.ok(/mo\.disconnect\(\)/.test(src) && /takeRecords\(\)/.test(src));
  assert.ok(!/attributes:\s*true/.test(src), 'öznitelik değişimi izlenmez');
});
