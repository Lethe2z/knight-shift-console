'use strict';
// Oturum geçmişi depolaması (yalnızca ana süreç, node). Dizin parametre olarak gelir (testlerde geçici klasör).
// Dosyalar: history-YYYYMM.jsonl (her satır bir kayıt). Hatalar çağırana fırlatılır; yol ya da ayrıntı döndürülmez.
const { tr } = require('../shared/i18n');
const fs = require('fs');
const path = require('path');
const HU = require('./history-utils');

const FILE_RE = /^history-\d{6}\.jsonl$/;
const MAX_RESULTS = 200;

const fileFor = (dir, id) => path.join(dir, `history-${id.slice(0, 6)}.jsonl`);

// Klasördeki geçmiş dosyaları, eski→yeni (ad sırası = ay sırası).
function listFiles(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const out = [];
  for (const name of names) {
    if (!FILE_RE.test(name)) continue;
    const st = fs.statSync(path.join(dir, name));
    if (st.isFile()) out.push({ name, size: st.size });
  }
  out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return out;
}

function readRecs(file) {
  try {
    return HU.parseLines(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

// Aynı klasördeki .tmp dosyasına yazar, sonra üzerine taşır (yarım yazma dosyayı bozmaz).
function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  try {
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch (e) {
      /* geçici dosya temizlenemedi: asıl hata önemli */
    }
    throw err;
  }
}

// En yeni dosya hâlâ maxBytes'tan büyükse en eski satırlarını atar (en yeniler kalır).
function prune(dir, maxBytes = HU.MAX_TOTAL_BYTES) {
  for (const name of HU.pruneFiles(listFiles(dir), maxBytes)) {
    fs.rmSync(path.join(dir, name), { force: true });
  }
  const remaining = listFiles(dir);
  if (!remaining.length) return;
  const newest = remaining[remaining.length - 1];
  if (newest.size <= maxBytes) return;
  const file = path.join(dir, newest.name);
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
  const kept = [];
  let sum = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const n = Buffer.byteLength(lines[i], 'utf8') + 1;
    if (sum + n > maxBytes) break;
    sum += n;
    kept.push(lines[i]);
  }
  kept.reverse();
  writeAtomic(file, kept.map((l) => l + '\n').join(''));
}

// Kaydı dosyaya ekler (yalnızca doğrulanmış biçim), sonra budar.
function appendRecord(dir, rec) {
  const clean = HU.normalizeRecord(rec);
  if (!clean) throw new Error(tr('Geçersiz kayıt'));
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(fileFor(dir, clean.id), JSON.stringify(clean) + '\n', 'utf8');
  prune(dir);
  return clean.id;
}

// Yeni→eski sıralı arama. total: eşleşen toplam; items: en çok MAX_RESULTS özet.
function search(dir, query) {
  const q = query && typeof query === 'object' ? query : {};
  let total = 0;
  const items = [];
  for (const f of listFiles(dir).reverse()) {
    const recs = readRecs(path.join(dir, f.name));
    for (let i = recs.length - 1; i >= 0; i--) {
      if (!HU.matches(recs[i], q)) continue;
      total++;
      if (items.length < MAX_RESULTS) items.push(HU.summary(recs[i]));
    }
  }
  return { total, items };
}

function getRecord(dir, id) {
  if (typeof id !== 'string' || !HU.ID_RE.test(id)) return null;
  const recs = readRecs(fileFor(dir, id));
  for (let i = recs.length - 1; i >= 0; i--) if (recs[i].id === id) return recs[i];
  return null;
}

// Kaydı siler: dosya atomik yeniden yazılır (diğer satırlar, bozuk olanlar dahil, korunur).
function deleteRecord(dir, id) {
  if (typeof id !== 'string' || !HU.ID_RE.test(id)) return false;
  const file = fileFor(dir, id);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
  let removed = false;
  const kept = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    let lineId = null;
    try {
      lineId = JSON.parse(t).id;
    } catch (e) {
      /* bozuk satır: olduğu gibi kalır */
    }
    if (lineId === id) {
      removed = true;
      continue;
    }
    kept.push(t);
  }
  if (!removed) return false;
  if (kept.length) writeAtomic(file, kept.join('\n') + '\n');
  else fs.rmSync(file, { force: true });
  return true;
}

// Yalnızca history-YYYYMM.jsonl dosyalarını siler. Silinen dosya sayısını döner.
function clearAll(dir) {
  let n = 0;
  for (const f of listFiles(dir)) {
    fs.rmSync(path.join(dir, f.name), { force: true });
    n++;
  }
  return n;
}

function stats(dir) {
  const files = listFiles(dir);
  let count = 0;
  let bytes = 0;
  for (const f of files) {
    bytes += f.size;
    count += readRecs(path.join(dir, f.name)).length;
  }
  return { count, bytes };
}

module.exports = { appendRecord, prune, search, getRecord, deleteRecord, clearAll, stats, listFiles, MAX_RESULTS };
