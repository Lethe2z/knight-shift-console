'use strict';
// Sohbet kimligi: Ed25519 anahtar ciftleri, parmak izi ve imza yardimcilari (saf, ag/IO yok).
// Sunucu (chat-server.js) bu modulu kullanir.
// Ozel anahtar bu modulde disari yalniz generateIdentity() donusunde cikar; loglanmaz.

const { tr } = require('../../shared/i18n');
const crypto = require('crypto');
const { isPublicKey, isSignature } = require('./chat-protocol');

// Yeni kimlik: ham 32 bayt ortak anahtar (base64url) + ozel anahtar (JWK).
function generateIdentity() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });
  return {
    publicKey: pubJwk.x,
    privateJwk: { kty: 'OKP', crv: 'Ed25519', d: privJwk.d, x: privJwk.x },
  };
}

// Parmak izi: sha256(ham ortak anahtar) ilk 8 bayt -> 16 hex karakter.
function fingerprint(pubB64) {
  if (!isPublicKey(pubB64)) throw new TypeError(tr('Gecersiz ortak anahtar'));
  return crypto
    .createHash('sha256')
    .update(Buffer.from(pubB64, 'base64url'))
    .digest()
    .subarray(0, 8)
    .toString('hex');
}

// Gosterim bicimi: 'xxxx-xxxx-xxxx-xxxx'.
function fpDisplay(fp) {
  if (typeof fp !== 'string' || !/^[0-9a-f]{16}$/.test(fp)) throw new TypeError(tr('Gecersiz parmak izi'));
  return fp.match(/.{4}/g).join('-');
}

// Ozel JWK ile mesaj imzalar; imza base64url.
function sign(privateJwk, message) {
  if (
    !privateJwk ||
    privateJwk.kty !== 'OKP' ||
    privateJwk.crv !== 'Ed25519' ||
    typeof privateJwk.d !== 'string' ||
    typeof privateJwk.x !== 'string' ||
    typeof message !== 'string'
  ) {
    throw new TypeError(tr('Gecersiz imzalama girdisi'));
  }
  const key = crypto.createPrivateKey({
    key: { kty: 'OKP', crv: 'Ed25519', d: privateJwk.d, x: privateJwk.x },
    format: 'jwk',
  });
  return crypto.sign(null, Buffer.from(message, 'utf8'), key).toString('base64url');
}

// Imzayi dogrular. Bozuk girdide asla throw etmez; her hata 'false' doner.
function verify(pubB64, message, sigB64) {
  try {
    if (!isPublicKey(pubB64) || !isSignature(sigB64) || typeof message !== 'string') return false;
    const sig = Buffer.from(sigB64, 'base64url');
    if (sig.length !== 64) return false;
    const key = crypto.createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: pubB64 },
      format: 'jwk',
    });
    return crypto.verify(null, Buffer.from(message, 'utf8'), key, sig) === true;
  } catch {
    return false;
  }
}

// Sabit mesaj bicimleri (alan ayiricisi '|'). Ad ve parmak izleri '|' iceremez.
function authMessage(nonce, name) {
  return `dc-auth-v1|${nonce}|${name}`;
}

function freqMessage(fromFp, toFp, ts) {
  return `dc-freq-v1|${fromFp}|${toFp}|${ts}`;
}

function frespMessage(fromFp, toFp, ts, ok) {
  return `dc-fresp-v1|${fromFp}|${toFp}|${ts}|${ok ? 1 : 0}`;
}

// Vitrin: istek ve cevap imzalari. Cevap, kanonik ozetin sha256'si uzerinden imzalanir (ozet yoksa 'none').
function vreqMessage(fromFp, toFp, ts) {
  return `dc-vreq-v1|${fromFp}|${toFp}|${ts}`;
}

function digestOf(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

function vresMessage(fromFp, toFp, ts, digest) {
  return `dc-vres-v1|${fromFp}|${toFp}|${ts}|${digest}`;
}

// Durum cercevesi (pstat): payloadJson = kanonik {sess,np} metni (chat-protocol.pstatPayload).
// Ozet kullanilir; boylece imza yuku uzunlugundan bagimsiz sabit boyda girdi alir.
function pstatMessage(fromFp, toFp, ts, payloadJson) {
  return `dc-chat-pstat|${fromFp}|${toFp}|${ts}|${digestOf(payloadJson)}`;
}

// Radyo komutu: oda sahibinin imzasi (acik: video, konum onda biri saniye, calma, sira no).
function radioMessage(fp, ts, r) {
  const on = r && r.on ? 1 : 0;
  const vid = on ? r.vid : '-';
  const pos = on ? Math.round(r.pos * 10) : 0;
  const playing = on && r.playing ? 1 : 0;
  return `dc-radio-v1|${fp}|${ts}|${on}|${vid}|${pos}|${playing}|${r.seq}`;
}

module.exports = {
  vreqMessage,
  vresMessage,
  digestOf,
  pstatMessage,
  radioMessage,
  generateIdentity,
  fingerprint,
  fpDisplay,
  sign,
  verify,
  authMessage,
  freqMessage,
  frespMessage,
};
