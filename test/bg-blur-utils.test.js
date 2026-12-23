'use strict';
// Tema arka plan bulanıklığı: saf clamp kuralı, CSS değeri, kalıcı yükleme/kaydetme ve <html> uygulaması.
// Kural: 0 iken .bg-blur sınıfı yok (filter eklenmez); CSS dosyası yalnız :root.bg-blur altında filter yazar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const B = require('../src/ui/themes/bg-blur-utils');

function fakeRoot() {
  const props = {};
  const cls = new Set();
  return {
    style: { setProperty: (k, v) => { props[k] = v; } },
    classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); }, contains: (c) => cls.has(c) },
    props, cls,
  };
}

test('a) clamp: 0..12 tamsayı; sayı değilse 0; kesirler yuvarlanır', () => {
  assert.equal(B.MIN, 0);
  assert.equal(B.MAX, 12);
  assert.equal(B.DEFAULT, 0);
  assert.equal(B.clampBlur(-3), 0);
  assert.equal(B.clampBlur(0), 0);
  assert.equal(B.clampBlur(6), 6);
  assert.equal(B.clampBlur(12), 12);
  assert.equal(B.clampBlur(99), 12);
  assert.equal(B.clampBlur(6.4), 6);
  assert.equal(B.clampBlur(6.6), 7);
  assert.equal(B.clampBlur('8'), 8);
  assert.equal(B.clampBlur(''), 0);
  assert.equal(B.clampBlur('abc'), 0);
  assert.equal(B.clampBlur(NaN), 0);
  assert.equal(B.clampBlur(Infinity), 0);
  assert.equal(B.clampBlur(undefined), 0);
  assert.equal(B.clampBlur(null), 0);
});

test('b) cssValue: npx; 0 -> 0px', () => {
  assert.equal(B.cssValue(0), '0px');
  assert.equal(B.cssValue(6), '6px');
  assert.equal(B.cssValue(40), '12px');
});

test('c) init: kayıtlı değeri yükler (yoksa 0), <html> değişkenini ve sınıfı ayarlar', () => {
  const root = fakeRoot();
  global.window = undefined;
  global.document = { documentElement: root };
  // Modül tarayıcı dalında global DCBgBlur yazar; burada doğrudan API kullanılır.
  const store = { v: 6, load() { return this.v; }, save(n) { this.v = n; } };
  const got = B.init({ load: () => store.load(), save: (n) => store.save(n) });
  assert.equal(got, 6);
  assert.equal(root.props['--bg-blur'], '6px');
  assert.equal(root.cls.has('bg-blur'), true);
  const z = fakeRoot();
  global.document = { documentElement: z };
  B.init({ load: () => undefined, save: () => {} });
  assert.equal(B.get(), 0, 'kayıt yoksa 0');
  assert.equal(z.props['--bg-blur'], '0px');
  assert.equal(z.cls.has('bg-blur'), false, '0 iken sınıf yok (filter eklenmez)');
  delete global.document;
});

test('d) set: clamp eder, kaydeder, listeneri çağırır; 0 sınıfı kaldırır', () => {
  const root = fakeRoot();
  global.document = { documentElement: root };
  const saved = [];
  B.init({ load: () => 0, save: (n) => saved.push(n) });
  const seen = [];
  B.onChange((n) => seen.push(n));
  assert.equal(B.set(9), 9);
  assert.equal(root.cls.has('bg-blur'), true);
  assert.equal(B.set('50'), 12, 'üst sınır');
  assert.equal(B.set(0), 0);
  assert.equal(root.cls.has('bg-blur'), false, '0 iken sınıf kalkar');
  assert.equal(root.props['--bg-blur'], '0px');
  assert.deepEqual(saved, [9, 12, 0]);
  assert.deepEqual(seen, [9, 12, 0]);
  delete global.document;
});

test('e) CSS: filter yalnız :root.bg-blur altında; tüm katmanlar kapsanır; negatif inset var', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src/ui/themes/bg-blur.css'), 'utf8');
  // Her filter bildirimi bir :root.bg-blur seçicisi altında olmalı (0 iken hiçbir filter uygulanmaz).
  const blocks = css.split('}').map((b) => b.trim()).filter(Boolean);
  for (const b of blocks) {
    if (!/filter\s*:/.test(b)) continue;
    const sel = b.split('{')[0];
    assert.ok(/:root\.bg-blur/.test(sel), `filter var ama bg-blur seçicisi yok: ${sel}`);
  }
  for (const k of ['body::before', 'body::after', '#fx', 'canvas.theme-monster', '#aurora']) {
    assert.ok(css.includes(k), `katman eksik: ${k}`);
  }
  assert.ok(/inset:\s*calc\(var\(--bg-blur, 0px\)\s*\*\s*-1\)/.test(css), 'negatif inset yok (kenar boşluğu riski)');
});

test('f) kaynak: innerHTML ve Math.random yok (bg-blur-utils)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/themes/bg-blur-utils.js'), 'utf8');
  assert.ok(!src.includes('innerHTML'));
  assert.ok(!src.includes('Math.random'));
});

test('resolveStart: yeni varsayılan 3; eski 0 bir kez 3\'e taşınır; sonradan seçilen 0 kalır', () => {
  assert.deepEqual(B.resolveStart(undefined, false), { value: 3, migrate: true });
  assert.deepEqual(B.resolveStart(null, true), { value: 3, migrate: true });
  assert.deepEqual(B.resolveStart(0, false), { value: 3, migrate: true });
  assert.deepEqual(B.resolveStart(0, true), { value: 0, migrate: false });
  assert.deepEqual(B.resolveStart(7, false), { value: 7, migrate: true });
  assert.deepEqual(B.resolveStart(7, true), { value: 7, migrate: false });
  assert.equal(B.START, 3);
});
