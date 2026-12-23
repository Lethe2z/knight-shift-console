'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const BU = require('../src/shared/brain-utils');
const { createPanelMain } = require('../src/main/panel-main');

const ROOT = path.join(__dirname, '.tmp-panel-main');

function setup(name) {
  const base = path.join(ROOT, name);
  fs.rmSync(base, { recursive: true, force: true });
  const ud = path.join(base, 'ud');
  const proj = path.join(base, 'proje');
  fs.mkdirSync(ud, { recursive: true });
  fs.mkdirSync(proj, { recursive: true });
  const events = [];
  const notes = [];
  const sameDir = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  const readIfExists = (file, max) => {
    try {
      const st = fs.statSync(file);
      if (!st.isFile() || st.size > max) return { conflict: true };
      return { text: fs.readFileSync(file, 'utf8') };
    } catch (e) { return { text: null }; }
  };
  const isInside = (dir, rel) => {
    if (typeof rel !== 'string' || !rel || rel.includes('\\') || rel.startsWith('/') || /(^|\/)\.\.(\/|$)/.test(rel)) return false;
    return path.resolve(dir, ...rel.split('/')).toLowerCase().startsWith((path.resolve(dir) + path.sep).toLowerCase());
  };
  const computeBeyinPlan = (dir) => {
    const files = {};
    const cands = [...Object.values(BU.PROVIDER_FILES), ...Object.keys(BU.skeletonFiles()).map((n) => BU.BEYIN_DIR + '/' + n)];
    for (const rel of cands) files[rel] = readIfExists(path.join(dir, ...rel.split('/')), 1e6).text;
    return BU.planSetup(files, ['claude', 'gpt', 'gemini']);
  };
  const pm = createPanelMain({
    dir: ud,
    send: (ch, p) => events.push([ch, p]),
    notify: (t, b) => notes.push([t, b]),
    BU,
    resolveBeyinDir: (raw) => (raw && fs.existsSync(raw) ? { dir: path.resolve(raw) } : { error: 'klasör yok' }),
    beyinCfg: () => ({ enabled: false, mode: 'ekonomik', dir: '' }),
    readIfExists,
    isInside,
    computeBeyinPlan,
    sameDir,
  });
  pm.setCtx('left', { cwd: proj, provider: 'claude' });
  return { pm, ud, proj, events, notes };
}

test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

test('bağlı değilken beyne yazma reddedilir', () => {
  const { pm } = setup('a');
  const r = pm.brainSave('left', 'not', 'deneme');
  assert.equal(r.ok, false);
});

test('bağla: işaretli blok eklenir; ayır: yalnız bizim blok silinir, kullanıcı metni kalır', () => {
  const { pm, proj } = setup('b');
  const claude = path.join(proj, 'CLAUDE.md');
  fs.writeFileSync(claude, '# Benim kurallarım\n\n- her zaman Türkçe\n', 'utf8');
  const plan = pm.slotPlan('left', 'attach');
  assert.equal(plan.ok, true);
  assert.ok(plan.items.some((x) => x.path === 'CLAUDE.md'));
  const ap = pm.slotApply('left', 'attach');
  assert.equal(ap.ok, true);
  const after = fs.readFileSync(claude, 'utf8');
  assert.ok(after.includes('- her zaman Türkçe'));
  assert.ok(after.includes(BU.ruleBlock('claude').split('\n')[0]));
  assert.ok(fs.existsSync(path.join(proj, '.dc-beyin', 'Core.md')));
  assert.equal(pm.get().data.slots.left.brain.connected, true);
  // Ayır
  const dp = pm.slotPlan('left', 'detach');
  assert.equal(dp.items[0].action, 'remove');
  const da = pm.slotApply('left', 'detach');
  assert.equal(da.ok, true);
  const rest = fs.readFileSync(claude, 'utf8');
  assert.ok(rest.includes('- her zaman Türkçe'));
  assert.ok(!rest.includes('dc-beyin:basla'));
  assert.equal(pm.get().data.slots.left.brain.connected, false);
  // Not dosyaları silinmez
  assert.ok(fs.existsSync(path.join(proj, '.dc-beyin', 'Core.md')));
});

test('ayır: işaretler çakışıyorsa dosyaya dokunulmaz', () => {
  const { pm, proj } = setup('c');
  const claude = path.join(proj, 'CLAUDE.md');
  const bad = 'önce\n<!-- dc-beyin:basla v1 -->\nyarım blok\n';
  fs.writeFileSync(claude, bad, 'utf8');
  const r = pm.slotApply('left', 'detach');
  assert.equal(r.ok, false);
  assert.equal(fs.readFileSync(claude, 'utf8'), bad);
});

test('brainSave: not Journal.md sonuna eklenir, sır yazılmaz', () => {
  const { pm, proj } = setup('d');
  pm.slotApply('left', 'attach');
  const ok = pm.brainSave('left', 'not', 'Bugün testleri geçirdik');
  assert.equal(ok.ok, true);
  const j = fs.readFileSync(path.join(proj, '.dc-beyin', 'Journal.md'), 'utf8');
  assert.match(j, /\d{4}-\d{2}-\d{2} - Bugün testleri geçirdik/);
  const before = j;
  const bad = pm.brainSave('left', 'not', 'anahtar sk-' + 'a'.repeat(32));
  assert.equal(bad.ok, false);
  assert.equal(bad.secret, true);
  assert.equal(fs.readFileSync(path.join(proj, '.dc-beyin', 'Journal.md'), 'utf8'), before);
});

test('kurallar: moda göre mesaja eklenir; brain modunda Kurallar.md işaretli blok yazılır', () => {
  const { pm, proj } = setup('e');
  pm.savePart('left', 'rules', { text: 'Kısa yanıt ver.', enabled: true, mode: 'always' });
  assert.match(pm.compose('left', 'merhaba', false, false), /Kısa yanıt ver\.[\s\S]*merhaba$/);
  pm.savePart('left', 'rules', { text: 'Kısa yanıt ver.', enabled: true, mode: 'first' });
  assert.equal(pm.compose('left', 'merhaba', false, false), 'merhaba');
  assert.match(pm.compose('left', 'merhaba', true, false), /Kısa yanıt ver\./);
  pm.slotApply('left', 'attach');
  pm.savePart('left', 'rules', { text: 'Brain kuralı', enabled: true, mode: 'brain' });
  assert.equal(pm.compose('left', 'x', true, true), 'x');
  assert.match(fs.readFileSync(path.join(proj, '.dc-beyin', 'Kurallar.md'), 'utf8'), /Brain kuralı/);
  pm.savePart('left', 'rules', { text: 'Brain kuralı', enabled: false, mode: 'brain' });
  assert.ok(!/Brain kuralı/.test(fs.readFileSync(path.join(proj, '.dc-beyin', 'Kurallar.md'), 'utf8')));
});

test('hatırlatıcı: vadesi gelince olay + bildirim; next teslimi mesaja eklenir ve temizlenir; kaçırılan açılışta gelir', () => {
  const { pm, events, notes } = setup('f');
  const t0 = 1700000000000;
  const rem = (id, over) => Object.assign({ id, text: 'su ver', kind: 'once', at: t0 + 1000, everyMin: 0, time: '', deliver: 'next', enabled: true, created: t0, lastFired: 0, missedCount: 0 }, over);
  pm.savePart('left', 'reminders', [rem('r_1')]);
  pm.runDue(t0 + 5000, false);
  assert.equal(events.filter((e) => e[0] === 'panel:reminder').length, 1);
  assert.equal(notes.length, 1);
  assert.match(pm.compose('left', 'selam', false, false), /su ver[\s\S]*selam$/);
  assert.equal(pm.compose('left', 'selam', false, false), 'selam');
  // Kaçırılan: açılışta
  const ev0 = events.length;
  pm.savePart('right', 'reminders', [rem('r_2', { deliver: 'show', at: t0 - 3600000 })]);
  pm.runDue(t0, true);
  const got = events.slice(ev0).filter((e) => e[0] === 'panel:reminder');
  assert.equal(got.length, 1);
  assert.equal(got[0][1].missed, true);
});

test('ack snooze: 10 dakika sonrası tek seferlik kopya ekler', () => {
  const { pm } = setup('g');
  pm.savePart('left', 'reminders', [{ id: 'r_a', text: 'x', kind: 'once', at: 1, everyMin: 0, time: '', deliver: 'show', enabled: false, created: 1, lastFired: 1, missedCount: 0 }]);
  const r = pm.ack('left', 'r_a', 'snooze');
  assert.equal(r.ok, true);
  assert.equal(pm.get().data.slots.left.reminders.length, 2);
});

test('geçersiz yuva ve parça reddedilir', () => {
  const { pm } = setup('h');
  assert.equal(pm.savePart('orta', 'rules', {}).ok, false);
  assert.equal(pm.savePart('left', 'bilinmeyen', {}).ok, false);
});
