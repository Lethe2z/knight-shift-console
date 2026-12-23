'use strict';
// Çalıştır: node --test test/chat-tab-forget.test.js
// Sekme sağ tık menüsü ("Geçmişi sil"), onay penceresi, klavye erişimi ve "sekmeyi kapatmak silmez" kanıtı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const U = require('../src/ui/chat/chat-store-ui.js');

const ROOT = path.join(__dirname, '..');
// CRLF satır sonları LF'e çevrilir: gövde arayışı ve regex'ler platformdan bağımsız çalışsın
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const MB = 1048576;

// Bir fonksiyonun gövdesi: "function ad(" ile başlayıp girintisi 2 olan kapanış "  }" satırında biter
function bodyOf(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' bulunmalı');
  const end = src.indexOf('\n  }\n', start);
  assert.ok(end > start, name + ' kapanışı bulunmalı');
  return src.slice(start, end + 5);
}

test('onay metni: boyut gerçek baytlardan, "Geri alınamaz." ile biter', () => {
  assert.equal(
    U.forgetText(2.3 * MB),
    'Bu sohbetin geçmişi silinecek (≈ 2,3 MB boşalır). Geri alınamaz.'
  );
  assert.equal(
    U.forgetText(10 * 1024),
    'Bu sohbetin geçmişi silinecek (≈ 10 KB boşalır). Geri alınamaz.'
  );
  assert.equal(U.forgetText(0), 'Bu sohbetin geçmişi silinecek (≈ 0 KB boşalır). Geri alınamaz.');
});

test('sağ tık menüsü: PM ve oda sekmelerinde contextmenu dinleyicisi; ögeler role=menuitem', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /b\.addEventListener\('contextmenu'/);
  assert.match(src, /'Geçmişi sil'/);
  assert.match(src, /setAttribute\('role', 'menuitem'\)/);
  assert.match(src, /setAttribute\('role', 'menu'\)/);
});

test('klavye: ContextMenu tuşu ve Shift+F10 sekmede menüyü açar', () => {
  const src = read('src/ui/chat/chat-ui.js');
  const onTab = bodyOf(src, 'onTabKey');
  assert.match(onTab, /e\.key === 'ContextMenu'/);
  assert.match(onTab, /e\.key === 'F10' && e\.shiftKey/);
  assert.match(onTab, /openTabMenu\(/);
});

test('menü kapanışı: Esc, dışarı tıklama (pointerdown) ve Tab', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /function onMenuKey\(e\)[\s\S]*?'Escape'[\s\S]*?closeTabMenu\(true\)/);
  assert.match(src, /document\.addEventListener\('pointerdown', onMenuOutside, true\)/);
  assert.match(src, /function onMenuOutside\(e\)[\s\S]*?!menuEl\.contains\(e\.target\)/);
  assert.match(src, /e\.key === 'Tab'\) \{ closeTabMenu\(true\)/);
});

test('menü ok tuşlarıyla gezer (ArrowDown/ArrowUp)', () => {
  const src = read('src/ui/chat/chat-ui.js');
  const body = bodyOf(src, 'onMenuKey');
  assert.match(body, /'ArrowDown'/);
  assert.match(body, /'ArrowUp'/);
});

test('onay penceresi: role=dialog, aria-modal, varsayılan odak "Vazgeç", "Sil" kırmızı (danger)', () => {
  const src = read('src/ui/chat/chat-ui.js');
  const build = bodyOf(src, 'buildForget');
  assert.match(build, /setAttribute\('role', 'dialog'\)/);
  assert.match(build, /setAttribute\('aria-modal', 'true'\)/);
  assert.match(build, /btn\(tr\('Sil'\), 'danger', onForgetOk\)/);
  assert.match(build, /btn\(tr\('Vazgeç'\), 'ghost'/);
  assert.match(bodyOf(src, 'openForget'), /refs\.fgCancel\.focus\(\)/);
});

test('onay penceresi: Esc iptal eder, odak tuzağı (Tab) içeride kalır', () => {
  const src = read('src/ui/chat/chat-ui.js');
  const key = bodyOf(src, 'onForgetKey');
  assert.match(key, /e\.key === 'Escape'/);
  assert.match(key, /closeForget\(\)/);
  assert.match(key, /e\.key !== 'Tab'/);
  assert.match(key, /refs\.fgCard\.contains\(a\)/);
});

test('Sil: yalnız o konuşmanın kimliğiyle depo clear çağrılır (tek id dizisi)', () => {
  const src = read('src/ui/chat/chat-ui.js');
  const ok = bodyOf(src, 'onForgetOk');
  assert.match(ok, /const cid = convOf\(t\)/);
  assert.match(ok, /storeCall\('clear', \[cid\]\)/);
  assert.equal(/clearAll/.test(ok), false, 'tümünü silme burada olmamalı');
  assert.match(ok, /forgetConv\(cid\)/, 'ekrandaki günlük temizlenir');
});

test('boyut: onay metni depodaki konuşma boyutundan (convBytes) hesaplanır', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(bodyOf(src, 'openForget'), /convBytes\.get\(convOf\(t\)\)/);
  assert.match(src, /convBytes\.clear\(\);\s*\n\s*for \(const c of convs\) convBytes\.set\(c\.id/);
});

test('sekmeyi kapatmak (x) geçmişi SİLMEZ: closeTab depoya clear/clearAll göndermez', () => {
  const src = read('src/ui/chat/chat-ui.js');
  const body = bodyOf(src, 'closeTab');
  assert.equal(/storeCall\(|clearAll|'clear'/.test(body), false, 'closeTab silme çağrısı içermemeli');
  assert.match(body, /storeUnread\.set\(id, closed\.unread\)/, 'okunmamış sayısı depoda kalır');
});

test('Lobi genel oda için menü yok: sekme menüsü yalnız tabs (oda/PM) üzerinde açılır', () => {
  const src = read('src/ui/chat/chat-ui.js');
  const open = bodyOf(src, 'openTabMenu');
  assert.match(open, /if \(!tabs\.has\(id\) \|\| !anchor\) return;/);
  assert.equal(/lobi/i.test(open), false, 'menü Lobi genel odasına bağlanmamalı');
});

test('chat-ui.js: yeni kodda innerHTML yok (dosyanın tamamında)', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.equal(/\.innerHTML\s*=|insertAdjacentHTML|outerHTML/.test(src), false);
});
