'use strict';
// Açık oturumların kalıcı hali: kapat-aç sonrası yazışma, konuşma bağı ve yarım kalan yanıt.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const SU = require('../src/shared/session-utils');
const { createSessionLive, isLost, isTemporary } = require('../src/main/session-live');
const { createSessionMain } = require('../src/main/session-main');

const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-canli-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const twoTabs = () => { let s = SU.addTab(SU.emptyState(), 'left', {}).state; s = SU.addTab(s, 'left', {}).state; return s; };
const S = { provider: 'claude', cwd: 'C:\\is', id: 'abcd-1234' };
const root = (d) => path.join(d, 'acik-oturumlar');

test('biten tur, araç kartı ve konuşma kimliği yeniden açılışta gelir', (t) => {
  const dir = tmp(t), a = createSessionLive({ dir });
  a.start('left', 's1', 'claude', 'merhaba');
  a.setSession('left', 's1', S);
  a.event('left', 's1', { type: 'text_delta', text: 'Sel' });
  a.event('left', 's1', { type: 'text_delta', text: 'am' });
  a.event('left', 's1', { type: 'text', text: 'Selam' }); // parça akışı geldiyse ikinci kez eklenmez
  a.event('left', 's1', { type: 'tool', name: 'Read', input: 'a.js' });
  a.event('left', 's1', { type: 'exit', code: 0 });
  a.shutdown(true);
  const b = createSessionLive({ dir });
  assert.deepEqual(b.sessionOf('left', 's1'), S);
  assert.deepEqual(b.load(twoTabs())['left#s1'], [
    { t: 'sen', provider: 'claude', text: 'merhaba' },
    { t: 'yanit', provider: 'claude', segs: [{ kind: 'text', text: 'Selam' }, { kind: 'tool', name: 'Read', input: 'a.js' }] },
  ]);
});

test('program kapanırken süren yanıt yarım olarak saklanır; geç gelen olay bozmaz', (t) => {
  const dir = tmp(t), a = createSessionLive({ dir });
  a.start('left', 's1', 'claude', 'uzun iş');
  a.setSession('left', 's1', S);
  a.event('left', 's1', { type: 'text_delta', text: 'ilk yarı' });
  a.shutdown(true);
  a.event('left', 's1', { type: 'exit', code: 1 });
  a.setSession('left', 's1', null);
  const b = createSessionLive({ dir }), log = b.load(twoTabs())['left#s1'];
  assert.equal(log.length, 2);
  assert.equal(log[1].segs[0].text, 'ilk yarı');
  assert.match(log[1].segs[1].text, /yarıda kaldı.*devam et/);
  assert.deepEqual(b.sessionOf('left', 's1'), S);
});

test('bilgisayar aniden kapanırsa: son ara kayıt gelir, not bir kez eklenir', (t) => {
  let now = 1e12;
  const dir = tmp(t), a = createSessionLive({ dir, now: () => now });
  a.start('left', 's2', 'gemini', 'soru');
  now += 5000;
  a.event('left', 's2', { type: 'text_delta', text: 'buraya kadar' });
  // shutdown çağrılmadı; dosyanın sonunda yarım satır da kalmış olsun
  fs.appendFileSync(path.join(root(dir), 'left-s2.jsonl'), '{"t":"yan');
  const log = createSessionLive({ dir }).load(twoTabs())['left#s2'];
  assert.deepEqual(log[1].segs.map((s) => s.kind), ['text', 'warn']);
  assert.match(log[1].segs[1].text, /yeniden gönder/); // konuşma kimliği yoktu
  assert.deepEqual(createSessionLive({ dir }).load(twoTabs())['left#s2'], log);
});

test('elle kapatılan ya da temizlenen oturumun izi kalmaz; ayar kapalıysa hiçbiri kalmaz', (t) => {
  const dir = tmp(t), a = createSessionLive({ dir });
  for (const sid of ['s1', 's2']) { a.start('left', sid, 'claude', 'x'); a.setSession('left', sid, S); a.event('left', sid, { type: 'exit', code: 0 }); }
  a.drop('left', 's1');
  assert.deepEqual(Object.keys(a.load(twoTabs())), ['left#s2']);
  assert.equal(createSessionLive({ dir }).sessionOf('left', 's1'), null);
  fs.writeFileSync(path.join(root(dir), 'baska.txt'), 'dokunma');
  a.shutdown(false);
  assert.deepEqual(fs.readdirSync(root(dir)), ['baska.txt']);
});

test('geçersiz kimlik dosya yoluna dönüşmez; diskteki bozuk veri süzülür', (t) => {
  const dir = tmp(t), a = createSessionLive({ dir });
  a.start('left', '../../x', 'claude', 'm');
  a.start('orta', 's1', 'claude', 'm');
  assert.equal(fs.existsSync(root(dir)), false);
  a.setSession('left', 's1', { ...S, id: '--dangerously-skip-permissions' });
  assert.equal(a.sessionOf('left', 's1'), null);
  fs.mkdirSync(root(dir), { recursive: true });
  fs.writeFileSync(path.join(root(dir), 'left-s1.jsonl'), '[]\n{"t":"kod"}\n{"t":"yanit","provider":"evil","segs":[{"kind":"html","text":"x"},{"kind":"text","text":5}]}\n');
  assert.deepEqual(a.load(twoTabs())['left#s1'], [{ t: 'yanit', provider: '', segs: [{ kind: 'text', text: '' }] }]);
});

test('uzun yazışma sondan sınırlanır', (t) => {
  const dir = tmp(t), a = createSessionLive({ dir });
  for (let i = 0; i < 130; i++) { a.start('left', 's1', 'claude', 'm' + i); a.event('left', 's1', { type: 'exit', code: 0 }); }
  const log = a.load(twoTabs())['left#s1'];
  assert.equal(log.length, 200);
  assert.equal(log[0].text, 'm30');
});

test('bağlam sayaçları yeniden açılışta sürer; kaybolan konuşma özetle başlar', (t) => {
  const dir = tmp(t);
  const open = () => { const live = createSessionLive({ dir }); return createSessionMain({ dir, send() {}, live }); };
  const a = open();
  a.setState(twoTabs());
  a.noteTurn('left', 's1', { promptChars: 100, userMsg: 'kapıyı yap', reply: 'kapı bitti' });
  a.stop();
  const b = open();
  assert.deepEqual(b.usage('left', 's1'), a.usage('left', 's1'));
  assert.equal(b.usage('left', 's1').turns, 1);
  b.lostConvo('left', 's1');
  assert.match(open().decorate('left', 's1', 'devam', true, 'claude'), /kapıyı yap/);
});

test('hata ayrımı: kayıp konuşma, geçici hata, diğer', () => {
  assert.equal(isLost('No conversation found with session ID: abcd'), true);
  assert.equal(isLost('Error: thread/resume failed: no rollout found for thread id x'), true);
  assert.equal(isLost('You have hit your session limit'), false);
  for (const m of ["You've hit your session limit · resets 11pm", 'API Error: 529 overloaded', 'Usage limit reached', 'fetch failed: ECONNRESET']) assert.equal(isTemporary(m), true, m);
  for (const m of ['prompt is too long: 210000 tokens > 200000 maximum', 'No conversation found with session ID: abcd', 'invalid message history']) assert.equal(isTemporary(m), false, m);
});

test('bağlantı: çıkışta süreçlerden önce saklanır, ayar varsayılan açık ve Ayarlar\'da', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src/main/main.js'), 'utf8');
  const quit = main.slice(main.indexOf("app.on('before-quit'"));
  assert.ok(quit.indexOf('sessionLive.shutdown') > 0 && quit.indexOf('sessionLive.shutdown') < quit.indexOf('killTreeSync'));
  const tabs = fs.readFileSync(path.join(__dirname, '..', 'src/ui/app/session-tabs.js'), 'utf8');
  assert.match(tabs, /st-setkeep/);
  assert.match(tabs, /'Oturumları açık tut'/);
});
