'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const YT = require('../src/shared/yt-utils');

test('tek video (watch?v=)', () => {
  const r = YT.parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.deepEqual(r, { vid: 'dQw4w9WgXcQ', list: null, mix: false, kind: 'video' });
  assert.equal(YT.embedUrl(r), 'https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&enablejsapi=1');
});

test('yalnızca list (playlist) -> videoseries', () => {
  const id = 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI';
  const r = YT.parseYouTube('https://www.youtube.com/playlist?list=' + id);
  assert.equal(r.kind, 'playlist');
  assert.equal(r.vid, null);
  assert.equal(YT.embedUrl(r), `https://www.youtube.com/embed/videoseries?list=${id}&autoplay=1&rel=0&enablejsapi=1`);
});

test('v + list (video bir listenin içinde)', () => {
  const r = YT.parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI&index=3');
  assert.equal(r.kind, 'video-in-list');
  assert.equal(
    YT.embedUrl(r),
    'https://www.youtube.com/embed/dQw4w9WgXcQ?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI&autoplay=1&rel=0&enablejsapi=1'
  );
});

test('RD ile başlayan Mix listesi: mix bayrağı ve embed', () => {
  const r = YT.parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ');
  assert.equal(r.mix, true);
  assert.equal(r.kind, 'video-in-list');
  assert.match(YT.embedUrl(r), /\?list=RDdQw4w9WgXcQ&autoplay=1&rel=0&enablejsapi=1$/);
  const liste = YT.parseYouTube('https://www.youtube.com/playlist?list=RDdQw4w9WgXcQ');
  assert.equal(liste.mix, true);
  assert.equal(liste.kind, 'playlist');
});

test('music.youtube.com, youtu.be, youtube-nocookie.com, shorts', () => {
  assert.equal(YT.parseYouTube('https://music.youtube.com/watch?v=dQw4w9WgXcQ').vid, 'dQw4w9WgXcQ');
  assert.equal(YT.parseYouTube('https://youtu.be/dQw4w9WgXcQ').vid, 'dQw4w9WgXcQ');
  assert.equal(YT.parseYouTube('https://youtu.be/dQw4w9WgXcQ?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI').kind, 'video-in-list');
  assert.equal(YT.parseYouTube('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ').vid, 'dQw4w9WgXcQ');
  assert.equal(YT.parseYouTube('https://www.youtube.com/shorts/dQw4w9WgXcQ').vid, 'dQw4w9WgXcQ');
});

test('embed/videoseries yolu video kimliği sayılmaz', () => {
  assert.equal(YT.parseYouTube('https://www.youtube.com/embed/videoseries'), null);
  assert.equal(
    YT.parseYouTube('https://www.youtube.com/embed/videoseries?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI').kind,
    'playlist'
  );
});

test('geçersiz / kötü kimlikler reddedilir', () => {
  assert.equal(YT.parseYouTube('https://www.youtube.com/watch?v="><script>'), null);
  assert.equal(YT.parseYouTube('https://www.youtube.com/watch?v=' + 'a'.repeat(50)), null);
  assert.equal(YT.parseYouTube('https://www.youtube.com/watch?v=abc'), null); // çok kısa
  assert.equal(YT.parseYouTube('https://www.youtube.com/playlist?list=PL/abc/def/ghi'), null); // slash
  assert.equal(YT.parseYouTube('https://www.youtube.com/playlist?list=short'), null); // 10 karakterden kısa
  assert.equal(YT.parseYouTube('https://www.youtube.com/playlist?list=' + 'P'.repeat(65)), null);
  assert.equal(YT.parseYouTube('https://www.youtube.com/'), null);
  assert.equal(YT.parseYouTube('https://www.youtube.com/embed/%22%3Escript%3E'), null);
  assert.equal(YT.parseYouTube('https://example.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(YT.parseYouTube(''), null);
  assert.equal(YT.parseYouTube(null), null);
});

test('geçersiz list yok sayılır, geçerli v ile tek video kalır', () => {
  const r = YT.parseYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL/bad/slash/x');
  assert.deepEqual(r, { vid: 'dQw4w9WgXcQ', list: null, mix: false, kind: 'video' });
});

test('geçersiz v, geçerli list ile liste', () => {
  const r = YT.parseYouTube('https://www.youtube.com/watch?v="><x&list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI');
  assert.equal(r.kind, 'playlist');
  assert.equal(r.vid, null);
});

test('embedUrl kimlikleri doğrular ve kodlar', () => {
  assert.equal(YT.embedUrl({ vid: '"><script>', list: null }), null);
  assert.equal(YT.embedUrl({ vid: null, list: 'PL/../x' }), null);
  assert.equal(YT.embedUrl(null), null);
});

test('isYouTubeUrl: yalnızca YouTube hostları', () => {
  assert.equal(YT.isYouTubeUrl('https://www.youtube.com/watch?v=x'), true);
  assert.equal(YT.isYouTubeUrl('https://music.youtube.com/playlist?list=x'), true);
  assert.equal(YT.isYouTubeUrl('https://evil.example/youtube.com/watch'), false);
  assert.equal(YT.isYouTubeUrl('https://notyoutube.com/x'), false);
  assert.equal(YT.isYouTubeUrl('ftp://youtu.be/x'), false);
});

test('canonicalUrl ve oembedUrl: yalnızca kanonik biçim kabul edilir', () => {
  assert.equal(YT.canonicalUrl({ vid: 'dQw4w9WgXcQ', list: 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI' }),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(YT.canonicalUrl({ list: 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI' }),
    'https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI');
  assert.equal(
    YT.oembedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  );
  assert.equal(YT.oembedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&x=1'), null);
  assert.equal(YT.oembedUrl('https://evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(YT.oembedUrl('https://www.youtube.com/watch?v="><script>'), null);
});
