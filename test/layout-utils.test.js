'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// layout-utils.js saf modüldür (DOM yok). Envanter, mevcut kaynak dosyalarına karşı doğrulanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const L = require(path.join(ROOT, 'src/ui/settings/layout-utils.js'));

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CSS_FILES = ['src/ui/app/styles.css', 'src/ui/themes/themes-extra.css', 'src/ui/chat/chat.css', 'src/ui/characters/progress.css', 'src/ui/settings/settings.css'];
const cssSrc = CSS_FILES.map(read).join('\n');
// Kod ve işaretleme kaynakları: index.html + kök dizindeki tüm .js dosyaları (test ve node_modules hariç).
const jsFiles = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).filter((f) => f.endsWith('.js') && !path.basename(f).startsWith('layout-')).map((f) => path.join('src', f));
const codeSrc = ['src/ui/index.html', ...jsFiles].map(read).join('\n');

// Bir seçicideki her #id ve .sınıf belirteci kaynakta geçmeli.
function tokensOf(sel) {
  return (sel.match(/[#.][\w-]+/g) || []);
}
function tokenInSource(tok, src) {
  if (tok[0] === '#') return new RegExp('(id=["\']' + tok.slice(1) + '["\'])|#' + tok.slice(1) + '\\b').test(src);
  return new RegExp('\\b' + tok.slice(1) + '\\b').test(src);
}

test('envanter: anahtarlar benzersiz, tür ve grup alanları dolu', () => {
  const keys = L.LAYERS.map((l) => l.key);
  assert.equal(new Set(keys).size, keys.length, 'yinelenen anahtar');
  for (const l of L.LAYERS) {
    assert.ok(L.KINDS.includes(l.kind), l.key + ': geçersiz tür ' + l.kind);
    assert.ok(l.label && l.label.trim(), l.key + ': etiket boş');
    assert.ok(l.group && l.group.trim(), l.key + ': grup boş');
    if (l.kind === 'css') {
      assert.ok(Array.isArray(l.rules) && l.rules.length > 0, l.key + ': css kuralı yok');
    } else {
      assert.equal(typeof l.sel, 'string', l.key + ': seçici dizgesi değil');
      assert.ok(l.sel.trim(), l.key + ': seçici boş');
    }
  }
});

test('canvas/stage seçicileri index.html ya da JS kaynağında karşılığa sahip', () => {
  for (const l of L.LAYERS.filter((x) => x.kind !== 'css')) {
    const toks = tokensOf(l.sel);
    assert.ok(toks.length > 0, l.key + ': belirteç yok');
    for (const t of toks) assert.ok(tokenInSource(t, codeSrc), l.key + ': ' + t + ' kaynakta yok (' + l.sel + ')');
  }
});

test('css grupları: seçiciler CSS kaynağında, animasyon adı @keyframes olarak tanımlı', () => {
  for (const l of L.LAYERS.filter((x) => x.kind === 'css')) {
    for (const r of l.rules) {
      for (const t of tokensOf(r.sel)) assert.ok(tokenInSource(t, cssSrc), l.key + ': ' + t + ' CSS\'te yok (' + r.sel + ')');
      assert.ok(new RegExp('@keyframes\\s+' + r.anim + '\\s*\\{').test(cssSrc), l.key + ': @keyframes ' + r.anim + ' yok');
      assert.ok(new RegExp('animation:\\s*' + r.anim + '\\b').test(cssSrc), l.key + ': animation: ' + r.anim + ' kullanılmıyor');
    }
  }
});

test('envanter tam: CSS dosyalarındaki her döngü animasyonu envanterde ya da bilinçli dışarıda', () => {
  const names = new Set();
  const re = /animation:\s*([a-zA-Z][\w-]*)/g;
  let m;
  while ((m = re.exec(cssSrc))) {
    if (['none', 'inherit', 'initial', 'unset'].includes(m[1])) continue;
    names.add(m[1]);
  }
  const inv = new Set(L.LAYERS.filter((l) => l.kind === 'css').flatMap((l) => l.rules.map((r) => r.anim)));
  for (const n of names) {
    assert.ok(inv.has(n) || Object.prototype.hasOwnProperty.call(L.EXCLUDED, n), 'envanterde yok: ' + n);
  }
  for (const n of Object.keys(L.EXCLUDED)) assert.ok(names.has(n), 'dışarıda tutulan ad CSS\'te yok: ' + n);
});

test('defaultState ve sanitize: geçersiz girdi varsayılana döner', () => {
  assert.deepEqual(L.sanitize(null), L.defaultState());
  assert.deepEqual(L.sanitize('x'), L.defaultState());
  assert.deepEqual(L.sanitize({ v: 99, global: { fx: 'pause' } }), L.defaultState());
});

test('sanitize: bilinmeyen anahtar, geçersiz mod, css için hide, kötü tema kimliği atılır', () => {
  // JSON.parse: '__proto__' gerçek bir öz anahtar olarak gelir (literal'de olmaz).
  const raw = JSON.parse('{"v":1,"scope":"theme",' +
    '"global":{"fx":"pause","nope":"pause","dance":"bogus","css-theme":"hide","home-scene":"hide","mascot-top":"asis"},' +
    '"themes":{"cthulhu":{"fx":"hide"},"../x":{"fx":"pause"},"__proto__":{"fx":"pause"},"constructor":{"dance":"pause"}}}');
  const s = L.sanitize(raw);
  assert.equal(s.scope, 'theme');
  assert.deepEqual(s.global, { fx: 'pause', 'home-scene': 'hide' });
  assert.deepEqual(Object.keys(s.themes), ['cthulhu']);
  assert.deepEqual(s.themes.cthulhu, { fx: 'hide' });
  assert.equal(Object.getPrototypeOf(s.themes), Object.prototype);
});

test('setMode genel kapsam: yeni nesne döner, girdi değişmez, asis kaydı siler', () => {
  const s0 = L.defaultState();
  const s1 = L.setMode(s0, 'gece', 'fx', 'pause');
  assert.notEqual(s1, s0);
  assert.deepEqual(s0.global, {});
  assert.equal(L.resolve(s1, 'gece').fx, 'pause');
  assert.equal(L.resolve(s1, 'cthulhu').fx, 'pause');
  const s2 = L.setMode(s1, 'gece', 'fx', 'asis');
  assert.deepEqual(s2.global, {});
});

test('setMode geçersiz anahtar/mod ile durumu değiştirmez', () => {
  const s0 = L.defaultState();
  assert.deepEqual(L.setMode(s0, 'gece', 'yok', 'pause'), s0);
  assert.deepEqual(L.setMode(s0, 'gece', 'css-theme', 'hide'), s0);
  assert.deepEqual(L.setMode(s0, 'gece', 'fx', 'bogus'), s0);
});

test('tema kapsamı: ilk yazımda genel kayıt kopyalanır, diğer temalar genelden okur', () => {
  let s = L.setMode(L.defaultState(), 'gece', 'mascot-top', 'pause');
  s = L.setScope(s, 'theme');
  s = L.setMode(s, 'cthulhu', 'fx', 'hide');
  const cth = L.resolve(s, 'cthulhu');
  assert.equal(cth.fx, 'hide');
  assert.equal(cth['mascot-top'], 'pause', 'genel kayıt ilk yazımda kopyalanmalı');
  const gece = L.resolve(s, 'gece');
  assert.equal(gece.fx, 'asis', 'bu temanın kaydı yok: genel kayıt');
  assert.equal(gece['mascot-top'], 'pause');
  assert.equal(L.resolve(s, '').fx, 'asis');
});

test('tema kapsamı: genel kapsama dönünce tema kayıtları durur, reset tema kaydını siler', () => {
  let s = L.setScope(L.defaultState(), 'theme');
  s = L.setMode(s, 'cthulhu', 'fx', 'pause');
  s = L.setScope(s, 'global');
  assert.equal(L.resolve(s, 'cthulhu').fx, 'asis');
  s = L.setScope(s, 'theme');
  assert.equal(L.resolve(s, 'cthulhu').fx, 'pause');
  s = L.reset(s, 'cthulhu');
  assert.equal(L.resolve(s, 'cthulhu').fx, 'asis');
  s = L.setMode(L.setScope(L.defaultState(), 'global'), 'gece', 'dance', 'hide');
  const r = L.reset(s, 'gece');
  assert.deepEqual(r.global, {});
});

test('resolve her katman için mod döner (eksikler asis)', () => {
  const m = L.resolve(L.defaultState(), 'gece');
  assert.deepEqual(Object.keys(m).sort(), L.LAYERS.map((l) => l.key).sort());
  assert.ok(Object.values(m).every((v) => v === 'asis'));
});

test('isFrozen: pause ve hide donmuş sayılır, asis sayılmaz', () => {
  assert.equal(L.isFrozen({ fx: 'pause' }, 'fx'), true);
  assert.equal(L.isFrozen({ fx: 'hide' }, 'fx'), true);
  assert.equal(L.isFrozen({ fx: 'asis' }, 'fx'), false);
  assert.equal(L.isFrozen({}, 'fx'), false);
});

test('css grubu yalnız asis|pause alır; canvas/stage hide alır', () => {
  assert.deepEqual(L.allowedModes('css-theme'), ['asis', 'pause']);
  assert.deepEqual(L.allowedModes('fx'), ['asis', 'pause', 'hide']);
  let s = L.setMode(L.defaultState(), 'gece', 'css-theme', 'hide');
  assert.equal(L.resolve(s, 'gece')['css-theme'], 'asis');
  s = L.setMode(s, 'gece', 'css-theme', 'pause');
  assert.equal(L.resolve(s, 'gece')['css-theme'], 'pause');
});

test('cssFor: asis hiçbir kural üretmez; hide display:none; css pause play-state', () => {
  const base = L.resolve(L.defaultState(), 'gece');
  assert.equal(L.cssFor(base), '');
  const hideFx = Object.assign({}, base, { fx: 'hide' });
  assert.ok(L.cssFor(hideFx).includes('#fx{display:none !important}'));
  assert.ok(!L.cssFor(Object.assign({}, base, { fx: 'pause' })).includes('display:none'), 'pause gizlemez');
  const pauseStatus = Object.assign({}, base, { 'css-status': 'pause' });
  const css = L.cssFor(pauseStatus);
  assert.ok(css.includes('.dot.busy{animation-play-state:paused !important}'));
  assert.ok(css.includes('.typing i{animation-play-state:paused !important}'));
  assert.ok(!css.includes('display:none'));
});

test('cssFor: pause için canvas/stage CSS üretmez (JS tarafında uygulanır)', () => {
  const m = Object.assign({}, L.resolve(L.defaultState(), 'gece'), { 'mascot-left': 'pause', 'dance': 'pause' });
  assert.equal(L.cssFor(m), '');
});

test('JSON gidiş-dönüşü durumu korur (kalıcılık)', () => {
  let s = L.setMode(L.defaultState(), 'gece', 'fx', 'hide');
  s = L.setScope(s, 'theme');
  s = L.setMode(s, 'cthulhu', 'css-theme', 'pause');
  const back = L.sanitize(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back, s);
});

test('STORE_KEY ve sürüm sabitleri', () => {
  assert.equal(L.STORE_KEY, 'dc.layout.v1');
  assert.equal(L.VERSION, 1);
});
