'use strict';
const { app, BrowserWindow, ipcMain, dialog, session, Menu, net, Notification, shell } = require('electron');
const { loadLanguage, saveLanguage } = require('./language');
loadLanguage(app.getPath('userData')); // aşağıdaki modüller yüklenirken metinlerini seçer
const { tr } = require('../shared/i18n');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile, execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const StreamParser = require('./agents/claude-parser');
const AgyParser = require('./agents/agy-parser');
const CodexParser = require('./agents/codex-parser');
const PV = require('../shared/providers');
const YT = require('../shared/yt-utils');
const Notify = require('./notify-utils');
const { createAgentNotes } = require('./agent-notice-main');
const { createQuota } = require('./quota-main');
const PU = require('./profile-utils');
const TU = require('../shared/template-utils');
const JS = require('./json-store');
const { createProgress } = require('./progress-main');
const { createVitrin } = require('./showroom-main');
const { createPanelMain } = require('./panel-main');
const SM = require('./session-main');
const SL = require('./session-live');
const SU = require('../shared/session-utils');
const SKM = require('./skill-main');
const GITM = require('./git-main');
const SOC = require('../shared/social-utils');
const HU = require('./history-utils');
const HS = require('./history-store');
const BU = require('../shared/brain-utils');
const { createChatManager } = require('./chat/chat-manager');
const { saveDownload } = require('./chat/chat-files');
const AUTH = require('../shared/auth-utils');
const { createAuth, makeSpawnRunner } = require('./auth-main');
const { createUpdater, findInstallDir } = require('./updater');
const { createCliInstaller, installPaths } = require('./cli-installer');

const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CLAUDE_MODELS = ['sonnet', 'opus', 'haiku'];
// Oturum kimliği '-' ile başlayamaz (bayrak sanılmasın).
const SAFE_SESSION = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/;
const CLI_PATHS = installPaths(app.getPath('userData')); // PATH'te görünmeyen kurulumlar için bilinen yerler
// GPT (Codex) sandbox'ı: tek sabit. Renderer'dan başka sandbox/onay değeri KABUL EDİLMEZ (Claude paneliyle aynı temkin).
// 'workspace-write': yalnızca seçilen çalışma klasörüne yazar, ağ kapalı. Bu yüzden GPT için klasör seçimi zorunlu.
const GPT_SANDBOX = 'workspace-write';
const GPT_AUTH_TEXT = tr("Codex'e giriş yapılmamış. Terminalde `codex login` çalıştır.");
const SLOTS = PV.SLOTS; // yuvalar: 'left' | 'right' (sağlayıcılar yuvalardan bağımsız)
const MAX_MESSAGE = 200000; // karakter
const STALL_MS = 10 * 60 * 1000; // çıktı yokken uyarı eşiği (süreç ÖLDÜRÜLMEZ)
const BROWSER_PARTITION = 'persist:dc-browser';
const UI_DIR = path.join(__dirname, '..', 'ui');
const APP_INDEX_URL = pathToFileURL(path.join(UI_DIR, 'index.html')).href;
const CLAUDE_AUTH_RE = /not logged in|please run \/login|\/login|authentication_error|invalid api key|please log in/i;

// Sağlayıcı başına CLI yolu (cli:detect ile doldurulur).
const cliPaths = { claude: null, gemini: null, gpt: null };
// Yuva başına durum. session = { provider, cwd, id } ya da null; sağlayıcı ya da cwd değişirse yeni konuşma açılır.
const slotState = {};
for (const s of SLOTS) {
  slotState[s] = { proc: null, starting: false, stopRequested: false, session: null, replySnip: '' };
}
// Oturum sekmeleri: ek oturumların durumu 'yuva#sid' anahtarıyla tutulur (varsayılan oturum = yalnızca yuva adı).
const sessKey = (slot, sid) => (sid ? slot + '#' + sid : slot);
function stateFor(slot, sid) {
  const k = sessKey(slot, sid);
  if (!slotState[k]) slotState[k] = { proc: null, starting: false, stopRequested: false, session: null, replySnip: '' };
  return slotState[k];
}
const busy = (slot) => Object.keys(slotState).some((k) => (k === slot || k.startsWith(slot + '#')) && (slotState[k].proc || slotState[k].starting));

let detectPromise = null; // CLI taraması önbelleği
let win = null;
// Masaüstü bildirimleri: varsayılan açık, ses kapalı (ses renderer'dan çalınır).
let notifyCfg = { enabled: true, sound: false };
let agentNotes = null; // uygulama içi ajan bildirimleri (whenReady'de kurulur)
const liveNotes = new Set(); // GC'nin bildirimi çöpe atmaması için referans
const REPLY_SNIP_MAX = 400;
// Oturum geçmişi: açıkken her tur userData/history altına yazılır (yol renderer'a verilmez).
let historyEnabled = true;
const HIST_REPLY_BUF = 400 * 1024; // tur başına biriktirilen yanıt üst sınırı (karakter)
const HIST_TOOLS_MAX = 50;
const historyDir = () => path.join(app.getPath('userData'), 'history');

function sendToWin(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// Kayıt dosyası geri yüklendi/sıfırlandı bildirimi. onNotice bekleyenleri hemen verir, sonrakileri de iletir.
// Yalnızca sayfa yüklendikten sonra çağrılır (renderer dinlemeye hazır olmalı); bir kez kaydolur.
let storageNoticeHooked = false;
function hookStorageNotices() {
  if (storageNoticeHooked) return;
  storageNoticeHooked = true;
  JS.onNotice((n) => sendToWin('storage:notice', { file: n.file, kind: n.kind, ts: n.ts }));
}

// Yalnızca ana pencerenin kendi renderer'ından gelen IPC'yi kabul et.
function isOwnWin(event) {
  return !!win && !win.isDestroyed() && !!event && event.sender === win.webContents;
}
function handleSecure(channel, fn, fallback) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isOwnWin(event)) return typeof fallback === 'function' ? fallback() : fallback;
    return fn(event, ...args);
  });
}

// ---- Dil ve güncelleme ----
handleSecure('app:setLanguage', (event, language) => saveLanguage(app.getPath('userData'), language), false);
const updater = createUpdater({
  fetch: (...a) => net.fetch(...a),
  currentVersion: app.getVersion(),
  installDir: findInstallDir(),
  openExternal: (url) => shell.openExternal(url),
  quit: () => app.quit(),
  onProgress: (percent) => sendToWin('update:progress', percent),
});
handleSecure('update:current', () => app.getVersion(), '');
handleSecure('update:check', () => updater.check().catch(() => null), null);
handleSecure('update:install', () => updater.install(), { ok: false });

// ---- CLI tespiti ----
function findCli(name) {
  return new Promise((resolve) => {
    execFile('where.exe', [name], { windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const lines = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const found = ['.exe', '.cmd', '.bat']
        .map((ext) => lines.find((l) => l.toLowerCase().endsWith(ext)))
        .find(Boolean);
      resolve(found || lines[0] || null);
    });
  });
}

async function detectClis() {
  const find = async (id, command) => (await findCli(command)) || (fs.existsSync(CLI_PATHS[id]) ? CLI_PATHS[id] : null);
  cliPaths.claude = await find('claude', 'claude');
  cliPaths.gemini = await find('gemini', 'agy'); // Antigravity CLI
  cliPaths.gpt = await find('gpt', 'codex'); // OpenAI Codex CLI
  return { ...cliPaths };
}

// force=true yalnızca "Yeniden tara" düğmesinden gelir; diğer çağrılar önbelleği kullanır.
function ensureDetect(force) {
  if (force || !detectPromise) detectPromise = detectClis();
  return detectPromise;
}

// ---- Süreç başlatma ----
function quoteArg(a) {
  if (a === '') return '""';
  return /[\s"&|<>^()]/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a;
}

function spawnCli(bin, args, cwd) {
  const opts = { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] };
  if (/\.(cmd|bat)$/i.test(bin)) {
    // npm .cmd sarmalayıcıları cmd.exe üzerinden. Yol güvenli karakter içermeli.
    if (/[%"&|<>^]/.test(bin)) throw new Error(tr('CLI yolu cmd.exe için güvensiz karakter içeriyor (% " & | < > ^)'));
    // Argümanlar sabit bayraklar ve doğrulanmış değerler; prompt stdin'den gider (kabuk enjeksiyonu yok).
    const cmdline = `"${bin}" ${args.map(quoteArg).join(' ')}`;
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${cmdline}"`], {
      ...opts,
      windowsVerbatimArguments: true,
    });
  }
  return spawn(bin, args, opts);
}

// Sağlayıcıya göre argümanlar. resumeId yalnızca aynı sağlayıcı ve aynı cwd için verilir (yoksa yeni konuşma).
// plan: oturumda Plan modu açıksa Claude --permission-mode plan, Codex salt-okunur sandbox; agy'de yalnızca yönerge (session-utils).
// perm: oturumun etkin izin düzeyi (session-utils PERM_LEVELS); plan açıksa plan kazanır.
function gptSandbox(plan, perm) {
  if (plan === true || perm === 'readonly') return 'read-only';
  return perm === 'full' ? 'danger-full-access' : GPT_SANDBOX;
}
function buildArgs(provider, opts, message, resumeId, cwd, plan, perm) {
  if (provider === 'claude') {
    const a = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
    if (CLAUDE_MODELS.includes(opts.model)) a.push('--model', opts.model);
    if (CLAUDE_EFFORTS.includes(opts.effort)) a.push('--effort', opts.effort);
    if (plan === true) a.push('--permission-mode', 'plan');
    else if (perm === 'edits') a.push('--permission-mode', 'acceptEdits');
    else if (perm === 'full') a.push('--permission-mode', 'bypassPermissions');
    if (resumeId && SAFE_SESSION.test(resumeId)) a.push('--resume', resumeId);
    return a;
  }
  if (provider === 'gemini') {
    // agy: prompt argüman olarak verilir (shell yok, spawn dizi ile çağrılır).
    return AgyParser.buildAgyArgs({ ...opts, message, plan: plan === true, mode: perm === 'edits' ? 'accept-edits' : perm === 'full' ? 'auto' : '' }, resumeId);
  }
  // gpt (Codex): prompt stdin'den ('-') gider.
  return CodexParser.buildCodexArgs({ model: opts.model, effort: opts.effort, sandbox: gptSandbox(plan, perm), fullAccess: plan !== true && perm === 'full', threadId: resumeId, cwd });
}

// Çalışma klasörü: boş -> kullanıcı klasörü; geçersiz -> hata (sessizce home'a düşmez).
function resolveCwd(raw) {
  if (raw == null || raw === '') return { cwd: os.homedir() };
  if (typeof raw !== 'string') return { error: tr('Çalışma klasörü geçersiz.') };
  const p = raw.trim();
  if (!p) return { cwd: os.homedir() };
  if (p.startsWith('\\\\') || p.startsWith('//')) return { error: tr('UNC (ağ) yolları desteklenmiyor: ') + p };
  let st;
  try {
    st = fs.statSync(p);
  } catch (e) {
    return { error: tr('Çalışma klasörü bulunamadı: ') + p + tr(' (📁 ile yeniden seç)') };
  }
  if (!st.isDirectory()) return { error: tr('Çalışma klasörü bir klasör değil: ') + p };
  return { cwd: p };
}

function stderrDetail(tail) {
  const lines = tail.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return lines.slice(-3).join('\n').slice(-400);
}

function killTree(pid) {
  return new Promise((resolve) => {
    execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, (err) => {
      if (err) resolve({ ok: false, error: tr('Süreç durdurulamadı: ') + String(err.message).split(/\r?\n/)[0] });
      else resolve({ ok: true });
    });
  });
}

function killTreeSync(pid) {
  try {
    execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } catch (e) {
    /* süreç zaten bitmiş olabilir */
  }
}

const fail = (error) => ({ ok: false, error });

async function startCli(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const slot = o.panel; // 'panel' alanı yuva kimliğidir ('left' | 'right')
  if (!PV.isSlot(slot)) return fail(tr('Geçersiz yuva'));
  const provider = o.provider;
  if (!PV.isProvider(provider)) return fail(tr('Geçersiz sağlayıcı'));
  const sid = typeof o.sid === 'string' && SM.okSid(o.sid) ? o.sid : '';
  const st = stateFor(slot, sid);
  if (st.proc || st.starting) return fail(tr('Bu oturum zaten çalışıyor'));
  const message = typeof o.message === 'string' ? o.message : '';
  if (!message.trim()) return fail(tr('Boş mesaj'));
  if (message.length > MAX_MESSAGE) return fail(tr`Mesaj çok uzun (en fazla ${MAX_MESSAGE} karakter)`);
  const choice = PV.normalizeChoice(provider, o.model, o.effort);
  if (choice.error) return fail(choice.error);
  const cleanOpts = { ...o, model: choice.model, effort: choice.effort };

  st.starting = true; // await'ten ÖNCE kilit: aynı yuvaya iki istek aynı anda süreç açamaz
  try {
    await ensureDetect(false);
    const bin = cliPaths[provider];
    const cliName = PV.getProvider(provider).cli;
    if (!bin) return fail(tr`${cliName} bulunamadı (PATH'te yok)`);

    const r = resolveCwd(o.cwd);
    if (r.error) return fail(r.error);
    const cwd = r.cwd;
    // GPT yazabildiği için kullanıcı klasörünün tamamına açılmasın: açıkça klasör seçilmeli.
    if (provider === 'gpt' && GPT_SANDBOX !== 'read-only' && path.resolve(cwd).toLowerCase() === path.resolve(os.homedir()).toLowerCase()) {
      return fail(tr('GPT dosya yazabildiği için önce "Çalışma klasörü" seç (kullanıcı klasörü kabul edilmez).'));
    }
    // Program yeniden açıldıysa ajan tarafındaki konuşma kimliği diskten gelir: kalınan yerden sürer.
    if (!st.session && !st.linkRead && sessionLive) st.session = sessionLive.sessionOf(slot, sid);
    st.linkRead = true;
    // Sağlayıcı ya da çalışma klasörü değiştiyse eski konuşma (--resume / thread) bu kullanıma ait değildir.
    const resumeId = st.session && st.session.provider === provider && st.session.cwd === cwd ? st.session.id : null;

    // İkinci Beyin: açıksa ve çalışma klasörü beyin klasörüyse, kısa bağlam özeti isteme eklenir (geçmişe orijinal mesaj yazılır).
    const digested = withBeyinDigest(message, cwd, !resumeId, slot);
    // Panel kuralları ve bekleyen hatırlatmalar (beyin özeti eklendiyse kural çift gitmez).
    const composed = panelMain ? panelMain.compose(slot, digested, !resumeId, digested !== message) : digested;
    // Oturum yönergeleri (rol, paralel çalışma) ve otomatik temizleme özeti: yalnızca konuşmanın ilk mesajında ya da yönerge değişince.
    const promptMsg = sessionMain ? sessionMain.decorate(slot, sid, composed, !resumeId, provider) : composed;

    // permOnce: yetki bildirimindeki "Yetkilendir" düğmesi; yalnız bu mesaj için geçerlidir, kaydedilmez.
    const plan = !!(sessionMain && sessionMain.planOf(slot, sid));
    const perm = SU.permOk(provider, o.permOnce) ? o.permOnce : sessionMain ? sessionMain.permOf(slot, sid, provider) : 'default';
    let child;
    try {
      child = spawnCli(bin, buildArgs(provider, cleanOpts, promptMsg, resumeId, cwd, plan, perm), cwd);
    } catch (err) {
      return fail(err.message);
    }
    st.proc = child;
    st.stopRequested = false;
    const noteRun = agentNotes ? agentNotes.begin({ slot, sid, provider, cwd, perm, plan, title: PV.slotTitle(slot, provider) }) : null;

    st.replySnip = '';
    let sawDelta = false; // claude: metin akıp sonra tam 'text' gelirse ikisini de biriktirme
    const addSnip = (text) => {
      if (typeof text !== 'string' || st.replySnip.length >= REPLY_SNIP_MAX) return;
      st.replySnip = (st.replySnip + text).slice(0, REPLY_SNIP_MAX);
    };
    // Geçmiş için tur verisi: yanıt metni (üst sınırlı), araçlar, hata durumu.
    const hist = { reply: '', hasText: false, tools: [], hadError: false };
    const addHistText = (text) => {
      if (typeof text !== 'string' || !text) return;
      hist.hasText = true;
      if (hist.reply.length < HIST_REPLY_BUF) hist.reply += text;
    };
    const emit = (ev) => {
      if (ev.type === 'text_delta') {
        sawDelta = true;
        addSnip(ev.text);
        addHistText(ev.text);
      } else if (ev.type === 'text' && !sawDelta) {
        addSnip(ev.text);
        addHistText(ev.text);
      } else if (ev.type === 'result' && !ev.isError && !hist.hasText && ev.text) {
        addHistText(ev.text);
      }
      if (ev.type === 'tool' && noteRun) noteRun.tool(ev);
      if (ev.type === 'result' && noteRun) noteRun.denied(ev.denials);
      if (ev.type === 'tool' && hist.tools.length < HIST_TOOLS_MAX) {
        hist.tools.push({ name: ev.name, input: ev.input });
      }
      if (ev.type === 'error' || (ev.type === 'result' && ev.isError)) { hist.hadError = true; hist.errText = ev.text || hist.errText; }
      if (ev.type === 'result' && !ev.isError && (ev.usage || typeof ev.cost === 'number')) hist.usageEv = ev;
      if (sessionLive) {
        if (ev.type === 'session' || ev.type === 'result' || ev.type === 'exit') sessionLive.setSession(slot, sid, st.session);
        sessionLive.event(slot, sid, ev);
      }
      sendToWin('cli:event', { panel: slot, sid, provider, ...ev });
      if (ev.type === 'exit' || ev.type === 'stall') maybeNotify(slot, provider, ev, st);
    };
    const lb = StreamParser.createLineBuffer({
      onOverflow: () => emit({ type: 'raw', text: tr('(çıktı satırı 5 MB sınırını aştı; tampon boşaltıldı)') }),
    });
    const agy = provider === 'gemini' ? AgyParser.createAgyParser() : null;
    const codex = provider === 'gpt' ? CodexParser.createCodexParser() : null;
    let finished = false;
    let authWarned = false;
    let stderrTail = '';
    let lastOut = Date.now();
    let stallWarned = false;
    const stallTimer = setInterval(() => {
      if (!finished && !stallWarned && Date.now() - lastOut >= STALL_MS) {
        stallWarned = true;
        emit({ type: 'stall', minutes: STALL_MS / 60000 });
      }
    }, 30000);

    const warnAuth = (text) => {
      if (authWarned) return;
      authWarned = true;
      emit(text ? { type: 'auth', text } : { type: 'auth' });
    };
    const handleLine = (line) => {
      try {
        if (provider === 'claude') {
          for (const ev of StreamParser.parseClaudeLine(line)) {
            if (ev.type === 'session') st.session = { provider, cwd, id: ev.id };
            if (ev.type === 'result' && ev.isError) {
              if (!SL.isTemporary(ev.text)) st.session = null; // bozuk oturumla devam etme; kota/ağ/giriş hatasında konuşma korunur
              if (CLAUDE_AUTH_RE.test(ev.text || '')) warnAuth();
            }
            emit(ev);
          }
          return;
        }
        if (provider === 'gemini') {
          for (const ev of agy.parseLine(line)) {
            if (ev.type === 'session') st.session = { provider, cwd, id: ev.id };
            if (ev.type === 'raw' && AgyParser.isAuthRequired(ev.text)) {
              warnAuth();
              continue;
            }
            emit(ev);
          }
          return;
        }
        for (const ev of codex.parseLine(line)) {
          if (ev.type === 'session') st.session = { provider, cwd, id: ev.id };
          if (ev.type === 'result' && ev.isError) {
            if (!SL.isTemporary(ev.text)) st.session = null;
            if (CodexParser.isAuthRequired(ev.text)) warnAuth(GPT_AUTH_TEXT);
          }
          emit(ev);
        }
      } catch (err) {
        // Ayrıştırıcı hatası ana süreci çökertmesin: satırı ham olarak göster.
        emit({ type: 'raw', text: String(line) });
      }
    };
    const finish = (code) => {
      if (finished) return;
      finished = true;
      clearInterval(stallTimer);
      if (st.proc === child) st.proc = null;
      const stopped = st.stopRequested;
      st.stopRequested = false;
      let detail = provider !== 'claude' && code !== 0 && !stopped ? stderrDetail(stderrTail) : '';
      if (resumeId && !stopped && (code !== 0 || hist.hadError) && !hist.hasText && SL.isLost(stderrTail + '\n' + (hist.errText || ''))) {
        st.session = null;
        if (sessionMain) sessionMain.lostConvo(slot, sid);
        detail = tr('Ajan eski konuşmayı bulamadı. Mesajı yeniden gönder: kısa bir özetle yeni konuşma açılır.');
      }
      emit(detail ? { type: 'exit', code, stopped, detail } : { type: 'exit', code, stopped });
      quota.touch(provider);
      if (noteRun) noteRun.finish({ code, stopped, error: hist.hadError, detail: detail || hist.errText, reply: hist.reply }).catch((err) => console.error('[bildirim]', err && err.message));
      if (!stopped && !hist.hadError && progress) { progress.addTurn(hist.usageEv, String(message || '').length + hist.reply.length); if (vitrin) vitrin.noteTurn(); }
      if (!stopped && !hist.hadError && sessionMain) {
        const act = sessionMain.noteTurn(slot, sid, { promptChars: promptMsg.length, userMsg: message, reply: hist.reply });
        if (act) {
          st.session = null; // bir sonraki mesaj temiz bağlamla (özetle) başlar
          if (sessionLive) {
            sessionLive.setSession(slot, sid, null);
            if (act === 'new') sessionLive.clearLog(slot, sid);
            sessionLive.divider(slot, sid, act === 'new' ? tr('— uzun sohbet: yeni sohbet başladı, kısa özet taşınacak —') : tr('— bağlam otomatik temizlendi (kısa özet bir sonraki mesaja eklenecek) —'));
          }
        }
      }
      recordTurn({
        panel: slot,
        provider,
        model: cleanOpts.model,
        effort: cleanOpts.effort,
        cwd,
        message,
        reply: hist.reply,
        tools: hist.tools,
        code,
        stopped,
        error: hist.hadError || (code !== 0 && !stopped),
      });
    };

    if (sessionLive) sessionLive.start(slot, sid, provider, message);
    emit({ type: 'start' });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      lastOut = Date.now();
      stallWarned = false;
      for (const line of lb.push(chunk)) handleLine(line);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (t) => {
      lastOut = Date.now();
      if (provider === 'claude') {
        if (CLAUDE_AUTH_RE.test(t)) warnAuth();
        stderrTail = (stderrTail + t).slice(-2000);
        emit({ type: 'stderr', text: t });
        return;
      }
      // agy/codex stderr'i bilgi ve araç günlüğü içerir: hata sayma.
      // Yalnızca giriş uyarısını yakala; hata ayrıntısı olarak son satırları sakla.
      if (provider === 'gemini') {
        if (AgyParser.isAuthRequired(t)) warnAuth();
      } else if (CodexParser.isAuthRequired(t)) {
        warnAuth(GPT_AUTH_TEXT);
      }
      stderrTail = (stderrTail + t).slice(-2000);
    });
    child.stdin.on('error', () => {});
    // claude ve gpt prompt'u stdin'den alır; agy prompt'u argümanla alır.
    if (provider === 'gemini') child.stdin.end();
    else child.stdin.end(promptMsg, 'utf8');

    child.on('error', (err) => {
      emit({ type: 'error', text: err.message });
      finish(-1);
    });
    child.on('close', (code) => {
      for (const line of lb.flush()) handleLine(line);
      finish(code);
    });

    return { ok: true };
  } catch (err) {
    return fail(err.message);
  } finally {
    st.starting = false;
  }
}

handleSecure('cli:detect', (_e, force) => ensureDetect(force === true), () => ({ claude: null, gemini: null, gpt: null }));

handleSecure('cli:status', () => ({
  left: busy('left'),
  right: busy('right'),
}), () => ({ left: false, right: false }));

handleSecure('cli:send', (_e, opts) => startCli(opts), () => fail(tr('Yetkisiz istek')));

// ---- Hesaplar (giriş/çıkış) ----
// Renderer komut vermez: yalnızca sağlayıcı kimliği gelir; komut auth-utils whitelist'inden seçilir.
// DC_FAKE_AUTH="claude=in,gemini=unknown,gpt=out" ise gerçek CLI hiç çalışmaz (sahte durum).
const AUTH_FAKE = typeof process.env.DC_FAKE_AUTH === 'string' ? AUTH.fakeFromEnv(process.env.DC_FAKE_AUTH) : null;
const AUTH_BIN_PROVIDER = { claude: 'claude', agy: 'gemini', codex: 'gpt' }; // komut ikilisi -> cliPaths anahtarı
const authHelperFile = () => path.join(app.getPath('userData'), 'auth-helper.json');
// .cmd/.bat npm sarmalayıcıları cmd.exe üzerinden (spawnCli ile aynı kural); diğerleri doğrudan.
function authSpawn(bin, args, opts) {
  if (/\.(cmd|bat)$/i.test(bin)) {
    if (/[%"&|<>^]/.test(bin)) throw new Error(tr('CLI yolu güvensiz'));
    const cmdline = `"${bin}" ${args.map(quoteArg).join(' ')}`;
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${cmdline}"`], { ...opts, windowsVerbatimArguments: true });
  }
  return spawn(bin, args, opts);
}
const authRunner = makeSpawnRunner(authSpawn);
async function authBinPath(bin) {
  const id = Object.prototype.hasOwnProperty.call(AUTH_BIN_PROVIDER, bin) ? AUTH_BIN_PROVIDER[bin] : null;
  return id ? cliPaths[id] : null;
}
async function authRun(bin, args, opts) {
  await ensureDetect(false);
  const p = await authBinPath(bin);
  if (!p) return { code: null, stdout: '', stderr: '', missing: true, timedOut: false };
  return authRunner(p, args, opts);
}
const authApi = createAuth({
  run: authRun,
  openExternal: (url) => shell.openExternal(url),
  isInstalled: (id) => !!cliPaths[id],
});

// ---- Ajan kotaları (quota-main.js): araçların kendi sorgusu, modele mesaj gitmez ----
// DC_FAKE_KOTA (yalnız geliştirme) JSON ise gerçek CLI çalışmaz; DC_FAKE_AUTH açıkken de çalışmaz.
const quota = createQuota({
  spawn: spawnCli,
  binOf: async (id) => { await ensureDetect(false); return cliPaths[id]; },
  send: (s) => sendToWin('quota:changed', s),
  fake: !app.isPackaged && process.env.DC_FAKE_KOTA ? JSON.parse(process.env.DC_FAKE_KOTA) : AUTH_FAKE ? {} : null,
});
handleSecure('quota:list', () => quota.list(), () => ({}));
handleSecure('quota:refresh', () => quota.refreshAll(true), () => ({}));

handleSecure('auth:status', async () => {
  if (AUTH_FAKE) return AUTH.PROVIDERS.map((p) => AUTH.viewOf(p.id, { state: AUTH_FAKE[p.id] || 'unknown' }));
  await ensureDetect(false);
  return authApi.statusAll();
}, () => []);

handleSecure('auth:login', async (_e, id) => {
  if (AUTH_FAKE) return { ok: true, fake: true };
  await ensureDetect(false);
  return authApi.login(String(id || ''));
}, () => ({ ok: false, error: 'yetkisiz' }));

// Çıkış yalnızca renderer'daki uygulama içi onaydan sonra (confirmed === true) çalışır.
handleSecure('auth:logout', async (_e, id, confirmed) => {
  if (confirmed !== true) return { ok: false, error: 'onay-gerekli' };
  if (AUTH_FAKE) return { ok: true, fake: true };
  await ensureDetect(false);
  return authApi.logout(String(id || ''), { confirmed: true });
}, () => ({ ok: false, error: 'yetkisiz' }));

// ---- Eksik CLI'yı indirme ve kurma (cli-installer.js) ----
const cliInstaller = createCliInstaller({
  fetch: (...a) => net.fetch(...a),
  send: (states) => sendToWin('cliInstall:changed', states),
  onInstalled: () => ensureDetect(true),
  dir: path.join(app.getPath('userData'), 'cli-downloads'),
  targets: CLI_PATHS,
});
handleSecure('cliInstall:states', () => cliInstaller.states(), () => ({}));
handleSecure('cliInstall:download', (_e, id) => cliInstaller.download(id));
handleSecure('cliInstall:install', (_e, id) => cliInstaller.install(id));
handleSecure('cliInstall:dismiss', (_e, id) => cliInstaller.dismiss(id));

handleSecure('auth:openOfficial', async (_e, id) => {
  try {
    return await authApi.openOfficial(String(id || ''));
  } catch (e) {
    return { ok: false, error: 'acilamadi' };
  }
}, () => ({ ok: false, error: 'yetkisiz' }));

handleSecure('auth:helperGet', () => {
  const d = JS.readJson(authHelperFile(), null);
  return { dismissed: !!d && d.v === 1 && d.dismissed === true };
}, () => ({ dismissed: true }));

handleSecure('auth:helperDismiss', () => {
  try {
    JS.writeJsonAtomic(authHelperFile(), { v: 1, dismissed: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'kaydedilemedi' };
  }
}, () => ({ ok: false, error: 'yetkisiz' }));

handleSecure('cli:stop', async (_e, slot, sid) => {
  if (!PV.isSlot(slot)) return fail(tr('Geçersiz yuva'));
  const st = stateFor(slot, SM.okSid(sid) ? sid : '');
  const c = st.proc;
  if (!c || !c.pid) return { ok: false, error: tr('Çalışan süreç yok') };
  st.stopRequested = true;
  const r = await killTree(c.pid);
  if (!r.ok) st.stopRequested = false;
  return r;
}, () => fail(tr('Yetkisiz istek')));

// ayrac: sağlayıcı değişti gibi durumlarda ekran kalır, yalnız konuşma bağı kopar ve araya bu yazı girer.
handleSecure('cli:clear', (_e, slot, sid, ayrac) => {
  if (!PV.isSlot(slot)) return { ok: false };
  const s2 = SM.okSid(sid) ? sid : '';
  Object.assign(stateFor(slot, s2), { session: null, linkRead: true });
  if (sessionMain) sessionMain.reset(slot, s2);
  if (sessionLive) {
    if (typeof ayrac === 'string' && ayrac) { sessionLive.setSession(slot, s2, null); sessionLive.setConvo(slot, s2, null); sessionLive.divider(slot, s2, ayrac); } else sessionLive.drop(slot, s2);
  }
  return { ok: true };
}, () => ({ ok: false }));

// ---- İkinci Beyin ----
// Notlar yalnızca kullanıcının seçtiği çalışma klasöründeki .dc-beyin/ altında durur; hiçbir şey indirilmez, model çağrısı yoktur.
// Yazma her zaman önizleme + onay sonrası, yalnızca onaylanan yollara yapılır; var olan dosya asla üzerine yazılmaz (ekleme/blok güncelleme).
let beyinCfg = { enabled: false, mode: 'ekonomik', dir: '' };
const BEYIN_READ_MAX = 256 * 1024;
const BEYIN_NOTE_MAX = 64 * 1024;
const sameDir = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// Beyin klasörü: var olan gerçek klasör; kullanıcı klasörü, sürücü kökü ve UNC kabul edilmez.
function resolveBeyinDir(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return { error: tr('Önce bir çalışma klasörü seç.') };
  const r = resolveCwd(raw);
  if (r.error) return { error: r.error };
  const p = path.resolve(r.cwd);
  if (sameDir(p, os.homedir())) return { error: tr('Kullanıcı klasörün kendisi seçilemez; bir proje klasörü seç.') };
  if (path.parse(p).root.toLowerCase() === p.toLowerCase()) return { error: tr('Sürücü kökü seçilemez; bir proje klasörü seç.') };
  return { dir: p };
}

function beyinCandidatePaths() {
  const names = Object.keys(BU.skeletonFiles()).map((n) => BU.BEYIN_DIR + '/' + n);
  return [...Object.values(BU.PROVIDER_FILES), ...names];
}

function readIfExists(file, max) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return { conflict: true };
    if (st.size > max) return { conflict: true };
    return { text: fs.readFileSync(file, 'utf8') };
  } catch (e) {
    return { text: null };
  }
}

function computeBeyinPlan(dir) {
  const files = {};
  const bad = new Set();
  for (const rel of beyinCandidatePaths()) {
    const r = readIfExists(path.join(dir, ...rel.split('/')), BEYIN_READ_MAX);
    if (r.conflict) bad.add(rel);
    files[rel] = r.conflict ? '' : r.text;
  }
  // Okunamayan ya da çok büyük dosyaya hiç dokunulmaz: 'conflict' olarak işaretlenir (yazılmaz).
  return BU.planSetup(files, ['claude', 'gpt', 'gemini']).map((x) => (bad.has(x.path)
    ? { path: x.path, action: 'conflict', content: '', preview: '', note: tr('Dosya okunamadı ya da çok büyük; dokunulmaz.') } : x));
}

function isInside(dir, rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\\') || rel.startsWith('/') || /(^|\/)\.\.(\/|$)/.test(rel)) return false;
  const abs = path.resolve(dir, ...rel.split('/'));
  return abs.toLowerCase().startsWith((path.resolve(dir) + path.sep).toLowerCase());
}

handleSecure('beyin:getConfig', () => ({ ...beyinCfg }), () => ({ enabled: false, mode: 'ekonomik', dir: '' }));

handleSecure('beyin:setConfig', (_e, c) => {
  const o = c && typeof c === 'object' ? c : {};
  let dir = '';
  if (typeof o.dir === 'string' && o.dir.trim()) {
    const r = resolveBeyinDir(o.dir);
    if (r.error) return fail(r.error);
    dir = r.dir;
  }
  beyinCfg = { enabled: o.enabled === true && !!dir, mode: BU.parseMode(o.mode), dir };
  return { ok: true, config: { ...beyinCfg } };
}, () => fail(tr('Yetkisiz istek')));

handleSecure('beyin:plan', (_e, dirRaw) => {
  const r = resolveBeyinDir(dirRaw);
  if (r.error) return fail(r.error);
  try {
    return { ok: true, dir: r.dir, plan: computeBeyinPlan(r.dir).map((x) => ({ path: x.path, action: x.action, preview: x.preview, note: x.note })) };
  } catch (err) {
    console.error(tr('[beyin] plan hatası:'), err && err.message);
    return fail(tr('Plan çıkarılamadı'));
  }
}, () => fail(tr('Yetkisiz istek')));

handleSecure('beyin:apply', (_e, dirRaw, paths) => {
  const r = resolveBeyinDir(dirRaw);
  if (r.error) return fail(r.error);
  if (!Array.isArray(paths) || !paths.length) return fail(tr('Onaylanan dosya yok.'));
  try {
    const approved = new Set(paths.filter((p) => typeof p === 'string'));
    const written = [];
    for (const item of computeBeyinPlan(r.dir)) {
      if (!approved.has(item.path) || !['create', 'append', 'update'].includes(item.action)) continue;
      if (!isInside(r.dir, item.path)) continue;
      const abs = path.resolve(r.dir, ...item.path.split('/'));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      // 'wx': dosya bu arada oluştuysa üzerine yazma; ekleme/güncelleme yalnızca az önce okunan metinden türetilmiştir.
      if (item.action === 'create') fs.writeFileSync(abs, item.content, { encoding: 'utf8', flag: 'wx' });
      else fs.writeFileSync(abs, item.content, 'utf8');
      written.push(item.path);
    }
    return { ok: true, written };
  } catch (err) {
    console.error(tr('[beyin] yazma hatası:'), err && err.message);
    return fail(tr('Dosyalar yazılamadı: ') + String(err && err.code ? err.code : 'hata'));
  }
}, () => fail(tr('Yetkisiz istek')));

// Not dosyalarını okuyup mod bütçesine göre özet üretir; hata olursa isteğe dokunulmaz.
function withBeyinDigest(message, cwd, isFirstMessage, slot) {
  try {
    // Yuvaya özgü bağlama varsa kendi klasörü ve modu geçerli; yoksa genel ayar.
    const ov = panelMain && slot ? panelMain.slotBrainOverride(slot, cwd) : null;
    const cfg = ov ? { enabled: true, dir: ov.dir, mode: ov.mode } : beyinCfg;
    if (!cfg.enabled || !cfg.dir || !sameDir(cwd, cfg.dir)) return message;
    if (!BU.shouldInject({ mode: cfg.mode, isFirstMessage })) return message;
    const rd = (n) => {
      const r = readIfExists(path.join(cfg.dir, BU.BEYIN_DIR, n), BEYIN_NOTE_MAX);
      return r.text || '';
    };
    const notes = { core: rd('Core.md'), kurallar: rd('Kurallar.md'), last: rd('Last-Session.md'), threads: rd('Threads.md'), journal: rd('Journal.md') };
    return BU.injectPrompt(message, BU.buildDigest({ notes, mode: cfg.mode, message }));
  } catch (err) {
    console.error(tr('[beyin] özet hatası:'), err && err.message);
    return message;
  }
}

// ---- Sohbet (mIRC tarzı) ----
// Sunucu AYRI bir Node sürecidir (chat-server-proc.js); bu süreç yalnızca onu yönetir, istemci olarak bağlanır
// ve olayları renderer'a iletir. Renderer ağa çıkmaz (CSP connect-src 'none'). Dosya/komut aktarımı yoktur.
// ---- Panel sekmeleri / panel bazlı beyin ----
let panelMain = null;
let sessionMain = null;
let sessionLive = null; // açık oturumların kalıcı hali (session-live.js)
let skillMain = null;
let gitMain = null;
const ctxOf = (c) => (c && typeof c === 'object' ? c : {});
handleSecure('panel:get', (_e, ctx) => (panelMain ? panelMain.get(ctxOf(ctx)) : null), () => null);
handleSecure('panel:save', (_e, slot, part, value) => (panelMain ? panelMain.savePart(String(slot), String(part), value) : { ok: false }), () => ({ ok: false }));
handleSecure('panel:presetsGet', () => (panelMain ? panelMain.presetsGet() : null), () => null);
handleSecure('panel:presetsSave', (_e, st) => (panelMain ? panelMain.presetsSave(st && typeof st === 'object' ? st : {}) : { ok: false }), () => ({ ok: false }));
handleSecure('panel:sendOverride', (_e, slot, v) => (panelMain ? panelMain.setSendOverride(String(slot), String(v)) : { ok: false }), () => ({ ok: false }));
handleSecure('panel:ack', (_e, slot, id, action) => (panelMain ? panelMain.ack(String(slot), String(id), String(action)) : { ok: false }), () => ({ ok: false }));
const rz = (r) => (r && r.error && !r.reason ? { ...r, reason: r.error } : r);
const isDetach = (a) => a === 'detach' || a === 'disconnect';
handleSecure('panel:brainSave', (_e, o, ctx) => { const q = ctxOf(o); return panelMain ? rz(panelMain.brainSave(String(q.slot), String(q.kind), String(q.text || ''), ctxOf(ctx))) : { ok: false }; }, () => ({ ok: false }));
handleSecure('panel:search', (_e, slot, query, ctx) => {
  if (!panelMain) return { ok: false, lines: [], results: [] };
  const r = rz(panelMain.search(String(slot), String(query || ''), ctxOf(ctx)));
  return { ...r, results: (r.lines || []).map((x) => ({ text: x })) };
}, () => ({ ok: false, lines: [], results: [] }));
const planView = (r) => (r && r.ok && r.items ? { ...r, files: r.items.map((x) => ({ path: x.path, action: x.action })), preview: r.items.map((x) => x.path + ': ' + (x.preview || x.action)).join('\n') } : rz(r));
handleSecure('panel:slotPlan', (_e, slot, action, ctx) => (panelMain ? planView(panelMain.slotPlan(String(slot), isDetach(action) ? 'detach' : 'attach', ctxOf(ctx))) : { ok: false }), () => ({ ok: false }));
handleSecure('panel:slotApply', (_e, slot, action, ctx) => (panelMain ? rz(panelMain.slotApply(String(slot), isDetach(action) ? 'detach' : 'attach', ctxOf(ctx))) : { ok: false }), () => ({ ok: false }));
handleSecure('panel:setBrainMode', (_e, slot, mode) => (panelMain ? panelMain.setBrainMode(String(slot), String(mode)) : { ok: false }), () => ({ ok: false }));

// ---- XP / seviye / yemek ----
let progress = null;
// ---- Oturum sekmeleri / Token tasarrufu ----
handleSecure('session:get', () => (sessionMain ? { ...sessionMain.get(), logs: sessionLive ? sessionLive.load(sessionMain.get().state) : {} } : null), () => null);
// Renderer tam durumu gönderir; ana süreç session-utils ile yeniden doğrular (bilinmeyen alan/sağlayıcı/uzunluk atılır).
handleSecure('session:save', (_e, st) => (sessionMain ? sessionMain.setState(st) : { ok: false }), () => ({ ok: false }));
handleSecure('session:usage', (_e, slot, sid) => (sessionMain && PV.isSlot(slot) && SM.okSid(sid) ? sessionMain.usage(slot, sid) : { tokens: 0, turns: 0 }), () => ({ tokens: 0, turns: 0 }));

// ---- Ortak beceri (skill) deposu ----
const skFail = () => ({ ok: false, error: tr('Kullanılamıyor') });
// Sosyal profil (yerel): favori müzik, projeler, bildirim kutusu. Ağ yok; doğrulama burada.
const socialFile = () => path.join(app.getPath('userData'), 'social.json');
handleSecure('social:get', () => SOC.sanitizeSocial(JS.readJson(socialFile(), null)), () => SOC.emptyState());
handleSecure('social:save', (_e, st) => {
  try {
    const clean = SOC.sanitizeSocial(st);
    JS.writeJsonAtomic(socialFile(), clean);
    return { ok: true, state: clean };
  } catch (err) {
    console.error(tr('[social] yazma hatası:'), err && err.message);
    return { ok: false };
  }
}, () => ({ ok: false }));
// Git sekmesi: giriş GitHub CLI ile kullanıcının kendi terminalinde; token uygulamaya hiç girmez. Yazan işlemler izinsiz çalışmaz.
const gitFail = () => ({ ok: false, error: tr('Kullanılamıyor') });
const gitStr = (v) => (typeof v === 'string' ? v : '');
handleSecure('git:status', () => (gitMain ? gitMain.status() : null), () => null);
handleSecure('git:login', () => (gitMain ? gitMain.login() : gitFail()), gitFail);
handleSecure('git:repos', () => (gitMain ? gitMain.repos() : gitFail()), gitFail);
handleSecure('git:link', (_e, o, n, d) => (gitMain ? gitMain.link(gitStr(o), gitStr(n), gitStr(d)) : gitFail()), gitFail);
handleSecure('git:repoStatus', (_e, d) => (gitMain ? gitMain.repoStatus(gitStr(d)) : gitFail()), gitFail);
handleSecure('git:diff', (_e, d, f, st) => (gitMain ? gitMain.diff(gitStr(d), gitStr(f), st === true) : gitFail()), gitFail);
handleSecure('git:log', (_e, d) => (gitMain ? gitMain.log(gitStr(d)) : gitFail()), gitFail);
handleSecure('git:prepare', (_e, kind, p) => (gitMain ? gitMain.prepare(gitStr(kind), p) : gitFail()), gitFail);
handleSecure('git:write', (_e, kind, p, gid) => (gitMain ? gitMain.doWrite(gitStr(kind), p, gitStr(gid)) : gitFail()), gitFail);
handleSecure('git:setConsole', (_e, on) => (gitMain ? gitMain.setConsole(on === true) : gitFail()), gitFail);
handleSecure('git:openConsole', (_e, d) => (gitMain ? gitMain.openConsole(gitStr(d)) : gitFail()), gitFail);
handleSecure('git:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: tr('Klasör seç'), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths.length) return { ok: false };
  return { ok: true, dir: r.filePaths[0] };
}, gitFail);
handleSecure('skill:status', () => (skillMain ? skillMain.status() : null), () => null);
handleSecure('skill:setConfig', (_e, c) => (skillMain ? skillMain.setConfig(c) : skFail()), skFail);
handleSecure('skill:pick', async (_e, kind) => {
  if (!skillMain) return skFail();
  const folder = kind === 'folder';
  const r = await dialog.showOpenDialog(win, {
    title: folder ? tr('Beceri klasörü seç') : tr('Beceri dosyalarını seç'),
    properties: folder ? ['openDirectory'] : ['openFile', 'multiSelections'],
  });
  if (r.canceled || !r.filePaths.length) return { ok: true, canceled: true };
  const read = skillMain.readPicked(r.filePaths, folder);
  const st = skillMain.stage(read.files);
  return { ok: true, stageId: st.id, files: st.files, skipped: read.skipped };
}, skFail);
handleSecure('skill:publish', (_e, input) => (skillMain ? skillMain.publish(input) : skFail()), skFail);

handleSecure('progress:get', () => (progress ? progress.get() : null), () => null);
handleSecure('progress:feed', (_e, who, confirmed) => (progress ? progress.feed(String(who), confirmed === true) : { ok: false }), () => ({ ok: false }));
handleSecure('progress:setSkin', (_e, who, id) => (progress ? progress.setSkin(String(who), String(id)) : { ok: false }), () => ({ ok: false }));
handleSecure('progress:restore-backup', () => (progress ? progress.restoreBackup() : { ok: false }), () => ({ ok: false }));

// ---- Vitrin / çiçek bahçesi ----
let vitrin = null;
const vFail = () => ({ ok: false, reason: 'unavailable' });
handleSecure('vitrin:get', () => (vitrin ? vitrin.get() : null), () => null);
handleSecure('vitrin:plant', (_e, pot, sp) => (vitrin ? vitrin.plant(String(pot), String(sp)) : vFail()), vFail);
handleSecure('vitrin:water', (_e, pot) => (vitrin ? vitrin.water(String(pot)) : vFail()), vFail);
handleSecure('vitrin:cut', (_e, pot) => (vitrin ? vitrin.cut(String(pot)) : vFail()), vFail);
handleSecure('vitrin:clearPot', (_e, pot) => (vitrin ? vitrin.clearPot(String(pot)) : vFail()), vFail);
handleSecure('vitrin:removeCut', (_e, id) => (vitrin ? vitrin.removeCut(String(id)) : vFail()), vFail);
handleSecure('vitrin:markSeen', (_e, pot, ratio) => (vitrin ? vitrin.markSeen(String(pot), Number(ratio)) : vFail()), vFail);
handleSecure('vitrin:place', (_e, slot, prop) => (vitrin ? vitrin.place(String(slot), String(prop)) : vFail()), vFail);
handleSecure('vitrin:unplace', (_e, slot) => (vitrin ? vitrin.unplace(String(slot)) : vFail()), vFail);
handleSecure('vitrin:setTv', (_e, patch) => (vitrin ? vitrin.setTv(patch) : vFail()), vFail);
handleSecure('vitrin:setVisibility', (_e, v) => (vitrin ? vitrin.setVisibility(String(v)) : vFail()), vFail);
handleSecure('vitrin:setRoom', (_e, id) => (vitrin ? vitrin.setRoom(String(id)) : vFail()), vFail);
handleSecure('vitrin:setTvModel', (_e, id) => (vitrin ? vitrin.setTvModel(String(id)) : vFail()), vFail);
handleSecure('vitrin:setPos', (_e, prop, x, y) => (vitrin ? vitrin.setPos(String(prop), x, y) : vFail()), vFail);
handleSecure('vitrin:resetPos', () => (vitrin ? vitrin.resetPos() : vFail()), vFail);
// Profil pozu + görünüm (k/c: skin kimliği ya da null). Doğrulama vitrin-utils.setProfile'da.
handleSecure('vitrin:setProfile', (_e, pose, k, c) => (vitrin ? vitrin.setProfile({
  pose: String(pose), look: { k: k == null ? null : String(k), c: c == null ? null : String(c) },
}) : vFail()), vFail);

let chatMgr = null;
let chatClientOn = false; // son sohbet durumu (olaylardan): istemci 'on' mu; oturum sayacı bunu okur
function noteChatEvent(ev) {
  if (ev && ev.type === 'state' && ev.state && ev.state.client) chatClientOn = ev.state.client.status === 'on';
}
function getChat() {
  if (!chatMgr) {
    chatMgr = createChatManager({
      emit: (ev) => {
        noteChatEvent(ev);
        sendToWin('chat:event', ev);
      },
      userDataDir: app.getPath('userData'),
      vitrinProvider: {
        visibility: () => (vitrin ? vitrin.visibility() : 'off'),
        summary: () => (vitrin ? vitrin.summary() : null),
      },
      // Arkadaslara durum kapisi: tercih ve paylasim secimleri sohbet katmanina okunur.
      getPresence: () => getChatStore().prefsGet().presence,
      getShare: () => {
        const p = getChatStore().prefsGet();
        return { session: p.shareSession === true, music: p.shareMusic === true };
      },
      getSession: () => {
        const s = getSessionTracker().get();
        return s.online ? { cur: Math.floor(s.currentMs / 1000), tot: Math.floor(s.totalMs / 60000) } : null;
      },
    });
  }
  return chatMgr;
}
// Kanal daveti: pencere arkadaysa Windows bildirimi de çıkar; ✓ ve ✕ programın içindeki karttadır.
function notifyInvite(invite) {
  if (!isWinAway() || !Notification.isSupported()) return;
  const n = new Notification({ title: tr('Kanal daveti'), body: tr`${invite.from} seni #${invite.name} kanalına davet ediyor.`, silent: true });
  liveNotes.add(n);
  n.on('click', () => { liveNotes.delete(n); if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  n.on('close', () => liveNotes.delete(n));
  n.show();
}
// ---- Lobi (ortak rehber + genel oda): istemci ana süreçte; renderer ağa çıkmaz ----
let lobiMain = null;
function getLobi() {
  if (!lobiMain) {
    const { createLobiMain } = require('./chat/lobby-main');
    lobiMain = createLobiMain({
      dir: app.getPath('userData'),
      emit: (ev) => {
        sendToWin('lobi:event', ev);
        if (ev.type === 'invites' && ev.fresh) notifyInvite(ev.fresh);
      },
      // Sohbet tercihi verilmeden (ve "gizli" seçilmeden) Lobi’ye bağlanılmaz.
      allowConnect: () => lobiMayConnect(),
      // Odaya katılmak "Arkadaşlara çevrimiçi" durumunu da seçer; eski sürümler bunu yapmıyordu (tek seferlik düzeltme).
      onLegacyJoin: () => {
        if (getChatStore().prefsGet().presence === 'hidden') getChatStore().setPrefs({ presence: 'friends' });
      },
      // Oda adresi: yalnız açık tünel adresi ve yalnız kullanıcı paylaşmayı seçtiyse gönderilir.
      roomAddress: async () => {
        try {
          const r = await getChat().state();
          const s = r && r.state ? r.state : r;
          return s && s.tunnel && s.tunnel.status === 'up' && typeof s.tunnel.url === 'string' ? s.tunnel.url : null;
        } catch (e) { return null; }
      },
    });
  }
  return lobiMain;
}
const lobiFail = () => ({ ok: false, error: tr('Yetkisiz istek') });
handleSecure('lobi:get', () => {
  const r = getLobi().get();
  // Arayüz sözleşmesi: state = { status, error }.
  return { ...r, state: { status: r.state, error: r.error || null } };
}, lobiFail);
handleSecure('lobi:setConfig', (_e, c) => {
  const o = c && typeof c === 'object' ? c : {};
  const p = {};
  if (typeof o.url === 'string') p.url = o.url.slice(0, 300);
  if (typeof o.name === 'string') p.name = o.name.slice(0, 40);
  if (typeof o.visible === 'boolean') p.visible = o.visible;
  if (typeof o.shareRoom === 'boolean') p.shareRoom = o.shareRoom;
  return getLobi().setConfig(p);
}, lobiFail);
handleSecure('lobi:send', (_e, text) => getLobi().send(typeof text === 'string' ? text.slice(0, 1000) : ''), lobiFail);
handleSecure('lobi:kick', (_e, fp) => getLobi().kick(typeof fp === 'string' ? fp.slice(0, 40) : ''), lobiFail);
handleSecure('lobi:ban', (_e, fp) => getLobi().ban(typeof fp === 'string' ? fp.slice(0, 40) : ''), lobiFail);
handleSecure('lobi:unban', (_e, fp) => getLobi().unban(typeof fp === 'string' ? fp.slice(0, 40) : ''), lobiFail);
handleSecure('lobi:banlist', () => getLobi().banlist(), lobiFail);
handleSecure('lobi:me', () => getLobi().me(), lobiFail);
handleSecure('lobi:channel', (_e, op, name, arg) => getLobi().channel(str(op, 20), str(name, 40), str(arg, 2000)), lobiFail);
handleSecure('lobi:channelFile', (_e, o) => getLobi().channelFile(str(o && o.ch, 40), str(o && o.name, 300), Buffer.from(str(o && o.data, 15e6), 'base64')), lobiFail);
handleSecure('lobi:channelGetFile', (_e, id) => getLobi().channelGetFile(str(id, 40)), lobiFail);
handleSecure('lobi:channelSaveFile', (_e, id) => saveChatFile(getLobi().channelGetFile(str(id, 40))), lobiFail);

// ---- Atari (vitrin kabini oyunu): pencere ve skor verisi ana süreçte; oyun penceresi yalnız bu kapılardan konuşur ----
let atariMgr = null;
function getAtari() {
  if (!atariMgr) {
    const { createAtariWindowManager } = require('./atari-main');
    atariMgr = createAtariWindowManager({ BrowserWindow, path, dir: path.join(UI_DIR, 'atari'), isDev: !app.isPackaged });
  }
  return atariMgr;
}
let atariData = null;
// Skor istemcisi (atari-scores.js) yoksa Atari hazır değildir; bu yüzden dosya varlığı denetlenir.
function getAtariData() {
  if (!atariData) {
    if (!fs.existsSync(path.join(__dirname, 'atari-scores.js'))) return null;
    const { createAtariData } = require('./atari-scores');
    atariData = createAtariData({
      dir: app.getPath('userData'),
      store: { read: JS.readJson, write: JS.writeJsonAtomic },
      identityLoader: (d) => require('./chat/lobby-main').defaultIdentityLoader(d, { read: JS.readJson, write: JS.writeJsonAtomic }),
      getLobiUrl: () => {
        try {
          const r = getLobi().get();
          return r && r.config && typeof r.config.url === 'string' ? r.config.url : '';
        } catch (e) {
          return '';
        }
      },
      getPresence: () => getChatStore().prefsGet().presence,
    });
  }
  return atariData;
}
const atariFail = () => ({ ok: false, error: tr('Yetkisiz istek') });
const atariNotReady = () => ({ ok: false, error: tr('Atari hazır değil') });
const isIntIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const withAtariData = (fn) => {
  const d = getAtariData();
  return d ? fn(d) : atariNotReady();
};
// Atari kapıları. from: 'main' (ana pencere) ve/veya 'atari' (oyun penceresi). Diğer gönderenler sabit yanıt alır.
function handleAtari(channel, from, fn, fallback) {
  ipcMain.handle(channel, (event, ...args) => {
    const allowed = (from.includes('main') && isOwnWin(event)) ||
      (from.includes('atari') && !!atariMgr && atariMgr.owns(event.sender));
    if (!allowed) return typeof fallback === 'function' ? fallback() : fallback;
    return fn(event, ...args);
  });
}
handleAtari('atari:open', ['main'], () => getAtari().open(), atariFail);
handleAtari('atari:close', ['atari'], () => getAtari().close(), atariFail);
handleAtari('atari:data:get', ['main', 'atari'], () => withAtariData((d) => d.get()), atariFail);
handleAtari('atari:data:setConsent', ['main', 'atari'], (_e, on) => withAtariData((d) => d.setConsent(on === true)), atariFail);
handleAtari('atari:data:setName', ['main', 'atari'], (_e, s) => (
  typeof s === 'string' && s.length <= 20 ? withAtariData((d) => d.setName(s)) : { ok: false, error: tr('Geçersiz ad') }
), atariFail);
handleAtari('atari:data:recordLocal', ['atari'], (_e, n) => (
  isIntIn(n, 0, 10000000) ? withAtariData((d) => d.recordLocal(n)) : { ok: false, error: tr('Geçersiz skor') }
), atariFail);
handleAtari('atari:data:submit', ['atari'], (_e, o) => {
  const x = o && typeof o === 'object' ? o : {};
  if (!isIntIn(x.score, 0, 10000000) || !isIntIn(x.dur, 0, 86400)) return { ok: false, error: tr('Geçersiz skor') };
  return withAtariData((d) => d.submit({ score: x.score, dur: x.dur }));
}, atariFail);
handleAtari('atari:data:list', ['atari'], () => withAtariData((d) => d.list()), atariFail);

const chatFail = () => fail(tr('Yetkisiz istek'));
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
handleSecure('chat:state', async () => {
  const r = await getChat().state();
  return r && r.state ? r.state : r;
}, chatFail);
handleSecure('chat:serverStart', (_e, o) => getChat().serverStart({ lan: !!o && o.lan === true }), chatFail);
handleSecure('chat:serverStop', () => getChat().serverStop(), chatFail);
handleSecure('chat:join', (_e, o) => {
  const x = o && typeof o === 'object' ? o : {};
  return getChat().join({ address: str(x.address, 300), password: str(x.password, 200), name: str(x.name, 40) });
}, chatFail);
handleSecure('chat:leave', () => getChat().leave(), chatFail);
handleSecure('chat:sendMsg', (_e, t) => getChat().sendMsg(str(t, 2000)), chatFail);
handleSecure('chat:sendPm', (_e, to, t) => getChat().sendPm(str(to, 40), str(t, 2000)), chatFail);
// Dosya sayfadan base64 gelir (kabuğun köprüsü yalnız JSON taşır); sayfaya ikili döner.
handleSecure('chat:sendFile', (_e, o) => getChat().sendFile({ name: str(o && o.name, 300), to: str(o && o.to, 40), data: Buffer.from(str(o && o.data, 15e6), 'base64') }), chatFail);
handleSecure('chat:getFile', (_e, id) => getChat().getFile(str(id, 40)), chatFail);
handleSecure('chat:saveFile', async (_e, id) => {
  return saveChatFile(await getChat().getFile(str(id, 40)));
}, chatFail);
function saveChatFile(file) {
  if (!file.ok) return file;
  const saved = saveDownload(app.getPath('downloads'), file.name, file.data);
  shell.showItemInFolder(saved); // dosya asla kendiliğinden açılmaz
  return { ok: true, name: path.basename(saved) };
}
handleSecure('chat:nudge', (_e, to) => getChat().nudge(str(to, 40)), chatFail);
handleSecure('chat:mute', (_e, name, on) => getChat().mute(str(name, 40), on === true), chatFail);
handleSecure('chat:tunnelInfo', () => getChat().tunnelInfo(), chatFail);
handleSecure('chat:tunnelPick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: tr('cloudflared programını seç'),
    properties: ['openFile'],
    filters: [{ name: 'cloudflared', extensions: ['exe'] }],
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, error: tr('Seçim iptal edildi') };
  return getChat().tunnelSetPath(r.filePaths[0]);
}, chatFail);
handleSecure('chat:tunnelStart', (_e, o) => getChat().tunnelStart({ confirmUntrusted: !!o && o.confirmUntrusted === true }), chatFail);
// Otomatik kurulum: yalnızca sabitlenmiş sürüm, kullanıcı onayı (confirm) ile; ayrıntılar chat-manager/tunnel-installer'da.
handleSecure('chat:tunnelInstallInfo', () => getChat().tunnelInstallInfo(), chatFail);
handleSecure('chat:tunnelInstall', (_e, version) => getChat().tunnelInstall({ confirm: true, version: str(version, 40) }), chatFail);
handleSecure('chat:openChat', (_e, o) => {
  const x = o && typeof o === 'object' ? o : {};
  return getChat().openChat({ internet: x.internet === true, lan: x.lan === true, name: str(x.name, 40) });
}, chatFail);
handleSecure('chat:friendRequest', (_e, name) => getChat().friendRequest(str(name, 40)), chatFail);
handleSecure('chat:friendRespond', (_e, fp, accept) => getChat().friendRespond(str(fp, 40), accept === true), chatFail);
handleSecure('chat:friendRemove', (_e, fp) => getChat().friendRemove(str(fp, 40)), chatFail);
handleSecure('chat:friendBlock', (_e, fp, on) => getChat().friendBlock(str(fp, 40), on === true), chatFail);
handleSecure('chat:tunnelStop', () => getChat().tunnelStop(), chatFail);
handleSecure('chat:vitrinGet', (_e, name) => getChat().vitrinGet(str(name, 40)), chatFail);
handleSecure('chat:radioPublish', (_e, o) => {
  const x = o && typeof o === 'object' ? o : {};
  return getChat().radioPublish({ on: x.on === true, vid: typeof x.vid === 'string' ? x.vid.slice(0, 20) : '', pos: Number(x.pos), playing: x.playing === true });
}, chatFail);

// ---- Masaüstü bildirimleri ----
// Pencere odaktayken bildirim ya da ses yok. Bildirime tıklanınca ilgili yuva öne gelir.
function isWinAway() {
  return !!win && !win.isDestroyed() && (!win.isFocused() || win.isMinimized() || !win.isVisible());
}

function focusPanelFromNotice(slot) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  sendToWin('ui:focus-panel', slot);
}

// Bildirim başlığı: "<Sağlayıcı adı> (sol/sağ)", ör. "Claude (sol) bitti".
function maybeNotify(slot, provider, ev, st) {
  if (!notifyCfg.enabled || !isWinAway()) return;
  if (!Notification.isSupported()) return;
  const notice = Notify.buildNotice(PV.slotTitle(slot, provider), ev, st.replySnip);
  if (!notice) return;
  const n = new Notification({ title: notice.title, body: notice.body, silent: true });
  liveNotes.add(n);
  n.on('click', () => {
    liveNotes.delete(n);
    focusPanelFromNotice(slot);
  });
  n.on('close', () => liveNotes.delete(n));
  n.show();
  if (notifyCfg.sound) sendToWin('ui:beep', null);
}

handleSecure('notify:setConfig', (_e, cfg) => {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  notifyCfg = { enabled: c.enabled === true, sound: c.sound === true };
  return { ok: true };
}, () => ({ ok: false }));

handleSecure('notify:getConfig', () => ({ enabled: notifyCfg.enabled, sound: notifyCfg.sound }),
  () => ({ enabled: false, sound: false }));

// Uygulama içi ajan bildirimleri: arayüz dosyaya yalnız bildirim kimliği + sıra numarasıyla ulaşır.
const anFail = () => ({ ok: false });
const anCall = (fn) => async (_e, ...a) => { try { return agentNotes ? await fn(...a) : anFail(); } catch (err) { console.error('[bildirim]', err && err.message); return { ok: false, error: tr('İşlem yapılamadı.') }; } };
handleSecure('notes:list', () => (agentNotes ? agentNotes.list() : []), () => []);
handleSecure('notes:read', anCall((id, on) => agentNotes.setRead(id, on === true)), anFail);
handleSecure('notes:pin', anCall((id, on) => agentNotes.setPinned(id, on === true)), anFail);
handleSecure('notes:answer', anCall((id, t) => agentNotes.answer(id, t)), anFail);
handleSecure('notes:remove', anCall((id) => agentNotes.remove(id)), anFail);
handleSecure('notes:readAll', anCall(() => agentNotes.readAll()), anFail);
handleSecure('notes:clearRead', anCall(() => agentNotes.clearRead()), anFail);
handleSecure('notes:file', anCall((id, i) => agentNotes.fileInfo(id, i)), anFail);
handleSecure('notes:open', anCall((id, i) => agentNotes.openFile(id, i)), anFail);
handleSecure('notes:run', anCall((id, i) => agentNotes.runFile(id, i)), anFail);
handleSecure('notes:settings', () => (agentNotes ? agentNotes.settings() : { allowRun: false }), () => ({ allowRun: false }));
handleSecure('notes:setAllowRun', anCall((on) => agentNotes.setAllowRun(on === true)), anFail);
handleSecure('notes:trash', anCall((id, list) => agentNotes.trashFiles(id, list)), anFail);
handleSecure('notes:reveal', anCall((id, i) => agentNotes.reveal(id, i)), anFail);

// ---- Oturum geçmişi (yazma) ----
// Tur bittikten sonra çağrılır. Hata asla paneli bozmaz: yalnızca konsola yazılır.
function recordTurn(raw) {
  if (!historyEnabled) return;
  try {
    const rec = HU.makeRecord(raw, new Date(), crypto.randomBytes(4).toString('hex'));
    if (rec) HS.appendRecord(historyDir(), rec);
  } catch (err) {
    console.error(tr('[history] kayıt yazılamadı:'), err && err.message);
  }
}

// ---- Çalışma alanı profilleri ----
// Dosya yolu yalnızca bu süreçte kalır; renderer'a verilmez. Yazma hatasının ayrıntısı renderer'a gitmez.
// ---- Sohbet yerel deposu (geçmiş, kota, okunmamışlar, çevrimiçi tercihi): ana süreçte; renderer dosyaya dokunmaz ----
let chatStore = null;
function getChatStore() {
  if (!chatStore) {
    const { createChatStore } = require('./chat/chat-store-main');
    chatStore = createChatStore({
      dir: app.getPath('userData'),
      emit: (ev) => sendToWin('chatStore:event', ev),
    });
  }
  return chatStore;
}
// Lobi kapısı: seçim yapılmamışsa açıktır; açılışta sorulması istenmişse karar beklenir, tercih "arkadaşlara çevrimiçi" ise bağlanılabilir.
function lobiMayConnect() {
  const p = getChatStore().prefsGet();
  return p.decided === true && p.presence === 'friends';
}
const chatStoreFail = () => ({ ok: false, error: tr('Yetkisiz istek') });
const chatStorePrefs = () => getChatStore().prefsGet();
const pickPrefs = (p) => {
  const o = p && typeof p === 'object' ? p : {};
  const r = {};
  if (o.presence === null || typeof o.presence === 'string') r.presence = o.presence;
  if (typeof o.remember === 'boolean') r.remember = o.remember;
  if (typeof o.shareSession === 'boolean') r.shareSession = o.shareSession;
  if (typeof o.shareMusic === 'boolean') r.shareMusic = o.shareMusic;
  return r;
};
// Tercih/karar değişince Lobi bağlantısı kapıyı yeniden okur.
function refreshLobiGate() {
  if (lobiMain) lobiMain.refresh();
}
// Tercih ya da paylaşım değişimi: süre önce ESKİ durumla sayılır; sonra Lobi kapısı, sohbet kapısı ve süre yeniden okunur.
function prefsChanged(fn) {
  if (sessionTracker) sessionTracker.tick();
  const r = fn();
  refreshLobiGate();
  if (chatMgr && typeof chatMgr.applyPresence === 'function') {
    try {
      const x = chatMgr.applyPresence();
      if (x && typeof x.catch === 'function') x.catch(() => {});
    } catch (e) {
      /* sohbet katmanı hatası tercih kaydını bozmaz */
    }
  }
  if (sessionTracker) sessionTracker.tick();
  return r;
}
// ---- Oturum süresi (chat-session-main.js): açılıştan itibaren sayılır; yalnız çevrimiçiyken ----
let sessionTracker = null;
// Çevrimiçi: tercih "arkadaşlara çevrimiçi" VE (sohbet istemcisi açık VEYA Lobi bağlı ve görünür).
function sessionOnline() {
  if (chatStorePrefs().presence !== 'friends') return false;
  if (chatClientOn) return true;
  const lb = lobiMain ? lobiMain.get() : null;
  return !!(lb && lb.state === 'online' && lb.config && lb.config.visible === true);
}
function getSessionTracker() {
  if (!sessionTracker) {
    const { createSessionTracker } = require('./chat/chat-session-main');
    sessionTracker = createSessionTracker({
      dir: app.getPath('userData'),
      emit: (ev) => sendToWin('chatSession:event', ev),
      isOnline: () => sessionOnline(),
    });
  }
  return sessionTracker;
}
handleSecure('chatSession:get', () => getSessionTracker().get(), () => ({ totalMs: 0, currentMs: 0, online: false }));
// Su an calan parca: arkadaslara yalniz shareMusic aciksa gider (kural chat katmaninda).
function setNowPlaying(np) {
  const c = getChat();
  return typeof c.setNowPlaying === 'function' ? c.setNowPlaying(np) : { ok: true };
}
handleSecure('chat:setNowPlaying', (_e, o) => {
  if (o === null || o === undefined) return setNowPlaying(null);
  if (typeof o !== 'object') return fail(tr('Geçersiz parça'));
  const name = str(o.name, 100);
  if (!name) return fail(tr('Geçersiz parça'));
  const np = { name };
  if (typeof o.id === 'string') np.id = str(o.id, 40);
  if (typeof o.list === 'string') np.list = str(o.list, 60);
  if (Number.isInteger(o.pos) && o.pos >= 0 && o.pos <= 86400) np.pos = o.pos;
  return setNowPlaying(np);
}, chatFail);
handleSecure('chatStore:get', () => getChatStore().get(), chatStoreFail);
handleSecure('chatStore:append', (_e, id, meta, msg) => {
  const m = meta && typeof meta === 'object' ? meta : {};
  const g = msg && typeof msg === 'object' ? msg : {};
  return getChatStore().append(
    str(id, 80),
    { kind: str(m.kind, 10), label: str(m.label, 40) },
    { from: str(g.from, 40), text: str(g.text, 2000), ts: g.ts, self: g.self === true },
  );
}, chatStoreFail);
handleSecure('chatStore:markUnread', (_e, id) => getChatStore().markUnread(str(id, 80)), chatStoreFail);
handleSecure('chatStore:clearUnread', (_e, id) => getChatStore().clearUnread(str(id, 80)), chatStoreFail);
handleSecure('chatStore:clear', (_e, ids) => getChatStore().clear(
  Array.isArray(ids) ? ids.slice(0, 100).map((x) => str(x, 80)) : [],
), chatStoreFail);
handleSecure('chatStore:clearAll', () => getChatStore().clearAll(), chatStoreFail);
handleSecure('chatStore:addQuota', () => getChatStore().addQuota(), chatStoreFail);
handleSecure('chatStore:setPrefs', (_e, p) => prefsChanged(() => getChatStore().setPrefs(pickPrefs(p))), chatStoreFail);
handleSecure('chatStore:decide', (_e, p) => prefsChanged(() => getChatStore().decide(pickPrefs(p))), chatStoreFail);

const profilesFile = () => path.join(app.getPath('userData'), 'profiles.json');
function loadProfiles() {
  return PU.sanitizeStore(JS.readJson(profilesFile(), null));
}
function saveProfiles(store) {
  try {
    JS.writeJsonAtomic(profilesFile(), store);
    return { ok: true, profiles: store.profiles };
  } catch (err) {
    console.error(tr('[profiles] yazma hatası:'), err && err.message);
    return fail(tr('Profil kaydedilemedi'));
  }
}

handleSecure('profiles:list', () => loadProfiles().profiles, () => []);

// Kimliği yalnızca main üretir; renderer'dan gelen veri sanitizeProfile'dan geçer.
handleSecure('profiles:save', (_e, data) => {
  const r = PU.addProfile(loadProfiles(), data, crypto.randomUUID());
  return r.error ? fail(r.error) : saveProfiles(r);
}, () => fail(tr('Yetkisiz istek')));

handleSecure('profiles:rename', (_e, id, name) => {
  const r = PU.renameProfile(loadProfiles(), id, name);
  return r.error ? fail(r.error) : saveProfiles(r);
}, () => fail(tr('Yetkisiz istek')));

handleSecure('profiles:delete', (_e, id) => {
  const r = PU.deleteProfile(loadProfiles(), id);
  return r.error ? fail(r.error) : saveProfiles(r);
}, () => fail(tr('Yetkisiz istek')));

// ---- İstem şablonları ----
// Dosya yolu yalnızca bu süreçte kalır. Dosya hiç yoksa varsayılanlar yazılır (bir kez); kullanıcı hepsini silerse
// liste boş kalır, dosya var olduğu sürece tekrar tohumlanmaz. Bozuk dosyada varsayılanlar döner, yazılmaz.
const templatesFile = () => path.join(app.getPath('userData'), 'templates.json');
function loadTemplates() {
  const file = templatesFile();
  if (!fs.existsSync(file)) {
    const seed = TU.defaultStore();
    try {
      JS.writeJsonAtomic(file, seed);
    } catch (err) {
      console.error(tr('[templates] ilk yazma hatası:'), err && err.message);
    }
    return seed;
  }
  const raw = JS.readJson(file, null);
  if (!raw || !Array.isArray(raw.templates)) return TU.defaultStore();
  return TU.sanitizeStore(raw);
}
function saveTemplates(store) {
  try {
    JS.writeJsonAtomic(templatesFile(), store);
    return { ok: true, templates: store.templates };
  } catch (err) {
    console.error(tr('[templates] yazma hatası:'), err && err.message);
    return fail(tr('Şablon kaydedilemedi'));
  }
}

handleSecure('templates:list', () => ({ ok: true, templates: loadTemplates().templates }), () => fail(tr('Yetkisiz istek')));

// Kimliği yalnızca main üretir (id yoksa); renderer'dan gelen veri sanitize edilir.
handleSecure('templates:save', (_e, data) => {
  const r = TU.upsertTemplate(loadTemplates(), data, crypto.randomUUID());
  return r.error ? fail(r.error) : saveTemplates(r);
}, () => fail(tr('Yetkisiz istek')));

handleSecure('templates:delete', (_e, id) => {
  const r = TU.deleteTemplate(loadTemplates(), id);
  return r.error ? fail(r.error) : saveTemplates(r);
}, () => fail(tr('Yetkisiz istek')));

handleSecure('templates:reset', () => saveTemplates(TU.defaultStore()), () => fail(tr('Yetkisiz istek')));

// ---- Oturum geçmişi (IPC) ----
// Girdiler doğrulanır; hatada sabit boş sonuç döner (yol ya da hata ayrıntısı renderer'a gitmez).
const emptyHistory = () => ({ total: 0, items: [] });
const isDateStr = (v) => v === '' || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v));
const HISTORY_PROVIDER_FILTER = ['', ...PV.PROVIDER_IDS];

handleSecure('history:setEnabled', (_e, on) => {
  if (typeof on !== 'boolean') return fail(tr('Geçersiz değer'));
  historyEnabled = on;
  return { ok: true };
}, () => fail(tr('Yetkisiz istek')));

// Süzme sağlayıcıya göre (claude/gemini/gpt). Eski çağrılarda 'panel' alanı da kabul edilir.
handleSecure('history:search', (_e, q) => {
  const o = q && typeof q === 'object' ? q : null;
  if (!o || typeof o.q !== 'string' || o.q.length > 200) return emptyHistory();
  const provider = typeof o.provider === 'string' ? o.provider : typeof o.panel === 'string' ? o.panel : '';
  if (!HISTORY_PROVIDER_FILTER.includes(provider) || !isDateStr(o.from) || !isDateStr(o.to)) return emptyHistory();
  try {
    return HS.search(historyDir(), { q: o.q, provider, from: o.from, to: o.to });
  } catch (err) {
    console.error(tr('[history] arama hatası:'), err && err.message);
    return emptyHistory();
  }
}, emptyHistory);

handleSecure('history:get', (_e, id) => {
  try {
    return HS.getRecord(historyDir(), id);
  } catch (err) {
    console.error(tr('[history] okuma hatası:'), err && err.message);
    return null;
  }
}, () => null);

handleSecure('history:delete', (_e, id) => {
  try {
    return { ok: HS.deleteRecord(historyDir(), id) === true };
  } catch (err) {
    console.error(tr('[history] silme hatası:'), err && err.message);
    return { ok: false };
  }
}, () => ({ ok: false }));

handleSecure('history:clear', () => {
  try {
    HS.clearAll(historyDir());
    return { ok: true };
  } catch (err) {
    console.error(tr('[history] temizleme hatası:'), err && err.message);
    return { ok: false };
  }
}, () => ({ ok: false }));

handleSecure('history:stats', () => {
  try {
    const st = HS.stats(historyDir());
    return { count: st.count, bytes: st.bytes, enabled: historyEnabled };
  } catch (err) {
    console.error(tr('[history] istatistik hatası:'), err && err.message);
    return { count: 0, bytes: 0, enabled: historyEnabled };
  }
}, () => ({ count: 0, bytes: 0, enabled: false }));

// ---- Dialoglar ----
handleSecure('dialog:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
}, null);

handleSecure('music:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: tr('Müzik seç'),
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: tr('Ses'), extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'webm'] }],
  });
  if (r.canceled) return [];
  return r.filePaths.map((p) => ({ name: path.basename(p), src: pathToFileURL(p).href }));
}, () => []);

// ---- YouTube başlığı (oEmbed) ----
// Yalnızca kanonik watch?v= / playlist?list= adresleri; 5 sn zaman aşımı, en çok 100 KB yanıt, başlık en çok 120 karakter.
const YT_TITLE_TIMEOUT_MS = 5000;
const YT_TITLE_MAX_BYTES = 100 * 1024;
async function fetchYtTitle(url) {
  const target = YT.oembedUrl(url);
  if (!target) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), YT_TITLE_TIMEOUT_MS);
  try {
    const res = await net.fetch(target, { signal: ctrl.signal });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > YT_TITLE_MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const json = JSON.parse(Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8'));
    const t = json && typeof json.title === 'string' ? json.title.trim().slice(0, 120) : '';
    return t || null;
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
handleSecure('yt:title', (_e, url) => (typeof url === 'string' ? fetchYtTitle(url) : null), () => null);

// ---- Pencere ----
function toggleFullscreen() {
  if (!win) return;
  win.setFullScreen(!win.isFullScreen());
}

handleSecure('win:toggleFullscreen', () => toggleFullscreen(), null);
handleSecure('win:isFullscreen', () => (win ? win.isFullScreen() : false), false);
// Temalı pencere şeridi: Windows başlık çubuğu gizli, düğmeler sayfada (window-ui.js).
handleSecure('win:minimize', () => { if (win) win.minimize(); }, null);
handleSecure('win:toggleMaximize', () => { if (win) { if (win.isMaximized()) win.unmaximize(); else win.maximize(); } }, null);
handleSecure('win:close', () => { if (win) win.close(); }, null);
handleSecure('win:isMaximized', () => (win ? win.isMaximized() : false), false);

function handleShortcut(event, input) {
  if (input.type !== 'keyDown') return;
  if (input.key === 'F11') {
    event.preventDefault();
    toggleFullscreen();
    return;
  }
  if (input.control && !input.alt && !input.shift && ['1', '2', '3', '4', '5'].includes(input.key)) {
    event.preventDefault();
    sendToWin('ui:tab', ['console', 'music', 'browser', 'vitrin', 'profil'][Number(input.key) - 1]);
  }
}

function isAppUrl(url) {
  try {
    const u = new URL(url);
    const a = new URL(APP_INDEX_URL);
    return u.protocol === 'file:' && u.pathname === a.pathname;
  } catch (e) {
    return false;
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 900,
    minWidth: 900,
    minHeight: 700,
    backgroundColor: '#07060b',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden', // çubuk ve düğmeler temadan gelir (window.css); kenardan boyutlandırma ve yaslama durur
    title: 'Knight Shift',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      devTools: !app.isPackaged,
    },
  });

  // Ekran görüntüsü kipi (yalnız geliştirme): pencere en soldaki ekrana, odak almadan açılır.
  const SHOT_LEFT = !app.isPackaged && !!process.env.DC_SHOT_DIR;
  win.once('ready-to-show', () => {
    if (!SHOT_LEFT) return win.show();
    const { screen } = require('electron');
    const area = screen.getAllDisplays().slice().sort((x, y) => x.bounds.x - y.bounds.x)[0].workArea;
    win.setFocusable(false);
    win.setPosition(area.x, area.y);
    win.showInactive();
  });
  // Kayıt bildirimleri (bozuk dosya geri yüklendi/sıfırlandı): sayfa yüklenince renderer'a gider.
  win.webContents.on('did-finish-load', () => hookStorageNotices());
  win.loadFile(path.join(UI_DIR, 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Yalnızca uygulamanın kendi index.html'i; sürükle-bırak ile file:// belgesi açılamaz.
  const guardNav = (e, url) => {
    if (!isAppUrl(url)) e.preventDefault();
  };
  win.webContents.on('will-navigate', guardNav);
  win.webContents.on('will-redirect', guardNav);
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    const src = params && typeof params.src === 'string' ? params.src : '';
    if (!/^(https?:\/\/|about:blank)/i.test(src)) {
      event.preventDefault();
      return;
    }
    delete params.allowpopups;
    delete webPreferences.preload;
    delete webPreferences.preloadURL;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.webSecurity = true;
    webPreferences.sandbox = true;
  });
  win.webContents.on('before-input-event', (e, input) => handleShortcut(e, input));
  win.on('enter-full-screen', () => sendToWin('win:fullscreen', true));
  win.on('leave-full-screen', () => sendToWin('win:fullscreen', false));
  win.on('maximize', () => sendToWin('win:maximized', true));
  win.on('unmaximize', () => sendToWin('win:maximized', false));
  win.on('closed', () => {
    win = null;
  });
}

// Tarayıcı sekmelerindeki (webview) içerik: izinler kapalı, pencere açma ve gezinme sınırlı.
app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() !== 'webview') return;
  contents.on('before-input-event', (e, input) => handleShortcut(e, input));
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && win && !win.isDestroyed()) {
      win.webContents.send('ui:open-tab', url);
    }
    return { action: 'deny' };
  });
  const guard = (e, url) => {
    if (!/^(https?:\/\/|about:blank)/i.test(url)) e.preventDefault();
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
});

function setupBrowserSession() {
  const bs = session.fromPartition(BROWSER_PARTITION);
  bs.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  bs.setPermissionCheckHandler(() => false);
}

// Geliştirme ölçümü için sahte yanıt metni: başlık, kalın/kod, kod blokları, liste; sınır noktalarında biter.
// exit=false ise sonda açık bir ``` bloğu bırakılır (yarım kod kutusu durumu).
function buildFakeText(total, exit) {
  const sec = (i) => tr`## Bölüm ${i}\n\nBu paragraf **kalın** ve \`kod ${i}\` içerir, <b>ham</b> & işaret.\nİkinci satır devam eder.\n\n` +
    '```js\n' + `const v${i} = [${i}, 2, 3];\nconsole.log(v${i});\n` + '```\n\n- madde bir\n- madde iki\n\n';
  let s = '';
  for (let i = 1; s.length < total; i++) s += sec(i);
  if (!exit) s += '```python\ndef f(x):\n    return x * 2';
  return s;
}

async function fakeStream(total, chunk, exit) {
  const text = buildFakeText(total, exit);
  const t0 = Date.now();
  let n = 0;
  for (let i = 0; i < text.length; i += chunk) {
    sendToWin('cli:event', { panel: 'left', provider: 'claude', type: 'text_delta', text: text.slice(i, i + chunk) });
    n++;
    await new Promise((r) => setTimeout(r, 30));
  }
  if (exit) sendToWin('cli:event', { panel: 'left', provider: 'claude', type: 'exit', code: 0 });
  return { chars: text.length, chunks: n, ms: Date.now() - t0, exit };
}

// Doğrulama kancası (yalnızca geliştirme): DC_SHOT_DIR ayarlıysa ekran görüntüsü alıp kapanır.
// Boyut: DC_SHOT_SIZE=WxH; DC_SHOT_FULL=1 tam ekran; DC_THEME tema; DC_SHOT_TAB sekme; DC_SHOT_JS betik.
function setupShotHarness() {
  const dir = process.env.DC_SHOT_DIR;
  const sizeMatch = /^(\d{3,4})x(\d{3,4})$/.exec(process.env.DC_SHOT_SIZE || '1500x900');
  const w = sizeMatch ? Number(sizeMatch[1]) : 1500;
  const h = sizeMatch ? Number(sizeMatch[2]) : 900;
  const shotName = path.basename(process.env.DC_SHOT_NAME || 'shot');
  if (!/^[A-Za-z0-9._-]+$/.test(shotName)) throw new Error(tr('DC_SHOT_NAME geçersiz karakter içeriyor'));
  const tab = ['console', 'music', 'browser', 'vitrin', 'profil'].includes(process.env.DC_SHOT_TAB) ? process.env.DC_SHOT_TAB : '';
  const theme = process.env.DC_THEME || '';
  // Çoklu kare: DC_SHOT_FRAMES (varsayılan 1 = tek kare, eski davranış), kareler arası DC_SHOT_INTERVAL ms (varsayılan 100).
  const frames = Math.min(600, Math.max(1, Number(process.env.DC_SHOT_FRAMES) || 1));
  const interval = Math.min(5000, Math.max(0, Number(process.env.DC_SHOT_INTERVAL) || 100));

  win.setSize(w, h);
  win.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      try {
        if (process.env.DC_SHOT_FULL === '1') win.setFullScreen(true);
        if (theme) sendToWin('ui:theme', theme);
        if (tab) sendToWin('ui:tab', tab);
        if (process.env.DC_SHOT_JS) {
          const jsRes = await win.webContents.executeJavaScript(process.env.DC_SHOT_JS);
          if (jsRes !== undefined) console.log('[shot-js]', typeof jsRes === 'string' ? jsRes : JSON.stringify(jsRes));
        }
        if (process.env.DC_FAKE_STREAM) {
          // Geliştirme ölçümü: sahte yanıt, gerçek cli:event yolundan (main -> preload -> renderer) akar.
          const r = await fakeStream(Number(process.env.DC_FAKE_STREAM), Number(process.env.DC_FAKE_CHUNK) || 40, process.env.DC_FAKE_EXIT === '1');
          console.log('[fake-stream]', JSON.stringify(r));
          const timings = await win.webContents.executeJavaScript('window.__dcTimings || []');
          fs.writeFileSync(path.join(dir, shotName + '-timings.json'), JSON.stringify({ ...r, renders: timings.length, timings }, null, 1));
        }
        await new Promise((r) => setTimeout(r, 1500));
        if (frames > 1) {
          const t0 = Date.now();
          for (let i = 0; i < frames; i++) {
            const img = await win.webContents.capturePage();
            fs.writeFileSync(path.join(dir, shotName + '-' + String(i).padStart(3, '0') + '.png'), img.toPNG());
            if (i < frames - 1) await new Promise((r) => setTimeout(r, interval));
          }
          console.log('[shot] kare:', frames, tr('süre(ms):'), Date.now() - t0);
        } else {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(path.join(dir, shotName + '.png'), img.toPNG());
        }
      } catch (err) {
        console.error('[shot] hata:', err && err.message);
      } finally {
        app.quit();
      }
    }, 800);
  });
}

// YouTube gömmesi (Hata 153): sayfa file:// kökenli olduğundan oynatıcı Referer görmüyor ve reddediyor.
// Yalnızca YouTube embed iframe isteklerine https kökenli bir Referer ekle (başka siteye dokunma).
function setupYouTubeReferer() {
  const ses = session.defaultSession;
  ses.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*'] },
    (details, callback) => {
      const headers = Object.assign({}, details.requestHeaders);
      if (details.resourceType === 'subFrame') headers['Referer'] = 'https://dual-console.app/';
      callback({ requestHeaders: headers });
    }
  );
}

app.whenReady().then(() => {
  progress = createProgress({
    dir: app.getPath('userData'),
    send: (ch, p) => sendToWin(ch, p),
    isActive: () => !!win && !win.isDestroyed() && win.isFocused() && !win.isMinimized(),
  });
  progress.start();
  setTimeout(() => quota.start(() => !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()), 2500);
  agentNotes = createAgentNotes({ dir: app.getPath('userData'), send: (ch, p) => sendToWin(ch, p), shell });
  getSessionTracker(); // oturum süresi açılıştan itibaren sayılır (çevrimiçiyken)
  // Yalnız ekran görüntüsü aracı: DC_SHOT_LEVEL=N ise geçici klasör + sahte seviye (gerçek veriye yazılmaz).
  const shotLv = Math.max(0, Math.min(99, parseInt(process.env.DC_SHOT_LEVEL, 10) || 0));
  const vitrinDir = shotLv ? require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'dc-shot-vitrin-')) : app.getPath('userData');
  vitrin = createVitrin({ dir: vitrinDir, levelOverride: shotLv, progress: shotLv ? { get: () => progress.get(), addBonusXp: () => {} } : progress, send: (ch, p) => sendToWin(ch, p) });
  vitrin.start();
  panelMain = createPanelMain({
    dir: app.getPath('userData'),
    send: (ch, p) => sendToWin(ch, p),
    notify: (title, body) => {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title, body: String(body).slice(0, 200), silent: true });
      liveNotes.add(n);
      n.on('click', () => { liveNotes.delete(n); if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
      n.on('close', () => liveNotes.delete(n));
      n.show();
    },
    BU,
    resolveBeyinDir,
    beyinCfg: () => beyinCfg,
    readIfExists,
    isInside,
    computeBeyinPlan,
  });
  panelMain.start();
  sessionLive = SL.createSessionLive({ dir: app.getPath('userData') });
  sessionMain = SM.createSessionMain({ dir: app.getPath('userData'), send: (ch, p) => sendToWin(ch, p), live: sessionLive });
  if (!sessionMain.keepOpen()) sessionLive.wipe();
  skillMain = SKM.createSkillMain({ dir: app.getPath('userData') });
  gitMain = GITM.createGitMain({ dir: app.getPath('userData') });
  Menu.setApplicationMenu(null);
  if (process.platform === 'win32') app.setAppUserModelId('Knight Shift'); // Windows bildirimleri için
  setupYouTubeReferer();
  setupBrowserSession();
  createWindow();
  app.on('activate', () => {
    if (!win) createWindow();
  });
  // CLI taraması renderer'ın ilk cli:detect çağrısıyla yapılır (açılışta iki kez taranmaz).
  if (!app.isPackaged && process.env.DC_SHOT_DIR) {
    try {
      setupShotHarness();
    } catch (err) {
      console.error(tr('[shot] kurulum hatası:'), err && err.message);
      app.quit();
    }
  }
}).catch((err) => {
  console.error(err);
  app.quit();
});

app.on('window-all-closed', () => app.quit());

// Uygulama kapanırken sadece bu uygulamanın başlattığı süreçleri öldür.
app.on('before-quit', () => {
  // Bekleyen son iyi kopyalar (yedek aralığı nedeniyle ertelenmiş olabilir) kapanmadan diske yazılır.
  try { JS.flushBackups(); } catch (e) { /* kapanışı engelleme */ }
  if (chatMgr) chatMgr.shutdown();
  if (lobiMain) lobiMain.shutdown();
  if (chatStore) chatStore.shutdown();
  if (sessionTracker) sessionTracker.shutdown();
  if (progress) progress.stop();
  if (vitrin) vitrin.stop();
  if (panelMain) panelMain.stop();
  if (sessionMain) sessionMain.stop();
  if (sessionLive) sessionLive.shutdown(!sessionMain || sessionMain.keepOpen());
  if (atariMgr) atariMgr.close();
  for (const k of Object.keys(slotState)) if (slotState[k].proc && slotState[k].proc.pid) killTreeSync(slotState[k].proc.pid);
});
