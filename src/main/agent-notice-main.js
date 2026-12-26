'use strict';
/* Ajan bildirimleri: ana süreç katmanı. Bir tur bitince yanıtı, üretilen dosyaları ve varsa soruyu bildirime çevirir.
   Arayüz dosyalara yalnızca bildirim kimliği + sıra numarasıyla ulaşır; serbest yol kabul edilmez. Ağ yok. */
const { tr } = require('../shared/i18n');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const U = require('../shared/agent-notice-utils');
const JS = require('./json-store');
const { IS_WIN, openPosixTerminal } = require('./os-utils');

const SKIP = new Set(['node_modules', '.git', '.svn', '.hg', '.claude', '.dc-beyin', '.godot', '.venv', 'venv', '__pycache__', '.cache', '.next', '.idea', '.vscode']);
const SCAN = { entries: 8000, depth: 7, ms: 4000 };
const TEXT_MAX = 512 * 1024;
const low = (p) => path.resolve(p).toLowerCase();
const isUnc = (p) => /^(\\\\|\/\/)/.test(p);

// Klasörde 'since' anından sonra değişen dosyalar. Üst sınırlar aşılırsa bulunabilenlerle yetinir.
async function scanChanged(root, since, lim) {
  const L = Object.assign({}, SCAN, lim);
  const t0 = Date.now();
  const out = [];
  let left = L.entries;
  let level = [root];
  for (let d = 0; d <= L.depth && level.length; d++) {
    const next = [];
    for (const dir of level) {
      if (left <= 0 || Date.now() - t0 > L.ms) return out;
      let list;
      try { list = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { continue; }
      const files = [];
      for (const e of list) {
        if (--left <= 0) break;
        if (e.isDirectory()) { if (!SKIP.has(e.name) && !e.name.startsWith('.')) next.push(path.join(dir, e.name)); }
        else if (e.isFile() && !e.name.startsWith('.') && !/\.(tmp|lock|crdownload|part)$|~$/i.test(e.name)) files.push(path.join(dir, e.name));
      }
      for (let i = 0; i < files.length; i += 32) {
        for (const r of await Promise.all(files.slice(i, i + 32).map((p) => statFile(p, since)))) if (r) out.push(r);
      }
    }
    level = next;
  }
  return out;
}
async function statFile(p, since) {
  try {
    const st = await fsp.stat(p);
    if (!st.isFile() || st.mtimeMs < since) return null;
    return { p, size: st.size, mtime: st.mtimeMs, isNew: st.birthtimeMs >= since };
  } catch (e) { return null; }
}

// Betiği kendi görünür konsol penceresinde çalıştırır; pencere bitince açık kalır ki çıktı okunabilsin.
// Yol ve program ortam değişkeniyle geçer: komut metnine hiçbir dosya adı eklenmez.
function runInConsole(p, via) {
  if (!IS_WIN) return Promise.resolve(openPosixTerminal(via ? [via, p] : [p], path.dirname(p)) ? '' : tr('Terminal açılamadı.'));
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const cmd = 'if ($env:DC_RUN_VIA) { & $env:DC_RUN_VIA $env:DC_RUN_FILE } else { & $env:DC_RUN_FILE }';
  return new Promise((resolve) => {
    const c = spawn(exe, ['-NoLogo', '-NoProfile', '-NoExit', '-ExecutionPolicy', 'RemoteSigned', '-Command', cmd], {
      cwd: path.dirname(p), detached: true, windowsHide: false, stdio: 'ignore', env: Object.assign({}, process.env, { DC_RUN_VIA: via, DC_RUN_FILE: p }),
    });
    c.once('error', (e) => resolve(e.message));
    c.once('spawn', () => { c.unref(); resolve(''); });
  });
}

function createAgentNotes(deps) {
  const { dir, send, shell } = deps;
  const now = deps.now || Date.now;
  const file = path.join(dir, 'agent-notes.json');
  const home = low(deps.home || os.homedir());
  const run2 = deps.runConsole || runInConsole;
  const saved = JS.readJson(file, null);
  let notes = U.sanitizeAll(saved);
  let allowRun = !(saved && saved.allowRun === false); // varsayılan açık; Ayarlar'dan kapatılır
  let seq = 0;
  const running = new Set();

  const save = () => { try { JS.writeJsonAtomic(file, { v: 1, allowRun, notes }); } catch (e) { console.error(tr('[bildirim] yazma hatası:'), e && e.message); } };
  const relOf = (n, p) => {
    const r = n.cwd ? path.relative(n.cwd, p) : '';
    return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : path.basename(p);
  };
  const view = (n) => Object.assign({}, n, {
    files: n.files.map((f, index) => ({ index, rel: relOf(n, f.p), size: f.size, mtime: f.mtime, isNew: f.isNew, gone: f.gone })).filter((f) => !f.gone), // sıra numarası (index) silinenlerden sonra da değişmez
  });
  const list = () => notes.map(view);
  const push = (fresh) => send('notes:changed', { notes: list(), fresh: fresh || '' });
  const commit = (next, fresh) => { notes = next; save(); push(fresh); return { ok: true }; };
  const patch = (id, fn) => {
    if (!notes.some((n) => n.id === id)) return { ok: false };
    return commit(notes.map((n) => (n.id === id ? U.sanitizeNote(fn(Object.assign({}, n))) : n)));
  };

  // Bir ajan turunu izler. slot/sid/provider/cwd ana süreçte doğrulanmış değerlerdir.
  function begin(t) {
    const since = now() - 100; // dosya sistemi saat yuvarlaması payı
    const run = { cwd: low(t.cwd), shared: false };
    for (const r of running) if (r.cwd === run.cwd || r.cwd.startsWith(run.cwd + path.sep) || run.cwd.startsWith(r.cwd + path.sep)) { r.shared = true; run.shared = true; }
    running.add(run);
    const paths = new Set();
    let ask = null;
    let denials = [];
    const waits = (n) => (n.kind === 'question' || n.kind === 'perm') && !n.read && n.slot === t.slot && n.sid === t.sid;
    // Bu oturuma yeni mesaj gitti: bekleyen sorusu cevaplanmış demektir.
    if (notes.some(waits)) {
      commit(notes.map((n) => (waits(n) ? Object.assign({}, n, { read: true }) : n)));
    }
    return {
      tool(ev) {
        if (!ev) return;
        if (ev.name === 'AskUserQuestion') { ask = U.fromAskTool(ev.input) || ask; return; }
        const inp = String(ev.input || '');
        if (inp && inp.length < 500 && U.extOf(inp) && !/[\r\n]/.test(inp) && paths.size < 200) paths.add(inp);
      },
      denied(list) { if (Array.isArray(list)) denials = denials.concat(list).slice(0, 50); },
      async finish(r) {
        running.delete(run);
        if (r.stopped) return null;
        const reply = String(r.reply || '');
        const failed = r.error === true || r.code !== 0;
        const cand = new Map();
        for (const raw of Array.from(paths).concat(U.extractPaths(reply))) {
          if (isUnc(raw)) continue;
          const p = path.resolve(t.cwd, raw);
          if (isUnc(p)) continue;
          const st = await statFile(p, since);
          if (st) cand.set(low(p), st);
        }
        // Aynı klasörde başka ajan da çalıştıysa tarama kimin yazdığını ayıramaz: yalnız ajanın söyledikleri alınır.
        const root = path.parse(run.cwd).root;
        if (!run.shared && run.cwd !== home && run.cwd !== low(root)) {
          for (const st of await scanChanged(t.cwd, since, deps.scan)) if (!cand.has(low(st.p))) cand.set(low(st.p), st);
        }
        // Aynı haliyle daha önce bildirilmiş dosya (peş peşe turlar) ikinci kez sayılmaz.
        const told = new Set();
        for (const n of notes) for (const f of n.files) told.add(low(f.p) + '|' + f.mtime);
        const files = Array.from(cand.values()).filter((f) => !told.has(low(f.p) + '|' + f.mtime)).sort((a, b) => {
          const c = Number(U.isContent(U.fileKind(b.p))) - Number(U.isContent(U.fileKind(a.p)));
          return c || b.mtime - a.mtime;
        }).slice(0, U.LIMITS.files);
        const question = failed ? null : ask || U.detectQuestion(reply);
        // Engel turu hatayla bitirmiş de olabilir (ör. Codex): o zaman da yetki kartı çıkar.
        const perm = U.permNeed({ provider: t.provider, perm: t.perm, plan: t.plan === true, cwd: t.cwd, reply: failed && !denials.length ? '' : reply, denials });
        const kind = perm ? 'perm' : failed ? 'error' : question ? 'question' : files.some((f) => U.isContent(U.fileKind(f.p))) ? 'content' : 'done';
        const note = U.sanitizeNote({
          id: 'n' + now().toString(36) + '-' + (++seq), kind, ts: now(), slot: t.slot, sid: t.sid || '', provider: t.provider, title: t.title || '',
          text: failed ? String(r.detail || reply || tr('Süreç kodu ') + r.code).slice(0, U.LIMITS.text) : reply.length > U.LIMITS.text ? '…' + reply.slice(-(U.LIMITS.text - 1)) : reply,
          cwd: t.cwd, files, question: perm ? null : question, perm, read: false, pinned: false,
        });
        if (!note) return null;
        commit(U.trim([note].concat(notes)), note.id);
        return note;
      },
    };
  }

  const fileOf = (id, i) => {
    const n = notes.find((x) => x.id === id);
    const f = n && Number.isInteger(i) ? n.files[i] : null;
    return f && !f.gone && !isUnc(f.p) ? f : null;
  };
  async function fileInfo(id, i) {
    const f = fileOf(id, i);
    if (!f) return { ok: false, error: tr('Dosya bulunamadı.') };
    let st;
    try { st = await fsp.stat(f.p); } catch (e) { return { ok: false, error: tr('Dosya artık yerinde değil; silinmiş ya da taşınmış.') }; }
    if (!st.isFile()) return { ok: false, error: tr('Bu bir dosya değil.') };
    const mode = U.previewMode(f.p);
    const res = { ok: true, mode, path: f.p, size: st.size, canOpen: U.canOpen(f.p), canRun: allowRun && !!U.runPlan(f.p, !IS_WIN) };
    if (mode === 'text') {
      const fh = await fsp.open(f.p, 'r');
      try {
        const buf = Buffer.alloc(Math.min(st.size, TEXT_MAX));
        await fh.read(buf, 0, buf.length, 0);
        if (buf.includes(0)) return Object.assign(res, { mode: 'none' });
        res.text = buf.toString('utf8');
        res.cut = st.size > TEXT_MAX;
      } finally { await fh.close(); }
    } else if (mode !== 'none') res.url = pathToFileURL(f.p).href + '?v=' + Math.floor(st.mtimeMs);
    return res;
  }
  async function openFile(id, i) {
    const f = fileOf(id, i);
    if (!f || !U.canOpen(f.p)) return { ok: false, error: tr('Bu tür dosya buradan açılmaz; klasörde gösterebilirsin.') };
    const err = await shell.openPath(f.p);
    return err ? { ok: false, error: tr('Açılamadı: ') + String(err).slice(0, 200) } : { ok: true };
  }
  async function runFile(id, i) {
    const f = fileOf(id, i);
    const plan = f && U.runPlan(f.p, !IS_WIN);
    if (!plan) return { ok: false, error: tr('Bu dosya çalıştırılamaz.') };
    if (!allowRun) return { ok: false, error: tr('Program çalıştırma Ayarlar bölümünden kapatılmış.') };
    try { if (!(await fsp.stat(f.p)).isFile()) throw new Error(tr('dosya değil')); } catch (e) { return { ok: false, error: tr('Dosya artık yerinde değil; silinmiş ya da taşınmış.') }; }
    if (/\.(bat|cmd)$/i.test(f.p) && /[%&^|<>"]/.test(f.p)) return { ok: false, error: tr('Dosya yolunda % & ^ gibi işaretler var; önce adını değiştir.') };
    const err = plan.how === 'open' ? await shell.openPath(f.p) : await run2(f.p, plan.via);
    return err ? { ok: false, error: tr('Çalıştırılamadı: ') + String(err).slice(0, 200) } : { ok: true };
  }
  // Kullanıcı sağ tıkla sildi: dosyalar kalıcı silinmez, Geri Dönüşüm Kutusu'na taşınır. Yalnız bu bildirimin dosyaları.
  async function trashFiles(id, list) {
    const picked = Array.from(new Set(Array.isArray(list) ? list.slice(0, U.LIMITS.files) : [])).map((i) => fileOf(id, i)).filter(Boolean);
    if (!picked.length) return { ok: false, error: tr('Dosya bulunamadı.') };
    const gone = new Set();
    let bad = '';
    for (const f of picked) {
      let st = null;
      try { st = await fsp.lstat(f.p); } catch (e) { if (e && e.code === 'ENOENT') { gone.add(low(f.p)); continue; } }
      if (!st || !st.isFile()) { bad = path.basename(f.p); continue; }
      try { await shell.trashItem(path.normalize(f.p)); gone.add(low(f.p)); } catch (e) { bad = path.basename(f.p); }
    }
    if (gone.size) commit(notes.map((n) => (n.files.some((f) => gone.has(low(f.p))) ? Object.assign({}, n, { files: n.files.map((f) => (gone.has(low(f.p)) ? Object.assign({}, f, { gone: true }) : f)) }) : n)));
    return bad ? { ok: false, error: '"' + bad + tr('" silinemedi; başka bir programda açık olabilir.') } : { ok: true, count: gone.size };
  }
  function reveal(id, i) {
    const f = fileOf(id, i);
    if (!f) return { ok: false };
    shell.showItemInFolder(f.p);
    return { ok: true };
  }

  return {
    begin, list, fileInfo, openFile, runFile, trashFiles, reveal,
    settings: () => ({ allowRun }),
    setAllowRun: (on) => { allowRun = on === true; save(); push(); return { ok: true, allowRun }; },
    setRead: (id, on) => patch(id, (n) => Object.assign(n, { read: on !== false })),
    setPinned: (id, on) => patch(id, (n) => Object.assign(n, { pinned: on === true, read: on === true ? true : n.read })),
    answer: (id, text) => patch(id, (n) => Object.assign(n, { read: true, question: n.question ? Object.assign({}, n.question, { answered: String(text || '') }) : null, perm: n.perm ? Object.assign({}, n.perm, { answered: String(text || '') }) : null })),
    remove: (id) => commit(notes.filter((n) => n.id !== id)),
    readAll: () => commit(notes.map((n) => Object.assign({}, n, { read: true }))),
    clearRead: () => commit(notes.filter((n) => !n.read || n.pinned)),
  };
}
module.exports = { createAgentNotes, scanChanged };
