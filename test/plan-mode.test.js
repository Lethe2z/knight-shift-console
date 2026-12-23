'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SU = require('../src/shared/session-utils.js');
const rd = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('Plan rolü hazır rollerde var; eski kayıtlı listeye göçle eklenir, sanitize davranışı değişmez', () => {
  const role = SU.ROLE_PRESETS.find((r) => r.id === 'plan');
  assert.ok(role && /plan/i.test(role.directive));
  assert.ok(SU.sanitizeRoles(null).some((r) => r.id === 'plan'));
  const old = SU.sanitizeRoles([{ id: 'x', label: 'Benim' }]);
  assert.equal(old.length, 1);
  assert.deepEqual(SU.withNewPresets(old).map((r) => r.id), ['x', 'plan']);
  assert.equal(SU.withNewPresets(SU.withNewPresets(old)).length, 2);
});

test('saver.plan: varsayılan kapalı, sanitize bool yapar', () => {
  assert.equal(SU.defaultSaver().plan, false);
  assert.equal(SU.sanitizeSaver({ plan: 'evet' }).plan, false);
  assert.equal(SU.sanitizeSaver({ plan: true }).plan, true);
});

test('plan yönergesi: Claude bayrakla zorlanır (yönerge yok), agy ve Codex yönerge alır', () => {
  const sv = SU.sanitizeSaver({ plan: true });
  assert.equal(SU.composeDirectives(sv, 'claude', []), '');
  assert.match(SU.composeDirectives(sv, 'gemini', []), /PLAN MODU/);
  assert.match(SU.composeDirectives(sv, 'gpt', []), /PLAN MODU/);
  assert.equal(SU.composeDirectives(SU.defaultSaver(), 'gemini', []), '');
  assert.deepEqual({ ...SU.PLAN_SUPPORT }, { claude: 'flag', gemini: 'flag+directive', gpt: 'sandbox' });
});

test('ana süreç: plan açıkken Claude --permission-mode plan, Codex read-only; plan kapalıyken ikisi de yok', () => {
  const m = rd('src/main/main.js');
  assert.match(m, /if \(plan === true\) a\.push\('--permission-mode', 'plan'\)/);
  assert.match(m, /sandbox: gptSandbox\(plan, perm\)/);
  assert.match(m, /plan === true \|\| perm === 'readonly'\) return 'read-only'/);
  assert.match(m, /sessionMain\.planOf\(slot, sid\)/);
  assert.match(m, /plan: plan === true/);
});

test('agy: plan açıkken --mode plan eklenir, kapalıyken eklenmez; başka değer geçmez', () => {
  const A = require('../src/main/agents/agy-parser.js');
  const on = A.buildAgyArgs({ message: 'm', model: 'neon', effort: 'high', plan: true }, null);
  assert.deepEqual(on.slice(-2), ['--mode', 'plan']);
  assert.ok(!A.buildAgyArgs({ message: 'm', model: 'neon', effort: 'high' }, null).includes('--mode'));
  assert.ok(!A.buildAgyArgs({ message: 'm', plan: 'auto' }, null).includes('--mode'));
});
