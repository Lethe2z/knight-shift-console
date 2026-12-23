'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Sayfa sözleşmesi (statik tarama) + çizim modülü (sahte ctx, yalnız fillStyle ve fillRect).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../src/ui/atari/atari-art');
const G = require('../src/ui/atari/atari-game-utils');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const HTML = read('src/ui/atari/atari.html');
const CSS = read('src/ui/atari/atari.css');
const JS = read('src/ui/atari/atari.js');

// Sahte ctx: yalnızca fillStyle ve fillRect; her çağrıyı kaydeder. Başka bir yöntem çağrılırsa hata verir.
function fakeCtx() {
  const rec = [];
  const ctx = {
    _fill: '#000000',
    get fillStyle() { return this._fill; },
    set fillStyle(v) { this._fill = v; },
    fillRect(x, y, w, h) { rec.push({ x, y, w, h, c: this._fill }); },
  };
  return { ctx, rec };
}

// ---------- HTML: CSP, satır içi script ve olay yasağı, dış dosyalar ----------
test('html: CSP tam sözleşme metniyle; connect-src none; satır içi script yok', () => {
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(HTML);
  assert.ok(csp, 'CSP meta yok');
  assert.equal(csp[1], "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'none'");
  assert.match(csp[1], /connect-src 'none'/);
  const scripts = HTML.match(/<script\b[^>]*>/gi) || [];
  assert.ok(scripts.length >= 3, 'üç script beklenir');
  for (const s of scripts) assert.match(s, /\ssrc="[^"]+"/, `satır içi script: ${s}`);
  const inlineBody = HTML.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  assert.equal(/<script\b/i.test(inlineBody), false);
});

test('html: olay işleyici özniteliği yok (onclick vb.)', () => {
  assert.equal(/\son[a-z]+\s*=/i.test(HTML), false, 'on* olay özniteliği bulundu');
});

test('html: script ve stil dosyaları var olan yerel dosyalar', () => {
  const srcs = [...HTML.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map((m) => m[1]);
  assert.deepEqual(srcs, ['../../shared/i18n-en.js', '../../shared/i18n.js', 'atari-game-utils.js', 'atari-art.js', 'atari.js']);
  for (const s of srcs) assert.ok(fs.existsSync(path.join(ROOT, 'src/ui/atari', s)), `${s} yok`);
  const css = /<link rel="stylesheet" href="([^"]+)"/.exec(HTML);
  assert.ok(css && fs.existsSync(path.join(ROOT, 'src/ui/atari', css[1])), 'stil dosyası yok');
});

test('html: düğmeler yalnız beklenen eylemleri taşır (küçült/büyüt/kapat simgesi yok)', () => {
  const acts = [...HTML.matchAll(/data-act="([^"]+)"/g)].map((m) => m[1]);
  const allowed = new Set(['start', 'scores', 'quit', 'back', 'yes', 'no']);
  for (const a of acts) assert.ok(allowed.has(a), `beklenmeyen eylem: ${a}`);
  assert.ok(acts.includes('quit'));
  assert.equal(/minimi[sz]e|maximi[sz]e|kucult|buyut|kapat/i.test(HTML), false, 'pencere simgesi metni var');
});

test('html: menü rolleri ve canvas erişilebilirlik etiketi', () => {
  assert.match(HTML, /role="menu"/);
  assert.match(HTML, /role="menuitem"/);
  assert.match(HTML, /<canvas id="game"[^>]*aria-label="[^"]+"/);
  assert.match(HTML, /BAŞLA/);
  assert.match(HTML, /SKOR TABLOSU/);
  assert.match(HTML, /ÇIKIŞ/);
});

test('html: rıza metni sözleşmeyle aynı ve takma ad alanı var', () => {
  assert.ok(HTML.includes('Takma adın ve skorun herkese açık skor tablosunda görünecek. Paylaşılsın mı?'));
  assert.match(HTML, /id="nameIn"[^>]*maxlength="20"/);
  assert.match(HTML, /Evet/);
  assert.match(HTML, /Hayır/);
});

// ---------- CSS: boyut sınırları ve sürükleme bölgesi ----------
function cssBlock(selector) {
  const re = new RegExp(`(^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm');
  const m = re.exec(CSS);
  assert.ok(m, `${selector} bloğu yok`);
  return m[2];
}
const px = (block, prop) => {
  const m = new RegExp(`(?:^|[;\\s])${prop}:\\s*(\\d+)px`).exec(block);
  return m ? Number(m[1]) : null;
};

test('css: pencere 560x470 içinde; TV kasası 540x440 ve ekran 3x ölçekli (480x360)', () => {
  const body = cssBlock('html, body');
  assert.equal(px(body, 'width'), 560);
  assert.equal(px(body, 'height'), 470);
  const tv = cssBlock('.tv');
  assert.ok(px(tv, 'width') <= 560 && px(tv, 'height') <= 470);
  assert.equal(px(tv, 'width'), 540);
  assert.equal(px(tv, 'height'), 440);
  const scr = cssBlock('.screen');
  assert.equal(px(scr, 'width'), 480);
  assert.equal(px(scr, 'height'), 360);
  assert.equal(480, 3 * G.LOGICAL_W, 'ekran genişliği tam ölçek');
  assert.equal(360, 3 * G.LOGICAL_H, 'ekran yüksekliği tam ölçek');
});

test('css: üst kasa sürükleme bölgesi, ekran ve alt düğmeler sürüklenmez', () => {
  assert.match(cssBlock('.tv-top'), /-webkit-app-region:\s*drag/);
  assert.match(cssBlock('.screen'), /-webkit-app-region:\s*no-drag/);
  assert.match(cssBlock('.tv-bottom'), /-webkit-app-region:\s*no-drag/);
});

test('css: piksel ölçek için görüntü yumuşatma kapalı', () => {
  assert.match(CSS, /image-rendering:\s*pixelated/);
});

// ---------- JS: güvenlik, sözleşme adları, klavye, blur, animasyon ----------
test('js: innerHTML / insertAdjacentHTML / eval yok; metinler textContent', () => {
  assert.equal(/\.innerHTML\b|insertAdjacentHTML|outerHTML|document\.write|\beval\(|new Function/.test(JS), false);
  assert.match(JS, /textContent/);
});

test('js: dc.atari sözleşme adları (close, data.get/setConsent/setName/recordLocal/submit/list)', () => {
  const dataNames = new Set([...JS.matchAll(/DATA\.(\w+)/g)].map((m) => m[1]));
  const allowed = new Set(['get', 'setConsent', 'setName', 'recordLocal', 'submit', 'list']);
  for (const n of dataNames) assert.ok(allowed.has(n), `sözleşmede olmayan veri çağrısı: ${n}`);
  for (const n of allowed) assert.ok(dataNames.has(n), `veri çağrısı kullanılmıyor: ${n}`);
  const apiNames = new Set([...JS.matchAll(/API\.(\w+)/g)].map((m) => m[1]));
  for (const n of apiNames) assert.ok(['close', 'data'].includes(n), `sözleşmede olmayan API: ${n}`);
  assert.match(JS, /API\.close/);
  assert.match(JS, /window\.dc && window\.dc\.atari|window\.dc\.atari/);
});

test('js: klavye ve pencere anahtar kelimeleri (ESC, P, ok tuşları, Enter, blur, görünürlük)', () => {
  for (const k of ["'Escape'", "'ArrowUp'", "'ArrowDown'", "'Enter'", "'KeyP'", "'KeyA'", "'KeyD'", "'blur'", "'visibilitychange'"]) {
    assert.ok(JS.includes(k), `${k} yok`);
  }
  assert.ok(JS.includes('DURAKLADI'), 'duraklatma mesajı yok');
});

test('js: menü etiketleri sayfada ve rıza akışı', () => {
  assert.ok(JS.includes('SKOR TABLOSU') || HTML.includes('SKOR TABLOSU'));
  assert.ok(JS.includes('setConsent'), 'rıza yok');
  assert.ok(JS.includes("consent === null") || JS.includes('info.consent === null'), 'ilk rıza kontrolü yok');
  assert.ok(JS.includes('networkAllowed'), 'ağ izni kontrolü yok');
});

test('js: animasyonları durdur tercihi (dc.anim.off) ve reduced-motion yedeği; 60 fps ve 30 fps sınırı', () => {
  assert.ok(JS.includes("'dc.anim.off'"));
  assert.ok(JS.includes('prefers-reduced-motion: reduce'));
  assert.ok(/1000 \/ 60/.test(JS) && /1000 \/ 30/.test(JS));
});

test('js: odak kaybı ve gizlilik: pencere pasifken çizim durur (stopLoop)', () => {
  assert.ok(/function pauseGame[\s\S]*stopLoop\(\)/.test(JS));
});

test('js: skor tablosunda geri = ESC/Enter, ok tuşları kaydırır', () => {
  assert.ok(/view === 'scores'[\s\S]*scrollList/.test(JS));
  assert.ok(/k === 'Enter'[\s\S]*goBack\(\)/.test(JS));
});

// ---------- Çizim modülü ----------
// Gerekçe: her gövde tipinin kendi oranı var (coupe alçak, kamyon yüksek); sabit 14x22 yerine boy TIER_SIZES ile
// karşılaştırılır ve üst sınır oyun geometrisinden gelir (kutudan geniş, 30 px şeritten dar).
const CAR_TYPES = ['coupe', 'sedan', 'van', 'hatch', 'truck'];
test('art: sprite şablonları bildirilen boyutta, kutudan geniş ve şeritten dar; yalnız tanımlı karakterler', () => {
  assert.deepEqual([...A.CAR_ROWS], [...A.TEMPLATES.coupe[0]]);
  assert.equal(new Set(A.TYPE_OF_COLOR).size, CAR_TYPES.length, 'her tip trafikte kullanılmalı');
  assert.equal(A.TYPE_OF_COLOR.length, G.COLOR_COUNT);
  for (const type of CAR_TYPES) {
    const t0 = A.TEMPLATES[type][0];
    const [w, h] = A.TIER_SIZES[type][0];
    assert.ok(w >= G.CAR_W && w <= G.LANE_W - 6 && h <= G.CAR_H, `${type} boyutu ${w}x${h}`);
    assert.equal(t0.length, h, `${type} satır sayısı`);
    for (const row of t0) {
      assert.equal(row.length, w, `satır uzunluğu: "${row}"`);
      assert.match(row, /^[obshgGprRkmx.]+$/);
    }
  }
});

test('art: küçük kademeler (4 px genişliğe kadar) doğru boyutta ve ışık karakterini korur', () => {
  for (const type of CAR_TYPES) {
    const sizes = A.TIER_SIZES[type];
    assert.equal(sizes[sizes.length - 1][0], 4);
    sizes.forEach((sz, i) => {
      const rows = A.TEMPLATES[type][i];
      assert.equal(rows.length, sz[1], `${type} kademe ${i} yükseklik`);
      for (const r of rows) assert.equal(r.length, sz[0], `${type} kademe ${i} genişlik`);
      if (i > 0) assert.ok(rows.some((r) => /[pr]/.test(r)), `${type} kademe ${i} stop ışığı yok`);
    });
  }
});

test('art: trafik gövde renkleri plaka/yazı içermez (hex renk dizgeleri)', () => {
  for (const b of A.BODIES) for (const c of b) assert.match(c, /^#[0-9a-f]{6}$/i);
});

test('art: her katman sahte ctx ile çizilir; yalnız fillRect/fillStyle kullanılır', () => {
  const g = G.createGame({ seed: 4 });
  for (let i = 0; i < 300; i++) g.step({ left: i % 70 === 0, right: false }, 1000 / 60);
  const snap = g.snapshot();
  const { ctx, rec } = fakeCtx();
  const seen = new Set();
  A.drawFrame(ctx, snap, g.state.t, { calm: false, onLayer: (n) => seen.add(n) });
  for (const layer of A.LAYERS) assert.ok(seen.has(layer), `katman çizilmedi: ${layer}`);
  assert.ok(rec.length > 100, 'çok az çizim');
  for (const r of rec) {
    assert.ok(Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.w) && Number.isFinite(r.h), 'sayısal olmayan dikdörtgen');
    assert.ok(r.w > 0 && r.h > 0 && r.w <= A.WIDTH && r.h <= A.HEIGHT, `aşırı dikdörtgen: ${JSON.stringify(r)}`);
    assert.equal(typeof r.c, 'string');
  }
});

test('art: calm modunda animasyonlu katmanlar atlanır, şerit akışı ve araçlar çizilir', () => {
  const g = G.createGame({ seed: 4 });
  for (let i = 0; i < 300; i++) g.step({ left: false, right: false }, 1000 / 60);
  const snap = g.snapshot();
  const seen = new Set();
  const { ctx, rec } = fakeCtx();
  A.drawFrame(ctx, snap, 1.7, { calm: true, onLayer: (n) => seen.add(n) });
  for (const layer of A.ANIMATED_LAYERS) assert.equal(seen.has(layer), false, `calm iken animasyon çizildi: ${layer}`);
  for (const layer of ['sky', 'stars', 'skyline', 'ground', 'road', 'barriers', 'dashes', 'lamps', 'traffic', 'player']) {
    assert.ok(seen.has(layer), `calm iken katman eksik: ${layer}`);
  }
  assert.ok(rec.length > 50);
  // Aynı kare, aynı t: birebir aynı (deterministik)
  const a1 = fakeCtx();
  const a2 = fakeCtx();
  A.drawFrame(a1.ctx, snap, 1.7, { calm: true });
  A.drawFrame(a2.ctx, snap, 1.7, { calm: true });
  assert.deepEqual(a1.rec, a2.rec);
});

test('art: calm değilken animasyon t ile değişir (titreme/nabız/yağmur)', () => {
  const g = G.createGame({ seed: 4 });
  const snap = g.snapshot();
  const a1 = fakeCtx();
  const a2 = fakeCtx();
  A.drawFrame(a1.ctx, snap, 0.2, { calm: false });
  A.drawFrame(a2.ctx, snap, 1.7, { calm: false });
  assert.notDeepEqual(a1.rec, a2.rec, 'farklı t aynı kareyi vermemeli');
  const c1 = fakeCtx();
  const c2 = fakeCtx();
  A.drawFrame(c1.ctx, snap, 0.2, { calm: true });
  A.drawFrame(c2.ctx, snap, 1.7, { calm: true });
  assert.deepEqual(c1.rec, c2.rec, 'calm iken t kareyi değiştirmemeli');
});

test('art: çizim bütçesi makul (kare başına fillRect üst sınırı)', () => {
  const g = G.createGame({ seed: 6 });
  for (let i = 0; i < 200; i++) g.step({ left: false, right: false }, 1000 / 60);
  const { ctx, rec } = fakeCtx();
  A.drawFrame(ctx, g.snapshot(), 0.5, { calm: false });
  assert.ok(rec.length < 1800, `kare başına çok fazla çizim: ${rec.length}`);
});

test('art: yukarıda (görünmeyen) trafik çizilmez; alt sınırın dışı da çizilmez', () => {
  const snap = {
    geom: { W: 160, H: 120, LANES: 4, ROAD_X0: 20, LANE_W: 30, CAR_W: 14, CAR_H: 22, PLAYER_Y: 92 },
    x: 65,
    roadOffset: 0,
    cars: [{ lane: 0, y: -60, color: 0 }, { lane: 1, y: 200, color: 1 }],
  };
  const withCars = fakeCtx();
  A.drawFrame(withCars.ctx, snap, 0, { calm: true });
  const noCars = fakeCtx();
  A.drawFrame(noCars.ctx, Object.assign({}, snap, { cars: [] }), 0, { calm: true });
  assert.equal(withCars.rec.length, noCars.rec.length, 'görünmeyen araba çizim eklememeli');
});

test('art: snapshot geometrisi oyun sabitleriyle uyumlu', () => {
  const g = G.createGame({ seed: 1 });
  const geom = g.snapshot().geom;
  assert.equal(geom.LANES, G.LANES);
  assert.equal(geom.CAR_W, G.CAR_W);
  assert.equal(geom.CAR_H, G.CAR_H);
  assert.equal(geom.PLAYER_Y, G.PLAYER_Y);
  assert.equal(A.WIDTH, G.LOGICAL_W);
  assert.equal(A.HEIGHT, G.LOGICAL_H);
});

// ---------- Arkadan 3. şahıs perspektif ----------
test('persp: temas çizgisi s=1 ve alt kenarda; uzaklaştıkça ufka (HZ) yaklaşır; ölçek monoton azalır', () => {
  const P = A.projection;
  assert.equal(P.scaleAt(0), 1);
  assert.equal(P.ysAt(0), P.CONTACT_Y);
  let prevY = Infinity;
  let prevS = Infinity;
  for (let e = 0; e <= 150; e += 1) {
    const y = P.ysAt(e);
    const s = P.scaleAt(e);
    assert.ok(y <= prevY + 1e-9, `e=${e} ekran y yukarı gitti`);
    assert.ok(s <= prevS + 1e-9, `e=${e} ölçek büyüdü`);
    assert.ok(y >= P.HZ && y <= P.CONTACT_Y, `e=${e} ekran y aralık dışı: ${y}`);
    prevY = y;
    prevS = s;
  }
  // Ufukta yol daralır: şerit uçları (ofs ±45) birbirine yaklaşır.
  const wideNear = P.latX(45, 1) - P.latX(-45, 1);
  const wideFar = P.latX(45, P.scaleAt(100)) - P.latX(-45, P.scaleAt(100));
  assert.ok(wideFar < wideNear / 3, 'uzak şeritler yakınlardan çok dar olmalı');
  assert.equal(P.latX(-45, 1), 35, 's=1 şerit merkezi mantıksal konumla aynı');
});

test('persp: tek yönlü akış: aynı dünya işareti derinlik azaldıkça (D arttıkça) ekranda aşağı iner', () => {
  const P = A.projection;
  const worldY = 60; // sabit dünya noktası: e = worldY - D
  let prev = -Infinity;
  for (let D = 0; D <= 60; D += 2) {
    const y = P.ysAt(worldY - D);
    assert.ok(y >= prev - 1e-9, `D=${D} yukarı kaydı`);
    prev = y;
  }
});

test('art: gün batımı teması güneş katmanını çizer; gece temasında güneş yok', () => {
  const g = G.createGame({ seed: 4 });
  const snap = g.snapshot();
  const sunsetSnap = Object.assign({}, snap, { theme: 'sunset' });
  const nightSnap = Object.assign({}, snap, { theme: 'night' });
  const sSeen = new Set();
  const nSeen = new Set();
  A.drawFrame(fakeCtx().ctx, sunsetSnap, 1, { calm: false, onLayer: (n) => sSeen.add(n) });
  A.drawFrame(fakeCtx().ctx, nightSnap, 1, { calm: false, onLayer: (n) => nSeen.add(n) });
  for (const l of A.SUNSET_LAYERS) assert.ok(sSeen.has(l), `gün batımında ${l} yok`);
  for (const l of A.SUNSET_LAYERS) assert.equal(nSeen.has(l), false, `gecede ${l} çizildi`);
});

test('art: iki tema için de tüm katmanlar çizilir ve kare bütçesi (fillRect) makul', () => {
  for (const theme of ['night', 'sunset']) {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const g = G.createGame({ seed });
      for (let i = 0; i < 500; i++) {
        g.step({ left: i % 90 === 0, right: i % 120 === 0 }, 1000 / 60);
        if (g.state.over) break;
      }
      const snap = Object.assign({}, g.snapshot(), { theme });
      const { ctx, rec } = fakeCtx();
      const seen = new Set();
      A.drawFrame(ctx, snap, g.state.t, { calm: false, onLayer: (n) => seen.add(n) });
      for (const layer of A.LAYERS) assert.ok(seen.has(layer), `${theme}/${seed}: katman çizilmedi: ${layer}`);
      assert.ok(rec.length < 1800, `${theme}/${seed}: kare başına ${rec.length} çizim`);
    }
  }
});

test('art: tabelalar dünyaya bağlı ve deterministik (aynı D, aynı çizim)', () => {
  const g = G.createGame({ seed: 9 });
  for (let i = 0; i < 700; i++) g.step({ left: false, right: false }, 1000 / 60);
  const snap = g.snapshot();
  const a = fakeCtx();
  const b = fakeCtx();
  A.drawFrame(a.ctx, snap, 2.5, { calm: true });
  A.drawFrame(b.ctx, snap, 2.5, { calm: true });
  assert.deepEqual(a.rec, b.rec);
});

// ---------- Skor tablosu hizası, tarih biçimi, çerçeve ----------
// Gerekçe: küçük yazı da oyun pikselinde (3 px) çizilir; satır 24px, liste 444px oldu. Değişmezler aynı:
// görünür alan tam satır katı, sütunlar kenar + dolgu + çubuk düşülünce sığar, her şey 3 px ızgarada.
test('css: skor listesi tam 6 satır (24px); sütunlar 444px listeye sığar; ölçüler 3 px ızgarada', () => {
  const list = cssBlock('.list');
  assert.equal(px(list, 'width'), 444);
  const content = px(list, 'height') - 2 * 3; // yalnız kenar düşülür (dikey dolgu yok: kaydırma alanı satır katı)
  assert.equal(content, 6 * 24, 'görünür alan tam 6 satır');
  assert.equal(px(cssBlock('.list li'), 'height'), 24);
  const widths = ['col-rank', 'col-name', 'col-fp', 'col-score', 'col-date'].map((c) => px(cssBlock(`.${c}`), 'width'));
  const total = widths.reduce((a, b) => a + b, 0) + 4 * 6; // dört boşluk, gap: 6px
  assert.ok(total <= 444 - 2 * 3 - 2 * 6 - 9, `sütunlar taşıyor: ${total}`);
  assert.match(cssBlock('.list li span'), /flex:\s*none/);
  for (const w of widths) assert.equal(w % 3, 0);
  for (const m of CSS.matchAll(/font-size:\s*(\d+)px/g)) assert.equal(Number(m[1]) % 24, 0, `ızgara dışı yazı boyu: ${m[0]}`);
  assert.doesNotMatch(CSS, /border-radius:\s*[1-9]/, 'yuvarlak köşe piksel ızgarasını bozar');
});

test('css: menü çerçevesi piksel katmanlı (border-image, clip-path, box-shadow yok)', () => {
  const panel = cssBlock('.panel');
  assert.doesNotMatch(panel, /border-image|clip-path|box-shadow/);
  assert.match(panel, /background-image:/);
  assert.doesNotMatch(panel, /background-color:\s*rgba\(8,\s*14,\s*44/, 'düz laciverte yıkama olmamalı');
});

test('js: tarih tr-TR gün/ay/yıl iki hane; kaydırma adımı bir satır (24px)', () => {
  assert.ok(JS.includes("toLocaleDateString(DCI18n.locale(), { day: '2-digit', month: '2-digit', year: '2-digit' })"));
  assert.match(JS, /scrollList\(k === 'ArrowUp' \? -24 : 24\)/);
});

test('html/js: oyun göstergesi (HUD) üç alanı var, yalnız oyunda görünür ve kullanıcı verisi okumaz', () => {
  for (const id of ['hudScore', 'hudSpeed', 'hudCombo']) assert.ok(HTML.includes(`id="${id}"`), `${id} yok`);
  assert.match(HTML, /id="hud"[^>]*hidden/);
  assert.match(JS, /hud\.hidden = name !== 'playing'/);
  const body = /function drawHud\(snap\) \{([\s\S]*?)\n  \}/.exec(JS)[1];
  assert.doesNotMatch(body, /DATA|API|name|best/);
});

test('css: yazı tipi yerel dosya; skor başlık satırı listeyle aynı sütun sınıflarını kullanır', () => {
  const urls = [...CSS.matchAll(/@font-face\s*\{[^}]*url\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.equal(urls.length, 2);
  for (const u of urls) assert.ok(fs.existsSync(path.join(ROOT, 'src/ui/atari', u)), `yazı tipi dosyası yok: ${u}`);
  const cols = /<div class="cols"[^>]*>([\s\S]*?)<\/div>/.exec(HTML)[1];
  assert.deepEqual([...cols.matchAll(/class="(col-\w+)"/g)].map((m) => m[1]), ['col-rank', 'col-name', 'col-fp', 'col-score', 'col-date']);
});

test('art: en yoğun trafikte de kare bütçesi aşılmaz (planlayıcı + en dar sıra aralığı, iki tema)', () => {
  for (const theme of ['night', 'sunset']) {
    for (let seed = 1; seed <= 12; seed++) {
      const rng = G.mulberry32(seed);
      const plan = G.createRowPlanner(rng);
      const all = [];
      for (let i = 0; i < 20; i++) {
        for (const lane of plan.next().blocked) all.push({ lane, Ds: 200 + i * G.ROW_GAP_D, color: Math.floor(rng() * G.COLOR_COUNT) });
      }
      for (let D = 260; D < 1800; D += 37) {
        const cars = all.map((c) => ({ lane: c.lane, color: c.color, y: G.CAR_RATIO * (D - c.Ds) - G.CAR_H })).filter((c) => c.y > -G.CAR_H && c.y < 122);
        const { ctx, rec } = fakeCtx();
        A.drawFrame(ctx, { theme, x: 65, roadOffset: D, cars }, D / 90, { calm: false });
        assert.ok(rec.length < 1800, `${theme}/${seed}/D=${D}: ${rec.length} çizim`);
      }
    }
  }
});

test('css: menü ipucu şeridi oyuncu arabasının altında başlar (tavana ve tekerleğe binmez)', () => {
  const hint = cssBlock('#vTitle > .hint');
  assert.match(hint, /position:\s*absolute/);
  assert.match(hint, /bottom:\s*0/);
  const top = 360 - px(cssBlock('.best,\n.status,\n.hint'.replace(/\n/g, CSS.includes('\r\n') ? '\r\n' : '\n')), 'min-height');
  assert.ok(top >= 3 * Math.ceil(A.project(0, 4).y), 'şerit arabanın tabanından önce başlıyor');
});

test('js: skor binlik noktayla biçimlenir', () => {
  const fmt = new Function('n', /function fmt\(n\) \{([\s\S]*?)\n  \}/.exec(JS)[1]);
  assert.deepEqual([0, 999, 1000, 12345, 1234567, null].map(fmt), ['0', '999', '1.000', '12.345', '1.234.567', '0']);
});
