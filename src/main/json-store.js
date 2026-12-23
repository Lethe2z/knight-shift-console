'use strict';
// Küçük JSON depolama yardımcıları. Yalnızca ana süreçte (node) kullanılır; renderer bu dosyayı yüklemez.
//
// Dayanıklılık:
//  - Yazma: dosya.tmp'ye yazılır, fsync edilir, sonra dosyanın üzerine taşınır (yarım yazma ana dosyayı bozmaz).
//  - Son iyi kopya: başarılı yazımlardan sonra, doğrulanmış metin dosya.son-iyi'ye yazılır. Bu kopya en fazla
//    BACKUP_MIN_MS'de bir yazılır (varsayılan 30 sn); aradaki yazımların son hali bellekte bekletilir ve bir sonraki
//    yedek zamanında ya da flushBackups() ile diske yazılır. Yedek yazımı ana yazımın fsync maliyetini ikiye katlamasın diye
//    böyledir. İstisna: dosya için henüz sağlam bir yedek yoksa (ilk yazım, yedek yok ya da bozuk) hemen yazılır.
//    Bu kopya asla diskteki bozuk dosyadan kopyalanmaz. Sağlam bir yedek boş veriyle ezilmez.
//  - Okuma: ana dosya bozuksa (boş, NUL baytlı, geçersiz JSON) son iyi kopyadan geri yüklenir; bozuk dosya
//    dosya.bozuk-<zaman> olarak kanıt için kopyalanır. Aynı içerikli kanıt zaten varsa yeniden kopyalanmaz ve dosya
//    başına en fazla MAX_BOZUK_COPIES kopya tutulur (en eskisi silinir). Son iyi kopya da yoksa ya da bozuksa fallback döner.
//  - Bildirim: geri yükleme ya da sıfırlama olduğunda kayıt tutulur (takeNotices / onNotice).
const { tr } = require('../shared/i18n');
const fs = require('fs');
const path = require('path');

const BACKUP_MIN_MS = 30000;
const FIRST_BACKUP_DELAY_MS = 2000; // dosyanın ilk yedeği en geç bu kadar sonra yazılır
const MAX_BOZUK_COPIES = 5;

let backupIntervalMs = BACKUP_MIN_MS;
const lastBackupAt = new Map(); // anahtar: mutlak ana dosya yolu -> son yedek yazım zamanı (ms)
const knownGood = new Set(); // yedeği diskte sağlam olduğu bilinen dosyalar
const pendingBackup = new Map(); // anahtar -> { file: yedek yolu, text: bekleyen sağlam metin }
const backupTimers = new Map(); // anahtar -> zamanlayıcı (yedeği en geç aralık sonunda yazar)

const notices = [];
const listeners = [];

function addNotice(file, kind, ts) {
  const n = { file: path.basename(file), kind, ts };
  if (listeners.length) {
    for (const fn of listeners.slice()) {
      try { fn(n); } catch (e) { /* dinleyici hatası kayda engel değil */ }
    }
  } else {
    notices.push(n);
  }
}

// Bekleyen bildirimleri döndürür ve listeyi boşaltır.
function takeNotices() {
  return notices.splice(0);
}

// Dinleyici kaydeder. Kayıt anında bekleyen bildirimler fn'e verilir (ve kuyruktan çıkar). Kaldırma fonksiyonu döner.
function onNotice(fn) {
  for (const n of notices.splice(0)) {
    try { fn(n); } catch (e) { /* aynı */ }
  }
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

// Metni sağlam JSON olarak çözer. Boş/yalnızca boşluk, NUL baytı ya da geçersiz JSON ise {ok:false}.
function parseGood(text) {
  if (typeof text !== 'string' || text.trim() === '' || text.indexOf('\u0000') >= 0) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false };
  }
}

// Boş nesne ya da boş dizi mi? (yedeği ezmemek için kullanılır)
function isEmptyValue(v) {
  if (Array.isArray(v)) return v.length === 0;
  if (v && typeof v === 'object') return Object.keys(v).length === 0;
  return false;
}

// Bir dosyanın metnini okur. {kind:'ok', text} | {kind:'missing'} | {kind:'error'}
function readText(file) {
  try {
    return { kind: 'ok', text: fs.readFileSync(file, 'utf8') };
  } catch (e) {
    return { kind: e && e.code === 'ENOENT' ? 'missing' : 'error' };
  }
}

// Dosya tanıtıcısını açar, metni yazar ve fsync eder. Hata fırlatır.
function writeFileDurable(file, text) {
  const buf = Buffer.from(text, 'utf8');
  const fd = fs.openSync(file, 'w');
  try {
    let off = 0;
    while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

// Klasörü fsync eder. Windows'ta klasör açılamaz; hata sessizce yutulur.
function fsyncDir(dir) {
  try {
    const fd = fs.openSync(dir, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch (e) {
    /* desteklenmiyor (Windows) ya da başarısız: yazım zaten tamamlandı */
  }
}

// Metni tmp + fsync + rename ile atomik yazar. Hata: tmp temizlenir ve fırlatılır.
function writeTextAtomic(file, text) {
  const tmp = file + '.tmp';
  try {
    writeFileDurable(tmp, text);
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch (e) {
      /* geçici dosya temizlenemedi: asıl hata önemli */
    }
    throw err;
  }
  fsyncDir(path.dirname(file));
}

// Son iyi kopya: yeni veri güvenle yedeklenebilir mi, ve mevcut yedek ezilmeli mi?
// Metin JSON.stringify çıktısıdır (geçerli JSON, ham NUL içeremez); bu yüzden yeniden ayrıştırılmaz.
function shouldUpdateBackup(file, text, data) {
  if (data === null || data === undefined) return false;
  if (typeof text !== 'string' || text.trim() === '') return false;
  if (isEmptyValue(data)) {
    // Boş veri: yalnızca mevcut yedek sağlam ve dolu değilse yazılır; dolu sağlam yedek korunur.
    const cur = parseGood(readText(file + '.son-iyi').text);
    if (cur.ok && cur.value !== null && !isEmptyValue(cur.value)) return false;
  }
  return true;
}

// Yedek yazımı sıcak yoldan çıkarılır: metin bellekte bekletilir, unref'li bir zamanlayıcı ya da
// flushBackups() yazar. İlk yedek FIRST_BACKUP_DELAY_MS sonra, sonrakiler aralıkta bir yazılır.
// Aralık 0 ise (testler) hemen yazılır. Hata fırlatabilir (çağıran yutar).
function queueBackup(file, text) {
  const key = path.resolve(file);
  const bak = file + '.son-iyi';
  if (backupIntervalMs === 0) {
    writeTextAtomic(bak, text);
    lastBackupAt.set(key, Date.now());
    knownGood.add(key);
    pendingBackup.delete(key);
    clearBackupTimer(key);
    return;
  }
  pendingBackup.set(key, { file: bak, text });
  if (!backupTimers.has(key)) {
    const last = lastBackupAt.get(key);
    const wait = last === undefined ? FIRST_BACKUP_DELAY_MS : Math.max(0, last + backupIntervalMs - Date.now());
    const t = setTimeout(() => {
      backupTimers.delete(key);
      flushOneAsync(key);
    }, wait);
    if (t && typeof t.unref === 'function') t.unref();
    backupTimers.set(key, t);
  }
}

function clearBackupTimer(key) {
  const t = backupTimers.get(key);
  if (t) clearTimeout(t);
  backupTimers.delete(key);
}

// Zamanlayıcıdan çağrılan yedek yazımı ASENKRON yapılır: olay döngüsünü fsync/rename beklemesiyle tıkamaz.
// Hata olursa kayıt atılır; bir sonraki yazım yeniden dener.
function flushOneAsync(key) {
  const p = pendingBackup.get(key);
  if (!p) return;
  pendingBackup.delete(key);
  const tmp = p.file + '.tmp';
  const fail = () => {
    knownGood.delete(key);
    fs.rm(tmp, { force: true }, () => {});
  };
  fs.open(tmp, 'w', (e1, fd) => {
    if (e1) return fail();
    fs.writeFile(fd, p.text, 'utf8', (e2) => {
      if (e2) return fs.close(fd, fail);
      fs.fsync(fd, () => {
        fs.close(fd, (e3) => {
          if (e3) return fail();
          fs.rename(tmp, p.file, (e4) => {
            if (e4) return fail();
            lastBackupAt.set(key, Date.now());
            knownGood.add(key);
          });
        });
      });
    });
  });
}

// Bekleyen tek bir yedeği senkron yazar (kapanışta).
function flushOne(key) {
  const p = pendingBackup.get(key);
  if (!p) return false;
  pendingBackup.delete(key);
  try {
    writeTextAtomic(p.file, p.text);
    lastBackupAt.set(key, Date.now());
    knownGood.add(key);
    return true;
  } catch (e) {
    knownGood.delete(key);
    return false;
  }
}

// Bekleyen tüm son iyi kopyaları şimdi diske yazar (uygulama kapanırken çağrılır). Yazılan sayısını döndürür.
function flushBackups() {
  let n = 0;
  for (const key of Array.from(pendingBackup.keys())) {
    clearBackupTimer(key);
    if (flushOne(key)) n++;
  }
  return n;
}

// Son iyi kopya yazım aralığı (ms). 0 verilirse her yazımda hemen yazılır (testler için).
function setBackupIntervalMs(ms) {
  if (typeof ms !== 'number' || !(ms >= 0)) throw new TypeError(tr('geçersiz yedek aralığı'));
  backupIntervalMs = ms;
}

// Aynı klasördeki .tmp dosyasına yazar, sonra üzerine taşır (yarım kalmış yazma dosyayı bozmaz).
// Hataları yutmaz: çağıran ne olduğunu bilsin diye fırlatır. Geçici dosya hata durumunda temizlenir.
// indent varsayılanı 2 (mevcut davranış). 0 verilirse sıkıştırılmış yazılır (sohbet deposu: kota bayt ölçümüyle aynı).
function writeJsonAtomic(file, data, indent, opts) {
  const text = JSON.stringify(data, null, indent === undefined ? 2 : indent);
  if (typeof text !== 'string') throw new TypeError(tr('JSON olarak yazılamayan veri: ') + path.basename(file));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeTextAtomic(file, text);
  // Ana yazım başarılı. Son iyi kopya yalnızca bu, az önce doğrulanmış metinle güncellenir.
  // opts.skipBackup: bu yazım son iyi kopyayı ezmez (şüpheli sıfırlanma gibi).
  try {
    if (!(opts && opts.skipBackup) && shouldUpdateBackup(file, text, data)) queueBackup(file, text);
  } catch (e) {
    /* yedek yazılamadı: asıl yazım başarısını bozma */
  }
}

// Dosyanın .bozuk-<zaman> kanıt kopyalarını {path, ts} listesi olarak döndürür.
function listBozukCopies(file) {
  const prefix = path.basename(file) + '.bozuk-';
  let names;
  try {
    names = fs.readdirSync(path.dirname(file));
  } catch (e) {
    return [];
  }
  return names
    .filter((n) => n.startsWith(prefix))
    .map((n) => ({ path: path.join(path.dirname(file), n), ts: parseInt(n.slice(prefix.length), 10) || 0 }));
}

// Dosya başına en fazla MAX_BOZUK_COPIES kanıt kopyası tutar; en eskileri siler. keep olan kopya silinmez.
function pruneBozukCopies(file, keep) {
  const copies = listBozukCopies(file).sort((a, b) => a.ts - b.ts);
  let total = copies.length;
  for (const c of copies) {
    if (total <= MAX_BOZUK_COPIES) break;
    if (c.path === keep) continue;
    try {
      fs.rmSync(c.path, { force: true });
      total--;
    } catch (e) {
      /* silinemedi: bir sonraki okumada yeniden denenir */
    }
  }
}

// Bozuk ana dosyanın kanıt kopyasını döndürür. Aynı içerikli kopya varsa onu yeniden kullanır, yoksa yeni kopya alır.
// Kopya alınamazsa null.
function takeBozukEvidence(file, ts) {
  let cur = null;
  try {
    cur = fs.readFileSync(file);
  } catch (e) {
    cur = null;
  }
  let bak = null;
  if (cur) {
    for (const c of listBozukCopies(file)) {
      try {
        if (Buffer.compare(fs.readFileSync(c.path), cur) === 0) {
          bak = c.path;
          break;
        }
      } catch (e) {
        /* okunamayan kopya eşleşmez */
      }
    }
  }
  if (!bak) {
    let stamp = ts;
    while (fs.existsSync(file + '.bozuk-' + stamp)) stamp++;
    try {
      fs.copyFileSync(file, file + '.bozuk-' + stamp);
      bak = file + '.bozuk-' + stamp;
    } catch (e) {
      bak = null;
    }
  }
  pruneBozukCopies(file, bak);
  return bak;
}

// Ayrıntılı okuma. {data, status, backup}
//  status: 'ok' (sağlam) | 'missing' (dosya yok) | 'error' (okunamadı, dokunulmaz) | 'restored' | 'reset'
//  backup: bozuk dosyanın kanıt kopyası (.bozuk-<zaman>) ya da null.
function readJsonEx(file, fallback) {
  const r = readText(file);
  if (r.kind === 'missing') return { data: fallback, status: 'missing', backup: null };
  if (r.kind === 'error') return { data: fallback, status: 'error', backup: null };
  const good = parseGood(r.text);
  if (good.ok) return { data: good.value, status: 'ok', backup: null };

  // Ana dosya bozuk. Önce kanıtı kopyala (ana dosya yerinde kalır). Kopya alınamazsa ana dosyaya dokunulmaz.
  const ts = Date.now();
  const bak = takeBozukEvidence(file, ts);

  const sonText = readText(file + '.son-iyi').text;
  const son = parseGood(sonText);
  if (son.ok) {
    // Ana dosya yalnızca kanıt kopyası alındıysa geri yazılır. .son-iyi asla değiştirilmez.
    if (bak) {
      try {
        writeTextAtomic(file, sonText);
      } catch (e) {
        /* geri yazılamadı: bozuk ana dosya kanıt olarak kalır, geri yüklenen veri yine döner */
      }
    }
    addNotice(file, 'restored', ts);
    return { data: son.value, status: 'restored', backup: bak };
  }

  // Son iyi kopya da yok ya da bozuk: sıfırdan başlanır. Dosyalar kanıt olarak yerinde kalır.
  knownGood.delete(path.resolve(file));
  addNotice(file, 'reset', ts);
  return { data: fallback, status: 'reset', backup: bak };
}

// Dosya yoksa ya da geri yüklenemiyorsa fallback döner. Bozuksa son iyi kopyadan geri yüklenir.
function readJson(file, fallback) {
  return readJsonEx(file, fallback).data;
}

module.exports = {
  readJson,
  readJsonEx,
  writeJsonAtomic,
  takeNotices,
  onNotice,
  flushBackups,
  setBackupIntervalMs,
  BACKUP_MIN_MS,
  FIRST_BACKUP_DELAY_MS,
  MAX_BOZUK_COPIES,
};
