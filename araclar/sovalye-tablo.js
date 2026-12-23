'use strict';
// Şövalye kontrol tablosu: 30 skin + doom/xmas/ultima, eski ve yeni ayrı PNG (eski.png, yeni.png).
// Çalıştır: node araclar/sovalye-tablo.js <çıktı klasörü> [--yalniz id,id] [--eski <git ref>] [--ek ad] [--olcek n]
// Uygulamanın gerçek dosyalarını index.html sırasıyla yalıtılmış bağlamda yükler (Electron gerekmez).
// Eski sürüm git'ten geçici klasöre çıkarılır. Her kutu: boşta (kare 0), koşu (kare 1), eşyasız duruş (kare 2),
// tek renk siluet; altında 16 px mini sahne (boşta, dans) ve skin ekranı önizlemesi (açık, kilitli).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');

const KOK = path.join(__dirname, '..');
const arg = process.argv.slice(2);
const secenek = (ad, def) => { const i = arg.indexOf('--' + ad); return i < 0 ? def : arg[i + 1]; };
if (!arg[0] || arg[0].startsWith('--')) { console.error('Kullanım: node araclar/sovalye-tablo.js <çıktı klasörü> [seçenekler]'); process.exit(1); }
const CIKTI = path.resolve(arg[0]);
const ESKI = secenek('eski', 'c091d73'), EK = secenek('ek', ''), OLCEK = +secenek('olcek', 2);
const YALNIZ = secenek('yalniz', '') ? secenek('yalniz', '').split(',') : null;
const DOSYALAR = ['skins-knight.js', 'skins-chicken.js', 'skins-acc.js', 'skins-knight-sekil.js', 'gfx-quality.js', 'mini-look-utils.js', 'mascots.js', 'kostum-temalar.js', 'sprites-hd.js'];

function eskiyiCikar() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sovalye-eski-'));
  for (const f of DOSYALAR) {
    try { fs.writeFileSync(path.join(dir, f), execFileSync('git', ['show', `${ESKI}:${f}`], { cwd: KOK, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { /* o sürümde yok */ }
  }
  return dir;
}

class Resim {
  constructor(w, h, zemin) { this.w = w; this.h = h; this.d = Buffer.alloc(w * h * 3); this.kutu(0, 0, w, h, zemin); }
  kutu(x, y, w, h, renk) {
    const m = /^rgba\(0,0,0,([\d.]+)\)$/.exec(renk);
    const c = m ? null : [1, 3, 5].map((i) => parseInt(renk.slice(i, i + 2), 16));
    for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) {
      for (let k = 0; k < 3; k++) { const p = (j * this.w + i) * 3 + k; this.d[p] = m ? this.d[p] * (1 - m[1]) : c[k]; }
    }
  }
  // Sahte 2B bağlam: (x0,y0) kaydırmalı, k katı. tek: her şeyi tek renge boyar (siluet).
  ctx(x0, y0, k, tek) {
    const r = this;
    return { fillStyle: '#000000', globalAlpha: 1, clearRect() {}, fillRect(x, y, w, h) { r.kutu(x0 + Math.round(x) * k, y0 + Math.round(y) * k, w * k, h * k, tek || this.fillStyle); } };
  }
  png(n) {
    const W = this.w * n, H = this.h * n, ham = Buffer.alloc((W * 3 + 1) * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) this.d.copy(ham, y * (W * 3 + 1) + 1 + x * 3, (((y / n) | 0) * this.w + ((x / n) | 0)) * 3, (((y / n) | 0) * this.w + ((x / n) | 0)) * 3 + 3);
    const parca = (tur, veri) => {
      const g = Buffer.concat([Buffer.from(tur, 'latin1'), veri]), u = Buffer.alloc(4), c = Buffer.alloc(4);
      u.writeUInt32BE(veri.length); c.writeUInt32BE(zlib.crc32(g));
      return Buffer.concat([u, g, c]);
    };
    const bas = Buffer.alloc(13); bas.writeUInt32BE(W, 0); bas.writeUInt32BE(H, 4); bas[8] = 8; bas[9] = 2;
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), parca('IHDR', bas), parca('IDAT', zlib.deflateSync(ham)), parca('IEND', Buffer.alloc(0))]);
  }
}
const RAKAM = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71111', '75757', '75717']; // 3x5 piksel
function sayi(r, x, y, n) {
  [...String(n)].forEach((ch, i) => [...RAKAM[ch]].forEach((s, j) => { for (let b = 0; b < 3; b++) if (+s & (4 >> b)) r.kutu(x + i * 4 + b, y + j, 1, 1, '#8f88b0'); }));
}

function yukle(dir) {
  const belge = { documentElement: { dataset: {} }, hidden: false, createElement: () => ({ style: {}, getContext: () => ({}), remove() {} }) };
  const g = { document: belge, requestAnimationFrame: (fn) => { g.dongu = fn; return 0; }, ResizeObserver: class { observe() {} disconnect() {} }, getComputedStyle: () => ({ getPropertyValue: () => '' }), console };
  g.window = g;
  vm.createContext(g);
  for (const f of DOSYALAR) if (fs.existsSync(path.join(dir, f))) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), g, { filename: f });
  return g;
}

const KW = 262, KH = 96, SUTUN = +secenek('sutun', 4);
function tablo(dir, ad) {
  const g = yukle(dir), M = g.Mascots, H = g.DCSpritesHD;
  const liste = g.DCSkins.knight.map((s) => ({ id: s.id, skin: s.id, tema: 'gece', costume: null }))
    .concat([['doom', 'doom'], ['yilbasi', 'xmas'], ['ultima', 'ultima']].map(([tema, costume]) => ({ id: costume, skin: 'klasik', tema, costume })))
    .map((e, i) => Object.assign(e, { no: i + 1 })).filter((e) => !YALNIZ || YALNIZ.includes(e.id));
  const r = new Resim(KW * SUTUN, KH * Math.ceil(liste.length / SUTUN), '#3a3450');
  const host = { offsetWidth: 56, clientWidth: 56, isConnected: true, appendChild() {} };
  let zaman = 0;
  liste.forEach((e, n) => {
    const x = (n % SUTUN) * KW, y = Math.floor(n / SUTUN) * KH, yer = y + 68;
    if ((n + Math.floor(n / SUTUN)) % 2) r.kutu(x, y, KW, KH, '#453e5e');
    sayi(r, x + 3, y + 3, e.no);
    g.document.documentElement.dataset.theme = e.tema;
    M.setSkins({ knight: e.skin });
    const ciz = (ctx, ax, o) => H.draw(ctx, 'knight', null, ax, yer, Object.assign({ size: 48, costume: e.costume, headless: e.costume === 'xmas', reduced: false, sword: true }, o));
    for (const ax of [32, 105, 170, 222]) { r.kutu(x + ax - 12, yer, 24, 1, 'rgba(0,0,0,0.35)'); r.kutu(x + ax - 9, yer + 1, 18, 1, 'rgba(0,0,0,0.35)'); }
    ciz(r.ctx(0, 0, 1), x + 32, { frame: 0, mode: 'idle', t: 0 });
    ciz(r.ctx(0, 0, 1), x + 105, { frame: 1, mode: 'run', t: 0.08, bob: true });
    ciz(r.ctx(0, 0, 1), x + 170, { frame: 2, mode: 'idle', t: 0.3, sword: false });
    ciz(r.ctx(0, 0, 1, '#14101a'), x + 222, { frame: 0, mode: 'idle', t: 0, sword: false });
    for (const [mode, dx] of [['idle', 0], ['dance', 60]]) {
      const st = M.chase(host, { scale: 1, mode, temaLook: true, focus: '' });
      st.ctx = r.ctx(x + 14 + dx, y + 74, 1); st.t = 0.3; st.draw(); st.dispose();
    }
    if (!e.costume) {
      for (const locked of [false, true]) {
        // Önizleme kendi döngüsünde çizilir: döngü birkaç kez elle ilerletilir, sonra sahne bırakılır.
        g.document.createElement = () => ({ style: {}, getContext: () => r.ctx(x + 170 + (locked ? 28 : 0), y + 71, 1), remove() {} });
        const h = { offsetWidth: 24, clientWidth: 24, isConnected: true, appendChild() {} };
        const p = M.preview(h, 'knight', e.id, { scale: 1, locked, pose: 'sabit' });
        for (let k = 0; k < 15; k++) g.dongu(zaman += 50);
        p.dispose();
      }
    }
  });
  fs.mkdirSync(CIKTI, { recursive: true });
  const yol = path.join(CIKTI, ad + (EK ? '-' + EK : '') + '.png');
  fs.writeFileSync(yol, r.png(OLCEK));
  console.log(yol, liste.length + ' kayıt');
}

const eski = eskiyiCikar();
try { tablo(eski, 'eski'); } finally { fs.rmSync(eski, { recursive: true, force: true }); }
tablo(KOK, 'yeni');
