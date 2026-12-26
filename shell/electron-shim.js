'use strict';
// main.js'in kullandığı Electron parçalarının karşılığı. Pencere işlerini kabuğa yaptırır:
// Windows'ta Program.cs, Mac'te mac/main.swift, Linux'ta linux/knight-shift. Aradaki kanal: adlı kanal ya da Unix soketi, satır başına bir JSON.
const { EventEmitter } = require('node:events');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');

const PIPE = process.env.DC_KABUK_PIPE, APP = process.env.DC_KABUK_APP, DATA = process.env.DC_KABUK_DATA;
for (const k of ['DC_KABUK_PIPE', 'DC_KABUK_APP', 'DC_KABUK_DATA']) delete process.env[k]; // alt süreçlere geçmesin

const bekleyen = new Map(), pencereler = new Map(), kapilar = new Map(), notlar = new Map();
let sira = 0, bitti = false;
const WINDOWS = process.platform === 'win32';
const boru = net.connect(WINDOWS ? '\\\\.\\pipe\\' + PIPE : PIPE);
boru.setEncoding('utf8');
const yaz = (s) => { if (!boru.destroyed) boru.write(s + '\n'); };
const komut = (c, o) => new Promise((ok, ret) => { const i = ++sira; bekleyen.set(i, [ok, ret]); yaz(JSON.stringify({ ...o, i, c })); });
const sessiz = (c, o) => { komut(c, o).catch((e) => console.error('[kabuk]', c, e.message)); };

// İkili veri (Buffer, Uint8Array) JSON'da base64 olarak taşınır.
function paketle(v) {
  let b = false;
  const s = JSON.stringify(v, function (k, x) {
    const h = this[k];
    if (h instanceof Uint8Array) { b = true; return { __b64: Buffer.from(h.buffer, h.byteOffset, h.byteLength).toString('base64') }; }
    return x;
  });
  return { s: s === undefined ? 'null' : s, b };
}

class WebContents extends EventEmitter {
  constructor(w, tur) { super(); this.w = w; this.tur = tur; }
  getType() { return this.tur; }
  send(ch, ...a) { if (!this.w.oldu) yaz(`P${this.w.id} {"ch":${JSON.stringify(ch)},"a":${paketle(a).s}}`); }
  setWindowOpenHandler(f) { this.ac = f; }
  async executeJavaScript(js) { return JSON.parse(await komut('js', { w: this.w.id, js })); }
}

let pencereSira = 0;
class BrowserWindow extends EventEmitter {
  constructor(o) {
    super();
    this.id = ++pencereSira; this.o = o; this.oldu = false;
    this.d = { focused: false, minimized: false, maximized: false, full: false, visible: false };
    this.webContents = new WebContents(this, 'window');
    pencereler.set(this.id, this);
    if (o.show !== false) this.once('ready-to-show', () => this.show());
  }
  k(c, x) { if (!this.oldu) sessiz(c, { ...x, w: this.id }); }
  loadFile(f) {
    const { webPreferences: p, ...o } = this.o;
    return komut('create', { w: this.id, o, preload: fs.readFileSync(p.preload, 'utf8'), file: path.relative(APP, f) });
  }
  isDestroyed() { return this.oldu; }
  isFocused() { return this.d.focused; } isMinimized() { return this.d.minimized; }
  isMaximized() { return this.d.maximized; } isFullScreen() { return this.d.full; } isVisible() { return this.d.visible; }
  show() { this.k('show'); } showInactive() { this.k('showInactive'); } focus() { this.k('focus'); }
  minimize() { this.k('minimize'); } restore() { this.k('restore'); }
  maximize() { this.k('maximize'); } unmaximize() { this.k('unmaximize'); }
  setFullScreen(on) { this.k('full', { on: on === true }); }
  setSize(x, y) { this.k('size', { x, y }); } setPosition(x, y) { this.k('pos', { x, y }); } setFocusable() {}
  close() { this.k('close'); } destroy() { this.k('close'); }
}

function durum(w, y) {
  const e = w.d; w.d = y;
  if (e.focused !== y.focused) w.emit(y.focused ? 'focus' : 'blur');
  if (e.full !== y.full) w.emit(y.full ? 'enter-full-screen' : 'leave-full-screen');
  if (e.maximized !== y.maximized && !y.minimized) w.emit(y.maximized ? 'maximize' : 'unmaximize');
}

async function sayfadan(w, m) {
  let r;
  try {
    const f = kapilar.get(m.ch);
    if (!f) throw new Error("No handler registered for '" + m.ch + "'");
    const { s, b } = paketle(await f({ sender: w.webContents }, ...(Array.isArray(m.a) ? m.a : [])));
    r = `"v":${s}${b ? ',"b":true' : ''}`;
  } catch (e) { r = `"err":${JSON.stringify(`Error invoking remote method '${m.ch}': ${e}`)}`; }
  if (!w.oldu) yaz(`P${w.id} {"r":${Number(m.r)},${r}}`);
}

const gomuluIcerik = new Map();
function olay(m) {
  if (m.e === 'notify-click' || m.e === 'notify-close') {
    const n = notlar.get(m.d); notlar.delete(m.d);
    if (n) n.emit(m.e === 'notify-click' ? 'click' : 'close');
    return;
  }
  const w = pencereler.get(m.w);
  if (!w) return;
  if (m.e === 'page') return void sayfadan(w, m.d);
  if (m.e === 'state') return durum(w, m.d);
  if (m.e === 'did-finish-load') { w.webContents.emit('did-finish-load'); w.emit('ready-to-show'); return; }
  if (m.e === 'did-fail-load') { console.error('[kabuk] sayfa yüklenemedi'); return; }
  const olayNesnesi = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  if (m.e === 'input') return void w.webContents.emit('before-input-event', olayNesnesi, m.d);
  if (m.e === 'attach-webview') {
    w.webContents.emit('will-attach-webview', olayNesnesi, {}, { src: m.d.src });
    if (olayNesnesi.defaultPrevented || !w.o.webPreferences.webviewTag) return;
    if (!gomuluIcerik.has(w.id)) { const c = new WebContents(w, 'webview'); gomuluIcerik.set(w.id, c); app.emit('web-contents-created', {}, c); }
    sessiz('kid', { w: w.id, k: m.d.k, src: m.d.src });
    return;
  }
  if (m.e === 'webview-open') { const c = gomuluIcerik.get(w.id); if (c && c.ac) c.ac({ url: String(m.d) }); return; }
  if (m.e === 'closed') {
    w.oldu = true; pencereler.delete(w.id); w.emit('closed');
    if (!pencereler.size) app.emit('window-all-closed');
  }
}

let arta = '';
boru.on('data', (s) => {
  const l = (arta + s).split('\n'); arta = l.pop();
  for (const x of l) {
    const m = JSON.parse(x);
    if ('r' in m) { const p = bekleyen.get(m.r); bekleyen.delete(m.r); if (p) { if (m.err) p[1](new Error(m.err)); else p[0](m.v); } }
    else try { olay(m); } catch (e) { hata(e); }
  }
});
boru.on('error', (e) => { if (!bitti) hata(e); });
boru.on('close', () => app.quit());

// Beklenmeyen hata programı kapatmaz (Electron'da da kapatmıyordu), kayda geçer.
function hata(e) {
  const s = `${new Date().toISOString()} ${e && e.stack ? e.stack : e}\n`;
  process.stderr.write(s);
  try { fs.appendFileSync(path.join(DATA, 'kabuk-hata.log'), s); } catch (x) { /* yoksay */ }
}
process.on('uncaughtException', hata);
process.on('unhandledRejection', hata);

const app = Object.assign(new EventEmitter(), {
  isPackaged: true,
  getPath: (n) => {
    if (n === 'userData') return DATA;
    if (n === 'downloads') return path.join(require('os').homedir(), 'Downloads');
    throw new Error('desteklenmeyen yol: ' + n);
  },
  getVersion: () => require(path.join(APP, 'package.json')).version,
  setAppUserModelId() {},
  async whenReady() {
    const oku = (ad) => fs.readFileSync(path.join(__dirname, ad), 'utf8');
    if (WINDOWS) return komut('init', { prelude: oku('prelude.js') });
    const adres = await require('./youtube-relay.js').baslat();
    return komut('init', { prelude: oku('webkit-prelude.js').replace('/*YOUTUBE*/', () => adres) + oku('prelude.js') });
  },
  quit() {
    if (bitti) return;
    bitti = true;
    try { app.emit('before-quit'); } catch (e) { hata(e); }
    boru.end(() => process.exit(0));
    setTimeout(() => process.exit(0), 500);
  },
});

class Notification extends EventEmitter {
  static isSupported() { return true; }
  constructor(o) { super(); this.o = o; }
  show() { const id = ++sira; notlar.set(id, this); sessiz('notify', { id, title: this.o.title, body: this.o.body }); }
}

const bosOturum = { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, webRequest: { onBeforeSendHeaders() {} } };
module.exports = {
  app, BrowserWindow, Notification,
  ipcMain: { handle: (ch, f) => { if (kapilar.has(ch)) throw new Error('ikinci kayıt: ' + ch); kapilar.set(ch, f); } },
  dialog: {
    async showOpenDialog(w, o) {
      const l = await komut('openDialog', { w: w ? w.id : 0, title: o.title || '', props: o.properties || ['openFile'], filters: o.filters || [] });
      return { canceled: !l.length, filePaths: l };
    },
  },
  shell: {
    openPath: (p) => komut('openPath', { path: p }), openExternal: (url) => komut('openExternal', { url }),
    showItemInFolder: (p) => sessiz('reveal', { path: p }), trashItem: (p) => komut('trash', { path: p }),
  },
  // İzinleri kabuk kendisi uygular. YouTube'un istediği Referer: Windows'ta Program.cs, diğerlerinde youtube-relay.js.
  session: { defaultSession: bosOturum, fromPartition: () => bosOturum },
  Menu: { setApplicationMenu() {} },
  net: { fetch: (...a) => fetch(...a) },
};
