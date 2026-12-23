'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function fresh() {
  const calls = [];
  globalThis.FX = { setUserPaused: (p) => calls.push(['fx', p]) };
  globalThis.Mascots = {
    setPaused: (p) => calls.push(['all', p]),
    layerIds: () => [{ id: 'mascot-1', kind: 'chase' }],
    setLayerPaused: (id, p) => { calls.push([id, p]); return id === 'mascot-1'; },
  };
  delete require.cache[require.resolve('../src/ui/themes/moving-layers.js')];
  return { ML: require('../src/ui/themes/moving-layers.js'), calls };
}

test('yerlesik katmanlar listelenir ve duraklatilir', () => {
  const { ML, calls } = fresh();
  const ids = ML.list().map((l) => l.id);
  assert.deepEqual(ids.sort(), ['fx-bg', 'mascot-1', 'mascot-all']);
  assert.equal(ML.setPaused('fx-bg', true), true);
  assert.equal(ML.setPaused('mascot-1', true), true);
  assert.equal(ML.setPaused('yok', true), false);
  assert.deepEqual(calls, [['fx', true], ['mascot-1', true], ['yok', true]]);
  assert.equal(ML.list().find((l) => l.id === 'fx-bg').paused, true);
});

test("'*' hepsini duraklatir; gecersiz kimlik kaydedilmez", () => {
  const { ML, calls } = fresh();
  ML.setPaused('*', true);
  assert.equal(calls.filter((c) => c[1] === true).length, 2);
  const off = ML.register('Bad Id!', 'x', { setPaused() {} });
  assert.equal(ML.list().some((l) => l.id === 'Bad Id!'), false);
  const un = ML.register('canavar-1', 'canavar', { setPaused() {} });
  assert.equal(ML.list().some((l) => l.id === 'canavar-1'), true);
  un();
  assert.equal(ML.list().some((l) => l.id === 'canavar-1'), false);
  off();
});
