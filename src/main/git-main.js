'use strict';
/* Git sekmesi: ana süreç yöneticisi.
   - Giriş GitHub CLI ile (`gh auth login --web`) kullanıcının KENDİ terminalinde yapılır; uygulama token görmez, okumaz, saklamaz.
   - Yalnız okuma işlemleri (durum, diff, geçmiş, depo listesi) doğrudan çalışır.
   - Yazan her işlem (commit, push, depo yaratma) iki adımlıdır: prepare -> {grantId, steps} (hiçbir şey yazılmaz);
     kullanıcı onay penceresinde "İzin veriyorum" derse do(grantId) çalışır. İzin tek kullanımlık, içeriğe bağlı, 10 dk geçerli.
   - Komutlar daima argüman dizisidir (kabuk yok); zorla itme, dal silme, yapılandırma değiştirme yoktur.
   - Varsayılan depo görünürlüğü ÖZEL; herkese açık depo bu arayüzden açılmaz. */
const { tr } = require('../shared/i18n');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const JS = require('./json-store');
const { IS_WIN, openPosixTerminal } = require('./os-utils');
const G = require('../shared/git-utils');

const TIMEOUT = 120000;
const GRANT_TTL = 10 * 60 * 1000;

function defaultExec(file, args, opts) {
  return new Promise((resolve) => {
    execFile(file, args, {
      cwd: opts && opts.cwd, windowsHide: true, timeout: TIMEOUT, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', GIT_PAGER: 'cat', LC_ALL: 'C' },
    }, (err, stdout, stderr) => {
      const missing = !!err && err.code === 'ENOENT';
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), missing });
    });
  });
}
// Gerçek terminal penceresi (kullanıcı görür, kendisi yazar). Açılamazsa false.
function defaultTerminal(cmdArgs, cwd) {
  try {
    if (!IS_WIN) return openPosixTerminal(cmdArgs, cwd);
    const p = spawn('cmd.exe', ['/c', 'start', 'Knight Shift Git', ...(cwd ? ['/D', cwd] : []), 'cmd.exe', '/k', ...cmdArgs], { windowsHide: false, detached: true, stdio: 'ignore' });
    p.on('error', () => {});
    p.unref();
    return true;
  } catch (e) { return false; }
}

function createGitMain(deps) {
  const { dir } = deps;
  const exec = deps.exec || defaultExec;
  const terminal = deps.terminal || defaultTerminal;
  const now = deps.now || Date.now;
  const fsx = deps.fs || fs;
  const cfgFile = path.join(dir, 'git-config.json');
  const grants = new Map();
  let cache = { gh: null, git: null };

  const readCfg = () => {
    const o = JS.readJson(cfgFile, null);
    const list = o && Array.isArray(o.repos) ? o.repos : [];
    return {
      repos: list.filter((r) => r && G.validRepoName(r.name) && /^[A-Za-z0-9-]{1,39}$/.test(r.owner || '') && typeof r.dir === 'string' && G.safeDirText(r.dir)).slice(0, G.LIMITS.repos)
        .map((r) => ({ owner: r.owner, name: r.name, dir: r.dir })),
      console: !!(o && o.console === true),
    };
  };
  let cfg = readCfg();
  const saveCfg = () => { try { JS.writeJsonAtomic(cfgFile, cfg); } catch (e) { /* yoksay */ } };

  const git = (args, cwd) => { const ok = G.guardArgs(args); return ok.ok ? exec('git', args, { cwd }) : Promise.resolve({ code: 1, stdout: '', stderr: ok.error, missing: false }); };
  const gh = (args, cwd) => { const ok = G.guardGh(args); return ok.ok ? exec('gh', args, { cwd }) : Promise.resolve({ code: 1, stdout: '', stderr: ok.error, missing: false }); };

  // ---- kimlik / araçlar ----
  async function status() {
    const v = await exec('git', ['--version'], {});
    const gitOk = !v.missing && v.code === 0;
    const a = await exec('gh', ['auth', 'status', '--hostname', 'github.com'], {});
    const auth = G.parseGhAuth(a.stdout + '\n' + a.stderr, a.code, !a.missing);
    cache = { gh: !a.missing, git: gitOk };
    return {
      git: gitOk, gh: !a.missing, auth: auth.state, user: auth.user, console: cfg.console,
      instruction: !gitOk || a.missing ? G.agentInstruction({ git: !gitOk, gh: a.missing }) : '',
    };
  }
  // Giriş: gerçek terminalde `gh auth login --web`. Uygulama çıktıyı okumaz.
  async function login() {
    const a = await exec('gh', ['--version'], {});
    if (a.missing) return { ok: false, error: tr('GitHub CLI (gh) yüklü değil.'), instruction: G.agentInstruction({ git: false, gh: true }) };
    const ok = terminal(['gh', 'auth', 'login', '--web', '--hostname', 'github.com'], '');
    return ok ? { ok: true } : { ok: false, error: tr('Terminal açılamadı. Kendi terminalinde şunu çalıştır: gh auth login --web') };
  }

  // ---- okuma ----
  async function repos() {
    const r = await gh(['repo', 'list', '--json', 'name,owner,isPrivate,description,updatedAt', '--limit', '60']);
    if (r.missing) return { ok: false, error: tr('GitHub CLI (gh) yüklü değil.') };
    if (r.code !== 0) return { ok: false, error: tr('Depo listesi alınamadı. Önce giriş yapıldığından emin ol.') };
    const list = G.parseRepoList(r.stdout);
    const dirs = new Map(cfg.repos.map((x) => [x.owner + '/' + x.name, x.dir]));
    return { ok: true, repos: list.map((x) => Object.assign(x, { dir: dirs.get(x.owner + '/' + x.name) || '' })) };
  }
  async function isRepoDir(d) {
    if (!G.safeDirText(d)) return false;
    try { if (!fsx.statSync(d).isDirectory()) return false; } catch (e) { return false; }
    const r = await git(['rev-parse', '--is-inside-work-tree'], d);
    return r.code === 0 && /true/.test(r.stdout);
  }
  async function link(owner, name, d) {
    if (!/^[A-Za-z0-9-]{1,39}$/.test(String(owner)) || !G.validRepoName(name)) return { ok: false, error: tr('Geçersiz depo.') };
    if (!(await isRepoDir(d))) return { ok: false, error: tr('Bu klasör bir git deposu değil.') };
    cfg.repos = cfg.repos.filter((x) => !(x.owner === owner && x.name === name)).concat([{ owner, name, dir: d }]).slice(-G.LIMITS.repos);
    saveCfg();
    return { ok: true };
  }
  async function repoStatus(d) {
    if (!(await isRepoDir(d))) return { ok: false, error: tr('Klasör bir git deposu değil.') };
    const r = await git(G.argsStatus(), d);
    if (r.code !== 0) return { ok: false, error: tr('Durum okunamadı.') };
    return { ok: true, status: G.parseStatus(r.stdout) };
  }
  async function diff(d, file, staged) {
    if (!(await isRepoDir(d))) return { ok: false, error: tr('Klasör bir git deposu değil.') };
    if (file && !G.safeRel(file)) return { ok: false, error: tr('Geçersiz dosya yolu.') };
    const r = await git(G.argsDiff(file || '', staged === true), d);
    if (r.code !== 0) return { ok: false, error: tr('Diff okunamadı.') };
    const parsed = G.parseDiff(r.stdout);
    return { ok: true, diff: parsed, stat: G.diffStat(parsed) };
  }
  async function log(d) {
    if (!(await isRepoDir(d))) return { ok: false, error: tr('Klasör bir git deposu değil.') };
    const r = await git(G.argsLog(), d);
    return r.code === 0 ? { ok: true, commits: G.parseLog(r.stdout) } : { ok: true, commits: [] }; // henüz commit yoksa boş
  }

  // ---- izinler ----
  const hashOf = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');
  function newGrant(kind, payload) {
    for (const [id, gr] of grants) if (gr.exp < now()) grants.delete(id);
    const id = crypto.randomBytes(12).toString('hex');
    grants.set(id, { kind, h: hashOf(payload), exp: now() + GRANT_TTL });
    return id;
  }
  function takeGrant(id, kind, payload) {
    const gr = typeof id === 'string' ? grants.get(id) : null;
    if (!gr) return false;
    grants.delete(id); // tek kullanım
    return gr.kind === kind && gr.h === hashOf(payload) && gr.exp >= now();
  }
  const NO = { ok: false, state: 'no-grant', error: tr('İzin yok ya da süresi doldu; işlem yapılmadı.') };

  // ---- yazan işlemler: hazırla ----
  async function prepare(kind, p) {
    const q = p && typeof p === 'object' ? p : {};
    if (kind === 'commit') {
      if (!(await isRepoDir(q.dir))) return { ok: false, error: tr('Klasör bir git deposu değil.') };
      const a = G.argsCommit(q.files, q.message);
      if (a.error) return { ok: false, error: a.error };
      const payload = { dir: q.dir, files: q.files, message: G.validMessage(q.message).value };
      return { ok: true, grantId: newGrant('commit', payload), steps: G.commitSteps(q.dir, payload.files, payload.message) };
    }
    if (kind === 'push') {
      if (!(await isRepoDir(q.dir))) return { ok: false, error: tr('Klasör bir git deposu değil.') };
      const st = await repoStatus(q.dir);
      if (!st.ok) return st;
      if (!st.status.branch) return { ok: false, error: tr('Dal belirlenemedi.') };
      const payload = { dir: q.dir };
      const repoText = (cfg.repos.find((x) => x.dir === q.dir) || {}).name ? cfg.repos.find((x) => x.dir === q.dir).owner + '/' + cfg.repos.find((x) => x.dir === q.dir).name : '';
      return { ok: true, grantId: newGrant('push', payload), steps: G.pushSteps(q.dir, st.status.branch, repoText, st.status.ahead) };
    }
    if (kind === 'create') {
      const name = String(q.name || '').trim();
      if (!G.validRepoName(name)) return { ok: false, error: tr('Depo adı yalnız harf, rakam, nokta, tire ve alt çizgi içerebilir.') };
      if (!G.safeDirText(q.parent)) return { ok: false, error: tr('Geçersiz klasör.') };
      try { if (!fsx.statSync(q.parent).isDirectory()) throw new Error('x'); } catch (e) { return { ok: false, error: tr('Üst klasör bulunamadı.') }; }
      const target = path.join(q.parent, name);
      if (fsx.existsSync(target)) return { ok: false, error: tr('Bu adla bir klasör zaten var: ') + target };
      const desc = String(q.desc || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, G.LIMITS.desc);
      const payload = { parent: q.parent, name, desc, readme: q.readme !== false };
      return { ok: true, grantId: newGrant('create', payload), steps: G.createSteps(q.parent, name, q.owner || '', payload.readme, desc) };
    }
    return { ok: false, error: tr('Bilinmeyen işlem.') };
  }

  // ---- yazan işlemler: uygula (izin zorunlu) ----
  async function commit(q, grantId) {
    const a = G.argsCommit(q.files, q.message);
    if (a.error) return { ok: false, error: a.error };
    const payload = { dir: q.dir, files: q.files, message: G.validMessage(q.message).value };
    if (!takeGrant(grantId, 'commit', payload)) return NO;
    for (const args of a.steps) {
      const r = await git(args, q.dir);
      if (r.code !== 0) return { ok: false, error: tr('Commit yapılamadı: ') + (r.stderr.split('\n')[0] || tr('bilinmeyen hata')) };
    }
    return { ok: true };
  }
  async function push(q, grantId) {
    if (!takeGrant(grantId, 'push', { dir: q.dir })) return NO;
    const st = await repoStatus(q.dir);
    if (!st.ok) return st;
    const r = await git(G.argsPush(st.status.upstream ? '' : st.status.branch), q.dir);
    if (r.code !== 0) return { ok: false, error: tr('Gönderilemedi: ') + (r.stderr.split('\n').filter(Boolean).pop() || tr('bilinmeyen hata')) };
    return { ok: true };
  }
  async function create(q, grantId) {
    const name = String(q.name || '').trim();
    const desc = String(q.desc || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, G.LIMITS.desc);
    const payload = { parent: q.parent, name, desc, readme: q.readme !== false };
    if (!G.validRepoName(name) || !G.safeDirText(q.parent)) return { ok: false, error: tr('Geçersiz ad ya da klasör.') };
    if (!takeGrant(grantId, 'create', payload)) return NO;
    const target = path.join(q.parent, name);
    if (fsx.existsSync(target)) return { ok: false, error: tr('Bu adla bir klasör zaten var.') };
    try { fsx.mkdirSync(target); } catch (e) { return { ok: false, error: tr('Klasör oluşturulamadı.') }; }
    let r = await git(['init', '-b', 'main'], target);
    if (r.code !== 0) return { ok: false, error: tr('git init başarısız.') };
    if (payload.readme) {
      try { fsx.writeFileSync(path.join(target, 'README.md'), '# ' + name + '\n' + (desc ? '\n' + desc + '\n' : '')); } catch (e) { return { ok: false, error: tr('README yazılamadı.') }; }
      for (const args of [['add', '--', 'README.md'], ['commit', '-m', tr('İlk commit')]]) {
        r = await git(args, target);
        if (r.code !== 0) return { ok: false, error: tr('İlk commit yapılamadı: ') + (r.stderr.split('\n')[0] || '') + tr(' (git kullanıcı adı/e-postası tanımlı mı?)') };
      }
    }
    const ca = G.argsCreateRepo('', name, desc, target);
    if (ca.error) return { ok: false, error: ca.error };
    r = await gh(ca.args, target);
    if (r.code !== 0) return { ok: false, error: tr('GitHub\'da depo açılamadı: ') + (r.stderr.split('\n').filter(Boolean).pop() || tr('giriş yapılı mı?')), dir: target };
    const a = await exec('gh', ['auth', 'status', '--hostname', 'github.com'], {});
    const user = G.parseGhAuth(a.stdout + '\n' + a.stderr, a.code, !a.missing).user;
    let warn = '';
    if (payload.readme) {
      const pr = await git(G.argsPush('main'), target);
      if (pr.code !== 0) warn = tr('Depo açıldı ama ilk commit gönderilemedi; Git sekmesinden "GitHub\'a gönder" ile tekrar dene.');
    }
    if (user) { cfg.repos = cfg.repos.filter((x) => !(x.owner === user && x.name === name)).concat([{ owner: user, name, dir: target }]); saveCfg(); }
    return { ok: true, dir: target, owner: user, name, desc, warn };
  }
  async function doWrite(kind, q, grantId) {
    const p = q && typeof q === 'object' ? q : {};
    if (kind === 'commit') return commit(p, grantId);
    if (kind === 'push') return push(p, grantId);
    if (kind === 'create') return create(p, grantId);
    return { ok: false, error: tr('Bilinmeyen işlem.') };
  }

  // ---- Git konsolu ----
  function setConsole(on) { cfg.console = on === true; saveCfg(); return { ok: true, console: cfg.console }; }
  async function openConsole(d) {
    if (!cfg.console) return { ok: false, error: tr('Git konsolu kapalı. Önce kutuyu işaretle.') };
    const v = await exec('git', ['--version'], {});
    if (v.missing || v.code !== 0) return { ok: false, error: tr('Git yüklü değil.'), instruction: G.agentInstruction({ git: true, gh: cache.gh === false }) };
    if (!(await isRepoDir(d))) return { ok: false, error: tr('Klasör bir git deposu değil.') };
    return terminal([], d) ? { ok: true } : { ok: false, error: tr('Terminal açılamadı.') };
  }

  return { status, login, repos, link, repoStatus, diff, log, prepare, doWrite, setConsole, openConsole, _cfg: () => cfg };
}

module.exports = { createGitMain };
