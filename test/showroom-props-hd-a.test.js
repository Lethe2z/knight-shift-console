'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// HD prop A grubu: ilk 11 prop kaydı, boyut tutarlılığı, kutu sınırı, detay ve animasyon kuralları.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../src/ui/showroom/showroom-props-hd-a');
const D = require('../src/shared/showroom-data');

const IDS = ['kitap', 'saksi', 'lamba', 'saat', 'kupa', 'gitar', 'radyo', 'kar-kuresi', 'isik-zinciri', 'kilic', 'lav-lambasi'];

// Sahte ctx: yalnızca fillStyle ve fillRect; her çağrıyı kaydeder.
function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle }); },
  };
  return { ctx, rec };
}

function draw(id, x, y, t) {
  const { ctx, rec } = fakeCtx();
  H.defs[id].draw(ctx, x, y, t);
  return rec;
}

const PROP = (id) => D.PROPS.find((p) => p.id === id);

test('11 prop kaydı var ve w/h/anim vitrin-data ile aynı', () => {
  for (const id of IDS) {
    const def = H.defs[id];
    assert.ok(def, `kayıt yok: ${id}`);
    assert.equal(typeof def.draw, 'function', `draw yok: ${id}`);
    const p = PROP(id);
    assert.ok(p, `vitrin-data'da yok: ${id}`);
    assert.equal(def.w, p.w, `w uyuşmuyor: ${id}`);
    assert.equal(def.h, p.h, `h uyuşmuyor: ${id}`);
    assert.equal(def.anim, p.anim, `anim uyuşmuyor: ${id}`);
  }
});

test('tüm çizimler kutu içinde, tamsayı koordinatlı, 1x1 fillRect', () => {
  const X = 50, Y = 80;
  for (const id of IDS) {
    const def = H.defs[id];
    const L = X - Math.floor(def.w / 2), T = Y - def.h;
    const rec = draw(id, X, Y, 2.5);
    assert.ok(rec.length > 0, `boş çizim: ${id}`);
    for (const r of rec) {
      assert.ok(Number.isInteger(r.x) && Number.isInteger(r.y), `ondalık koordinat: ${id}`);
      assert.equal(r.w, 1, `w!=1: ${id}`);
      assert.equal(r.h, 1, `h!=1: ${id}`);
      assert.ok(r.x >= L && r.x < L + def.w, `x kutu dışı: ${id} ${r.x}`);
      assert.ok(r.y >= T && r.y < T + def.h, `y kutu dışı: ${id} ${r.y}`);
      assert.equal(typeof r.c, 'string', `renk yok: ${id}`);
    }
  }
});

test('her prop yeterli detay: ≥200 farklı piksel ve ≥4 farklı renk', () => {
  for (const id of IDS) {
    const rec = draw(id, 50, 80, 0);
    const px = new Set(rec.map((r) => `${r.x},${r.y}`));
    const colors = new Set(rec.map((r) => r.c.replace(/rgba\(([^)]*)\)/, (m, v) => 'rgba' + v.split(',').slice(0, 3).join(','))));
    assert.ok(px.size >= 200, `${id}: yalnızca ${px.size} farklı piksel`);
    assert.ok(colors.size >= 4, `${id}: yalnızca ${colors.size} farklı renk`);
  }
});

test('aynı t ile çizim deterministik (Math.random yok)', () => {
  for (const id of IDS) {
    const a = JSON.stringify(draw(id, 50, 80, 7.25));
    const b = JSON.stringify(draw(id, 50, 80, 7.25));
    assert.equal(a, b, `${id} tekrarlanabilir değil`);
  }
});

test('anim:false proplarda t değişince çizim aynı', () => {
  for (const id of IDS) {
    if (H.defs[id].anim) continue;
    const a = JSON.stringify(draw(id, 50, 80, 0));
    const b = JSON.stringify(draw(id, 50, 80, 13.7));
    assert.equal(a, b, `${id} anim:false ama t'ye bağlı`);
  }
});

test('anim:true proplarda t değişince çizim değişir', () => {
  for (const id of IDS) {
    if (!H.defs[id].anim) continue;
    const a = JSON.stringify(draw(id, 50, 80, 0));
    const b = JSON.stringify(draw(id, 50, 80, 1));
    assert.notEqual(a, b, `${id} anim:true ama t'ye bağlı değil`);
  }
});
