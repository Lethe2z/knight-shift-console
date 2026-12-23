'use strict';
// Çalıştır: node --test test/chat-session-lines.test.js
// Oturum süresi satırları: tarayıcı biçimlendiricisi (chat-store-ui.fmtDur) Node'daki fmtDuration ile birebir;
// sohbet/profil/arkadaş satırlarının koşulları (yalnız arkadaş + çevrimiçi).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const U = require('../src/ui/chat/chat-store-ui.js');
const { fmtDuration } = require('../src/main/chat/chat-session-utils.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

test('fmtDur metinleri: "12 sa 40 dk" | "35 dk" | "2 sa" | "<1 dk"', () => {
  assert.equal(U.fmtDur((12 * 60 + 40) * 60000), '12 sa 40 dk');
  assert.equal(U.fmtDur(35 * 60000), '35 dk');
  assert.equal(U.fmtDur(2 * 3600000), '2 sa');
  assert.equal(U.fmtDur(30000), '<1 dk');
  assert.equal(U.fmtDur(0), '<1 dk');
});

test('fmtDur, chat-session-utils.fmtDuration ile birebir aynı çıktıyı verir', () => {
  const samples = [
    undefined, null, NaN, Infinity, -5, 'x', 0, 1, 59999, 60000, 61000, 35 * 60000,
    2 * 3600000, 2 * 3600000 + 59999, 12 * 3600000 + 40 * 60000, 100 * 3600000 + 60000,
    86400000 * 3 + 1234567,
  ];
  for (const v of samples) {
    assert.equal(U.fmtDur(v), fmtDuration(v), 'girdi: ' + String(v));
  }
});

test('sessLine: "Çevrimiçi · 35 dk"', () => {
  assert.equal(U.sessLine(35 * 60000), 'Çevrimiçi · 35 dk');
});

test('arkadaş satırı: sess.cur (sn) -> "Çevrimiçi · 12 dk"; tot (dk) -> ipucu "Toplam 40 sa"', () => {
  const r = U.friendSessText({ cur: 12 * 60, tot: 40 * 60 });
  assert.equal(r.text, 'Çevrimiçi · 12 dk');
  assert.equal(r.title, 'Toplam 40 sa');
});

test('arkadaş satırı: oturum yoksa ya da toplam sıfırsa ipucu/metin boş', () => {
  assert.deepEqual(U.friendSessText(null), { text: '', title: '' });
  assert.deepEqual(U.friendSessText({ cur: 30, tot: 0 }), { text: 'Çevrimiçi · <1 dk', title: '' });
  assert.deepEqual(U.friendSessText('x'), { text: '', title: '' });
});

test('kendi satırı yalnız arkadaş + çevrimiçi iken (selfSessText koşulu)', () => {
  const src = read('src/ui/chat/chat-ui.js');
  const m = /function selfSessText\(\) \{([\s\S]*?)\n  \}/.exec(src);
  assert.ok(m, 'selfSessText bulunmalı');
  assert.match(m[1], /presenceVal\(\) !== 'friends'/);
  assert.match(m[1], /!sessState\.online/);
  assert.match(m[1], /u\.sessLine\(sessState\.currentMs\)/);
});

test('kendi satırı kullanıcı listesinde kendi adının altına eklenir', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /li\.appendChild\(el\('span', 'chat-uname', name \+ tr\(' \(sen\)'\)\)\);\n\s*const sl = selfSessText\(\);\n\s*if \(sl\) li\.appendChild\(el\('span', 'chat-sess', sl\)\);/);
});

test('arkadaş durumu: 3 dk (180000 ms) veri gelmezse satır kalkar; pstat olayı ve snapshot beslenir', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /const FRIEND_STAT_TTL = 180000;/);
  assert.match(src, /if \(now - s\.at > FRIEND_STAT_TTL\)/);
  assert.match(src, /case 'pstat':/);
  assert.match(src, /syncFriendStat\(st\.friendStatus\)/);
  assert.match(src, /setInterval\(pruneFriendStat, 15000\)/);
});

test('oturum olayı: chatSession onEvent yalnız type=session ile işlenir; get ilk değeri alır', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /ev\.type !== 'session'/);
  assert.match(src, /session\.get\(\)/);
});

test('profil: "Toplam: …" her zaman; "Şimdi: …" yalnız çevrimiçiyken', () => {
  const src = read('src/ui/chat/profile-ui.js');
  assert.match(src, /el\.sessTot\.textContent = s \? tr\('Toplam: '\) \+ fmtSess\(s\.totalMs\) : ''/);
  assert.match(src, /const on = !!\(s && s\.online\);/);
  assert.match(src, /el\.sessNow\.hidden = !on;/);
  assert.match(src, /el\.sessNow\.textContent = on \? tr\('Şimdi: '\) \+ fmtSess\(s\.currentMs\) : ''/);
  assert.match(src, /CS\.onEvent\(\(ev\) => \{ if \(ev && ev\.type === 'session'\) applySess\(ev\.state\); \}\)/);
});

test('profil süre metinleri fmtDur üzerinden (chat-store-ui) üretilir', () => {
  const src = read('src/ui/chat/profile-ui.js');
  assert.match(src, /window\.DCChatStoreUI/);
  assert.match(src, /u\.fmtDur\(ms\)/);
});

test('süre satırlarında innerHTML yok (chat-ui.js, profile-ui.js): kod düzeyinde atama/çağrı yok', () => {
  // Yalnız kod üzerinde bakılır (yorumlardaki "innerHTML YOK" notu sayılmaz)
  for (const f of ['src/ui/chat/chat-ui.js', 'src/ui/chat/profile-ui.js']) {
    assert.equal(/\.innerHTML\s*=|\.insertAdjacentHTML\(|\.outerHTML\s*=/.test(read(f)), false, f);
  }
});
