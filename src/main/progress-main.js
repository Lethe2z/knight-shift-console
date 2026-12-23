'use strict';
/* XP / seviye / yemek: ana süreç yöneticisi. Durum userData\progress.json içinde (kendi uygulama alanımız).
   Saf mantık progress-utils.js'te; burada yalnızca zamanlayıcı, kalıcılık ve olay gönderimi var. */
const fs = require('fs');
const path = require('path');
const JS = require('./json-store');
const P = require('../shared/progress-utils');

function loadSkinIds() {
  const ids = { knight: ['klasik'], chicken: ['klasik'] };
  try { ids.knight = require('../shared/skins-knight').knight.map((s) => s.id); } catch (e) { /* skin dosyası yok: yalnız klasik */ }
  try { ids.chicken = require('../shared/skins-chicken').chicken.map((s) => s.id); } catch (e) { /* aynı */ }
  return ids;
}

// Jeton tahmini: codex usage > claude maliyeti (USD, ~10$/1M) > metin uzunluğu/4.
function estimateTokens(ev, fallbackChars) {
  if (ev && ev.usage && typeof ev.usage === 'object') {
    const u = ev.usage;
    const n = Math.max(0, (u.input || 0) - (u.cached || 0)) + (u.output || 0) + (u.reasoning || 0);
    if (n > 0) return n;
  }
  if (ev && typeof ev.cost === 'number' && ev.cost > 0) return Math.round(ev.cost * 100000);
  return Math.round((fallbackChars || 0) / 4);
}

// Şüpheli sıfırlanmada eski dosyanın kopyası: progress.json.once-<zaman>. En fazla ONCE_MAX tutulur.
const ONCE_MAX = 3;

function listOnce(file) {
  const dir = path.dirname(file);
  const prefix = path.basename(file) + '.once-';
  let names;
  try { names = fs.readdirSync(dir); } catch (e) { return []; }
  return names
    .filter((n) => n.startsWith(prefix))
    .map((n) => ({ path: path.join(dir, n), ts: parseInt(n.slice(prefix.length), 10) || 0 }))
    .sort((a, b) => a.ts - b.ts);
}

// Mevcut dosyanın (yazımdan önceki hali) kopyasını alır. Aynı içerikli kopya varsa onu döndürür (yeniden kopyalamaz).
// Kopya alınamazsa null. Ana dosyaya dokunmaz.
function keepOnceBackup(file) {
  let cur = null;
  try { cur = fs.readFileSync(file); } catch (e) { return null; }
  const copies = listOnce(file);
  for (const c of copies) {
    try { if (Buffer.compare(fs.readFileSync(c.path), cur) === 0) return c.path; } catch (e) { /* okunamayan eşleşmez */ }
  }
  let stamp = Date.now();
  while (fs.existsSync(file + '.once-' + stamp)) stamp++;
  const dest = file + '.once-' + stamp;
  try { fs.copyFileSync(file, dest); } catch (e) { return null; }
  const all = listOnce(file);
  let total = all.length;
  for (const c of all) {
    if (total <= ONCE_MAX) break;
    if (c.path === dest) continue;
    try { fs.rmSync(c.path, { force: true }); total--; } catch (e) { /* bir sonraki kopyada yeniden denenir */ }
  }
  return dest;
}

// Diskteki mevcut XP (yoksa bellekteki son kaydedilen). Ham okuma: onarım/yedekleme yan etkisi yok.
function readDiskXp(file, fallback) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && typeof raw.xp === 'number' && Number.isFinite(raw.xp)) return raw.xp;
  } catch (e) { /* yok ya da bozuk: bellek değeri */ }
  return fallback;
}

// Durumu kaydeder. Yazımdan önceki XP şüpheli bir sıfırlanmaysa eski dosya önce ayrı saklanır; yeni durum yine yazılır,
// ama son iyi kopya (.son-iyi) bu durumla ezilmez. Şüpheli değilse null; şüpheliyse {oncekiXp, yeniXp, yedekYolu, yedekAdi}.
// Yazım hatasını yukarı fırlatır.
function writeGuarded(file, state, fallbackXp) {
  const prevXp = readDiskXp(file, fallbackXp);
  const suspect = P.isSuspectReset(prevXp, state.xp);
  const backup = suspect ? keepOnceBackup(file) : null;
  JS.writeJsonAtomic(file, state, undefined, { skipBackup: suspect });
  if (!suspect) return null;
  return { oncekiXp: prevXp, yeniXp: state.xp, yedekYolu: backup, yedekAdi: backup ? path.basename(backup) : null };
}

// Yedek dosyasını okur ve doğrular. {ok, state} | {ok:false, reason}.
function readBackupState(yedekYolu) {
  let text;
  try { text = fs.readFileSync(yedekYolu, 'utf8'); } catch (e) { return { ok: false, reason: 'okunamadi' }; }
  return P.parseBackupState(text);
}

function createProgress(opts) {
  const file = path.join(opts.dir, 'progress.json');
  const skinIds = loadSkinIds();
  const isActive = opts.isActive || (() => true);
  const send = opts.send || (() => {});
  let state = P.sanitize(JS.readJson(file, null));
  let lastSave = 0;
  let activeSec = 0;
  let timer = null;
  let lastXp = state.xp;      // bellekteki son kaydedilen XP (disk okunamazsa karşılaştırma tabanı)
  let lastSuspect = null;     // son şüpheli sıfırlanma: { yedekYolu, oncekiXp, yeniXp }

  const save = (force) => {
    const now = Date.now();
    if (!force && now - lastSave < 5000) return;
    lastSave = now;
    let s = null;
    try {
      s = writeGuarded(file, state, lastXp);
      lastXp = state.xp;
    } catch (e) {
      console.error('[progress] yazilamadi:', e && e.message);
      return;
    }
    // Şüpheli ise renderer'a bildir. Yedek alınamadıysa yedekAdi null: geri yükleme sunulmaz.
    if (s) {
      lastSuspect = s;
      send('progress:xp-reset', { oncekiXp: s.oncekiXp, yeniXp: s.yeniXp, yedekAdi: s.yedekAdi });
    }
  };
  // Son şüpheli sıfırlanmadaki eski kaydı geri yükler. Yedek doğrulanır; geçersizse durum değişmez.
  function restoreBackup() {
    if (!lastSuspect || !lastSuspect.yedekYolu) return { ok: false, reason: 'yedek_yok' };
    const r = readBackupState(lastSuspect.yedekYolu);
    if (!r.ok) return { ok: false, reason: r.reason };
    const g = P.grantUnlocks(r.state, skinIds);
    state = g.state;
    save(true);
    lastSuspect = null;
    send('progress:update', view());
    return { ok: true, xp: state.xp };
  }
  const view = (extra) => Object.assign({ state, info: P.levelInfo(state.xp), skinIds }, extra || {});
  // Seviye/kilit denetimi: yeni açılanları olayla bildirir (kalıcı).
  const afterChange = (extra) => {
    const g = P.grantUnlocks(state, skinIds);
    state = g.state;
    save(false);
    const fresh = { knightSkins: g.newKnightSkins, chickenSkins: g.newChickenSkins };
    const any = fresh.knightSkins.length || fresh.chickenSkins.length;
    send('progress:update', view(Object.assign({ fresh: any ? fresh : null }, extra || {})));
  };

  function start() {
    afterChange();
    timer = setInterval(() => {
      if (!isActive()) return;
      activeSec += 15;
      if (activeSec >= 60) {
        activeSec -= 60;
        state = P.addActiveMinutes(state, 1);
        afterChange();
      }
    }, 15000);
    if (timer.unref) timer.unref();
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    save(true);
  }
  function addTurn(ev, chars) {
    state = P.addTokens(state, estimateTokens(ev, chars));
    afterChange();
  }
  function feed(who, confirmed) {
    if (who !== 'knight' && who !== 'chicken') return { ok: false, reason: 'bad_who' };
    const r = P.feed(state, who, { confirmed: confirmed === true });
    if (!r.ok) return { ok: false, reason: r.reason };
    state = r.state;
    afterChange({ fed: { who, vomited: !!r.vomited, xpGained: r.xpGained || 0, xpLost: r.xpLost || 0 } });
    return { ok: true, vomited: !!r.vomited, xpGained: r.xpGained || 0, xpLost: r.xpLost || 0 };
  }
  // Etkinlik XP'si (çiçek sulama vb.): tokluk çarpanından bağımsız, tam değer.
  function addBonusXp(n) {
    const before = state.xp;
    state = P.addXp(state, n);
    if (state.xp !== before) afterChange({ bonus: state.xp - before });
    return state.xp - before;
  }
  function setSkin(who, id) {
    if (who !== 'knight' && who !== 'chicken') return { ok: false };
    const r = P.setSkin(state, who, String(id || ''));
    if (!r || r.ok === false) return { ok: false };
    state = r.state || state;
    save(true);
    send('progress:update', view());
    return { ok: true };
  }
  return { start, stop, addTurn, feed, setSkin, addBonusXp, restoreBackup, get: () => view(), estimateTokens };
}

module.exports = { createProgress, estimateTokens, writeGuarded, readBackupState, keepOnceBackup, listOnce, ONCE_MAX };
