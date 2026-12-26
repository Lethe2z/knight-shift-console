'use strict';
// Kabuğun başlattığı Node girişi: require('electron') çağrılarını electron-shim.js'e yöneltir, sonra main.js'i açar.
const Module = require('node:module');
const { execFileSync } = require('node:child_process');
const APP = process.env.DC_KABUK_APP;

// Mac ve Linux'ta simgeden açılan program kısa bir PATH alır; claude, codex gibi araçlar bulunsun diye kullanıcının kabuğuna sorulur.
if (process.platform !== 'win32') {
  try {
    const kabuk = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
    const yanit = execFileSync(kabuk, ['-ilc', 'printf "\\nDC_PATH=%s\\n" "$PATH"'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    const satir = /^DC_PATH=(.+)$/m.exec(yanit);
    if (satir) process.env.PATH = satir[1];
  } catch (e) { /* mevcut PATH ile sürer */ }
}

const yerine = require('./electron-shim.js');
const asil = Module._load;
Module._load = function (ad, ...x) { return ad === 'electron' ? yerine : asil.call(this, ad, ...x); };
require(APP);
