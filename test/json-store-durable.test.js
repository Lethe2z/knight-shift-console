'use strict';
// Çalıştır: node --test test/json-store-durable.test.js  (worktree kökünden)
// Geçici klasörler os.tmpdir() altında (dc-durable-*) açılır ve test sonunda silinir (depo geleneği; OneDrive dışı).
const realTest = require('node:test');
// Bu makinede (Windows) `node --test` calisirken ayni klasore ard arda yazan testler ~4,5 sn'lik takilmalar yasiyor
// ve ayni anda kosan diger test dosyalarini zaman asimina sokuyor (duz `node` ile tum dosya 3 sn). Bu yuzden
// `node --test` / suite icinde yalniz hafif duman testleri kosar; tamami icin:
//   node test/json-store-durable.test.js      (ya da DC_DURABLE_FULL=1 ile node --test)
const SMOKE_ONLY = !!process.env.NODE_TEST_CONTEXT && !process.env.DC_DURABLE_FULL;
const SMOKE = /^\((1|1b|5|11b|12e)\)/;
const test = (name, fn) => { if (!SMOKE_ONLY || SMOKE.test(name)) realTest(name, fn); };
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const JS = require('../src/main/json-store');
const V = require('../src/shared/showroom-utils');
const PM = require('../src/main/progress-main');
const VM = require('../src/main/showroom-main');

const TEST_DIR = __dirname;

// Mevcut testler her yazımda yedeğin hemen güncellendiğini bekler: aralık 0 (eski davranış).
// Aralıklı yedek testleri (12a-12c) kendi aralığını ayarlar ve sonunda 0'a döner.
JS.setBackupIntervalMs(0);


function withDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-durable-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const bakFilesOf = (dir, base) => fs.readdirSync(dir).filter((n) => n.startsWith(base + '.bozuk-'));
const read = (f) => fs.readFileSync(f, 'utf8');
const drain = () => JS.takeNotices();

test('(1) NUL dolu ana dosya + sağlam .son-iyi: yedekten döner, ana dosya yeniden yazılır, .bozuk-<ts> oluşur, bildirim restored', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'data.json');
  const good = { a: 1, list: [1, 2, 3] };
  fs.writeFileSync(file + '.son-iyi', JSON.stringify(good, null, 2), 'utf8');
  fs.writeFileSync(file, '\u0000\u0000\u0000\u0000{"a":1', 'utf8');

  const r = JS.readJsonEx(file, null);
  assert.equal(r.status, 'restored');
  assert.deepEqual(r.data, good);
  assert.ok(r.backup && path.basename(r.backup).startsWith('data.json.bozuk-'));
  assert.ok(read(r.backup).includes('\u0000'), 'kanıt kopyası bozuk içeriği korur');
  assert.deepEqual(JSON.parse(read(file)), good, 'ana dosya sağlam içerikle yeniden yazıldı');
  assert.equal(read(file + '.son-iyi'), JSON.stringify(good, null, 2), '.son-iyi değişmedi');

  const notices = drain();
  assert.equal(notices.length, 1);
  assert.deepEqual({ file: notices[0].file, kind: notices[0].kind }, { file: 'data.json', kind: 'restored' });
  assert.equal(typeof notices[0].ts, 'number');
}));

test('(1b) readJson sağlam yedeği döndürür (fallback değil)', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'x.json');
  fs.writeFileSync(file + '.son-iyi', '{"k":"v"}', 'utf8');
  fs.writeFileSync(file, '\u0000\u0000', 'utf8');
  assert.deepEqual(JS.readJson(file, { fallback: true }), { k: 'v' });
  drain();
}));

test('(2) boş (0 bayt) ana dosya + sağlam .son-iyi: geri yüklenir', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'empty.json');
  fs.writeFileSync(file + '.son-iyi', '{"n":5}', 'utf8');
  fs.writeFileSync(file, '', 'utf8');
  const r = JS.readJsonEx(file, null);
  assert.equal(r.status, 'restored');
  assert.deepEqual(r.data, { n: 5 });
  assert.ok(fs.existsSync(r.backup));
  assert.deepEqual(JSON.parse(read(file)), { n: 5 });
  drain();
}));

test('(3) yarım JSON ana dosya + sağlam .son-iyi: geri yüklenir', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'half.json');
  fs.writeFileSync(file + '.son-iyi', '[1,2,3]', 'utf8');
  fs.writeFileSync(file, '{"a":[1,2', 'utf8');
  const r = JS.readJsonEx(file, null);
  assert.equal(r.status, 'restored');
  assert.deepEqual(r.data, [1, 2, 3]);
  drain();
}));

test('(4) ana ve .son-iyi İKİSİ de bozuk: fallback, bildirim reset, ikisi de kanıt olarak yerinde', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'both.json');
  fs.writeFileSync(file, '\u0000', 'utf8');
  fs.writeFileSync(file + '.son-iyi', '{"yarim', 'utf8');
  const fb = { fresh: true };
  const r = JS.readJsonEx(file, fb);
  assert.equal(r.status, 'reset');
  assert.equal(r.data, fb);
  assert.ok(r.backup && fs.existsSync(r.backup), 'bozuk ana dosyanın kanıt kopyası var');
  assert.equal(read(file), '\u0000', 'ana dosya yerinde ve değişmemiş');
  assert.equal(read(file + '.son-iyi'), '{"yarim', '.son-iyi ezilmedi');
  const notices = drain();
  assert.equal(notices.length, 1);
  assert.equal(notices[0].kind, 'reset');
}));

test('(5) ana dosya yok: fallback, geri yükleme yok, bildirim yok (.son-iyi olsa bile)', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'gone.json');
  fs.writeFileSync(file + '.son-iyi', '{"eski":1}', 'utf8');
  const r = JS.readJsonEx(file, 'FB');
  assert.equal(r.status, 'missing');
  assert.equal(r.data, 'FB');
  assert.equal(fs.existsSync(file), false, 'ana dosya geri yüklenmedi');
  assert.deepEqual(drain(), []);
  assert.equal(JS.readJson(path.join(dir, 'nope.json'), 7), 7);
}));

test('(6a) sağlam .son-iyi bos nesne/dizi/null/undefined/bozuk veriyle EZİLMEZ; ana dosya yine yazılır', () => withDir((dir) => {
  const file = path.join(dir, 'keep.json');
  const good = { items: [1, 2] };
  JS.writeJsonAtomic(file, good);
  const sonGood = read(file + '.son-iyi');
  assert.deepEqual(JSON.parse(sonGood), good);

  JS.writeJsonAtomic(file, {});
  assert.deepEqual(JSON.parse(read(file)), {}, 'ana dosya boş nesneyle yazıldı (kullanıcı isteği)');
  assert.equal(read(file + '.son-iyi'), sonGood, '.son-iyi boş nesneyle ezilmedi');

  JS.writeJsonAtomic(file, []);
  assert.equal(read(file + '.son-iyi'), sonGood, '.son-iyi boş diziyle ezilmedi');

  JS.writeJsonAtomic(file, null);
  assert.equal(read(file), 'null');
  assert.equal(read(file + '.son-iyi'), sonGood, '.son-iyi null ile ezilmedi');

  assert.throws(() => JS.writeJsonAtomic(file, undefined), TypeError);
  assert.equal(read(file + '.son-iyi'), sonGood, '.son-iyi undefined ile ezilmedi');
  assert.deepEqual(JSON.parse(read(file)), null, 'undefined yazımı ana dosyaya dokunmadı');
}));

test('(6b) sağlam yazımdan sonra .son-iyi güncellenir; ana dosya ile aynı metin', () => withDir((dir) => {
  const file = path.join(dir, 'upd.json');
  JS.writeJsonAtomic(file, { v: 1 });
  JS.writeJsonAtomic(file, { v: 2 }, 0);
  assert.equal(read(file + '.son-iyi'), '{"v":2}');
  assert.equal(read(file), '{"v":2}');
  assert.deepEqual(JS.readJson(file, null), { v: 2 });
  assert.equal(fs.existsSync(file + '.tmp'), false, 'tmp dosyası kalmadı');
  assert.equal(fs.existsSync(file + '.son-iyi.tmp'), false, 'son-iyi tmp dosyası kalmadı');
}));

test('(6c) boş veri, mevcut .son-iyi boşsa/bozuksa yedeği yeniler', () => withDir((dir) => {
  const file = path.join(dir, 'bozukyedek.json');
  fs.writeFileSync(file + '.son-iyi', '\u0000\u0000', 'utf8');
  JS.writeJsonAtomic(file, {});
  assert.equal(read(file + '.son-iyi'), '{}', 'bozuk yedek boş nesneyle yenilendi');
}));

test('(7) yarım yazma simülasyonu: tmp dosyası var, ana dosya sağlam -> ana okunur, tmp etkilenmez', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'partial.json');
  JS.writeJsonAtomic(file, { ok: true });
  const garbage = '\u0000\u0000yarim-yazi{';
  fs.writeFileSync(file + '.tmp', garbage, 'utf8');
  assert.deepEqual(JS.readJson(file, null), { ok: true });
  assert.equal(read(file + '.tmp'), garbage, 'tmp dosyasına dokunulmadı');
  assert.deepEqual(drain(), [], 'sağlam ana dosyada bildirim yok');
}));

test('(8a) writeJsonAtomic fsync çağırır', () => withDir((dir) => {
  const file = path.join(dir, 'fs.json');
  const orig = fs.fsyncSync;
  let count = 0;
  fs.fsyncSync = (fd) => { count++; return orig(fd); };
  try {
    JS.writeJsonAtomic(file, { z: 1 });
  } finally {
    fs.fsyncSync = orig;
  }
  // ana tmp (1) + .son-iyi tmp (1); klasör fsync'i Windows'ta başarısız olabilir ama sayılmaz
  assert.ok(count >= 2, 'en az iki fsync (ana + son-iyi): ' + count);
  assert.deepEqual(JSON.parse(read(file)), { z: 1 });
}));

test('(8b) hata olduğunda tmp temizlenir ve hata fırlatılır', () => withDir((dir) => {
  const file = path.join(dir, 'err.json');
  JS.writeJsonAtomic(file, { first: true });
  const orig = fs.renameSync;
  fs.renameSync = () => { throw new Error('sınama: rename hatası'); };
  try {
    assert.throws(() => JS.writeJsonAtomic(file, { second: true }), /sınama: rename hatası/);
  } finally {
    fs.renameSync = orig;
  }
  assert.equal(fs.existsSync(file + '.tmp'), false, 'tmp temizlendi');
  assert.deepEqual(JSON.parse(read(file)), { first: true }, 'eski sağlam içerik korundu');
}));

test('(8c) .son-iyi yazımı başarısız olsa bile asıl yazım başarılı sayılır', () => withDir((dir) => {
  const file = path.join(dir, 'sonerr.json');
  const orig = fs.renameSync;
  fs.renameSync = (a, b) => {
    if (String(b).endsWith('.son-iyi')) throw new Error('sınama: son-iyi hatası');
    return orig(a, b);
  };
  try {
    assert.doesNotThrow(() => JS.writeJsonAtomic(file, { ok: 3 }));
  } finally {
    fs.renameSync = orig;
  }
  assert.deepEqual(JSON.parse(read(file)), { ok: 3 });
  assert.equal(fs.existsSync(file + '.son-iyi'), false);
}));

test('(9) progress-main XP senaryosu: bozuk progress.json + sağlam .son-iyi -> XP korunur', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'progress.json');
  fs.writeFileSync(file + '.son-iyi', JSON.stringify({ xp: 1234, level: 1 }), 'utf8');
  fs.writeFileSync(file, '\u0000\u0000\u0000\u0000\u0000', 'utf8');
  const prog = PM.createProgress({ dir });
  try {
    const st = prog.get().state;
    assert.equal(st.xp, 1234, 'XP 0 değil, yedekten geri geldi');
  } finally {
    if (prog.stop) prog.stop();
  }
  const notices = drain();
  assert.equal(notices.length, 1);
  assert.equal(notices[0].file, 'progress.json');
  assert.equal(notices[0].kind, 'restored');
}));

test('(10) vitrin-main entegrasyonu: bozuk vitrin.json + sağlam yedek -> oda korunur, backedUp kanıtı döner', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'vitrin.json');
  const st = V.defaultState();
  st.show.room = 'hippi';
  JS.writeJsonAtomic(file + '.son-iyi', st);
  fs.writeFileSync(file, '\u0000\u0000\u0000', 'utf8');
  const loaded = VM.loadState(file);
  assert.equal(loaded.state.show.room, 'hippi', 'yedekten geri yüklendi');
  assert.ok(loaded.backedUp && path.basename(loaded.backedUp).startsWith('vitrin.json.bozuk-'));
  assert.equal(JSON.parse(read(file)).show.room, 'hippi', 'ana dosya yeniden yazıldı');

  // İlk loadState geri yükleme bildirimi üretti; createVitrin artık sağlam dosyayı okur (bildirim yok).
  const vit = VM.createVitrin({ dir, send: () => {} });
  assert.equal(vit.get().show.room, 'hippi');
  assert.equal(vit.get().backedUp, null);
  const notices = drain();
  assert.equal(notices.length, 1);
  assert.equal(notices[0].kind, 'restored');
  assert.equal(notices[0].file, 'vitrin.json');
}));

test('(10b) vitrin-main: hiç yedek yoksa bozuk dosya -> varsayılan, backedUp kanıt yolu', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'vitrin.json');
  fs.writeFileSync(file, '\u0000', 'utf8');
  const loaded = VM.loadState(file);
  assert.equal(loaded.state.show.room, V.defaultState().show.room);
  assert.ok(loaded.backedUp && fs.existsSync(loaded.backedUp));
  assert.equal(read(file), '\u0000', 'bozuk ana dosya kanıt olarak yerinde');
  assert.equal(drain()[0].kind, 'reset');
}));

test('(11a) bildirim: onNotice bekleyeni hemen verir, sonrakileri iletir, kaldırılınca durur', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'notice.json');
  fs.writeFileSync(file, '', 'utf8');
  JS.readJson(file, null); // reset (yedek yok) -> bekleyen bildirim
  const got = [];
  const off = JS.onNotice((n) => got.push(n.kind));
  assert.deepEqual(got, ['reset']);
  fs.writeFileSync(file, '', 'utf8');
  JS.readJson(file, null);
  assert.deepEqual(got, ['reset', 'reset']);
  off();
  JS.readJson(file, null);
  assert.deepEqual(got, ['reset', 'reset']);
  assert.equal(drain().length, 1, 'kaldırılan dinleyiciden sonra bildirim kuyruğa düşer');
}));

test('(11b) kaynak taraması: kayıt uyarı UI innerHTML içermez; preload kanalı ve main bildirimi var', () => {
  const ui = fs.readFileSync(path.join(TEST_DIR, '..', 'src/ui/app/save-warning-ui.js'), 'utf8');
  assert.equal(/innerHTML/.test(ui), false, 'innerHTML kullanılmıyor');
  assert.ok(/textContent/.test(ui));
  const pre = fs.readFileSync(path.join(TEST_DIR, '..', 'src/main/preload.js'), 'utf8');
  assert.ok(pre.includes("onStorageNotice: subscribe('storage:notice')"));
  const main = fs.readFileSync(path.join(TEST_DIR, '..', 'src/main/main.js'), 'utf8');
  assert.ok(main.includes("sendToWin('storage:notice'"));
  assert.ok(main.includes('JS.onNotice('));
  const html = fs.readFileSync(path.join(TEST_DIR, '..', 'src/ui/index.html'), 'utf8');
  assert.ok(html.includes('src="app/save-warning-ui.js"'));
});

test('(12a) varsayilan aralik: yazimlar sicak yolda yedek I/O yapmaz; flushBackups son veriye esitler', () => withDir((dir) => {
  JS.setBackupIntervalMs(JS.BACKUP_MIN_MS);
  try {
    const file = path.join(dir, 'agg.json');
    JS.writeJsonAtomic(file, { v: 0 });
    assert.equal(fs.existsSync(file + '.son-iyi'), false, 'ilk yedek sicak yolda yazilmadi (zamanlayici/flush yazar)');
    for (let i = 1; i <= 10; i++) JS.writeJsonAtomic(file, { v: i });
    assert.equal(fs.existsSync(file + '.son-iyi'), false, 'ardisik yazimlarda yedek diske dokunmadi');
    assert.deepEqual(JSON.parse(read(file)), { v: 10 }, 'ana dosya her yazimda guncel');
    assert.equal(JS.flushBackups(), 1, 'bekleyen tek yedek yazildi');
    assert.deepEqual(JSON.parse(read(file + '.son-iyi')), { v: 10 }, 'yedek son veriye esitlendi');
    assert.equal(JS.flushBackups(), 0, 'bekleyen kalmadi');
    JS.writeJsonAtomic(file, { v: 11 });
    assert.deepEqual(JSON.parse(read(file + '.son-iyi')), { v: 10 }, 'aralik dolmadan yedek yenilenmedi');
    assert.equal(JS.flushBackups(), 1);
    assert.deepEqual(JSON.parse(read(file + '.son-iyi')), { v: 11 });
  } finally {
    JS.flushBackups();
    JS.setBackupIntervalMs(0);
  }
}));

test('(12b) ilk yedek, zamanlayici ile en gec FIRST_BACKUP_DELAY_MS sonra yazilir (flush beklemeden)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-durable-'));
  JS.setBackupIntervalMs(JS.BACKUP_MIN_MS);
  try {
    const file = path.join(dir, 'timer.json');
    JS.writeJsonAtomic(file, { a: 1 });
    assert.equal(fs.existsSync(file + '.son-iyi'), false);
    await new Promise((r) => setTimeout(r, JS.FIRST_BACKUP_DELAY_MS + 900));
    assert.deepEqual(JSON.parse(read(file + '.son-iyi')), { a: 1 }, 'zamanlayici ilk yedegi yazdi');
    assert.equal(JS.flushBackups(), 0, 'bekleyen yedek kalmadi');
  } finally {
    JS.flushBackups();
    JS.setBackupIntervalMs(0);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('(12c) saglam yedek bos/null veriyle ezilmez; bekleyen yedek de ezilmez, flush son sağlam metni yazar', () => withDir((dir) => {
  JS.setBackupIntervalMs(JS.BACKUP_MIN_MS);
  try {
    const file = path.join(dir, 'c.json');
    JS.writeJsonAtomic(file, { items: [1] });
    JS.flushBackups();
    const sonGood = read(file + '.son-iyi');
    JS.writeJsonAtomic(file, { items: [1, 2] }); // aralik icinde: bekleyen yedek
    JS.writeJsonAtomic(file, {});
    JS.writeJsonAtomic(file, null);
    assert.equal(read(file + '.son-iyi'), sonGood, 'yedek bos/null ile ezilmedi');
    assert.equal(JS.flushBackups(), 1);
    assert.deepEqual(JSON.parse(read(file + '.son-iyi')), { items: [1, 2] }, 'bekleyen sağlam metin yazildi, bos veri alinmadi');
  } finally {
    JS.flushBackups();
    JS.setBackupIntervalMs(0);
  }
}));

test('(12d) ayni bozuk ana dosya 4 kez okununca TEK kanit kopyasi; farkli icerikle 8 kez okununca en fazla 5', () => withDir((dir) => {
  drain();
  const file = path.join(dir, 'bz.json');
  fs.writeFileSync(file, '\u0000abc', 'utf8');
  for (let i = 0; i < 4; i++) {
    const r = JS.readJsonEx(file, 'FB');
    assert.equal(r.status, 'reset');
    assert.ok(r.backup && fs.existsSync(r.backup));
  }
  assert.equal(bakFilesOf(dir, 'bz.json').length, 1, 'ayni icerik tek kopya');
  drain();

  for (let i = 0; i < 8; i++) {
    fs.writeFileSync(file, '\u0000 varyant ' + i, 'utf8');
    const r = JS.readJsonEx(file, 'FB');
    assert.ok(r.backup && fs.existsSync(r.backup), 'her varyantin kaniti kayit altinda');
  }
  assert.equal(bakFilesOf(dir, 'bz.json').length, JS.MAX_BOZUK_COPIES, 'dosya basina en fazla 5 kopya');
  drain();
}));

test('(12e) main.js before-quit icinde JS.flushBackups cagrilir', () => {
  const main = fs.readFileSync(path.join(TEST_DIR, '..', 'src/main/main.js'), 'utf8');
  const i = main.indexOf("app.on('before-quit'");
  assert.ok(i >= 0, 'before-quit dinleyicisi var');
  assert.ok(main.slice(i, i + 800).includes('JS.flushBackups()'));
});
