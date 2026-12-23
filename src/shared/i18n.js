'use strict';
// Arayüz dili. Kaynak metinler Türkçedir ve anahtar olarak kullanılır; İngilizceleri i18n-en.js'tedir.
// tr('Kapat') ya da tr`Hedef: ${ad}` (anahtarı 'Hedef: {0}'). Çevirisi olmayan metin olduğu gibi kalır.
(function (g) {
  const isNode = typeof module !== 'undefined' && !!module.exports;
  const EN = isNode ? require('./i18n-en.js') : g.DCEnglish;
  const LANGUAGES = { en: 'English', tr: 'Türkçe' };
  const DEFAULT = 'en';
  const STORE_KEY = 'dc.language';
  const ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'alt'];
  let language = 'tr';

  function tr(text, ...values) {
    const key = Array.isArray(text) ? text.reduce((s, part, i) => s + '{' + (i - 1) + '}' + part) : text;
    const out = language === 'en' && Object.hasOwn(EN, key) ? EN[key] : key;
    return values.length ? out.replace(/\{(\d+)\}/g, (m, i) => (i < values.length ? values[i] : m)) : out;
  }

  function setLanguage(code) { language = Object.hasOwn(LANGUAGES, code) ? code : DEFAULT; }
  const locale = () => (language === 'en' ? 'en-GB' : 'tr-TR');

  // index.html ve atari.html içindeki sabit yazılar: boşluklar korunur.
  function translatePage(doc) {
    const walker = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.data.trim();
      if (text && Object.hasOwn(EN, text)) node.data = node.data.replace(text, () => tr(text));
    }
    for (const name of ATTRIBUTES) {
      for (const el of doc.querySelectorAll('[' + name + ']')) el.setAttribute(name, tr(el.getAttribute(name)));
    }
    doc.documentElement.lang = language;
  }

  const api = { LANGUAGES, DEFAULT, STORE_KEY, tr, setLanguage, locale, get: () => language, translatePage };
  g.tr = tr;
  g.DCI18n = api;
  if (isNode) {
    module.exports = api;
    if (process.env.DC_LANG) setLanguage(process.env.DC_LANG);
  } else {
    setLanguage(g.localStorage.getItem(STORE_KEY));
    if (language !== 'tr') translatePage(g.document);
  }
})(typeof window !== 'undefined' ? window : globalThis);
