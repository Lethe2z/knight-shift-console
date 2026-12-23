'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Sağlayıcı/yuva katalog ve doğrulama; geçmiş ve profil geriye dönük uyumu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const PV = require('../src/shared/providers');
const H = require('../src/main/history-utils');
const S = require('../src/main/history-store');

test('kimlikler: iki yuva (sol/sağ) ve üç sağlayıcı (claude, gemini, gpt)', () => {
  assert.deepEqual(PV.SLOTS, ['left', 'right']);
  assert.deepEqual(PV.PROVIDER_IDS, ['claude', 'gemini', 'gpt']);
  assert.equal(PV.getProvider('gpt').label, 'GPT');
  assert.equal(PV.getProvider('gpt').cli, 'codex');
  assert.equal(PV.getProvider('gemini').cli, 'agy');
  assert.equal(PV.getProvider('claude').label, 'Claude');
});

test('isProvider / isSlot: yalnızca beyaz listedekiler; prototip anahtarları reddedilir', () => {
  assert.equal(PV.isProvider('gpt'), true);
  assert.equal(PV.isProvider('grok'), false);
  assert.equal(PV.isProvider('constructor'), false);
  assert.equal(PV.isProvider('__proto__'), false);
  assert.equal(PV.isProvider(undefined), false);
  assert.equal(PV.isSlot('left'), true);
  assert.equal(PV.isSlot('claude'), false); // eski panel kimliği yuva değildir
  assert.equal(PV.isSlot(null), false);
});

test('modeller: Claude/Gemini düğmeleri eski listeyle aynı; GPT beyaz listesi 12 model', () => {
  assert.deepEqual(PV.getProvider('claude').models.map(([v]) => v), ['', 'sonnet', 'opus', 'haiku']);
  assert.deepEqual(PV.getProvider('gemini').models.map(([v]) => v), ['', 'neon', 'carbon', 'helium', 'hydrogen', '__custom__']);
  assert.equal(PV.GPT_MODEL_IDS.length, 12);
  assert.deepEqual(PV.modelIds('gpt').slice(0, 2), ['', 'gpt-6.3-astra']);
  assert.deepEqual(PV.modelIds('yok'), []);
});

test('isValidModel: GPT yalnızca beyaz liste; Varsayılan (boş) her zaman geçerli', () => {
  assert.equal(PV.isValidModel('gpt', ''), true);
  assert.equal(PV.isValidModel('gpt', 'gpt-5.5'), true);
  assert.equal(PV.isValidModel('gpt', 'gpt-9'), false);
  assert.equal(PV.isValidModel('gpt', '--yolo'), false);
  assert.equal(PV.isValidModel('gpt', undefined), true);
  assert.equal(PV.isValidModel('gpt', 5), false);
  assert.equal(PV.isValidModel('claude', 'sonnet'), true);
  assert.equal(PV.isValidModel('claude', 'gpt-5.5'), false);
  assert.equal(PV.isValidModel('gemini', 'gemini-4-neon-high'), true);
  assert.equal(PV.isValidModel('gemini', '__custom__'), false);
  assert.equal(PV.isValidModel('gemini', 'a;rm -rf'), false);
  assert.equal(PV.isValidModel('bilinmeyen', 'x'), false);
});

test('effortsFor: gpt-5.5 low..xhigh; luna ailesi max dahil; astra/sol/terra low..xhigh; gemini max yok', () => {
  assert.deepEqual(PV.effortsFor('gpt', 'gpt-5.5'), ['low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(PV.effortsFor('gpt', 'gpt-6-luna'), ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(PV.effortsFor('gpt', 'gpt-5.6-luna'), ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(PV.effortsFor('gpt', 'gpt-6.3-astra'), ['low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(PV.effortsFor('gpt', ''), ['low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(PV.effortsFor('gemini', 'neon'), ['low', 'medium', 'high', 'xhigh']);
  assert.equal(PV.effortsFor('claude', '').length, 5);
  assert.deepEqual(PV.effortsFor('yok', ''), []);
});

test('normalizeChoice: GPT model yanlışsa hata; efor modele uymuyorsa düşer', () => {
  assert.match(PV.normalizeChoice('gpt', 'gpt-9', 'low').error, /Geçersiz GPT modeli/);
  assert.deepEqual(PV.normalizeChoice('gpt', 'gpt-5.5', 'max'), { model: 'gpt-5.5', effort: '' });
  assert.deepEqual(PV.normalizeChoice('gpt', 'gpt-6-luna', 'max'), { model: 'gpt-6-luna', effort: 'max' });
  assert.deepEqual(PV.normalizeChoice('gpt', '', 'high'), { model: '', effort: 'high' });
  assert.deepEqual(PV.normalizeChoice('gpt', null, 'low'), { model: '', effort: 'low' });
});

test('normalizeChoice: Claude/Gemini için değerler olduğu gibi döner (eski davranış)', () => {
  assert.deepEqual(PV.normalizeChoice('claude', 'opus', 'max'), { model: 'opus', effort: 'max' });
  assert.deepEqual(PV.normalizeChoice('gemini', 'carbon', 'max'), { model: 'carbon', effort: 'max' });
});

test('slotTitle: "<Sağlayıcı> (sol/sağ)" biçimi', () => {
  assert.equal(PV.slotTitle('left', 'claude'), 'Claude (sol)');
  assert.equal(PV.slotTitle('right', 'gpt'), 'GPT (sağ)');
  assert.equal(PV.slotTitle('right', 'gemini'), 'Gemini (sağ)');
});

test('varsayılanlar ve eski panel eşlemesi: sol=claude, sağ=gemini', () => {
  assert.deepEqual(PV.DEFAULT_PROVIDER, { left: 'claude', right: 'gemini' });
  assert.deepEqual(PV.LEGACY_PANEL, { claude: 'left', gemini: 'right' });
});

test('geçmiş: yeni kayıt yuva + sağlayıcı alanlarını taşır; süzme sağlayıcıya göre', () => {
  const now = new Date(2026, 11, 22, 10, 0, 0);
  const r1 = H.makeRecord({ panel: 'left', provider: 'gpt', model: 'gpt-5.5', effort: 'low', cwd: 'C:\\p', message: 'a', reply: 'b' }, now, 'aaaaaaaa');
  const r2 = H.makeRecord({ panel: 'right', provider: 'claude', message: 'c', reply: 'd' }, now, 'bbbbbbbb');
  assert.equal(r1.panel, 'left');
  assert.equal(r1.provider, 'gpt');
  assert.equal(H.matches(r1, { provider: 'gpt' }), true);
  assert.equal(H.matches(r1, { provider: 'claude' }), false);
  assert.equal(H.matches(r2, { provider: 'claude' }), true);
  assert.equal(H.matches(r2, { provider: '' }), true);
  assert.equal(H.summary(r1).provider, 'gpt');
});

test('geçmiş: sağlayıcı bilinmiyorsa (yuva ama provider yok) kayıt reddedilir', () => {
  const now = new Date(2026, 11, 22, 10, 0, 0);
  assert.equal(H.makeRecord({ panel: 'left', message: 'x' }, now, 'cccccccc'), null);
  assert.equal(H.makeRecord({ panel: 'left', provider: 'grok', message: 'x' }, now, 'cccccccc'), null);
});

test('geçmiş uyumu: eski kayıt (panel=claude/gemini, provider yok) sağlayıcı sayılır', () => {
  const text = [
    '{"id":"202612-abcdef01","ts":"2026-12-22T07:00:00.000Z","panel":"claude","model":"sonnet","message":"eski soru","reply":"eski yanıt"}',
    '{"id":"202612-abcdef02","ts":"2026-12-22T07:01:00.000Z","panel":"gemini","message":"eski agy","reply":"x"}',
    '{"id":"202612-abcdef03","ts":"2026-12-22T07:02:00.000Z","panel":"bilinmeyen","message":"atla"}',
  ].join('\n');
  const recs = H.parseLines(text);
  assert.equal(recs.length, 2);
  assert.equal(recs[0].provider, 'claude');
  assert.equal(recs[0].panel, 'claude');
  assert.equal(recs[1].provider, 'gemini');
  assert.equal(H.matches(recs[0], { provider: 'claude' }), true);
  assert.equal(H.matches(recs[1], { provider: 'claude' }), false);
  assert.equal(H.matches(recs[1], { panel: 'gemini' }), true); // eski çağrı biçimi de çalışır
});

test('geçmiş uyumu: eski ve yeni kayıtlar diskte birlikte aranır (history-store)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-prov-'));
  try {
    fs.writeFileSync(path.join(dir, 'history-202612.jsonl'),
      '{"id":"202612-abcdef01","ts":"2026-12-22T07:00:00.000Z","panel":"gemini","message":"eski","reply":"e"}\n', 'utf8');
    const now = new Date(2026, 11, 22, 11, 0, 0);
    S.appendRecord(dir, H.makeRecord({ panel: 'right', provider: 'gpt', message: 'yeni', reply: 'y' }, now, 'dddddddd'));
    assert.equal(S.search(dir, { provider: 'gemini' }).total, 1);
    assert.equal(S.search(dir, { provider: 'gpt' }).total, 1);
    assert.equal(S.search(dir, { provider: '' }).total, 2);
    assert.equal(S.search(dir, { provider: 'claude' }).total, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
