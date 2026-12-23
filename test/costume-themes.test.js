'use strict';
// Şekilli tema kostümleri (costume-themes.js): veri sağlığı, HD çizim (sprites-hd.js) ve klasik mini çizim (mascots.js).
// Çalıştır: node --test test/costume-themes.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
globalThis.window = globalThis;
globalThis.document = {
  documentElement: { dataset: {} }, hidden: false,
  createElement: () => ({ style: {}, getContext: () => ({}), remove() {} }),
};
globalThis.requestAnimationFrame = () => 0;
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
const KN = require('../src/shared/skins-knight.js').knight, CH = require('../src/shared/skins-chicken.js').chicken;
globalThis.DCSkins = { knight: KN, chicken: CH };
globalThis.DCSkinAcc = require('../src/ui/characters/skins-acc.js');
globalThis.DCMiniLook = require('../src/ui/characters/mini-look-utils.js');
const K = require('../src/ui/characters/costume-themes.js');
const H = globalThis.DCSpritesHD = require('../src/ui/characters/sprites-hd.js');
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src/ui/characters/mascots.js'), 'utf8'), { filename: 'src/ui/characters/mascots.js' });
const M = globalThis.Mascots;

const TEMALAR = ['ortadunya', 'ghetto', 'miami', 'despot'];
const WHO = ['knight', 'chicken'];
const izgara = (who, tema, fr, sk, o) => H.sourceCells(who, fr, Object.assign({ costume: tema }, o),
  H.basePal(who, sk || null, tema), H.accBySkin(who, sk || null, tema), false);
const siluet = (m) => [...m.keys()].sort().join('|');

test('veri: 3 tema, her harfin rengi var, kareli parçalar 4 kare', () => {
  assert.deepEqual([...K.TEMALAR].sort(), [...TEMALAR].sort());
  for (const tema of TEMALAR) for (const who of WHO) {
    const k = K.al(tema, who);
    assert.ok(k.parcalar.some((p) => p.z === 'bas'), `${tema}/${who} başlık yok`);
    assert.ok(k.parcalar.some((p) => p.z === 'on'), `${tema}/${who} giysi yok`);
    for (const c of Object.values(k.pal)) assert.match(c, /^#[0-9a-f]{6}$/);
    for (const p of k.parcalar) {
      assert.ok(['arka', 'bacak', 'on', 'bas'].includes(p.z));
      if (p.kareler) assert.equal(p.kareler.length, 4);
      for (const rows of p.kareler || [p.rows]) for (const ch of rows.join('')) {
        assert.ok(ch === '.' || k.pal[ch], `${tema}/${who}/${p.z}: '${ch}' rengi yok`);
      }
    }
  }
});

test('şekil: silüet kostümsüz hâlden ve diğer temalardan farklı (yalnız renk değil)', () => {
  for (const who of WHO) for (let fr = 0; fr < 4; fr++) {
    const s = [null, ...TEMALAR].map((t) => siluet(izgara(who, t, fr)));
    assert.equal(new Set(s).size, 5, `${who}/${fr}`);
  }
});

test('sınır: başlık mini sahnenin (20 satır) dışına taşmaz', () => {
  for (const tema of TEMALAR) for (const who of WHO) for (let fr = 0; fr < 4; fr++) {
    const ust = Math.min(...[...izgara(who, tema, fr).values()].map((c) => c.r));
    assert.ok(ust >= (who === 'knight' ? -1 : -5), `${tema}/${who} üst satır ${ust}`);
  }
});

test('ultima, doom, xmas ve temasız çizimde şekil katmanı yok', () => {
  for (const t of ['ultima', 'doom', 'xmas', null, 'gece']) {
    assert.equal(K.al(t, 'knight'), null);
    assert.deepEqual(K.katman(t, 'chicken', 'bas', 0), []);
    assert.equal(K.silah(t, H.swordSource('idle', 0)), null);
    assert.equal(K.accKalir(t, 'crown'), true);
  }
});

test('skin: paleti korunur; aksesuar yalnız kostümün boş bıraktığı yerdeyse kalır', () => {
  assert.equal(K.accKalir('ortadunya', 'crown'), false);
  assert.equal(K.accKalir('ortadunya', 'wings'), false, 'pelerin kanadın yerinde');
  assert.equal(K.accKalir('ortadunya', 'shades'), true);
  assert.equal(K.accKalir('ghetto', 'cape'), true);
  assert.equal(K.accKalir('ghetto', 'scarf'), false, 'zincir boyunda');
  assert.equal(K.accKalir('miami', 'mask'), false, 'gözlük gözde');
  assert.equal(K.accKalir('miami', 'scarf'), true);
  for (const id of Object.keys(K.ACC_YER)) assert.ok(globalThis.DCSkinAcc.ACC[id], `bilinmeyen aksesuar ${id}`);
  for (const tema of TEMALAR) for (const [who, list] of [['knight', KN], ['chicken', CH]]) for (const sk of list) {
    const beklenen = !!sk.acc && K.accKalir(tema, sk.acc);
    assert.equal(!!H.accBySkin(who, sk, tema), beklenen, `${tema}/${sk.id} HD`);
    assert.equal(!!M._hd.accFor(who, sk.id, tema), beklenen, `${tema}/${sk.id} mascots`);
    const ana = who === 'knight' ? 'H' : 'W';
    if (sk.pal[ana]) assert.ok([...izgara(who, tema, 0, sk).values()].some((c) => c.col === sk.pal[ana]), `${tema}/${sk.id} skin rengi görünmüyor`);
  }
});

test('eşya: her fazda klasik bıçak ekseni korunur, tema rengi alır', () => {
  for (const tema of TEMALAR) for (const [mode, t] of [['idle', 0], ['dance', 0.3], ['run', 0.05], ['run', 0.3], ['run', 0.5]]) {
    const src = H.swordSource(mode, t), oz = K.silah(tema, src);
    const yer = new Set(oz.map((s) => s.x + ',' + s.y));
    for (const s of src.filter((q) => q.kind !== 'guard')) assert.ok(yer.has(s.x + ',' + s.y), `${tema}/${mode}/${t}`);
    assert.ok(!oz.some((s) => s.c === H.SW.blade));
  }
});

test('drift: klasik mini çizim, HD kaynak ızgarasıyla aynı kostümü çizer', () => {
  const ctxOf = () => {
    const m = new Map();
    return { m, fillStyle: '', clearRect() {}, fillRect(x, y) { m.set(x + ',' + y, this.fillStyle); } };
  };
  const host = { offsetWidth: 56, clientWidth: 56, isConnected: true, appendChild() {} };
  for (const tema of TEMALAR) for (const [k, c] of [['klasik', 'klasik'], ['pijama', 'uykucu']]) {
    document.documentElement.dataset.theme = tema;
    M.setSkins({ knight: k, chicken: c });
    for (const [who, x0, y0, sk] of [['knight', 22, 2, KN.find((s) => s.id === k)], ['chicken', 22, 10, CH.find((s) => s.id === c)]]) {
      const st = M.chase(host, { scale: 1, mode: 'idle', temaLook: true, focus: who });
      st.ctx = ctxOf();
      st.draw();
      const pose = who === 'knight' ? H.swordPose('idle', 0, false) : null;
      const pal = M._hd.palFor(who, null, tema);
      const hd = H.sourceCells(who, 0, { costume: tema, armPose: pose }, pal, H.accBySkin(who, sk, tema), false);
      const esya = new Set(pose ? K.silah(tema, H.swordSource('idle', 0)).map((s) => (pose.hand.x + s.x) + ',' + (pose.hand.y + s.y)) : []);
      for (const [key, cell] of hd) {
        if (esya.has(key)) continue;
        assert.equal(st.ctx.m.get((x0 + cell.c) + ',' + (y0 + cell.r)), cell.col, `${tema}/${who}/${k} hücre ${key}`);
      }
    }
  }
  M.setSkins({ knight: 'klasik', chicken: 'klasik' });
});

test('index.html: costume-themes.js, sprites-hd.js öncesinde yüklenir', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/ui/index.html'), 'utf8');
  const i = html.indexOf('src="characters/costume-themes.js"');
  assert.ok(i > 0 && i < html.indexOf('src="characters/sprites-hd.js"'));
});
