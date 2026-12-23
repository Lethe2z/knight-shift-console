'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/shared/radio-utils');
const { radioMessage } = require('../src/main/chat/chat-identity');

const VID = 'dQw4w9WgXcQ';

test('radyo komutu dogrulama: kati video kimligi, konum araligi, tur denetimi', () => {
  assert.deepEqual(R.validateRadio({ on: false, seq: 3 }), { ok: true, radio: { on: false, seq: 3 } });
  const ok = R.validateRadio({ on: true, vid: VID, pos: 61.26, playing: true, seq: 1 });
  assert.deepEqual(ok.radio, { on: true, vid: VID, pos: 61.3, playing: true, seq: 1 });
  const bads = [
    { on: true, vid: 'kisa', pos: 1, playing: true, seq: 1 },
    { on: true, vid: VID + 'x', pos: 1, playing: true, seq: 1 },
    { on: true, vid: '<script>aa', pos: 1, playing: true, seq: 1 },
    { on: true, vid: 'https://x.y/', pos: 1, playing: true, seq: 1 },
    { on: true, vid: VID, pos: -1, playing: true, seq: 1 },
    { on: true, vid: VID, pos: 99999, playing: true, seq: 1 },
    { on: true, vid: VID, pos: NaN, playing: true, seq: 1 },
    { on: true, vid: VID, pos: 1, playing: 'evet', seq: 1 },
    { on: true, vid: VID, pos: 1, playing: true, seq: -1 },
    { on: 'true', vid: VID, pos: 1, playing: true, seq: 1 },
    null, [], 'x',
  ];
  for (const b of bads) assert.equal(R.validateRadio(b).ok, false, JSON.stringify(b));
  assert.equal(R.isVideoId('A'.repeat(11)), true);
  assert.equal(R.isVideoId('A'.repeat(10)), false);
});

test('dinleyici plani: yukle, sar, oynat, duraklat, durdur, kaymayi tolere et', () => {
  const radio = { on: true, vid: VID, pos: 100, playing: true };
  // 20 sn sonra alindiginda beklenen konum 120
  assert.equal(R.expectedPos(radio, 0, 20000), 120);
  assert.equal(R.expectedPos({ ...radio, playing: false }, 0, 20000), 100);
  assert.deepEqual(R.planSync(null, radio, 0, 20000), { action: 'load', vid: VID, start: 120 });
  assert.deepEqual(R.planSync({ vid: 'baskaVideo1', pos: 5, playing: true }, radio, 0, 0), { action: 'load', vid: VID, start: 100 });
  assert.deepEqual(R.planSync({ vid: VID, pos: 100, playing: true }, radio, 0, 1000), { action: 'none' });
  assert.deepEqual(R.planSync({ vid: VID, pos: 101, playing: true }, radio, 0, 1000), { action: 'none' }); // kucuk kayma
  assert.deepEqual(R.planSync({ vid: VID, pos: 130, playing: true }, radio, 0, 1000), { action: 'seek', pos: 101 });
  assert.deepEqual(R.planSync({ vid: VID, pos: 100, playing: false }, radio, 0, 0), { action: 'play' });
  assert.deepEqual(R.planSync({ vid: VID, pos: 100, playing: true }, { ...radio, playing: false }, 0, 0), { action: 'pause' });
  assert.deepEqual(R.planSync({ vid: VID, pos: null, playing: true }, radio, 0, 0), { action: 'none' });
  assert.deepEqual(R.planSync({ vid: VID, pos: 1, playing: true }, { on: false }, 0, 0), { action: 'stop' });
  assert.deepEqual(R.planSync({ vid: VID }, null, 0, 0), { action: 'stop' });
});

test('sarki degisince/atlayinca/bitince dinleyici yeni sarkiya gecer (yayinci karari + dinleyici plani)', () => {
  const last = { on: true, vid: VID, playing: true, pos: 50, at: 0 };
  assert.equal(R.shouldPublish(last, { vid: VID, pos: 52, playing: true }, 2000), false);      // normal akis
  assert.equal(R.shouldPublish(last, { vid: 'sonrakiSark', pos: 0, playing: true }, 2000), true); // sarki degisti
  assert.equal(R.shouldPublish(last, { vid: VID, pos: 52, playing: false }, 2000), true);       // duraklatma
  assert.equal(R.shouldPublish(last, { vid: VID, pos: 200, playing: true }, 2000), true);       // ileri sarma
  assert.equal(R.shouldPublish(last, { vid: VID, pos: 60, playing: true }, 10000), true);       // nabiz
  assert.equal(R.shouldPublish(null, { vid: VID, pos: 0, playing: true }, 0), true);
  assert.equal(R.shouldPublish({ ...last, on: false }, { vid: VID, pos: 0, playing: true }, 0), true);
  assert.equal(R.shouldPublish(last, { vid: 'kotu', pos: 0, playing: true }, 0), false);       // gecersiz kimlik yayinlanmaz
  // Liste ilerleyisi: yeni komut gelince dinleyici load eder
  const next = { on: true, vid: 'sonrakiSark', pos: 0, playing: true };
  assert.equal(R.planSync({ vid: VID, pos: 240, playing: true }, next, 0, 0).action, 'load');
});

test('onbellek yaslandirma, infoDelivery ayristirma, imza metni', () => {
  const r = { on: true, vid: VID, pos: 10, playing: true, seq: 2 };
  assert.equal(R.ageRadio(r, 5000).pos, 15);
  assert.equal(R.ageRadio({ ...r, playing: false }, 5000).pos, 10);
  assert.deepEqual(R.ageRadio({ on: false, seq: 1 }, 5), { on: false, seq: 1 });
  assert.deepEqual(R.readInfoDelivery({ currentTime: 12.5, playerState: 1, videoData: { video_id: VID, title: '<b>x</b>' } }), { pos: 12.5, state: 1, vid: VID });
  assert.equal(R.readInfoDelivery({ currentTime: 'x', videoData: { video_id: '../..' } }), null);
  assert.equal(R.readInfoDelivery(null), null);
  assert.match(radioMessage('a'.repeat(16), 5, r), /^dc-radio-v1\|a{16}\|5\|1\|dQw4w9WgXcQ\|100\|1\|2$/);
  assert.equal(radioMessage('a'.repeat(16), 5, { on: false, seq: 3 }), 'dc-radio-v1|' + 'a'.repeat(16) + '|5|0|-|0|0|3');
  assert.equal(R.LIMITS.DEFAULT_VOLUME, 0.5);
});
