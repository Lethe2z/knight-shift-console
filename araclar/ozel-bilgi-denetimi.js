'use strict';
/* Özel bilgi denetimi: kişisel ad, klasör yolu, e-posta, anahtar ya da kullanıcı verisi depoya girmesin.
   node araclar/ozel-bilgi-denetimi.js          kayda hazırlanan dosyalar (pre-commit kancası bunu çalıştırır)
   node araclar/ozel-bilgi-denetimi.js --hepsi  depodaki bütün dosyalar
   node araclar/ozel-bilgi-denetimi.js --kur    kancayı bu kopyada açar (npm install kendisi çalıştırır)
   Bulunan değer ekrana yazılmaz; yalnız dosya, satır ve tür gösterilir. */
const { execFileSync } = require('node:child_process');
const os = require('node:os');

const git = (...a) => execFileSync('git', a, { maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
// Dosyaların kayda hazırlanan hâli, tek git çağrısıyla.
function icerikler(dosyalar) {
  const o = execFileSync('git', ['cat-file', '--batch'], { input: dosyalar.map((f) => ':' + f + '\n').join(''), maxBuffer: 1024 * 1024 * 1024, stdio: ['pipe', 'pipe', 'ignore'] });
  const r = [];
  for (let i = 0; r.length < dosyalar.length;) {
    const n = o.indexOf(10, i), boy = Number(/ blob (\d+)$/.exec(o.toString('utf8', i, n))[1]);
    r.push(o.subarray(n + 1, n + 1 + boy)); i = n + boy + 2;
  }
  return r;
}

// Örneklerde kullanılan uydurma adlar; gerçek kişi değildir.
const ORNEK_AD = new Set(['deniz', 'ornek', 'example', 'user', 'kullanici', 'public', 'default', 'runner', 'name', 'you', 'sen', 'username']);
const ANAHTAR = [
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/, /\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bgithub_pat_[A-Za-z0-9_]{40,}/, /\bAIza[A-Za-z0-9_-]{35}/,
  /\bAKIA[A-Z0-9]{16}\b/, /\bxox[abprs]-[A-Za-z0-9-]{20,}/, /\bya29\.[A-Za-z0-9_-]{30,}/, /\bnpm_[A-Za-z0-9]{36}\b/,
  /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/=]{20}/,
];
const EPOSTA = /\b([A-Za-z0-9._%+-]{3,})@(?:gmail|googlemail|hotmail|outlook|live|yahoo|icloud|proton|protonmail|yandex|msn)\.[a-z.]{2,6}\b/i;
const YOL = /[A-Z]:[\\/]+Users[\\/]+([A-Za-z0-9][A-Za-z0-9._-]{2,})/gi;

// Bu bilgisayarın kullanıcısı: Windows adı ve git e-postasının baş kısmı (noreply adresi sayılmaz).
function benimAdlarim() {
  const l = [os.userInfo().username];
  try {
    const e = git('config', 'user.email').toString().trim();
    if (!/noreply/i.test(e)) l.push(e, e.split('@')[0]);
  } catch (e) { /* ayarlı değil */ }
  return [...new Set(l.map((x) => x.toLowerCase()))].filter((x) => x.length > 3 && !ORNEK_AD.has(x));
}

function metinBul(metin, adlar) {
  const r = [];
  const ad = adlar.length ? new RegExp('(?<![\\p{L}\\p{N}])(?:' + adlar.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}\\p{N}])', 'iu') : null;
  metin.split('\n').forEach((s, i) => {
    const ekle = (tur) => r.push({ satir: i + 1, tur });
    if (ad && ad.test(s)) ekle('bilgisayar kullanıcısının adı ya da e-postası');
    if (EPOSTA.test(s)) ekle('kişisel e-posta');
    for (const m of s.matchAll(YOL)) if (!ORNEK_AD.has(m[1].toLowerCase())) { ekle('kişisel klasör yolu'); break; }
    if (ANAHTAR.some((k) => k.test(s))) ekle('anahtar ya da token');
  });
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----\s+[A-Za-z0-9+/=]{20}/.test(metin)) r.push({ satir: 0, tur: 'özel anahtar' });
  return r;
}

function denetle(hepsi, adlar = benimAdlarim()) {
  const liste = (...a) => git(...a, '-z').toString('utf8').split('\0').filter(Boolean);
  const dosyalar = hepsi ? liste('ls-files') : liste('diff', '--cached', '--name-only', '--diff-filter=ACMR');
  const yasak = new Set(liste('ls-files', '-ci', '--exclude-standard'));
  const r = [];
  const ic = icerikler(dosyalar);
  dosyalar.forEach((f, i) => {
    if (yasak.has(f)) r.push({ dosya: f, satir: 0, tur: '.gitignore bu dosyayı dışarıda tutuyor (zorla eklenmiş)' });
    const b = ic[i];
    // İkili dosyada yalnız ad aranır (görsel ve yazı tiplerinin üst verisi).
    const ikili = b.subarray(0, 8000).includes(0);
    if (ikili) { const m = b.toString('latin1').toLowerCase(); if (adlar.some((x) => x.length > 4 && m.includes(x))) r.push({ dosya: f, satir: 0, tur: 'dosyanın içinde kullanıcı adı' }); }
    else for (const x of metinBul(b.toString('utf8') + '\n' + f, adlar)) r.push({ dosya: f, ...x });
  });
  return r;
}

module.exports = { metinBul, denetle, benimAdlarim };

if (require.main === module) {
  if (process.argv.includes('--kur')) {
    try { git('rev-parse', '--git-dir'); git('config', 'core.hooksPath', '.githooks'); console.log('Özel bilgi denetimi açık: her kayıttan önce çalışır.'); } catch (e) { /* git kopyası değil: gerek yok */ }
  } else {
    const r = denetle(process.argv.includes('--hepsi'));
    for (const x of r) console.error(`${x.dosya}${x.satir ? ':' + x.satir : ''}  ${x.tur}`);
    if (r.length) { console.error('\nKayıt durduruldu: yukarıdaki yerlerde özel bilgi olabilir. Temizleyip yeniden dene.'); process.exit(1); }
  }
}
