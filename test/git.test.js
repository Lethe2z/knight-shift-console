'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const G = require('../src/shared/git-utils');
const { createGitMain } = require('../src/main/git-main');

test('parseGhAuth: giriş yapılı / yapılmamış / gh yok', () => {
  assert.deepEqual(G.parseGhAuth('github.com\n  ✓ Logged in to github.com account deniz-ornek (keyring)', 0, true), { state: 'in', user: 'deniz-ornek' });
  assert.deepEqual(G.parseGhAuth('Logged in to github.com as abc-1', 0, true), { state: 'in', user: 'abc-1' });
  assert.equal(G.parseGhAuth('You are not logged into any GitHub hosts.', 1, true).state, 'out');
  assert.equal(G.parseGhAuth('', 1, false).state, 'missing');
});
test('parseStatus: dal, ileri/geri, yeni, yeniden adlandırma', () => {
  const s = G.parseStatus('## main...origin/main [ahead 2, behind 1]\0 M a.js\0?? b.txt\0R  new.js\0old.js\0A  c.js\0 D d.js\0');
  assert.equal(s.branch, 'main'); assert.equal(s.upstream, 'origin/main'); assert.equal(s.ahead, 2); assert.equal(s.behind, 1);
  assert.deepEqual(s.files.map((f) => [f.path, f.kind, f.staged]), [['a.js', 'modified', false], ['b.txt', 'new', false], ['new.js', 'renamed', true], ['c.js', 'added', true], ['d.js', 'deleted', false]]);
  assert.equal(G.parseStatus('## No commits yet on main\0').branch, 'main');
});
test('parseDiff: ekleme/silme/bağlam, satır numaraları, istatistik, üstbilgi meta', () => {
  const d = G.parseDiff('diff --git a/a.js b/a.js\nindex 1..2 100644\n--- a/a.js\n+++ b/a.js\n@@ -1,2 +1,2 @@\n x\n-old\n+new\n');
  assert.equal(d.files[0].name, 'a.js');
  assert.deepEqual(d.files[0].lines.map((l) => l.t), ['meta', 'meta', 'meta', 'hunk', 'ctx', 'del', 'add']);
  assert.deepEqual(G.diffStat(d), { files: 1, add: 1, del: 1 });
  const add = d.files[0].lines.find((l) => l.t === 'add');
  assert.equal(add.b, 2);
  const big = G.parseDiff('diff --git a/x b/x\n@@ -1 +1 @@\n' + '+a\n'.repeat(G.LIMITS.diffLines + 10));
  assert.equal(big.truncated, true);
});
test('parseLog ve parseRepoList', () => {
  const l = G.parseLog('a'.repeat(40) + '\x1fabcdefg\x1fAda\x1f2026-12-23\x1fİlk\x1e\n' + 'b'.repeat(40) + '\x1fbbbbbbb\x1fAda\x1f2026-12-22\x1fİkinci\x1e');
  assert.equal(l.length, 2); assert.equal(l[1].subject, 'İkinci');
  const r = G.parseRepoList(JSON.stringify([{ name: 'a', owner: { login: 'deniz-ornek' }, isPrivate: true, description: 'x\ny' }, { name: '../x', owner: { login: 'o' } }, 5]));
  assert.equal(r.length, 1); assert.equal(r[0].isPrivate, true); assert.equal(r[0].desc, 'x y');
  assert.deepEqual(G.parseRepoList('bozuk'), []);
});
test('guardArgs / guardGh: zorla itme, silme, yapılandırma, public, token yasak', () => {
  for (const bad of [['push', '--force'], ['push', '-f'], ['push', 'origin', '+main'], ['push', 'origin', ':main'], ['push', '--delete', 'x'], ['commit', '--amend'], ['commit', '--no-verify'], ['config', 'x', 'y'], ['remote', 'add', 'o', 'u'], ['reset', '--hard'], ['branch', '-D', 'x'], ['status', '-c', 'core.x=1']]) {
    assert.equal(G.guardArgs(bad).ok, false, bad.join(' '));
  }
  assert.equal(G.guardArgs(['push', '--set-upstream', 'origin', 'main']).ok, true);
  assert.equal(G.guardGh(['repo', 'create', 'x', '--public']).ok, false);
  assert.equal(G.guardGh(['auth', 'login', '--with-token']).ok, false);
  assert.equal(G.guardGh(['auth', 'token']).ok, false);
  assert.equal(G.guardGh(['repo', 'create', 'x', '--private']).ok, true);
});
test('argsCommit: boş mesaj, yol kaçışı, dosya yok reddedilir; argümanlar dizi', () => {
  assert.ok(G.argsCommit(['a.js'], '  ').error);
  assert.ok(G.argsCommit(['../x'], 'm').error);
  assert.ok(G.argsCommit(['-rf'], 'm').error);
  assert.ok(G.argsCommit([], 'm').error);
  const ok = G.argsCommit(['a b.js'], 'mesaj');
  assert.deepEqual(ok.steps, [['add', '--', 'a b.js'], ['commit', '-m', 'mesaj']]);
  assert.deepEqual(G.argsCreateRepo('', 'iyi-ad', 'd', 'C:/x').args.slice(0, 4), ['repo', 'create', 'iyi-ad', '--private']);
  assert.ok(G.argsCreateRepo('', 'kötü ad', '', 'C:/x').error);
  assert.ok(G.argsCreateRepo('', 'x.git', '', 'C:/x').error);
});
test('safeDirText: kabuk karakterleri reddedilir', () => {
  assert.equal(G.safeDirText('C:\\Users\\a\\proje'), true);
  for (const b of ['C:\\a&calc', 'C:\\a"b', 'C:\\a%x%', 'rel/yol', 'C:\\a|b', '']) assert.equal(G.safeDirText(b), false, b);
});

// ---- ana süreç, sahte exec ----
function mk(extra) {
  const calls = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcgit-'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dcwork-'));
  let t = 1000;
  const exec = async (file, args, opts) => {
    calls.push([file, args, opts && opts.cwd]);
    if (extra && extra.exec) { const r = extra.exec(file, args, opts); if (r) return r; }
    if (file === 'git' && args[0] === '--version') return { code: 0, stdout: 'git version 2', stderr: '' };
    if (file === 'git' && args[0] === 'rev-parse') return { code: 0, stdout: 'true\n', stderr: '' };
    if (file === 'git' && args[0] === 'status') return { code: 0, stdout: '## main...origin/main [ahead 1]\0 M a.js\0', stderr: '' };
    if (file === 'gh' && args[0] === 'auth') return { code: 0, stdout: '', stderr: '✓ Logged in to github.com account deniz-ornek (keyring)' };
    return { code: 0, stdout: '', stderr: '' };
  };
  const terms = [];
  const gm = createGitMain({ dir, exec, terminal: (a, c) => { terms.push([a, c]); return true; }, now: () => t });
  return { gm, calls, dir, work, terms, tick: (ms) => { t += ms; } };
}
const writes = (calls) => calls.filter(([f, a]) => (f === 'git' && ['add', 'commit', 'push', 'init'].includes(a[0])) || (f === 'gh' && a[0] === 'repo' && a[1] === 'create'));

test('izinsiz yazma: grant yoksa hiçbir yazan komut çalışmaz', async () => {
  const { gm, calls, work } = mk();
  const q = { dir: work, files: ['a.js'], message: 'm' };
  assert.equal((await gm.doWrite('commit', q, undefined)).state, 'no-grant');
  assert.equal((await gm.doWrite('push', { dir: work }, 'uydurma')).state, 'no-grant');
  assert.equal((await gm.doWrite('create', { parent: work, name: 'x' }, '')).state, 'no-grant');
  assert.equal(writes(calls).length, 0);
});
test('commit: hazırla -> onay -> uygula; izin tek kullanımlık, içeriğe bağlı, süreli', async () => {
  const { gm, calls, work, tick } = mk();
  const q = { dir: work, files: ['a.js'], message: 'Düzeltme' };
  const p = await gm.prepare('commit', q);
  assert.ok(p.ok && p.grantId && p.steps.length >= 3);
  assert.equal(writes(calls).length, 0, 'hazırlama yazmaz');
  assert.equal((await gm.doWrite('commit', Object.assign({}, q, { message: 'başka' }), p.grantId)).state, 'no-grant', 'içerik değişti');
  const p2 = await gm.prepare('commit', q);
  assert.ok((await gm.doWrite('commit', q, p2.grantId)).ok);
  assert.deepEqual(writes(calls).map(([f, a]) => a.slice(0, 2).join(' ')), ['add --', 'commit -m']);
  assert.equal((await gm.doWrite('commit', q, p2.grantId)).state, 'no-grant', 'tek kullanım');
  const p3 = await gm.prepare('commit', q); tick(11 * 60 * 1000);
  assert.equal((await gm.doWrite('commit', q, p3.grantId)).state, 'no-grant', 'süre doldu');
});
test('push: yalnız normal itme; zorla/+refspec yok; upstream yoksa --set-upstream', async () => {
  const { gm, calls, work } = mk();
  const p = await gm.prepare('push', { dir: work });
  assert.ok(p.ok && p.steps.some((s) => /zorla itme/i.test(s)));
  assert.ok((await gm.doWrite('push', { dir: work }, p.grantId)).ok);
  const pushes = calls.filter(([f, a]) => f === 'git' && a[0] === 'push');
  assert.equal(pushes.length, 1);
  assert.ok(!pushes[0][1].some((a) => /force|^\+|^-f$/.test(a)));
});
test('depo yarat: varsayılan ÖZEL, --public yok, klasör+README+ilk commit; izinsiz hiçbiri', async () => {
  const { gm, calls, work } = mk();
  const q = { parent: work, name: 'yeni-proje', desc: 'deneme' };
  const p = await gm.prepare('create', q);
  assert.ok(p.ok); assert.ok(p.steps.some((s) => /ÖZEL/.test(s)));
  assert.equal(writes(calls).length, 0);
  assert.equal(fs.existsSync(path.join(work, 'yeni-proje')), false, 'hazırlama klasör açmaz');
  const r = await gm.doWrite('create', q, p.grantId);
  assert.ok(r.ok, r.error);
  assert.ok(fs.existsSync(path.join(work, 'yeni-proje', 'README.md')));
  const gc = calls.find(([f, a]) => f === 'gh' && a[1] === 'create');
  assert.ok(gc[1].includes('--private') && !gc[1].includes('--public'));
  assert.equal(r.owner, 'deniz-ornek');
  assert.ok((await gm.prepare('create', { parent: work, name: 'yeni-proje' })).error, 'var olan klasör');
  assert.ok((await gm.prepare('create', { parent: work, name: '../kac' })).error);
});
test('durum: gh yok -> missing + ajan talimatı; giriş yok -> out; gh yoksa login talimat döner', async () => {
  const a = mk({ exec: (f, args) => (f === 'gh' ? { code: 1, stdout: '', stderr: '', missing: true } : null) });
  const st = await a.gm.status();
  assert.equal(st.auth, 'missing'); assert.match(st.instruction, /winget/); assert.ok(!/token\s*=|ghp_/.test(st.instruction));
  const lg = await a.gm.login();
  assert.equal(lg.ok, false); assert.match(lg.instruction, /gh auth login/);
  const b = mk({ exec: (f, args) => (f === 'gh' && args[0] === 'auth' ? { code: 1, stdout: '', stderr: 'You are not logged into any GitHub hosts.' } : null) });
  assert.equal((await b.gm.status()).auth, 'out');
  const c = mk();
  assert.equal((await c.gm.status()).user, 'deniz-ornek');
  const l2 = await c.gm.login();
  assert.ok(l2.ok); assert.deepEqual(c.terms[0][0], ['gh', 'auth', 'login', '--web', '--hostname', 'github.com']);
});
test('konsol: kutu kapalıyken açılmaz; açıkken ve git varken depo klasöründe; git yoksa talimat', async () => {
  const a = mk();
  assert.equal((await a.gm.openConsole(a.work)).ok, false);
  a.gm.setConsole(true);
  assert.ok((await a.gm.openConsole(a.work)).ok);
  assert.equal(a.terms[0][1], a.work);
  const b = mk({ exec: (f, args) => (f === 'git' && args[0] === '--version' ? { code: 1, stdout: '', stderr: '', missing: true } : null) });
  b.gm.setConsole(true);
  const r = await b.gm.openConsole(b.work);
  assert.equal(r.ok, false); assert.match(r.instruction, /Git\.Git/);
});
test('kaynak güvenliği: token okuma yok, kabuk yok, innerHTML yok', () => {
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'src/main/git-main.js'), 'utf8');
  assert.ok(!/shell:\s*true/.test(main));
  assert.ok(!/auth['"],\s*['"]token|--with-token|GH_TOKEN|GITHUB_TOKEN/.test(main));
  for (const f of ['src/ui/git/git-ui.js']) {
    const p = path.join(root, f);
    if (fs.existsSync(p)) assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML\(|\beval\(/.test(fs.readFileSync(p, 'utf8')), f);
  }
});
