'use strict';
// Çalıştır: node --test test/quota.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const K = require('../src/shared/quota-utils');
const { createQuota } = require('../src/main/quota-main');

const CLAUDE = { rate_limits: { five_hour: null, seven_day: { utilization: 39, resets_at: '2026-12-28T10:00:00+00:00' }, seven_day_opus: null, model_scoped: [{ display_name: 'Fable', utilization: 1, resets_at: '2026-12-28T10:00:00+00:00' }] } };
const AGY = { command: { name: 'usage', data: { groups: [
  { name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: 0.1798, reset_time: '2026-12-28T20:08:19Z' }, { window: '5h', remaining_fraction: 0.8968, reset_time: '2026-12-23T07:08:19Z' }] },
  { name: 'Claude and GPT models', buckets: [{ window: 'weekly', remaining_fraction: 1 }] }] } } };
const CODEX = { accountId: 'gizli', rateLimits: { primary: { usedPercent: 15, windowDurationMins: 300, resetsAt: 1798006900 }, secondary: { usedPercent: 62, windowDurationMins: 10080, resetsAt: 1798497556 } }, rateLimitResetCredits: { availableCount: 1 } };
const NOW = Date.parse('2026-12-23T02:20:00Z');

test('üç aracın yanıtı KALAN yüzdeye çevrilir', () => {
  assert.deepEqual(K.parseClaude(CLAUDE).windows.map((w) => [w.label, w.left]), [['Haftalık', 61], ['Haftalık, Fable', 99]]);
  assert.deepEqual(K.parseAgy(AGY).windows.map((w) => [w.group, w.key, Math.round(w.left)]), [['', '5h', 90], ['', 'week', 18], ['Claude ve GPT modelleri', 'week-1', 100]]);
  const c = K.parseCodex(CODEX);
  assert.deepEqual(c.windows.map((w) => [w.key, w.left, w.reset]), [['5h', 85, 1798006900000], ['week', 38, 1798497556000]]);
  assert.match(c.note, /1 ücretsiz/);
  assert.ok(!JSON.stringify(c).includes('gizli'), 'hesap kimliği geçmez');
});
test('bozuk ya da boş yanıt null döner', () => {
  for (const v of [null, {}, { rate_limits: null }, { rate_limits: { seven_day: { utilization: 'x' } } }]) assert.equal(K.parseClaude(v), null);
  for (const v of [null, 'x', '{}', { command: { data: { groups: [null, { buckets: [null] }] } } }]) assert.equal(K.parseAgy(v), null);
  for (const v of [null, {}, { rateLimits: {} }]) assert.equal(K.parseCodex(v), null);
});
test('gösterge: en az kalan belirler, süresi geçen pencere sayılmaz', () => {
  const q = K.parseAgy(AGY);
  assert.deepEqual(K.chip(q, NOW), { text: '5 sa %90 · Hafta %18', left: q.windows[1].left, level: 'low' });
  assert.equal(K.chip(q, Date.parse('2026-12-24T00:00:00Z')).text, 'Hafta %18');
  assert.equal(K.chip(q, Date.parse('2027-01-01T00:00:00Z')), null);
  assert.equal(K.chip(null, NOW), null);
  assert.equal(K.shown(0.4), 1); assert.equal(K.shown(0), 0); assert.equal(K.level(5), 'out');
});
test('kalan süre metni', () => {
  assert.equal(K.untilText(NOW + 42 * 60000, NOW), '42 dk sonra');
  assert.equal(K.untilText(NOW + 288 * 60000, NOW), '4 sa 48 dk sonra');
  assert.equal(K.untilText(NOW + 137 * 3600000, NOW), '5 gün 17 sa sonra');
  assert.equal(K.untilText(NOW - 1, NOW), 'yenilendi');
});

// Sahte süreç: yazılan her JSON satırına reply ile cevap verir.
function fakeSpawn(reply, log) {
  return (bin, args) => {
    const p = new EventEmitter();
    p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => {};
    const out = (o) => setImmediate(() => p.stdout.emit('data', JSON.stringify(o) + '\n'));
    p.stdin = { on() {}, end() {}, write(s) { const m = JSON.parse(s); log.push(m); const r = reply(m, bin); if (r) out(r); } };
    log.push({ bin, args });
    if (bin === 'agy') out(AGY);
    return p;
  };
}
const REPLY = (m, bin) => {
  if (bin === 'claude') return { type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: m.request_id === 'k2' ? CLAUDE : {} } };
  if (m.id === 1) return { id: 1, result: {} };
  return m.id === 2 ? { id: 2, result: CODEX } : null;
};
test('okuma: hiçbir araca kullanıcı mesajı gitmez, sonuç yayınlanır', async () => {
  const log = [], sent = [];
  const q = createQuota({ spawn: fakeSpawn(REPLY, log), binOf: async (id) => ({ claude: 'claude', gemini: 'agy', gpt: 'codex' })[id], send: (s) => sent.push(s) });
  const s = await q.refreshAll(true);
  assert.deepEqual(['claude', 'gemini', 'gpt'].map((i) => s[i].state), ['ok', 'ok', 'ok']);
  assert.equal(sent.at(-1).gpt.windows[1].left, 38);
  assert.ok(!log.some((m) => m.type === 'user' || /turn|thread|message/i.test(m.method || '')));
  assert.deepEqual(log.filter((m) => m.bin).map((m) => m.bin), ['claude', 'agy', 'codex']);
  assert.ok(log.filter((m) => m.request).every((m) => ['initialize', 'get_usage'].includes(m.request.subtype)));
  assert.ok(log.filter((m) => m.method).every((m) => ['initialize', 'initialized', 'account/rateLimits/read'].includes(m.method)));
});
test('taze sayı yeniden okunmaz; hata son sayıları korur; kurulu olmayan ayrılır', async () => {
  let t = 1e6, bad = false; const log = [];
  const ok = fakeSpawn(REPLY, log);
  const q = createQuota({ now: () => t, spawn: (...a) => { if (bad) throw new Error('x'); return ok(...a); }, binOf: async (id) => (id === 'claude' ? 'claude' : null), send() {} });
  await q.refreshAll(false);
  const n = log.length;
  await q.refresh('claude', false); assert.equal(log.length, n);
  bad = true; t += 61000; await q.refresh('claude', false);
  const s = q.list();
  assert.equal(s.claude.state, 'error'); assert.equal(s.claude.windows[0].left, 61); assert.equal(s.claude.busy, false);
  assert.equal(s.gpt.state, 'missing');
});
test('yanıt vermeyen araç zaman aşımıyla biter', async () => {
  const q = createQuota({ spawn: fakeSpawn(() => null, []), binOf: async () => 'claude', send() {}, timeout: 30 });
  await q.refresh('claude', true);
  assert.equal(q.list().claude.state, 'error');
});
