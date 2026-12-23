'use strict';
// Çalıştır: node --test test/tema-inceleme.test.js  (worktree kökünden)
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../araclar/tema-inceleme/mantik');

const IDLER = ['miami', 'ortadunya', 'ghetto', 'ultima'];

test('temaSecimi: argüman yoksa tüm bilinen temalar, sırası korunur', () => {
  const r = M.temaSecimi([], IDLER);
  assert.deepEqual(r.ids, IDLER);
  assert.deepEqual(r.atlanan, []);
});

test('temaSecimi: yalnız verilen geçerli kimlikler; bilinmeyen atlanır; tekrar yok', () => {
  const r = M.temaSecimi(['ghetto', 'yok', 'miami', 'ghetto', '  '], IDLER);
  assert.deepEqual(r.ids, ['ghetto', 'miami']);
  assert.deepEqual(r.atlanan, ['yok']);
});

test('temaSecimi: hiçbiri geçerli değilse ids boş (çağıran çıkış kodu 3 verir)', () => {
  const r = M.temaSecimi(['yok1', 'yok2'], IDLER);
  assert.deepEqual(r.ids, []);
  assert.deepEqual(r.atlanan, ['yok1', 'yok2']);
});

test('muzikDogrula: boş kabul edilir (tema müziği yok)', () => {
  assert.deepEqual(M.muzikDogrula(''), { ok: true, deger: '' });
  assert.deepEqual(M.muzikDogrula('   '), { ok: true, deger: '' });
  assert.deepEqual(M.muzikDogrula(null), { ok: true, deger: '' });
});

test('muzikDogrula: yalnız https; http ve diğer şemalar reddedilir', () => {
  assert.equal(M.muzikDogrula('http://example.com/a.mp3').ok, false);
  assert.equal(M.muzikDogrula('javascript:alert(1)').ok, false);
  assert.equal(M.muzikDogrula('file:///C:/a.mp3').ok, false);
  assert.equal(M.muzikDogrula('ftp://example.com/a.mp3').ok, false);
});

test('muzikDogrula: geçersiz adres ve kullanıcı bilgisi reddedilir', () => {
  assert.equal(M.muzikDogrula('https://').ok, false);
  assert.equal(M.muzikDogrula('merhaba dünya').ok, false);
  assert.equal(M.muzikDogrula('https://kullanici:parola@example.com/a.mp3').ok, false);
});

test('muzikDogrula: https düz ses adresi kabul edilir, boşluklar atılır', () => {
  const r = M.muzikDogrula('  https://example.com/tema-test.mp3  ');
  assert.deepEqual(r, { ok: true, deger: 'https://example.com/tema-test.mp3' });
});

test('muzikDogrula: YouTube adresi yt-utils ayrıştırmasından geçer', () => {
  assert.equal(M.muzikDogrula('https://www.youtube.com/watch?v=testvid_123').ok, true);
  assert.equal(M.muzikDogrula('https://youtu.be/testvid_123').ok, true);
  // Video ya da liste kimliği olmayan YouTube sayfası: ayrıştırılamaz, kaydedilmez.
  assert.equal(M.muzikDogrula('https://www.youtube.com/').ok, false);
  assert.equal(M.muzikDogrula('https://www.youtube.com/watch?v=kisa').ok, false);
});

test('muzikHost: https ana makinesi küçük harfle; diğerleri null', () => {
  assert.equal(M.muzikHost('https://Example.COM/a.mp3'), 'example.com');
  assert.equal(M.muzikHost('http://example.com/a.mp3'), null);
  assert.equal(M.muzikHost('düz metin'), null);
});

test('notDogrula: kırpar ve en çok NOT_MAX karakter tutar', () => {
  assert.equal(M.notDogrula('  not  '), 'not');
  assert.equal(M.notDogrula(null), '');
  assert.equal(M.notDogrula('a'.repeat(M.NOT_MAX + 10)).length, M.NOT_MAX);
});

test('cevapOku: bozuk, yanlış sürümlü ya da eksik dosya boş sayılır', () => {
  for (const metin of ['', '{bozuk', '[]', '{"v":2,"temalar":{}}', '{"v":1}', 'null']) {
    const o = M.cevapOku(metin);
    assert.equal(o.v, 1);
    assert.deepEqual(o.temalar, {});
    assert.equal(o.uygulandi, false);
  }
});

test('cevapOku: geçerli dosyayı korur; alan tipleri onarılır', () => {
  const o = M.cevapOku(JSON.stringify({
    v: 1, zaman: '2026-12-22T10:00:00.000Z', uygulandi: true,
    temalar: {
      miami: { muzikUrl: 'https://example.com/a.mp3', not: 'merhaba' },
      ghetto: { muzikUrl: 5, not: null },
      bozuk: 'yazı',
    },
  }));
  assert.equal(o.uygulandi, true);
  assert.equal(o.zaman, '2026-12-22T10:00:00.000Z');
  assert.deepEqual(o.temalar.miami, { muzikUrl: 'https://example.com/a.mp3', not: 'merhaba' });
  assert.deepEqual(o.temalar.ghetto, { muzikUrl: '', not: '' });
  assert.equal('bozuk' in o.temalar, false);
});

test('cevapDosyasi: şema v:1, uygulandi bool, ISO zaman; verilmeyen temalar korunur', () => {
  const onceki = M.cevapOku(JSON.stringify({
    v: 1, temalar: { ultima: { muzikUrl: '', not: 'eski not' } },
  }));
  const cevaplar = Object.assign({}, onceki.temalar, { miami: { muzikUrl: '', not: 'yeni' } });
  const d = M.cevapDosyasi(cevaplar, false, '2026-12-22T10:00:00.000Z');
  assert.deepEqual(Object.keys(d).sort(), ['temalar', 'uygulandi', 'v', 'zaman']);
  assert.equal(d.v, 1);
  assert.equal(d.uygulandi, false);
  assert.equal(d.zaman, '2026-12-22T10:00:00.000Z');
  assert.equal(d.temalar.ultima.not, 'eski not');
  assert.equal(d.temalar.miami.not, 'yeni');
  // Metne çevrilince BOM yoktur ve yeniden okunabilir.
  const metin = JSON.stringify(d);
  assert.equal(metin.charCodeAt(0), 0x7b);
  assert.deepEqual(M.cevapOku(metin).temalar, d.temalar);
});

test('kapatilacakEkranlar: sohbet ve ayarlar yalnız kendi ekranlarında açık kalır', () => {
  assert.deepEqual(M.kapatilacakEkranlar('sohbet', 'konsol'), ['sohbet']);
  assert.deepEqual(M.kapatilacakEkranlar('ayarlar', 'sohbet'), ['ayarlar']);
  assert.deepEqual(M.kapatilacakEkranlar('konsol', 'sohbet'), []);
  assert.deepEqual(M.kapatilacakEkranlar('sohbet', 'sohbet'), []);
  assert.deepEqual(M.kapatilacakEkranlar('muzik', 'vitrin'), []);
});

test('EKRANLAR: sıra ve kimlikler beklenen; sinirla kıstırır', () => {
  assert.deepEqual(M.EKRANLAR.map((e) => e.id),
    ['konsol', 'muzik', 'tarayici', 'vitrin', 'profil', 'sohbet', 'ayarlar']);
  assert.equal(M.sinirla(-1, 7), 0);
  assert.equal(M.sinirla(9, 7), 6);
  assert.equal(M.sinirla(3, 7), 3);
  assert.equal(M.sinirla(3, 0), 0);
});

test('temaListesi: sıra korunur; müzik ya da not varsa dolu, boş kayıt dolu sayılmaz', () => {
  const l = M.temaListesi(['a', 'b', 'c', 'd'], { a: 'Gece' }, {
    a: { muzikUrl: 'https://x.y/z.mp3', not: '' }, b: { muzikUrl: '', not: 'n' }, c: { muzikUrl: '', not: '' },
  });
  assert.deepEqual(l, [
    { id: 'a', ad: 'Gece', dolu: true }, { id: 'b', ad: 'b', dolu: true },
    { id: 'c', ad: 'c', dolu: false }, { id: 'd', ad: 'd', dolu: false },
  ]);
});
