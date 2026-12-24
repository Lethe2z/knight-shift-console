'use strict';
// Calistir: node --test test/chat-store-ui.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const U = require('../src/ui/chat/chat-store-ui.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const MB = 1048576;

test('boyut metni: virgül ondalık, 1 hane; 0,05 MB altı KB; tam sayı ondalıksız', () => {
  assert.equal(U.fmtMB(2.3 * MB), '2,3 MB');
  assert.equal(U.fmtMB(5 * MB), '5 MB');
  assert.equal(U.fmtMB(0), '0 KB');
  assert.equal(U.fmtMB(0.04 * MB), Math.round(0.04 * MB / 1024) + ' KB');
  assert.equal(U.fmtMB(10 * MB), '10 MB');
  for (const bad of [undefined, null, NaN, -5, 'x']) assert.equal(U.fmtMB(bad), '0 KB', String(bad));
});

test('kullanım metni: "Sohbet depolama: 2,3 / 5 MB"; kota yoksa quotaSteps ile (5 MB x adım)', () => {
  assert.equal(U.usageText({ used: Math.round(2.3 * MB), quota: 5 * MB }), 'Sohbet depolama: 2,3 / 5 MB');
  assert.equal(U.usageText({ used: 0, quotaSteps: 2 }), 'Sohbet depolama: 0 / 10 MB');
  assert.equal(U.usageText({}), 'Sohbet depolama: 0 / 5 MB');
});

test('kota dolu mu: used >= quota; bekleyen sayısı negatif/bozuk değerde 0', () => {
  assert.equal(U.isFull({ used: 5 * MB, quota: 5 * MB }), true);
  assert.equal(U.isFull({ used: 4 * MB, quota: 5 * MB }), false);
  // Kota doluluga cok yakin ama sigmayan mesaj beklerken de dolu sayilir (kutu acilmali)
  assert.equal(U.isFull({ used: 5 * MB - 1090, quota: 5 * MB, pending: 1 }), true);
  assert.equal(U.isFull({ used: 5 * MB - 1090, quota: 5 * MB, pending: 0 }), false);
  assert.equal(U.pendingCount({ pending: 3 }), 3);
  assert.equal(U.pendingCount({ pending: -2 }), 0);
  assert.equal(U.pendingCount({ pending: 'x' }), 0);
  assert.equal(U.pendingCount(null), 0);
});

test('başlık ve metinler: kota kutusu başlığı, bekleyen mesaj cümlesi, tür etiketi', () => {
  assert.equal(U.quotaTitle({ quota: 5 * MB }), 'Sohbet deposu doldu (5 MB)');
  assert.equal(U.pendingText(4), '4 mesaj bellekte bekliyor: depo dolu.');
  assert.equal(U.kindText('room'), 'Oda');
  assert.equal(U.kindText('pm'), 'Özel mesaj');
  assert.equal(U.kindText('bilinmeyen'), 'Özel mesaj');
});

test('konuşma satırı: etiket · tür · boyut · mesaj sayısı', () => {
  const t = U.convRowText({ label: 'Ali', kind: 'pm', bytes: 2 * 1024, count: 7 });
  assert.equal(t, 'Ali · Özel mesaj · 2 KB · 7 mesaj');
});

test('sıralama: en büyük önce, eşitse ada göre; geçersiz kayıtlar düşer; girdi değişmez', () => {
  const input = [
    { id: 'pm:b', kind: 'pm', label: 'b', bytes: 100, count: 1 },
    { id: 'room:x', kind: 'room', label: 'Oda', bytes: 500, count: 3 },
    { id: 'pm:a', kind: 'pm', label: 'Ali', bytes: 100, count: 2 },
    null, 'x', { kind: 'pm', label: 'yok-id' }, { id: 5 },
  ];
  const copy = JSON.stringify(input);
  const out = U.sortConvs(input).map((c) => c.id);
  assert.deepEqual(out, ['room:x', 'pm:a', 'pm:b']);
  assert.equal(JSON.stringify(input), copy, 'girdi değiştirilmemeli');
  assert.deepEqual(U.sortConvs(null), []);
});

test('sıralama: bilinmeyen tür "pm" sayılır, eksik etiket kimliğe düşer', () => {
  const [c] = U.sortConvs([{ id: 'pm:zz', kind: 'weird', bytes: 1 }]);
  assert.equal(c.kind, 'pm');
  assert.equal(c.label, 'pm:zz');
});

test('liste imzası: içerik değişince değişir, aynıyken aynı', () => {
  const a = U.sortConvs([{ id: 'pm:a', kind: 'pm', label: 'A', bytes: 1, count: 1 }]);
  assert.equal(U.listSig(a), U.listSig(U.sortConvs([{ id: 'pm:a', kind: 'pm', label: 'A', bytes: 1, count: 1 }])));
  const b = U.sortConvs([{ id: 'pm:a', kind: 'pm', label: 'A', bytes: 2, count: 1 }]);
  assert.notEqual(U.listSig(a), U.listSig(b));
});

test('tercih kaydı: sormak işaretliyse remember=false; değilse seçilen durum hatırlanır', () => {
  assert.deepEqual(U.prefsPayload('friends', true), { presence: 'friends', remember: false });
  assert.deepEqual(U.prefsPayload('hidden', false), { presence: 'hidden', remember: true });
  assert.deepEqual(U.prefsPayload(null, true), { remember: false });
  assert.equal(U.prefsPayload(null, false), null, 'seçim yoksa ve sormak da kapalıysa kayıt yok');
  assert.equal(U.prefsPayload('baska', false), null, 'bilinmeyen durum reddedilir');
});

test('hata metni: {error:{text}} ve {error:"metin"} desteklenir, yoksa varsayılan', () => {
  assert.equal(U.errText({ ok: false, error: { text: 'Dolu.' } }, 'x'), 'Dolu.');
  assert.equal(U.errText({ ok: false, error: 'Olmadı' }, 'x'), 'Olmadı');
  assert.equal(U.errText({ ok: false }, 'varsayılan'), 'varsayılan');
  assert.equal(U.errText(null, 'varsayılan'), 'varsayılan');
});

test('Node ortamında (window yok) yüklenince arayüz kurulmaz ve saf API döner', () => {
  assert.equal(typeof U.sortConvs, 'function');
  assert.equal(U.MB, 1048576);
  assert.equal(U.QUOTA_STEP, 5 * MB);
  assert.equal(U.CONFIRM_MS, 6000);
});

test('arayüz dosyası HTML dizgisiyle öğe kurmaz (innerHTML yasak)', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.equal(/\.innerHTML\b|insertAdjacentHTML|outerHTML/.test(src), false);
});

test('kota kutusu: "Tümünü sil" iki tıkla onaylanır; metin "Emin misin? Geri alınamaz"', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.match(src, /Emin misin\? Geri alınamaz/);
  assert.match(src, /Tümünü sil/);
  assert.match(src, /clearAll/);
  assert.match(src, /Seçilenleri sil/);
  assert.match(src, /Şimdi değil/);
  assert.match(src, /\+5 MB ekle/);
});

test('ayarlar bölümü: "Sohbet" başlığı, kullanım metni, tercih ve yönetim düğmeleri var', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.match(src, /'Sohbet'/);
  assert.match(src, /Depolamayı yönet/);
  assert.match(src, /Her açılışta sor/);
  assert.match(src, /Sohbet yerelde tutulur/);
  assert.match(src, /setPrefs/);
});

test('tercih penceresi: varsayılan Arkadaşlara çevrimiçi ol; "Devam" decide çağırır; Esc kapatmaz', () => {
  const src = read('src/ui/chat/chat-store-ui.js');
  assert.match(src, /'Çevrimiçi durumun'/);
  assert.match(src, /Arkadaşlara çevrimiçi ol/);
  assert.match(src, /Çevrimdışı görün/);
  assert.match(src, /call\('decide'/);
  assert.match(src, /prefHidden\.inp\.checked/);
  assert.match(src, /role', 'dialog'|setAttribute\('role', 'dialog'\)/);
  assert.match(src, /aria-modal/);
});

test('index.html: chat-store.css lobby.css sonrasında, chat-store-ui.js lobby-ui.js sonrasında', () => {
  const html = read('src/ui/index.html');
  const css = html.indexOf('href="chat/chat-store.css"');
  const lobiCss = html.indexOf('href="chat/lobby.css"');
  assert.ok(css > 0 && lobiCss > 0 && css > lobiCss, 'chat-store.css lobby.css sonrasında olmalı');
  const js = html.indexOf('src="chat/chat-store-ui.js"');
  const lobiJs = html.indexOf('src="chat/lobby-ui.js"');
  assert.ok(js > 0 && lobiJs > 0 && js > lobiJs, 'chat-store-ui.js lobby-ui.js sonrasında olmalı');
});

test('chat-ui.js: özel oda/PM kayıtları append ile, okunmamış markUnread/clearUnread ile bağlanır', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /storeCall\('append'/);
  assert.match(src, /storeCall\('markUnread'/);
  assert.match(src, /storeCall\('clearUnread'/);
  assert.match(src, /storeCall\('get'\)|refreshStore\(true\)/);
  assert.match(src, /'room:yerel'/);
  assert.match(src, /'room:' \+ String\(o\)/);
  assert.equal(/\.innerHTML\b|insertAdjacentHTML|outerHTML/.test(src), false);
});

test('chat-ui.js: kalıcı kayıt yalnız oda ve özel mesajda (sys/err/titreşim kaydedilmez)', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /e\.kind === 'msg' && \(id === GROUP \|\| t\.kind === 'pm'\)/);
});

test('Lobi genel sohbeti depoya yazılmaz: lobby-ui.js depoda yalnız durumu seçer', () => {
  const src = read('src/ui/chat/lobby-ui.js');
  assert.deepEqual(src.match(/chatStore\.\w+/g), ['chatStore.decide']);
});

test('chat-ui.js: gizli mod bilgisi metni bir kez yazılır (hiddenNoted bayrağı)', () => {
  const src = read('src/ui/chat/chat-ui.js');
  assert.match(src, /Çevrimdışı görün açık: odadakiler seni yine görür \(oda protokolü gereği\)\./);
  assert.match(src, /hiddenNoted/);
});
