'use strict';
// Calistir: node --test test/chat-pstat-protocol.test.js
// Durum cercevesi (pstat): dogrulama, kanonik yuk, imza gidis-donus.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LIMITS,
  pstatPayload,
  validatePstat,
  validatePstatIn,
  validateNowPlaying,
  cleanPstatSess,
} = require('../src/main/chat/chat-protocol');
const { generateIdentity, fingerprint, sign, verify, pstatMessage } = require('../src/main/chat/chat-identity');

const TS = 1_700_000_000_000;
const SIG = 'abcDEF_-09';
const VID = 'dQw4w9WgXcQ';
const LIST = 'PLABCDEFGHIJKLMNOP';

function base(extra = {}) {
  return Object.assign({ t: 'pstat', to: 'Ali', ts: TS, sig: SIG }, extra);
}

test('validatePstat: gecerli cerceveler (sess, np, ikisi birden)', () => {
  const s = validatePstat(base({ sess: { cur: 3600, tot: 120 } }));
  assert.equal(s.ok, true);
  assert.deepEqual(s.sess, { cur: 3600, tot: 120 });
  assert.equal(s.np, null);

  const n = validatePstat(base({ np: { id: VID, name: '  Bir Parca  ', pos: 42 } }));
  assert.equal(n.ok, true);
  assert.deepEqual(n.np, { id: VID, name: 'Bir Parca', pos: 42 }, 'ad kirpilir');

  const l = validatePstat(base({ np: { list: LIST, name: 'Liste' } }));
  assert.equal(l.ok, true);
  assert.equal(l.np.list, LIST);

  const both = validatePstat(base({ sess: { cur: 0, tot: 0 }, np: { id: VID, name: 'x' } }));
  assert.equal(both.ok, true);
  assert.equal(both.to, 'Ali');
});

test('validatePstat: sess sinirlari ve bicimi', () => {
  const max = LIMITS.PSTAT_CUR_MAX;
  assert.equal(validatePstat(base({ sess: { cur: max, tot: LIMITS.PSTAT_TOT_MAX } })).ok, true);
  const bad = [
    { cur: max + 1, tot: 1 },
    { cur: -1, tot: 1 },
    { cur: 1.5, tot: 1 },
    { cur: '5', tot: 1 },
    { cur: 1, tot: LIMITS.PSTAT_TOT_MAX + 1 },
    { cur: 1 },
    { cur: 1, tot: 1, extra: 1 },
    null,
    [1, 2],
  ];
  for (const sess of bad) {
    assert.equal(validatePstat(base({ sess })).ok, false, JSON.stringify(sess));
  }
});

test('validatePstat: np kimligi (11 karakter video ya da liste), ad ve konum', () => {
  const bad = [
    { id: 'short', name: 'x' },
    { id: 'dQw4w9WgXc+', name: 'x' },          // base64url disi
    { id: VID + 'A', name: 'x' },              // 12 karakter
    { list: 'PLx', name: 'x' },                // kisa liste
    { list: 'PL/abcdefghijk', name: 'x' },     // gecersiz karakter
    { name: 'x' },                             // kimlik yok
    { id: VID, name: '' },
    { id: VID, name: '   ' },
    { id: VID, name: 'a\nb' },                 // kontrol karakteri
    { id: VID, name: 'a\u0007b' },
    { id: VID, name: 'a'.repeat(LIMITS.PSTAT_NAME_MAX + 1) },
    { id: VID, name: 'x', pos: LIMITS.PSTAT_POS_MAX + 1 },
    { id: VID, name: 'x', pos: -1 },
    { id: VID, name: 'x', pos: 1.5 },
    { id: VID, name: 'x', url: 'https://www.youtube.com/watch?v=x' }, // fazla alan
    { id: VID, name: 5 },
    null,
  ];
  for (const np of bad) {
    assert.equal(validatePstat(base({ np })).ok, false, JSON.stringify(np));
  }
  // Sinirda kabul: 100 karakterlik ad
  assert.equal(validatePstat(base({ np: { id: VID, name: 'a'.repeat(LIMITS.PSTAT_NAME_MAX) } })).ok, true);
});

test('validatePstat: yerel yol ve URL benzeri ad reddedilir; normal basliklar kabul', () => {
  const leaks = [
    'C:\\Users\\deniz\\muzik.mp3',
    'C:/Users/deniz/muzik.mp3',
    '\\\\sunucu\\paylasim\\a.mp3',
    '/home/ali/muzik.mp3',
    '/Users/ali/x.mp3',
    'file:///C:/x.mp3',
    'file:x',
    'http://example.com/a.mp3',
    'https://example.com/a',
    'HTTP://x',
    'bir https://x.y/z parcasi',
    'www.example.com',
    'yol ~/muzik/x',
    'ses dosyasi ://x',
  ];
  for (const name of leaks) {
    const r = validatePstat(base({ np: { id: VID, name } }));
    assert.equal(r.ok, false, name);
  }
  for (const name of ['AC/DC - Thunderstruck', 'Muzik: parca 1', 'Sarki (2024) - Ozel', 'a/b']) {
    assert.equal(validatePstat(base({ np: { id: VID, name } })).ok, true, name);
  }
});

test('validatePstat: fazla alan, eksik alan ve toplam cerceve siniri', () => {
  assert.equal(validatePstat(base({ sess: { cur: 1, tot: 1 }, from: 'Ali' })).ok, false, 'from fazla');
  assert.equal(validatePstat(base({ sess: { cur: 1, tot: 1 }, fp: 'x' })).ok, false, 'fp fazla');
  assert.equal(validatePstat(base({ sess: { cur: 1, tot: 1 }, pub: 'x' })).ok, false, 'pub fazla');
  assert.equal(validatePstat(base()).ok, false, 'sess ve np yok');
  assert.equal(validatePstat(base({ sess: { cur: 1, tot: 1 }, to: 'Ayse!' })).ok, false, 'gecersiz ad');
  assert.equal(validatePstat(base({ sess: { cur: 1, tot: 1 }, ts: 0 })).ok, false, 'ts');
  assert.equal(validatePstat(base({ sess: { cur: 1, tot: 1 }, sig: 'a b' })).ok, false, 'sig');
  assert.equal(validatePstat(null).ok, false);
  assert.equal(validatePstat([]).ok, false);
  // Istemci oturum anahtarini (k) ekler; bu alan izinlidir.
  assert.equal(validatePstat(base({ sess: { cur: 1, tot: 1 }, k: 'anahtar-anahtar-1' })).ok, true);
  // Toplam cerceve MAX_FRAME'i asarsa reddedilir
  const big = validatePstat(base({ sess: { cur: 1, tot: 1 }, k: 'x'.repeat(LIMITS.MAX_FRAME) }));
  assert.equal(big.ok, false);
});

test('validatePstatIn: sunucunun ilettigi cerceve (from/fp/pub) ve kimlik bicimi', () => {
  const id = generateIdentity();
  const fp = fingerprint(id.publicKey);
  const good = { t: 'pstat', from: 'Ali', fp, pub: id.publicKey, ts: TS, sig: SIG, sess: { cur: 5, tot: 6 } };
  const ok = validatePstatIn(good);
  assert.equal(ok.ok, true);
  assert.equal(ok.from, 'Ali');
  assert.equal(ok.fp, fp);
  assert.deepEqual(ok.sess, { cur: 5, tot: 6 });
  assert.equal(validatePstatIn({ ...good, to: 'Ayse' }).ok, false, 'to alani gelen cerceveye ait degil');
  assert.equal(validatePstatIn({ ...good, fp: '0123' }).ok, false, 'fp bozuk');
  assert.equal(validatePstatIn({ ...good, pub: 'kisa' }).ok, false, 'pub bozuk');
  assert.equal(validatePstatIn({ ...good, from: 'x y' }).ok, false, 'ad gecersiz');
  assert.equal(validatePstatIn({ ...good, np: { id: VID, name: 'C:\\a\\b.mp3' } }).ok, false, 'yol sizintisi');
});

test('validateNowPlaying: yalniz np icerigi; yol ve URL reddedilir', () => {
  assert.equal(validateNowPlaying({ id: VID, name: 'Parca', pos: 7 }).ok, true);
  assert.equal(validateNowPlaying({ id: VID, name: 'C:\\x.mp3' }).ok, false);
  assert.equal(validateNowPlaying({ name: 'Parca' }).ok, false);
});

test('cleanPstatSess: fazla alan ve sinir', () => {
  assert.equal(cleanPstatSess({ cur: 0, tot: 0 }).ok, true);
  assert.equal(cleanPstatSess({ cur: 0 }).ok, false);
  assert.equal(cleanPstatSess({ cur: 0, tot: 0, x: 1 }).ok, false);
});

test('pstatPayload: kanonik ve sabit anahtar sirasi (girdi sirasindan bagimsiz)', () => {
  const a = pstatPayload({ tot: 2, cur: 1 }, { pos: 3, name: 'Ad', id: VID });
  const b = pstatPayload({ cur: 1, tot: 2 }, { id: VID, name: 'Ad', pos: 3 });
  assert.equal(a, b);
  assert.equal(a, '{"sess":{"cur":1,"tot":2},"np":{"id":"dQw4w9WgXcQ","list":null,"name":"Ad","pos":3}}');
  // Eksik alanlar null; sess/np yoksa null
  assert.equal(pstatPayload(null, { name: 'x', list: LIST }), '{"sess":null,"np":{"id":null,"list":"PLABCDEFGHIJKLMNOP","name":"x","pos":null}}');
  assert.equal(pstatPayload({ cur: 0, tot: 0 }, null), '{"sess":{"cur":0,"tot":0},"np":null}');
  // Ayni icerik farkli bicimde gelirse ayni metin (imza tutarliligi)
  assert.notEqual(pstatPayload({ cur: 1, tot: 2 }, null), pstatPayload({ cur: 2, tot: 1 }, null));
});

test('pstat imzasi: gonderen imzalar, alici kanonik yukten dogrular; degisince tutmaz', () => {
  const A = generateIdentity();
  const B = generateIdentity();
  const fpA = fingerprint(A.publicKey);
  const fpB = fingerprint(B.publicKey);
  const sess = { cur: 100, tot: 200 };
  const np = { id: VID, name: 'Parca', pos: 9 };
  const canon = pstatPayload(sess, np);
  const sig = sign(A.privateJwk, pstatMessage(fpA, fpB, TS, canon));
  assert.equal(verify(A.publicKey, pstatMessage(fpA, fpB, TS, pstatPayload(sess, np)), sig), true);
  // Farkli alici, farkli zaman, farkli icerik: dogrulanmaz
  assert.equal(verify(A.publicKey, pstatMessage(fpA, fpA, TS, canon), sig), false, 'hedef fp');
  assert.equal(verify(A.publicKey, pstatMessage(fpA, fpB, TS + 1, canon), sig), false, 'ts');
  assert.equal(verify(A.publicKey, pstatMessage(fpA, fpB, TS, pstatPayload({ cur: 101, tot: 200 }, np)), sig), false, 'sess');
  assert.equal(verify(A.publicKey, pstatMessage(fpA, fpB, TS, pstatPayload(sess, { ...np, pos: 10 })), sig), false, 'pos');
  assert.equal(verify(B.publicKey, pstatMessage(fpA, fpB, TS, canon), sig), false, 'yanlis anahtar');
});
