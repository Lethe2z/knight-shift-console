'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createAtariWindowManager } = require('../src/main/atari-main');
const SettingsUI = require('../src/ui/atari/atari-settings-ui');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const DIR = path.resolve(ROOT, 'src/ui/atari'); // gerçek yol (boşluk ve Türkçe karakter içerebilir): URL kıyası bunu sınar

// Sahte olay yayıcı: on/once ile kayıt, emit ile tetik.
function emitter() {
  const handlers = {};
  return {
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    once(ev, fn) { this.on(ev, fn); },
    emit(ev, ...a) { for (const fn of handlers[ev] || []) fn(...a); },
    handlers,
  };
}

class FakeWebContents {
  constructor() {
    Object.assign(this, emitter());
    this.openHandler = null;
  }
  setWindowOpenHandler(fn) { this.openHandler = fn; }
}

class FakeBrowserWindow {
  constructor(opts) {
    this.opts = opts;
    this.destroyed = false;
    this.shown = 0;
    this.focused = 0;
    this.restored = 0;
    this.minimized = false;
    this.closeCalls = 0;
    this.loadedFile = null;
    this.loadResult = undefined;
    Object.assign(this, emitter());
    this.webContents = new FakeWebContents();
    FakeBrowserWindow.made.push(this);
  }
  loadFile(p) { this.loadedFile = p; return this.loadResult === undefined ? Promise.resolve() : this.loadResult; }
  show() { this.shown++; }
  focus() { this.focused++; }
  restore() { this.restored++; this.minimized = false; }
  isMinimized() { return this.minimized; }
  isDestroyed() { return this.destroyed; }
  close() { this.closeCalls++; this.destroyed = true; this.emit('closed'); }
  destroy() { this.destroyed = true; this.emit('closed'); }
}
FakeBrowserWindow.made = [];

function manager(o = {}) {
  FakeBrowserWindow.made.length = 0;
  return createAtariWindowManager({ BrowserWindow: FakeBrowserWindow, path, dir: DIR, isDev: o.isDev === true });
}

const flush = () => new Promise((r) => setImmediate(r));

test('a) open tek pencere açar; güvenli seçenekler ve preload yolu', () => {
  const m = manager();
  const r = m.open();
  assert.equal(r.ok, true);
  assert.equal(r.reused, false);
  assert.equal(FakeBrowserWindow.made.length, 1);
  const w = FakeBrowserWindow.made[0];
  const o = w.opts;
  assert.equal(o.frame, false);
  assert.equal(o.transparent, true);
  assert.equal(o.backgroundColor, '#00000000');
  assert.equal(o.resizable, false);
  assert.equal(o.maximizable, false);
  assert.equal(o.minimizable, false);
  assert.equal(o.fullscreenable, false);
  assert.equal(o.show, false);
  assert.equal(o.width, 560);
  assert.equal(o.height, 470);
  assert.equal(o.webPreferences.contextIsolation, true);
  assert.equal(o.webPreferences.nodeIntegration, false);
  assert.equal(o.webPreferences.sandbox, true);
  assert.equal(o.webPreferences.webviewTag, false);
  assert.equal(o.webPreferences.devTools, false);
  assert.equal(o.webPreferences.preload, path.join(ROOT, 'src/main/atari-preload.js'));
  assert.equal(o.parent, undefined, 'modal değil: üst pencere verilmez');
  assert.equal(o.modal, undefined);
  assert.equal(w.loadedFile, path.join(DIR, 'atari.html'));
});

test('b) devTools yalnız geliştirmede açık', () => {
  const m = manager({ isDev: true });
  m.open();
  assert.equal(FakeBrowserWindow.made[0].opts.webPreferences.devTools, true);
});

test('c) ikinci open mevcut pencereyi öne getirir, yeni pencere açmaz', () => {
  const m = manager();
  m.open();
  const w = FakeBrowserWindow.made[0];
  const r = m.open();
  assert.equal(r.reused, true);
  assert.equal(FakeBrowserWindow.made.length, 1);
  assert.equal(w.focused, 1);
  assert.equal(w.shown >= 1, true);
});

test('d) simge durumundaysa geri yükler', () => {
  const m = manager();
  m.open();
  const w = FakeBrowserWindow.made[0];
  w.minimized = true;
  m.open();
  assert.equal(w.restored, 1);
  assert.equal(w.minimized, false);
});

test('e) ready-to-show gelince pencere gösterilir', () => {
  const m = manager();
  m.open();
  const w = FakeBrowserWindow.made[0];
  assert.equal(w.shown, 0);
  w.emit('ready-to-show');
  assert.equal(w.shown, 1);
});

test('f) yeni pencere açma isteği reddedilir', () => {
  const m = manager();
  m.open();
  const h = FakeBrowserWindow.made[0].webContents.openHandler;
  assert.deepEqual(h({ url: 'https://example.com' }), { action: 'deny' });
});

test('g) gezinme: yalnız atari.html kabul edilir; diğer adresler engellenir', () => {
  const m = manager();
  m.open();
  const wc = FakeBrowserWindow.made[0].webContents;
  const own = pathToFileURL(path.join(DIR, 'atari.html')).href;
  const other = pathToFileURL(path.join(ROOT, 'src/ui/index.html')).href;
  for (const ev of ['will-navigate', 'will-redirect']) {
    const ok = { prevented: false, preventDefault() { this.prevented = true; } };
    wc.emit(ev, ok, own);
    assert.equal(ok.prevented, false, ev + ': atari.html serbest');
    const bad = { prevented: false, preventDefault() { this.prevented = true; } };
    wc.emit(ev, bad, other);
    assert.equal(bad.prevented, true, ev + ': index.html engelli');
    const web = { prevented: false, preventDefault() { this.prevented = true; } };
    wc.emit(ev, web, 'https://example.com/');
    assert.equal(web.prevented, true, ev + ': web engelli');
  }
});

test('h) kapanınca referans temizlenir; sonraki open yeni pencere açar', () => {
  const m = manager();
  m.open();
  assert.equal(m.isOpen(), true);
  const r = m.close();
  assert.equal(r.ok, true);
  assert.equal(FakeBrowserWindow.made[0].closeCalls, 1);
  assert.equal(m.isOpen(), false);
  m.open();
  assert.equal(FakeBrowserWindow.made.length, 2);
});

test('i) pencere kendiliğinden kapanırsa (closed) isOpen false olur', () => {
  const m = manager();
  m.open();
  FakeBrowserWindow.made[0].destroyed = true;
  FakeBrowserWindow.made[0].emit('closed');
  assert.equal(m.isOpen(), false);
  assert.equal(m.close().ok, true, 'kapalıyken close hata vermez');
});

test('j) owns yalnız açık pencerenin içeriğini tanır', () => {
  const m = manager();
  assert.equal(m.owns(null), false);
  m.open();
  const w = FakeBrowserWindow.made[0];
  assert.equal(m.owns(w.webContents), true);
  assert.equal(m.owns(new FakeWebContents()), false);
  m.close();
  assert.equal(m.owns(w.webContents), false);
});

test('k) sayfa yüklenemezse pencere temizlenir (yarım pencere kalmaz)', async () => {
  const m = manager();
  FakeBrowserWindow.made.length = 0;
  const W = FakeBrowserWindow;
  const origLoad = W.prototype.loadFile;
  W.prototype.loadFile = function () { return Promise.reject(new Error('yok')); };
  try {
    m.open();
    await flush();
    assert.equal(m.isOpen(), false);
    assert.equal(FakeBrowserWindow.made[0].destroyed, true);
  } finally {
    W.prototype.loadFile = origLoad;
  }
});

test('l) geçersiz bağımlılık ve dizin hata verir', () => {
  assert.throws(() => createAtariWindowManager({ path, dir: DIR }), TypeError);
  assert.throws(() => createAtariWindowManager({ BrowserWindow: FakeBrowserWindow, dir: DIR }), TypeError);
  assert.throws(() => createAtariWindowManager({ BrowserWindow: FakeBrowserWindow, path, dir: '' }), TypeError);
});

// ---- Kaynak taraması: ana süreç kapıları, preload'lar, Ayarlar bölümü ----

test('m) main.js: atari kapıları doğru gönderenle sınırlı; atari-scores yoksa sabit yanıt', () => {
  const src = read('src/main/main.js');
  assert.match(src, /handleAtari\('atari:open', \['main'\]/);
  assert.match(src, /handleAtari\('atari:close', \['atari'\]/);
  assert.match(src, /handleAtari\('atari:data:recordLocal', \['atari'\]/);
  assert.match(src, /handleAtari\('atari:data:submit', \['atari'\]/);
  assert.match(src, /handleAtari\('atari:data:list', \['atari'\]/);
  assert.match(src, /handleAtari\('atari:data:get', \['main', 'atari'\]/);
  assert.match(src, /handleAtari\('atari:data:setConsent', \['main', 'atari'\]/);
  assert.match(src, /handleAtari\('atari:data:setName', \['main', 'atari'\]/);
  // Girdi doğrulaması: tamsayı aralığı, ad uzunluğu
  assert.match(src, /isIntIn\(n, 0, 10000000\)/);
  assert.match(src, /isIntIn\(x\.score, 0, 10000000\)/);
  assert.match(src, /s\.length <= 20/);
  // Sender kapısı: atari kapıları event.sender ile, ana pencere isOwnWin ile
  assert.match(src, /atariMgr\.owns\(event\.sender\)/);
  // Skor istemcisi: require try/catch'e sarılmaz; yoksa dosya varlığıyla hazır değil yanıtı
  assert.match(src, /fs\.existsSync\(path\.join\(__dirname, 'atari-scores\.js'\)\)/);
  assert.doesNotMatch(src, /try \{\s*require\('\.\/atari-scores'\)/);
  assert.match(src, /Atari hazır değil/);
  // Kapanışta atari penceresi kapatılır
  assert.match(src, /if \(atariMgr\) atariMgr\.close\(\);/);
  // Pencere oluşturma: lazy, ana süreçteki BrowserWindow ile
  assert.match(src, /createAtariWindowManager\(\{ BrowserWindow, path, dir: path\.join\(UI_DIR, 'atari'\), isDev: !app\.isPackaged \}\)/);
});

test('n) preload.js: ana pencere yalnız open ve settings (get, setConsent, setName) sunar', () => {
  const src = read('src/main/preload.js');
  assert.match(src, /atari: \{\s*open: \(\) => ipcRenderer\.invoke\('atari:open'\)/);
  assert.match(src, /settings: \{/);
  assert.match(src, /'atari:data:setConsent'/);
  assert.match(src, /'atari:data:setName'/);
  assert.doesNotMatch(src, /'atari:data:submit'/, 'skor gönderimi ana pencereden yapılmaz');
});

test('o) atari-preload.js: yalnız window.dc.atari köprüsü; girdi kırpılır', () => {
  const src = read('src/main/atari-preload.js');
  assert.match(src, /contextBridge\.exposeInMainWorld\('dc', \{/);
  assert.match(src, /atari: \{/);
  assert.match(src, /'atari:close'/);
  assert.match(src, /'atari:data:submit', \{ score: Number\(x\.score\), dur: Number\(x\.dur\) \}/);
  assert.doesNotMatch(src, /require\('(fs|path|child_process)'\)/);
});

test('p) index.html: atari-settings-ui.js ve showroom-atari.js yüklenir (vitrin-atari önce)', () => {
  const src = read('src/ui/index.html');
  assert.match(src, /<script src="atari\/atari-settings-ui\.js"><\/script>/);
  const a = src.indexOf('<script src="showroom/showroom-atari.js"></script>');
  const b = src.indexOf('<script src="showroom/showroom-art.js"></script>');
  assert.ok(a > 0 && b > a, 'showroom-atari.js, showroom-art.js\'ten önce');
});

test('q) .gitignore: atari.json depoya girmez', () => {
  assert.match(read('.gitignore'), /^atari\.json$/m);
});

test('r) Ayarlar bölümü: innerHTML yok; metinler textContent ile', () => {
  const src = read('src/ui/atari/atari-settings-ui.js');
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.match(src, /textContent/);
  assert.match(src, /bridge\.setConsent|bridge\[name\]/);
});

test('s) takma ad kuralı: 2..20, harf/rakam/_ . -', () => {
  const ok = ['ab', 'Çağla_1', 'a.b-c', 'x'.repeat(20)];
  const bad = ['a', 'x'.repeat(21), 'a b', 'a<b>', '', 'Ali!', null, 5];
  for (const s of ok) assert.equal(SettingsUI.validName(s), true, s);
  for (const s of bad) assert.equal(SettingsUI.validName(s), false, String(s));
});

test('t) Ayarlar metinleri: yerel rekor ve ağ notu', () => {
  assert.equal(SettingsUI.localText(42.9), 'Yerel en yüksek skor: 42');
  assert.equal(SettingsUI.localText(undefined), 'Yerel en yüksek skor: 0');
  assert.equal(SettingsUI.netText({ consent: true, networkAllowed: false }) !== '', true);
  assert.equal(SettingsUI.netText({ consent: true, networkAllowed: true }), '');
  assert.equal(SettingsUI.netText({ consent: false, networkAllowed: false }), '');
  assert.equal(SettingsUI.netText(null), '');
});
