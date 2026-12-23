'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const HD = require('../src/ui/showroom/showroom-props-hd-b');
const D = require('../src/shared/showroom-data');

const IDS = [
  'yay', 'dunya', 'neon', 'blaster', 'disko-topu', 'teleskop',
  'kristal', 'kum-saati', 'col-bayragi', 'isin-kilici', 'robot-yardimci',
];

// Sahte ctx: yalnızca fillStyle ve fillRect; her çağrıyı kaydeder.
function run(id, x, y, t) {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    fillRect: (px, py, w, h) => { rec.push({ x: px, y: py, w, h, c: ctx.fillStyle }); },
  };
  HD.defs[id].draw(ctx, x, y, t);
  return rec;
}

function pixelSet(rec) {
  const s = new Set();
  for (const r of rec) {
    for (let i = 0; i < r.w; i++) {
      for (let j = 0; j < r.h; j++) s.add((r.x + i) + ',' + (r.y + j));
    }
  }
  return s;
}

const X = 50, Y = 60;

test('a) 11 prop kaydı var ve her biri draw içerir', () => {
  for (const id of IDS) {
    const d = HD.defs[id];
    assert.ok(d, 'kayıt yok: ' + id);
    assert.equal(typeof d.draw, 'function', 'draw yok: ' + id);
    assert.equal(typeof d.anim, 'boolean', 'anim boolean değil: ' + id);
  }
  assert.deepEqual(Object.keys(HD.defs).sort(), [...IDS].sort());
});

test('b) w/h/anim vitrin-data ile aynı', () => {
  for (const id of IDS) {
    const p = D.PROP_BY_ID[id];
    assert.ok(p, 'vitrin-data prop yok: ' + id);
    assert.equal(HD.defs[id].w, p.w, 'w farklı: ' + id);
    assert.equal(HD.defs[id].h, p.h, 'h farklı: ' + id);
    assert.equal(HD.defs[id].anim, p.anim, 'anim farklı: ' + id);
  }
});

test('c) fillRect kutu içinde (x-w/2 .. x+w/2-1, y-h .. y-1)', () => {
  for (const id of IDS) {
    const { w, h } = HD.defs[id];
    const x0 = X - (w >> 1), y0 = Y - h;
    for (const t of [0, 0.5, 1.7, 3.9]) {
      for (const r of run(id, X, Y, t)) {
        assert.ok(r.w > 0 && r.h > 0, id + ': boş dikdörtgen');
        assert.ok(r.x >= x0 && r.y >= y0, id + ': kutu solu/üstü dışında ' + JSON.stringify(r));
        assert.ok(r.x + r.w <= x0 + w && r.y + r.h <= y0 + h, id + ': kutu dışına taşma ' + JSON.stringify(r));
        assert.ok(r.y + r.h <= Y, id + ': taban satırının altına taşma');
      }
    }
  }
});

test('d) tamsayı koordinat ve boyut', () => {
  for (const id of IDS) {
    for (const r of run(id, X, Y, 2.3)) {
      assert.ok(Number.isInteger(r.x) && Number.isInteger(r.y), id + ': ondalık x/y');
      assert.ok(Number.isInteger(r.w) && Number.isInteger(r.h), id + ': ondalık w/h');
    }
  }
});

test('e) en az 200 farklı piksel ve en az 4 renk', () => {
  for (const id of IDS) {
    const rec = run(id, X, Y, 0);
    const px = pixelSet(rec).size;
    const colors = new Set(rec.map((r) => r.c)).size;
    assert.ok(px >= 200, id + ': yalnızca ' + px + ' piksel');
    assert.ok(colors >= 4, id + ': yalnızca ' + colors + ' renk');
  }
});

test('f) deterministik: aynı t aynı çıktı', () => {
  for (const id of IDS) {
    assert.deepEqual(run(id, X, Y, 1.3), run(id, X, Y, 1.3), id + ': sonuç değişti');
  }
});

test('g) anim:false olanlar t\'den bağımsız', () => {
  for (const id of IDS) {
    if (HD.defs[id].anim) continue;
    assert.deepEqual(run(id, X, Y, 0), run(id, X, Y, 1.7), id + ': anim:false ama t\'ye bağlı');
  }
});

test('h) anim:true olanlar t ile değişiyor', () => {
  for (const id of IDS) {
    if (!HD.defs[id].anim) continue;
    const seen = new Set();
    for (let k = 0; k <= 20; k++) seen.add(JSON.stringify(run(id, X, Y, k * 0.1)));
    assert.ok(seen.size > 1, id + ': anim:true ama t ile hiç değişmiyor');
  }
});

test('i) kaynak dosyada Math.random ve innerHTML yok', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/showroom/showroom-props-hd-b.js'), 'utf8');
  assert.equal(/Math\.random/.test(src), false);
  assert.equal(/innerHTML/.test(src), false);
});
