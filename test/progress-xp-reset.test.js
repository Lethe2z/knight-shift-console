'use strict';
// Çalıştır: node --test test/progress-xp-reset.test.js  (worktree kökünden)
// Şüpheli XP sıfırlanması: eski dosya yedeği, bildirim verisi, yedek sayısı ve geri yükleme doğrulaması.
// Geçici klasörler os.tmpdir() altında açılır ve test sonunda silinir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const P = require('../src/shared/progress-utils');
const JS = require('../src/main/json-store');
const PM = require('../src/main/progress-main');

JS.setBackupIntervalMs(0);

function withDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-xpreset-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeState(file, xp) {
  fs.writeFileSync(file, JSON.stringify(P.sanitize({ xp })), 'utf8');
}

function onceFiles(file) {
  const dir = path.dirname(file);
  return fs.readdirSync(dir).filter((n) => n.startsWith(path.basename(file) + '.once-')).sort();
}

test('(1) isSuspectReset: belirgin birikimden ~0a düşüş şüphelidir', () => {
  assert.equal(P.isSuspectReset(500, 0), true);
  assert.equal(P.isSuspectReset(500, 40), true);   // %10'un altı
  assert.equal(P.isSuspectReset(250, 0), true);
});

test('(2) normal artış, küçük azalış ve küçük birikim şüpheli değildir', () => {
  assert.equal(P.isSuspectReset(500, 600), false);  // artış
  assert.equal(P.isSuspectReset(500, 480), false);  // küçük azalış (kusma -25)
  assert.equal(P.isSuspectReset(P.xpForLevel(2) - 1, 0), false); // belirgin değil: seviye 1, düşük XP
  assert.equal(P.isSuspectReset(0, 0), false);
  assert.equal(P.isSuspectReset(NaN, 0), false);
});

test('(3) şüpheli sıfırlanma: eski dosya once yedeği olarak saklanır ve bildirim verisi döner', () => {
  withDir((dir) => {
    const file = path.join(dir, 'progress.json');
    writeState(file, 500);
    const oldBytes = fs.readFileSync(file);
    const info = PM.writeGuarded(file, P.sanitize({ xp: 0 }), 500);
    assert.ok(info, 'şüpheli sıfırlanma bildirilmeli');
    assert.equal(info.oncekiXp, 500);
    assert.equal(info.yeniXp, 0);
    assert.match(info.yedekAdi, /^progress\.json\.once-\d+$/);
    assert.deepEqual(fs.readFileSync(info.yedekYolu), oldBytes, 'yedek eski dosyanın aynısı olmalı');
    // Yeni durum yine yazıldı.
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).xp, 0);
  });
});

test('(4) normal artış ve küçük azalış yedek ya da bildirim üretmez', () => {
  withDir((dir) => {
    const file = path.join(dir, 'progress.json');
    writeState(file, 500);
    assert.equal(PM.writeGuarded(file, P.sanitize({ xp: 600 }), 500), null);
    assert.equal(PM.writeGuarded(file, P.sanitize({ xp: 580 }), 600), null);
    assert.equal(onceFiles(file).length, 0);
  });
});

test('(5) aynı içerik tekrar kopyalanmaz', () => {
  withDir((dir) => {
    const file = path.join(dir, 'progress.json');
    writeState(file, 500);
    const a = PM.writeGuarded(file, P.sanitize({ xp: 0 }), 500);
    // Aynı eski içerik diske yeniden yazılır (ör. sonraki bir açılışta) ve yine sıfırlanır.
    writeState(file, 500);
    const b = PM.writeGuarded(file, P.sanitize({ xp: 0 }), 500);
    assert.equal(a.yedekYolu, b.yedekYolu, 'aynı içerik için aynı yedek yolu dönmeli');
    assert.equal(onceFiles(file).length, 1);
  });
});

test('(6) en fazla 3 yedek tutulur; en eskiler silinir', () => {
  withDir((dir) => {
    const file = path.join(dir, 'progress.json');
    const values = [300, 400, 500, 600, 700];
    for (const v of values) {
      writeState(file, v);
      PM.writeGuarded(file, P.sanitize({ xp: 0 }), v);
    }
    const left = onceFiles(file);
    assert.equal(left.length, PM.ONCE_MAX);
    assert.equal(PM.ONCE_MAX, 3);
    // Kalanlar en yeni üç yedek: son kopya 700 XP içermeli.
    const newest = path.join(dir, left[left.length - 1]);
    assert.equal(JSON.parse(fs.readFileSync(newest, 'utf8')).xp, 700);
  });
});

test('(7) şüpheli yazım son iyi kopyayı (.son-iyi) sıfırla ezmez', () => {
  withDir((dir) => {
    const file = path.join(dir, 'progress.json');
    JS.writeJsonAtomic(file, P.sanitize({ xp: 500 }));
    const good = fs.readFileSync(file + '.son-iyi', 'utf8');
    assert.equal(JSON.parse(good).xp, 500);
    PM.writeGuarded(file, P.sanitize({ xp: 0 }), 500);
    assert.equal(fs.readFileSync(file + '.son-iyi', 'utf8'), good);
  });
});

test('(8) restore doğrulaması: bozuk / geçersiz yedek reddedilir', () => {
  assert.equal(P.parseBackupState('').ok, false);
  assert.equal(P.parseBackupState('   ').ok, false);
  assert.equal(P.parseBackupState('{bozuk').ok, false);
  assert.equal(P.parseBackupState('[1,2]').ok, false);
  assert.equal(P.parseBackupState('{"level":3}').ok, false);            // xp alanı yok
  assert.equal(P.parseBackupState('{"xp":"500"}').ok, false);          // xp sayı değil
  assert.equal(P.parseBackupState('{"xp":-5}').ok, false);
  assert.equal(P.parseBackupState('{"xp":\u0000500}').ok, false);      // NUL bayt
  const ok = P.parseBackupState(JSON.stringify({ xp: 500 }));
  assert.equal(ok.ok, true);
  assert.equal(ok.state.xp, 500);
});

test('(9) readBackupState: eksik yedek okunamadı olarak döner', () => {
  withDir((dir) => {
    const r = PM.readBackupState(path.join(dir, 'yok.once-1'));
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'okunamadi');
  });
});

test('(10) restoreBackup şüpheli bir sıfırlanma olmadan yedek olmadığını bildirir', () => {
  withDir((dir) => {
    const pr = PM.createProgress({ dir, send: () => {} });
    const r = pr.restoreBackup();
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'yedek_yok');
  });
});
