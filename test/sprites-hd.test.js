'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// skins-acc.js tarayıcıda window.DCSkinAcc açar; Node'da sprites-hd bunu globalThis üzerinden okur.
const A = require('../skins-acc.js');
globalThis.DCSkinAcc = A;
const KN = require('../skins-knight.js').knight;
const CH = require('../skins-chicken.js').chicken;
const H = require('../sprites-hd.js');

const SIZES = [48, 32];
const WHO = ['knight', 'chicken'];
const MARGIN = 8; // aksesuar tepe taşması için tolerans (ızgara dışı en çok birkaç piksel)

// Sahte bağlam: fillRect çağrılarını kaydeder; sınır dışı çizimi de yakalanır.
function fakeCtx() {
  const calls = [];
  const ctx = { fillStyle: '', calls };
  ctx.fillRect = (x, y, w, h) => calls.push([ctx.fillStyle, x, y, w, h]);
  return ctx;
}
function bodyPal(who) { return H.resolve(who, { skin: null }, null).pal; }
// Tek tip ızgara koordinatı kontrolü (x,y çizim listesinin hücreleri).
function inBox(list, size, m) {
  return list.every((p) => p.x >= -m && p.y >= -m && p.x < size + m && p.y < size + m);
}
function sig(list) { return list.map((p) => p.x + ',' + p.y + ':' + p.c).join('|'); }

test('kaynak veri: her kare 4, sprite satırları dolu ve mascots.js ile birebir (drift)', () => {
  const fs = require('node:fs');
  const mascotsText = fs.readFileSync(path.join(__dirname, '..', 'mascots.js'), 'utf8');
  const S = H.SRC;
  assert.equal(S.KN_LEGS.length, H.FRAMES);
  assert.equal(S.CH_LEGS.length, H.FRAMES);
  for (const row of [...S.KN_TOP, ...S.KN_LEGS.flat(), ...S.CH_HEAD, ...S.CH_BODY, ...S.CH_LEGS.flat(), ...S.CH_CYBER]) {
    assert.ok(mascotsText.includes(`'${row}'`), `mascots.js'te satır yok: ${row}`);
  }
  assert.ok(mascotsText.includes('[2, 1, 0, 1]'), 'HEAD_BOB mascots.js ile aynı değil');
  assert.equal(S.HEAD_BOB.length, H.FRAMES);
});

test('türev: her kaynak kare N×N bloğa yazılır; gövde = büyütülmüş kaynak (kontur hariç)', () => {
  for (const who of WHO) {
    for (const size of SIZES) {
      const n = size === 32 ? 2 : 3;
      const A = H.SRC.ANCHOR[who];
      const pal = bodyPal(who);
      for (let f = 0; f < 4; f++) {
        const cells = [...H.sourceCells(who, f, {}, pal, null, false).values()];
        const exp = new Set();
        const axHi = Math.round(A.ax * n);
        for (const c of cells) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          exp.add((c.c * n - axHi + j) + ',' + ((c.r - A.bot - 1) * n + i));
        }
        const body = H.render(who, size, { frame: f }, pal, null).filter((p) => p.c !== H.OUT);
        const got = new Set(body.map((p) => p.x + ',' + p.y));
        assert.equal(got.size, exp.size, `${who}/${size}/${f} blok sayısı`);
        for (const k of exp) assert.ok(got.has(k), `${who}/${size}/${f} eksik blok ${k}`);
      }
    }
  }
});

test('ölçü: şövalye 11×17 kaynak (N=3: 33×51), tavuk 9×9 kaynak; aksesuarsız', () => {
  const span = (list) => {
    const xs = list.filter((p) => p.c !== H.OUT).map((p) => p.x);
    const ys = list.filter((p) => p.c !== H.OUT).map((p) => p.y);
    return { w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 };
  };
  for (let f = 0; f < 4; f++) {
    const k = span(H.render('knight', 48, { frame: f }, bodyPal('knight'), null));
    assert.equal(k.h, 17 * 3, `şövalye yüksekliği ${k.h}`);
    assert.ok(k.w >= 9 * 3 && k.w <= 11 * 3, `şövalye genişliği ${k.w}`);
    const c = span(H.render('chicken', 48, { frame: f }, bodyPal('chicken'), null));
    assert.equal(c.h, 9 * 3, `tavuk yüksekliği ${c.h}`);
    assert.ok(c.h < k.h, 'tavuk şövalyeden kısa');
  }
  const ks = span(H.render('knight', 32, { frame: 0 }, bodyPal('knight'), null));
  assert.equal(ks.h, 17 * 2);
});

test('glif kapsamı: kaynaktaki her karakter palette renge çözülür (K yalnız doom)', () => {
  const S = H.SRC;
  const kn = [...S.KN_TOP, ...S.KN_LEGS.flat()];
  const ch = [...S.CH_HEAD, ...S.CH_BODY, ...S.CH_LEGS.flat()];
  for (const row of kn) for (const c of row) if (c !== '.') assert.ok(bodyPal('knight')[c], `knight '${c}' yok`);
  for (const row of ch) for (const c of row) if (c !== '.') assert.ok(bodyPal('chicken')[c], `chicken '${c}' yok`);
  const doom = H.basePal('chicken', null, 'doom');
  for (const row of S.CH_CYBER) for (const c of row) if (c !== '.') assert.ok(doom[c], `doom '${c}' yok`);
});

test('kontur: her konturlu piksel dolu bir hücreye komşu, gövde hücresiyle çakışmaz', () => {
  for (const size of SIZES) {
    for (const who of WHO) {
      const list = H.render(who, size, { frame: 1, bob: true }, bodyPal(who), null);
      const body = list.filter((p) => p.c !== H.OUT);
      const outs = list.filter((p) => p.c === H.OUT);
      assert.ok(outs.length > 0, `${size}/${who} kontur yok`);
      const occ = new Set(body.map((p) => p.x + ',' + p.y));
      for (const o of outs) {
        assert.ok(!occ.has(o.x + ',' + o.y), 'kontur gövdenin içine girdi');
        const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].some((d) => occ.has((o.x + d[0]) + ',' + (o.y + d[1])));
        assert.ok(nb, 'kontur bir dolu hücreye komşu değil');
      }
    }
  }
});

test('60 skin (30 şövalye + 30 tavuk) hata atmadan çizilir; paletleri birbirinden farklı', () => {
  for (const who of WHO) {
    const list = who === 'chicken' ? CH : KN;
    assert.equal(list.length, 30);
    const sigs = new Set();
    for (const sk of list) {
      for (const size of SIZES) {
        const ctx = fakeCtx();
        const n = H.draw(ctx, who, sk.id, 60, 96, { size, frame: 2, bob: true, skin: sk });
        assert.ok(n > 0, `${who}/${sk.id}/${size} çizim yok`);
        assert.ok(ctx.calls.length >= n, 'fillRect sayısı çizim listesiyle uyuşmuyor');
      }
      if (sk.acc) assert.ok(A.ACC[sk.acc] && A.ACC[sk.acc][who], `${sk.id}: aksesuar ${sk.acc} yok`);
      const pal = H.resolve(who, { skin: sk }, null).pal;
      sigs.add(JSON.stringify(Object.keys(pal).sort().map((k) => [k, pal[k]])));
    }
    assert.equal(sigs.size, 30, `${who}: palet imzaları farklı olmalı`);
  }
});

test('aksesuarlar: 26 aksesuarın tamamı iki karakter ve iki boyutta çizilir, taşma sınırlı', () => {
  for (const id of A.IDS) {
    for (const who of WHO) {
      for (const size of SIZES) {
        const sk = { id: 'test', pal: {}, acc: id, accPal: { a: '#ff0000', b: '#00ff00', c: '#0000ff', d: '#ffff00' } };
        const list = H.render(who, size, { frame: 0 }, bodyPal(who), H.accBySkin(who, sk, null));
        assert.ok(list.length > 0);
        const n = size === 32 ? 2 : 3;
        // Aksesuar, kaynak ızgarasında ±6 hücre ve tepede en çok 6 hücre taşabilir.
        assert.ok(list.every((p) => p.x >= -12 * n - MARGIN && p.x <= 12 * n + MARGIN), `${id}/${who}/${size} yatay taşma`);
        assert.ok(list.every((p) => p.y >= -(17 + 6) * n - MARGIN && p.y <= MARGIN), `${id}/${who}/${size} dikey taşma`);
      }
    }
  }
});

test('determinizm: aynı giriş aynı çizim çağrılarını üretir', () => {
  const a = fakeCtx(), b = fakeCtx();
  const o = { size: 48, frame: 3, t: 1.25, bob: true, breath: false };
  H.draw(a, 'knight', null, 40, 60, Object.assign({}, o, { skin: KN[5] }));
  H.draw(b, 'knight', null, 40, 60, Object.assign({}, o, { skin: KN[5] }));
  assert.deepEqual(a.calls, b.calls);
  const c = fakeCtx(), d = fakeCtx();
  H.draw(c, 'chicken', null, 40, 60, { size: 32, frame: 1, bob: true, skin: CH[7] });
  H.draw(d, 'chicken', null, 40, 60, { size: 32, frame: 1, bob: true, skin: CH[7] });
  assert.deepEqual(c.calls, d.calls);
});

test('azaltılmış hareket: kafa sallanması ve nefes yok (bob/breath yok sayılır)', () => {
  for (const who of WHO) {
    const still = sig(H.render(who, 48, { frame: 1, bob: false, breath: false }, bodyPal(who), null));
    const moved = sig(H.render(who, 48, { frame: 1, bob: true, breath: true, reduced: true }, bodyPal(who), null));
    assert.equal(moved, still, `${who}: reduced motion'da hareket var`);
    const live = sig(H.render(who, 48, { frame: 1, bob: true }, bodyPal(who), null));
    assert.notEqual(live, still, `${who}: bob açıkken değişmeli`);
  }
});

test('flip: gövde kendi merkezi etrafında aynalanır (kutu sınırları üzerinden)', () => {
  for (const who of WHO) {
    const base = H.render(who, 48, { frame: 0 }, bodyPal(who), null).filter((p) => p.c !== H.OUT);
    const fl = H.render(who, 48, { frame: 0, flip: true }, bodyPal(who), null).filter((p) => p.c !== H.OUT);
    // Ayna sabiti: sütun c -> M - c; piksel x -> s - x, s = M*n - 2*axHi + n - 1.
    const n = 3, A = H.SRC.ANCHOR[who];
    const M = Math.round(2 * A.ax) - 1;
    const s = M * n - 2 * Math.round(A.ax * n) + n - 1;
    // Konum eşleşir; ton eşleşmez (ışık sol-üstten sabit kalır, kenar vurguları yer değiştirir).
    const mir = new Set(base.map((p) => (s - p.x) + ',' + p.y));
    assert.equal(fl.length, base.length);
    for (const p of fl) assert.ok(mir.has(p.x + ',' + p.y), `${who}: ayna konumu eşleşmedi`);
  }
});

test('karakter kareleri: 4 bacak karesi birbirinden farklı (yürüyüş)', () => {
  for (const who of WHO) {
    const frames = [0, 1, 2, 3].map((f) => sig(H.render(who, 48, { frame: f, bob: true }, bodyPal(who), null)));
    assert.equal(new Set(frames).size, 4, `${who}: 4 kare aynı`);
  }
});

test('kostüm: doom ve xmas skin paletini ezmez, doom tavuk vizörü çizilir', () => {
  const sk = KN.find((s) => s.id === 'gumus-ay');
  const doomPal = H.basePal('knight', sk, 'doom');
  assert.equal(doomPal.H, '#3f7a3a', 'doom şövalye paleti');
  const plainPal = H.basePal('knight', sk, null);
  assert.equal(plainPal.H, sk.pal.H, 'skin paleti uygulanmalı');
  const xmasPal = H.basePal('knight', sk, 'xmas');
  assert.equal(xmasPal.H, '#bec3cd', 'xmas skin paletini ezmez');
  const chDoom = H.basePal('chicken', null, 'doom');
  assert.equal(chDoom.K, '#1a1416');
  const normal = sig(H.render('chicken', 48, { frame: 0 }, H.basePal('chicken', null, null), null));
  const doom = sig(H.render('chicken', 48, { frame: 0, costume: 'doom' }, chDoom, null));
  assert.notEqual(doom, normal, 'doom vizörü çizilmeli');
});

test('headless: şövalye kafası çizilmez', () => {
  const full = H.render('knight', 48, { frame: 0 }, bodyPal('knight'), null).length;
  const headless = H.render('knight', 48, { frame: 0, headless: true }, bodyPal('knight'), null).length;
  assert.ok(headless < full);
});

test('shade / light: geçerli hex döner; shade koyulaştırır, light aydınlatır', () => {
  const mid = '#4a7fb0';
  const s = H.shade(mid), l = H.light(mid);
  assert.match(s, /^#[0-9a-f]{6}$/);
  assert.match(l, /^#[0-9a-f]{6}$/);
  const lum = (hex) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
  assert.ok(lum(s) < lum(mid));
  assert.ok(lum(l) > lum(mid));
  assert.equal(H.shade('nope'), 'nope', 'geçersiz renk değişmez');
});

test('32 px boyutu: çizim hata atmaz ve ızgara sınırında kalır', () => {
  for (const who of WHO) {
    for (let frame = 0; frame < 4; frame++) {
      const list = H.render(who, 32, { frame, bob: true, breath: true }, bodyPal(who), null);
      assert.ok(list.length > 0, `${who}/32/${frame} çizim yok`);
      const ys = list.map((p) => p.y);
      assert.ok(Math.max(...ys) <= 1, `${who}/32/${frame} alt-orta noktanın altına taştı`);
      assert.ok(Math.min(...ys) >= -40, `${who}/32/${frame} tepe taşması`);
    }
  }
});

test('ultima kostümü: skin korunur, yalnız tema anahtarları (T, P, p, G, B, O) uyarlanır', () => {
  const sk = KN.find((s) => s.id === 'gumus-ay');
  const plain = H.basePal('knight', sk, null);
  const ult = H.basePal('knight', sk, 'ultima');
  // Tema dışındaki skin anahtarları aynen kalır (skin kimliği).
  for (const k of ['H', 'h', 'V', 'L', 'l', 'F']) assert.equal(ult[k], plain[k], `ultima ${k} anahtarını ezmemeli`);
  assert.equal(ult.T, H.ULT.emerald, 'tabard zümrüt');
  assert.equal(ult.G, H.ULT.gold, 'altın detay');
  assert.equal(ult.B, H.ULT.bordo, 'bordo kenar');
  const cu = H.basePal('chicken', null, 'ultima');
  const cp = H.basePal('chicken', null, null);
  assert.equal(cu.O, H.ULT.gold, 'tavuk altın yaka');
  assert.equal(cu.R, cp.R, 'tavuk skin kırmızısı korunur');
});

test('ultima: 60 skin imzaları birbirinden farklı kalır ve hata atmadan çizilir', () => {
  for (const who of WHO) {
    const list = who === 'chicken' ? CH : KN;
    const sigs = new Set();
    for (const sk of list) {
      for (const size of SIZES) {
        const ctx = fakeCtx();
        const n = H.draw(ctx, who, sk.id, 60, 96, { size, frame: 2, bob: true, costume: 'ultima', skin: sk });
        assert.ok(n > 0, `${who}/${sk.id}/${size} ultima çizim yok`);
      }
      sigs.add(JSON.stringify(Object.keys(H.basePal(who, sk, 'ultima')).sort().map((k) => [k, H.basePal(who, sk, 'ultima')[k]])));
    }
    assert.equal(sigs.size, 30, `${who}: ultima palet imzaları farklı olmalı`);
  }
});

test('ultima: skin aksesuarı korunur (doom/xmas gibi null olmaz)', () => {
  const sk = KN.find((s) => s.acc);
  assert.ok(sk, 'aksesuarlı şövalye skini yok');
  const acc = H.accBySkin('knight', sk, 'ultima');
  assert.ok(acc && Array.isArray(acc.rows), 'ultima aksesuarı null olmamalı');
  assert.equal(H.accBySkin('knight', sk, 'doom'), null, 'doom aksesuarı yok sayar');
  assert.equal(H.accBySkin('knight', sk, 'xmas'), null, 'xmas aksesuarı yok sayar');
});

test('ultima: tavuk altın yaka/parıltı çizilir, 48 ve 32 sınırda kalır, sinir değerleri geçerli', () => {
  const pal = H.basePal('chicken', null, 'ultima');
  for (const size of SIZES) {
    for (let frame = 0; frame < 4; frame++) {
      const list = H.render('chicken', size, { frame, bob: true, costume: 'ultima' }, pal, null);
      // Çizilen altın, sıcak kaymadan geçtiği için warmHex(ULT.gold) ile karşılaştırılır.
      // Ton ailesi: ana, vurgu, gölge (blok içi 3 ton). N=2'de ince yaka tamamen vurgu/gölge olabilir.
      const g0 = H.warmHex(H.ULT.gold, H.ULT_WARM);
      const fam = new Set([g0, H.light(g0, 0.12), H.shade(g0, 0.12)]);
      const gold = list.filter((p) => fam.has(p.c));
      assert.ok(gold.length >= 4, `${size}/${frame} altın yaka/parıltı yok`);
    }
  }
  const knight = H.basePal('knight', null, 'ultima');
  for (const size of SIZES) {
    const list = H.render('knight', size, { frame: 1, bob: true, costume: 'ultima' }, knight, null);
    assert.ok(list.some((p) => p.c === H.ULT.bordo), `${size} şövalye bordo tabard kenarı yok`);
  }
});

test('ultima: determinizm ve sıcak kayma yalnız açık tonlarda (koyu ton değişmez)', () => {
  const pal = H.basePal('knight', KN[5], 'ultima');
  const a = fakeCtx(), b = fakeCtx();
  const o = { size: 48, frame: 3, bob: true, costume: 'ultima', skin: KN[5] };
  H.draw(a, 'knight', null, 40, 60, o);
  H.draw(b, 'knight', null, 40, 60, o);
  assert.deepEqual(a.calls, b.calls);
  assert.equal(H.warmHex('#101010', 6), '#101010', 'koyu ton sıcaklanmaz');
  const w = H.warmHex('#f2eee4', 6);
  assert.match(w, /^#[0-9a-f]{6}$/);
  assert.ok(parseInt(w.slice(5, 7), 16) < parseInt('e4', 16), 'açık ton maviden kısılır');
  assert.equal(H.light('#4a7fb0', null, 0), H.light('#4a7fb0'), 'warm=0 eski davranış');
  assert.notEqual(H.light('#f2eee4', null, 6), H.light('#f2eee4'), 'warm açıkken fark oluşur');
  assert.ok(pal.H);
});

test('tavuk gözü: her kare + bob + skin kombinasyonunda kaynakta tek E; HD çıktıda göz tek blok', () => {
  const n = 3;
  const A = H.SRC.ANCHOR.chicken;
  const skins = [null, ...CH.slice(0, 6)];
  for (let f = 0; f < 4; f++) {
    for (const bob of [false, true]) {
      for (const sk of skins) {
        const acc = sk && sk.acc ? H.accBySkin('chicken', sk, null) : null;
        const pal = H.resolve('chicken', { skin: sk || undefined }, null).pal;
        const eyes = [...H.sourceCells('chicken', f, {}, pal, acc, bob).values()].filter((c) => c.ch === 'E');
        assert.equal(eyes.length, 1, `kare ${f} bob ${bob} skin ${sk && sk.id}: E sayısı ${eyes.length}`);
        // HD: göz bloğu tek ve bitişik (n×n) olmalı.
        const e = eyes[0];
        const axHi = Math.round(A.ax * n);
        const x0 = e.c * n - axHi, y0 = (e.r - A.bot - 1) * n;
        const list = H.render('chicken', 48, { frame: f, bob }, pal, acc);
        const eyeKeys = new Set();
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) eyeKeys.add((x0 + j) + ',' + (y0 + i));
        const hit = list.filter((p) => eyeKeys.has(p.x + ',' + p.y));
        assert.equal(hit.length, n * n, `kare ${f}: göz bloğu ${hit.length} piksel`);
      }
    }
  }
});

test('compare ve strip: geliştirici yardımcıları hata atmadan çizer, kare sayısı 5', () => {
  const calls = [];
  const ctx = { fillStyle: '', fillRect: (x, y) => calls.push([x, y]) };
  const cmp = H.compare(ctx, 'knight', null, 60, 60, { size: 48 });
  assert.ok(cmp.orig > 0 && cmp.hd > 0);
  const st = H.strip(ctx, 'chicken', null, 10, 60, { size: 32 });
  assert.equal(st.frames, 5);
  assert.ok(st.orig > 0 && st.hd > 0);
});

test('kılıç: blok sayısı = N² × orijinal uzunluk (bıçak), kabza ve siper ayrı', () => {
  for (const size of SIZES) {
    const n = size === 32 ? 2 : 3;
    for (const [mode, t, len] of [['idle', 0, 8], ['dance', 0.3, 8], ['run', 0, 9], ['run', 0.31, 10], ['run', 0.5, 9]]) {
      const src = H.swordSource(mode, t);
      const blades = src.filter((s) => s.kind === 'blade');
      assert.equal(blades.length, len, `${mode}/${t} bıçak adımı (orijinal len)`);
      // Eğik açıda yuvarlama iki adımı aynı ızgara hücresine düşürebilir (orijinal drawSword de aynı hücreyi
      // iki kez çizer). Beklenen: ayrık bıçak hücresi × N².
      const distinct = new Set(blades.map((s) => s.x + ',' + s.y)).size;
      assert.ok(distinct >= len - 2 && distinct <= len, `${mode}/${t} ayrık hücre ${distinct}`);
      const ctx = fakeCtx();
      H.drawSword(ctx, 100, 100, mode, t, { size });
      const bladeBlocks = ctx.calls.filter((c) => c[0] === H.SW.blade || c[0] === H.SW.bladeHi);
      assert.equal(new Set(bladeBlocks.map((c) => c[1] + ',' + c[2])).size, n * n * distinct, `${size}/${mode}/${t} bıçak pikseli`);
    }
  }
});

test('kılıç açısı: orijinal drawSword kuralı (idle 0.17/8, run 3 faz, dance)', () => {
  assert.deepEqual(H.swordGeom('idle', 5), { ang: 0.17, len: 8 });
  assert.equal(H.swordGeom('run', 0.31).len, 10);
  assert.equal(H.swordGeom('run', 0.5).len, 9);
  assert.equal(H.swordGeom('run', 0).len, 9);
  assert.ok(Math.abs(H.swordGeom('run', 0).ang - (-2.1)) < 1e-9);
  assert.equal(H.swordGeom('dance', 1).len, 8);
  const a = H.swordGeom('dance', 1).ang;
  assert.ok(a >= -1.5 && a <= -0.7, `dans açısı sınır dışı: ${a}`);
});

test('kılıç: azaltılmış hareket (idle) sabit açı; zamana bağlı değil', () => {
  const s1 = H.swordPx(48, 'idle', 0, 10, 10).map((p) => p.x + ',' + p.y + ':' + p.c).join('|');
  const s2 = H.swordPx(48, 'idle', 9.9, 10, 10).map((p) => p.x + ',' + p.y + ':' + p.c).join('|');
  assert.equal(s1, s2);
  const c1 = fakeCtx(), c2 = fakeCtx();
  H.drawSword(c1, 50, 50, 'run', 0.1, { size: 48, reduced: true });
  H.drawSword(c2, 50, 50, 'run', 0.4, { size: 48, reduced: true });
  assert.deepEqual(c1.calls, c2.calls);
});

test('kılıç: determinizm ve el noktası kaydırması (bob/nefes render ile aynı kural)', () => {
  const a1 = H.swordAnchor(0, 48, {});
  const a2 = H.swordAnchor(1, 48, { bob: true });
  const a3 = H.swordAnchor(1, 48, { breath: true });
  const a4 = H.swordAnchor(1, 48, { bob: true, reduced: true });
  assert.equal(a2.y, a1.y - 3, 'koşuda tek kaynak px (N=3) yukarı');
  assert.equal(a3.y, a1.y + 1, 'nefes: bir hi-res px aşağı');
  assert.equal(a4.y, a1.y, 'reduced: kaydırma yok');
  assert.equal(a1.x, H.swordAnchor(2, 48, {}).x, 'yatay konum kareden bağımsız');
  const f1 = H.swordPx(48, 'run', 0.123, 5, 5).map((p) => p.x + ',' + p.y + ':' + p.c).join('|');
  const f2 = H.swordPx(48, 'run', 0.123, 5, 5).map((p) => p.x + ',' + p.y + ':' + p.c).join('|');
  assert.equal(f1, f2);
  // Kılıç kaynakta el hücresine (swordPose.hand) bağlı: bıçak ilk hücresi eli sarmaz (i=1'den başlar).
  assert.ok(!H.swordSource('idle', 0).some((s) => s.kind === 'blade' && s.x === 0 && s.y === 0));
});

test('kılıç: vitrin draw(..., {sword:true}) idle kılıcı ekler; seçenek yoksa eklenmez', () => {
  const base = H.draw(fakeCtx(), 'knight', null, 60, 60, { size: 32, frame: 0, skin: KN[0] });
  const withS = H.draw(fakeCtx(), 'knight', null, 60, 60, { size: 32, frame: 0, skin: KN[0], sword: true });
  assert.ok(withS > base, 'kılıç piksel eklemeli');
  const extra = withS - base;
  // Kılıç: gövde ve kontur dahil; bıçak 8 hücre (N=2: 32 blok) + kabza + siper + kontur.
  assert.ok(extra >= 4 * 8 + 4 * 3, `kılıç piksel sayısı çok az: ${extra}`);
  const chick = H.draw(fakeCtx(), 'chicken', null, 60, 60, { size: 32, frame: 0, skin: CH[0], sword: true });
  assert.equal(chick, H.draw(fakeCtx(), 'chicken', null, 60, 60, { size: 32, frame: 0, skin: CH[0] }), 'tavukta kılıç yok');
});

test('yılbaşı: santa ögeleri yalnız costume xmas; reduced-motion ve pom-pom t ile', () => {
  const pal = bodyPal('knight');
  const plain = H.sourceCells('knight', 0, {}, pal, null, false);
  const xmasK = H.sourceCells('knight', 0, { costume: 'xmas', headless: true, t: 0 }, H.basePal('knight', null, 'xmas'), null, false);
  const redCount = (m) => [...m.values()].filter((c) => c.col === '#c8433b').length;
  assert.equal(redCount(plain), 0, 'costume yokken Noel kırmızısı olmamalı');
  assert.ok(redCount(xmasK) >= 5, 'xmas şapka+şal hücreleri var');
  const xmas = (t, reduced) => [...H.sourceCells('knight', 0, { costume: 'xmas', t, reduced }, H.basePal('knight', null, 'xmas'), null, false).keys()].sort().join('|');
  const p0 = xmas(0), p1 = xmas(0.1);
  assert.equal(xmas(0.1, true), xmas(0, true), 'azaltılmış harekette ponpon sabit');
  assert.notEqual(p0, p1, 'pom-pom t ile salınır');
  // Tavuk xmas kırmızı şapkası: yalnız xmas'ta. Şapka ibik yerine (hx+1,-1) ve beyaz uç (hx+2,-1).
  const chPlain = H.sourceCells('chicken', 0, {}, bodyPal('chicken'), null, false);
  const chXmas = H.sourceCells('chicken', 0, { costume: 'xmas' }, H.basePal('chicken', null, 'xmas'), null, false);
  assert.equal(redCount(chPlain), 0);
  assert.ok(redCount(chXmas) >= 3, 'tavuk xmas şapkası');
  assert.equal(chXmas.get('6,-1').col, '#c8433b', 'şapka tepesi (hx+1,-1), hx=5');
  assert.equal(chXmas.get('7,-1').col, '#f2eee4', 'şapka beyaz ucu (hx+2,-1)');
  // Determinizm: aynı girdi aynı çıktı.
  const d1 = H.render('knight', 48, { frame: 1, costume: 'xmas', headless: true, t: 0.7 }, H.basePal('knight', null, 'xmas'), null).map((p) => p.x + ',' + p.y + ':' + p.c).join('|');
  const d2 = H.render('knight', 48, { frame: 1, costume: 'xmas', headless: true, t: 0.7 }, H.basePal('knight', null, 'xmas'), null).map((p) => p.x + ',' + p.y + ':' + p.c).join('|');
  assert.equal(d1, d2);
});

test('yol gösterici: dosya yolu doğru (sprites-hd.js proje kökünde)', () => {
  assert.ok(path.basename(require.resolve('../sprites-hd.js')) === 'sprites-hd.js');
});
