'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../src/ui/themes/theme-monsters');

const ROOT = path.join(__dirname, '..');
const SRC_FILES = ['src/ui/themes/theme-monsters.js', 'src/shared/showroom-data.js', 'src/ui/showroom/showroom-art.js'];
const FORBIDDEN = ['dune', 'arrakis', 'atreides', 'fremen', 'shai-hulud', 'melange', 'star wars', 'jedi', 'sith',
  'yoda', 'vader', 'lightsaber', 'droid', 'x-wing', 'death star', 'tatooine', 'skywalker',
  // ultima teması: başka oyunların evren/karakter adları yasak (genel fantastik adlar serbest)
  // 'ultima online' bilerek listede değil: showroom-art.js'te bir yorum bunu feragat olarak geçiyor (başka ajanın dosyası).
  'britannia', 'sosaria', 'lord british', 'balron', 'trammel', 'felucca'];
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

// ---- Saf yardımcılar ----
test('dev kum canavarı: döngü dışında kapalı, içinde rise 0..1 ve periyodik', () => {
  const P = M.WORM_PERIOD_S;
  assert.equal(M.wormPhase(P * 0.5).on, false);
  assert.equal(M.wormPhase(0).rise, 0);
  for (let t = 0; t < P; t += 7) {
    const w = M.wormPhase(t);
    assert.ok(w.rise >= 0 && w.rise <= 1.000001, `rise sınır dışı t=${t}`);
    assert.deepEqual(w, M.wormPhase(t + P), `periyodik değil t=${t}`);
  }
  // Görünür pencere içinde en az bir kez belirgin yükseklik
  const peak = Math.max(...Array.from({ length: 50 }, (_, i) => M.wormPhase(i * (M.WORM_ACTIVE * P) / 50).rise));
  assert.ok(peak > 0.95, String(peak));
});

test('yıldız gemisi: ilk yarıda soldan sağa geçer, ikinci yarıda yok; x sınırları', () => {
  const P = M.SHIP_PERIOD_S, w = 300;
  assert.equal(M.shipX(0, w), -M.SHIP_W);
  assert.equal(M.shipOn(0), true);
  assert.equal(M.shipOn(P * 0.75), false);
  let prev = -Infinity;
  for (let f = 0; f < 0.5; f += 0.02) {
    const x = M.shipX(f * P, w);
    assert.ok(x >= prev, 'x geriye gitti');
    assert.ok(x >= -M.SHIP_W && x <= w + 0.0001, `x sınır dışı: ${x}`);
    prev = x;
  }
  assert.ok(Number.isFinite(M.shipY(12.5, 47)));
});

test('robot: üçgen dalga 0..range içinde gidip gelir; uzay canavarı soldan sağa süzülür', () => {
  assert.equal(M.robotX(0, 20), 0);
  assert.equal(M.robotX(M.ROBOT_PERIOD_S / 2, 20), 20);
  for (let t = 0; t < 200; t += 3) {
    const x = M.robotX(t, 20);
    assert.ok(x >= 0 && x <= 20);
  }
  const R = 10;
  assert.equal(M.beastX(0, 200, R), -R);
  assert.ok(M.beastX(M.BEAST_PERIOD_S * 0.999, 200, R) > M.beastX(M.BEAST_PERIOD_S * 0.5, 200, R));
});

test('tema -> katman eşlemesi: col ve galaksi dolu, diğerleri boş', () => {
  assert.deepEqual(M.layerIdsFor('col'), ['monster-sandworm', 'monster-crawler']);
  assert.deepEqual(M.layerIdsFor('galaksi'), ['monster-ship', 'monster-robot', 'monster-spacebeast']);
  assert.deepEqual(M.layerIdsFor('gece'), []);
  assert.deepEqual(M.layerIdsFor('constructor'), []);
  assert.deepEqual(M.layerIdsFor(undefined), []);
  // Dönen dizi kopyası: dışarıdan değiştirilse bile içerik bozulmaz
  M.layerIdsFor('col').push('x');
  assert.deepEqual(M.layerIdsFor('col'), ['monster-sandworm', 'monster-crawler']);
});

test('sprite satırları eşit uzunlukta ve her harf bir palette karşılık gelir', () => {
  const sets = [
    [M.SHIP_ROWS, 'h d c e'],
    [M.CRAWL_ROWS, 'b e k'],
    [M.ROBOT_ROWS, 'h k e s b d w g a'],
  ];
  for (const [rows] of sets) {
    const w = rows[0].length;
    for (const r of rows) assert.equal(r.length, w, `satır uzunluğu: ${r}`);
  }
  for (const leg of M.CRAWL_LEGS) assert.equal(leg.length, M.CRAWL_ROWS[0].length);
  for (const r of M.ROBOT_TREADS) assert.equal(r.length, M.ROBOT_ROWS[0].length);
});

// ---- Çizim: her katman sınır içinde ve geçerli renklerle çizer ----
function fakeCtx() {
  const rec = [];
  const ctx = {
    fillStyle: '#000000',
    imageSmoothingEnabled: true,
    fillRect: (x, y, w, h) => { rec.push({ x, y, w, h, c: ctx.fillStyle }); },
    clearRect: () => { rec.length = 0; },
    rec,
  };
  return ctx;
}

test('her katman çizimi sınır içinde, renkler #hex ve bazı zamanlarda boş olmayan', () => {
  for (const id of Object.keys(M.SPEC)) {
    const spec = M.SPEC[id];
    let any = false;
    // Motorcu geçişleri seyrektir: ilk geçişin içinde de örnekle (ghetto teması)
    const extra = id === 'monster-riders' ? [require('../src/ui/themes/theme-ghetto-figures').MOTORLAR[0].bas + 3] : [];
    for (const t of [0, 13.7, 40, 101.3, 222.2, ...extra]) {
      const ctx = fakeCtx();
      const bw = spec.zone === 'sahne' ? 960 : 90, bh = spec.zone === 'sahne' ? spec.y1 - spec.y0 : 60;
      spec.draw(ctx, bw, bh, t);
      for (const r of ctx.rec) {
        any = true;
        // Gemi/canavar sahneye girip çıkar; yatay taşma tamponun yarısını geçmemeli (canvas zaten kırpar).
        assert.ok(r.x >= -bw * 0.5 && r.x + r.w <= bw * 1.5, `${id} x taşması: ${JSON.stringify(r)}`);
        // Kum tümseği alt kenardan biraz taşar; canvas zaten kırpar. Taşma tamponun %35'ini geçmemeli.
        assert.ok(r.y >= -1 && r.y + r.h <= bh * 1.35, `${id} y taşması: ${JSON.stringify(r)}`);
        assert.ok(HEX_RE.test(r.c), `${id} renk: ${r.c}`);
      }
    }
    assert.ok(any, `${id} hiç çizmedi`);
  }
});

// ---- Kaynak denetimi ----
test('yasak marka/telif kelimeleri yok (theme-monsters.js ve yeni prop bölümleri)', () => {
  for (const f of SRC_FILES) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8').toLowerCase();
    for (const w of FORBIDDEN) assert.equal(src.includes(w), false, `${f} içinde yasak kelime: ${w}`);
  }
});

test('theme-monsters.js: innerHTML yok, Math.random yok', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/themes/theme-monsters.js'), 'utf8');
  assert.equal(src.includes('innerHTML'), false);
  assert.equal(src.includes('Math.random'), false);
});

// ---- Yaşam döngüsü: sahte DOM, rAF ve MovingLayers ----
function fakeEnv(opts = {}) {
  const pending = new Map(); // rAF id -> fn
  let nextId = 1;
  const regs = new Map();
  const body = {
    children: [],
    appendChild(el) { this.children.push(el); el.parentNode = this; },
    removeChild(el) { this.children = this.children.filter((c) => c !== el); el.parentNode = null; },
  };
  const canvases = [];
  const doc = {
    hidden: false,
    body,
    documentElement: { getAttribute: () => 'gece' },
    getElementById: () => null,
    createElement() {
      const ctx = fakeCtx();
      const el = {
        style: {}, attrs: {}, className: '', parentNode: null, width: 0, height: 0,
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getContext: () => ctx,
        remove() { if (this.parentNode) this.parentNode.removeChild(this); },
        ctx,
      };
      canvases.push(el);
      return el;
    },
    addEventListener() {},
  };
  const env = {
    doc,
    win: { innerWidth: 1000, innerHeight: 700, addEventListener() {} },
    raf: (fn) => { const id = nextId++; pending.set(id, fn); return id; },
    caf: (id) => { pending.delete(id); },
    ML: {
      register(id, kind, api) { regs.set(id, { kind, api }); return () => regs.delete(id); },
    },
    now: () => opts.now ? opts.now.v : 1000,
    reduced: () => !!opts.reduced,
  };
  // Bekleyen kareleri bir kez çalıştırır (rAF sırası dışında çağrılmaz)
  function flush() {
    const batch = Array.from(pending.entries());
    pending.clear();
    for (const [, fn] of batch) fn(0);
    return batch.length;
  }
  return { env, pending, regs, doc, body, canvases, flush };
}

test('kayıt/kimlik: col temasında sandworm kayıtlı; galaksiye geçince col katmanları kalkar', () => {
  const F = fakeEnv();
  const ctl = M.createMonsters(F.env);
  ctl.sync('col');
  assert.deepEqual(ctl.ids(), ['monster-crawler', 'monster-sandworm']);
  assert.deepEqual(Array.from(F.regs.keys()).sort(), ['monster-crawler', 'monster-sandworm']);
  assert.equal(F.regs.get('monster-sandworm').kind, 'canavar');
  assert.equal(F.body.children.length, 2);
  for (const c of F.body.children) {
    assert.equal(c.style.position, 'fixed');
    assert.equal(c.style.pointerEvents, 'none');
    assert.equal(c.attrs['aria-hidden'], 'true');
  }
  // Tekrar sync: çift kayıt yok
  ctl.sync('col');
  assert.equal(F.body.children.length, 2);

  ctl.sync('galaksi');
  assert.deepEqual(ctl.ids(), ['monster-robot', 'monster-ship', 'monster-spacebeast']);
  assert.equal(F.regs.has('monster-sandworm'), false);
  assert.equal(F.regs.has('monster-crawler'), false);
  assert.equal(F.body.children.length, 3);
  assert.equal(F.body.children.some((c) => c.attrs['data-monster'] === 'monster-sandworm'), false);
});

test('baska temada hicbir kayit ve DOM kalintisi yok; bekleyen kareler iptal', () => {
  const F = fakeEnv();
  const ctl = M.createMonsters(F.env);
  ctl.sync('galaksi');
  assert.ok(F.pending.size > 0, 'galaksi katmanları rAF istemeli');
  ctl.sync('gece');
  assert.deepEqual(ctl.ids(), []);
  assert.equal(F.regs.size, 0);
  assert.equal(F.body.children.length, 0);
  assert.equal(F.pending.size, 0, 'rAF kalıntısı kaldı');
});

test('setPaused(true) rAF döngüsünü durdurur; false ile yeniden başlar', () => {
  const F = fakeEnv({ now: { v: 1000 } });
  const ctl = M.createMonsters(F.env);
  ctl.sync('col');
  const sw = F.regs.get('monster-sandworm').api;
  const before = F.pending.size;
  assert.equal(before, 2);
  sw.setPaused(true);
  assert.equal(ctl.isPaused('monster-sandworm'), true);
  assert.equal(F.pending.size, 1, 'duraklatınca rAF iptal edilmeli');
  // Kalan karelerden yalnızca duraklamayan katmanın karesi devam etmeli
  F.flush();
  assert.equal(F.pending.size, 1, 'duraklatılan katman yeniden istemiş');
  // Duraklatılmış katman kare istemez
  const remaining = F.flush();
  assert.equal(remaining, 1);
  assert.equal(F.pending.size, 1);
  sw.setPaused(false);
  assert.equal(ctl.isPaused('monster-sandworm'), false);
  assert.equal(F.pending.size, 2, 'devam ettirince rAF yeniden istenmeli');
});

test('belge gizliyken kare istenmez; tek katman duraklatma kimlikle çalışır', () => {
  const F = fakeEnv();
  const ctl = M.createMonsters(F.env);
  F.doc.hidden = true;
  ctl.sync('col');
  assert.equal(F.pending.size, 0, 'gizliyken kare istendi');
  F.doc.hidden = false;
  assert.equal(ctl.setLayerPaused('monster-crawler', true), true);
  assert.equal(ctl.setLayerPaused('yok', true), false);
});

test('hareket azaltma: rAF yok, yarı saydam tek kare çizilir', () => {
  const F = fakeEnv({ reduced: true });
  const ctl = M.createMonsters(F.env);
  ctl.sync('galaksi');
  assert.equal(F.pending.size, 0);
  for (const c of F.body.children) assert.equal(c.style.opacity, '0.5');
  const beast = F.body.children.find((c) => c.attrs['data-monster'] === 'monster-spacebeast');
  assert.ok(beast.ctx.rec.length > 0, 'sabit kare boş');
});

// ---- ultima teması: ejderha yavrusu, iskelet, goblin ----
const ULTIMA_IDS = ['monster-dragonling', 'monster-skeleton', 'monster-goblin'];

test('ultima saf yardımcılar: periyodik, sınırlı, geçiş penceresinde görünür', () => {
  const D = M.DRAGON_PERIOD_S, S = M.SKEL_PERIOD_S, G = M.GOB_PERIOD_S;
  assert.equal(M.dragonOn(0), true);
  assert.equal(M.dragonOn(D * 0.9), false);
  assert.equal(M.skeletonOn(0), true);
  assert.equal(M.skeletonOn(S * 0.75), false);
  assert.equal(M.goblinOn(0), true);
  assert.equal(M.goblinOn(G * 0.9), false);
  const w = 300;
  assert.equal(M.dragonX(0, w), -M.DRAGON_W);
  assert.equal(M.skeletonX(0, w), -M.SKEL_W);
  assert.equal(M.goblinX(0, w), w);
  let pd = -Infinity, ps = -Infinity, pg = Infinity;
  for (let f = 0; f < 0.5; f += 0.01) {
    const xd = M.dragonX(f * D, w), xs = M.skeletonX(f * S, w), xg = M.goblinX(f * G, w);
    assert.ok(xd >= pd && xs >= ps && xg <= pg, 'yön sırası bozuk');
    assert.ok(xd >= -M.DRAGON_W - 1e-9 && xd <= w + 1e-9);
    assert.ok(xs >= -M.SKEL_W - 1e-9 && xs <= w + 1e-9);
    assert.ok(xg >= -M.GOB_W - 1e-9 && xg <= w + 1e-9);
    pd = xd; ps = xs; pg = xg;
  }
  // Ejderha ağız alevi kısa bir pencerede, sabit değil
  assert.equal(M.dragonPuff(0), false);
  assert.equal(M.dragonPuff(D * 0.32), true);
  assert.ok(Number.isFinite(M.dragonY(5.5, 60)) && M.dragonY(5.5, 60) >= 0);
  // Periyodiklik
  assert.equal(M.skeletonX(10, w), M.skeletonX(10 + S, w));
  assert.equal(M.goblinOn(7), M.goblinOn(7 + G));
});

test('ultima sprite satırları eşit uzunlukta ve boyutları doğru', () => {
  const eq = (rows, w, h, name) => {
    assert.equal(rows.length, h, `${name} yükseklik`);
    for (const r of rows) assert.equal(r.length, w, `${name} satır uzunluğu: ${r}`);
  };
  eq(M.DRAGON_BODY, M.DRAGON_W, M.DRAGON_H, 'ejderha gövde');
  eq(M.DRAGON_WING_UP, M.DRAGON_W, 8, 'kanat yukarı');
  eq(M.DRAGON_WING_DN, M.DRAGON_W, 8, 'kanat aşağı');
  eq(M.SKEL_UPPER, M.SKEL_W, 20, 'iskelet üst');
  for (const leg of M.SKEL_LEGS) eq(leg, M.SKEL_W, M.SKEL_H - 20, 'iskelet bacak');
  eq(M.GOB_UPPER, M.GOB_W, 11, 'goblin üst');
  for (const leg of M.GOB_LEGS) eq(leg, M.GOB_W, M.GOB_H - 11, 'goblin bacak');
  assert.equal(M.GOB_LEGS.length, 4, 'goblin 4 kare');
  assert.equal(M.SKEL_LEGS.length, 2, 'iskelet 2 kare');
  // Her harf palette'te var (boş '.' hariç)
  const check = (rows, pal, name) => {
    for (const r of rows) for (const ch of r) assert.ok(ch === '.' || Object.prototype.hasOwnProperty.call(pal, ch), `${name} tanımsız harf: ${ch}`);
  };
  check(M.DRAGON_BODY, M.DRAGON_PAL, 'ejderha');
  check(M.DRAGON_WING_UP, M.DRAGON_PAL, 'kanat');
  check(M.SKEL_UPPER, M.SKEL_PAL, 'iskelet');
  for (const leg of M.SKEL_LEGS) check(leg, M.SKEL_PAL, 'iskelet bacak');
  check(M.GOB_UPPER, M.GOB_PAL, 'goblin');
  for (const leg of M.GOB_LEGS) check(leg, M.GOB_PAL, 'goblin bacak');
});

test('ultima kayıt/kimlik: yalnız ultima temasında 3 yeni katman; diğerlerinde yok', () => {
  assert.deepEqual(M.layerIdsFor('ultima'), ULTIMA_IDS);
  assert.deepEqual(M.layerIdsFor('col'), ['monster-sandworm', 'monster-crawler']);
  for (const id of ULTIMA_IDS) assert.ok(M.SPEC[id], `SPEC yok: ${id}`);
  assert.equal(new Set(Object.keys(M.SPEC)).size, Object.keys(M.SPEC).length);
  const F = fakeEnv();
  const ctl = M.createMonsters(F.env);
  ctl.sync('ultima');
  assert.deepEqual(ctl.ids(), ULTIMA_IDS.slice().sort());
  assert.deepEqual(Array.from(F.regs.keys()).sort(), ULTIMA_IDS.slice().sort());
  for (const id of ULTIMA_IDS) assert.equal(F.regs.get(id).kind, 'canavar');
  assert.equal(F.body.children.length, 3);
  // Başka temaya geçince tamamen kalkar, rAF kalmaz
  ctl.sync('col');
  assert.equal(F.regs.has('monster-dragonling'), false);
  assert.equal(F.body.children.some((c) => ULTIMA_IDS.includes(c.attrs['data-monster'])), false);
  ctl.sync('ultima');
  ctl.sync('gece');
  assert.deepEqual(ctl.ids(), []);
  assert.equal(F.regs.size, 0);
  assert.equal(F.body.children.length, 0);
  assert.equal(F.pending.size, 0, 'rAF kalıntısı kaldı');
});

test('ultima: setPaused rAF döngüsünü durdurur ve devam ettirir', () => {
  const F = fakeEnv({ now: { v: 1000 } });
  const ctl = M.createMonsters(F.env);
  ctl.sync('ultima');
  assert.equal(F.pending.size, 3);
  const dr = F.regs.get('monster-dragonling').api;
  dr.setPaused(true);
  assert.equal(ctl.isPaused('monster-dragonling'), true);
  assert.equal(F.pending.size, 2, 'duraklatınca rAF iptal edilmeli');
  dr.setPaused(false);
  assert.equal(F.pending.size, 3, 'devam ettirince rAF yeniden istenmeli');
});

test('ultima hareket azaltma: rAF yok, üç katman da yarı saydam sabit kare çizer', () => {
  const F = fakeEnv({ reduced: true });
  const ctl = M.createMonsters(F.env);
  ctl.sync('ultima');
  assert.equal(F.pending.size, 0);
  for (const c of F.body.children) {
    assert.equal(c.style.opacity, '0.5');
    assert.ok(c.ctx.rec.length > 0, `${c.attrs['data-monster']} sabit kare boş`);
  }
});

test('ultima katmanları 900px yatay ve dikey ekranda taşmaz', () => {
  const screens = [[900, 700, 40], [1280, 800, 48], [400, 800, 60], [360, 640, 56]];
  for (const [vw, vh, bar] of screens) {
    for (const id of ULTIMA_IDS) {
      const r = M.cssRect(M.SPEC[id], vw, vh, bar);
      assert.ok(r.left >= 0 && r.top >= 0, `${id} sol/üst taşma ${vw}x${vh}`);
      assert.ok(r.left + r.w <= vw, `${id} yatay taşma ${vw}x${vh}`);
      assert.ok(r.top + r.h <= vh, `${id} dikey taşma ${vw}x${vh}`);
    }
  }
});
