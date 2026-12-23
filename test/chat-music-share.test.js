'use strict';
// Çalıştır: node --test test/chat-music-share.test.js
// Müzik paylaşımı: rıza kapalıyken hiçbir chat çağrısı yok; yerel dosya/ses bağlantısı paylaşılmaz;
// "♪ Dinle" (__dcListen) kimlikleri doğrular; birlikte dinle konumu embed'e girer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YT = require('../src/shared/yt-utils.js');
const U = require('../src/ui/chat/chat-store-ui.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

// renderer.js içindeki paylaşım bloğu: "Müzik paylaşımı (sohbet)" ile "window.__dcListen" fonksiyonunun sonu arasında
function shareBlock() {
  const src = read('src/ui/app/renderer.js');
  const a = src.indexOf('// ---- Müzik paylaşımı (sohbet)');
  const b = src.indexOf('window.__dcListen = function');
  assert.ok(a > 0 && b > a, 'paylaşım bloğu bulunmalı');
  const end = src.indexOf('\n  };', b);
  assert.ok(end > b, '__dcListen kapanışı bulunmalı');
  return src.slice(a, end + 5);
}

function fnOf(block, name) {
  const start = block.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' bulunmalı');
  const end = block.indexOf('\n  }\n', start);
  return block.slice(start, end + 5);
}

test('rıza kapalıyken chat çağrısı yok: syncNowPlaying ve flushShare shareMusicOn ile korunur', () => {
  const b = shareBlock();
  assert.match(fnOf(b, 'syncNowPlaying'), /^function syncNowPlaying\(\) \{\n    if \(!shareMusicOn\) return;/);
  assert.match(fnOf(b, 'flushShare'), /if \(!p \|\| !shareMusicOn \|\| !chatApi/);
  assert.match(fnOf(b, 'applySharePrefs'), /if \(!on\) \{[\s\S]*?sharePending = null;[\s\S]*?return;\s*\}/);
});

test('setNowPlaying yalnız flushShare içinden çağrılır (tek nokta)', () => {
  const b = shareBlock();
  const calls = b.match(/setNowPlaying\(/g) || [];
  assert.equal(calls.length, 1, 'tek çağrı noktası olmalı');
  assert.match(fnOf(b, 'flushShare'), /chatApi\.setNowPlaying\(np\)/);
});

test('5 sn kuralı: en çok 5 sn\'de bir gönderim (SHARE_MIN_MS = 5000); aynı kimlik tekrar gönderilmez', () => {
  const b = shareBlock();
  assert.match(b, /const SHARE_MIN_MS = 5000;/);
  const pub = fnOf(b, 'publishShare');
  assert.match(pub, /if \(key === shareKey && !sharePending\) return;/);
  assert.match(pub, /SHARE_MIN_MS - \(Date\.now\(\) - shareAt\)/);
});

test('yerel dosya ve ses bağlantısı: paylaşım null; "Yerel dosya, paylaşılamaz" notu', () => {
  const b = shareBlock();
  assert.match(b, /const LOCAL_NOTE = tr\('Yerel dosya, paylaşılamaz'\);/);
  const sync = fnOf(b, 'syncNowPlaying');
  assert.match(sync, /if \(sh && sh\.local\) \{\s*publishShare\(null\);/);
  assert.match(sync, /musicMsg\.textContent = LOCAL_NOTE/);
  assert.match(fnOf(b, 'currentShare'), /if \(!ytMode && idx >= 0 && playlist\[idx\]\) return \{ local: true \};/);
});

test('paylaşılan YouTube alanları: id/list doğrulanmış, ad 100 karakter, konum tamsayı 0..86400', () => {
  const b = shareBlock();
  const cs = fnOf(b, 'currentShare');
  assert.match(cs, /YT\.isVideoId\(ytCur\.vid\)/);
  assert.match(cs, /YT\.isListId\(ytCur\.list\)/);
  assert.match(cs, /slice\(0, 100\)/);
  assert.match(cs, /p >= 0 && p <= 86400/);
  assert.match(cs, /Number\.isFinite\(p\)/);
});

test('konum yalnız biliniyorsa gönderilir (ytInfo.pos null ise atlanır)', () => {
  const cs = fnOf(shareBlock(), 'currentShare');
  assert.match(cs, /if \(ytInfo\.pos !== null\)/);
});

test('__dcListen: kötü id, yerel yol, javascript: ve geçersiz list reddedilir (musicMsg + false)', () => {
  const src = read('src/ui/app/renderer.js');
  const a = src.indexOf('window.__dcListen = function');
  const fn = src.slice(a, src.indexOf('\n  };', a) + 5);
  assert.match(fn, /if \(np\.id !== undefined && !YT\.isVideoId\(np\.id\)\) return bad\(\);/);
  assert.match(fn, /if \(np\.list !== undefined && !YT\.isListId\(np\.list\)\) return bad\(\);/);
  assert.match(fn, /if \(!vid && !list\) return bad\(\);/);
  assert.match(fn, /const bad = \(\) => \{ musicMsg\.textContent = tr\('Geçersiz paylaşım'\); return false; \};/);
  assert.match(fn, /startYt\(ref, -1, name, start\);/, 'listeye eklenmeden tek seferlik çalınır');
  assert.equal(/playlist\.push|queue\.push|addYtToList/.test(fn), false, 'listeye ekleme yok');
});

test('__dcListen doğrulaması: kötü id / yerel yol / javascript: YT tarafından reddedilir', () => {
  for (const bad of ['javascript:alert(1)', 'C:\\Users\\deniz\\musik.mp3', '../../etc/passwd', '<script>', 'abc', '']) {
    assert.equal(YT.isVideoId(bad), false, 'id reddedilmeli: ' + bad);
  }
  for (const bad of ['../../x', 'https://evil.example/x', 'PL/../x', '']) {
    assert.equal(YT.isListId(bad), false, 'list reddedilmeli: ' + bad);
  }
  assert.equal(YT.isVideoId('dQw4w9WgXcQ'), true);
  assert.equal(YT.isListId('PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI'), true);
});

test('__dcListen: konum (pos) embed adresine girer; geçersiz konum yok sayılır', () => {
  const src = read('src/ui/app/renderer.js');
  const a = src.indexOf('window.__dcListen = function');
  const fn = src.slice(a, src.indexOf('\n  };', a) + 5);
  assert.match(fn, /const start = Number\.isInteger\(np\.pos\) && np\.pos > 0 && np\.pos <= 86400 \? np\.pos : 0;/);
  assert.match(fn, /YT\.embedUrl\(Object\.assign\(\{ start \}, ref\)\)/);
  const ok = YT.embedUrl({ vid: 'dQw4w9WgXcQ', list: null, start: 42 });
  assert.equal(ok, 'https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&enablejsapi=1&start=42');
});

test('startYt: başlangıç yalnız bu yüklemede kullanılır (ytCur\'e yazılmaz)', () => {
  const src = read('src/ui/app/renderer.js');
  assert.match(src, /function startYt\(ref, i, title, start\) \{/);
  assert.match(src, /ytFrame\.src = YT\.embedUrl\(Object\.assign\(\{\}, ytCur, \{ start: start \|\| 0 \}\)\);/);
});

test('kapanış: shareMusic kapanınca chat-store-ui setNowPlaying(null) hemen çağırır; açarken rıza penceresi', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.match(src, /function onShareMusic\(\) \{\s*if \(R\.setShareMusic\.inp\.checked\) \{[\s\S]*?openModal\(R\.consent, R\.consentNo\);[\s\S]*?return;\s*\}\s*clearNowPlaying\(\);/);
  assert.match(src, /dc\.setNowPlaying\(null\)/);
  assert.match(src, /call\('setPrefs', \{ shareMusic: false \}\)/);
});

test('rıza penceresi: metin birebir; Vazgeç kutuyu kapatır ve kayıt yazmaz; Aç setPrefs({shareMusic:true})', () => {
  assert.equal(
    U.MUSIC_CONSENT,
    'Dinlediğin YouTube parçasının adı ve bağlantı kimliği arkadaşlarına gösterilir. Yerel dosyalar ve ses bağlantıları paylaşılmaz.'
  );
  const src = read('src/ui/chat/chat-store-ui.js');
  const cancel = /function cancelConsent\(\) \{([\s\S]*?)\n  \}/.exec(src);
  assert.ok(cancel);
  assert.match(cancel[1], /R\.setShareMusic\.inp\.checked = false;/);
  assert.equal(/call\(/.test(cancel[1]), false, 'Vazgeç kayıt yazmaz');
  assert.match(src, /call\('setPrefs', \{ shareMusic: true \}\)/);
  assert.match(src, /makeModal\('csMusicTitle', \(\) => cancelConsent\(\)\)/, 'Esc = Vazgeç');
});

test('varsayılanlar: oturum süresi açık, müzik kapalı (kutu durumu ve paint)', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.match(src, /check\('csSetShareSession', tr\('Oturum süremi arkadaşlarıma göster'\), true\)/);
  assert.match(src, /check\('csSetShareMusic', tr\('Dinlediğim müziği arkadaşlarıma göster'\), false\)/);
  assert.match(src, /R\.setShareSession\.inp\.checked = pr\.shareSession !== false;/);
  assert.match(src, /if \(R\.consent && R\.consent\.hidden\) R\.setShareMusic\.inp\.checked = pr\.shareMusic === true;/);
});

test('renderer: paylaşım durumu chatStore state\'inden okunur (get + onEvent)', () => {
  const src = read('src/ui/app/renderer.js');
  assert.match(src, /chatStoreApi\.onEvent\(\(ev\) => \{ if \(ev && ev\.state\) applySharePrefs\(ev\.state\); \}\)/);
  assert.match(src, /Promise\.resolve\(chatStoreApi\.get\(\)\)/);
});

test('renderer: çalan öğe değiştiğinde senkron (renderNow, stopYT, playIndex)', () => {
  const src = read('src/ui/app/renderer.js');
  assert.match(src, /updateActivity\(\);\n    syncNowPlaying\(\);\n  \}\n\n  function stopYT\(\)/);
  assert.match(src, /ytWrap\.hidden = true;\n    syncNowPlaying\(\);\n  \}/);
  assert.match(src, /_playIndex\(i\);\n    syncNowPlaying\(\);/);
});

test('konum ilk kez bilinince paylaşım bir kez güncellenir (infoDelivery), kimlik değişmeden tekrar gönderilmez', () => {
  const src = read('src/ui/app/renderer.js');
  assert.match(src, /if \(inf\.pos !== undefined\) syncNowPlaying\(\);/);
  const key = fnOf(shareBlock(), 'shareKeyOf');
  assert.match(key, /hp: np\.pos !== undefined \? 1 : 0/);
  assert.match(key, /id: np\.id \|\| null/);
});

test('yeni paylaşım kodunda innerHTML yok', () => {
  const b = shareBlock();
  assert.equal(/\.innerHTML\s*=|insertAdjacentHTML|outerHTML/.test(b), false);
});
