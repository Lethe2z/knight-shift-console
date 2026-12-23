'use strict';
// Şövalye skin şekilleri (skins-knight-shape.js): veri sağlığı, siluet ayrımı, HD (sprites-hd.js) ve 16 px (mascots.js) çizim.
// Çalıştır: node --test test/skins-knight-shape.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
let dongu = null;
globalThis.window = globalThis;
globalThis.document = {
  documentElement: { dataset: {} }, hidden: false,
  createElement: () => ({ style: {}, getContext: () => ctxOf(), remove() {} }),
};
globalThis.requestAnimationFrame = (fn) => { dongu = fn; return 0; };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
const KN = require('../src/shared/skins-knight.js').knight;
globalThis.DCSkins = { knight: KN, chicken: require('../src/shared/skins-chicken.js').chicken };
globalThis.DCSkinAcc = require('../src/ui/characters/skins-acc.js');
globalThis.DCMiniLook = require('../src/ui/characters/mini-look-utils.js');
const K = globalThis.DCSkinSekil = require('../src/ui/characters/skins-knight-shape.js');
const H = globalThis.DCSpritesHD = require('../src/ui/characters/sprites-hd.js');
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src/ui/characters/mascots.js'), 'utf8'), { filename: 'src/ui/characters/mascots.js' });
const M = globalThis.Mascots;

function ctxOf() {
  const m = new Map();
  return { m, fillStyle: '', clearRect() { m.clear(); }, fillRect(x, y, w, h) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) m.set((x + i) + ',' + (y + j), this.fillStyle); } };
}
const HEPSI = Object.assign({}, K.SEKIL, K.KOSTUM);
const pal = (sk) => H.basePal('knight', sk || null, null);
const siluet = (m) => new Set(m.keys());
const cagri = (o, who) => { const c = []; H.draw({ fillStyle: '', fillRect(x, y) { c.push(x + ',' + y + this.fillStyle); } }, who || 'knight', null, 60, 60, o); return c.join('|'); };

test('veri: 30 skinin ve üç eski kostümün şekli var; her karakter bir renge çözülür', () => {
  assert.deepEqual(Object.keys(K.SEKIL), KN.map((s) => s.id));
  assert.deepEqual(K.KOSTUMLER, ['doom', 'xmas', 'ultima']);
  for (const [id, r] of Object.entries(HEPSI)) {
    assert.ok(K.BACAK[r.bacak] && K.BACAK[r.bacak].length === 4, `${id} bacak`);
    assert.ok(K.SILAH[r.silah] && K.SILAH[r.silah].length % 2 === 1, `${id} silah`);
    assert.ok(r.bas.length <= 9, `${id} başlık boyuna taşıyor`);
    for (const p of r.arka || []) if (p.kareler) assert.equal(p.kareler.length, 4, id);
    const satirlar = [r.bas, r.ust, K.SILAH[r.silah], ...K.BACAK[r.bacak], ...(r.arka || []).flatMap((p) => p.kareler || [p.rows]), ...(r.sal || []).flatMap((p) => p.rows)].flat();
    for (const ch of new Set(satirlar.join(''))) {
      if (ch === '.') continue;
      const m = Object.keys(K.MALZEME).find((k) => K.MALZEME[k].includes(ch));
      assert.ok(m ? r.mal[m] || (r.malSilah && r.malSilah[m]) : (r.ek && r.ek[ch]) || K.SABIT[ch], `${id}: '${ch}' rengi yok`);
    }
  }
});

test('ton: her malzeme 4 ayrı ton, ışıktan derine koyulaşır, saf siyah yok', () => {
  const par = (h) => [1, 3, 5].reduce((a, i, k) => a + parseInt(h.slice(i, i + 2), 16) * [3, 5, 2][k], 0);
  for (const [id, r] of Object.entries(HEPSI)) for (const v of Object.values(r.mal)) {
    const sk = KN.find((s) => s.id === id), ana = v[0] === '@' ? pal(sk)[v[1]] : v;
    const t = K.tonlar(ana);
    assert.equal(new Set(t).size, 4, `${id} ${ana}`);
    assert.equal(t[1], ana);
    for (let i = 1; i < 4; i++) assert.ok(par(t[i]) < par(t[i - 1]), `${id} ${t}`);
    assert.ok(!t.includes('#000000'));
  }
  for (const id of Object.keys(HEPSI)) {
    const s = K.coz(id, K.KOSTUM[id] ? id : null);
    assert.notEqual(K.kontur(s, pal()), '#000000');
  }
});

test('siluet: 30 skin ve 3 kostüm birbirinden belirgin farklı; 4 yürüyüş karesi ayrı', () => {
  const s = KN.map((sk) => [sk.id, siluet(K.hucreler(K.coz(sk.id, null), 0, pal(sk)))])
    .concat(K.KOSTUMLER.map((k) => [k, siluet(K.hucreler(K.coz(null, k), 0, pal()))]));
  for (let i = 0; i < s.length; i++) for (let j = 0; j < i; j++) {
    const fark = [...s[i][1]].filter((k) => !s[j][1].has(k)).length + [...s[j][1]].filter((k) => !s[i][1].has(k)).length;
    assert.ok(fark >= 16, `${s[i][0]} ile ${s[j][0]} siluet farkı ${fark}`);
  }
  for (const sk of KN) {
    const k = [0, 1, 2, 3].map((f) => JSON.stringify([...K.hucreler(K.coz(sk.id, null), f, pal(sk))]));
    assert.equal(new Set(k).size, 4, sk.id);
  }
});

test('sınır ve düğümler: üst satır -2, taban 16; kafa (5,2) ve sol el (1,10) dolu', () => {
  for (const [id, r] of Object.entries(HEPSI)) for (let f = 0; f < 4; f++) for (const t of [0, 0.3]) {
    const h = K.hucreler(K.coz(id, K.KOSTUM[id] ? id : null), f, pal(), { t });
    const ys = [...h.values()].map((c) => c.y), xs = [...h.values()].map((c) => c.x);
    assert.ok(Math.min(...ys) >= -2 && Math.max(...ys) === 16, `${id}/${f} satır`);
    assert.ok(Math.min(...xs) >= -7 && Math.max(...xs) <= 11, `${id}/${f} sütun`);
    assert.ok(h.has('5,2') && h.has('1,10') && r, `${id}/${f} düğüm boş`);
  }
});

test('eşya: her açıda ele bitişik, el hücresi açık; uzayan vuruşta uç da uzar', () => {
  const enUzak = (l) => Math.max(...l.map((c) => Math.hypot(c.x, c.y)));
  for (const id of Object.keys(HEPSI)) {
    const s = K.coz(id, K.KOSTUM[id] ? id : null);
    for (const [mode, t] of [['idle', 0], ['dance', 0.3], ['run', 0], ['run', 0.1], ['run', 0.3], ['run', 0.5]]) {
      const l = K.silah(s, H.swordGeom(mode, t), pal());
      assert.ok(!l.some((c) => !c.x && !c.y), `${id} el örtülü`);
      assert.ok(l.some((c) => Math.max(Math.abs(c.x), Math.abs(c.y)) === 1), `${id}/${mode}/${t} elden kopuk`);
    }
    assert.ok(enUzak(K.silah(s, { ang: 0.05, len: 11 }, pal())) > enUzak(K.silah(s, { ang: 0.05, len: 8 }, pal())), id);
  }
});

test('tutuş: yumruk sapın önünde, kol omuza bağlı; neon ve astronotta el eşyadan ayrı renk', () => {
  for (const id of Object.keys(HEPSI)) {
    const costume = K.KOSTUM[id] ? id : null, s = K.coz(id, costume), sk = KN.find((k) => k.id === id) || KN[0], p = H.basePal('knight', sk, costume);
    for (const [mode, t] of [['idle', 0], ['dance', 0.3], ['run', 0], ['run', 0.1], ['run', 0.3], ['run', 0.5]]) {
      const pose = H.swordPose(mode, t, false), tut = K.tutus(s, pose, p);
      if (pose.ang < -Math.PI / 2) continue; // geriye yatık kol başın arkasında kalabilir (aşağıdaki test)
      assert.ok(tut.filter((c) => c.el).length >= 2 && tut.some((c) => !c.el), `${id}/${mode}/${t} yumruk ya da kol yok`);
      assert.ok(tut.some((c) => c.x === pose.shoulder.x && c.y === pose.shoulder.y), id);
      const m = new Map(), r = { size: 48, sword: true, mode, t, frame: 0, reduced: false, skin: sk, costume };
      H.draw({ fillStyle: '', fillRect(x, y) { m.set(x + ',' + y, this.fillStyle); } }, 'knight', null, 60, 60, r);
      // Yumruk bloğunun orta pikseli eşya değil el rengidir.
      const h = H.swordAnchor(0, 48, { mode, t, hand: pose.hand }), el = tut.find((c) => c.x === pose.hand.x && c.y === pose.hand.y).c, sicak = H.warmOf(costume);
      assert.equal(m.get((60 + h.x + 1) + ',' + (60 + h.y + 1)), sicak ? H.warmHex(el, sicak) : el, `${id}/${mode}/${t} el örtülü`);
    }
    const e = K.kolRenk(s, p).el, yakin = K.silah(s, H.swordGeom('idle', 0), p).filter((c) => c.x === 1 && c.y === 0);
    if (id === 'siber-ronin' || id === 'astronot') assert.ok(yakin.every((c) => c.c !== e), `${id} el eşyayla aynı renk`);
  }
});

test('kaldırılan eşya ve geriye yatan el başın önüne geçmez (HD ve 16 px)', () => {
  const host = { offsetWidth: 56, clientWidth: 56, isConnected: true, appendChild() {} };
  document.documentElement.dataset.theme = 'gece';
  for (const sk of KN) {
    M.setSkins({ knight: sk.id });
    const s = K.coz(sk.id, null), p = pal(sk);
    for (let t = 0; t < 0.62; t += 0.03) {
      const pose = H.swordPose('run', t, false), fr = Math.floor(t / 0.07) % 4;
      const o = { size: 48, mode: 'run', t, frame: fr, reduced: false, skin: sk };
      const ciz = (sword) => { const m = new Map(); H.draw({ fillStyle: '', fillRect(x, y) { m.set(x + ',' + y, this.fillStyle); } }, 'knight', null, 60, 60, Object.assign({ sword }, o)); return m; };
      const var_ = ciz(true), yok = ciz(false), h = H.swordAnchor(0, 48, { mode: 'run', t, hand: pose.hand });
      const kol = new Set(K.tutus(s, pose, p).map((c) => c.x + ',' + c.y));
      const st = M.chase(host, { scale: 1, mode: 'run', temaLook: true, focus: 'knight' });
      st.ctx = ctxOf(); st.t = t; st.draw();
      const h16 = K.hucreler(s, fr, p, { kolsuz: true, t });
      for (const key of K.basHucre(s, fr, p, { kolsuz: true, t })) {
        if (kol.has(key)) { assert.ok(pose.ang >= -Math.PI / 2, `${sk.id} ${t} el yüzde`); continue; }
        const [x, y] = key.split(',').map(Number);
        const q = (60 + h.x + (x - pose.hand.x) * 3 + 1) + ',' + (60 + h.y + (y - pose.hand.y) * 3 + 1);
        assert.equal(var_.get(q), yok.get(q), `${sk.id} ${t} HD baş ${key}`);
        assert.equal(st.ctx.m.get((22 + x) + ',' + (2 + (fr % 2 ? -1 : 0) + y)), h16.get(key).c, `${sk.id} ${t} mini baş ${key}`);
      }
    }
  }
  M.setSkins({ knight: 'klasik' });
});

test('Orta Dünya, Miami, Ghetto: eşya ve geriye yatan el başın önüne geçmez (HD ve 16 px)', () => {
  const KT = require('../src/ui/characters/costume-themes.js'), host = { offsetWidth: 56, clientWidth: 56, isConnected: true, appendChild() {} };
  M.setSkins({ knight: 'klasik' });
  for (const costume of KT.TEMALAR) {
    document.documentElement.dataset.theme = costume;
    for (let t = 0; t < 0.62; t += 0.02) {
      const pose = H.swordPose('run', t, false), fr = Math.floor(t / 0.07) % 4, kol = new Set(pose.arm.map((c) => c.x + ',' + c.y));
      const ciz = (sword) => { const m = new Map(); H.draw({ fillStyle: '', fillRect(x, y) { m.set(x + ',' + y, this.fillStyle); } }, 'knight', null, 60, 60, { size: 48, mode: 'run', t, frame: fr, reduced: false, costume, sword }); return m; };
      const a = ciz(true), b = ciz(false), h = H.swordAnchor(0, 48, { mode: 'run', t, hand: pose.hand });
      const st = M.chase(host, { scale: 1, mode: 'run', temaLook: true, focus: 'knight' });
      st.ctx = ctxOf(); st.t = t; st.draw();
      const silahsiz = H.sourceCells('knight', fr, { costume }, M._hd.palFor('knight', null, costume), null, false);
      for (const key of KT.basHucre(costume, H.SRC.KN_TOP, fr)) {
        if (kol.has(key) && pose.ang >= -Math.PI / 2) continue;
        const [x, y] = key.split(',').map(Number);
        const q = (60 + h.x + (x - pose.hand.x) * 3 + 1) + ',' + (60 + h.y + (y - pose.hand.y) * 3 + 1);
        assert.equal(a.get(q), b.get(q), `${costume} ${t.toFixed(2)} HD baş ${key}`);
        assert.equal(st.ctx.m.get((22 + x) + ',' + (2 + (fr % 2 ? -1 : 0) + y)), silahsiz.get(key).col, `${costume} ${t.toFixed(2)} mini baş ${key}`);
      }
    }
  }
  document.documentElement.dataset.theme = 'gece';
});

test('esneklik: çok hafif, döngüde kesintisiz; eşya bütün kalır, azaltılmış harekette yok', () => {
  for (const mode of ['idle', 'run', 'dance']) for (let t = 0; t < 1.24; t += 0.002) {
    const a = H.esneklik(mode, t), b = H.esneklik(mode, t + 0.002);
    assert.ok(Math.abs(a.bukum) <= (mode === 'idle' ? 0.3 : 1.8) && Math.abs(a.uzama) <= (mode === 'idle' ? 0.03 : 0.09), `${mode} ${t} fazla esnek`);
    assert.ok(Math.abs(a.bukum - b.bukum) < 0.2 && Math.abs(a.uzama - b.uzama) < 0.01, `${mode} ${t} sıçrama`);
  }
  for (const costume of [null, 'ghetto']) for (let t = 0; t < 0.62; t += 0.03) {
    const s = costume ? null : K.coz('klasik', null);
    const kati = H.swordPx(48, 'run', t, 0, 0, costume, s, pal()), es = H.swordPx(48, 'run', t, 0, 0, costume, s, pal(), H.esneklik('run', t));
    assert.ok(Math.abs(es.length - kati.length) < kati.length * 0.2, `${costume} ${t} boyut`);
    const kalan = new Set(es.map((p) => p.x + ',' + p.y).concat(['0,0', '0,1', '0,2', '1,0', '1,1', '1,2', '2,0', '2,1', '2,2'])), yigin = [kalan.values().next().value]; kalan.delete(yigin[0]);
    while (yigin.length) { const [x, y] = yigin.pop().split(',').map(Number); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if (kalan.delete((x + i) + ',' + (y + j))) yigin.push((x + i) + ',' + (y + j)); }
    assert.equal(kalan.size, 0, `${costume} ${t} kopuk parça`);
  }
  const ciz = (t) => cagri({ size: 48, frame: 0, sword: true, mode: 'idle', t, reduced: true, costume: 'ghetto' });
  assert.equal(ciz(0), ciz(0.6));
});

test('tavuk: koşunun hiçbir karesinde göz gibi görünen kapalı delik yok (30 skin, tüm kostümler)', () => {
  const CH = globalThis.DCSkins.chicken;
  const liste = CH.map((s) => [s, null]).concat(['doom', 'xmas', 'ultima', 'ortadunya', 'miami', 'ghetto', 'despot'].map((k) => [CH[0], k]));
  for (const [sk, costume] of liste) for (let f = 0; f < 4; f++) {
    const c = H.sourceCells('chicken', f, { costume }, H.basePal('chicken', sk, costume), H.accBySkin('chicken', sk, costume), true);
    for (let x = -3; x < 14; x++) for (let y = -5; y < 9; y++) {
      if (!c.has(x + ',' + y)) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !c.has((x + a) + ',' + (y + b))), `${sk.id}/${costume}/${f} delik ${x},${y}`);
    }
  }
});

test('kostüm kuralı: Orta Dünya/Ghetto/Miami eski yoldan (şekil yok); ultima skinin başlığını korur', () => {
  for (const tema of ['ortadunya', 'ghetto', 'miami', 'despot']) for (const sk of KN) {
    assert.equal(K.coz(sk.id, tema), null);
    const p = H.basePal('knight', sk, tema), acc = H.accBySkin('knight', sk, tema);
    assert.deepEqual(H.render('knight', 48, { frame: 1, costume: tema, sekil: sk.id }, p, acc), H.render('knight', 48, { frame: 1, costume: tema }, p, acc), `${tema}/${sk.id}`);
  }
  const u = K.coz('viking', 'ultima');
  assert.equal(u.bas, K.SEKIL.viking);
  assert.equal(u.govde, K.KOSTUM.ultima);
  assert.equal(K.coz('viking', 'doom').bas, K.KOSTUM.doom);
});

test('drift: 16 px mini sahne ile HD kaynak ızgarası aynı hücreleri çizer (skin ve eski kostümler)', () => {
  const host = { offsetWidth: 56, clientWidth: 56, isConnected: true, appendChild() {} };
  const durum = KN.map((s) => ['gece', null, s]).concat([['doom', 'doom', KN[0]], ['yilbasi', 'xmas', KN[0]], ['ultima', 'ultima', KN[12]]]);
  for (const [tema, costume, sk] of durum) {
    document.documentElement.dataset.theme = tema;
    M.setSkins({ knight: sk.id });
    const st = M.chase(host, { scale: 1, mode: 'idle', temaLook: true, focus: 'knight' });
    st.ctx = ctxOf(); st.draw();
    const pose = H.swordPose('idle', 0, false), p = M._hd.palFor('knight', null, costume);
    const esya = new Set(K.silah(K.coz(sk.id, costume), H.swordGeom('idle', 0), p).map((s) => (pose.hand.x + s.x) + ',' + (pose.hand.y + s.y)));
    for (const [key, c] of H.sourceCells('knight', 0, { costume, sekil: sk.id, armPose: pose, t: 0 }, p, null, false)) {
      if (!esya.has(key)) assert.equal(st.ctx.m.get((22 + c.c) + ',' + (2 + c.r)), c.col, `${tema}/${sk.id} ${key}`);
    }
  }
  document.documentElement.dataset.theme = 'gece';
  M.setSkins({ knight: 'klasik' });
});

test('seçili skin HD çizime yansır; bilinmeyen kimlik klasiğe düşer', () => {
  const o = { size: 48, frame: 0, sword: true, mode: 'idle' };
  const gor = new Set(KN.map((s) => { M.setSkins({ knight: s.id }); return cagri(o); }));
  assert.equal(gor.size, 30);
  M.setSkins({ knight: 'boyle-skin-yok' });
  const yok = cagri(o);
  M.setSkins({ knight: 'klasik' });
  assert.equal(yok, cagri(o));
});

test('kilitli önizleme: kendi silueti tek koyu renk; açık önizleme renkli', () => {
  const cizdir = (locked) => {
    let c = null;
    const eski = document.createElement;
    document.createElement = () => ({ style: {}, getContext: () => (c = ctxOf()), remove() {} });
    const p = M.preview({ offsetWidth: 24, clientWidth: 24, isConnected: true, appendChild() {} }, 'knight', 'viking', { scale: 1, locked, pose: 'sabit' });
    document.createElement = eski;
    for (let i = 1; i < 20; i++) dongu(performance.now() + i * 50);
    p.dispose();
    return [...c.m].filter(([, v]) => !v.startsWith('rgba'));
  };
  const kilit = cizdir(true), acik = cizdir(false);
  assert.ok(kilit.length > 60);
  assert.deepEqual([...new Set(kilit.map((k) => k[1]))], ['#0c0b12']);
  assert.deepEqual(kilit.map((k) => k[0]), acik.map((k) => k[0]), 'aynı siluet');
  assert.ok(new Set(acik.map((k) => k[1])).size > 8);
});

test('profil pozu: kolsuz gövde + kol, eldiven rengi şekilden', () => {
  for (const sk of KN) {
    const c = ctxOf(), s = K.coz(sk.id, null);
    M.drawLook(c, 'knight', sk.id, 0, 0, { legFrame: 0, armless: true });
    M.drawPoseArm(c, sk.id, 0, 0, { shoulder: { x: 8, y: 8 }, hand: { x: 11, y: 5 } });
    assert.equal(c.m.get('11,5'), K.kolRenk(s, pal(sk)).el, sk.id);
  }
});

test('index.html: şekil dosyası mascots.js ve sprites-hd.js öncesinde yüklenir', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/ui/index.html'), 'utf8');
  const i = html.indexOf('src="characters/skins-knight-shape.js"');
  assert.ok(i > 0 && i < html.indexOf('src="characters/mascots.js"') && i < html.indexOf('src="characters/sprites-hd.js"'));
});
