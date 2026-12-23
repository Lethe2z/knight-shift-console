'use strict';
/* Ortak beceri (skill) deposu: ana süreç yöneticisi.
   - Depo adresi ve katkı adı ayardan gelir (userData\skill-config.json); kodda sabit depo yoktur.
   - Paket, deponun yerel kopyasında `skills/<ad>/` altına yazılır ve YALNIZCA kullanıcıya özgü `skills/<katkı>` dalına gönderilir.
   - main/master'a doğrudan gönderme yolu yoktur; zorlanmış (force) gönderme de yoktur. main'e birleştirme GitHub tarafında
     (dal koruması / CODEOWNERS) depo sahibine bırakılır: bkz. docs/SKILL-REPO.tr.md.
   - Parola/anahtar istenmez ya da yazılmaz: yalnızca makinedeki mevcut git/gh oturumu kullanılır. */
const { tr } = require('../shared/i18n');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const JS = require('./json-store');
const SU = require('../shared/skill-utils');

const GIT_TIMEOUT = 120000;

function defaultRun(args, opts) {
  return new Promise((resolve) => {
    execFile('git', args, {
      cwd: opts && opts.cwd, windowsHide: true, timeout: GIT_TIMEOUT, maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') + (err && !stderr ? String(err.message || '') : '') });
    });
  });
}

// Savunma katmanı: gönderme komutu yalnızca "HEAD:refs/heads/skills/<ad>" olabilir; force ve main/master yok.
function guardArgs(args) {
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) throw new Error(tr('Geçersiz komut'));
  if (args.some((a) => /^--?f(orce)?(-with-lease)?(=|$)/.test(a) || a === '+' || /^\+/.test(a))) throw new Error(tr('Zorlamalı işlem yasak'));
  if (args[0] === 'push') {
    const spec = args[args.length - 1];
    const m = /^HEAD:refs\/heads\/(skills\/[a-z0-9-]+)$/.exec(spec || '');
    if (args.length !== 3 || args[1] !== 'origin' || !m || !SU.isSafeBranch(m[1])) throw new Error(tr('Yalnızca kendi katkı dalına gönderilebilir'));
  }
  if (args[0] === 'remote' || args[0] === 'config') throw new Error(tr('Yapılandırma komutu yasak'));
  return args;
}

function createSkillMain(deps) {
  const { dir } = deps;
  const run = deps.run || defaultRun;
  const cfgFile = path.join(dir, 'skill-config.json');
  const staged = new Map(); // stageId -> [{rel, text}]
  let cfg = readCfg();

  function readCfg() {
    const r = JS.readJson(cfgFile, null);
    const o = r && typeof r === 'object' ? r : {};
    return {
      repoUrl: typeof o.repoUrl === 'string' ? o.repoUrl.slice(0, 200) : '',
      contributor: typeof o.contributor === 'string' ? o.contributor.slice(0, SU.LIMITS.contributor) : '',
    };
  }
  function status() {
    const repo = SU.parseRepoUrl(cfg.repoUrl);
    const br = SU.branchFor(cfg.contributor);
    return {
      repoUrl: cfg.repoUrl, contributor: cfg.contributor,
      connected: repo.ok, repoName: repo.ok ? repo.owner + '/' + repo.repo : '',
      branch: br.ok ? br.branch : '',
      reason: repo.ok ? (br.ok ? '' : br.error) : (repo.empty ? tr('Depo bağlı değil. Depo adresini ve katkı adını gir.') : repo.error),
    };
  }
  function setConfig(c) {
    const o = c && typeof c === 'object' ? c : {};
    const url = typeof o.repoUrl === 'string' ? o.repoUrl.trim() : '';
    const who = typeof o.contributor === 'string' ? o.contributor.trim() : '';
    if (url) {
      const p = SU.parseRepoUrl(url);
      if (!p.ok) return { ok: false, error: p.error };
    }
    if (who && !SU.branchFor(who).ok) return { ok: false, error: SU.branchFor(who).error };
    cfg = { repoUrl: url, contributor: who ? SU.slugify(who, SU.LIMITS.contributor) : '' };
    try { JS.writeJsonAtomic(cfgFile, cfg); } catch (e) { return { ok: false, error: tr('Ayar kaydedilemedi') }; }
    return { ok: true, status: status() };
  }

  // Seçilen dosyalar (metin) bellekte tutulur; renderer yalnızca kimlik ve özet görür.
  function stage(files) {
    const list = Array.isArray(files) ? files.slice(0, SU.LIMITS.files) : [];
    const id = 'st' + crypto.randomBytes(5).toString('hex');
    staged.set(id, list.map((f) => ({ rel: f.rel, text: f.text })));
    if (staged.size > 5) staged.delete(staged.keys().next().value);
    return { id, files: list.map((f) => ({ rel: f.rel, size: f.text.length })) };
  }

  async function git(args, cwd) {
    guardArgs(args);
    return run(args, { cwd });
  }
  const fail = (error, state, extra) => ({ ok: false, error, state: state || 'error', ...(extra || {}) });
  function failFromGit(r) {
    const k = SU.classifyGitError(r.stderr);
    if (k === 'login') return fail(SU.LOGIN_GUIDE, 'login');
    if (k === 'identity') return fail(SU.IDENTITY_GUIDE, 'identity');
    if (k === 'protected') return fail(tr('Bu dala doğrudan yazılamıyor; depo sahibiyle konuş.'), 'protected');
    return fail(tr('Gönderilemedi. Depo adresini ve bağlantını kontrol et.'), 'error');
  }

  async function publish(input) {
    const st = status();
    if (!st.connected) return fail(st.reason || tr('Depo bağlı değil.'), 'no-repo');
    if (!st.branch) return fail(st.reason, 'no-branch');
    const i = input && typeof input === 'object' ? input : {};
    const extra = typeof i.stageId === 'string' && staged.has(i.stageId) ? staged.get(i.stageId) : [];
    const pkg = SU.buildPackage({ name: i.name, description: i.description, body: i.body, files: extra });
    if (!pkg.ok) return fail(pkg.error, 'invalid');
    const branch = st.branch;
    if (!SU.isSafeBranch(branch)) return fail(tr('Dal adı geçersiz.'), 'no-branch');

    const hash = crypto.createHash('sha1').update(cfg.repoUrl).digest('hex').slice(0, 8);
    const repoDir = path.join(dir, 'skill-repo-' + hash);
    try {
      if (!fs.existsSync(path.join(repoDir, '.git'))) {
        fs.mkdirSync(dir, { recursive: true });
        const c = await git(['clone', '--no-tags', '--', cfg.repoUrl, repoDir], dir);
        if (c.code !== 0) return failFromGit(c);
      }
      const f = await git(['fetch', 'origin', '--prune'], repoDir);
      if (f.code !== 0) return failFromGit(f);

      let base = '';
      for (const ref of ['refs/remotes/origin/' + branch, 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/remotes/origin/master']) {
        const v = await git(['rev-parse', '--verify', '--quiet', ref], repoDir);
        if (v.code === 0 && v.stdout.trim()) { base = ref; break; }
      }
      const co = base ? await git(['checkout', '-q', '-B', branch, base], repoDir) : await git(['checkout', '-q', '--orphan', branch], repoDir);
      if (co.code !== 0) return failFromGit(co);

      const skillDir = path.join(repoDir, 'skills', pkg.slug);
      if (!path.resolve(skillDir).startsWith(path.resolve(repoDir, 'skills') + path.sep)) return fail(tr('Geçersiz yol'));
      fs.rmSync(skillDir, { recursive: true, force: true });
      for (const f2 of pkg.files) {
        const abs = path.resolve(skillDir, ...f2.rel.split('/'));
        if (!abs.startsWith(path.resolve(skillDir) + path.sep)) return fail(tr('Geçersiz dosya yolu'));
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, f2.text, 'utf8');
      }
      const rel = 'skills/' + pkg.slug;
      const ad = await git(['add', '-A', '--', rel], repoDir);
      if (ad.code !== 0) return failFromGit(ad);
      const sts = await git(['status', '--porcelain', '--', rel], repoDir);
      if (sts.code === 0 && !sts.stdout.trim()) return { ok: true, state: 'unchanged', slug: pkg.slug, branch, message: tr('Bu beceri zaten güncel; değişiklik yok.') };
      const cm = await git(['commit', '-q', '-m', tr('Beceri: ') + pkg.slug, '--', rel], repoDir);
      if (cm.code !== 0) return failFromGit(cm);
      const ps = await git(['push', 'origin', 'HEAD:refs/heads/' + branch], repoDir);
      if (ps.code !== 0) return failFromGit(ps);
      return { ok: true, state: 'sent', slug: pkg.slug, branch, files: pkg.files.length, message: '"' + pkg.slug + tr('" becerisi katkı dalına gönderildi. Ana koleksiyona eklemeyi depo sahibi onaylar.') };
    } catch (e) {
      return fail(tr('İşlem tamamlanamadı: ') + String(e && e.message ? e.message : e).slice(0, 120));
    }
  }

  // Kullanıcının seçtiği dosya/klasörü okur (yalnızca küçük, güvenli adlı metin dosyaları). Atlananlar sayılır.
  function readPicked(paths, isFolder) {
    const out = [];
    let skipped = 0;
    const addFile = (abs, rel) => {
      try {
        const stt = fs.statSync(abs);
        const safe = SU.safeRel(rel);
        if (!stt.isFile() || stt.size > SU.LIMITS.fileBytes || !safe || out.length >= SU.LIMITS.files) { skipped++; return; }
        const text = fs.readFileSync(abs, 'utf8');
        if (text.includes('\u0000')) { skipped++; return; }
        out.push({ rel: safe, text });
      } catch (e) { skipped++; }
    };
    const walk = (root, sub, depth) => {
      if (depth > 3) return;
      let ents = [];
      try { ents = fs.readdirSync(path.join(root, sub), { withFileTypes: true }); } catch (e) { return; }
      for (const en of ents) {
        if (en.name.startsWith('.') || en.name === 'node_modules') { skipped++; continue; }
        const rel = sub ? sub + '/' + en.name : en.name;
        if (en.isDirectory()) walk(root, rel, depth + 1);
        else if (en.isFile()) addFile(path.join(root, rel), rel);
      }
    };
    for (const p of (Array.isArray(paths) ? paths : []).slice(0, 50)) {
      if (typeof p !== 'string') continue;
      if (isFolder) walk(p, '', 0);
      else addFile(p, path.basename(p));
    }
    // SKILL.md zaten arayüzden üretilir; seçimde gelirse atlanır.
    const kept = out.filter((f) => f.rel.toLowerCase() !== 'skill.md');
    skipped += out.length - kept.length;
    return { files: kept, skipped };
  }

  return { status, setConfig, stage, publish, readPicked };
}

module.exports = { createSkillMain, guardArgs };
