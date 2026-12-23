'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const SU = require('../src/shared/skill-utils');
const { createSkillMain, guardArgs } = require('../src/main/skill-main');

const good = { name: 'Kod Gözden Geçir', description: 'Kod değişikliklerini incelerken kullan.', body: 'Adım 1: diff oku.\nAdım 2: riskleri listele.' };

test('depo adresi: yalnızca GitHub; boşsa "bağlı değil"', () => {
  assert.equal(SU.parseRepoUrl('').empty, true);
  assert.equal(SU.parseRepoUrl('https://github.com/ornek/depo').ok, true);
  assert.equal(SU.parseRepoUrl('https://github.com/ornek/depo.git').repo, 'depo');
  assert.equal(SU.parseRepoUrl('git@github.com:ornek/depo.git').ok, true);
  for (const bad of ['http://github.com/a/b', 'https://evil.com/a/b', 'file:///c:/x', '--upload-pack=x', 'https://github.com/a/b; rm -rf', 'https://user:pw@github.com/a/b', 'https://github.com/-a/b']) {
    assert.equal(SU.parseRepoUrl(bad).ok, false, bad);
  }
});

test('katkı dalı kullanıcıya özgü; main/master olamaz', () => {
  assert.equal(SU.branchFor('Ayşe Yılmaz').branch, 'skills/ayse-yilmaz');
  assert.equal(SU.branchFor('main').ok, false);
  assert.equal(SU.branchFor('  ').ok, false);
  assert.equal(SU.isSafeBranch('skills/ayse'), true);
  assert.equal(SU.isSafeBranch('main'), false);
  assert.equal(SU.isSafeBranch('skills/main'), false);
  assert.equal(SU.isSafeBranch('skills/../main'), false);
});

test('paket: SKILL.md üretimi ve doğrulamalar', () => {
  const p = SU.buildPackage({ ...good, files: [{ rel: 'ornek/not.md', text: 'merhaba' }] });
  assert.equal(p.ok, true);
  assert.equal(p.slug, 'kod-gozden-gecir');
  assert.match(p.files[0].text, /^---\nname: kod-gozden-gecir\ndescription: /);
  assert.equal(p.files.length, 2);
  assert.equal(SU.buildPackage({ ...good, description: 'kısa' }).ok, false);
  assert.equal(SU.buildPackage({ ...good, body: 'x' }).ok, false);
  assert.equal(SU.buildPackage({ ...good, files: [{ rel: '../x.md', text: 'a' }] }).ok, false);
  assert.equal(SU.buildPackage({ ...good, files: [{ rel: 'a.exe', text: 'a' }] }).ok, false);
  assert.equal(SU.buildPackage({ ...good, files: [{ rel: 'a.txt', text: 'token = ghp_' + 'a'.repeat(30) }] }).ok, false);
  assert.equal(SU.buildPackage({ ...good, files: [{ rel: 'a.txt', text: 'x'.repeat(SU.LIMITS.fileBytes + 1) }] }).ok, false);
});

test('guardArgs: main\'e gönderme, zorlama ve yapılandırma komutları yasak', () => {
  assert.doesNotThrow(() => guardArgs(['push', 'origin', 'HEAD:refs/heads/skills/ayse']));
  for (const bad of [
    ['push', 'origin', 'HEAD:refs/heads/main'], ['push', 'origin', 'main'], ['push', '--force', 'origin', 'HEAD:refs/heads/skills/a'],
    ['push', 'origin', '+HEAD:refs/heads/skills/a'], ['push', '-f', 'origin', 'HEAD:refs/heads/skills/a'], ['push', 'origin', 'HEAD:refs/heads/skills/main'],
    ['remote', 'add', 'x', 'y'], ['config', 'x', 'y'],
  ]) assert.throws(() => guardArgs(bad), bad.join(' '));
});

function fakeGit(over) {
  const calls = [];
  const run = async (args, opts) => {
    calls.push(args);
    if (over && over[args[0]]) return over[args[0]](args, opts);
    if (args[0] === 'rev-parse') return { code: 0, stdout: 'abc\n', stderr: '' };
    if (args[0] === 'status') return { code: 0, stdout: '?? skills/x\n', stderr: '' };
    if (args[0] === 'clone') { fs.mkdirSync(path.join(args[args.length - 1], '.git'), { recursive: true }); }
    return { code: 0, stdout: '', stderr: '' };
  };
  return { run, calls };
}
function mk(over) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-skill-'));
  const g = fakeGit(over);
  return { dir, g, sk: createSkillMain({ dir, run: g.run }) };
}

test('depo yokken "bağlı değil"; ayar kalıcı', () => {
  const { dir, sk } = mk();
  assert.equal(sk.status().connected, false);
  return sk.publish(good).then((r) => {
    assert.equal(r.ok, false);
    assert.equal(r.state, 'no-repo');
    assert.equal(sk.setConfig({ repoUrl: 'https://evil.com/a/b', contributor: 'ayse' }).ok, false);
    assert.equal(sk.setConfig({ repoUrl: 'https://github.com/o/r', contributor: 'Ayşe' }).ok, true);
    const sk2 = createSkillMain({ dir, run: async () => ({ code: 0, stdout: '', stderr: '' }) });
    assert.equal(sk2.status().branch, 'skills/ayse');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('yayın: yalnızca kendi dalına gönderir, dosyalar skills/<ad> altına yazılır', async () => {
  const { dir, g, sk } = mk();
  sk.setConfig({ repoUrl: 'https://github.com/o/r', contributor: 'ayse' });
  const st = sk.stage([{ rel: 'ek.md', text: 'ek' }]);
  const r = await sk.publish({ ...good, stageId: st.id });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.branch, 'skills/ayse');
  const pushes = g.calls.filter((c) => c[0] === 'push');
  assert.equal(pushes.length, 1);
  assert.deepEqual(pushes[0], ['push', 'origin', 'HEAD:refs/heads/skills/ayse']);
  assert.ok(g.calls.every((c) => !c.some((a) => /force|^-f$/.test(a))));
  const repo = fs.readdirSync(dir).find((n) => n.startsWith('skill-repo-'));
  assert.ok(fs.existsSync(path.join(dir, repo, 'skills', 'kod-gozden-gecir', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(dir, repo, 'skills', 'kod-gozden-gecir', 'ek.md')));
  assert.doesNotMatch(r.message, /commit|push/i);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('giriş yoksa yönlendirme (parola istenmez); kimlik ve değişiklik yok durumları', async () => {
  let m = mk({ clone: async () => ({ code: 128, stdout: '', stderr: 'fatal: could not read Username for https://github.com' }) });
  m.sk.setConfig({ repoUrl: 'https://github.com/o/r', contributor: 'ayse' });
  let r = await m.sk.publish(good);
  assert.equal(r.state, 'login');
  assert.match(r.error, /gh auth login/);
  assert.doesNotMatch(r.error, /parola gir|şifre gir/i);
  m = mk({ commit: async () => ({ code: 128, stdout: '', stderr: 'Please tell me who you are' }) });
  m.sk.setConfig({ repoUrl: 'https://github.com/o/r', contributor: 'ayse' });
  assert.equal((await m.sk.publish(good)).state, 'identity');
  m = mk({ status: async () => ({ code: 0, stdout: '', stderr: '' }) });
  m.sk.setConfig({ repoUrl: 'https://github.com/o/r', contributor: 'ayse' });
  r = await m.sk.publish(good);
  assert.equal(r.state, 'unchanged');
  assert.equal(m.g.calls.some((c) => c[0] === 'push'), false);
});

test('readPicked: güvensiz adlar ve büyük dosyalar atlanır', () => {
  const { dir, sk } = mk();
  const f = path.join(dir, 'a.md'); fs.writeFileSync(f, 'merhaba');
  const exe = path.join(dir, 'b.exe'); fs.writeFileSync(exe, 'x');
  const r = sk.readPicked([f, exe], false);
  assert.equal(r.files.length, 1);
  assert.equal(r.skipped, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});
