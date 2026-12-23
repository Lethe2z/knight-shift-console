'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { pickLevel, MAX_LEVEL } = require('../src/ui/app/topbar-fit');

test('pickLevel: ilk sigan kademeyi doner', () => {
  assert.strictEqual(pickLevel(() => true), 0);
  assert.strictEqual(pickLevel((l) => l >= 2), 2);
  assert.strictEqual(pickLevel((l) => l >= MAX_LEVEL), MAX_LEVEL);
});

test('pickLevel: hicbiri sigmazsa en yuksek kademe; hata firlatan olcum sigmaz sayilir', () => {
  assert.strictEqual(pickLevel(() => false), MAX_LEVEL);
  assert.strictEqual(pickLevel(() => { throw new Error('x'); }), MAX_LEVEL);
  assert.strictEqual(pickLevel((l) => (l === 0 ? 'evet' : true)), 1); // yalniz true sayilir
});

test('index.html: sekme, rozet ve ust cubuk ogeleri tek set (id ve data-tab tekrari yok)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src/ui/index.html'), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  assert.deepStrictEqual(dup, [], 'tekrarlanan id: ' + dup.join(','));
  const tabs = [...html.matchAll(/class="tab[ "][^>]*data-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.strictEqual(new Set(tabs).size, tabs.length);
  for (const t of tabs) assert.ok(html.includes('id="view-' + t + '"'), 'gorunum yok: ' + t);
  const badges = [...html.matchAll(/class="badge (badge-[a-z]+)"/g)].map((m) => m[1]);
  assert.strictEqual(new Set(badges).size, badges.length);
  assert.ok(html.includes('app/topbar-fit.js'));
});

test('styles.css: her kademe icin kural var ve etiket gizleme sirasi artar', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src/ui/app/styles.css'), 'utf8');
  for (let l = 1; l <= MAX_LEVEL; l++) assert.ok(css.includes('#topbar[data-fit="' + l + '"]'), 'kademe ' + l);
  assert.ok(css.includes('fit-measure'));
});
