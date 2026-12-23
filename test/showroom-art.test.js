'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../src/ui/showroom/showroom-art');
const D = require('../src/shared/showroom-data');

// Sahte ctx: yalnızca fillStyle ve fillRect; her çağrıyı kaydeder.
function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle }); },
  };
  return { ctx, rec };
}

function insideBox(r, x0, y0, w0, h0) {
  return r.w > 0 && r.h > 0 && r.x >= x0 && r.y >= y0 && r.x + r.w <= x0 + w0 && r.y + r.h <= y0 + h0;
}

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

// TV çerçevesinin sabit renkleri (showroom-art.js drawTv gövde/sehpa çizimi).
const FRAME = new Set(['#2b2b33', '#4a4a56', '#3a3a46', '#1a1a20', '#6a4a2a', '#8a6a3a', '#4a3018', '#0b0b10']);

test('a) 22 prop: t=0 ve t=1.7 çizer, tüm kayıtlar kutu içinde', () => {
  assert.equal(A.PROP_IDS.length, 22);
  assert.equal(D.PROPS.length, 22);
  for (const p of D.PROPS) {
    for (const t of [0, 1.7]) {
      const { ctx, rec } = fakeCtx();
      A.drawProp(ctx, p.id, 5, 7, t);
      assert.ok(rec.length > 0, `${p.id} t=${t} hiç çizmedi`);
      for (const r of rec) {
        assert.ok(insideBox(r, 5, 7, p.w, p.h), `${p.id} t=${t} kutu dışı: ${JSON.stringify(r)}`);
      }
    }
  }
});

test('b) prop: aynı t iki kez birebir aynı; anim:true t=0 ≠ t=1.7; anim:false sabit', () => {
  for (const p of D.PROPS) {
    const a1 = fakeCtx(), a2 = fakeCtx();
    A.drawProp(a1.ctx, p.id, 0, 0, 0.9);
    A.drawProp(a2.ctx, p.id, 0, 0, 0.9);
    assert.deepEqual(a1.rec, a2.rec, `${p.id} aynı t farklı kayıt`);

    // Küçültülmüş eşyada (showroom-scale.js) bazı kareler piksel düzeyinde aynı kalabilir: animasyonlu eşyanın
    // birkaç t değerinden en az birinde kayıt değişmeli; statik eşya hiçbirinde değişmemeli.
    const z = fakeCtx();
    A.drawProp(z.ctx, p.id, 0, 0, 0);
    const changed = [0.5, 1.0, 1.7, 2.3, 3.1].some((tt) => {
      const s = fakeCtx();
      A.drawProp(s.ctx, p.id, 0, 0, tt);
      return JSON.stringify(z.rec) !== JSON.stringify(s.rec);
    });
    if (p.anim) assert.ok(changed, `${p.id} animasyonlu ama t'ye duyarsız`);
    else assert.ok(!changed, `${p.id} statik ama t'ye bağlı`);
  }
});

test('c) çiçek: 12 tür x 4 aşama x 6 rot, kutu 16x26 içinde ve >0 çizim; rot 0 ≠ rot 1.2', () => {
  const rots = [0, 0.3, 0.5, 0.8, 1, 1.2];
  assert.equal(D.SPECIES.length, 12);
  assert.deepEqual(A.FLOWER_SIZE, { w: 16, h: 26 });
  for (const sp of D.SPECIES) {
    for (let stage = 0; stage <= 3; stage++) {
      for (const rot of rots) {
        const { ctx, rec } = fakeCtx();
        A.drawFlower(ctx, 3, 4, sp.id, stage, rot, 1.7);
        assert.ok(rec.length > 0, `${sp.id} s${stage} r${rot} çizmedi`);
        for (const r of rec) {
          assert.ok(insideBox(r, 3, 4, 16, 26), `${sp.id} s${stage} r${rot} kutu dışı: ${JSON.stringify(r)}`);
        }
      }
      if (stage >= 1) {
        const canli = fakeCtx(), olu = fakeCtx();
        A.drawFlower(canli.ctx, 0, 0, sp.id, stage, 0, 0);
        A.drawFlower(olu.ctx, 0, 0, sp.id, stage, 1.2, 0);
        assert.notDeepEqual(canli.rec, olu.rec, `${sp.id} s${stage}: rot 0 ve 1.2 aynı`);
      }
    }
  }
});

test('c2) çiçek: aynı (t, rot, stage) birebir aynı kare; kesik çiçek 8x16 içinde', () => {
  for (const sp of D.SPECIES) {
    const a = fakeCtx(), b = fakeCtx();
    A.drawFlower(a.ctx, 0, 0, sp.id, 3, 0.5, 2.2);
    A.drawFlower(b.ctx, 0, 0, sp.id, 3, 0.5, 2.2);
    assert.deepEqual(a.rec, b.rec);

    const c = fakeCtx();
    A.drawCutFlower(c.ctx, 2, 3, sp.id);
    assert.ok(c.rec.length > 0, `${sp.id} kesik çiçek çizmedi`);
    for (const r of c.rec) assert.ok(insideBox(r, 2, 3, 8, 16), `${sp.id} kesik kutu dışı`);
  }
});

test('d) TV: 7 kanal, ekran içeriği ekran kutusunda; açıkta kare değişir, kapalıda sabit', () => {
  const S = D.TV_POS.screen;
  assert.equal(D.TV_CHANNELS.length, 7);
  for (const ch of D.TV_CHANNELS) {
    const on0 = fakeCtx(), on1 = fakeCtx();
    A.drawTv(on0.ctx, 0, 0, ch.id, 0, true);
    A.drawTv(on1.ctx, 0, 0, ch.id, 1.7, true);
    for (const rec of [on0.rec, on1.rec]) {
      assert.ok(rec.length > 0, `${ch.id} çizmedi`);
      for (const r of rec) {
        assert.ok(insideBox(r, 0, 0, D.TV_POS.w, D.TV_POS.h), `${ch.id} TV kutusu dışı`);
        // Ekran dışındaki her kayıt çerçeve rengi olmalı; ekran içeriği ekran kutusunda kalır.
        const inScreen = insideBox(r, S.x, S.y, S.w, S.h);
        if (!inScreen) assert.ok(FRAME.has(r.c), `${ch.id} ekran dışına içerik taştı: ${JSON.stringify(r)}`);
      }
    }
    assert.notDeepEqual(on0.rec, on1.rec, `${ch.id} t=0 ve t=1.7 aynı kare`);
  }
  const off0 = fakeCtx(), off1 = fakeCtx();
  A.drawTv(off0.ctx, 0, 0, 'araba', 0, false);
  A.drawTv(off1.ctx, 0, 0, 'araba', 1.7, false);
  assert.deepEqual(off0.rec, off1.rec, 'kapalı ekran t\'ye bağlı');
  // Bilinmeyen kanal: statik gürültü, yine ekran kutusunda
  const unk = fakeCtx();
  A.drawTv(unk.ctx, 0, 0, 'yok-boyle-kanal', 0.5, true);
  for (const r of unk.rec) if (!insideBox(r, S.x, S.y, S.w, S.h)) assert.ok(FRAME.has(r.c));
});

test('e) oda 256x144 içinde çizilir', () => {
  const { ctx, rec } = fakeCtx();
  A.drawRoom(ctx, { wall: '#112233', wall2: '#223344', floor: '#445566', floor2: '#556677', trim: '#000000', shelf: '#884400', shadow: '#111111' });
  assert.ok(rec.length > 0);
  for (const r of rec) assert.ok(insideBox(r, 0, 0, D.SCENE.w, D.SCENE.h), `oda kutu dışı: ${JSON.stringify(r)}`);
  // Eksik / hatalı renk alanları varsayılanla çizilir
  const d = fakeCtx();
  A.drawRoom(d.ctx, { wall: 'gecersiz' });
  assert.ok(d.rec.length > 0);
});

test('f) tüm çizimlerde fillStyle # ile başlayan 3/6 haneli hex', () => {
  const all = [];
  for (const p of D.PROPS) {
    for (const t of [0, 1.7]) { const c = fakeCtx(); A.drawProp(c.ctx, p.id, 0, 0, t); all.push(...c.rec); }
  }
  for (const sp of D.SPECIES) {
    for (let s = 0; s <= 3; s++) { const c = fakeCtx(); A.drawFlower(c.ctx, 0, 0, sp.id, s, 0.9, 1.1); all.push(...c.rec); }
    const c = fakeCtx(); A.drawCutFlower(c.ctx, 0, 0, sp.id); all.push(...c.rec);
  }
  for (const ch of D.TV_CHANNELS) { const c = fakeCtx(); A.drawTv(c.ctx, 0, 0, ch.id, 1.7, true); all.push(...c.rec); }
  const c = fakeCtx(); A.drawRoom(c.ctx); all.push(...c.rec);
  for (const r of all) assert.ok(HEX_RE.test(r.c), `geçersiz renk: ${r.c}`);
});

test('g) kaynak: Math.random yok, innerHTML/DOM yok', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/showroom/showroom-art.js'), 'utf8');
  assert.equal(src.includes('Math.random'), false);
  assert.equal(src.includes('innerHTML'), false);
  assert.equal(src.includes('document.'), false);
});

// Tema propları (kum saati, çöl bayrağı, ışın kılıcı, robot yardımcı): her biri kendi kutusunda çizer.
test('h) yeni 4 prop: seviye, yuva türü, animasyon bayrağı ve kendi kutusunda çizim', () => {
  // Boyutlar props ajanlarınca değişebilir: kutu her zaman katalogdan (PROP_BY_ID) okunur.
  const NEW = [
    { id: 'kum-saati', kind: 'shelf', level: 27 },
    { id: 'col-bayragi', kind: 'wall', level: 28 },
    { id: 'isin-kilici', kind: 'floor', level: 29 },
    { id: 'robot-yardimci', kind: 'floor', level: 30 },
  ];
  for (const e of NEW) {
    const p = D.PROP_BY_ID[e.id];
    assert.ok(p, `${e.id} katalogda yok`);
    assert.equal(p.level, e.level);
    assert.equal(p.kind, e.kind);
    assert.ok(p.w > 0 && p.h > 0, `${e.id} boyutu geçersiz`);
    assert.equal(p.anim, true);
    const a = fakeCtx(), b = fakeCtx();
    A.drawProp(a.ctx, e.id, 5, 7, 0.4);
    A.drawProp(b.ctx, e.id, 5, 7, 0.4);
    assert.ok(a.rec.length > 0, `${e.id} çizmedi`);
    assert.deepEqual(a.rec, b.rec, `${e.id} deterministik değil`);
    for (const r of a.rec) assert.ok(insideBox(r, 5, 7, p.w, p.h), `${e.id} kutu dışı`);
    const z = fakeCtx();
    A.drawProp(z.ctx, e.id, 0, 0, 0);
    const moved = [0.5, 1.0, 1.7, 2.3, 3.1].some((tt) => {
      const s = fakeCtx();
      A.drawProp(s.ctx, e.id, 0, 0, tt);
      return JSON.stringify(z.rec) !== JSON.stringify(s.rec);
    });
    assert.ok(moved, `${e.id} animasyonsuz`);
  }
  // Seviye tablosu: 27-30 arası yeni açılışlar, kimlikler benzersiz
  assert.equal(new Set(D.PROPS.map((p) => p.id)).size, D.PROPS.length);
});
