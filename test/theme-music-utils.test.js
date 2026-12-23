'use strict';
// Çalıştır: node --test test/theme-music-utils.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const TM = require('../src/ui/music/theme-music-utils');
const MD = require('../src/ui/music/music-defaults');
const YT = require('../src/shared/yt-utils');

const LINK = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const parse = (raw) => YT.parseYouTube(raw);

test('THEME_LINKS: her tema için geçerli, birbirinden farklı YouTube videosu; harita dondurulmuş', () => {
  assert.ok(Object.isFrozen(MD.THEME_LINKS));
  const vids = Object.entries(MD.THEME_LINKS).map(([id, v]) => {
    const ref = TM.validThemeRef(v, parse);
    assert.ok(ref && ref.vid, id);
    assert.equal(ref.mix, false, id);
    return ref.vid;
  });
  assert.equal(vids.length, 27);
  assert.equal(new Set(vids).size, vids.length);
  assert.equal(MD.THEME_LINKS.gece, 'https://www.youtube.com/watch?v=CtfjYTpSnr8');
});

test('themeOwnUrl: kayıtlı değer, boş, eksik, metin olmayan ve türetilmiş anahtarlar', () => {
  const links = { a: ' ' + LINK + ' ', b: '', c: 5, __proto__: null };
  assert.equal(TM.themeOwnUrl('a', links), LINK);
  assert.equal(TM.themeOwnUrl('b', links), '');
  assert.equal(TM.themeOwnUrl('c', links), '');
  assert.equal(TM.themeOwnUrl('yok', links), '');
  assert.equal(TM.themeOwnUrl('constructor', {}), '');
  assert.equal(TM.themeOwnUrl('__proto__', {}), '');
  assert.equal(TM.themeOwnUrl(undefined, links), '');
  assert.equal(TM.themeOwnUrl('a', null), '');
});

test('validThemeRef: yalnız https + geçerli YouTube', () => {
  assert.equal(TM.validThemeRef(LINK, parse).vid, 'dQw4w9WgXcQ');
  assert.equal(TM.validThemeRef('http://www.youtube.com/watch?v=dQw4w9WgXcQ', parse), null);
  assert.equal(TM.validThemeRef('https://example.com/a.mp3', parse), null);
  assert.equal(TM.validThemeRef('https://www.youtube.com/watch?v=', parse), null);
  assert.equal(TM.validThemeRef('', parse), null);
  assert.equal(TM.validThemeRef(null, parse), null);
  assert.equal(TM.validThemeRef(LINK, undefined), null);
});

test('themeOwnRef: bağlantı yoksa null, varsa ref', () => {
  assert.equal(TM.themeOwnRef('gece', { gece: '' }, parse), null);
  assert.equal(TM.themeOwnRef('gece', { gece: LINK }, parse).vid, 'dQw4w9WgXcQ');
  assert.equal(TM.themeOwnRef('gece', { gece: 'javascript:alert(1)' }, parse), null);
});

test('autoPlayAction: açık + bağlantı varsa play; kapalıysa ya da bağlantı yoksa none', () => {
  const links = { gece: LINK, kizil: '' };
  assert.equal(TM.autoPlayAction(true, 'gece', links, parse), 'play');
  assert.equal(TM.autoPlayAction(false, 'gece', links, parse), 'none');
  assert.equal(TM.autoPlayAction('evet', 'gece', links, parse), 'none');
  assert.equal(TM.autoPlayAction(true, 'kizil', links, parse), 'none');
  assert.equal(TM.autoPlayAction(true, 'yeni', links, parse), 'none');
  assert.equal(TM.autoPlayAction(true, 'kizil', MD.THEME_LINKS, parse), 'play');
});

test('loadAutoPref: varsayılan AÇIK; yalnız açıkça false kapalı', () => {
  assert.equal(TM.loadAutoPref(undefined), true);
  assert.equal(TM.loadAutoPref(null), true);
  assert.equal(TM.loadAutoPref(true), true);
  assert.equal(TM.loadAutoPref(false), false);
});
