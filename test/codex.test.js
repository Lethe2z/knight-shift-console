'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
// Fikstürler codex 0.179.0 ile gerçek denemelerden alınmıştır (merhaba / shell listeleme / geçersiz model).
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/main/agents/codex-parser');
const PV = require('../src/shared/providers');

const line = (obj) => JSON.stringify(obj);
const parseAll = (lines) => {
  const p = C.createCodexParser();
  return lines.flatMap((l) => p.parseLine(l));
};

// Deneme 1: "Sadece merhaba de."
const FIX_HELLO = [
  { type: 'thread.started', thread_id: '01a29ac4-2771-78c1-80fb-e603bbfe097a' },
  { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'Merhaba!', phase: 'final_answer' } },
  { type: 'turn.completed', usage: { input_tokens: 11701, cached_input_tokens: 9728, cache_write_input_tokens: 0, output_tokens: 7, reasoning_output_tokens: 0 } },
].map(line);

// Deneme 2: shell komutu (araç çağrısı). Komut ortam politikasınca engellendi; araç öğeleri ve son mesaj gözlendi.
const FIX_TOOL = [
  { type: 'thread.started', thread_id: '01a29ac4-454e-7bb0-af86-0256f1e2d686' },
  { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'Dosyaları listeleyeceğim.', phase: 'commentary' } },
  { type: 'item.started', item: { id: 'item_1', type: 'tool_call', tool: 'exec' } },
  { type: 'item.completed', item: { id: 'item_1', type: 'tool_call', tool: 'exec' } },
  { type: 'item.started', item: { id: 'item_2', type: 'tool_call', tool: 'exec' } },
  { type: 'item.completed', item: { id: 'item_2', type: 'tool_call', tool: 'exec' } },
  { type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: 'Dosyaları listeleyemedim.', phase: 'final_answer' } },
  { type: 'turn.completed', usage: { input_tokens: 35546, cached_input_tokens: 33294, output_tokens: 133, reasoning_output_tokens: 0 } },
].map(line);

// Deneme 3: geçersiz model. Uyarı öğesi turdan önce, hata ve turn.failed aynı metni taşır.
const MODEL_MSG = "The 'yok-model' model is not supported when using Codex with a ChatGPT account.";
const FIX_BAD_MODEL = [
  { type: 'thread.started', thread_id: '01a29ac4-7853-7b43-b3de-5a73d6717166' },
  { type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'Model metadata for `yok-model` not found. Defaulting to fallback metadata; this can degrade performance and cause issues.', severity: 'warning' } },
  { type: 'turn.started' },
  { type: 'error', message: MODEL_MSG },
  { type: 'turn.failed', error: { message: MODEL_MSG } },
].map(line);

test('merhaba: session, tek metin olayı ve sonuç (hata değil)', () => {
  const evs = parseAll(FIX_HELLO);
  assert.deepEqual(evs[0], { type: 'session', id: '01a29ac4-2771-78c1-80fb-e603bbfe097a' });
  assert.deepEqual(evs.filter((e) => e.type === 'text'), [{ type: 'text', text: 'Merhaba!' }]);
  const res = evs.filter((e) => e.type === 'result');
  assert.equal(res.length, 1);
  assert.equal(res[0].isError, false);
  assert.equal(res[0].text, '');
  assert.deepEqual(res[0].usage, { input: 11701, cached: 9728, output: 7, reasoning: 0 });
});

test('araç: tool_call kimliğe göre tek kart; commentary metni atlanır; final metin korunur', () => {
  const evs = parseAll(FIX_TOOL);
  const tools = evs.filter((e) => e.type === 'tool');
  assert.equal(tools.length, 2); // item_1 ve item_2, her biri started+completed olmasına rağmen bir kez
  assert.deepEqual(tools[0], { type: 'tool', name: 'exec', input: '' });
  assert.equal(evs.some((e) => e.type === 'text' && /Dosyaları listeleyeceğim/.test(e.text)), false);
  assert.deepEqual(evs.filter((e) => e.type === 'text').map((e) => e.text), ['Dosyaları listeleyemedim.']);
});

test('geçersiz model: uyarı raw, hata result(isError) bir kez; turn.failed tekrar etmez', () => {
  const evs = parseAll(FIX_BAD_MODEL);
  assert.equal(evs.filter((e) => e.type === 'raw').length, 1);
  const errs = evs.filter((e) => e.type === 'result' && e.isError);
  assert.equal(errs.length, 1);
  assert.equal(errs[0].text, MODEL_MSG);
  assert.equal(evs.some((e) => e.type === 'result' && !e.isError), false);
});

test('turn.failed tek başına (üst düzey error yok) hata olarak bildirilir', () => {
  const evs = parseAll([line({ type: 'turn.started' }), line({ type: 'turn.failed', error: { message: 'boom' } })]);
  assert.deepEqual(evs, [{ type: 'result', text: 'boom', isError: true }]);
});

test('bozuk JSON ve JSON olmayan değerler ham satır; bilinmeyen türler sessizce atlanır', () => {
  const p = C.createCodexParser();
  assert.deepEqual(p.parseLine('{bozuk'), [{ type: 'raw', text: '{bozuk' }]);
  assert.deepEqual(p.parseLine('null'), [{ type: 'raw', text: 'null' }]);
  assert.deepEqual(p.parseLine('42'), [{ type: 'raw', text: '42' }]);
  assert.deepEqual(p.parseLine(line({ type: 'bilinmeyen_tur', x: 1 })), []);
  assert.deepEqual(p.parseLine(line({ type: 'item.completed', item: { id: 'r1', type: 'reasoning', text: 'düşünce' } })), []);
});

test('thread_id geçersizse session üretilmez (bayrak gibi görünen ya da kısa kimlik)', () => {
  const p = C.createCodexParser();
  assert.deepEqual(p.parseLine(line({ type: 'thread.started', thread_id: '-rf-hepsi' })), []);
  assert.deepEqual(p.parseLine(line({ type: 'thread.started', thread_id: 'abc' })), []);
  assert.deepEqual(p.parseLine(line({ type: 'thread.started', thread_id: 'a b c d e' })), []);
  assert.equal(C.isThreadId('01a29ac4-7853-7b43-b3de-5a73d6717166'), true);
});

test('agent_message yalnızca completed olduğunda ve metin doluysa text üretir', () => {
  const p = C.createCodexParser();
  assert.deepEqual(p.parseLine(line({ type: 'item.started', item: { id: 'm', type: 'agent_message', text: 'x', phase: 'final_answer' } })), []);
  assert.deepEqual(p.parseLine(line({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text: '', phase: 'final_answer' } })), []);
  assert.deepEqual(p.parseLine(line({ type: 'item.completed', item: { id: 'm2', type: 'agent_message', text: 'tamam' } })), [{ type: 'text', text: 'tamam' }]);
});

test('buildCodexArgs (yeni konuşma): exec, --json, -s read-only, model, efor, onay, -C ve son olarak stdin "-"', () => {
  const a = C.buildCodexArgs({ model: 'gpt-6.3-astra', effort: 'low', sandbox: 'read-only', threadId: '', cwd: 'C:\\proje' });
  assert.deepEqual(a, [
    'exec', '--json', '--skip-git-repo-check', '-s', 'read-only',
    '-m', 'gpt-6.3-astra', '-c', 'model_reasoning_effort=low', '-c', 'approval_policy=never',
    '-c', 'windows.sandbox=unelevated',
    '-C', 'C:\\proje', '-',
  ]);
});

test('buildCodexArgs: workspace-write kabul edilir; elevated Windows sandbox hiçbir zaman istenmez', () => {
  const a = C.buildCodexArgs({ model: '', effort: '', sandbox: 'workspace-write', threadId: '', cwd: 'C:\\p' });
  assert.equal(a[a.indexOf('-s') + 1], 'workspace-write');
  assert.ok(a.includes('windows.sandbox=unelevated'));
  assert.equal(a.some((x) => /elevated$/.test(String(x)) && !/unelevated$/.test(String(x))), false);
});

test('buildCodexArgs (devam): exec resume <thread>, -s/-C yok, sandbox -c ile, son olarak "-"', () => {
  const tid = '01a29ac4-2771-78c1-80fb-e603bbfe097a';
  const a = C.buildCodexArgs({ model: '', effort: '', sandbox: 'read-only', threadId: tid, cwd: 'C:\\proje' });
  assert.deepEqual(a, ['exec', 'resume', '--json', '--skip-git-repo-check', '-c', 'sandbox_mode=read-only', '-c', 'approval_policy=never', '-c', 'windows.sandbox=unelevated', tid, '-']);
  assert.equal(a.includes('-s'), false);
  assert.equal(a.includes('-C'), false);
});

test('buildCodexArgs: geçersiz thread kimliği yeni konuşma sayılır; geçersiz efor ve model düşer; sandbox sabit', () => {
  const a = C.buildCodexArgs({ model: '-evil', effort: 'ultra', sandbox: 'danger-full-access', threadId: '-x', cwd: 'C:\\p' });
  assert.equal(a[0], 'exec');
  assert.equal(a.includes('resume'), false);
  assert.equal(a.includes('-m'), false);
  assert.equal(a.some((x) => String(x).startsWith('model_reasoning_effort')), false);
  assert.equal(a[a.indexOf('-s') + 1], 'read-only');
  assert.equal(a[a.length - 1], '-');
});

test('buildCodexArgs: prompt hiçbir zaman argümanda değil (yalnızca stdin "-")', () => {
  const a = C.buildCodexArgs({ model: 'gpt-5.5', effort: 'high', sandbox: 'read-only', cwd: 'C:\\p' });
  assert.equal(a.filter((x) => x === '-').length, 1);
  assert.equal(a[a.length - 1], '-');
});

test('isAuthRequired: giriş/yetki uyarısını yakalar, normal hata metinlerini yakalamaz', () => {
  assert.equal(C.isAuthRequired('Not logged in'), true);
  assert.equal(C.isAuthRequired('Please run codex login first'), true);
  assert.equal(C.isAuthRequired(MODEL_MSG), false);
  assert.equal(C.isAuthRequired(undefined), false);
});

test('CODEX_EFFORTS ve sandbox listeleri düz veri olarak dışa açık', () => {
  assert.deepEqual(C.CODEX_EFFORTS, ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(C.CODEX_SANDBOXES, ['read-only', 'workspace-write']);
  assert.ok(!C.CODEX_SANDBOXES.includes('danger-full-access'));
});

test('katalog: GPT eforları codex-parser sabitinin alt kümesi; model kısıtları uygulanır', () => {
  for (const m of PV.GPT_MODEL_IDS) {
    for (const e of PV.effortsFor('gpt', m)) assert.ok(C.CODEX_EFFORTS.includes(e), `${m}: ${e}`);
  }
  assert.equal(PV.effortsFor('gpt', 'gpt-5.5').includes('max'), false);
  assert.equal(PV.effortsFor('gpt', 'gpt-6-luna').includes('max'), true);
});
