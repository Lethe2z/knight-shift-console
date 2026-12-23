'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Vitrin eşya ölçeği: cm tablosu kapsamı, sıralama, sovalye oranı, tam sayı ölçek, piksel sanatı, kayıtlı düzen.
const test = require('node:test');
const assert = require('node:assert/strict');
const SC = require('../src/ui/showroom/showroom-scale');
const D = require('../src/shared/showroom-data');
const U = require('../src/shared/showroom-utils');
// HD tanımları (Node'da globalThis.DCPropsHD'ye yazılır); çizim testleri için.
const HD_A = require('../src/ui/showroom/showroom-props-hd-a');
const HD_B = require('../src/ui/showroom/showroom-props-hd-b');
// Node'da hd-b kendi nesnesine yazar (tarayıcıda window.DCPropsHD); testte iki grup tek kayda birleştirilir.
globalThis.DCPropsHD = { defs: Object.assign({}, HD_A.defs, HD_B.defs) };
const A = require('../src/ui/showroom/showroom-art');

const IDS = D.PROPS.map((p) => p.id);

// Sahte ctx: yalnızca fillStyle ve fillRect; her çağrıyı kaydeder.
function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle }); },
  };
  return { ctx, rec };
}

test('cm tablosu her prop kimliğini kapsar ve fazlası yok', () => {
  assert.deepEqual(Object.keys(SC.CM).sort(), [...IDS].sort());
  for (const id of IDS) {
    const cm = SC.cmOf(id);
    assert.ok(Number.isFinite(cm) && cm > 0, `${id} cm geçersiz`);
    assert.ok(SC.targetPx(id) > 0, `${id} hedef piksel yok`);
    assert.ok(SC.scaleOf(id) > 0, `${id} ölçek yok`);
  }
  assert.equal(SC.cmOf('yok-boyle'), null);
  assert.equal(SC.scaleOf('yok-boyle'), null);
});

test('sovalye referansı: 170 cm, sahnede KNIGHT_PX piksel', () => {
  assert.equal(SC.KNIGHT_CM, 170);
  assert.ok(Math.abs(SC.pxOfCm(SC.KNIGHT_CM) - SC.KNIGHT_PX) < 1e-9);
});

test('gerçekçi sıra: kupa < kitap yığını < gitar < teleskop', () => {
  const px = (id) => SC.targetPx(id);
  assert.ok(px('kupa') < px('kitap'), 'kupa kitap yığınından büyük');
  assert.ok(px('kitap') < px('gitar'), 'kitap yığını gitardan büyük');
  assert.ok(px('gitar') < px('teleskop'), 'gitar teleskoptan büyük');
});

test('sovalye oranı: her eşya 0 < oran <= 1.5 (çarpan güvenlik sınırları içinde)', () => {
  for (const id of IDS) {
    const r = SC.ratioToKnight(id);
    assert.ok(r > 0 && r <= 1.5, `${id} oranı ${r}`);
    const p = SC.targetPx(id) / SC.KNIGHT_PX;
    assert.ok(p > 0.1 && p <= 1.5, `${id} piksel oranı ${p}`);
    const s = SC.scaleOf(id);
    assert.ok(s >= SC.SCALE_MIN && s <= SC.SCALE_MAX, `${id} çarpanı ${s} sınır dışı`);
  }
});

test('büyük eşyalar gerçek orana yakın: cm >= 60 için piksel/sovalye ile cm/170 farkı <= 0.12', () => {
  for (const id of IDS) {
    const cm = SC.cmOf(id);
    if (cm < 60) continue;
    const diff = Math.abs(SC.targetPx(id) / SC.KNIGHT_PX - SC.ratioToKnight(id));
    assert.ok(diff <= 0.12, `${id} orantı farkı ${diff.toFixed(3)}`);
  }
});

test('ölçekli boyut tam sayı, en az 1 piksel ve doğal boyutu aşmaz', () => {
  for (const p of D.PROPS) {
    const sd = SC.scaledDims(p.w, p.h, SC.scaleOf(p.id));
    assert.ok(Number.isInteger(sd.w) && Number.isInteger(sd.h), `${p.id} tam sayı değil`);
    assert.ok(sd.w >= 1 && sd.h >= 1, `${p.id} sıfır boyut`);
    assert.ok(sd.h <= p.h && sd.w <= p.w, `${p.id} doğal boyuttan büyük`);
  }
  assert.deepEqual(SC.scaledDims(10, 20, null), { w: 10, h: 20 });
  assert.equal(SC.scaledDims(NaN, 20, 1), null);
});

test('piksel sanatı: tam sayı koordinat, 1x1 kare, hex renk; eşya tabanı ayağa (ay) oturur', () => {
  // Renk: hex ya da HD parıltı için rgba(...) (ctx.globalAlpha kullanılmaz).
  const HEX = /^(?:#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})|rgba\([\d., ]+\))$/;
  for (const p of D.PROPS) {
    const { ctx, rec } = fakeCtx();
    A.drawPropAt(ctx, p.id, 100, 120, 0.4);
    assert.ok(rec.length > 0, `${p.id} çizmedi`);
    for (const r of rec) {
      assert.ok(Number.isInteger(r.x) && Number.isInteger(r.y), `${p.id} tam sayı değil`);
      assert.equal(r.w, 1);
      assert.equal(r.h, 1);
      assert.ok(HEX.test(r.c), `${p.id} renk ${r.c}`);
    }
    // Hiçbir piksel çapanın (ay) altına taşmaz: taban ay-1 satırında biter.
    const maxY = Math.max(...rec.map((r) => r.y));
    assert.ok(maxY <= 119, `${p.id} tabanın altına taştı (${maxY})`);
  }
});

test('çizilen yükseklik sırası: kupa < kitap < gitar < teleskop (piksel bbox)', () => {
  const bboxH = (id) => {
    const { ctx, rec } = fakeCtx();
    A.drawPropAt(ctx, id, 100, 120, 0);
    const ys = rec.map((r) => r.y);
    return Math.max(...ys) - Math.min(...ys) + 1;
  };
  // Kupa ile kitap yığını ~6 pikselde: piksel yuvarlaması nedeniyle en fazla 1 piksel fark tanınır.
  assert.ok(bboxH('kupa') <= bboxH('kitap') + 1, 'kupa kitaptan belirgin yüksek');
  assert.ok(bboxH('kitap') < bboxH('gitar'), 'kitap gitardan yüksek');
  assert.ok(bboxH('gitar') < bboxH('teleskop'), 'gitar teleskoptan yüksek');
});

test('kayıtlı vitrin düzeni (normalize) değişmedi: slot ve konum verisi aynen korunur', () => {
  const raw = {
    v: 1,
    show: {
      slots: { 'shelf-a': 'kupa', 'floor-a': 'teleskop' },
      pos: { kupa: { x: 44, y: 83 }, teleskop: { x: 60, y: 130 } },
    },
  };
  const st = U.sanitize(raw);
  assert.equal(st.show.slots['shelf-a'], 'kupa');
  assert.equal(st.show.slots['floor-a'], 'teleskop');
  assert.deepEqual(st.show.pos.kupa, { x: 44, y: 83 });
  assert.deepEqual(st.show.pos.teleskop, { x: 60, y: 130 });
});

test('yuva ve katalog verisi değişmedi (yalnız çizim boyutu değişir)', () => {
  // floor-b: 232 -> 240 (atari kabiniyle çakışmasın); kimlik aynı.
  // Diğer yuvalar aynen durur; yeni kimlik (wall-c, pencerenin sağı) yalnız ek olarak gelir.
  assert.deepEqual(D.SLOTS.filter((s) => s.id !== 'wall-c').map((s) => [s.id, s.ax, s.ay]), [
    ['wall-a', 50, 48], ['wall-b', 120, 48], ['shelf-a', 30, 83], ['shelf-b', 74, 83],
    ['shelf-c', 118, 83], ['floor-a', 30, 140], ['floor-b', 240, 140],
  ]);
  assert.deepEqual(D.SLOTS.map((s) => s.id).filter((id) => id === 'wall-c'), ['wall-c']);
  assert.equal(D.PROP_BY_ID.kupa.w, 28);
  assert.equal(D.PROP_BY_ID.kupa.h, 32);
});
