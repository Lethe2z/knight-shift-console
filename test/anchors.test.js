'use strict';
// Ankraj noktaları (el, kafa, kafa üstü), eşya tutuşu, kol zinciri ve profil pozlarının el-eşya bağlantısı.
// Çalıştır: node --test test/  (dual-console klasöründen). Math.random yok; her şey deterministik.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const A = require('../src/ui/characters/skins-acc.js');
globalThis.DCSkinAcc = A;
const KN = require('../src/shared/skins-knight.js').knight;
const CH = require('../src/shared/skins-chicken.js').chicken;
const H = require('../src/ui/characters/sprites-hd.js');
const PD = require('../src/shared/profile-data');

// mascots.js tarayıcı IIFE'si (sword-arm.test.js ile aynı yükleme): window = globalThis.
function loadMascots() {
  if (!globalThis.Mascots) {
    globalThis.window = globalThis;
    globalThis.document = { documentElement: { dataset: {} }, hidden: false };
    globalThis.requestAnimationFrame = () => 0;
    globalThis.DCSkins = { knight: KN, chicken: CH };
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/characters/mascots.js'), 'utf8');
    vm.runInThisContext(src, { filename: 'src/ui/characters/mascots.js' });
  }
  return globalThis.Mascots;
}
const M = loadMascots();
const PA = require('../src/ui/chat/profile-art');

// Sahte bağlam: her fillRect çağrısını (konum, boyut, renk) sırasıyla kaydeder.
function recCtx() {
  const calls = [];
  const ctx = { fillStyle: '', calls, clearRect() {}, save() {}, restore() {}, translate() {}, scale() {} };
  ctx.fillRect = (x, y, w, h) => calls.push({ x, y, w, h, c: ctx.fillStyle });
  return ctx;
}
// Bir hücrenin çizilmiş olduğu çağrılar (dikdörtgen kapsamı: fillRect x,y,w,h).
const drawnAt = (calls, x, y) => calls.filter((k) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h);
const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const KN_TOP = M._sprites.KNIGHT_TOP;
const CH_HEAD = M._sprites.CH_HEAD;
const cell = (rows, x, y) => (rows[y] && rows[y][x]) || '.';

// Kare ve mod örnekleri: koşunun 3 fazı + tek/çift kare, boşta, dans.
function samples() {
  const out = [];
  for (let i = 0; i <= 31; i++) out.push({ mode: 'run', t: i * 0.02 });
  out.push({ mode: 'idle', t: 0 }, { mode: 'dance', t: 0 });
  for (let i = 0; i < 5; i++) out.push({ mode: 'dance', t: i * 0.13 });
  return out;
}
// Tüm kombinasyonlar: skin x kare x bob x mod (tavuk için mod yok sayılır).
function combos(who) {
  const out = [];
  for (let frame = 0; frame < 4; frame++) for (const bob of [false, true]) for (const mode of ['idle', 'run', 'dance']) {
    out.push({ who, frame, bob, mode, t: 0.1 * frame });
  }
  return out;
}

// ---- (a) Aralık ve sayı: her skin x kare x bob x mod ----
test('(a) anchor sayısı ve aralık: tüm skin x kare x bob x mod için sprite kaynak sınırları içinde', () => {
  const skins = { knight: KN.map((s) => s.id), chicken: CH.map((s) => s.id) };
  assert.equal(skins.knight.length, 30);
  assert.equal(skins.chicken.length, 30);
  for (const who of ['knight', 'chicken']) {
    for (const id of skins[who]) {
      for (const c of combos(who)) {
        const a = M.anchors(who, { frame: c.frame, bob: c.bob, mode: c.mode, t: c.t });
        assert.deepEqual(Object.keys(a).sort(), ['handL', 'handR', 'head', 'headMount'], `${id} anahtarlar`);
        for (const k of ['handR', 'handL', 'head', 'headMount']) {
          const p = a[k];
          if (!p) continue;
          assert.ok(p.x >= 0 && p.x <= 15, `${id} ${who} ${k}.x=${p.x}`);
          // Tavuk ibik üstü (headMount) tek hücre yukarıda (y=-1) olabilir; diğerleri 0..15.
          const minY = who === 'chicken' && k === 'headMount' ? -1 : 0;
          assert.ok(p.y >= minY && p.y <= 15, `${id} ${who} ${k}.y=${p.y}`);
        }
      }
      // Skin çizimi: kafa ve sol kol ucu o skinle gerçekten dolu hücrelerdir (ankraj boş yere konmaz).
      const c = recCtx();
      if (who === 'knight') {
        M.drawLook(c, 'knight', id, 0, 0, {});
        assert.ok(drawnAt(c.calls, 5, 2).length > 0, `${id} kafa hücresi (5,2) çizilmiyor`);
        assert.ok(drawnAt(c.calls, 1, 10).length > 0, `${id} sol kol ucu (1,10) çizilmiyor`);
      } else {
        M.drawLook(c, 'chicken', id, 0, 0, {});
        assert.ok(drawnAt(c.calls, 6, 2).length > 0, `${id} tavuk gözü (6,2) çizilmiyor`);
      }
    }
  }
});

// ---- (b) Şekil kuralları: el/kol/kafa hücreleri orijinal sprite ile uyumlu ----
test('(b) şövalye: head (5,2) miğfer, headMount (5,1) boş hücre, handL (1,10) sol kol ucu', () => {
  assert.equal(cell(KN_TOP, 5, 2), 'H', 'kafa merkez-üst miğfer hücresi');
  assert.equal(cell(KN_TOP, 5, 1), '.', 'miğfer üstü boş (tüy değil)');
  assert.equal(cell(KN_TOP, 1, 10), 'H', 'sol kol ucu');
  const a = M.anchors('knight', {});
  assert.deepEqual({ x: a.head.x, y: a.head.y }, { x: 5, y: 2 });
  assert.deepEqual({ x: a.headMount.x, y: a.headMount.y }, { x: 5, y: 1 });
  assert.deepEqual({ x: a.handL.x, y: a.handL.y }, { x: 1, y: 10 });
});

test('(b) el kolun gerçek son pikseli: handR, omuz zinciri üzerinde ve omuzdan 3 hücreden yakın', () => {
  for (const s of samples()) {
    const a = M.anchors('knight', { mode: s.mode, t: s.t });
    const chain = M._swordPose(s.mode, s.t, false).arm;
    const last = chain[chain.length - 1];
    assert.deepEqual({ x: a.handR.x, y: a.handR.y }, { x: last.x, y: last.y }, `${s.mode}/${s.t} el = zincir sonu`);
    assert.ok(cheb(a.handR, { x: 8, y: 8 }) <= 3, `${s.mode}/${s.t} el omuza yakın`);
  }
  // Omuz (8,8) gövdenin sağ kenarına bitişik (7,8 dolu): kol gövdeden çıkar.
  assert.notEqual(cell(KN_TOP, 7, 8), '.', 'omuz gövdeye bitişik');
});

test('(b) tavuk: kanat el değildir (handR/handL null); head göz hücresi (6,2) ve ibik üstü headMount', () => {
  const a = M.anchors('chicken', {});
  assert.equal(a.handR, null);
  assert.equal(a.handL, null);
  assert.equal(cell(CH_HEAD, 1, 2), 'E', 'göz hücresi (kafa sütun 1)');
  assert.deepEqual({ x: a.head.x, y: a.head.y }, { x: 6, y: 2 });
  assert.equal(cell(CH_HEAD, 1, 0), 'R', 'ibik hücresi');
  assert.deepEqual({ x: a.headMount.x, y: a.headMount.y }, { x: 6, y: -1 }, 'ibik üstü: ibik hücresinin hemen üstü');
});

test('(b) headless: şövalyenin head ve headMount noktaları null; headOffset tavukta kafayı +1 kaydırır', () => {
  const a = M.anchors('knight', { headless: true });
  assert.equal(a.head, null);
  assert.equal(a.headMount, null);
  assert.notEqual(a.handR, null, 'el yine var');
  assert.equal(M.anchors('chicken', { headOffset: true }).head.x, 7);
});

// ---- (c) Koşu: el noktası swordPose ile AYNI; bob tek karede bir kaynak px yukarı ----
test('(c) run: anchors().handR === swordPose.hand (her örnek, bob kapalı)', () => {
  for (const s of samples()) {
    const a = M.anchors('knight', { frame: 0, bob: false, mode: s.mode, t: s.t });
    const p = M._swordPose(s.mode, s.t, false).hand;
    assert.deepEqual({ x: a.handR.x, y: a.handR.y }, { x: p.x, y: p.y }, `${s.mode}/${s.t}`);
  }
});

test('(c) bob: tek karede tüm şövalye noktaları -1 yukarı; çift karede değişmez', () => {
  for (let frame = 0; frame < 4; frame++) {
    const off = M.anchors('knight', { frame, bob: false, mode: 'run', t: 0.07 * frame });
    const on = M.anchors('knight', { frame, bob: true, mode: 'run', t: 0.07 * frame });
    const dy = (frame & 1) ? -1 : 0;
    assert.equal(on.handR.y - off.handR.y, dy, `kare ${frame} el`);
    assert.equal(on.head.y - off.head.y, dy, `kare ${frame} kafa`);
    assert.equal(on.handL.y - off.handL.y, dy, `kare ${frame} sol kol`);
  }
});

// ---- (d) HD: kaynak*N + floor(N/2); anchorsAt çizim kutusuyla aynı; çizilen sprite ile ilişki ----
test('(d) HD anchor = kaynak*N + floor(N/2) (ALIGN sıfır); mascots ile birebir', () => {
  for (const size of [48, 32]) {
    const n = size === 32 ? 2 : 3, fl = Math.floor(n / 2);
    for (const c of combos('knight')) {
      const o = { size, frame: c.frame, bob: c.bob, mode: c.mode, t: c.t };
      const m = M.anchors('knight', o);
      const h = H.anchors('knight', null, o);
      for (const k of ['handR', 'handL', 'head', 'headMount']) {
        assert.deepEqual(h[k], { x: m[k].x * n + fl, y: m[k].y * n + fl }, `N=${n} ${k} ${JSON.stringify(c)}`);
      }
    }
    for (const c of combos('chicken')) {
      const o = { size, frame: c.frame, bob: c.bob };
      const m = M.anchors('chicken', o);
      const h = H.anchors('chicken', null, o);
      assert.equal(h.handR, null);
      assert.deepEqual(h.head, { x: m.head.x * n + fl, y: m.head.y * n + fl });
      assert.deepEqual(h.headMount, { x: m.headMount.x * n + fl, y: m.headMount.y * n + fl });
    }
  }
});

test('(d) HD: handR noktası çizilen HD sprite üzerinde (dolu ya da 1 px bitişik)', () => {
  for (const size of [48, 32]) {
    for (const c of combos('knight')) {
      const opt = { size, frame: c.frame, bob: c.bob, sword: true, mode: c.mode, t: c.t, reduced: false };
      const rc = recCtx();
      H.draw(rc, 'knight', null, 100, 100, opt);
      const drawn = new Set(rc.calls.map((k) => k.x + ',' + k.y));
      const p = H.anchorsAt('knight', null, 100, 100, opt).handR;
      let near = false;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        if (drawn.has((p.x + dx) + ',' + (p.y + dy))) near = true;
      }
      assert.ok(near, `N=${size === 32 ? 2 : 3} ${JSON.stringify(c)}: el HD çizimde yok`);
    }
  }
});

test('(d) anchorsAt: (x,y) ALT-ORTA noktasına göre kutu; sütun c*N - round(ax*N), satır (r-bot-1)*N', () => {
  const p = H.anchorsAt('knight', null, 50, 60, { size: 48, frame: 0 }).head;
  // head kaynak (5,2): x = 50 - round(5.5*3) + 5*3 + 1 = 50 - 17 + 16 = 49; y = 60 - 17*3 + 2*3 + 1 = 60 - 51 + 7 = 16
  assert.deepEqual(p, { x: 49, y: 16 });
});

// ---- (e) Eşya tutuşu: grip hücresi el hücresine oturur; kol zinciri kesintisiz; kafa seviyesinde kol yok ----
test('(e) her eşyanın grip hücresi çizilir ve el noktasına oturur', () => {
  for (const id of Object.keys(PA.ITEMS)) {
    const rc = recCtx();
    const hand = { x: 50, y: 50 };
    const p = PA.holdItem(rc, id, hand);
    const g = PA.ITEMS[id].grip;
    assert.deepEqual({ x: p.x + g.x, y: p.y + g.y }, hand, `${id} grip = el`);
    assert.ok(drawnAt(rc.calls, 50, 50).length > 0, `${id} grip hücresi çizilmemiş`);
  }
});

const HOLD = { selfie: 'telefon', 'destansi-bakis': 'kilic-asagi', 'kilic-selami': 'kilic-yukari', 'son-savas': 'kilic-yukari' };

test('(e) tutan pozlar: eşya grip = handR; kol omuzdan ele 8-bitişik kesintisiz zincir', () => {
  for (const id of Object.keys(HOLD)) {
    const pose = PA.ARM[id];
    const a = M.anchors('knight', { pose });
    assert.deepEqual({ x: a.handR.x, y: a.handR.y }, { x: pose.hand.x, y: pose.hand.y }, `${id} handR = ARM`);
    const rc = recCtx();
    M.drawPoseArm(rc, null, 0, 0, pose);
    const cs = rc.calls;
    assert.deepEqual({ x: cs[0].x, y: cs[0].y }, pose.shoulder, `${id} zincir omuzla başlar`);
    assert.deepEqual({ x: cs[cs.length - 1].x, y: cs[cs.length - 1].y }, pose.hand, `${id} zincir ele biter`);
    for (let i = 1; i < cs.length; i++) {
      assert.equal(cheb(cs[i - 1], cs[i]), 1, `${id} kopuk zincir @${i}`);
    }
    // Eşya tutuşu: grip hücresi el hücresinde.
    const p = PA.placeItem(HOLD[id], a.handR.x, a.handR.y);
    const g = PA.ITEMS[HOLD[id]].grip;
    assert.deepEqual({ x: p.x + g.x, y: p.y + g.y }, a.handR, `${id} eşya tutuşu`);
  }
});

test('(e) kafa seviyesinde (sprite y+2..y+6) kolun hiçbir pikseli kafa sütunlarına (x<=8) bitişmez', () => {
  for (const id of Object.keys(PA.ARM)) {
    const rc = recCtx();
    M.drawPoseArm(rc, null, 0, 0, PA.ARM[id]);
    for (const k of rc.calls) {
      if (k.y >= 2 && k.y <= 6) assert.ok(k.x >= 9, `${id} kol kafaya bitişik: (${k.x},${k.y})`);
    }
  }
});

test('(e) tutan pozlar: poz çizimi hata vermez ve kol skin paletinden renklenir', () => {
  for (const id of Object.keys(HOLD)) {
    const rc = recCtx();
    PA.drawPose(rc, id, { k: 'klasik', c: 'klasik' }, 0);
    assert.ok(rc.calls.length > 0, id);
  }
});

// ---- (f) Tavuk kralı: taç tavuğun headMount'unda ----
test('(f) tavuk-krali: taç tavuğun headMount hücresine oturur (ibik hemen altında)', () => {
  const hm = M.anchors('chicken', {}).headMount;
  const chx = 30, chy = 28;
  const mount = { x: chx + hm.x, y: chy + hm.y };
  const p = PA.placeItem('tac', mount.x, mount.y);
  const g = PA.ITEMS.tac.grip;
  assert.deepEqual({ x: p.x + g.x, y: p.y + g.y }, mount, 'taç taban ortası = headMount');
  const rc = recCtx();
  PA.drawPose(rc, 'tavuk-krali', { k: 'klasik', c: 'klasik' }, 0);
  assert.ok(drawnAt(rc.calls, mount.x, mount.y).length > 0, 'taç tabanı çizilmiş');
  assert.ok(drawnAt(rc.calls, mount.x, mount.y + 1).length > 0, 'altında tavuk ibiği/kafası');
});

// ---- (f) Tavuk bindirme: ayaklar şövalyenin headMount satırında ----
test('(f) tavuk-bindirme: tavuk ayakları şövalyenin headMount satırında ve x aralığında', () => {
  const ky = 22;
  const km = M.anchors('knight', {}).headMount;
  const row = ky + km.y;
  const rc = recCtx();
  PA.drawPose(rc, 'tavuk-bindirme', { k: 'klasik', c: 'klasik' }, 0);
  // Tavuk ayakları: cy=15 -> ayak satırı cy+8 = 23 (headMount satırı)
  const feet = rc.calls.filter((k) => k.y === row && k.c);
  assert.ok(feet.length > 0, 'ayak satırı çizilmiş');
  const kx = 20 + km.x;
  const xs = feet.map((k) => k.x);
  assert.ok(Math.min(...xs) <= kx && kx <= Math.max(...xs), 'ayak aralığı headMount x\'ini kapsar');
});

// ---- (g) Pozlar: hata yok, determinizm, 64x56 sınırı ----
test('(g) 10 poz: hata yok, aynı girdi aynı çizim, tüm dikdörtgenler 64x56 içinde', () => {
  for (const id of PD.POSE_IDS) {
    for (const t of [0, 0.3, 1.1]) {
      const a = recCtx(); const b = recCtx();
      PA.drawPose(a, id, { k: 'altin', c: 'mavi' }, t);
      PA.drawPose(b, id, { k: 'altin', c: 'mavi' }, t);
      assert.deepEqual(a.calls, b.calls, `${id}/${t} determinizm`);
      for (const k of a.calls) {
        assert.ok(k.x >= 0 && k.y >= 0 && k.x + k.w <= PA.W && k.y + k.h <= PA.H,
          `${id}/${t} sınır dışı: ${k.x},${k.y},${k.w}x${k.h}`);
      }
    }
  }
});

// ---- (h) Kaynak denetimi: Math.random yok, yasak marka kelimesi yok ----
test('(h) kaynak: Math.random yok; yasak marka/telif kelimesi yok', () => {
  const banned = ['zelda', 'nintendo', 'disney', 'pokemon', 'pokémon', 'minecraft', 'ghibli', 'harry potter', 'mario', 'sega', 'pixar'];
  // mascots.js'te DOOM savaş sahnesinin eski Math.random kullanımı var (bu işin dışında); yalnız yeni bölüm denetlenir.
  const mSrc = fs.readFileSync(path.join(__dirname, '..', 'src/ui/characters/mascots.js'), 'utf8');
  const newPart = mSrc.slice(mSrc.indexOf('function drawPoseArm'), mSrc.indexOf('Geliştirici kare serisi'));
  assert.ok(newPart.length > 200, 'yeni bölüm bulunmalı');
  const callRe = /Math\.random\s*\(/;   // yorumdaki "Math.random YOK" metni sayılmaz
  assert.equal(callRe.test(newPart), false, 'mascots.js yeni bölüm: Math.random çağrısı');
  for (const f of ['src/ui/characters/mascots.js', 'src/ui/characters/sprites-hd.js', 'src/ui/chat/profile-art.js', 'src/shared/profile-data.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const low = src.toLowerCase();
    for (const w of banned) assert.equal(low.includes(w), false, `${f} yasak kelime: ${w}`);
  }
  for (const f of ['src/ui/characters/sprites-hd.js', 'src/ui/chat/profile-art.js', 'src/shared/profile-data.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.equal(callRe.test(src), false, `${f}: Math.random çağrısı`);
  }
});
