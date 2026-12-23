'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SU = require('../src/shared/session-utils.js');
const C = require('../src/main/agents/codex-parser.js');
const A = require('../src/main/agents/agy-parser.js');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('izin düzeyi: sağlayıcıya göre geçerli değerler; oturum seçimi varsayılanı ezer', () => {
  assert.deepEqual([...SU.PERM_LEVELS.gpt], ['default', 'readonly', 'full']);
  assert.deepEqual([...SU.PERM_LEVELS.claude], ['default', 'edits', 'full']);
  const defs = SU.sanitizeDefaults({ perm: { claude: 'full', gpt: 'edits', gemini: 'bogus' } });
  assert.deepEqual(defs.perm, { claude: 'full', gemini: 'default', gpt: 'default' }, 'sağlayıcıya uymayan değer default olur');
  assert.equal(SU.effectivePerm({}, defs, 'claude'), 'full', 'oturum boşsa varsayılan');
  assert.equal(SU.effectivePerm({ perm: 'edits' }, defs, 'claude'), 'edits', 'oturum seçimi kazanır');
  assert.equal(SU.effectivePerm({ perm: 'readonly' }, defs, 'claude'), 'full', 'claude readonly bilmez: varsayılana düşer');
  assert.equal(SU.effectivePerm({ perm: 'default' }, defs, 'claude'), 'default', 'açıkça default seçilebilir');
  assert.equal(SU.effectivePerm({}, null, 'gpt'), 'default');
});

test('varsayılan kapalı: yeni durum ve eski kayıtlar tam yetki vermez', () => {
  assert.equal(SU.sanitizeSaver({}).perm, '');
  assert.deepEqual(SU.emptyState().defaults.perm, { claude: 'default', gemini: 'default', gpt: 'default' });
  assert.deepEqual(SU.sanitize({ v: 1, slots: {} }).defaults.perm, { claude: 'default', gemini: 'default', gpt: 'default' });
  assert.equal(SU.sanitizeSaver({ perm: 'root' }).perm, '');
});

test('Codex: danger-full-access yalnızca açık izinle; eski güvenlik testi bozulmaz', () => {
  assert.ok(!C.CODEX_SANDBOXES.includes('danger-full-access'));
  const without = C.buildCodexArgs({ sandbox: 'danger-full-access' });
  assert.ok(without.includes('read-only') && !without.includes('danger-full-access'));
  const full = C.buildCodexArgs({ sandbox: 'danger-full-access', fullAccess: true });
  assert.ok(full.includes('danger-full-access'));
  assert.ok(C.buildCodexArgs({ sandbox: 'danger-full-access', fullAccess: true, threadId: '019a1b2c-0000-7000-8000-000000000001' }).join(' ').includes('sandbox_mode=danger-full-access'));
  assert.ok(!C.buildCodexArgs({ sandbox: 'rm -rf', fullAccess: true }).includes('rm -rf'));
});

test('agy: --mode yalnızca plan | accept-edits | auto', () => {
  const m = (o) => A.buildAgyArgs({ message: 'x', ...o }, null);
  assert.deepEqual(m({ mode: 'accept-edits' }).slice(-2), ['--mode', 'accept-edits']);
  assert.deepEqual(m({ mode: 'auto' }).slice(-2), ['--mode', 'auto']);
  assert.deepEqual(m({ plan: true, mode: 'auto' }).slice(-2), ['--mode', 'plan'], 'plan kazanır');
  assert.ok(!m({ mode: 'yolo' }).includes('--mode'));
  assert.ok(!m({}).includes('--mode'));
});

test('ana süreç: izin düzeyi bayraklara bağlanır, plan kazanır; yeni IPC yok (durum zaten oturum durumunda)', () => {
  const m = rd('src/main/main.js');
  assert.match(m, /else if \(perm === 'edits'\) a\.push\('--permission-mode', 'acceptEdits'\)/);
  assert.match(m, /else if \(perm === 'full'\) a\.push\('--permission-mode', 'bypassPermissions'\)/);
  assert.match(m, /perm === 'full' \? 'danger-full-access' : GPT_SANDBOX/);
  assert.match(m, /fullAccess: plan !== true && perm === 'full'/);
  assert.match(m, /sessionMain\.permOf\(slot, sid, provider\)/);
});
