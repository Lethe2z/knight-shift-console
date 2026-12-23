'use strict';
// Sohbet ana surec yoneticisi: sohbet sunucusu (fork), cloudflared tuneli, ws istemcisi,
// kimlik (Ed25519), arkadaslar ve cloudflared kurulumu.
// Renderer bu nesneyi IPC uzerinden kullanir.
// Hicbir metot throw etmez; her biri {ok:true,...} ya da {ok:false,error} doner.
// Oturum anahtari (key) yalniz bu modulde tutulur; sifre, adres ve oda hicbir dosyaya yazilmaz.
// Ozel anahtar (privateJwk) yalniz chat-identity.json'da ve imzalama aninda bellekte bulunur;
// state'e ya da olaylara ASLA girmez.

const { tr } = require('../../shared/i18n');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const {
  LIMITS,
  nameKey,
  validateName,
  cleanText,
  parseFrame,
  normalizeAddress,
  isFingerprint,
  isPublicKey,
  isSignature,
  isTimestamp,
  pstatPayload,
  validatePstatIn,
  validateNowPlaying,
  cleanPstatSess,
} = require('./chat-protocol');
const {
  generateIdentity,
  fingerprint,
  sign,
  verify,
  authMessage,
  freqMessage,
  frespMessage,
  vreqMessage,
  vresMessage,
  digestOf,
  radioMessage,
  pstatMessage,
} = require('./chat-identity');
const VU = require('../../shared/showroom-utils');
const RU = require('../../shared/radio-utils');
const { createInstaller } = require('./tunnel-installer');
const { FILE_LIMITS, cleanFileName, uploadFile, downloadFile } = require('./chat-files');
const { readJson, writeJsonAtomic } = require('../json-store');

const SERVER_READY_TIMEOUT = 10 * 1000;
const TUNNEL_URL_TIMEOUT = 30 * 1000;
const CONNECT_TIMEOUT = 15 * 1000;     // baglanti + dogrulama toplam siniri
const HANDSHAKE_TIMEOUT = 8000;
const PING_MS = 25 * 1000;
const WS_OPEN = 1;
const MAX_FILES = 200; // hatırlanan dosya duyurusu
const CLIENT_MAX_PAYLOAD = 8192;
const ERR_TEXT_MAX = 200;
const SAVED_TUNNEL_FILE = 'chat-tunnel.json';
const IDENTITY_FILE = 'chat-identity.json';
const FRIENDS_FILE = 'chat-friends.json';
const INSTALL_SUBDIR = 'araclar';
const TUNNEL_ENV_KEYS = ['SystemRoot', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'PATH', 'ComSpec'];
const TUNNEL_SCAN_TAIL = 300;
const TUNNEL_HOST_RE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;   // tam eslesme, baska hicbir sey
const NONCE_RE = /^[A-Za-z0-9_-]{32}$/;   // sunucu nonce'u: 24 bayt base64url
const FRIEND_CLOCK_SKEW = 10 * 60 * 1000; // ms; arkadaslik cerceveleri icin ts toleransi
const MAX_REQUESTS = 50;                  // bekleyen istek listesi ust siniri (her yon)
const VITRIN_WAIT = 15 * 1000;            // ms; vitrin cevabi bekleme suresi
const VITRIN_GAP = 3000;
const VU_GAP_MS = 5000;                   // ms; ayni kisiye vitrin cevabi en sik bu aralikta                  // ms; ayni kisiye art arda vitrin istegi araligi
const PSTAT_INTERVAL = 60 * 1000;         // ms; oturum suresi icin periyodik durum gonderimi
const PSTAT_DEDUP = 5000;                 // ms; ayni icerik ayni arkadasa bu sure icinde tekrar gitmez
const FRIEND_STATUS_TTL = 3 * 60 * 1000;  // ms; yenilenmeyen arkadas durumu silinir
const PRESENCE_VALUES = Object.freeze(['friends', 'hidden', 'offline']);
const OFFLINE_TEXT = tr('Çevrimdışısın: Ayarlar > Sohbet’ten durumunu değiştir');

// Kapanis kodu -> Turkce metin (sunucu kodlari: chat-server.js CLOSE)
const CLOSE_TEXT = Object.freeze({
  1013: tr('Sunucu geçici olarak kilitli, sonra tekrar dene'),
  4001: tr('Doğrulama zaman aşımına uğradı'),
  4003: tr('Şifre yanlış'),
  4008: tr('Bağlantı ihlal nedeniyle kapatıldı'),
  4009: tr('Bu ad kullanımda ya da geçersiz'),
  4013: tr('Sunucu dolu'),
  4029: tr('Çok fazla yanlış deneme, bir süre engellendin'),
});

function fail(error) {
  return { ok: false, error };
}

// Metni kod noktasi (karakter) sinirina gore kirpar.
function clipText(s, max) {
  return [...String(s)].slice(0, max).join('');
}

// cloudflared ikili adi mi? Platforma bagimsiz; Mac/Linux icin ileride genisletilecek.
function isTunnelBinaryName(name) {
  return typeof name === 'string' && /^cloudflared.*\.exe$/i.test(name);
}

// Ozel ag IPv4 (10/8, 172.16/12, 192.168/16). Loopback ve link-local sayilmaz.
function isLanIPv4(addr) {
  if (typeof addr !== 'string') return false;
  const p = addr.split('.');
  if (p.length !== 4 || !p.every((x) => /^\d{1,3}$/.test(x) && Number(x) <= 255)) return false;
  const a = Number(p[0]);
  const b = Number(p[1]);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function lanAddresses(networkInterfaces) {
  let ifs;
  try {
    ifs = networkInterfaces() || {};
  } catch {
    return [];
  }
  const out = [];
  for (const list of Object.values(ifs)) {
    for (const e of Array.isArray(list) ? list : []) {
      const v4 = e && (e.family === 'IPv4' || e.family === 4);
      if (v4 && isLanIPv4(e.address) && !out.includes(e.address)) out.push(e.address);
    }
  }
  return out;
}

function defaultForkServer() {
  return childProcess.fork(path.join(__dirname, 'chat-server-proc.js'), [], {
    env: { ELECTRON_RUN_AS_NODE: '1' },
    execArgv: [],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    windowsHide: true,
  });
}

// PATH'te dosya arar (Windows'ta once .exe). Bulunamazsa null.
function defaultFindOnPath(name) {
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', ''] : [''];
  for (const d of dirs) {
    for (const ext of exts) {
      const p = path.join(d, name + ext);
      try {
        if (fs.statSync(p).isFile()) return p;
      } catch {
        /* yok */
      }
    }
  }
  return null;
}

// Tunel yolu: mutlak, dosya, ad cloudflared*.exe. Donus: {ok,path,size,mtimeMs} | {ok:false,error}
function validateTunnelPath(p) {
  if (typeof p !== 'string') return fail(tr('Yol metin olmalı'));
  const s = p.trim();
  if (!s || s.length > 1000 || /[\u0000-\u001F]/.test(s)) return fail(tr('Geçersiz yol'));
  if (!path.isAbsolute(s)) return fail(tr('Yol mutlak olmalı'));
  const norm = path.normalize(s);
  if (!isTunnelBinaryName(path.basename(norm))) return fail(tr('Dosya adı cloudflared*.exe olmalı'));
  let st;
  try {
    st = fs.statSync(norm);
  } catch {
    return fail(tr('Dosya bulunamadı'));
  }
  if (!st.isFile()) return fail(tr('Dosya bulunamadı'));
  return { ok: true, path: norm, size: st.size, mtimeMs: st.mtimeMs };
}

function fileSha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('error', reject);
    s.on('data', (d) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
  });
}

// Tunel ciktisinda https adresini bulur. Yalniz tam eslesen trycloudflare adresi kabul edilir;
// ayirici (bosluk ya da '|') gelmeden bitmis parca beklenir (parca siniri).
function extractTunnelUrl(text) {
  const re = /https:\/\/[^\s|]+(?=[\s|])/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (TUNNEL_HOST_RE.test(m[0])) return 'wss://' + m[0].slice('https://'.length);
  }
  return null;
}

// Kimlik dosyasini ayristirir ve kendini sinar. Bozuksa null (asla yeniden uretilmez).
function parseIdentity(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const j = raw.privateJwk;
  if (
    !isPublicKey(raw.publicKey) ||
    !j || typeof j !== 'object' ||
    j.kty !== 'OKP' || j.crv !== 'Ed25519' ||
    typeof j.d !== 'string' || j.x !== raw.publicKey
  ) {
    return null;
  }
  try {
    const probe = sign(j, 'dc-selftest');
    if (!verify(raw.publicKey, 'dc-selftest', probe)) return null;
    return {
      ok: true,
      publicKey: raw.publicKey,
      privateJwk: { kty: 'OKP', crv: 'Ed25519', d: j.d, x: j.x },
      fp: fingerprint(raw.publicKey),
    };
  } catch {
    return null;
  }
}

// Kimlik: yoksa bir kez uret ve yaz; varsa oku. Bozuksa YENIDEN URETILMEZ, hata doner.
function loadIdentity(dataDir) {
  if (!dataDir) return { ok: false, error: tr('Kimlik için veri klasörü yok') };
  try {
    const file = path.join(dataDir, IDENTITY_FILE);
    if (!fs.existsSync(file)) {
      const gen = generateIdentity();
      writeJsonAtomic(file, { publicKey: gen.publicKey, privateJwk: gen.privateJwk });
    }
    const id = parseIdentity(readJson(file, null));
    if (!id) return { ok: false, error: tr('Kimlik dosyası bozuk; sohbete girilemiyor') };
    return id;
  } catch {
    return { ok: false, error: tr('Kimlik dosyası okunamadı') };
  }
}

function fpMatches(pub, fp) {
  try {
    return fingerprint(pub) === fp;
  } catch {
    return false;
  }
}

// Arkadaslik dosyasindaki kayitlari sinar: parmak izi, ortak anahtar ve ad gecerli olmali.
function sanitizeFriends(arr) {
  const out = [];
  if (!Array.isArray(arr)) return out;
  for (const f of arr.slice(0, 500)) {
    if (!f || typeof f !== 'object') continue;
    if (!isFingerprint(f.fp) || !isPublicKey(f.pub) || !fpMatches(f.pub, f.fp)) continue;
    const nm = validateName(f.name);
    if (!nm.ok || out.some((x) => x.fp === f.fp)) continue;
    out.push({ fp: f.fp, name: nm.name, pub: f.pub, since: Number.isFinite(f.since) ? f.since : 0 });
  }
  return out;
}

function sanitizeBlocked(arr) {
  const out = [];
  if (!Array.isArray(arr)) return out;
  for (const b of arr.slice(0, LIMITS.BLOCK_MAX)) {
    if (!b || typeof b !== 'object' || !isFingerprint(b.fp)) continue;
    if (out.some((x) => x.fp === b.fp)) continue;
    const nm = validateName(b.name);
    out.push({ fp: b.fp, name: nm.ok ? nm.name : null });
  }
  return out;
}

// Arkadaslik dosyasi: yoksa bos; bozuksa hata (uzerine yazilmaz).
function loadFriendsDoc(dataDir) {
  const empty = { friends: [], blocked: [] };
  if (!dataDir) return { ok: false, error: tr('Arkadaş listesi için veri klasörü yok'), ...empty };
  try {
    const file = path.join(dataDir, FRIENDS_FILE);
    if (!fs.existsSync(file)) return { ok: true, ...empty };
    const raw = readJson(file, undefined);
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: tr('Arkadaş listesi dosyası bozuk; düzeltilene kadar değişiklik yapılamaz'), ...empty };
    }
    return { ok: true, friends: sanitizeFriends(raw.friends), blocked: sanitizeBlocked(raw.blocked) };
  } catch {
    return { ok: false, error: tr('Arkadaş listesi okunamadı'), ...empty };
  }
}

// Alicida skin kimlikleri beyaz listesi (skins-*.js dosyalarindan; yoksa null = yalniz bicim denetimi).
function loadSkinWhitelist(given) {
  if (given && Array.isArray(given.knight) && Array.isArray(given.chicken)) return given;
  try {
    return { knight: require('../../shared/skins-knight').knight.map((x) => x.id), chicken: require('../../shared/skins-chicken').chicken.map((x) => x.id) };
  } catch {
    return null;
  }
}

function createChatManager(opts = {}) {
  const emit = typeof opts.emit === 'function' ? opts.emit : () => {};
  const dataDir = typeof opts.userDataDir === 'string' && opts.userDataDir ? opts.userDataDir : null;
  const forkServer = typeof opts.forkServer === 'function' ? opts.forkServer : defaultForkServer;
  const spawnTunnel = typeof opts.spawnTunnel === 'function' ? opts.spawnTunnel : childProcess.spawn;
  const findOnPath = typeof opts.findOnPath === 'function' ? opts.findOnPath : defaultFindOnPath;
  const networkInterfaces = typeof opts.networkInterfaces === 'function' ? opts.networkInterfaces : os.networkInterfaces;
  const WebSocketCtor = opts.WebSocket || require('ws');
  const fetchFn = opts.fetch || fetch;
  // Vitrin saglayici: { visibility(): 'friends'|'all'|'off', summary(): ozet|null }. Yoksa vitrin paylasilmaz.
  const vitrinProvider = opts.vitrinProvider && typeof opts.vitrinProvider === 'object' ? opts.vitrinProvider : null;
  const skinWhite = loadSkinWhitelist(opts.skinIds);
  const serveGap = Number.isFinite(opts.vitrinServeGapMs) ? opts.vitrinServeGapMs : VU_GAP_MS; // sinama icin ayarlanabilir
  // Durum (arkadaslara): hepsi opsiyonel. Varsayilan: friends, paylasim kapali, oturum yok.
  const getPresence = typeof opts.getPresence === 'function' ? opts.getPresence : () => 'friends';
  const getShare = typeof opts.getShare === 'function' ? opts.getShare : () => ({ session: false, music: false });
  const getSession = typeof opts.getSession === 'function' ? opts.getSession : () => null;
  const setTimer = typeof opts.setTimer === 'function' ? opts.setTimer : setInterval;
  const clearTimer = typeof opts.clearTimer === 'function' ? opts.clearTimer : clearInterval;

  let installer = null;
  if (opts.installer && typeof opts.installer === 'object') {
    installer = opts.installer;
  } else if (dataDir) {
    try {
      installer = createInstaller({ baseDir: path.join(dataDir, INSTALL_SUBDIR) });
    } catch {
      installer = null;
    }
  }

  // Durum (ChatState). Oturum anahtari ve ozel anahtar BURADA DEGIL (ozel anahtar: identity).
  const st = {
    server: { running: false, starting: false, port: null, localUrl: null, lanUrls: [], clients: 0, lan: false, error: null },
    tunnel: { status: 'none', path: null, url: null, error: null },
    client: { status: 'off', address: null, name: null, users: [], peers: [], me: null, owner: null, error: null },
    friends: [],                                   // [{fp,name,pub,since}] (kalici)
    blocked: [],                                   // [{fp,name}] (kalici)
    requests: { incoming: [], outgoing: [] },      // [{fp,name,ts,(pub)}] (bellekte)
    install: { phase: 'idle', received: 0, total: 0, error: null },
    friendStatus: new Map(),                       // fp -> {name,sess,np,at} (bellekte; diske yazilmaz)
  };
  let nowPlaying = null;   // dogrulanmis np ({id|list,name,pos?}) ya da null; yalniz paylasimda gider
  let serverPassword = null;
  let serverChild = null;
  let serverWaiter = null; // { child, done(err, msg) }
  let tunnelProc = null;
  let tunnelTimer = null;
  let tunnelTail = '';
  let client = null;       // aktif ws istemcisi kaydi
  let hashCache = null;    // { path, size, mtimeMs, sha256 }
  let trustCache = null;   // { path, size, mtimeMs, trusted }
  let installAbort = null; // devam eden indirmenin AbortController'i
  const vitrinPending = new Map(); // hedef fp -> { name, ts, timer } (bizim gonderdigimiz istekler)
  const vitrinLast = new Map();    // hedef fp -> son istek zamani (istemci tarafi soguma)
  const vitrinServed = new Map();  // istekte bulunan fp -> son cevap zamani (cevap hiz siniri)
  let radioSeq = 0;                // yayinci: komut sira numarasi
  let radioLastTs = 0;             // dinleyici: kabul edilen son komutun ts'si (tekrar oynatmayi engeller)
  let radioPublishing = false;     // yayinci: radyo acik mi

  const identity = loadIdentity(dataDir);
  const friendsDoc = loadFriendsDoc(dataDir);
  let friendsErr = friendsDoc.ok ? null : friendsDoc.error;
  st.friends = friendsDoc.friends;
  st.blocked = friendsDoc.blocked;

  function emitEv(ev) {
    try {
      emit(ev);
    } catch {
      /* arayuz tarafi hatasi yonetimi dusurmesin */
    }
  }

  function friendFpIs(fp) {
    return st.friends.some((f) => f.fp === fp);
  }

  // Cevrimici durumu: friends | hidden | offline. Bilinmeyen/hatali deger 'friends' sayilir.
  function presenceNow() {
    try {
      const p = getPresence();
      return PRESENCE_VALUES.includes(p) ? p : 'friends';
    } catch {
      return 'friends';
    }
  }

  function shareNow() {
    try {
      const s = getShare() || {};
      return { session: s.session === true, music: s.music === true };
    } catch {
      return { session: false, music: false };
    }
  }

  function sessionNow() {
    try {
      const s = getSession();
      if (!s || typeof s !== 'object') return null;
      const cur = Math.floor(s.cur);
      const tot = Math.floor(s.tot);
      const v = cleanPstatSess({ cur, tot });
      return v.ok ? v.sess : null;
    } catch {
      return null;
    }
  }

  // Suresi dolan arkadas durumlarini siler. Silindiyse true.
  function pruneFriendStatus() {
    const t = Date.now();
    let changed = false;
    for (const [fp, s] of st.friendStatus) {
      if (t - s.at > FRIEND_STATUS_TTL) {
        st.friendStatus.delete(fp);
        changed = true;
      }
    }
    return changed;
  }

  function friendStatusList() {
    pruneFriendStatus();
    return [...st.friendStatus].map(([fp, s]) => ({ fp, name: s.name, sess: s.sess, np: s.np }));
  }

  function snapshot() {
    const online = new Set(st.client.peers.map((p) => p.fp).filter((x) => x !== null));
    return {
      server: {
        ...st.server,
        lanUrls: st.server.lanUrls.slice(),
        password: st.server.running ? serverPassword : null,
      },
      tunnel: { ...st.tunnel },
      client: {
        ...st.client,
        users: st.client.users.slice(),
        peers: st.client.peers.map((p) => ({
          name: p.name,
          fp: p.fp,
          verified: p.fp !== null,
          friend: p.fp !== null && friendFpIs(p.fp),
          owner: p.fp !== null && p.fp === st.client.owner,
        })),
        me: st.client.me ? { ...st.client.me } : null,
        isOwner: !!(identity.ok && st.client.owner && identity.fp === st.client.owner),
      },
      friends: st.friends.map((f) => ({ fp: f.fp, name: f.name, online: online.has(f.fp) })),
      friendStatus: friendStatusList(),
      requests: {
        incoming: st.requests.incoming.map((r) => ({ fp: r.fp, name: r.name, ts: r.ts })),
        outgoing: st.requests.outgoing.map((r) => ({ fp: r.fp, name: r.name, ts: r.ts })),
      },
      blocked: st.blocked.map((b) => ({ fp: b.fp, name: b.name })),
      install: { ...st.install },
      identity: identity.ok
        ? { ready: true, fp: identity.fp, error: null }
        : { ready: false, fp: null, error: identity.error },
      friendsError: friendsErr,
    };
  }

  function emitState() {
    emitEv({ type: 'state', state: snapshot() });
  }

  function setServer(patch) {
    Object.assign(st.server, patch);
    emitState();
  }

  function setTunnel(patch) {
    Object.assign(st.tunnel, patch);
    emitState();
  }

  function clientOff(error) {
    return { status: 'off', address: null, name: null, users: [], peers: [], me: null, owner: null, error: error || null };
  }

  function setClient(patch) {
    Object.assign(st.client, patch);
    emitState();
  }

  function setInstall(patch) {
    Object.assign(st.install, patch);
    emitState();
  }

  function killQuiet(child) {
    try {
      child.kill();
    } catch {
      /* zaten kapali */
    }
  }

  // ================= SUNUCU =================

  function resetServer(error) {
    serverPassword = null;
    setServer({ running: false, starting: false, port: null, localUrl: null, lanUrls: [], clients: 0, error: error || null });
  }

  function onChildMessage(child, msg) {
    if (serverChild !== child || !msg || typeof msg !== 'object') return;
    if (serverWaiter && serverWaiter.child === child) {
      if (msg.type === 'ready' && Number.isInteger(msg.port) && typeof msg.password === 'string') {
        serverWaiter.done(null, msg);
      } else if (msg.type === 'error') {
        serverWaiter.done(new Error(clipText(msg.text || '', ERR_TEXT_MAX) || tr('Sohbet sunucusu başlatılamadı')));
      }
      return;
    }
    if (msg.type === 'stats' && Number.isInteger(msg.clients) && msg.clients >= 0
      && msg.clients <= LIMITS.MAX_CLIENTS_CAP && st.server.running) {
      setServer({ clients: msg.clients });
    }
  }

  // Sunucu sureci beklenmedik sekilde kapandi / hata verdi.
  function onChildGone(child, text) {
    if (serverChild !== child) return;
    serverChild = null;
    const wasRunning = st.server.running;
    if (serverWaiter && serverWaiter.child === child) serverWaiter.done(new Error(text));
    stopTunnelQuiet();
    resetServer(text);
    if (wasRunning) emitEv({ type: 'sys', text });
  }

  function waitForReady(child) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(new Error(tr('Sohbet sunucusu 10 sn içinde hazır olmadı'))), SERVER_READY_TIMEOUT);
      function done(err, msg) {
        clearTimeout(timer);
        if (serverWaiter && serverWaiter.child === child) serverWaiter = null;
        if (err) reject(err);
        else resolve(msg);
      }
      serverWaiter = { child, done };
    });
  }

  async function serverStart(args) {
    try {
      if (presenceNow() === 'offline') return fail(OFFLINE_TEXT);
      if (serverChild || st.server.starting || st.server.running) return fail(tr('Sunucu zaten çalışıyor'));
      const lan = !!args && args.lan === true;
      serverPassword = null;
      setServer({ starting: true, running: false, lan, port: null, localUrl: null, lanUrls: [], clients: 0, error: null });

      let child;
      try {
        child = forkServer();
      } catch {
        child = null;
      }
      if (!child) {
        resetServer(tr('Sohbet sunucusu başlatılamadı'));
        return fail(tr('Sohbet sunucusu başlatılamadı'));
      }
      serverChild = child;
      if (child.stderr && typeof child.stderr.resume === 'function') child.stderr.resume();
      child.on('message', (msg) => onChildMessage(child, msg));
      child.on('exit', () => onChildGone(child, tr('Sohbet sunucusu beklenmedik şekilde kapandı')));
      child.on('error', () => onChildGone(child, tr('Sohbet sunucusu çalıştırılamadı')));

      const ready = waitForReady(child);
      try {
        child.send({ type: 'start', host: lan ? '0.0.0.0' : '127.0.0.1', maxClients: LIMITS.MAX_CLIENTS_DEFAULT, ownerFp: identity.ok ? identity.fp : null });
      } catch {
        /* kanal kapanmis: asagida hata olarak yakalanir */
      }

      let msg;
      try {
        msg = await ready;
      } catch (e) {
        const text = (e && e.message) || tr('Sohbet sunucusu başlatılamadı');
        if (serverChild === child) {
          serverChild = null;
          killQuiet(child);
        }
        resetServer(text);
        return fail(text);
      }

      const port = msg.port;
      serverPassword = msg.password;
      const lanUrls = lan ? lanAddresses(networkInterfaces).map((ip) => `ws://${ip}:${port}`) : [];
      setServer({
        running: true,
        starting: false,
        port,
        localUrl: `ws://127.0.0.1:${port}`,
        lanUrls,
        clients: 0,
        error: null,
      });
      return { ok: true, port, localUrl: `ws://127.0.0.1:${port}`, lanUrls };
    } catch {
      return fail(tr('Sohbet sunucusu başlatılamadı'));
    }
  }

  async function serverStop() {
    try {
      const child = serverChild;
      serverChild = null;
      if (serverWaiter) {
        const w = serverWaiter;
        serverWaiter = null;
        w.done(new Error(tr('Sunucu durduruldu')));
      }
      stopTunnelQuiet();
      if (child) killQuiet(child);
      resetServer(null);
      return { ok: true };
    } catch {
      return fail(tr('Sunucu durdurulamadı'));
    }
  }

  // ================= TUNEL =================

  function tunnelEnv() {
    const env = {};
    for (const k of TUNNEL_ENV_KEYS) {
      if (process.env[k] !== undefined) env[k] = process.env[k];
    }
    return env;
  }

  // Aday sirasi: kayitli yol, userData/cloudflared/cloudflared.exe, PATH. Ilk gecerli olan.
  function findTunnelBinary() {
    const cands = [];
    if (dataDir) {
      const saved = readJson(path.join(dataDir, SAVED_TUNNEL_FILE), null);
      if (saved && typeof saved.path === 'string') cands.push(saved.path);
      cands.push(path.join(dataDir, 'cloudflared', 'cloudflared.exe'));
    }
    try {
      const p = findOnPath('cloudflared');
      if (typeof p === 'string' && p) cands.push(p);
    } catch {
      /* PATH aramasi basarisiz: aday yok */
    }
    for (const c of cands) {
      const v = validateTunnelPath(c);
      if (v.ok) return v;
    }
    return null;
  }

  // Bosta iken yol/durum bilgisini diskten tazeler (sha hesaplanmaz).
  function refreshTunnelIdle() {
    if (tunnelProc) return;
    const bin = findTunnelBinary();
    const err = st.tunnel.status === 'error' ? st.tunnel.error : null;
    st.tunnel.path = bin ? bin.path : null;
    st.tunnel.url = null;
    st.tunnel.error = err;
    st.tunnel.status = err ? 'error' : bin ? 'ready' : 'none';
  }

  async function tunnelSha(bin) {
    if (hashCache && hashCache.path === bin.path && hashCache.size === bin.size && hashCache.mtimeMs === bin.mtimeMs) {
      return hashCache.sha256;
    }
    const sha256 = await fileSha256(bin.path);
    hashCache = { path: bin.path, size: bin.size, mtimeMs: bin.mtimeMs, sha256 };
    return sha256;
  }

  // Ikili resmi kurulumla ayni mi? (installer.isTrustedBinary; onbellekli). Hata -> false.
  async function tunnelTrusted(bin) {
    if (!installer) return false;
    if (trustCache && trustCache.path === bin.path && trustCache.size === bin.size && trustCache.mtimeMs === bin.mtimeMs) {
      return trustCache.trusted;
    }
    let trusted = false;
    try {
      trusted = (await installer.isTrustedBinary(bin.path)) === true;
    } catch {
      trusted = false;
    }
    trustCache = { path: bin.path, size: bin.size, mtimeMs: bin.mtimeMs, trusted };
    return trusted;
  }

  async function tunnelInfo() {
    try {
      refreshTunnelIdle();
      const bin = findTunnelBinary();
      if (!bin) return { ok: true, found: false, path: null, size: 0, sha256: null, trusted: false };
      const sha256 = await tunnelSha(bin);
      const trusted = await tunnelTrusted(bin);
      return { ok: true, found: true, path: bin.path, size: bin.size, sha256, trusted };
    } catch {
      return fail(tr('Tünel dosyası okunamadı'));
    }
  }

  async function tunnelSetPath(p) {
    try {
      if (tunnelProc) return fail(tr('Tünel çalışırken yol değiştirilemez'));
      const v = validateTunnelPath(p);
      if (!v.ok) return v;
      if (!dataDir) return fail(tr('Yol kaydedilemedi'));
      writeJsonAtomic(path.join(dataDir, SAVED_TUNNEL_FILE), { path: v.path });
      refreshTunnelIdle();
      emitState();
      return await tunnelInfo();
    } catch {
      return fail(tr('Yol kaydedilemedi'));
    }
  }

  // Resmi kurulum bilgisi + mevcut tunel durumu.
  async function tunnelInstallInfo() {
    try {
      if (!installer) return fail(tr('Kurulum kullanılamıyor'));
      const inf = await installer.info();
      const tunnel = await tunnelInfo();
      return { ok: true, ...inf, tunnel };
    } catch {
      return fail(tr('Kurulum bilgisi alınamadı'));
    }
  }

  // Resmi surumu indirir ve dogrular. Yalniz acik onayla (confirm:true) ve beklenen surumle.
  async function tunnelInstall(args) {
    try {
      const a = args && typeof args === 'object' ? args : {};
      if (a.confirm !== true) return fail(tr('Kurulum onayı gerekli'));
      if (!installer) return fail(tr('Kurulum kullanılamıyor'));
      if (installAbort) return fail(tr('Kurulum zaten sürüyor'));
      const inf = await installer.info();
      if (!inf || !inf.supported) return fail((inf && inf.reason) || tr('Bu sistemde desteklenmiyor'));
      if (a.version !== inf.version) return fail(tr('Sürüm uyuşmuyor'));
      if (installAbort) return fail(tr('Kurulum zaten sürüyor'));

      const ac = new AbortController();
      installAbort = ac;
      setInstall({ phase: 'downloading', received: 0, total: inf.size, error: null });
      let res;
      try {
        res = await installer.install({
          signal: ac.signal,
          onProgress: (p) => {
            if (installAbort !== ac || !p) return;
            const received = Number.isFinite(p.received) ? p.received : 0;
            const total = Number.isFinite(p.total) ? p.total : inf.size;
            Object.assign(st.install, { received, total });
            emitEv({ type: 'install', phase: 'downloading', received, total });
          },
        });
      } catch {
        res = { ok: false, error: tr('Kurulum başarısız') };
      }
      if (installAbort === ac) installAbort = null;
      if (!res || res.ok !== true) {
        const text = clipText((res && res.error) || tr('Kurulum başarısız'), ERR_TEXT_MAX);
        setInstall({ phase: 'error', error: text });
        return fail(text);
      }

      const v = validateTunnelPath(installer.destFile);
      if (!v.ok || !dataDir) {
        setInstall({ phase: 'error', error: tr('Kurulan dosya kaydedilemedi') });
        return fail(tr('Kurulan dosya kaydedilemedi'));
      }
      try {
        writeJsonAtomic(path.join(dataDir, SAVED_TUNNEL_FILE), { path: v.path });
      } catch {
        setInstall({ phase: 'error', error: tr('Kurulan dosya kaydedilemedi') });
        return fail(tr('Kurulan dosya kaydedilemedi'));
      }
      trustCache = null;
      hashCache = null;
      refreshTunnelIdle();
      setInstall({ phase: 'done', error: null });
      return { ok: true, path: v.path, version: inf.version };
    } catch {
      installAbort = null;
      setInstall({ phase: 'error', error: tr('Kurulum başarısız') });
      return fail(tr('Kurulum başarısız'));
    }
  }

  // stdout/stderr'de trycloudflare adresini arar (parca sinirlarini tail ile yakalar).
  function onTunnelData(child, chunk) {
    if (tunnelProc !== child || st.tunnel.status !== 'starting') return;
    const text = tunnelTail + String(chunk);
    const url = extractTunnelUrl(text);
    if (url) {
      clearTimeout(tunnelTimer);
      tunnelTimer = null;
      tunnelTail = '';
      setTunnel({ status: 'up', url, error: null });
      return;
    }
    tunnelTail = text.slice(-TUNNEL_SCAN_TAIL);
  }

  function onTunnelGone(child, text) {
    if (tunnelProc !== child) return;
    tunnelProc = null;
    clearTimeout(tunnelTimer);
    tunnelTimer = null;
    tunnelTail = '';
    setTunnel({ status: 'error', url: null, error: text });
  }

  function failTunnel(child, text) {
    if (tunnelProc !== child) return;
    tunnelProc = null;
    clearTimeout(tunnelTimer);
    tunnelTimer = null;
    tunnelTail = '';
    killQuiet(child);
    setTunnel({ status: 'error', url: null, error: text });
  }

  async function tunnelStart(args) {
    try {
      if (presenceNow() === 'offline') return fail(OFFLINE_TEXT);
      const a = args && typeof args === 'object' ? args : {};
      if (!st.server.running) return fail(tr('Önce sohbet sunucusunu başlat'));
      if (tunnelProc) return fail(tr('Tünel zaten çalışıyor'));
      const bin = findTunnelBinary();
      if (!bin) return fail(tr('cloudflared bulunamadı; önce dosyasını seç'));
      const trusted = await tunnelTrusted(bin);
      if (!trusted && a.confirmUntrusted !== true) {
        return fail(tr('Tünel dosyası resmi sürümle eşleşmiyor; kullanmak için onay gerekli'));
      }
      // await sirasinda durum degismis olabilir
      if (!st.server.running) return fail(tr('Önce sohbet sunucusunu başlat'));
      if (tunnelProc) return fail(tr('Tünel zaten çalışıyor'));
      const port = st.server.port;
      let child;
      try {
        child = spawnTunnel(
          bin.path,
          ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`],
          { shell: false, windowsHide: true, env: tunnelEnv() }
        );
      } catch {
        return fail(tr('Tünel başlatılamadı'));
      }
      if (!child) return fail(tr('Tünel başlatılamadı'));

      tunnelProc = child;
      tunnelTail = '';
      setTunnel({ path: bin.path, status: 'starting', url: null, error: null });
      tunnelTimer = setTimeout(() => failTunnel(child, tr('Tünel 30 sn içinde adres vermedi')), TUNNEL_URL_TIMEOUT);

      const onData = (chunk) => onTunnelData(child, chunk);
      if (child.stdout) child.stdout.on('data', onData);
      if (child.stderr) child.stderr.on('data', onData);
      child.on('error', () => onTunnelGone(child, tr('Tünel çalıştırılamadı')));
      child.on('exit', () => onTunnelGone(child, tr('Tünel beklenmedik şekilde kapandı')));
      return { ok: true };
    } catch {
      return fail(tr('Tünel başlatılamadı'));
    }
  }

  function stopTunnelQuiet() {
    const child = tunnelProc;
    tunnelProc = null;
    clearTimeout(tunnelTimer);
    tunnelTimer = null;
    tunnelTail = '';
    if (child) killQuiet(child);
    st.tunnel.status = 'none';
    st.tunnel.error = null;
    refreshTunnelIdle();
  }

  async function tunnelStop() {
    try {
      stopTunnelQuiet();
      emitState();
      return { ok: true };
    } catch {
      return fail(tr('Tünel durdurulamadı'));
    }
  }

  // ================= ISTEMCI =================

  function teardown(c) {
    clearTimeout(c.timer);
    c.timer = null;
    clearInterval(c.ping);
    c.ping = null;
    if (c.pstatTimer) clearTimer(c.pstatTimer);
    c.pstatTimer = null;
    // Oturuma bagli arkadas durumlari da gider (cevrimdisi olan arkadas gorunmesin)
    st.friendStatus.clear();
    // Oturuma bagli vitrin/radyo durumu sifirlanir
    for (const p of vitrinPending.values()) clearTimeout(p.timer);
    vitrinPending.clear();
    vitrinServed.clear();
    radioLastTs = 0;
    radioPublishing = false;
  }

  function dropClient(c, reason) {
    if (reason && !c.reason) c.reason = reason;
    try {
      c.ws.terminate();
    } catch {
      /* zaten kapali */
    }
  }

  // Giden cerceve: oturum anahtarini ekler. Basarisizsa {ok:false,error}.
  function sendFrame(obj) {
    const c = client;
    if (!c || !c.welcomed || c.closed || !c.ws || c.ws.readyState !== WS_OPEN) {
      return fail(tr('Sohbete bağlı değilsin'));
    }
    let body;
    try {
      body = JSON.stringify(Object.assign({}, obj, { k: c.key }));
    } catch {
      return fail(tr('Gönderilemedi'));
    }
    if (Buffer.byteLength(body, 'utf8') > LIMITS.MAX_FRAME) return fail(tr('Mesaj çok uzun'));
    try {
      c.ws.send(body);
    } catch {
      return fail(tr('Gönderilemedi'));
    }
    return { ok: true };
  }

  function canSend() {
    const c = client;
    return !!(c && c.welcomed && !c.closed && c.ws && c.ws.readyState === WS_OPEN);
  }

  function textOrError(raw) {
    const c = cleanText(raw);
    if (c.ok) return c;
    if (c.error === 'long') return fail(`Mesaj en fazla ${LIMITS.MAX_TEXT} karakter olabilir`);
    if (c.error === 'type') return fail(tr('Mesaj metin olmalı'));
    return fail(tr('Mesaj boş olamaz'));
  }

  function addUser(name) {
    const k = nameKey(name);
    if (st.client.users.some((u) => nameKey(u) === k)) return;
    st.client.users.push(name);
    emitState();
  }

  function removeUser(name) {
    const k = nameKey(name);
    const before = st.client.users.length;
    st.client.users = st.client.users.filter((u) => nameKey(u) !== k);
    if (st.client.users.length !== before) emitState();
  }

  function upsertPeer(name, fp) {
    if (identity.ok && fp === identity.fp) return;
    const k = nameKey(name);
    st.client.peers = st.client.peers.filter((p) => nameKey(p.name) !== k).concat([{ name, fp }]);
    emitState();
    // Odaya giren arkadasa durumu hemen gonder
    if (fp !== null && friendFpIs(fp)) pushPstat();
  }

  function removePeer(name) {
    const k = nameKey(name);
    const gone = st.client.peers.find((p) => nameKey(p.name) === k) || null;
    const before = st.client.peers.length;
    st.client.peers = st.client.peers.filter((p) => nameKey(p.name) !== k);
    if (gone && gone.fp !== null) st.friendStatus.delete(gone.fp);
    if (st.client.peers.length !== before) emitState();
  }

  function tsOf(m) {
    return Number.isFinite(m.ts) ? m.ts : Date.now();
  }

  function onServerErr(c, m) {
    // Eski sunucu bilinmeyen 'pstat' cercevesini 'format' ile reddeder: bu baglantida durum bir daha gonderilmez.
    if (m.code === 'format' && c.pstatPending > 0) {
      c.pstatPending = 0;
      c.pstatOff = true;
      return;
    }
    const ev = {
      type: 'err',
      code: typeof m.code === 'string' ? clipText(m.code, 20) : 'unknown',
      text: typeof m.text === 'string' ? clipText(m.text, ERR_TEXT_MAX) : '',
    };
    if (Number.isFinite(m.retry) && m.retry > 0) ev.retry = Math.ceil(m.retry);
    emitEv(ev);
  }

  // Sunucu nonce'u geldi: auth cercevesini kimlikle imzalayip gonderir (yalniz bir kez).
  function handleHello(c, m) {
    if (c.authSent) return;
    if (!identity.ok) {
      dropClient(c, identity.error);
      return;
    }
    if (typeof m.nonce !== 'string' || !NONCE_RE.test(m.nonce)) {
      dropClient(c, tr('Sunucu yanıtı geçersiz'));
      return;
    }
    c.authSent = true;
    try {
      const sig = sign(identity.privateJwk, authMessage(m.nonce, c.name));
      c.ws.send(JSON.stringify({ t: 'auth', name: c.name, password: c.password, pub: identity.publicKey, sig }));
    } catch {
      dropClient(c, tr('Doğrulama gönderilemedi'));
    }
    c.password = null;
  }

  function handleWelcome(c, m) {
    const nm = validateName(m.name);
    if (!nm.ok || typeof m.key !== 'string' || m.key.length < 16 || m.key.length > 64) {
      dropClient(c, tr('Sunucu yanıtı geçersiz'));
      return;
    }
    if (!identity.ok || m.fp !== identity.fp || nm.name !== c.name) {
      dropClient(c, tr('Kimlik eşleşmedi'));
      return;
    }
    c.key = m.key;
    c.fileMax = m.limits && Number.isInteger(m.limits.file) ? Math.min(m.limits.file, FILE_LIMITS.FILE) : 0; // eski sunucuda yok
    c.welcomed = true;
    clearTimeout(c.timer);
    c.timer = null;
    c.ping = setInterval(() => sendFrame({ t: 'ping' }), PING_MS);
    if (c.ping && typeof c.ping.unref === 'function') c.ping.unref();

    const users = [];
    if (Array.isArray(m.users)) {
      for (const u of m.users.slice(0, LIMITS.MAX_CLIENTS_CAP)) {
        const v = validateName(u);
        if (v.ok && !users.some((x) => nameKey(x) === nameKey(v.name))) users.push(v.name);
      }
    }
    const peers = [];
    if (Array.isArray(m.peers)) {
      for (const p of m.peers.slice(0, LIMITS.MAX_CLIENTS_CAP)) {
        if (!p || typeof p !== 'object') continue;
        const v = validateName(p.name);
        if (!v.ok || nameKey(v.name) === nameKey(nm.name)) continue;
        if (peers.some((x) => nameKey(x.name) === nameKey(v.name))) continue;
        peers.push({ name: v.name, fp: isFingerprint(p.fp) ? p.fp : null });
      }
    }
    setClient({
      status: 'on',
      address: c.url,
      name: nm.name,
      users,
      peers,
      me: { fp: identity.fp, name: nm.name },
      owner: isFingerprint(m.owner) ? m.owner : null,
      error: null,
    });
    // Engelli parmak izlerini sunucuya yeniden bildir (sunucu engeli baglantiya baglidir)
    for (const b of st.blocked) sendFrame({ t: 'block', fp: b.fp, on: true });
    // Durum: baglaninca hemen gonder ve periyodik (oturum suresi icin) zamanlayiciyi kur
    c.pstatTimer = setTimer(() => {
      if (pruneFriendStatus()) emitState();
      pushPstat();
    }, PSTAT_INTERVAL);
    if (c.pstatTimer && typeof c.pstatTimer.unref === 'function') c.pstatTimer.unref();
    pushPstat();
    c.finish({ ok: true, name: nm.name, users: users.slice(), peers: peers.map((p) => ({ name: p.name, fp: p.fp })) });
  }

  // Ortak dogrulama: zaman damgasi, parmak izi <-> ortak anahtar, imza (alanlar onceden temizlenmis).
  function signedFrameOk(m) {
    return (
      isFingerprint(m.fp) &&
      isPublicKey(m.pub) &&
      isTimestamp(m.ts) &&
      isSignature(m.sig) &&
      Math.abs(Date.now() - m.ts) <= FRIEND_CLOCK_SKEW &&
      fpMatches(m.pub, m.fp) &&
      m.fp !== identity.fp
    );
  }

  function pushCapped(list, item) {
    const next = list.filter((x) => x.fp !== item.fp).concat([item]);
    return next.length > MAX_REQUESTS ? next.slice(next.length - MAX_REQUESTS) : next;
  }

  // Gelen arkadaslik istegi. Imza/fp/ts dogrulanmadan ASLA olay uretilmez; hatada sessizce atilir.
  function onIncomingFreq(m) {
    if (!identity.ok) return;
    const from = validateName(m.from);
    if (!from.ok || !signedFrameOk(m)) return;
    if (!verify(m.pub, freqMessage(m.fp, identity.fp, m.ts), m.sig)) return;
    if (st.blocked.some((b) => b.fp === m.fp) || friendFpIs(m.fp)) return;
    st.requests.incoming = pushCapped(st.requests.incoming, { fp: m.fp, name: from.name, ts: m.ts, pub: m.pub });
    emitState();
    emitEv({ type: 'freq', from: { name: from.name, fp: m.fp } });
  }

  // Gelen cevap. Yalniz bizim gonderdigimiz bekleyen istege karsilik gelen, dogrulanmis cevap islenir.
  function onIncomingFresp(m) {
    if (!identity.ok) return;
    const from = validateName(m.from);
    if (!from.ok || typeof m.ok !== 'boolean' || !signedFrameOk(m)) return;
    if (!verify(m.pub, frespMessage(m.fp, identity.fp, m.ts, m.ok), m.sig)) return;
    if (st.blocked.some((b) => b.fp === m.fp)) return;
    if (!st.requests.outgoing.some((r) => r.fp === m.fp)) return;
    if (m.ok) {
      const next = st.friends.filter((f) => f.fp !== m.fp).concat([{ fp: m.fp, name: from.name, pub: m.pub, since: Date.now() }]);
      const err = saveFriends(next, st.blocked);
      if (err) {
        emitEv({ type: 'sys', text: err.error });
        return;
      }
    }
    st.requests.outgoing = st.requests.outgoing.filter((r) => r.fp !== m.fp);
    emitState();
    emitEv({ type: 'fresp', from: { name: from.name, fp: m.fp }, ok: m.ok });
  }

  // ================= VITRIN =================

  function peerByFp(fp) {
    return st.client.peers.find((p) => p.fp === fp) || null;
  }

  // Gelen vitrin istegi: imza dogrulanir; gorunurluk ayari (varsayilan yalniz arkadaslar) ve engel denetlenir.
  function onIncomingVreq(m) {
    if (!identity.ok || !vitrinProvider) return;
    const from = validateName(m.from);
    if (!from.ok || !signedFrameOk(m)) return;
    if (!verify(m.pub, vreqMessage(m.fp, identity.fp, m.ts), m.sig)) return;
    if (st.blocked.some((b) => b.fp === m.fp)) return;
    const peer = peerByFp(m.fp);
    if (!peer || !canSend()) return;
    const t = Date.now();
    if (t - (vitrinServed.get(m.fp) || 0) < serveGap) return; // hiz siniri: sessizce at
    vitrinServed.set(m.fp, t);
    if (vitrinServed.size > 100) vitrinServed.delete(vitrinServed.keys().next().value);
    let vis = 'off';
    try { vis = vitrinProvider.visibility(); } catch { vis = 'off'; }
    const allowed = vis === 'all' || (vis === 'friends' && friendFpIs(m.fp));
    let summary = null;
    if (allowed) {
      try { summary = vitrinProvider.summary(); } catch { summary = null; }
      const v = summary ? VU.validateSummary(summary, skinWhite ? { knightSkins: skinWhite.knight, chickenSkins: skinWhite.chicken } : undefined) : null;
      summary = v && v.ok && VU.summaryFits(v.summary) ? v.summary : null;
    }
    const ts = Date.now();
    const dg = summary ? digestOf(VU.canonical(summary)) : 'none';
    const sig = sign(identity.privateJwk, vresMessage(identity.fp, m.fp, ts, dg));
    const frame = { t: 'vres', to: peer.name, ts, sig, v: summary };
    if (!summary) frame.why = 'private';
    sendFrame(frame);
  }

  // Gelen vitrin cevabi: yalniz bizim bekleyen istegimize, dogrulanmis imza + beyaz liste ile kabul edilir.
  function onIncomingVres(m) {
    if (!identity.ok) return;
    const from = validateName(m.from);
    if (!from.ok || !signedFrameOk(m)) return;
    const pend = vitrinPending.get(m.fp);
    if (!pend) return;
    let summary = null;
    if (m.v !== null) {
      const v = VU.validateSummary(m.v, skinWhite ? { knightSkins: skinWhite.knight, chickenSkins: skinWhite.chicken } : undefined);
      if (!v.ok || !VU.summaryFits(v.summary)) return;
      summary = v.summary;
    } else if (m.why !== 'private') {
      return;
    }
    const dg = summary ? digestOf(VU.canonical(summary)) : 'none';
    if (!verify(m.pub, vresMessage(m.fp, identity.fp, m.ts, dg), m.sig)) return;
    clearTimeout(pend.timer);
    vitrinPending.delete(m.fp);
    if (st.blocked.some((b) => b.fp === m.fp)) return;
    emitEv({ type: 'vitrin', ok: !!summary, fp: m.fp, name: from.name, summary, reason: summary ? null : 'private' });
  }

  // Bir kisinin vitrinini ister (ayni odada, kimligi dogrulanmis). Sonuc 'vitrin' olayiyla gelir.
  async function vitrinGet(name) {
    try {
      if (!identity.ok) return fail(identity.error);
      const nm = validateName(name);
      if (!nm.ok) return fail(nm.error);
      if (!canSend()) return fail(tr('Sohbete bağlı değilsin'));
      const peer = findPeerByName(nm.name);
      if (!peer) return fail(tr('Bu kişi çevrimiçi değil'));
      if (!peer.fp) return fail(tr('Bu kullanıcı kimlik doğrulaması yapmamış'));
      if (peer.fp === identity.fp) return fail(tr('Kendi vitrinini Vitrin sekmesinde görürsün'));
      const t = Date.now();
      if (t - (vitrinLast.get(peer.fp) || 0) < VITRIN_GAP) return fail(tr('Biraz bekle'));
      vitrinLast.set(peer.fp, t);
      const old = vitrinPending.get(peer.fp);
      if (old) clearTimeout(old.timer);
      const sig = sign(identity.privateJwk, vreqMessage(identity.fp, peer.fp, t));
      const sent = sendFrame({ t: 'vreq', to: peer.name, ts: t, sig });
      if (!sent.ok) return sent;
      const fp = peer.fp;
      const timer = setTimeout(() => {
        if (vitrinPending.get(fp)) {
          vitrinPending.delete(fp);
          emitEv({ type: 'vitrin', ok: false, fp, name: peer.name, summary: null, reason: 'timeout' });
        }
      }, VITRIN_WAIT);
      if (timer && typeof timer.unref === 'function') timer.unref();
      vitrinPending.set(fp, { name: peer.name, ts: t, timer });
      return { ok: true };
    } catch {
      return fail(tr('Vitrin istenemedi'));
    }
  }

  // ================= DURUM (arkadaslara, pstat) =================

  // Oda icindeki dogrulanmis ARKADAS peer'ler (kendimiz haric).
  function friendPeers() {
    if (!identity.ok) return [];
    return st.client.peers.filter((p) => p.fp !== null && p.fp !== identity.fp && friendFpIs(p.fp));
  }

  // Paylasilacak icerik: sess (paylasim acik + oturum var), np (muzik paylasimi acik + parca var). Bos ise null.
  function pstatContent() {
    const sh = shareNow();
    const sess = sh.session ? sessionNow() : null;
    const np = sh.music && nowPlaying ? nowPlaying : null;
    if (!sess && !np) return null;
    return { sess, np };
  }

  // Arkadaslara imzali durum gonderir. Yalniz 'friends' iken; ayni icerik 5 sn icinde tekrar gitmez.
  // Eski sunucu olabilecek baglantida (henuz dogrulanmamis) tek cerceve gider; yanit gelince kalanlar.
  function pushPstat() {
    try {
      const c = client;
      if (!c || !identity.ok || !canSend() || c.pstatOff) return;
      if (!c.pstatVerified && c.pstatPending > 0) return;
      if (presenceNow() !== 'friends') return;
      const content = pstatContent();
      if (!content) return;
      const canon = pstatPayload(content.sess, content.np);
      const t = Date.now();
      let sent = 0;
      for (const p of friendPeers()) {
        const last = c.pstatSent.get(p.fp);
        if (last && last.canon === canon && t - last.at < PSTAT_DEDUP) continue;
        const sig = sign(identity.privateJwk, pstatMessage(identity.fp, p.fp, t, canon));
        const frame = { t: 'pstat', to: p.name, ts: t, sig };
        if (content.sess) frame.sess = content.sess;
        if (content.np) frame.np = content.np;
        if (!sendFrame(frame).ok) break;
        c.pstatSent.set(p.fp, { canon, at: t });
        c.pstatPending += 1;
        sent += 1;
        if (!c.pstatVerified) break;
      }
      // Senkron cerceve: sunucu sirayla yanitlar; 'format' hatasi (eski sunucu) pong'dan once gelir
      if (sent > 0) sendFrame({ t: 'ping' });
    } catch {
      /* durum gonderilemedi: sessizce gec */
    }
  }

  function onPong(c) {
    if (c.pstatPending <= 0) return;
    c.pstatPending = 0;
    if (!c.pstatVerified && !c.pstatOff) {
      c.pstatVerified = true;
      pushPstat();
    }
  }

  // Gelen durum (yalniz arkadas fp'si, imza ve ts kaymasi gecerliyse). Degilse sessizce atilir.
  function onIncomingPstat(m) {
    if (!identity.ok) return;
    const v = validatePstatIn(m);
    if (!v.ok || !signedFrameOk(m)) return;
    if (!friendFpIs(v.fp) || st.blocked.some((b) => b.fp === v.fp)) return;
    if (!verify(v.pub, pstatMessage(v.fp, identity.fp, v.ts, pstatPayload(v.sess, v.np)), v.sig)) return;
    st.friendStatus.set(v.fp, { name: v.from, sess: v.sess, np: v.np, at: Date.now() });
    emitState();
    emitEv({ type: 'pstat', fp: v.fp, name: v.from, sess: v.sess, np: v.np, ts: v.ts });
  }

  // Parca degisti (ya da sifirlandi). Gecersiz parca reddedilir ve onceki parca da gonderilmez.
  async function setNowPlaying(np) {
    try {
      if (np === null) {
        nowPlaying = null;
        pushPstat();
        return { ok: true };
      }
      const v = validateNowPlaying(np);
      nowPlaying = v.ok ? v.np : null;
      pushPstat();
      return v.ok ? { ok: true } : fail(v.error);
    } catch {
      nowPlaying = null;
      return fail(tr('Parça bilgisi güncellenemedi'));
    }
  }

  // Cevrimdisi tercihi: acik istemci, sunucu ve tuneli kapatir. Degilse dokunmaz.
  async function applyPresence() {
    try {
      if (presenceNow() !== 'offline') return { ok: true, closed: false };
      const wasOpen = !!(client || serverChild || tunnelProc);
      await leave();
      await tunnelStop();
      await serverStop();
      if (wasOpen) emitEv({ type: 'sys', text: tr('Çevrimdışı oldun: sohbet bağlantıları kapatıldı') });
      return { ok: true, closed: wasOpen };
    } catch {
      return fail(tr('Çevrimdışı olunamadı'));
    }
  }

  // ================= RADYO =================

  // Oda sahibi: komut yayinlar. input: {on, vid, pos, playing}. Sunucu ve alicilar yeniden dogrular.
  async function radioPublish(input) {
    try {
      if (!identity.ok) return fail(identity.error);
      if (!canSend()) return fail(tr('Sohbete bağlı değilsin'));
      if (!st.client.owner || st.client.owner !== identity.fp) return fail(tr('Radyoyu yalnız oda sahibi yayınlar'));
      const i = input && typeof input === 'object' ? input : {};
      const on = i.on === true;
      if (!on && !radioPublishing) return { ok: true };
      const v = RU.validateRadio(on
        ? { on: true, vid: i.vid, pos: i.pos, playing: i.playing === true, seq: radioSeq + 1 }
        : { on: false, seq: radioSeq + 1 });
      if (!v.ok) return fail(tr('Radyo komutu geçersiz'));
      radioSeq += 1;
      radioPublishing = on;
      const ts = Date.now();
      const sig = sign(identity.privateJwk, radioMessage(identity.fp, ts, v.radio));
      return sendFrame({ t: 'radio', ts, sig, ...v.radio });
    } catch {
      return fail(tr('Radyo komutu gönderilemedi'));
    }
  }

  // Gelen radyo komutu (yalniz oda sahibinden): imza + ts + parmak izi + beyaz liste. Gec katilana 'age' ile gelir.
  function onIncomingRadio(m) {
    if (!identity.ok || !st.client.owner) return;
    if (!signedFrameOk(m) || m.fp !== st.client.owner) return;
    const v = RU.validateRadio({ on: m.on, vid: m.vid, pos: m.pos, playing: m.playing, seq: m.seq });
    if (!v.ok) return;
    if (!verify(m.pub, radioMessage(m.fp, m.ts, v.radio), m.sig)) return;
    const age = Number.isFinite(m.age) && m.age >= 0 && m.age <= LIMITS.RADIO_MAX_AGE ? Math.floor(m.age) : 0;
    if (Date.now() - m.ts > LIMITS.RADIO_MAX_AGE + FRIEND_CLOCK_SKEW + age) return; // cok eski imzali komut
    if (m.ts <= radioLastTs) return; // tekrar/eski komut
    radioLastTs = m.ts;
    emitEv({ type: 'radio', radio: v.radio, age, at: Date.now() });
  }

  // Duyuru: dosyanın kendisi kullanıcı isteyince indirilir (getFile).
  function onIncomingFile(c, m) {
    const from = validateName(m.from), to = m.to === undefined ? null : validateName(m.to);
    if (!from.ok || (to && !to.ok) || !/^[0-9a-f]{32}$/.test(m.id) || !Number.isInteger(m.size) || m.size <= 0 || m.size > FILE_LIMITS.FILE) return;
    const file = { id: m.id, name: cleanFileName(m.name), size: m.size };
    c.files.set(file.id, file);
    if (c.files.size > MAX_FILES) c.files.delete(c.files.keys().next().value);
    emitEv({ type: 'file', from: from.name, to: to ? to.name : null, file, ts: tsOf(m) });
  }

  function onClientMessage(c, data, isBinary) {
    if (client !== c || c.closed || isBinary) return;
    const p = parseFrame(data, LIMITS.MAX_FRAME);
    if (!p.ok) return;
    const m = p.msg;
    if (m.t === 'err') return onServerErr(c, m);
    if (!c.welcomed) {
      if (m.t === 'hello') return handleHello(c, m);
      if (m.t === 'welcome') handleWelcome(c, m);
      return;
    }
    switch (m.t) {
      case 'join': {
        const nm = validateName(m.name);
        if (nm.ok) {
          addUser(nm.name);
          upsertPeer(nm.name, isFingerprint(m.fp) ? m.fp : null);
          emitEv({ type: 'join', name: nm.name });
        }
        return;
      }
      case 'leave': {
        const nm = validateName(m.name);
        if (nm.ok) {
          removeUser(nm.name);
          removePeer(nm.name);
          emitEv({ type: 'leave', name: nm.name });
        }
        return;
      }
      case 'msg': {
        const from = validateName(m.from);
        if (!from.ok || typeof m.text !== 'string') return;
        emitEv({ type: 'msg', from: from.name, text: clipText(m.text, LIMITS.MAX_TEXT), ts: tsOf(m) });
        return;
      }
      case 'pm': {
        const from = validateName(m.from);
        const to = validateName(m.to);
        if (!from.ok || !to.ok || typeof m.text !== 'string') return;
        emitEv({ type: 'pm', from: from.name, to: to.name, text: clipText(m.text, LIMITS.MAX_TEXT), ts: tsOf(m) });
        return;
      }
      case 'file':
        return onIncomingFile(c, m);
      case 'nudge': {
        const from = validateName(m.from);
        if (from.ok) emitEv({ type: 'nudge', from: from.name });
        return;
      }
      case 'freq':
        return onIncomingFreq(m);
      case 'fresp':
        return onIncomingFresp(m);
      case 'vreq':
        return onIncomingVreq(m);
      case 'vres':
        return onIncomingVres(m);
      case 'radio':
        return onIncomingRadio(m);
      case 'pstat':
        return onIncomingPstat(m);
      case 'pong':
        return onPong(c);
      default:
        return; // bilinmeyen turler
    }
  }

  function onClientClose(c, code) {
    if (c.closed) return;
    c.closed = true;
    teardown(c);
    if (client === c) client = null;
    const welcomed = c.welcomed;
    const text = c.reason || CLOSE_TEXT[code] || (welcomed ? tr('Bağlantı koptu') : tr('Bağlantı kurulamadı'));
    setClient(clientOff(text));
    c.finish(fail(text));
    if (welcomed) emitEv({ type: 'sys', text });
  }

  function openClient(url, name, password) {
    return new Promise((resolve) => {
      const c = {
        url,
        name,
        password,
        ws: null,
        key: null,
        files: new Map(),         // duyurulan dosyalar: id -> { id, name, size }
        welcomed: false,
        authSent: false,
        closed: false,
        reason: null,
        timer: null,
        ping: null,
        resolved: false,
        finish: null,
        pstatTimer: null,         // arkadaslara durum zamanlayicisi (60 sn)
        pstatSent: new Map(),     // arkadas fp -> {canon, at} (ayni icerik 5 sn kurali)
        pstatPending: 0,          // gonderilip yaniti (pong) beklenen durum cercevesi sayisi
        pstatVerified: false,     // sunucu durum cercevesini kabul etti (format hatasi gelmedi)
        pstatOff: false,          // eski sunucu: bu baglantida durum bir daha gonderilmez
      };
      c.finish = (res) => {
        if (c.resolved) return;
        c.resolved = true;
        resolve(res);
      };
      client = c;
      setClient({ status: 'connecting', address: url, name, users: [], peers: [], me: null, error: null });

      let ws;
      try {
        ws = new WebSocketCtor(url, {
          maxPayload: CLIENT_MAX_PAYLOAD,
          handshakeTimeout: HANDSHAKE_TIMEOUT,
          perMessageDeflate: false,
          followRedirects: false,
        });
      } catch {
        c.closed = true;
        client = null;
        setClient(clientOff(tr('Bağlantı kurulamadı')));
        c.finish(fail(tr('Bağlantı kurulamadı')));
        return;
      }
      c.ws = ws;
      c.timer = setTimeout(() => dropClient(c, tr('Bağlantı zaman aşımına uğradı')), CONNECT_TIMEOUT);

      // Dogrulama, sunucunun 'hello' nonce'u geldikten sonra gonderilir (bkz. handleHello).
      ws.on('message', (data, isBinary) => onClientMessage(c, data, isBinary));
      ws.on('error', () => {
        if (!c.welcomed && !c.reason) c.reason = tr('Bağlantı kurulamadı');
      });
      ws.on('close', (code) => onClientClose(c, code));
    });
  }

  async function join(args) {
    try {
      if (presenceNow() === 'offline') return fail(OFFLINE_TEXT);
      if (client) return fail(tr('Zaten bir sohbete bağlısın'));
      if (!identity.ok) return fail(identity.error);
      const a = args && typeof args === 'object' ? args : {};
      const addr = normalizeAddress(a.address);
      if (!addr.ok) return fail(addr.error);
      const nm = validateName(a.name);
      if (!nm.ok) return fail(nm.error);
      if (typeof a.password !== 'string' || a.password.length === 0 || a.password.length > 200) {
        return fail(tr('Şifre gerekli'));
      }
      return await openClient(addr.url, nm.name, a.password);
    } catch {
      return fail(tr('Bağlanılamadı'));
    }
  }

  async function leave() {
    try {
      const c = client;
      if (!c) return { ok: true };
      client = null;
      c.closed = true;
      teardown(c);
      try {
        if (c.ws.readyState === WS_OPEN) c.ws.close(1000, 'bye');
        else c.ws.terminate();
      } catch {
        /* zaten kapali */
      }
      c.finish(fail(tr('Bağlantı iptal edildi')));
      setClient(clientOff(null));
      return { ok: true };
    } catch {
      return fail(tr('Ayrılamadı'));
    }
  }

  async function sendMsg(text) {
    try {
      const t = textOrError(text);
      if (!t.ok) return t;
      return sendFrame({ t: 'msg', text: t.text });
    } catch {
      return fail(tr('Gönderilemedi'));
    }
  }

  async function sendPm(to, text) {
    try {
      const nm = validateName(to);
      if (!nm.ok) return fail(nm.error);
      const t = textOrError(text);
      if (!t.ok) return t;
      return sendFrame({ t: 'pm', to: nm.name, text: t.text });
    } catch {
      return fail(tr('Gönderilemedi'));
    }
  }

  // data: Buffer; to boşsa odaya gider.
  async function sendFile({ name, data, to }) {
    if (!canSend()) return fail(tr('Sohbete bağlı değilsin'));
    if (!client.fileMax) return fail(tr('Odayı açan kişinin sürümü dosya göndermeyi desteklemiyor'));
    if (!data.length) return fail(tr('Dosya boş'));
    if (data.length > client.fileMax) return fail(tr('Dosya çok büyük (en fazla 10 MB)'));
    try {
      await uploadFile(fetchFn, client.url, client.key, { name, data, to });
      return { ok: true };
    } catch (e) {
      return fail(e.name === 'Error' ? e.message : tr('Dosya aktarılamadı'));
    }
  }

  async function getFile(id) {
    const file = canSend() ? client.files.get(id) : null;
    if (!file) return fail(tr('Dosya artık yok ya da kişi odadan ayrıldı'));
    try {
      return { ok: true, name: file.name, data: await downloadFile(fetchFn, client.url, client.key, file) };
    } catch (e) {
      return fail(e.name === 'Error' ? e.message : tr('Dosya aktarılamadı'));
    }
  }

  async function nudge(to) {
    try {
      const nm = validateName(to);
      if (!nm.ok) return fail(nm.error);
      return sendFrame({ t: 'nudge', to: nm.name });
    } catch {
      return fail(tr('Gönderilemedi'));
    }
  }

  async function mute(name, on) {
    try {
      const nm = validateName(name);
      if (!nm.ok) return fail(nm.error);
      if (typeof on !== 'boolean') return fail(tr('Geçersiz istek'));
      return sendFrame({ t: 'mute', name: nm.name, on });
    } catch {
      return fail(tr('Gönderilemedi'));
    }
  }

  // ================= ARKADASLAR =================

  // Kalici arkadaslik/engel listelerini yazar; basarida bellekteki listeleri degistirir.
  function saveFriends(friends, blocked) {
    if (friendsErr) return fail(friendsErr);
    if (!dataDir) return fail(tr('Arkadaş listesi için veri klasörü yok'));
    try {
      writeJsonAtomic(path.join(dataDir, FRIENDS_FILE), { friends, blocked });
    } catch {
      return fail(tr('Arkadaş listesi kaydedilemedi'));
    }
    st.friends = friends;
    st.blocked = blocked;
    emitState();
    // Arkadaslik degisti: odadaki yeni arkadasa durum gider (varsa)
    pushPstat();
    return null;
  }

  function findPeerByName(name) {
    const k = nameKey(name);
    return st.client.peers.find((p) => nameKey(p.name) === k) || null;
  }

  function knownNameOf(fp) {
    const f = st.friends.find((x) => x.fp === fp);
    if (f) return f.name;
    const r = st.requests.incoming.find((x) => x.fp === fp) || st.requests.outgoing.find((x) => x.fp === fp);
    if (r) return r.name;
    const p = st.client.peers.find((x) => x.fp === fp);
    return p ? p.name : null;
  }

  async function friendRequest(name) {
    try {
      if (!identity.ok) return fail(identity.error);
      const nm = validateName(name);
      if (!nm.ok) return fail(nm.error);
      if (!canSend()) return fail(tr('Sohbete bağlı değilsin'));
      const peer = findPeerByName(nm.name);
      if (!peer) return fail(tr('Bu kişi çevrimiçi değil'));
      if (!peer.fp) return fail(tr('Bu kullanıcı kimlik doğrulaması yapmamış'));
      if (peer.fp === identity.fp) return fail(tr('Kendine arkadaşlık isteği gönderemezsin'));
      if (friendFpIs(peer.fp)) return fail(tr('Zaten arkadaşsınız'));
      if (st.blocked.some((b) => b.fp === peer.fp)) return fail(tr('Bu kişi engelli'));
      const ts = Date.now();
      const sig = sign(identity.privateJwk, freqMessage(identity.fp, peer.fp, ts));
      const sent = sendFrame({ t: 'freq', to: peer.name, ts, sig });
      if (!sent.ok) return sent;
      st.requests.outgoing = pushCapped(st.requests.outgoing, { fp: peer.fp, name: peer.name, ts });
      emitState();
      return { ok: true };
    } catch {
      return fail(tr('İstek gönderilemedi'));
    }
  }

  async function friendRespond(fp, accept) {
    try {
      if (!identity.ok) return fail(identity.error);
      if (!isFingerprint(fp) || typeof accept !== 'boolean') return fail(tr('Geçersiz istek'));
      const req = st.requests.incoming.find((r) => r.fp === fp);
      if (!req) return fail(tr('Bekleyen istek yok'));
      const peer = st.client.peers.find((p) => p.fp === fp);
      if (!peer) return fail(tr('Bu kişi çevrimiçi değil'));
      if (!canSend()) return fail(tr('Sohbete bağlı değilsin'));
      const ts = Date.now();
      const sig = sign(identity.privateJwk, frespMessage(identity.fp, fp, ts, accept));
      if (accept) {
        const next = st.friends.filter((f) => f.fp !== fp).concat([{ fp, name: req.name, pub: req.pub, since: ts }]);
        const err = saveFriends(next, st.blocked);
        if (err) return err;
      }
      const sent = sendFrame({ t: 'fresp', to: peer.name, ts, sig, ok: accept });
      if (!sent.ok) return sent;
      st.requests.incoming = st.requests.incoming.filter((r) => r.fp !== fp);
      emitState();
      return { ok: true };
    } catch {
      return fail(tr('Yanıt gönderilemedi'));
    }
  }

  async function friendRemove(fp) {
    try {
      if (!identity.ok) return fail(identity.error);
      if (!isFingerprint(fp)) return fail(tr('Geçersiz istek'));
      if (!friendFpIs(fp)) return fail(tr('Arkadaş değil'));
      const err = saveFriends(st.friends.filter((f) => f.fp !== fp), st.blocked);
      if (err) return err;
      return { ok: true };
    } catch {
      return fail(tr('Arkadaş silinemedi'));
    }
  }

  async function friendBlock(fp, on) {
    try {
      if (!identity.ok) return fail(identity.error);
      if (!isFingerprint(fp) || typeof on !== 'boolean') return fail(tr('Geçersiz istek'));
      if (fp === identity.fp) return fail(tr('Kendini engelleyemezsin'));
      let blockedNext;
      if (on) {
        if (st.blocked.some((b) => b.fp === fp)) {
          blockedNext = st.blocked;
        } else {
          if (st.blocked.length >= LIMITS.BLOCK_MAX) return fail(tr('Engel listesi dolu'));
          blockedNext = st.blocked.concat([{ fp, name: knownNameOf(fp) }]);
        }
      } else {
        blockedNext = st.blocked.filter((b) => b.fp !== fp);
      }
      const friendsNext = on ? st.friends.filter((f) => f.fp !== fp) : st.friends;
      const err = saveFriends(friendsNext, blockedNext);
      if (err) return err;
      if (on) {
        st.requests.incoming = st.requests.incoming.filter((r) => r.fp !== fp);
        st.requests.outgoing = st.requests.outgoing.filter((r) => r.fp !== fp);
      }
      // Sunucuya bildir (bagli degilsek kayit yerelde kalir; baglanirken yeniden bildirilir)
      if (canSend()) sendFrame({ t: 'block', fp, on });
      emitState();
      return { ok: true };
    } catch {
      return fail(tr('Engelleme uygulanamadı'));
    }
  }

  // ================= KIMLIK + SOHBET AC =================

  // Sohbeti tek adimda acar: sunucu (LAN secenegi) + host kendi sunucusuna katilir.
  // Tunel acma ayri adimdir (renderer onay penceresinden tunnelStart cagirir).
  // Katilim basarisizsa sunucu acik birakilmaz.
  async function openChat(args) {
    try {
      const a = args && typeof args === 'object' ? args : {};
      const nm = validateName(a.name);
      if (!nm.ok) return fail(nm.error);
      if (!identity.ok) return fail(identity.error);
      if (client) return fail(tr('Zaten bir sohbete bağlısın'));
      const s = await serverStart({ lan: a.lan === true });
      if (!s.ok) return s;
      const j = await join({ address: s.localUrl, password: serverPassword, name: nm.name });
      if (!j.ok) {
        await serverStop();
        return fail(j.error);
      }
      return { ok: true, port: s.port, localUrl: s.localUrl, lanUrls: s.lanUrls, name: j.name, users: j.users };
    } catch {
      await serverStop().catch(() => {});
      return fail(tr('Sohbet açılamadı'));
    }
  }

  async function state() {
    try {
      refreshTunnelIdle();
      return { ok: true, state: snapshot() };
    } catch {
      return fail(tr('Durum okunamadı'));
    }
  }

  // Kapanis: devam eden indirme, istemci, tunel ve sunucu sureci kapanir.
  async function shutdown() {
    try {
      if (installAbort) {
        const ac = installAbort;
        installAbort = null;
        try {
          ac.abort();
        } catch {
          /* zaten bitmis */
        }
      }
      await leave();
      await tunnelStop();
      await serverStop();
    } catch {
      /* kapanirken hata yutulur */
    }
    return { ok: true };
  }

  return {
    state,
    serverStart,
    serverStop,
    openChat,
    join,
    leave,
    sendMsg,
    sendPm,
    sendFile,
    getFile,
    nudge,
    mute,
    tunnelInfo,
    tunnelInstallInfo,
    tunnelInstall,
    tunnelSetPath,
    tunnelStart,
    tunnelStop,
    friendRequest,
    friendRespond,
    friendRemove,
    friendBlock,
    vitrinGet,
    radioPublish,
    shutdown,
    setNowPlaying,
    applyPresence,
  };
}

module.exports = { createChatManager, isTunnelBinaryName, isLanIPv4, extractTunnelUrl };
