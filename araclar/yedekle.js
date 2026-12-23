'use strict';
// Piksel tasarım yedeği. Çalıştır: node araclar/yedekle.js [hedef]
// Varsayılan hedef: ~/OneDrive/Masaüstü/Piksel Tasarim Yedegi. Yalnız hedefe yazar; repo dosyalarına dokunmaz.
// Bağımlılık yok (yalnız node:fs, node:path, node:os). Tekrar çalıştırılabilir: kendi alt klasörlerini silip yeniden üretir.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const KOK = path.join(__dirname, '..');
const HEDEF = path.resolve(process.argv[2] || path.join(os.homedir(), 'OneDrive', 'Masaüstü', 'Piksel Tasarim Yedegi'));
const rq = (rel) => require(path.join(KOK, rel));
const { Tuval } = rq('araclar/piksel-tema/tuval.js');
const U = rq('araclar/piksel-tema/uret-sahne.js');
const S = (() => { globalThis.DCSkinAcc = rq('skins-acc.js'); return rq('sprites-hd.js'); })();

const UTIL = ['sahneler', 'karakterler', 'figurler', 'odalar', 'kaynak'];
for (const d of UTIL) fs.rmSync(path.join(HEDEF, d), { recursive: true, force: true });
fs.mkdirSync(HEDEF, { recursive: true });

const palet = {};
const yazilan = [];
const atlandi = [];
const DESTEKSIZ = new Set();
const RENK_HATA = new Set();

function dene(etiket, fn) {
  try { return fn(); } catch (e) { atlandi.push(`${etiket}: ${String(e.message).split('\n')[0]}`); return undefined; }
}

function renkler(t) { return [...new Set(t.d.filter(Boolean))].sort(); }

function dosyaYaz(rel, t) {
  const yol = path.join(HEDEF, rel);
  fs.mkdirSync(path.dirname(yol), { recursive: true });
  fs.writeFileSync(yol, t.png());
  const anahtar = rel.split(path.sep).join('/');
  palet[anahtar] = renkler(t);
  yazilan.push(anahtar);
}

// Sahte bağlam: fillRect/fillStyle/globalAlpha Tuval'e çizilir (alfa ile karıştırılır). Desteklenmeyen
// metotlar no-op olur ve adları DESTEKSIZ'e yazılır: rapor bunları söyler.
function parseRenk(s) {
  if (typeof s !== 'string') return null;
  const h = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (h) return [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)).concat([h[2] ? parseInt(h[2], 16) : 255]);
  const r = /^rgba?\((.+)\)$/i.exec(s);
  if (r) {
    const p = r[1].split(',').map((v) => parseFloat(v));
    const a = p.length > 3 ? Math.round(p[3] * 255) : 255;
    return [p[0], p[1], p[2], a].map((v) => Math.max(0, Math.min(255, Math.round(v))));
  }
  return null;
}
const hexOf = (c) => '#' + c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')
  + (c[3] < 255 ? c[3].toString(16).padStart(2, '0') : '');

function boya(t, x, y, renk, a) {
  if (x < 0 || y < 0 || x >= t.w || y >= t.h) return;
  const src = parseRenk(renk);
  if (!src) { RENK_HATA.add(String(renk)); return; }
  const ea = (src[3] / 255) * a;
  if (ea <= 0) return;
  const i = y * t.w + x, onceki = t.d[i];
  if (!onceki) { t.d[i] = hexOf([src[0], src[1], src[2], Math.round(ea * 255)]); return; }
  const o = parseRenk(onceki) || [0, 0, 0, 255];
  const oa = o[3] / 255, na = ea + oa * (1 - ea);
  const karisim = [0, 1, 2].map((k) => Math.round((src[k] * ea + o[k] * oa * (1 - ea)) / (na || 1)));
  t.d[i] = hexOf([...karisim, Math.round(na * 255)]);
}

function ayrac() {
  return new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : ayrac()), apply: () => ayrac() });
}

function ctxYap(t) {
  const c = {
    fillStyle: '#000000',
    globalAlpha: 1,
    fillRect(x, y, w, h) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) boya(t, Math.round(x) + i, Math.round(y) + j, c.fillStyle, c.globalAlpha);
    },
    clearRect() {},
  };
  return new Proxy(c, {
    get(o, k) {
      if (k in o || typeof k === 'symbol') return o[k];
      DESTEKSIZ.add(String(k));
      return ayrac();
    },
  });
}

function serit(kareler) {
  const w = kareler[0].w, h = kareler[0].h;
  const t = new Tuval(w * kareler.length, h);
  kareler.forEach((k, n) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t.d[y * t.w + n * w + x] = k.d[y * w + x];
  });
  return t;
}

// ---------- 1. Sahneler ----------
for (const [id, m] of U.moduller()) {
  dene(`sahne ${id}`, () => dosyaYaz(`sahneler/${id}/sahne.png`, m.sahne()));
  dene(`zemin yol ${id}`, () => dosyaYaz(`sahneler/${id}/zemin/yol.png`, U.yol(m.yol)));
}

for (const id of ['miami', 'ghetto', 'ortadunya', 'despot']) {
  const M = rq(`araclar/piksel-tema/${id}.js`);
  dene(`sahne ${id}`, () => dosyaYaz(`sahneler/${id}/sahne.png`, M.sahne()));
  // Gece varyantı: sahne(gece) parametresi alan temalar (miami).
  if (M.sahne.length >= 1) dene(`gece ${id}`, () => dosyaYaz(`sahneler/${id}/gece.png`, M.sahne(true)));
  for (const ad of ['yol', 'duvar', 'serit', 'kose']) {
    if (typeof M[ad] !== 'function') continue;
    dene(`zemin ${id}/${ad}`, () => {
      const t = M[ad]();
      if (t instanceof Tuval) dosyaYaz(`sahneler/${id}/zemin/${ad}.png`, t);
      else atlandi.push(`zemin ${id}/${ad}: Tuval değil`);
    });
  }
  if (typeof M.kasetcalar === 'function') {
    dene(`kasetcalar ${id}`, () => {
      dosyaYaz(`sahneler/${id}/zemin/kasetcalar-kapali.png`, M.kasetcalar(false));
      dosyaYaz(`sahneler/${id}/zemin/kasetcalar-acik.png`, M.kasetcalar(true));
    });
  }
}

// ---------- 2. Karakterler ----------
const KOSTUMLER = [['klasik', null], ['doom', 'doom'], ['xmas', 'xmas'], ['ultima', 'ultima'],
  ['ortadunya', 'ortadunya'], ['ghetto', 'ghetto'], ['miami', 'miami'], ['despot', 'despot']];
const KARE_W = 64, KARE_H = 80, AX = 32, AY = 72; // alt-orta çapa noktası
const KLASOR = { knight: 'sovalye', chicken: 'tavuk' };

function kareCiz(who, costume, skin, frame) {
  const t = new Tuval(KARE_W, KARE_H);
  S.draw(ctxYap(t), who, skin ? skin.id : null, AX, AY,
    { size: 48, costume, skin: skin || null, frame, bob: true, breath: false, idle: false, reduced: true });
  return t;
}

for (const who of ['knight', 'chicken']) {
  const kl = KLASOR[who];
  for (const [ad, costume] of KOSTUMLER) {
    const kareler = [0, 1, 2, 3].map((f) => kareCiz(who, costume, null, f));
    dene(`karakter ${ad}/${kl}`, () => {
      kareler.forEach((k, n) => dosyaYaz(`karakterler/${ad}/${kl}/kare-${n + 1}.png`, k));
      dosyaYaz(`karakterler/${ad}/${kl}/serit.png`, serit(kareler));
    });
  }
}

// Skin'ler (klasik kostümle), 4 kare serit.
const SKINLER = { knight: rq('skins-knight.js').knight, chicken: rq('skins-chicken.js').chicken };
for (const who of ['knight', 'chicken']) {
  for (const skin of SKINLER[who]) {
    dene(`skin ${who}/${skin.id}`, () => {
      const kareler = [0, 1, 2, 3].map((f) => kareCiz(who, null, skin, f));
      dosyaYaz(`karakterler/skinler/${KLASOR[who]}/${skin.id}.png`, serit(kareler));
    });
  }
}

// ---------- 3. Figürler ----------
const M = rq('theme-monsters.js');
const BW = 320, BH = 180;
for (const [id, s] of Object.entries(M.SPEC)) {
  if (typeof s.draw !== 'function') continue;
  dene(`canavar ${id}`, () => {
    // 300 sn'lik taramada en çok piksel çizen kare (kenar parıltısı değil, tam görünüm).
    let bulunan = null, en = 0;
    for (let t = 0; t < 300; t += 0.5) {
      const k = new Tuval(BW, BH);
      s.draw(ctxYap(k), BW, BH, t);
      const n = k.d.reduce((a, v) => a + (v ? 1 : 0), 0);
      if (n > en) { en = n; bulunan = k; }
    }
    if (bulunan) dosyaYaz(`figurler/canavarlar/${id}.png`, bulunan);
    else atlandi.push(`canavar ${id}: ${BW}x${BH} tuvalde 300 sn içinde çizim yok`);
  });
}

const GF = rq('theme-ghetto-figurler.js');
dene('ghetto sokak', () => {
  const t = new Tuval(GF.SAHNE_W, GF.SAHNE_H);
  GF.sokakCiz(ctxYap(t), 0, false);
  dosyaYaz('figurler/ghetto/sokak.png', t);
});
dene('ghetto yol-durgun', () => {
  const t = new Tuval(GF.SAHNE_W, GF.SAHNE_H);
  GF.yolCiz(ctxYap(t), 0, true);
  dosyaYaz('figurler/ghetto/yol-durgun.png', t);
});

// ---------- 4. Vitrin odaları ----------
const A = rq('vitrin-art.js');
const R = rq('vitrin-rooms.js');
const TEMALAR = [null, 'gece', 'yilbasi', 'cyberpunk', 'orman', 'gunbatimi', 'ultima'];
for (const oda of ['varsayilan', ...R.IDS]) {
  for (const tema of TEMALAR) {
    const ad = tema || 'tema-yok';
    dene(`oda ${oda}/${ad}`, () => {
      const t = new Tuval(R.GEOM.W, R.GEOM.H);
      A.drawScene(ctxYap(t), { room: oda, theme: tema, t: 0, reduced: true });
      dosyaYaz(`odalar/${oda}/${ad}.png`, t);
    });
  }
}

// ---------- 5. Kaynak kopyası (repo'daki göreli yapıyla) ----------
function kaynakTopla() {
  const liste = [];
  const piksel = path.join(KOK, 'araclar', 'piksel-tema');
  const tara = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) tara(path.join(dir, e.name), path.join(rel, e.name));
      else if (e.name.endsWith('.js')) liste.push(path.join(rel, e.name));
    }
  };
  tara(piksel, path.join('araclar', 'piksel-tema'));
  const kokJs = fs.readdirSync(KOK).filter((f) => /\.js$/.test(f) && (f.startsWith('vitrin-') || [
    'sprites-hd.js', 'kostum-temalar.js', 'skins-acc.js', 'skins-knight.js', 'skins-knight-sekil.js', 'skins-chicken.js', 'mascots.js',
    'theme-monsters.js', 'theme-ghetto-figurler.js', 'theme-despot-figurler.js', 'vitrin-art.js',
  ].includes(f)));
  liste.push(...kokJs);
  return [...new Set(liste)].sort();
}
for (const rel of kaynakTopla()) {
  dene(`kaynak ${rel}`, () => {
    const yol = path.join(HEDEF, 'kaynak', rel);
    fs.mkdirSync(path.dirname(yol), { recursive: true });
    fs.copyFileSync(path.join(KOK, rel), yol);
  });
}

// ---------- 6. palet.json, OKU-BENI.txt ----------
const sirali = Object.fromEntries(Object.keys(palet).sort().map((k) => [k, palet[k]]));
fs.writeFileSync(path.join(HEDEF, 'palet.json'), JSON.stringify(sirali, null, 1) + '\n');

const png = yazilan.filter((p) => p.endsWith('.png'));
const oku = `PİKSEL TASARIM YEDEĞİ
====================

Üretim: node araclar/yedekle.js [hedef]   (repo kökünden çalıştırın; bağımlılık yok)
Yeniden üretme: aynı komut. Yalnız bu klasördeki alt klasörler (${UTIL.join(', ')}) silinip yeniden yazılır;
başka dosyalara dokunulmaz.

Boyutlar
- Sahne: 640x360 (sahne/ klasörü), ghetto/miami/ortadunya 960x540 ya da kendi tuval boyutları.
- Karakter kare: ${KARE_W}x${KARE_H}, çapa (alt-orta) x=${AX}, y=${AY}. 1 piksel = 1 PNG pikseli (HD ızgara dahil).
- Vitrin odası: ${R.GEOM.W}x${R.GEOM.H}.
- Canavar tuvali: ${BW}x${BH}. Sprite'lar şeffaf arka planlı (boş piksel = şeffaf).

Klasörler
- sahneler/<tema>/sahne.png  (+ gece.png: miami)
- sahneler/<tema>/zemin/     yol, duvar, serit, kose, kasetcalar-acik/kapali
- karakterler/<kostum>/<sovalye|tavuk>/kare-1..4.png + serit.png (yan yana 4 kare)
  kostumler: klasik, doom, xmas, ultima, ortadunya, ghetto, miami
- karakterler/skinler/<sovalye|tavuk>/<id>.png   (30'ar skin, klasik kostüm, 4 kare serit)
- figurler/canavarlar/<id>.png   (theme-monsters.js SPEC çizimleri)
- figurler/ghetto/sokak.png, yol-durgun.png
- odalar/<oda>/<tema>.png   (vitrin-art drawScene; tema-yok = tema verilmedi)
- kaynak/                     ilgili JS kaynakları, repo'daki göreli yapıyla (require'lar çalışır)
- palet.json                  her PNG için kullanılan renkler (#rrggbb ya da #rrggbbaa)

Kare sırası: 1 = koşu karesi 0, 2 = 1, 3 = 2, 4 = 3 (sprites-hd draw frame, bob açık).

Atlananlar ve sınırlar
${atlandi.length ? atlandi.map((a) => '- ' + a).join('\n') : '- Yok.'}
- Klasik 16px mini sürüm (mascots.js): tarayıcıya bağlı (window), Node'da çalışmıyor; atlandı.
- Sahne ve karakterler 1x piksel boyutunda; 32px skin boyutu yedeklenmedi (yalnız 48).
- Kılıç/sword modu, vitrin ve tarayıcı animasyon kareleri yedeklenmedi.
- Desteklenmeyen ctx metotları (çizilmeyen): ${DESTEKSIZ.size ? [...DESTEKSIZ].sort().join(', ') : 'yok'}.
- Tanınmayan renk biçimleri (çizilmeyen): ${RENK_HATA.size ? [...RENK_HATA].slice(0, 10).join(', ') : 'yok'}.
- Yazılan PNG sayısı: ${png.length}.
`;
fs.writeFileSync(path.join(HEDEF, 'OKU-BENI.txt'), oku);

console.log(`Yedek: ${HEDEF}`);
console.log(`PNG: ${png.length}, toplam yazılan: ${yazilan.length}, kaynak: ${kaynakTopla().length}`);
if (atlandi.length) console.log(`Atlanan (${atlandi.length}):\n  ` + atlandi.join('\n  '));
if (DESTEKSIZ.size) console.log('Desteklenmeyen ctx metotları: ' + [...DESTEKSIZ].sort().join(', '));
