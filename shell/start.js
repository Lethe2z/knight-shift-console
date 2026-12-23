'use strict';
// Kabuğun başlattığı Node girişi: require('electron') çağrılarını electron-shim.js'e yöneltir, sonra main.js'i açar.
const Module = require('node:module');
const path = require('node:path');
const APP = process.env.DC_KABUK_APP;
const yerine = require('./electron-shim.js');
const asil = Module._load;
Module._load = function (ad, ...x) { return ad === 'electron' ? yerine : asil.call(this, ad, ...x); };
require(APP);
