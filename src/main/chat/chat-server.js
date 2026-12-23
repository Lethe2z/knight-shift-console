'use strict';
// Sohbet sunucusu (WebSocket, ws paketi). Dosya sistemi / child_process / net kullanmaz.
// Gecmis tutmaz, diske yazmaz; stop() ile her sey silinir. Sifre ve oturum anahtari loglanmaz.

const { tr } = require('../../shared/i18n');
const crypto = require('crypto');
const http = require('http');
const { WebSocketServer } = require('ws');
const {
  LIMITS,
  nameKey,
  validateName,
  cleanText,
  parseFrame,
  TokenBucket,
  safeEqual,
  clientKey,
  isFingerprint,
  isPublicKey,
  isSignature,
  isTimestamp,
  validatePstat,
} = require('./chat-protocol');
const { FILE_LIMITS, createFileStore } = require('./chat-files');
const { fingerprint, verify, authMessage } = require('./chat-identity');
const { validateSummary, summaryFits } = require('../../shared/showroom-utils');
const { validateRadio } = require('../../shared/radio-utils');

// Kapanis kodlari
const CLOSE = {
  AUTH_TIMEOUT: 4001,
  WRONG_PASSWORD: 4003,
  VIOLATION: 4008,
  NAME: 4009,
  FULL: 4013,
  BLOCKED: 4029,
};
const CLOSE_LOCKED = 1013; // "tekrar dene": genel kilit

function createChatServer(opts = {}) {
  const L = Object.assign({}, LIMITS, opts.limits || {});
  const now = typeof opts.now === 'function' ? opts.now : Date.now;
  const password = opts.password;
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error(tr('Sifre gerekli'));
  }
  const host = opts.host || '127.0.0.1';
  const port = Number.isInteger(opts.port) ? opts.port : 0;
  const maxClients = Math.min(
    L.MAX_CLIENTS_CAP,
    Math.max(1, Number.isInteger(opts.maxClients) ? opts.maxClients : L.MAX_CLIENTS_DEFAULT)
  );
  const onStats = typeof opts.onStats === 'function' ? opts.onStats : null;
  // Oda sahibi: yalniz bu parmak izine sahip (imzayla dogrulanmis) baglanti radyo yayinlayabilir.
  const ownerFp = isFingerprint(opts.ownerFp) ? opts.ownerFp : null;
  let radioCache = null; // { frame, at } son acik radyo komutu (gec katilana verilir)

  let wss = null;
  let running = false;
  let heartbeat = null;
  let lastStats = 0;

  const sockets = new Map(); // ws -> rec (dogrulanmamis ve dogrulanmis)
  const byName = new Map();  // nameKey -> rec (yalniz dogrulanmis)
  const byFp = new Map();    // fp -> rec (yalniz kimligi dogrulanmis baglantilar)
  const ipFails = new Map(); // ip -> [zaman damgalari]
  const ipBlocked = new Map(); // ip -> engel bitis zamani
  let globalFails = [];
  let lockedUntil = 0;

  const fileStore = createFileStore({
    now,
    findMember: (key) => authedRecs().find((rec) => safeEqual(key, rec.key)) || null,
    findByName: (name) => findTarget(name).target || null,
    announce: (file, members) => {
      for (const rec of members || authedRecs()) send(rec.ws, { t: 'file', ...file });
    },
  });
  let httpServer = null;

  function send(ws, obj) {
    if (ws.readyState === ws.OPEN) {
      try {
        ws.send(JSON.stringify(obj));
      } catch {
        /* baglanti kapanmis olabilir */
      }
    }
  }

  function sendErr(ws, code, text, retry) {
    const e = { t: 'err', code, text };
    if (Number.isFinite(retry) && retry > 0) e.retry = Math.ceil(retry);
    send(ws, e);
  }

  function closeWith(ws, code, reason) {
    const rec = sockets.get(ws);
    if (rec) rec.closing = true;
    try {
      ws.close(code, reason);
    } catch {
      /* zaten kapali */
    }
  }

  function authedRecs() {
    return [...byName.values()];
  }

  function broadcast(obj, exceptRec = null) {
    for (const rec of byName.values()) {
      if (rec === exceptRec) continue;
      send(rec.ws, obj);
    }
  }

  function notifyStats() {
    const n = byName.size;
    if (n !== lastStats) {
      lastStats = n;
      if (onStats) {
        try {
          onStats(n);
        } catch {
          /* disari kalan hata sunucuyu dusurmesin */
        }
      }
    }
  }

  // ---- auth basarisizlik kayitlari ----
  function recordAuthFailure(ip) {
    const t = now();
    const arr = (ipFails.get(ip) || []).filter((x) => t - x < L.IP_FAIL_WINDOW);
    arr.push(t);
    if (arr.length >= L.IP_FAIL_MAX) {
      ipBlocked.set(ip, t + L.IP_BLOCK);
      ipFails.delete(ip);
    } else {
      ipFails.set(ip, arr);
    }
    globalFails = globalFails.filter((x) => t - x < L.GLOBAL_FAIL_WINDOW);
    globalFails.push(t);
    if (globalFails.length >= L.GLOBAL_FAIL_MAX) {
      lockedUntil = t + L.GLOBAL_LOCK;
      globalFails = [];
    }
  }

  // Engel/kilit kontrolu. Donus: null (serbest) ya da {code, close, retry}
  function checkBlocked(ip) {
    const t = now();
    const bu = ipBlocked.get(ip);
    if (bu !== undefined) {
      if (t < bu) return { err: 'blocked', close: CLOSE.BLOCKED, retry: bu - t };
      ipBlocked.delete(ip);
    }
    if (t < lockedUntil) return { err: 'locked', close: CLOSE_LOCKED, retry: lockedUntil - t };
    return null;
  }

  // ---- ihlal sayaci: key/format ----
  function violation(ws, rec, code, text) {
    sendErr(ws, code, text);
    rec.violations += 1;
    if (rec.violations >= L.VIOLATION_MAX) {
      closeWith(ws, CLOSE.VIOLATION, 'violation');
    }
  }

  function handleAuth(ws, rec, msg) {
    const blocked = checkBlocked(rec.ip);
    if (blocked) {
      sendErr(ws, blocked.err, blocked.err === 'blocked' ? tr('Gecici engel') : tr('Sunucu gecici kilitli'), blocked.retry);
      closeWith(ws, blocked.close, blocked.err);
      return;
    }
    const nm = validateName(msg.name);
    if (!nm.ok) {
      sendErr(ws, 'name', nm.error);
      closeWith(ws, CLOSE.NAME, 'name');
      return;
    }
    // Kimlik (opsiyonel): pub varsa imza zorunlu; imza nonce + ad uzerinden dogrulanir.
    // Yanlis/eksik imza sifre hatasi gibi sayilir (taklit eden de ayni yolu gorur).
    let pub = null;
    let fp = null;
    if (msg.pub !== undefined && msg.pub !== null) {
      if (!isPublicKey(msg.pub) || !isSignature(msg.sig) || !verify(msg.pub, authMessage(rec.nonce, nm.name), msg.sig)) {
        return authFail(ws, rec, tr('Kimlik dogrulanamadi'));
      }
      pub = msg.pub;
      fp = fingerprint(pub);
    }
    if (typeof msg.password !== 'string' || !safeEqual(msg.password, password)) {
      return authFail(ws, rec, tr('Sifre yanlis'));
    }
    const key = nameKey(nm.name);
    if (byName.has(key)) {
      sendErr(ws, 'name', tr('Bu ad kullanimda'));
      closeWith(ws, CLOSE.NAME, 'name');
      return;
    }
    if (fp !== null && byFp.has(fp)) {
      sendErr(ws, 'name', tr('Bu kimlik zaten bagli'));
      closeWith(ws, CLOSE.NAME, 'name');
      return;
    }
    if (byName.size >= maxClients) {
      sendErr(ws, 'full', tr('Sunucu dolu'));
      closeWith(ws, CLOSE.FULL, 'full');
      return;
    }

    rec.authed = true;
    rec.name = nm.name;
    rec.nameKey = key;
    rec.pub = pub;
    rec.fp = fp;
    rec.key = crypto.randomBytes(16).toString('base64url');
    clearTimeout(rec.authTimer);
    rec.authTimer = null;
    byName.set(key, rec);
    if (fp !== null) byFp.set(fp, rec);

    send(ws, {
      t: 'welcome',
      key: rec.key,
      name: rec.name,
      fp: rec.fp,
      users: authedRecs().map((r) => r.name),
      peers: authedRecs().map((r) => ({ name: r.name, fp: r.fp })),
      owner: ownerFp,
      limits: { text: L.MAX_TEXT, file: FILE_LIMITS.FILE },
    });
    if (radioCache && now() - radioCache.at <= L.RADIO_MAX_AGE) {
      send(ws, Object.assign({}, radioCache.frame, { age: Math.max(0, now() - radioCache.at) }));
    }
    broadcast({ t: 'join', name: rec.name, fp: rec.fp }, rec);
    notifyStats();
  }

  // Basarisiz giris: IP sayaci + kapanis 4003 (sifre ve imza hatalari ayni kanal).
  function authFail(ws, rec, text) {
    recordAuthFailure(rec.ip);
    sendErr(ws, 'auth', text);
    closeWith(ws, CLOSE.WRONG_PASSWORD, 'auth');
  }

  function findTarget(to) {
    const nm = validateName(to);
    if (!nm.ok) return { err: 'format', text: nm.error };
    const target = byName.get(nameKey(nm.name));
    if (!target) return { err: 'nouser', text: tr('Boyle biri bagli degil') };
    return { target };
  }

  // Gecerli text ya da null (hata gonderildi)
  function checkText(ws, raw) {
    const c = cleanText(raw);
    if (!c.ok) {
      if (c.error === 'long') sendErr(ws, 'size', `Mesaj en fazla ${L.MAX_TEXT} karakter`);
      else sendErr(ws, 'format', tr('Mesaj bos olamaz'));
      return null;
    }
    return c.text;
  }

  // Arkadaslik istegi: sunucu imzayi DOGRULAMAZ; yalniz iletir (dogrulama istemcide).
  // Hiz sinirlari gonderen tarafta uygulanir ve engel durumundan bagimsiz calisir
  // (boylece engel sessiz dusurmesi zamanlama/hata farkindan anlasilmaz).
  function handleFreq(ws, rec, msg) {
    if (!isTimestamp(msg.ts) || !isSignature(msg.sig)) {
      return violation(ws, rec, 'format', tr('Arkadaslik istegi alanlari gecersiz'));
    }
    if (!rec.fp) return sendErr(ws, 'format', tr('Arkadaslik icin kimlik dogrulamasi gerekli'));
    const found = findTarget(msg.to);
    if (found.err) return sendErr(ws, found.err, found.text);
    const target = found.target;
    if (target === rec) return sendErr(ws, 'format', tr('Kendine arkadaslik istegi gonderemezsin'));
    if (!target.fp) return sendErr(ws, 'format', tr('Bu kullanici kimlik dogrulamasi yapmamis'));
    const t = now();
    const wait = L.FREQ_COOLDOWN - (t - rec.lastFreq);
    if (wait > 0) return sendErr(ws, 'cooldown', tr('Biraz bekle'), wait);
    const sent = rec.freqSent.get(target.fp) || 0;
    if (sent >= L.FREQ_PER_TARGET) return sendErr(ws, 'rate', tr('Bu kisiye istek siniri doldu'));
    rec.lastFreq = t;
    rec.freqSent.set(target.fp, sent + 1);
    if (target.blockedFps.has(rec.fp)) return undefined;
    return send(target.ws, {
      t: 'freq',
      from: rec.name,
      fp: rec.fp,
      pub: rec.pub,
      ts: msg.ts,
      sig: msg.sig,
    });
  }

  function handleFresp(ws, rec, msg) {
    if (!isTimestamp(msg.ts) || !isSignature(msg.sig) || typeof msg.ok !== 'boolean') {
      return violation(ws, rec, 'format', tr('Arkadaslik cevabi alanlari gecersiz'));
    }
    if (!rec.fp) return sendErr(ws, 'format', tr('Arkadaslik icin kimlik dogrulamasi gerekli'));
    const found = findTarget(msg.to);
    if (found.err) return sendErr(ws, found.err, found.text);
    const target = found.target;
    if (target === rec) return sendErr(ws, 'format', tr('Kendine arkadaslik cevabi gonderemezsin'));
    if (!target.fp) return sendErr(ws, 'format', tr('Bu kullanici kimlik dogrulamasi yapmamis'));
    if (!rec.frespBucket.take()) {
      return sendErr(ws, 'rate', tr('Cok hizli yanitliyorsun'), rec.frespBucket.retryMs());
    }
    if (target.blockedFps.has(rec.fp)) return undefined;
    return send(target.ws, {
      t: 'fresp',
      from: rec.name,
      fp: rec.fp,
      pub: rec.pub,
      ts: msg.ts,
      sig: msg.sig,
      ok: msg.ok,
    });
  }

  // Vitrin istegi: yalniz iletilir (imzayi alici dogrular). Gonderen basina soguma suresi sunucuda.
  function handleVreq(ws, rec, msg) {
    if (!isTimestamp(msg.ts) || !isSignature(msg.sig)) {
      return violation(ws, rec, 'format', tr('Vitrin istegi alanlari gecersiz'));
    }
    if (!rec.fp) return sendErr(ws, 'format', tr('Vitrin icin kimlik dogrulamasi gerekli'));
    const found = findTarget(msg.to);
    if (found.err) return sendErr(ws, found.err, found.text);
    const target = found.target;
    if (target === rec) return sendErr(ws, 'format', tr('Kendi vitrinini istek ile alamazsin'));
    if (!target.fp) return sendErr(ws, 'format', tr('Bu kullanici kimlik dogrulamasi yapmamis'));
    const t = now();
    const wait = L.VREQ_COOLDOWN - (t - rec.lastVreq);
    if (wait > 0) return sendErr(ws, 'cooldown', tr('Biraz bekle'), wait);
    rec.lastVreq = t;
    if (target.blockedFps.has(rec.fp)) return undefined;
    return send(target.ws, { t: 'vreq', from: rec.name, fp: rec.fp, pub: rec.pub, ts: msg.ts, sig: msg.sig });
  }

  // Vitrin cevabi: ozet null (reddedildi) ya da dogrulanmis beyaz liste ozeti olmali; sunucu TEMIZ kopyayi iletir.
  function handleVres(ws, rec, msg) {
    if (!isTimestamp(msg.ts) || !isSignature(msg.sig)) {
      return violation(ws, rec, 'format', tr('Vitrin cevabi alanlari gecersiz'));
    }
    let clean = null;
    if (msg.v !== null) {
      const v = validateSummary(msg.v);
      if (!v.ok || !summaryFits(v.summary)) return violation(ws, rec, 'format', tr('Vitrin ozeti gecersiz'));
      clean = v.summary;
    } else if (msg.why !== 'private') {
      return violation(ws, rec, 'format', tr('Vitrin cevabi gecersiz'));
    }
    if (!rec.fp) return sendErr(ws, 'format', tr('Vitrin icin kimlik dogrulamasi gerekli'));
    const found = findTarget(msg.to);
    if (found.err) return sendErr(ws, found.err, found.text);
    const target = found.target;
    if (target === rec || !target.fp) return sendErr(ws, 'format', tr('Hedef gecersiz'));
    if (!rec.vresBucket.take()) return sendErr(ws, 'rate', tr('Cok hizli yanitliyorsun'), rec.vresBucket.retryMs());
    if (target.blockedFps.has(rec.fp)) return undefined;
    const frame = { t: 'vres', from: rec.name, fp: rec.fp, pub: rec.pub, ts: msg.ts, sig: msg.sig, v: clean };
    if (clean === null) frame.why = 'private';
    return send(target.ws, frame);
  }

  // Durum cercevesi (pstat): vres gibi yalniz hedefe iletilir; imza ve arkadaslik alicida denetlenir.
  // Hedef yok / kendine / engel / sessize alma / hiz siniri: sessizce atilir (gonderene hata donmez).
  // Bicim hatasi 'format' ile ve ihlal sayaci artirilarak bildirilir (eski istemci kapatilmaz: tek cerceve).
  function handlePstat(ws, rec, msg) {
    const v = validatePstat(msg);
    if (!v.ok) return violation(ws, rec, 'format', tr('Durum cercevesi gecersiz'));
    if (!rec.fp) return sendErr(ws, 'format', tr('Durum icin kimlik dogrulamasi gerekli'));
    const found = findTarget(v.to);
    if (found.err) return undefined;
    const target = found.target;
    if (target === rec || !target.fp) return undefined;
    if (!rec.pstatBucket.take()) return undefined;
    if (target.blockedFps.has(rec.fp) || target.mutes.has(rec.nameKey)) return undefined;
    const frame = { t: 'pstat', from: rec.name, fp: rec.fp, pub: rec.pub, ts: v.ts, sig: v.sig };
    if (v.sess) frame.sess = v.sess;
    if (v.np) frame.np = v.np;
    return send(target.ws, frame);
  }

  // Radyo: yalniz oda sahibi; komut dogrulanir, hiz sinirlanir, imza alicida dogrulanir. Son acik komut onbellegi tutulur.
  function handleRadio(ws, rec, msg) {
    if (ownerFp === null || rec.fp !== ownerFp) return violation(ws, rec, 'format', tr('Radyo yalniz oda sahibi icin'));
    if (!isTimestamp(msg.ts) || !isSignature(msg.sig)) {
      return violation(ws, rec, 'format', tr('Radyo komutu alanlari gecersiz'));
    }
    const v = validateRadio({ on: msg.on, vid: msg.vid, pos: msg.pos, playing: msg.playing, seq: msg.seq });
    if (!v.ok) return violation(ws, rec, 'format', tr('Radyo komutu gecersiz'));
    if (!rec.radioBucket.take()) return sendErr(ws, 'rate', tr('Radyo komutlari cok sik'), rec.radioBucket.retryMs());
    const frame = { t: 'radio', from: rec.name, fp: rec.fp, pub: rec.pub, ts: msg.ts, sig: msg.sig, ...v.radio };
    radioCache = v.radio.on ? { frame, at: now() } : null;
    return broadcast(frame, rec);
  }

  // Engelleme: engel kisi-bazli degil parmak izi bazlidir (kisi cevrimdisi olsa da gecerli).
  // Ad verilirse hedefin su anki parmak izi kullanilir; fp verilirse dogrudan o kullanilir.
  function handleBlock(ws, rec, msg) {
    if (typeof msg.on !== 'boolean') return violation(ws, rec, 'format', tr('Engelleme istegi gecersiz'));
    let fp;
    if (msg.fp !== undefined) {
      if (!isFingerprint(msg.fp)) return violation(ws, rec, 'format', tr('Engelleme istegi gecersiz'));
      fp = msg.fp;
    } else {
      const nm = validateName(msg.name);
      if (!nm.ok) return violation(ws, rec, 'format', tr('Engelleme istegi gecersiz'));
      const found = findTarget(nm.name);
      if (found.err) return sendErr(ws, found.err, found.text);
      if (!found.target.fp) return sendErr(ws, 'format', tr('Bu kullanicinin kimligi yok'));
      fp = found.target.fp;
    }
    if (fp === rec.fp) return sendErr(ws, 'format', tr('Kendini engelleyemezsin'));
    if (msg.on) {
      if (!rec.blockedFps.has(fp) && rec.blockedFps.size >= L.BLOCK_MAX) {
        return sendErr(ws, 'format', tr('Engel listesi dolu'));
      }
      rec.blockedFps.add(fp);
    } else {
      rec.blockedFps.delete(fp);
    }
    return undefined;
  }

  function handleAuthed(ws, rec, msg) {
    if (msg.t === 'auth') return violation(ws, rec, 'format', tr('Zaten dogrulandi'));
    if (typeof msg.k !== 'string' || !safeEqual(msg.k, rec.key)) {
      return violation(ws, rec, 'key', tr('Oturum anahtari gecersiz'));
    }

    switch (msg.t) {
      case 'ping':
        return send(ws, { t: 'pong' });

      case 'msg': {
        const text = checkText(ws, msg.text);
        if (text === null) return undefined;
        if (!rec.msgBucket.take()) {
          return sendErr(ws, 'rate', tr('Cok hizli yaziyorsun'), rec.msgBucket.retryMs());
        }
        return broadcast({ t: 'msg', from: rec.name, text, ts: now() });
      }

      case 'pm': {
        const found = findTarget(msg.to);
        if (found.err) return sendErr(ws, found.err, found.text);
        const text = checkText(ws, msg.text);
        if (text === null) return undefined;
        if (found.target === rec) return sendErr(ws, 'format', tr('Kendine ozel mesaj gonderemezsin'));
        if (!rec.msgBucket.take()) {
          return sendErr(ws, 'rate', tr('Cok hizli yaziyorsun'), rec.msgBucket.retryMs());
        }
        const frame = { t: 'pm', from: rec.name, to: found.target.name, text, ts: now() };
        send(found.target.ws, frame);
        return send(ws, frame);
      }

      case 'nudge': {
        const found = findTarget(msg.to);
        if (found.err) return sendErr(ws, found.err, found.text);
        if (found.target === rec) return sendErr(ws, 'format', tr('Kendini titretemezsin'));
        const t = now();
        const wait = L.NUDGE_COOLDOWN - (t - rec.lastNudge);
        if (wait > 0) return sendErr(ws, 'cooldown', tr('Biraz bekle'), wait);
        rec.lastNudge = t;
        // Hedef bu gondereni sessize aldiysa sessizce dusur
        if (!found.target.mutes.has(rec.nameKey)) {
          send(found.target.ws, { t: 'nudge', from: rec.name });
        }
        return undefined;
      }

      case 'mute': {
        const nm = validateName(msg.name);
        if (!nm.ok || typeof msg.on !== 'boolean') {
          return violation(ws, rec, 'format', tr('Sessize alma istegi gecersiz'));
        }
        const k = nameKey(nm.name);
        if (msg.on) {
          if (!rec.mutes.has(k) && rec.mutes.size >= L.MUTE_MAX) {
            return sendErr(ws, 'format', tr('Sessize alma listesi dolu'));
          }
          rec.mutes.add(k);
        } else {
          rec.mutes.delete(k);
        }
        return undefined;
      }

      case 'freq':
        return handleFreq(ws, rec, msg);

      case 'fresp':
        return handleFresp(ws, rec, msg);

      case 'block':
        return handleBlock(ws, rec, msg);

      case 'vreq':
        return handleVreq(ws, rec, msg);

      case 'vres':
        return handleVres(ws, rec, msg);

      case 'radio':
        return handleRadio(ws, rec, msg);

      case 'pstat':
        return handlePstat(ws, rec, msg);

      case 'hello':
        // hello yalniz sunucudan istemciye gider
        return violation(ws, rec, 'format', tr('Bu cerceve istemciden kabul edilmez'));

      default:
        return violation(ws, rec, 'format', tr('Bilinmeyen istek'));
    }
  }

  function onMessage(ws, rec, data, isBinary) {
    if (rec.closing) return;
    if (isBinary) {
      return violation(ws, rec, 'format', tr('Ikili cerceve desteklenmiyor'));
    }
    if (!rec.frameBucket.take()) {
      return closeWith(ws, CLOSE.VIOLATION, 'flood');
    }
    const p = parseFrame(data, L.MAX_FRAME);
    if (!p.ok) {
      return violation(ws, rec, p.code, p.error);
    }
    if (!rec.authed) {
      if (p.msg.t !== 'auth') {
        sendErr(ws, 'auth', tr('Once dogrulama gerekli'));
        return closeWith(ws, CLOSE.VIOLATION, 'auth first');
      }
      return handleAuth(ws, rec, p.msg);
    }
    return handleAuthed(ws, rec, p.msg);
  }

  function onConnection(ws, req) {
    // Doğrulanmamış bağlantı seli: toplam soket sayısı (doğrulanmış + bekleyen) sınırlıdır.
    if (sockets.size >= maxClients + (L.PENDING_MAX || 8)) {
      try {
        ws.close(CLOSE.FULL, 'full');
      } catch {
        /* zaten kapali */
      }
      return;
    }
    const rec = {
      ws,
      ip: clientKey(req.socket && req.socket.remoteAddress, req.headers),
      authed: false,
      closing: false,
      name: null,
      nameKey: null,
      key: null,
      pub: null,          // dogrulanmis ortak anahtar (yoksa misafir)
      fp: null,           // dogrulanmis parmak izi (yoksa misafir)
      nonce: crypto.randomBytes(24).toString('base64url'), // auth imzasi icin tek seferlik
      alive: true,
      violations: 0,
      msgBucket: new TokenBucket(L.MSG_BURST, L.MSG_PER_SEC, now),
      frameBucket: new TokenBucket(L.FRAME_BURST, L.FRAME_PER_SEC, now),
      frespBucket: new TokenBucket(L.FRESP_BURST, L.FRESP_PER_SEC, now),
      mutes: new Set(),
      blockedFps: new Set(), // bu baglantinin engelledigi parmak izleri
      freqSent: new Map(),   // hedef parmak izi -> bu baglantidan gonderilen istek sayisi
      lastFreq: -Infinity,
      lastNudge: -Infinity,
      lastVreq: -Infinity,
      vresBucket: new TokenBucket(L.VRES_BURST, L.VRES_PER_SEC, now),
      radioBucket: new TokenBucket(L.RADIO_BURST, L.RADIO_PER_SEC, now),
      pstatBucket: new TokenBucket(L.PSTAT_BURST, L.PSTAT_PER_SEC, now),
      authTimer: null,
    };
    sockets.set(ws, rec);

    ws.on('error', () => {
      /* ws kendi hatalarini (ornegin maxPayload) kapatarak yonetir */
    });
    ws.on('pong', () => {
      rec.alive = true;
    });
    ws.on('message', (data, isBinary) => onMessage(ws, rec, data, isBinary));
    ws.on('close', () => {
      clearTimeout(rec.authTimer);
      rec.authTimer = null;
      sockets.delete(ws);
      if (rec.authed && byName.get(rec.nameKey) === rec) {
        byName.delete(rec.nameKey);
        if (rec.fp !== null && byFp.get(rec.fp) === rec) byFp.delete(rec.fp);
        if (ownerFp !== null && rec.fp === ownerFp) radioCache = null;
        broadcast({ t: 'leave', name: rec.name });
        notifyStats();
      }
    });

    // Sunucu nonce'u: istemci auth imzasinda bunu kullanir (tekrar saldirisina karsi).
    send(ws, { t: 'hello', nonce: rec.nonce });

    rec.authTimer = setTimeout(() => {
      rec.authTimer = null;
      if (!rec.authed) {
        sendErr(ws, 'auth', tr('Dogrulama zaman asimi'));
        closeWith(ws, CLOSE.AUTH_TIMEOUT, 'auth timeout');
      }
    }, L.AUTH_TIMEOUT);
  }

  function start() {
    if (wss) return startPromise;
    if (stoppedOnce) return Promise.reject(new Error(tr('Sunucu durduruldu')));
    startPromise = new Promise((resolve, reject) => {
      httpServer = http.createServer(fileStore.handle);
      const s = new WebSocketServer({
        server: httpServer,
        maxPayload: L.MAX_FRAME,
        perMessageDeflate: false,
        verifyClient: (info, done) => {
          if (info.req.headers.origin !== undefined) return done(false, 403, 'Forbidden');
          return done(true);
        },
      });
      wss = s;
      s.on('error', () => {
        /* dinleme hatasi reject ile bildirildi; sonraki hatalar yutulur */
      });
      s.once('error', reject);
      s.once('listening', () => {
        running = true;
        const addr = s.address();
        heartbeat = setInterval(runHeartbeat, L.HEARTBEAT_MS);
        if (heartbeat.unref) heartbeat.unref();
        resolve({ port: addr.port });
      });
      s.on('connection', onConnection);
      httpServer.listen(port, host);
    });
    return startPromise;
  }

  function runHeartbeat() {
    for (const [ws, rec] of sockets) {
      if (!rec.alive) {
        ws.terminate();
        continue;
      }
      rec.alive = false;
      try {
        ws.ping();
      } catch {
        /* kapanmis */
      }
    }
  }

  let startPromise = null;
  let stoppedOnce = false;

  async function stop() {
    if (stoppedOnce) return;
    stoppedOnce = true;
    running = false;
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    const server = wss;
    wss = null;
    for (const [ws, rec] of sockets) {
      clearTimeout(rec.authTimer);
      try {
        ws.terminate();
      } catch {
        /* zaten kapali */
      }
    }
    sockets.clear();
    byName.clear();
    byFp.clear();
    radioCache = null;
    ipFails.clear();
    ipBlocked.clear();
    globalFails = [];
    lockedUntil = 0;
    notifyStats();
    fileStore.clear();
    if (server) {
      await new Promise((resolve) => server.close(() => resolve()));
      await new Promise((resolve) => { httpServer.close(() => resolve()); httpServer.closeAllConnections(); });
    }
  }

  function info() {
    const addr = wss && running ? wss.address() : null;
    return {
      running,
      port: addr && typeof addr === 'object' ? addr.port : null,
      clients: byName.size,
    };
  }

  return { start, stop, info };
}

module.exports = { createChatServer, CLOSE };
