'use strict';
// Sağlayıcı giriş durumu: SAF mantık (komut tablosu, durum çözümleme, e-posta maskesi, görünüm, kurulum yardımcısı).
// I/O YOK: hiçbir çocuk süreç başlatmaz. Node'da (module.exports) ve tarayıcıda (window.DCAuth) çalışır.
// Güvenlik: komutlar yalnızca argüman dizisi olarak tanımlıdır (shell yok); çıktıdan yalnızca e-posta ve yöntem alınır,
// token/anahtar benzeri metin hiçbir zaman sonuca girmez.
(function (g) {
  const isNode = typeof module !== 'undefined' && module.exports;

  const PROVIDERS = Object.freeze([
    Object.freeze({ id: 'claude', name: 'Claude', bin: 'claude' }),
    Object.freeze({ id: 'gemini', name: 'Gemini (agy)', bin: 'agy' }),
    Object.freeze({ id: 'gpt', name: 'GPT (Codex)', bin: 'codex' }),
  ]);
  const PROVIDER_IDS = PROVIDERS.map((p) => p.id);
  const ACTIONS = Object.freeze(['status', 'login', 'logout']);
  const STATES = Object.freeze(['in', 'out', 'missing', 'unknown']);

  // Tek doğruluk kaynağı. null = o sağlayıcının o işlem için komutu yok.
  const COMMANDS = Object.freeze({
    claude: Object.freeze({
      status: Object.freeze(['auth', 'status', '--json']),
      login: Object.freeze(['auth', 'login']),
      logout: Object.freeze(['auth', 'logout']),
    }),
    gpt: Object.freeze({
      status: Object.freeze(['login', 'status']),
      login: Object.freeze(['login']),
      logout: Object.freeze(['logout']),
    }),
    gemini: Object.freeze({
      status: null, // agy'nin durum komutu yok; kurulu mu kontrolü ayrı yapılır
      login: Object.freeze(['login']),
      logout: Object.freeze(['logout']),
    }),
  });

  const isProvider = (id) => PROVIDER_IDS.includes(id);
  const providerOf = (id) => PROVIDERS.find((p) => p.id === id) || null;

  // Sadece whitelist'teki sağlayıcı ve işlem için {bin,args} döner; diğer her şey null.
  function commandFor(providerId, action) {
    if (!isProvider(providerId) || !ACTIONS.includes(action)) return null;
    const table = COMMANDS[providerId];
    if (!Object.prototype.hasOwnProperty.call(table, action)) return null;
    const args = table[action];
    if (!args) return null;
    return { bin: providerOf(providerId).bin, args: args.slice() };
  }

  const unknownState = (email, method) => ({ state: 'unknown', email: email || null, method: method || null });

  // Çıktıyı durum nesnesine çevirir. Sadece {state, email, method} döner.
  function parseStatus(providerId, res) {
    const r = res || {};
    if (r.missing) return { state: 'missing', email: null, method: null };
    if (r.timedOut) return unknownState();
    if (providerId === 'claude') return parseClaude(r);
    if (providerId === 'gpt') return parseGpt(r);
    return unknownState(); // gemini: durum komutu yok
  }

  function parseClaude(r) {
    let obj = null;
    try { obj = JSON.parse(String(r.stdout || '')); } catch (e) { return unknownState(); }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return unknownState();
    const email = typeof obj.email === 'string' ? obj.email : null;
    const method = typeof obj.authMethod === 'string' ? obj.authMethod : null;
    if (obj.loggedIn === true) return { state: 'in', email, method };
    if (obj.loggedIn === false) return { state: 'out', email: null, method: null };
    return unknownState();
  }

  function parseGpt(r) {
    const text = (String(r.stdout || '') + '\n' + String(r.stderr || '')).trim();
    if (!text) return unknownState();
    // "Not logged in" önce denenir: "logged in" ifadesini de içerir.
    if (/not logged in/i.test(text)) return { state: 'out', email: null, method: null };
    if (/logged in using chatgpt/i.test(text)) return { state: 'in', email: null, method: 'chatgpt' };
    if (/logged in using an api key/i.test(text)) return { state: 'in', email: null, method: 'apikey' };
    return unknownState();
  }

  // 'ornek@example.com' -> 'o***@example.com'; tek harfli yerel kısım -> '*@domain'; geçersiz -> ''.
  function maskEmail(e) {
    if (typeof e !== 'string') return '';
    const s = e.trim();
    const at = s.lastIndexOf('@');
    if (at <= 0 || at === s.length - 1) return '';
    const local = s.slice(0, at);
    const domain = s.slice(at);
    if (local.length === 1) return '*' + domain;
    return local[0] + '***' + domain;
  }

  const BADGE = Object.freeze({
    in: 'giriş yapıldı',
    out: 'giriş yok',
    missing: 'CLI kurulu değil',
    unknown: 'bilinmiyor',
  });

  // UI'nin göstereceği görünüm. E-posta varsayılan olarak maskelidir.
  function viewOf(providerId, parsed, opts) {
    const p = providerOf(providerId);
    const o = opts || {};
    const st = parsed && STATES.includes(parsed.state) ? parsed.state : 'unknown';
    const rawEmail = parsed && typeof parsed.email === 'string' ? parsed.email : '';
    let email = null;
    if (rawEmail) email = o.showEmail === true ? rawEmail : maskEmail(rawEmail) || null;
    return {
      id: providerId,
      name: p ? p.name : providerId,
      state: st,
      badge: BADGE[st],
      email,
      primary: st === 'out',
      canLogin: st !== 'missing',
      canLogout: st === 'in' || (st === 'unknown' && providerId === 'gemini'),
    };
  }

  function logoutConfirmText(providerName, maskedEmail) {
    return providerName + ' hesabından çıkış yapılsın mı? (hesap: ' + (maskedEmail || 'bilinmiyor') + ')';
  }

  // Yalnızca kesin bilinen kurulum bilgileri. Komut yoksa arayüz sadece resmi sayfayı gösterir.
  const INSTALL_INFO = Object.freeze({
    claude: Object.freeze({ name: 'Claude', cmd: null, url: 'https://docs.claude.com/en/docs/claude-code/setup' }),
    gemini: Object.freeze({ name: 'Gemini (agy)', cmd: null, url: 'https://antigravity.google/' }),
    gpt: Object.freeze({ name: 'GPT (Codex)', cmd: 'npm install -g @openai/codex', url: 'https://github.com/openai/codex' }),
  });

  // Uygulamadan otomatik çalıştırılabilen tek kurulum (whitelist).
  const RUNNABLE_INSTALL = Object.freeze({
    gpt: Object.freeze({ bin: 'npm', args: Object.freeze(['install', '-g', '@openai/codex']) }),
  });

  function runnableInstall(id) {
    if (!Object.prototype.hasOwnProperty.call(RUNNABLE_INSTALL, id)) return null;
    const r = RUNNABLE_INSTALL[id];
    return { bin: r.bin, args: r.args.slice() };
  }

  // detect: {id: kurulu mu}, status: {id: durum}, dismissed: bir daha gösterme.
  function helperPlan(input) {
    const i = input || {};
    const detect = i.detect || {};
    const status = i.status || {};
    const missing = PROVIDER_IDS.filter((id) => !detect[id]);
    const needLogin = PROVIDER_IDS.filter((id) => !!detect[id] && status[id] === 'out');
    const show = !i.dismissed && (missing.length > 0 || needLogin.length > 0);
    return { show, missing, needLogin };
  }

  // DC_FAKE_AUTH biçimi: "claude=in,gemini=unknown,gpt=out". Geçersiz çiftler atlanır.
  function fakeFromEnv(str) {
    const out = {};
    if (typeof str !== 'string') return out;
    for (const part of str.split(',')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const id = part.slice(0, eq).trim();
      const st = part.slice(eq + 1).trim();
      if (!isProvider(id) || !STATES.includes(st)) continue;
      out[id] = st;
    }
    return out;
  }

  const api = {
    PROVIDERS, COMMANDS, INSTALL_INFO, BADGE,
    commandFor, parseStatus, maskEmail, viewOf, logoutConfirmText,
    runnableInstall, helperPlan, fakeFromEnv,
  };
  if (isNode) module.exports = api;
  else g.DCAuth = api;
})(typeof window !== 'undefined' ? window : globalThis);
