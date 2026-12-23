'use strict';
// Kaynak kontrolleri: main.js / preload.js yeni IPC kanallari, handleSecure ve kapanis baglantisi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('main.js: oturum ve sohbet paylasim IPC kanallari handleSecure ile kayitli', () => {
  const main = read('src/main/main.js');
  for (const ch of ['chatSession:get', 'chat:setNowPlaying']) {
    assert.ok(main.includes(`handleSecure('${ch}'`), 'eksik IPC: ' + ch);
  }
  assert.ok(main.includes("sendToWin('chatSession:event'"), 'oturum olay kanali');
  assert.ok(main.includes("require('./chat/chat-session-main')"), 'oturum modulu');
});

test('main.js: createChatManager kapilari (getPresence, getShare, getSession) verilir', () => {
  const main = read('src/main/main.js');
  const start = main.indexOf('function getChat()');
  const block = main.slice(start, start + 1200);
  assert.ok(block.includes('getPresence:'), 'getPresence yok');
  assert.ok(block.includes('getShare:'), 'getShare yok');
  assert.ok(block.includes('getSession:'), 'getSession yok');
  assert.ok(block.includes('shareSession === true') && block.includes('shareMusic === true'), 'paylasim varsayilanlari acik true');
});

test('main.js: tercih/paylasim degisince applyPresence ve Lobi yenilenir (metot yoksa atlanir)', () => {
  const main = read('src/main/main.js');
  const start = main.indexOf('function prefsChanged(');
  const block = main.slice(start, start + 800);
  assert.ok(block.includes('refreshLobiGate()'), 'Lobi yenilenmiyor');
  assert.ok(block.includes("typeof chatMgr.applyPresence === 'function'"), 'applyPresence typeof kontrolu yok');
  assert.ok(main.includes("handleSecure('chatStore:setPrefs', (_e, p) => prefsChanged("));
  assert.ok(main.includes("handleSecure('chatStore:decide', (_e, p) => prefsChanged("));
});

test('main.js: pickPrefs yeni paylasim alanlarini tasir', () => {
  const main = read('src/main/main.js');
  assert.ok(main.includes("typeof o.shareSession === 'boolean'"));
  assert.ok(main.includes("typeof o.shareMusic === 'boolean'"));
});

test('main.js: setNowPlaying girdi dogrulamasi (ad <= 100, id/list sinirli, pos tamsayi 0..86400)', () => {
  const main = read('src/main/main.js');
  const start = main.indexOf("handleSecure('chat:setNowPlaying'");
  const block = main.slice(start, start + 700);
  assert.ok(block.includes('str(o.name, 100)'));
  assert.ok(block.includes('str(o.id, 40)') && block.includes('str(o.list, 60)'));
  assert.ok(block.includes('Number.isInteger(o.pos)') && block.includes('86400'));
  assert.ok(block.includes('chatFail'), 'yetkisiz cagri reddedilir');
});

test('main.js: before-quit oturum izleyicisini kapatir', () => {
  const main = read('src/main/main.js');
  const quit = main.slice(main.indexOf("app.on('before-quit'"));
  assert.ok(quit.includes('sessionTracker.shutdown()'));
});

test('main.js: oturum izleyicisi uygulama acilisinda baslatilir', () => {
  const main = read('src/main/main.js');
  const ready = main.slice(main.indexOf('app.whenReady().then('));
  assert.ok(ready.includes('getSessionTracker()'));
});

test('preload.js: window.dc.chatSession { get, onEvent } sunar', () => {
  const pre = read('src/main/preload.js');
  const start = pre.indexOf('chatSession: {');
  assert.ok(start > 0, 'chatSession blogu yok');
  const block = pre.slice(start, start + 300);
  assert.ok(block.includes("ipcRenderer.invoke('chatSession:get')"));
  assert.ok(block.includes("subscribe('chatSession:event')"));
});

test('preload.js: window.dc.chat.setNowPlaying yeni IPC kanalini kullanir', () => {
  const pre = read('src/main/preload.js');
  assert.ok(pre.includes("ipcRenderer.invoke('chat:setNowPlaying'"));
  const start = pre.indexOf('setNowPlaying:');
  assert.ok(start > pre.indexOf('chat: {'), 'setNowPlaying window.dc.chat icinde');
});

test('preload.js: chatStore tercih yardimcisi paylasim alanlarini tasir', () => {
  const pre = read('src/main/preload.js');
  const start = pre.indexOf('chatStore: (() => {');
  const block = pre.slice(start, start + 1200);
  assert.ok(block.includes("typeof o.shareSession === 'boolean'"));
  assert.ok(block.includes("typeof o.shareMusic === 'boolean'"));
});

test('.gitignore: chat-session.json depoya girmez', () => {
  const gi = read('.gitignore').split(/\r?\n/);
  assert.ok(gi.includes('chat-session.json'));
  assert.ok(gi.includes('chat-session.json.bak-*'));
});
