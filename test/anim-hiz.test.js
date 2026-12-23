'use strict';
// Animasyon hızı ayarı: sınırlar, kalıcılık, canlı uygulama ve maskot döngüsünde çarpan.
// Çalıştır: node --test test/anim-hiz.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const A = require('../anim-hiz-utils.js');
const oku = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('sınırlar: 25..200, 5 adım; bozuk değer 100', () => {
  assert.deepEqual([0, 25, 101, 103, '150', 999].map(A.clampHiz), [25, 25, 100, 105, 150, 200]);
  assert.deepEqual([null, undefined, '', 'abc', NaN, {}].map(A.clampHiz), [100, 100, 100, 100, 100, 100]);
});

test('kayıt yüklenir, değişiklik hemen uygulanır ve kaydedilir', () => {
  const carpan = [], kayit = [], haber = [];
  A.onChange((v) => haber.push(v));
  assert.equal(A.init({ load: () => 150, save: (v) => kayit.push(v), apply: (c) => carpan.push(c) }), 150);
  A.set('50');
  assert.deepEqual([carpan, kayit, haber, A.get()], [[1.5, 0.5], [50], [50], 50]);
  assert.equal(A.init({ load: () => { throw new Error('x'); }, save() {} }), 100);
});

test('maskot döngüsü: kullanıcı hızı otomatik hızlanmayla çarpılır; bozuk çarpan yok sayılır', () => {
  let dongu = null;
  const g = {
    document: { documentElement: { dataset: {} }, hidden: false, createElement: () => ({ style: {}, getContext: () => ({}), remove() {} }) },
    requestAnimationFrame: (fn) => { dongu = fn; }, ResizeObserver: class { observe() {} disconnect() {} }, getComputedStyle: () => ({ getPropertyValue: () => '' }), console,
  };
  g.window = g;
  vm.createContext(g);
  vm.runInContext(oku('mascots.js'), g);
  const s = new g.Mascots.Stage({ offsetWidth: 10, clientWidth: 10, isConnected: true, appendChild() {} }, 10, 10, {});
  let son = 0, now = 1000;
  s.update = (dt) => { son = dt; };
  const adim = () => { dongu(now += 20); return +son.toFixed(4); };
  adim();
  assert.equal(adim(), 0.02);
  g.Mascots.setUserSpeed(0.5);
  assert.equal(adim(), 0.01);
  g.Mascots.setSpeed(1.3);
  assert.equal(adim(), 0.013);
  g.Mascots.setUserSpeed(NaN);
  assert.equal(adim(), 0.026);
});

test('bağlantı: betik renderer ve ayarlardan önce yüklenir; ayar bölümü ve kayıt anahtarı var', () => {
  const html = oku('index.html'), i = html.indexOf('src="anim-hiz-utils.js"');
  assert.ok(i > 0 && i < html.indexOf('src="renderer.js"') && i < html.indexOf('src="settings-ui.js"'));
  assert.match(oku('renderer.js'), /DCAnimHiz\.init\(/);
  assert.match(oku('renderer.js'), /'anim\.hiz'/);
  // Görünüm ayarları Temalar menüsünde; Ayarlar penceresinde ikinci kopyası yok.
  const tg = html.indexOf('src="tema-gorunum-ui.js"');
  assert.ok(tg > html.indexOf('src="renderer.js"') && tg > html.indexOf('src="themes.js"'));
  assert.match(html, /id="themePop"[^>]*>\s*<div id="themeLook"[^>]*><\/div>\s*<div id="themeList"/);
  for (const k of ['DCAnimHiz', 'DCBgBlur', 'DCGfx']) {
    assert.ok(oku('tema-gorunum-ui.js').includes(k), k);
    assert.equal(oku('settings-ui.js').includes(k), false, k + ' Ayarlar içinde kalmamalı');
  }
});
