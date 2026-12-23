'use strict';
// Çalıştır: node --test test/showroom-tvkontrol.test.js   (proje klasöründen)
// TV kanal kontrolü: eski modeller (tup, antenli) kadran, yeni nesil kumanda; stepChannel (kilitli kanal atlama,
// sarma); sahnede kadran ibresi (kanal sırasına göre); arayüz kaynağı (kanal adı listesi yok).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const V = require('../src/shared/showroom-utils');
const A = require('../src/ui/showroom/showroom-art');
const D = require('../src/shared/showroom-data');
const TM = require('../src/shared/showroom-tvmodels');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle, a: ctx.globalAlpha }); },
  };
  return { ctx, rec };
}
const keyOf = (r) => JSON.stringify(r);

test('kumanda türü: eski modeller (tup, antenli) kadran; yeni nesil ve bilinmeyen modeller kumanda', () => {
  assert.equal(TM.control('tup'), 'dial');
  assert.equal(TM.control('antenli'), 'dial');
  for (const id of ['modern', 'plazma', 'hologram', 'yeni-model', undefined, null, 7]) {
    assert.equal(TM.control(id), 'remote', `${String(id)} kumanda olmalı`);
  }
  // Her kimlik için tanım var ve yalnız iki türden biri
  for (const id of TM.IDS) assert.ok(['dial', 'remote'].includes(TM.control(id)), id);
});

test('stepChannel: açık kanallar arasında sırayla ileri/geri; kilitli kanallar atlanır; sarma', () => {
  const open = ['araba', 'yagmur', 'uzay'];
  assert.equal(V.stepChannel(open, 'araba', 1), 'yagmur');
  assert.equal(V.stepChannel(open, 'yagmur', 1), 'uzay');
  assert.equal(V.stepChannel(open, 'uzay', 1), 'araba', 'sona gelince başa sarar');
  assert.equal(V.stepChannel(open, 'araba', -1), 'uzay', 'başta geri son kanala sarar');
  // Kilitli kanal (listede değil) hiç seçilmez
  assert.equal(V.stepChannel(['araba', 'uzay'], 'araba', 1), 'uzay');
  // Gerçek seviye: seviye 7'de yalnız ilk iki kanal açık (sehir/ates kilitli)
  const lv7 = D.TV_CHANNELS.filter((c) => c.level <= 7).map((c) => c.id);
  assert.deepEqual(lv7, ['araba', 'yagmur']);
  assert.equal(V.stepChannel(lv7, 'yagmur', 1), 'araba');
  // Geçersiz girdi
  assert.equal(V.stepChannel([], 'araba', 1), null);
  assert.equal(V.stepChannel(['yok', 'araba', 42], 'araba', 1), 'araba', 'bilinmeyen kimlik atlanır');
  assert.equal(V.stepChannel(open, 'bilinmeyen', 1), 'araba', 'listede olmayan cur: ileri = ilk');
  assert.equal(V.stepChannel(open, 'bilinmeyen', -1), 'uzay', 'listede olmayan cur: geri = son');
});

test('stepChannel girdi listesini değiştirmez', () => {
  const open = ['araba', 'yagmur'];
  const copy = open.slice();
  V.stepChannel(open, 'araba', 1);
  assert.deepEqual(open, copy);
});

test('kanal kimlikleri ve kayıt biçimi aynı (tv.channel), 7 kanal', () => {
  assert.deepEqual(D.TV_CHANNELS.map((c) => c.id), ['araba', 'yagmur', 'uzay', 'akvaryum', 'test', 'sehir', 'ates']);
});

test('drawTv çerçeveye kanal sırasını (chIdx) geçirir; kanal yoksa -1', () => {
  const seen = [];
  const frame = { draw: (ctx, x, y, w, h, t, ci) => seen.push(ci), extraH: 0 };
  const { ctx } = fakeCtx();
  A.drawTv(ctx, 0, 0, 'uzay', 0, true, undefined, frame);
  A.drawTv(ctx, 0, 0, 'yok', 0, true, undefined, frame);
  assert.deepEqual(seen, [2, -1]);
});

test('eski TV kadranı: kanal değişince ibre konumu değişir; yeni nesil çizimde kadran yok (chIdx etkisiz)', () => {
  for (const id of ['tup', 'antenli']) {
    const f = TM.frame(id);
    const draw = (ci) => { const { ctx, rec } = fakeCtx(); f.draw(ctx, 0, 0, 64, 56, 0.2, ci); return rec.map(keyOf); };
    assert.notDeepEqual(draw(0), draw(3), `${id}: ibre kanal değişince aynı kaldı`);
    assert.deepEqual(draw(0), draw(0), `${id}: aynı kanal farklı çizim`);
  }
  for (const id of ['plazma', 'hologram']) {
    const f = TM.frame(id);
    const draw = (ci) => { const { ctx, rec } = fakeCtx(); f.draw(ctx, 0, 0, 64, 56, 0.2, ci); return rec.map(keyOf); };
    assert.deepEqual(draw(0), draw(5), `${id}: kumanda modelinde kadran çizilmemeli`);
  }
});

test('kadran ibresi tüm kanal sıralarında gövde içinde (panel kutusu 58..62)', () => {
  for (const id of ['tup', 'antenli']) {
    const f = TM.frame(id);
    for (let ci = 0; ci < D.TV_CHANNELS.length; ci++) {
      const { ctx, rec } = fakeCtx();
      f.draw(ctx, 0, 0, 64, 56, 0, ci);
      const pan = rec.filter((r) => r.x >= 58 && r.x + r.w <= 63 && r.y >= 0 && r.y + r.h <= 56);
      assert.ok(pan.length > 0, `${id} ci=${ci}: panel çizimi yok`);
      const b = TM.bounds(id);
      for (const r of rec) assert.ok(r.x >= b.left && r.y >= b.top && r.x + r.w <= b.right && r.y + r.h <= b.bottom, `${id} kutu dışı: ${keyOf(r)}`);
    }
  }
});

test('arayüz kaynağı: kanal adı listesi yok; kadran ve kumanda var; ok tuşları ve sağ tık/Shift', () => {
  const ui = read('src/ui/showroom/showroom-ui.js');
  assert.equal(ui.includes("class: 'vt-ch'"), false, 'kanal adı listesi hâlâ var');
  assert.equal(ui.includes("'data-k': 'ch:'"), false, 'kanal adı düğmeleri hâlâ var');
  assert.ok(ui.includes("'Kanal: '"), 'aria-label "Kanal: <ad>" yok');
  assert.ok(ui.includes("'KANAL '"), 'görünür "KANAL n/N" etiketi yok');
  assert.ok(ui.includes("e.key === 'ArrowRight'") && ui.includes("e.key === 'ArrowLeft'"), 'ok tuşları yok');
  assert.ok(ui.includes("'contextmenu'") && ui.includes('e.shiftKey'), 'sağ tık / Shift+tık yok');
  assert.ok(ui.includes('TM.control(v.show.tv.model)'), 'kontrol türü model kimliğinden seçilmiyor');
  assert.ok(ui.includes('V.stepChannel(') || ui.includes('.stepChannel(v.unlockedChannels'), 'kilitli kanal atlaması yok');
  const css = read('src/ui/showroom/showroom.css');
  assert.ok(css.includes('.vt-dial-knob') && /\.vt-dial-knob\s*\{[^}]*transition:\s*transform/.test(css), 'ibre dönüş geçişi yok');
  assert.ok(/prefers-reduced-motion[^}]*\{[^}]*\.vt-dial-knob\s*\{\s*transition:\s*none/.test(css), 'hareket azaltmada geçiş kapatılmamış');
});
