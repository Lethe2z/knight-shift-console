'use strict';
// Çalıştır: node --test test/   (proje klasöründen)
// Alt çubuk ses kaydırıcısı + sessize al: saf durum geçişleri ve HTML/CSS/renderer bağlantı kontrolleri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const MD = require('../src/ui/music/music-defaults');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const off = (volume, premute) => ({ volume, muted: false, premute });

test('varsayılan ses %15', () => {
  assert.equal(MD.DEFAULT_VOLUME, 0.15);
});

test('set: pozitif değer sesi açar ve seviyeyi kaydeder', () => {
  assert.deepEqual(MD.nextVolumeState(off(0.5, 0.5), { type: 'set', value: 0.3 }), { volume: 0.3, muted: false, premute: 0.3 });
  // sessizken kaydırıcı yukarı çekilince sessiz durum kalkar
  assert.deepEqual(
    MD.nextVolumeState({ volume: 0.7, muted: true, premute: 0.7 }, { type: 'set', value: 0.2 }),
    { volume: 0.2, muted: false, premute: 0.2 },
  );
});

test('set 0: seviye 0 olur, son sıfır olmayan seviye geri dönüş için saklanır', () => {
  assert.deepEqual(MD.nextVolumeState(off(0.7, 0.7), { type: 'set', value: 0 }), { volume: 0, muted: false, premute: 0.7 });
});

test('set 0 sessizken sessiz kalır ve premute korunur', () => {
  assert.deepEqual(
    MD.nextVolumeState({ volume: 0.7, muted: true, premute: 0.7 }, { type: 'set', value: 0 }),
    { volume: 0, muted: true, premute: 0.7 },
  );
});

test('toggleMute: sessize alır, seviyeyi ve premute değerini hatırlar', () => {
  assert.deepEqual(MD.nextVolumeState(off(0.8, 0.8), { type: 'toggleMute' }), { volume: 0.8, muted: true, premute: 0.8 });
  assert.equal(MD.effectiveVolume({ volume: 0.8, muted: true, premute: 0.8 }), 0);
});

test('toggleMute: tekrar basınca önceki sese döner', () => {
  assert.deepEqual(MD.nextVolumeState({ volume: 0.8, muted: true, premute: 0.8 }, { type: 'toggleMute' }), { volume: 0.8, muted: false, premute: 0.8 });
});

test('toggleMute: premute 0 iken geri dönüş %15 (DEFAULT_VOLUME)', () => {
  const muted = MD.nextVolumeState(off(0, 0), { type: 'toggleMute' });
  assert.deepEqual(muted, { volume: 0, muted: true, premute: 0 });
  assert.deepEqual(MD.nextVolumeState(muted, { type: 'toggleMute' }), { volume: 0.15, muted: false, premute: 0.15 });
});

test('toggleMute: premute 0.005 (<0.01) iken de %15 e döner', () => {
  const r = MD.nextVolumeState({ volume: 0, muted: true, premute: 0.005 }, { type: 'toggleMute' });
  assert.equal(r.volume, MD.DEFAULT_VOLUME);
  assert.equal(r.muted, false);
});

test('toggleMute: seviye 0 iken sessize alınca son sıfır olmayan premute korunur', () => {
  const muted = MD.nextVolumeState({ volume: 0, muted: false, premute: 0.2 }, { type: 'toggleMute' });
  assert.deepEqual(muted, { volume: 0, muted: true, premute: 0.2 });
  assert.equal(MD.nextVolumeState(muted, { type: 'toggleMute' }).volume, 0.2);
});

test('clamp: aralık dışı ve sayı olmayan değerler [0,1] içine / varsayılana çekilir', () => {
  assert.equal(MD.nextVolumeState(off(0.5, 0.5), { type: 'set', value: 2 }).volume, 1);
  assert.equal(MD.nextVolumeState(off(0.5, 0.5), { type: 'set', value: -1 }).volume, 0);
  assert.equal(MD.nextVolumeState(off(0.5, 0.5), { type: 'set', value: '0.25' }).volume, 0.25);
  assert.equal(MD.nextVolumeState(off(0.5, 0.5), { type: 'set', value: 'abc' }).volume, MD.DEFAULT_VOLUME);
  assert.equal(MD.nextVolumeState(off(0.5, 0.5), { type: 'set', value: NaN }).volume, MD.DEFAULT_VOLUME);
});

test('gecersiz durum: null/undefined/sayı dışı alanlar varsayılana döner', () => {
  assert.deepEqual(MD.nextVolumeState(null, { type: 'set', value: 0.4 }), { volume: 0.4, muted: false, premute: 0.4 });
  assert.deepEqual(MD.nextVolumeState(undefined, { type: 'toggleMute' }), { volume: 0.15, muted: true, premute: 0.15 });
  assert.deepEqual(MD.nextVolumeState({ volume: 'x', muted: 'evet', premute: null }, { type: 'set', value: 0.6 }), { volume: 0.6, muted: false, premute: 0.6 });
});

test('gecersiz işlem: durum değişmez, işlem yoksa da çökmez', () => {
  assert.deepEqual(MD.nextVolumeState({ volume: 0.3, muted: true, premute: 0.6 }, { type: 'bilinmeyen' }), { volume: 0.3, muted: true, premute: 0.6 });
  assert.deepEqual(MD.nextVolumeState(off(0.3, 0.3), null), { volume: 0.3, muted: false, premute: 0.3 });
  assert.deepEqual(MD.nextVolumeState(off(0.3, 0.3)), { volume: 0.3, muted: false, premute: 0.3 });
});

test('effectiveVolume: sessizde 0, değilse seviye; geçersiz durumda varsayılan', () => {
  assert.equal(MD.effectiveVolume({ volume: 0.4, muted: false, premute: 0.4 }), 0.4);
  assert.equal(MD.effectiveVolume({ volume: 0.4, muted: true, premute: 0.4 }), 0);
  assert.equal(MD.effectiveVolume(null), MD.DEFAULT_VOLUME);
});

test('YouTube seviyesi (0..100) mevcut yardımcıyla hesaplanır', () => {
  assert.equal(MD.ytVolumeLevel(MD.effectiveVolume({ volume: 0.5, muted: true, premute: 0.5 })), 0);
  assert.equal(MD.ytVolumeLevel(MD.effectiveVolume({ volume: 0.5, muted: false, premute: 0.5 })), 50);
});

test('index.html: alt çubukta kaydırıcı ve sessize al düğmesi (kimlik, aria, konum)', () => {
  const html = read('src/ui/index.html');
  const footer = html.slice(html.indexOf('<footer id="miniplayer"'), html.indexOf('</footer>'));
  assert.match(footer, /<input id="miniVolume" class="mini-volume" type="range" min="0" max="1" step="0\.01"[^>]*aria-label="Ses seviyesi"/);
  assert.match(footer, /<button id="miniMute"[^>]*aria-label="Sessize al"[^>]*aria-pressed="false"/);
  // kaydırıcı ve düğme oynat düğmesinden önce gelir (sağdaki oynat/ileri dugmelerinin solunda)
  assert.ok(footer.indexOf('id="miniVolume"') < footer.indexOf('id="miniPlay"'));
});

test('index.html: müzik sekmesindeki #volume kaydırıcısı hâlâ mevcut', () => {
  assert.match(read('src/ui/index.html'), /<input id="volume" type="range"/);
});

test('renderer.js: iki kaydırıcı ve düğme ortak setVolumeUI yolunu kullanır', () => {
  const js = read('src/ui/app/renderer.js');
  assert.match(js, /volume\.addEventListener\('input',\s*\(\)\s*=>\s*setVolumeUI\(/);
  assert.match(js, /volMini\.addEventListener\('input',\s*\(\)\s*=>\s*setVolumeUI\(/);
  assert.match(js, /muteBtn\.addEventListener\('click',\s*\(\)\s*=>\s*setVolumeUI\(\{ type: 'toggleMute' \}\)\)/);
  assert.match(js, /setVolume\(v\) \{ setVolumeUI\(\{ type: 'set', value: v \}\); \}/);
  assert.match(js, /function setVolumeUI\(action\) \{[\s\S]*?paintVolume\(\);[\s\S]*?if \(ytMode\) applyYtVolume\(\);/);
});

test('renderer.js: ses durumu tek kaynak anahtarlarıyla saklanır', () => {
  const js = read('src/ui/app/renderer.js');
  assert.match(js, /store\.set\('volume', volState\.volume\)/);
  assert.match(js, /store\.set\('volume\.muted', volState\.muted\)/);
  assert.match(js, /store\.set\('volume\.premute', volState\.premute\)/);
});

test('renderer.js: yeni ses satırlarında innerHTML yok', () => {
  const lines = read('src/ui/app/renderer.js').split('\n');
  const newer = lines.filter((l) => /volMini|muteBtn|setVolumeUI|paintVolume|volState/.test(l));
  assert.ok(newer.length > 0);
  for (const l of newer) assert.ok(!/innerHTML/.test(l), 'innerHTML bulundu: ' + l.trim());
});

test('styles.css: alt çubuk ses stili (boyut sınırları, odak halkası, reduced-motion)', () => {
  const css = read('src/ui/app/styles.css');
  assert.match(css, /\.mini-volume \{[\s\S]*?min-width: 60px;[\s\S]*?max-width: 140px;[\s\S]*?flex: 1;/);
  assert.match(css, /\.mini-volume:focus-visible, \.mini-mute:focus-visible \{/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.mini-mute \{ transition: none; \}/);
  assert.match(css, /@media \(max-width: 899px\), \(orientation: portrait\) \{\s*\.mini-volume \{ max-width: 90px; \}/);
});
