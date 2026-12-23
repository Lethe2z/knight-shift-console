'use strict';
const { tr } = require('../shared/i18n');
// Atari penceresi (ana surec): tek ornek, ayri renderer. Modal DEGIL (parent verilmez); ana uygulamayi bloklamaz.
// Pencere: cerceve yok, seffaf, boyutlandirilamaz; sayfa atari.html (CSP sayfada), preload atari-preload.js.
// Gezinme ve yeni pencere engelli; yalniz atari.html yuklenebilir.
// BrowserWindow, path ve dizin disaridan verilir (test edilebilir). Electron'a dogrudan bagimlilik yok.

const WIDTH = 560;
const HEIGHT = 470;

function createAtariWindowManager(opts) {
  const o = opts || {};
  const BrowserWindow = o.BrowserWindow;
  const pathMod = o.path;
  const dir = o.dir;
  if (typeof BrowserWindow !== 'function') throw new TypeError(tr('BrowserWindow gerekli'));
  if (!pathMod || typeof pathMod.join !== 'function') throw new TypeError(tr('path gerekli'));
  if (!dir || typeof dir !== 'string') throw new TypeError(tr('Atari dizini gerekli'));
  const isDev = o.isDev === true;

  const pagePath = pathMod.join(dir, 'atari.html');
  const preloadPath = pathMod.join(__dirname, 'atari-preload.js');
  // Yalnizca bu dosyanin file:// adresi yuklenebilir (sorgu/kanca farki yok sayilir).
  const pageUrlPath = toFileUrlPath(pagePath);

  let win = null;

  // file:// adresinin yolu: '/C:/.../atari.html' (Windows) ya da '/.../atari.html'. Biçimi kıyas için normalize edilir.
  function toFileUrlPath(p) {
    const s = String(p).replace(/\\/g, '/');
    return (s.startsWith('/') ? '' : '/') + s;
  }
  function isPageUrl(url) {
    try {
      const u = new URL(String(url));
      return u.protocol === 'file:' && decodeURI(u.pathname).toLowerCase() === pageUrlPath.toLowerCase();
    } catch (e) {
      return false;
    }
  }
  function alive() {
    return !!win && !(typeof win.isDestroyed === 'function' && win.isDestroyed());
  }

  function create() {
    const w = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      hasShadow: false,
      skipTaskbar: false,
      show: false,
      title: 'Knight Shift',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: false,
        devTools: isDev,
      },
    });
    win = w;
    w.once('ready-to-show', () => {
      if (win === w && alive()) w.show();
    });
    w.on('closed', () => {
      if (win === w) win = null;
    });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const guard = (e, url) => {
      if (!isPageUrl(url)) e.preventDefault();
    };
    w.webContents.on('will-navigate', guard);
    w.webContents.on('will-redirect', guard);
    const loading = w.loadFile(pagePath);
    if (loading && typeof loading.catch === 'function') {
      // Sayfa yuklenemezse pencereyi temizle (yarim pencere kalmasin); hata ayrintisi disari verilmez.
      loading.catch(() => {
        if (win === w) win = null;
        if (typeof w.isDestroyed !== 'function' || !w.isDestroyed()) w.destroy();
      });
    }
    return w;
  }

  // Tek pencere: aciksa one getirir ve doner; degilse acar.
  function open() {
    if (alive()) {
      if (typeof win.isMinimized === 'function' && win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return { ok: true, reused: true };
    }
    create();
    return { ok: true, reused: false };
  }

  function close() {
    if (!alive()) {
      win = null;
      return { ok: true };
    }
    const w = win;
    win = null;
    w.close();
    return { ok: true };
  }

  function isOpen() {
    return alive();
  }

  // Gonderen (webContents) bu pencerenin icerigi mi? IPC kapilarinda kullanilir.
  function owns(webContents) {
    return alive() && !!webContents && webContents === win.webContents;
  }

  return { open, close, isOpen, owns };
}

module.exports = { createAtariWindowManager };
