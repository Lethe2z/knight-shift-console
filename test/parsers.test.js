'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const StreamParser = require('../src/main/agents/claude-parser');
const AgyParser = require('../src/main/agents/agy-parser');

test('bozuk JSON ham satır olarak döner, çökmez', () => {
  const evs = StreamParser.parseClaudeLine('{bozuk');
  assert.deepEqual(evs, [{ type: 'raw', text: '{bozuk' }]);
});

test('JSON null / sayı -> ham satır', () => {
  assert.equal(StreamParser.parseClaudeLine('null')[0].type, 'raw');
  assert.equal(StreamParser.parseClaudeLine('42')[0].type, 'raw');
});

test('assistant: message.content dizi değilse olay üretmez', () => {
  assert.deepEqual(StreamParser.parseClaudeLine('{"type":"assistant","message":{"content":"metin"}}'), []);
  assert.deepEqual(StreamParser.parseClaudeLine('{"type":"assistant","message":{}}'), []);
  assert.deepEqual(StreamParser.parseClaudeLine('{"type":"assistant"}'), []);
});

test('assistant: null ve tipsiz öğeler atlanır, geçerli öğeler işlenir', () => {
  const line = JSON.stringify({
    type: 'assistant',
    message: { content: [null, 5, 'x', { type: 'text', text: 'merhaba' }, { type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] },
  });
  const evs = StreamParser.parseClaudeLine(line);
  assert.deepEqual(evs, [
    { type: 'text', text: 'merhaba' },
    { type: 'tool', name: 'Bash', input: 'ls' },
  ]);
});

test('stream_event: delta eksikse çökmez', () => {
  assert.deepEqual(StreamParser.parseClaudeLine('{"type":"stream_event","event":null}'), []);
  assert.deepEqual(StreamParser.parseClaudeLine('{"type":"stream_event"}'), []);
});

test('result: is_error ve metin doğru taşınır', () => {
  const evs = StreamParser.parseClaudeLine('{"type":"result","result":"tamam","is_error":false}');
  assert.equal(evs[0].type, 'result');
  assert.equal(evs[0].text, 'tamam');
  assert.equal(evs[0].isError, false);
});

test('createLineBuffer: satırları böler ve flush eder', () => {
  const lb = StreamParser.createLineBuffer();
  assert.deepEqual(lb.push('a\nb'), ['a']);
  assert.deepEqual(lb.push('c\r\n'), ['bc']);
  assert.deepEqual(lb.flush(), []);
});

test('createLineBuffer: üst sınır aşılınca tampon boşalır ve onOverflow çağrılır', () => {
  let overflow = 0;
  const lb = StreamParser.createLineBuffer({ max: 10, onOverflow: () => { overflow++; } });
  assert.deepEqual(lb.push('12345'), []);
  assert.deepEqual(lb.push('678901234'), []); // 14 > 10 -> boşalt
  assert.equal(overflow, 1);
  assert.deepEqual(lb.push('ok\n'), ['ok']); // tampon temiz
});

test('agy: bozuk JSON ve null ham satır, çökmez', () => {
  const p = AgyParser.createAgyParser();
  assert.deepEqual(p.parseLine('{bozuk'), [{ type: 'raw', text: '{bozuk' }]);
  assert.deepEqual(p.parseLine('null'), [{ type: 'raw', text: 'null' }]);
});

test('agy: metin adımı ve oturum kimliği', () => {
  const p = AgyParser.createAgyParser();
  const evs = p.parseLine(JSON.stringify({
    event: 'step_update',
    step_update: { step_type: 'agent_response', text_delta: 'selam', conversation_id: 'conv-12345' },
  }));
  assert.deepEqual(evs, [
    { type: 'session', id: 'conv-12345' },
    { type: 'text_delta', text: 'selam' },
  ]);
});

test('agy: aynı araç adımı yalnızca bir kez kart üretir', () => {
  const p = AgyParser.createAgyParser();
  const line = JSON.stringify({ event: 'step_update', step_update: { step_type: 'run_command', step_index: 3, tool_name: 'shell' } });
  assert.equal(p.parseLine(line).filter((e) => e.type === 'tool').length, 1);
  assert.equal(p.parseLine(line).filter((e) => e.type === 'tool').length, 0);
});

test('buildAgyArgs: "-" ile başlayan prompt bayrak sanılmaz (başına boşluk)', () => {
  const a = AgyParser.buildAgyArgs({ message: '--help', model: '', effort: '' }, null);
  assert.equal(a[0], '-p');
  assert.equal(a[1], ' --help');
  const b = AgyParser.buildAgyArgs({ message: 'merhaba', model: '', effort: '' }, null);
  assert.equal(b[1], 'merhaba');
});

test('buildAgyArgs: geçersiz model ve oturum kimliği reddedilir', () => {
  const a = AgyParser.buildAgyArgs({ message: 'x', model: '-evil', effort: '' }, '-conv-id-123');
  assert.equal(a.includes('--model'), false);
  assert.equal(a.includes('--conversation'), false);
  const b = AgyParser.buildAgyArgs({ message: 'x', model: 'neon', effort: 'high' }, 'conv-abc-123');
  assert.ok(b.includes('--model') && b.includes('gemini-4-neon-high'));
  assert.ok(b.includes('--conversation') && b.includes('conv-abc-123'));
});
