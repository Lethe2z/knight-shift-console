'use strict';
// Kayıtlı arayüz dili (userData/language.json). Ana süreç, metinli modüller yüklenmeden önce okur.
const path = require('path');
const I18n = require('../shared/i18n');
const JS = require('./json-store');

const fileIn = (dir) => path.join(dir, 'language.json');

function loadLanguage(dir) {
  const saved = JS.readJson(fileIn(dir), null);
  I18n.setLanguage(saved && saved.language);
  process.env.DC_LANG = I18n.get(); // sohbet sunucusu gibi alt süreçler aynı dili kullanır
}

function saveLanguage(dir, language) {
  if (!Object.hasOwn(I18n.LANGUAGES, language)) return false;
  JS.writeJsonAtomic(fileIn(dir), { language });
  return true;
}

module.exports = { loadLanguage, saveLanguage };
