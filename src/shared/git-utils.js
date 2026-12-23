'use strict';
// Git sekmesi: SAF mantık (DOM, ağ, işlem yok). Node'da module.exports, tarayıcıda window.DCGit.
// Kurallar: uygulama token görmez/saklamaz (giriş `gh auth login --web` ile kullanıcının terminalinde);
// komutlar HER ZAMAN argüman dizisidir (kabuk yok); yazan her işlem onay penceresinden geçer.
(function (g) {
  const LIMITS = Object.freeze({ msg: 500, files: 200, diffLines: 4000, logCount: 40, repos: 100, name: 100, desc: 350 });
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const str = (v) => (typeof v === 'string' ? v : '');

  // ---- gh auth status ----
  // Girdi: gh çıktısı (stdout + stderr birleşik), çıkış kodu, kurulu mu. Çıktı: {state:'missing'|'out'|'in', user}
  function parseGhAuth(out, code, installed) {
    if (installed === false) return { state: 'missing', user: '' };
    const t = str(out);
    const m = /Logged in to github\.com (?:account |as )([A-Za-z0-9-]{1,39})/i.exec(t);
    if (m && code === 0) return { state: 'in', user: m[1] };
    return { state: 'out', user: '' };
  }

  // ---- git status --porcelain=v1 -z -b ----
  function parseStatus(raw) {
    const parts = str(raw).split('\0');
    const res = { branch: '', upstream: '', ahead: 0, behind: 0, files: [] };
    let i = 0;
    if (parts[0] && parts[0].startsWith('## ')) {
      const head = parts[0].slice(3);
      i = 1;
      const m = /^(?:No commits yet on |Initial commit on )?(.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/.exec(head);
      if (m) {
        res.branch = m[1];
        res.upstream = m[2] || '';
        const inf = m[3] || '';
        const a = /ahead (\d+)/.exec(inf), b = /behind (\d+)/.exec(inf);
        res.ahead = a ? Number(a[1]) : 0;
        res.behind = b ? Number(b[1]) : 0;
      }
    }
    for (; i < parts.length; i++) {
      const e = parts[i];
      if (!e || e.length < 4) continue;
      const x = e[0], y = e[1];
      let p = e.slice(3);
      if (x === 'R' || x === 'C') i++; // yeniden adlandırmada eski yol sonraki girdidir
      const untracked = x === '?' && y === '?';
      const ignored = x === '!' && y === '!';
      if (ignored) continue;
      res.files.push({
        path: p, x, y, untracked,
        staged: !untracked && x !== ' ',
        unstaged: untracked || y !== ' ',
        kind: untracked ? 'new' : (x === 'D' || y === 'D') ? 'deleted' : (x === 'A') ? 'added' : (x === 'R') ? 'renamed' : 'modified',
      });
      if (res.files.length >= LIMITS.files) break;
    }
    return res;
  }

  // ---- diff ----
  // Çıktı: {files:[{name, lines:[{t:'meta'|'hunk'|'add'|'del'|'ctx', text, a, b}]}], truncated}
  function parseDiff(raw) {
    const out = { files: [], truncated: false };
    let cur = null, n = 0, a = 0, b = 0, inHunk = false;
    const all = str(raw).split(/\r?\n/);
    if (all.length && all[all.length - 1] === '') all.pop();
    for (const line of all) {
      if (n >= LIMITS.diffLines) { out.truncated = true; break; }
      if (line.startsWith('diff --git ')) {
        const m = / b\/(.+)$/.exec(line);
        cur = { name: m ? m[1] : line.slice(11), lines: [] };
        out.files.push(cur);
        inHunk = false;
        continue;
      }
      if (!cur) continue;
      n++;
      if (line.startsWith('@@')) {
        const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
        a = m ? Number(m[1]) : 0; b = m ? Number(m[2]) : 0;
        inHunk = true;
        cur.lines.push({ t: 'hunk', text: line, a: 0, b: 0 });
      } else if (!inHunk || line.startsWith('\\')) {
        cur.lines.push({ t: 'meta', text: line, a: 0, b: 0 });
      } else if (line.startsWith('+')) {
        cur.lines.push({ t: 'add', text: line.slice(1), a: 0, b: b++ });
      } else if (line.startsWith('-')) {
        cur.lines.push({ t: 'del', text: line.slice(1), a: a++, b: 0 });
      } else {
        cur.lines.push({ t: 'ctx', text: line.startsWith(' ') ? line.slice(1) : line, a: a++, b: b++ });
      }
    }
    return out;
  }
  function diffStat(parsed) {
    let add = 0, del = 0;
    for (const f of parsed.files) for (const l of f.lines) { if (l.t === 'add') add++; else if (l.t === 'del') del++; }
    return { files: parsed.files.length, add, del };
  }

  // ---- git log ----  (biçim: %H\x1f%h\x1f%an\x1f%ad\x1f%s\x1e, --date=short)
  const LOG_FORMAT = '--pretty=format:%H%x1f%h%x1f%an%x1f%ad%x1f%s%x1e';
  function parseLog(raw) {
    return str(raw).split('\x1e').map((r) => r.replace(/^\s+/, '')).filter(Boolean).slice(0, LIMITS.logCount).map((r) => {
      const [hash, short, author, date, subject] = r.split('\x1f');
      return { hash: hash || '', short: short || '', author: author || '', date: date || '', subject: subject || '' };
    }).filter((c) => /^[0-9a-f]{7,40}$/.test(c.hash));
  }

  // ---- gh repo list --json ----
  function parseRepoList(raw) {
    let arr = [];
    try { arr = JSON.parse(str(raw)); } catch (e) { return []; }
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const r of arr) {
      if (!isObj(r)) continue;
      const owner = isObj(r.owner) ? str(r.owner.login) : '';
      const name = str(r.name);
      if (!/^[A-Za-z0-9-]{1,39}$/.test(owner) || !/^[A-Za-z0-9._-]{1,100}$/.test(name)) continue;
      out.push({ owner, name, isPrivate: r.isPrivate === true, desc: str(r.description).replace(/[\u0000-\u001f]+/g, ' ').slice(0, LIMITS.desc), updated: str(r.updatedAt).slice(0, 10) });
      if (out.length >= LIMITS.repos) break;
    }
    return out;
  }

  // ---- doğrulama ----
  const validRepoName = (n) => typeof n === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(n) && n !== '.' && n !== '..' && !/\.git$/i.test(n);
  function validMessage(m) {
    const t = str(m).replace(/\r\n/g, '\n').trim();
    if (!t) return { ok: false, error: tr('Commit mesajı boş olamaz.') };
    if (t.length > LIMITS.msg) return { ok: false, error: tr('Commit mesajı en çok ') + LIMITS.msg + tr(' karakter olabilir.') };
    if (/[\u0000]/.test(t)) return { ok: false, error: tr('Commit mesajında geçersiz karakter var.') };
    return { ok: true, value: t };
  }
  // Depo içi göreli yol: mutlak, '..' ya da kontrol karakteri yok.
  function safeRel(p) {
    const t = str(p);
    if (!t || t.length > 400 || /[\u0000-\u001f]/.test(t) || t.startsWith('/') || t.startsWith('\\') || /^[A-Za-z]:/.test(t) || t.startsWith('-')) return false;
    return !t.split(/[\\/]/).includes('..');
  }
  // Yerel klasör yolu: mutlak olmalı; kabuk/yeniden ayrıştırma yapan karakterler reddedilir (konsol açarken cmd.exe için).
  function safeDirText(p) {
    const t = str(p);
    if (!t || t.length > 500 || /[\u0000-\u001f"%^&|<>`!]/.test(t)) return false;
    return /^[A-Za-z]:[\\/]/.test(t) || t.startsWith('/');
  }

  // Yasaklı git argümanları: zorla itme, silme, yapılandırma, uzak değiştirme, + refspec.
  function guardArgs(args) {
    if (!Array.isArray(args) || !args.length || !args.every((a) => typeof a === 'string')) return { ok: false, error: tr('Geçersiz komut.') };
    const sub = args[0];
    const ALLOWED = ['status', 'diff', 'log', 'add', 'commit', 'push', 'init', 'rev-parse', 'branch', '--version'];
    if (!ALLOWED.includes(sub)) return { ok: false, error: tr('Bu git komutuna izin yok: ') + sub };
    for (const a of args.slice(1)) {
      if (/^(--force|--force-with-lease|--mirror|--delete|--prune|--no-verify|--amend|-c|--exec|--receive-pack|--upload-pack)(=|$)/.test(a)) return { ok: false, error: tr('Güvenli olmayan seçenek: ') + a };
      if (a === '-f' || a === '-D' || a === '-d') return { ok: false, error: tr('Güvenli olmayan seçenek: ') + a };
      if (sub === 'push' && a.startsWith('+')) return { ok: false, error: tr('Zorla itme (+refspec) yasak.') };
      if (sub === 'push' && /^:/.test(a)) return { ok: false, error: tr('Dal silme yasak.') };
    }
    return { ok: true };
  }
  function guardGh(args) {
    if (!Array.isArray(args) || !args.length || !args.every((a) => typeof a === 'string')) return { ok: false, error: tr('Geçersiz komut.') };
    const key = args.slice(0, 2).join(' ');
    if (!['auth status', 'repo list', 'repo create'].includes(key)) return { ok: false, error: tr('Bu gh komutuna izin yok: ') + key };
    if (args.some((a) => /^--(public|internal)$/.test(a))) return { ok: false, error: tr('Varsayılan görünürlük ÖZEL; herkese açık depo burada açılmaz.') };
    if (args.some((a) => /token|--with-token/i.test(a))) return { ok: false, error: tr('Token kullanılmaz.') };
    return { ok: true };
  }

  // ---- komut argümanları (kabuksuz dizi) ----
  const argsStatus = () => ['status', '--porcelain=v1', '-z', '-b'];
  const argsDiff = (file, staged) => ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-U3'].concat(staged ? ['--staged'] : [], file ? ['--', file] : []);
  const argsLog = () => ['log', '-n', String(LIMITS.logCount), '--date=short', LOG_FORMAT];
  function argsCommit(files, message) {
    const v = validMessage(message);
    if (!v.ok) return { error: v.error };
    const list = Array.isArray(files) ? files : [];
    if (!list.length) return { error: tr('Commit için en az bir dosya seç.') };
    if (list.length > LIMITS.files) return { error: tr('Tek commit için en çok ') + LIMITS.files + tr(' dosya.') };
    if (!list.every(safeRel)) return { error: tr('Geçersiz dosya yolu.') };
    return { steps: [['add', '--'].concat(list), ['commit', '-m', v.value]] };
  }
  const argsPush = (branch) => (branch ? ['push', '--set-upstream', 'origin', branch] : ['push']);
  function argsCreateRepo(owner, name, desc, dir) {
    if (!validRepoName(name)) return { error: tr('Depo adı yalnız harf, rakam, nokta, tire ve alt çizgi içerebilir.') };
    const a = ['repo', 'create', owner ? owner + '/' + name : name, '--private', '--source', dir, '--remote', 'origin'];
    if (desc) a.push('--description', String(desc).replace(/[\u0000-\u001f]+/g, ' ').slice(0, LIMITS.desc));
    return { args: a };
  }

  // ---- onay penceresi metinleri (düz Türkçe) ----
  const shortDir = (d) => str(d);
  function commitSteps(dir, files, message) {
    return [
      tr('Klasör: ') + shortDir(dir),
      tr('Bu dosyalar commit\'e eklenecek (') + files.length + '): ' + files.slice(0, 8).join(', ') + (files.length > 8 ? tr(' ve ') + (files.length - 8) + tr(' tane daha') : ''),
      tr('Commit mesajı: "') + message + '"',
      tr('Yalnız bu bilgisayardaki depoya kayıt yazılır; GitHub\'a hiçbir şey gönderilmez.'),
    ];
  }
  function pushSteps(dir, branch, repoText, ahead) {
    return [
      tr('Klasör: ') + shortDir(dir),
      tr('Dal: ') + branch + (ahead ? ' (' + ahead + tr(' commit gönderilecek)') : ''),
      tr('Hedef: ') + (repoText || 'origin'),
      tr('Normal itme yapılır; zorla itme ve dal silme yoktur.'),
    ];
  }
  function createSteps(parent, name, owner, hasReadme, desc) {
    return [
      tr('Klasör oluşturulacak: ') + shortDir(parent) + '\\' + name,
      tr('Yerel git deposu başlatılacak') + (hasReadme ? tr(' ve bir README.md yazılacak (ilk commit)') : ''),
      tr('GitHub\'da ÖZEL depo açılacak: ') + (owner ? owner + '/' : '') + name + (desc ? ' ("' + desc + '")' : ''),
      tr('İlk commit GitHub\'a gönderilecek.'),
      tr('Depo, Projelerim listesine eklenecek.'),
    ];
  }

  // ---- kurulum/bağlama talimatı (git ya da gh yoksa ajana gidecek metin) ----
  function agentInstruction(missing) {
    const need = [];
    if (missing.git) need.push('Git (winget install --id Git.Git -e)');
    if (missing.gh) need.push('GitHub CLI (winget install --id GitHub.cli -e)');
    return [
      tr('Bilgisayarımda şu araçlar eksik: ') + (need.join(tr(' ve ')) || 'yok') + '.',
      tr('Lütfen yalnızca şunları yap, başka hiçbir şeye dokunma:'),
      tr('1) Eksik aracı yukarıdaki winget komutuyla kur. Kurmadan önce bana komutu göster, onayımı bekle.'),
      tr('2) Kurulum bitince yeni bir terminal aç ve `gh auth login --web --hostname github.com` komutunu çalıştır; giriş sayfasını tarayıcıda ben onaylayacağım.'),
      tr('3) Hiçbir parola, token ya da anahtar isteme, yazma, dosyaya ya da sohbete koyma. gh kendi güvenli depolamasını kullanır.'),
      tr('4) Bittiğinde bana "Knight Shift > Git sekmesi > Yenile" düğmesine basmamı söyle.'),
    ].join('\n');
  }

  // Dosya durum etiketi (arayüz)
  const KIND_LABEL = Object.freeze({ new: tr('Yeni'), added: tr('Eklendi'), modified: tr('Değişti'), deleted: tr('Silindi'), renamed: tr('Adı değişti') });

  const api = {
    LIMITS, LOG_FORMAT, KIND_LABEL, parseGhAuth, parseStatus, parseDiff, diffStat, parseLog, parseRepoList,
    validRepoName, validMessage, safeRel, safeDirText, guardArgs, guardGh,
    argsStatus, argsDiff, argsLog, argsCommit, argsPush, argsCreateRepo,
    commitSteps, pushSteps, createSteps, agentInstruction,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCGit = api;
})(typeof window !== 'undefined' ? window : globalThis);
