'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const MD = require('../src/ui/music/music-defaults');
const YT = require('../src/shared/yt-utils');

const DOOM_LIST = 'RDJm932Sqwf5E';
const DEF_LIST = 'RDWWjDHX-s-vc';

test('doom teması: doom soundtrack linki', () => {
  assert.equal(MD.urlFor('doom'), 'https://www.youtube.com/watch?v=Jm932Sqwf5E&list=RDJm932Sqwf5E&start_radio=1');
  const r = YT.parseYouTube(MD.urlFor('doom'));
  assert.equal(r.vid, 'Jm932Sqwf5E');
  assert.equal(r.list, DOOM_LIST);
  assert.equal(r.mix, true);
  assert.equal(r.kind, 'video-in-list');
});

test('diğer tüm bilinen temalar: varsayılan karışım linki', () => {
  for (const id of ['gece', 'yilbasi', 'kizil', 'buz', 'orman', 'gunbatimi', 'cthulhu', 'steampunk', 'cyberpunk']) {
    assert.equal(MD.urlFor(id), 'https://www.youtube.com/watch?v=WWjDHX-s-vc&list=RDWWjDHX-s-vc&start_radio=1', id);
  }
  const r = YT.parseYouTube(MD.urlFor('gece'));
  assert.equal(r.vid, 'WWjDHX-s-vc');
  assert.equal(r.list, DEF_LIST);
  assert.equal(r.mix, true);
});

test('bilinmeyen / gelecekteki tema kimliği: varsayılan', () => {
  assert.equal(MD.urlFor('yeni-tema'), MD.DEFAULT_URL);
  assert.equal(MD.urlFor(''), MD.DEFAULT_URL);
  assert.equal(MD.urlFor(undefined), MD.DEFAULT_URL);
  assert.equal(MD.urlFor(null), MD.DEFAULT_URL);
  assert.equal(MD.urlFor('constructor'), MD.DEFAULT_URL);
  assert.equal(MD.urlFor('__proto__'), MD.DEFAULT_URL);
});

test('ultima teması: ultima soundtrack linki, varsayılan değil', () => {
  assert.equal(MD.urlFor('ultima'), 'https://www.youtube.com/watch?v=M8oJgt91M9g&list=RDM8oJgt91M9g&start_radio=1');
  const r = YT.parseYouTube(MD.urlFor('ultima'));
  assert.equal(r.vid, 'M8oJgt91M9g');
  assert.equal(r.list, 'RDM8oJgt91M9g');
  assert.equal(r.mix, true);
  assert.notEqual(MD.urlFor('ultima'), MD.DEFAULT_URL);
});

test('doom dışındaki hiçbir kimlik doom linkini almaz', () => {
  assert.notEqual(MD.urlFor('gece'), MD.DOOM_URL);
  assert.equal(MD.urlFor(MD.DOOM_ID), MD.DOOM_URL);
});

test('varsayılan ve doom linkleri yt-utils ile geçerli embed adresi üretir', () => {
  for (const url of [MD.DOOM_URL, MD.DEFAULT_URL]) {
    const src = YT.embedUrl(YT.parseYouTube(url));
    assert.match(src, /^https:\/\/www\.youtube\.com\/embed\/[A-Za-z0-9_-]+\?list=RD[A-Za-z0-9_-]+&autoplay=1&rel=0&enablejsapi=1$/);
  }
  assert.equal(
    YT.embedUrl(YT.parseYouTube(MD.DOOM_URL)),
    'https://www.youtube.com/embed/Jm932Sqwf5E?list=RDJm932Sqwf5E&autoplay=1&rel=0&enablejsapi=1'
  );
});

test('ses: varsayılan %15 ve sayı olmayan değer varsayılana düşer', () => {
  assert.equal(MD.DEFAULT_VOLUME, 0.15);
  assert.equal(MD.clampVolume(undefined), 0.15);
  assert.equal(MD.clampVolume(NaN), 0.15);
  assert.equal(MD.clampVolume('abc'), 0.15);
  assert.equal(MD.clampVolume(Infinity), 0.15);
});

test('ses: aralık dışı değerler [0,1] sınırına çekilir', () => {
  assert.equal(MD.clampVolume(-0.3), 0);
  assert.equal(MD.clampVolume(1.7), 1);
  assert.equal(MD.clampVolume(0.25), 0.25);
  assert.equal(MD.clampVolume('0.8'), 0.8);
});

test('YouTube setVolume seviyesi 0..100 tam sayıdır', () => {
  assert.equal(MD.ytVolumeLevel(MD.DEFAULT_VOLUME), 15);
  assert.equal(MD.ytVolumeLevel(0.333), 33);
  assert.equal(MD.ytVolumeLevel(2), 100);
  assert.equal(MD.ytVolumeLevel(-1), 0);
  assert.equal(MD.ytVolumeLevel(undefined), 15);
});

test('defaultVolumeFor: doom %5, diğer tüm temalar %15', () => {
  assert.equal(MD.defaultVolumeFor('doom'), 0.05);
  assert.equal(MD.defaultVolumeFor('gece'), 0.15);
  assert.equal(MD.defaultVolumeFor(undefined), 0.15);
  assert.equal(MD.DOOM_VOLUME, 0.05);
});

test('ytErrorText: gömmeye kapalı videolar için anlaşılır ileti; bilinmeyen kodda kod gösterilir', () => {
  for (const c of [101, 150, 152, 153]) assert.match(MD.ytErrorText(c), /izin vermiyor/);
  assert.match(MD.ytErrorText(100), /kaldırılmış/);
  assert.match(MD.ytErrorText(42), /hata 42/);
  assert.ok(!/https?:/.test(MD.ytErrorText(150)), 'başka bağlantı uydurulmaz');
});
