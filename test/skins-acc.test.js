'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const A = require('../src/ui/characters/skins-acc');

const EXPECTED_IDS = [
  'crown', 'wizard', 'pirate', 'cowboy', 'tophat', 'party', 'chef', 'viking', 'halo', 'flower',
  'headband', 'antenna', 'bucket', 'cone', 'beanie', 'sombrero', 'bow', 'shades', 'mask', 'bubble',
  'goggles', 'horns', 'santa', 'wings', 'scarf', 'cape',
];
const WHO = ['knight', 'chicken'];
const BACK = new Set(['wings', 'cape']);

test('id listesi tam: 26 aksesuar, beklenen kimlikler, tekrar yok', () => {
  assert.deepEqual([...A.IDS].sort(), [...EXPECTED_IDS].sort());
  assert.equal(new Set(A.IDS).size, A.IDS.length);
  assert.equal(A.IDS.length, 26);
  assert.deepEqual(Object.keys(A.ACC).sort(), [...EXPECTED_IDS].sort());
});

test('her aksesuar hem şövalye hem tavuk için tanımlı, ankraj tam sayı', () => {
  for (const id of EXPECTED_IDS) {
    for (const who of WHO) {
      const s = A.ACC[id][who];
      assert.ok(s, `${id}/${who} eksik`);
      assert.equal(Number.isInteger(s.ox), true, `${id}/${who} ox tam sayı değil`);
      assert.equal(Number.isInteger(s.oy), true, `${id}/${who} oy tam sayı değil`);
    }
  }
});

test('satırlar geçerli: yalnız . a b c d, her aksesuar için dikdörtgen', () => {
  for (const id of EXPECTED_IDS) {
    for (const who of WHO) {
      const rows = A.ACC[id][who].rows;
      assert.ok(Array.isArray(rows) && rows.length > 0, `${id}/${who} satır yok`);
      const w = rows[0].length;
      for (const r of rows) {
        assert.equal(typeof r, 'string', `${id}/${who} satır metin değil`);
        assert.equal(r.length, w, `${id}/${who} satır genişliği tutarsız: "${r}"`);
        assert.match(r, /^[.abcd]+$/, `${id}/${who} geçersiz karakter: "${r}"`);
      }
      assert.ok(/[abcd]/.test(rows.join('')), `${id}/${who} hiç piksel yok`);
    }
  }
});

test('boyutlar makul: şövalye en fazla 11 px, tavuk en fazla 14 px geniş', () => {
  for (const id of EXPECTED_IDS) {
    for (const who of WHO) {
      const { rows } = A.ACC[id][who];
      assert.ok(rows.length <= 9, `${id}/${who} çok yüksek (${rows.length})`);
      const maxW = Math.max(...rows.map((r) => r.length));
      assert.ok(maxW <= (who === 'knight' ? 11 : 14), `${id}/${who} çok geniş (${maxW})`);
    }
  }
});

test('back bayrağı yalnız kanat ve pelerinde; diğerleri ön çizim', () => {
  for (const id of EXPECTED_IDS) {
    assert.equal(!!A.ACC[id].back, BACK.has(id), `${id} back bayrağı beklenenle uyuşmuyor`);
  }
});

test('skins-acc.js dosyası Node ve tarayıcı dağıtımında aynı tabloyu açar', () => {
  // Tarayıcı yolu: module tanımsızken window.DCSkinAcc'a yazılır.
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/characters/skins-acc.js'), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox, { filename: 'src/ui/characters/skins-acc.js' });
  // vm bağlamındaki diziler farklı prototip taşır: JSON ile karşılaştır.
  assert.equal(JSON.stringify(sandbox.window.DCSkinAcc.IDS), JSON.stringify(A.IDS));
  assert.equal(JSON.stringify(sandbox.window.DCSkinAcc.ACC), JSON.stringify(A.ACC));
});

test('mascots.js söz dizimi geçerli (tarayıcı betiği, çalıştırılmadan derlenir)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/ui/characters/mascots.js'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(src, { filename: 'src/ui/characters/mascots.js' }));
});
