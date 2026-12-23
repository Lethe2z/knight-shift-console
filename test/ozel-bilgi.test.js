'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const D = require('../araclar/ozel-bilgi-denetimi');

const tur = (s, adlar = []) => D.metinBul(s, adlar).map((x) => x.tur);

test('denetim: ad, e-posta, yol ve anahtar bulunur; örnekler geçer', () => {
  // Değerler parçalı yazılır; yoksa denetim bu dosyayı da yakalar.
  assert.equal(tur('Merhaba Zeynep!', ['zeynep']).length, 1);
  assert.equal(tur('zeynepli', ['zeynep']).length, 0);
  assert.deepEqual(tur('ayse.y' + '@gmail.com'), ['kişisel e-posta']);
  assert.deepEqual(tur('C:\\Users' + '\\ahmet\\proje'), ['kişisel klasör yolu']);
  assert.deepEqual(tur("'C:\\\\Users" + "\\\\ahmet'"), ['kişisel klasör yolu']);
  assert.deepEqual(tur('gh' + 'p_' + 'a1B2'.repeat(9)), ['anahtar ya da token']);
  assert.deepEqual(tur('sk-' + 'ant-' + 'a1B2'.repeat(9)), ['anahtar ya da token']);
  assert.deepEqual(tur('ornek@example.com C:\\Users\\deniz\\x C:\\Users\\<sen>\\y sk-SECRET123'), []);
});

test('depodaki hiçbir dosyada özel bilgi yok', () => {
  const kok = path.join(__dirname, '..');
  if (spawnSync('git', ['rev-parse', '--git-dir'], { cwd: kok }).status !== 0) return; // git kopyası değil
  const r = spawnSync(process.execPath, ['araclar/ozel-bilgi-denetimi.js', '--hepsi'], { cwd: kok, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});
