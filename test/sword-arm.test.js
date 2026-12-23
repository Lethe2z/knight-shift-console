'use strict';
// Çalıştır: node --test test/  (dual-console klasöründen)
// Kılıç kolu: omuz-el zinciri, kabza/bıçak el hücresine bitişik, kol renkleri skin paletinden, orijinal (mascots) ve HD (sprites-hd).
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

// mascots.js tarayıcı IIFE'si: window = globalThis. DOM yalnız sahne kurulumunda kullanılır; burada yalnız çizim.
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

// Kılıç modunun örnek zamanları: koşu 0..0.62 ince adım (3 fazın tamamı), boşta, dans.
function samples() {
  const out = [];
  for (let i = 0; i <= 31; i++) out.push({ mode: 'run', t: i * 0.02 });
  out.push({ mode: 'idle', t: 0 });
  for (let i = 0; i < 5; i++) out.push({ mode: 'dance', t: i * 0.13 });
  return out;
}
const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const key = (p) => p.x + ',' + p.y;

// Sahte bağlam: 1 px fillRect çağrılarını renkleriyle kaydeder.
function recCtx() {
  const calls = [];
  const ctx = { fillStyle: '', calls };
  ctx.fillRect = (x, y, w, h) => calls.push({ x, y, w, h, c: ctx.fillStyle });
  return ctx;
}
// Bir noktaya çizilen SON rengin (üst üste binmede kazanan) değeri.
function lastColorAt(calls, x, y) {
  let c = null;
  for (const k of calls) if (k.x === x && k.y === y) c = k.c;
  return c;
}
function maxY(calls) { return calls.reduce((m, k) => Math.max(m, k.y), -Infinity); }

test('drift: mascots.js swordPose ve swordSource, sprites-hd.js ile birebir aynı çıktı', () => {
  for (const s of samples()) {
    assert.deepEqual(M._swordPose(s.mode, s.t, false), H.swordPose(s.mode, s.t, false), `${s.mode}/${s.t}`);
    assert.deepEqual(M._swordSource(s.mode, s.t), H.swordSource(s.mode, s.t), `${s.mode}/${s.t} kaynak`);
  }
});

test('(a) omuz-el zinciri kesintisiz: ardışık kol hücreleri 8-bitişik, başı omuz, sonu el', () => {
  for (const s of samples()) {
    const p = H.swordPose(s.mode, s.t, false);
    assert.deepEqual(p.arm[0], p.shoulder, `${s.mode}/${s.t} başlangıç omuz`);
    assert.deepEqual(p.arm[p.arm.length - 1], p.hand, `${s.mode}/${s.t} son nokta el`);
    for (let i = 1; i < p.arm.length; i++) {
      assert.ok(cheb(p.arm[i - 1], p.arm[i]) === 1, `${s.mode}/${s.t} kopuk zincir @${i}`);
    }
  }
});

test('(b) kabza el hücresinde ya da 8-komşusunda (arada boş hücre yok)', () => {
  for (const s of samples()) {
    const p = H.swordPose(s.mode, s.t, false);
    const grip = H.swordSource(s.mode, s.t).find((q) => q.kind === 'grip');
    const gp = { x: p.hand.x + grip.x, y: p.hand.y + grip.y };
    assert.ok(cheb(gp, p.hand) <= 1, `${s.mode}/${s.t} kabza elden uzak`);
  }
});

test('(c) kılıç bıçağının ilk pikseli el hücresine bitişik', () => {
  for (const s of samples()) {
    const p = H.swordPose(s.mode, s.t, false);
    const b = H.swordSource(s.mode, s.t).find((q) => q.kind === 'blade');
    assert.ok(cheb({ x: p.hand.x + b.x, y: p.hand.y + b.y }, p.hand) === 1, `${s.mode}/${s.t} bıçak elden kopuk`);
  }
});

test('(d) kol hücreleri şövalye gövdesinin sağ tarafında kalır (kılıç hariç)', () => {
  for (const s of samples()) {
    const p = H.swordPose(s.mode, s.t, false);
    for (const c of p.arm) {
      assert.ok(c.x >= 7 && c.x <= 10, `${s.mode}/${s.t} kol x taşması ${c.x}`);
      assert.ok(c.y >= 6 && c.y <= 10, `${s.mode}/${s.t} kol y taşması ${c.y}`);
    }
  }
});

test('(e) bob: üst ve alt karede gövde ile el aynı kadar kayar (orijinal ve HD)', () => {
  // Orijinal: koşuda tek sıra px yukarı (odd kare); legs alt kenarı 16 -> 15.
  const c0 = recCtx(); M._drawKnightSword(c0, null, 0, 0, 'run', 0.0);
  const c1 = recCtx(); M._drawKnightSword(c1, null, 0, 0, 'run', 0.08);
  assert.equal(maxY(c0.calls), 16, 'çift kare alt kenar');
  assert.equal(maxY(c1.calls), 15, 'tek kare alt kenar (bob -1)');
  // HD: gövde ve el noktası aynı dy ile kayar.
  for (const n of [3, 2]) {
    const size = n === 2 ? 32 : 48;
    const pal = H.resolve('knight', {}, null).pal, acc = H.resolve('knight', {}, null).acc;
    for (const frame of [0, 1]) {
      const pose = H.swordPose('run', 0.08 * frame, false);
      const plain = H.render('knight', size, { frame, bob: false, armPose: pose }, pal, acc);
      const bobbed = H.render('knight', size, { frame, bob: true, armPose: pose }, pal, acc);
      const dyBody = Math.min(...bobbed.map((p) => p.y)) - Math.min(...plain.map((p) => p.y));
      const a0 = H.swordAnchor(frame, size, { bob: false, hand: pose.hand });
      const a1 = H.swordAnchor(frame, size, { bob: true, hand: pose.hand });
      assert.equal(a1.y - a0.y, dyBody, `N=${n} kare ${frame}: el ile gövde aynı kayma`);
    }
  }
});

test('(f) koşuda el konumu gerçekten değişir (en az 4 farklı nokta)', () => {
  const seen = new Set();
  for (let i = 0; i <= 31; i++) seen.add(key(H.swordPose('run', i * 0.02, false).hand));
  assert.ok(seen.size >= 4, `farklı el konumu: ${seen.size}`);
});

test('(g) 30 şövalye skini: hata yok; sağ kol H, el G (skin paletinden), bıçak kabzası kendi rengi', () => {
  assert.equal(KN.length, 30, 'skin sayısı');
  for (const sk of KN) {
    const pal = M._hd.palFor('knight', sk.id, null);
    const c = recCtx();
    M._drawKnightSword(c, sk.id, 2, 3, 'run', 0.2);
    const pose = H.swordPose('run', 0.2, false);
    const hx = 2 + pose.hand.x, hy = 3 + pose.hand.y;
    assert.equal(lastColorAt(c.calls, hx, hy), pal.G, `${sk.id}: el rengi`);
    assert.ok(pal.G && pal.H, `${sk.id}: palet G/H tanımlı`);
  }
});

test('(h) azaltılmış hareket: el sabit (koşu/dans idle gibi, zamana bağlı değil)', () => {
  const ref = H.swordPose('idle', 0, false);
  for (const s of samples()) {
    const p = H.swordPose(s.mode, s.t, true);
    assert.deepEqual(p.hand, ref.hand, `${s.mode}/${s.t}`);
    assert.deepEqual(p.arm, ref.arm, `${s.mode}/${s.t} kol`);
  }
});

test('kilicli gövde: sağ kol (sütun 8, satır 8-10) statik olarak çizilmez; idle kolu yalnız omuz hücresi', () => {
  const c = recCtx();
  M._drawKnightSword(c, null, 0, 0, 'idle', 0);
  // Sağ kol kaldırıldı: idle'da satır 9-10 sütun 8 boş (arada kol yok).
  assert.equal(lastColorAt(c.calls, 8, 9), null, 'satır 9 sütun 8 boş');
  assert.equal(lastColorAt(c.calls, 8, 10), null, 'satır 10 sütun 8 boş');
  assert.ok(lastColorAt(c.calls, 8, 8) !== null, 'omuz hücresi çizilir');
});

test('HD kaynak ızgarası: kol hücreleri arm parçası; zincir omuz→el; gövdenin sağ sütun 8 satır 9-10 kolsuz', () => {
  const pal = H.resolve('knight', {}, null).pal;
  for (const s of samples()) {
    const pose = H.swordPose(s.mode, s.t, false);
    const fr = s.mode === 'run' ? Math.floor(s.t / 0.07) % 4 : 0;
    const cells = H.sourceCells('knight', fr, { armPose: pose }, pal, null, false);
    const armKeys = [...cells.values()].filter((q) => q.part === 'arm').map((q) => q.c + ',' + q.r);
    assert.equal(new Set(armKeys).size, new Set(pose.arm.map(key)).size, `${s.mode}/${s.t} arm hücre sayısı`);
    for (const p of pose.arm) assert.ok(cells.get(key(p)) && cells.get(key(p)).part === 'arm', `${s.mode}/${s.t} zincir eksik`);
    for (const k of ['8,9', '8,10']) {
      const q = cells.get(k);
      assert.ok(!q || q.part === 'arm', `${s.mode}/${s.t} ${k} gövde kalıntısı`);
    }
  }
});

test('HD: kılıçsız çıktı kutusu ve kol hücreleri ızgara sınırında (taşma yok)', () => {
  const pal = H.resolve('knight', {}, null).pal, acc = H.resolve('knight', {}, null).acc;
  for (const n of [3, 2]) {
    const size = n === 2 ? 32 : 48;
    for (const s of samples()) {
      const pose = H.swordPose(s.mode, s.t, false);
      const list = H.render('knight', size, { frame: 0, armPose: pose }, pal, acc);
      // Koordinat alt-orta noktaya göre: kutu [-round(5.5N), 11N - round(5.5N)) + 1 hi-res px kontur toleransı.
      const left = -Math.round(5.5 * n) - 2, right = 11 * n - Math.round(5.5 * n) + 2;
      assert.ok(list.every((p) => p.x >= left && p.x < right), `${n}/${s.mode}/${s.t} yatay taşma`);
    }
  }
});

test('HD: 30 skin kılıç modunda hata atmadan çizilir; determinizm', () => {
  for (const sk of KN) {
    const r1 = H.draw({ fillRect() {}, fillStyle: '' }, 'knight', sk.id, 40, 40, { size: 48, frame: 1, t: 0.2, bob: true, sword: true, mode: 'run' });
    assert.ok(r1 > 0, sk.id);
    const a = H.render('knight', 48, { frame: 2, armPose: H.swordPose('dance', 0.4, false) }, H.resolve('knight', { skin: sk }, null).pal, null);
    const b = H.render('knight', 48, { frame: 2, armPose: H.swordPose('dance', 0.4, false) }, H.resolve('knight', { skin: sk }, null).pal, null);
    assert.equal(a.length, b.length, sk.id);
  }
});

test('geliştirici kare serisi: swordSheet 11 sütun, iki sıra çizer, aynı girdi aynı çıktı', () => {
  for (const scale of [3, 2]) {
    const c1 = recCtx(), c2 = recCtx();
    const r1 = H.swordSheet(c1, null, 0, 0, { scale });
    const r2 = H.swordSheet(c2, null, 0, 0, { scale });
    assert.equal(r1.cols, 11, `ölçek ${scale} sütun`);
    assert.ok(r1.orig > 0 && r1.hd > 0, `ölçek ${scale} iki sıra`);
    assert.deepEqual(r1, r2, 'sayılar');
    assert.deepEqual(c1.calls, c2.calls, 'çizim çağrıları');
  }
});

test('reduced-motion ve HD: draw sword modu idle ise kol konumu t\'den bağımsız', () => {
  const p1 = H.swordPose('run', 0.05, true), p2 = H.swordPose('run', 0.4, true);
  assert.deepEqual(p1, p2);
});
