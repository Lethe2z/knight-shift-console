'use strict';
// Çalıştır: node --test test/chat-presence-3.test.js
// Üç çevrimiçi durum (friends | hidden | offline): radyolar, metinler, varsayılan, çevrimdışı arayüz davranışı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const U = require('../src/ui/chat/chat-store-ui.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

test('üç durum metni: etiketler ve açıklamalar birebir', () => {
  assert.equal(U.PRESENCE_LABEL.friends, 'Arkadaşlara çevrimiçi ol');
  assert.equal(U.PRESENCE_LABEL.hidden, 'Çevrimdışı görün');
  assert.equal(U.PRESENCE_LABEL.offline, 'Çevrimdışı ol');
  assert.equal(
    U.PRESENCE_DESC.hidden,
    'Bağlı kalırsın, mesaj alıp gönderirsin; Lobi’ye bağlanılmaz, arkadaşlara durum/süre/müzik gitmez. Bir odadaysan oradakiler seni yine görür.'
  );
  assert.equal(
    U.PRESENCE_DESC.offline,
    'Hiçbir bağlantı kurulmaz; mesaj gelmez. Geri dönünce yalnız daha önce alınıp okunmamış mesajların korunur.'
  );
});

test('presenceOf: yalnız üç geçerli değer; diğerleri null', () => {
  assert.equal(U.presenceOf('friends'), 'friends');
  assert.equal(U.presenceOf('hidden'), 'hidden');
  assert.equal(U.presenceOf('offline'), 'offline');
  assert.equal(U.presenceOf('baska'), null);
  assert.equal(U.presenceOf(undefined), null);
});

test('prefsPayload: offline dahil üç durum kaydedilir; "Her açılışta sor" kararı ayrı tutulur', () => {
  assert.deepEqual(U.prefsPayload('offline', false), { presence: 'offline', remember: true });
  assert.deepEqual(U.prefsPayload('offline', true), { presence: 'offline', remember: false });
  assert.deepEqual(U.prefsPayload('hidden', true), { presence: 'hidden', remember: false });
  assert.equal(U.prefsPayload('xyz', false), null);
});

test('açılış penceresi: üç radyo (csPrefFriends/Hidden/Offline) ve varsayılan Arkadaşlara çevrimiçi ol', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.match(src, /R\.prefOffline = radio\('csPrefOffline', 'csPref', 'offline'/);
  assert.match(src, /R\.prefHidden = radio\('csPrefHidden', 'csPref', 'hidden'/);
  assert.match(src, /R\.prefFriends = radio\('csPrefFriends', 'csPref', 'friends'/);
  // Varsayılan: kayıt yoksa ortak odada başlanır; kayıtlı gizli/çevrimdışı seçimi korunur
  assert.match(src, /R\.prefFriends\.inp\.checked = p\.presence !== 'hidden' && p\.presence !== 'offline';/);
  assert.match(src, /Çevrimdışı görün/);
  assert.match(src, /'Çevrimiçi durumun'/);
});

test('açılış penceresinde seçim pickedPresence ile okunur (offline ayrı)', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.match(src, /function pickedPresence\(\)[\s\S]*?R\.prefOffline\.inp\.checked[\s\S]*?return 'friends';/);
  assert.match(src, /const presence = pickedPresence\(\);/);
});

test('Ayarlar > Sohbet: üç radyo, "Her açılışta sor" kutusu kalır', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.match(src, /R\.setOffline = radio\('csSetOffline', 'csSetPresence', 'offline'/);
  assert.match(src, /R\.setAsk = check\('csSetAsk', tr\('Her açılışta sor'\), false\)/);
  assert.match(src, /R\.setOffline\.inp\.addEventListener\('change', onSetPresence\)/);
  assert.match(src, /R\.setOffline\.inp\.checked = pr\.presence === 'offline';/);
  assert.match(src, /fs\.append\(R\.setFriends\.w, R\.setHidden\.w, R\.setOffline\.w\)/);
});

test('chat-ui: çevrimdışıyken üst şerit "Çevrimdışısın" der ve Sohbeti aç pasif olur', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /if \(isOffline\(\)\) return tr\('Çevrimdışısın'\);/);
  assert.match(src, /refs\.openNet\.disabled = !idle \|\| off;/);
  assert.match(src, /refs\.openLocal\.disabled = !idle \|\| off;/);
  assert.match(src, /if \(isOffline\(\)\) \{ setOpenMsg\(OFFLINE_HINT\); return; \}/);
});

test('chat-ui: çevrimdışı metni backend (chat-manager) ile aynı', () => {
  const ui = read('src/ui/chat/chat-ui.js');
  const mgr = read('src/main/chat/chat-manager.js');
  const uiText = /const OFFLINE_HINT = tr\('([^']+)'\)/.exec(ui);
  const mgrText = /const OFFLINE_TEXT = tr\('([^']+)'\)/.exec(mgr);
  assert.ok(uiText && mgrText, 'iki metin de bulunmalı');
  assert.equal(uiText[1], mgrText[1]);
});

test('chat-ui: tercih değişince (presence) arayüz yeniden çizilir', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /const prevPres = presenceVal\(\);/);
  assert.match(src, /if \(presenceVal\(\) !== prevPres\) renderAll\(\);/);
});

test('chat-store-ui: Çevrimdışı ol seçilince kayıt setPrefs ile yapılır (onSetPresence)', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.match(src, /R\.setOffline\.inp\.checked \? 'offline'/);
  assert.match(src, /call\('setPrefs', p\)/);
});

test('chat-store-ui.js: innerHTML yok', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.equal(/\.innerHTML\b|insertAdjacentHTML|outerHTML/.test(src), false);
});
