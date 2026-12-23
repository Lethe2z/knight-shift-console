'use strict';
// Panel verisi (Kurallar / Notlar / Hatırlatıcılar / bekleyen mesajlar) için saf mantık.
// Dosya sistemi yok, rastgelelik yok, Date.now yok: zaman her fonksiyonda parametre olarak gelir.
// Node'da module.exports, tarayıcıda window.DCPanel.
(function (g) {
  const VERSION = 1;
  const LIMITS = Object.freeze({ rules: 4000, notes: 8000, reminders: 50, reminderText: 300, pendingNext: 5 });
  const SLOTS = Object.freeze(['left', 'right']);
  const RULE_MODES = Object.freeze(['always', 'first', 'brain']);
  const DELIVER = Object.freeze(['show', 'next', 'now']);
  const KINDS = Object.freeze(['once', 'every', 'daily']);
  const BRAIN_MODES = Object.freeze(['ekonomik', 'normal', 'manuel']);
  const MINUTE = 60000;
  const DAY = 86400000;
  const MISSED_MS = MINUTE; // vade bundan fazla geçtiyse 'kaçırıldı' sayılır (60 sn).
  const JOURNAL_LINE_MAX = 200;
  const KURALLAR_MAX = 1500;
  // brain-utils.js ile AYNI işaretler (testte ruleBlock üretimiyle doğrulanır). beyin-utils'e bağlanmaz.
  const BEYIN_MARKERS = Object.freeze({
    begin: '<!-- dc-beyin:basla v1 -->',
    end: '<!-- dc-beyin:bitti -->',
  });
  const RULES_OPEN = tr('[Panel kuralları – uygulama ekledi]');
  const RULES_CLOSE = '[/Kurallar]';
  const PENDING_TAG = tr('[Hatırlatıcı] ');
  const WHEN_HELP = tr('Zaman anlaşılamadı. Örnek: 30dk, 2sa, 1g, 14:30, yarın 09:00, her 90dk, her gün 09:00.');

  function isObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function num(v, d) {
    return typeof v === 'number' && Number.isFinite(v) ? v : d;
  }

  function clampStr(v, max) {
    return typeof v === 'string' ? v.slice(0, max) : '';
  }

  function count(s, sub) {
    return s.split(sub).length - 1;
  }

  function detectEol(text) {
    return text.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
  }

  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }

  // 'HH:MM' (1-2 haneli saat kabul) -> {h, m, text:'HH:MM'} ya da null.
  function parseHHMM(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s === null || s === undefined ? '' : s).trim());
    if (!m) return null;
    const h = +m[1];
    const mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return { h, m: mi, text: pad(h) + ':' + pad(mi) };
  }

  // Yerel saatte, verilen 'now' gününe göre (addDays kadar kaydırılmış) saat anı.
  function clockAt(now, h, mi, addDays) {
    const d = new Date(now);
    d.setHours(h, mi, 0, 0);
    if (addDays) d.setDate(d.getDate() + addDays);
    return d.getTime();
  }

  function defaultSlot() {
    return {
      rules: { text: '', enabled: false, mode: 'always', auto: true, ask: false },
      notes: { text: '' },
      reminders: [],
      pendingNext: [],
      brain: { connected: false, mode: 'ekonomik' },
      brainMark: false,
    };
  }

  function defaultData() {
    return { v: VERSION, slots: { left: defaultSlot(), right: defaultSlot() } };
  }

  function sanitizeReminder(r) {
    if (!isObj(r)) return null;
    if (typeof r.id !== 'string' || !/^r_[A-Za-z0-9]{1,40}$/.test(r.id)) return null;
    const text = typeof r.text === 'string' ? r.text.trim().slice(0, LIMITS.reminderText) : '';
    if (!text) return null;
    const kind = KINDS.indexOf(r.kind) >= 0 ? r.kind : 'once';
    const deliver = DELIVER.indexOf(r.deliver) >= 0 ? r.deliver : 'show';
    let everyMin = 0;
    let time = '09:00';
    if (kind === 'every') {
      everyMin = Math.min(10080, Math.max(1, Math.floor(num(r.everyMin, 60))));
    }
    if (kind === 'daily') {
      const t = parseHHMM(r.time);
      if (t) time = t.text;
    }
    return {
      id: r.id,
      text,
      kind,
      at: Math.max(0, num(r.at, 0)),
      everyMin,
      time,
      deliver,
      enabled: r.enabled !== false,
      created: Math.max(0, num(r.created, 0)),
      lastFired: Math.max(0, num(r.lastFired, 0)),
      missedCount: Math.max(0, Math.floor(num(r.missedCount, 0))),
    };
  }

  function sanitizeSlot(raw) {
    const s = isObj(raw) ? raw : {};
    const rules = isObj(s.rules) ? s.rules : {};
    const notes = isObj(s.notes) ? s.notes : {};
    const brain = isObj(s.brain) ? s.brain : {};
    const reminders = Array.isArray(s.reminders) ? s.reminders : [];
    const pending = Array.isArray(s.pendingNext) ? s.pendingNext : [];

    const ids = new Set();
    const outR = [];
    for (const r of reminders) {
      if (outR.length >= LIMITS.reminders) break;
      const c = sanitizeReminder(r);
      if (!c || ids.has(c.id)) continue;
      ids.add(c.id);
      outR.push(c);
    }

    const outP = [];
    for (const p of pending) {
      if (outP.length >= LIMITS.pendingNext) break;
      if (typeof p !== 'string') continue;
      const t = p.trim().slice(0, LIMITS.reminderText);
      if (t) outP.push(t);
    }

    return {
      rules: {
        text: clampStr(rules.text, LIMITS.rules),
        enabled: rules.enabled === true,
        mode: RULE_MODES.indexOf(rules.mode) >= 0 ? rules.mode : 'always',
        // Gönderim kipi: eski kayıtlarda alan yoksa 'otomatik gönder' sayılır (geriye uyumlu).
        auto: rules.auto !== false,
        ask: rules.ask === true,
      },
      notes: { text: clampStr(notes.text, LIMITS.notes) },
      reminders: outR,
      pendingNext: outP,
      brain: {
        connected: brain.connected === true,
        mode: BRAIN_MODES.indexOf(brain.mode) >= 0 ? brain.mode : 'ekonomik',
      },
      brainMark: s.brainMark === true,
    };
  }

  // Bozuk ya da bilinmeyen girdiyi güvenli şekle çevirir. Bilinmeyen alanlar atılır; girdi değişmez.
  function sanitize(raw) {
    const r = isObj(raw) ? raw : {};
    const slots = isObj(r.slots) ? r.slots : {};
    return { v: VERSION, slots: { left: sanitizeSlot(slots.left), right: sanitizeSlot(slots.right) } };
  }

  const TEMPLATES = Object.freeze({
    rules: Object.freeze([
      Object.freeze({
        id: 'kodlama',
        name: tr('Kodlama kuralları'),
        text: [
          tr('## Kodlama kuralları'),
          tr('- Küçük ve odaklı değişiklik yap; ilgisiz kodu yeniden düzenleme.'),
          tr('- Değişiklikten sonra testleri çalıştır ve sonucu yaz.'),
          tr('- Var olan stile, adlandırmaya ve klasör yapısına uy.'),
          tr('- Yeni bağımlılık eklemeden önce sor.'),
          tr('- Hataları sessizce yutma; açıkça bildir.'),
        ].join('\n'),
      }),
      Object.freeze({
        id: 'dil',
        name: tr('Yanıt dili ve biçimi'),
        text: [
          tr('## Yanıt dili ve biçimi'),
          tr('- Türkçe yaz; kısa ve net ol.'),
          tr('- Önce sonucu söyle, sonra gerekçeyi.'),
          tr('- Uzun kod bloklarını yalnız gerektiğinde ver.'),
          tr('- Belirsizlik varsa tahmin etme, kısaca sor.'),
          tr('- Dosya yollarını tam yaz.'),
        ].join('\n'),
      }),
      Object.freeze({
        id: 'dokunma',
        name: tr('Dokunulmayacak dosyalar'),
        text: [
          '## Dokunulmayacak dosyalar',
          tr('- .env ve benzeri gizli yapılandırma dosyalarını okuma, değiştirme.'),
          tr('- Anahtar, sertifika ve kimlik dosyalarına dokunma.'),
          tr('- Kilit dosyalarını (package-lock.json, yarn.lock) elle düzenleme.'),
          tr('- node_modules ve derleme çıktılarını değiştirme.'),
          tr('- Paylaşılan dosyalara yalnız açıkça istenirse yaz.'),
        ].join('\n'),
      }),
      Object.freeze({
        id: 'onay',
        name: tr('Onay iste'),
        text: [
          '## Onay iste',
          tr('- Dosya silmeden ya da üzerine yazmadan önce sor.'),
          tr('- git push, commit veya yayın yapmadan önce sor.'),
          tr('- Veritabanı ya da sistem ayarlarını değiştirmeden önce sor.'),
          tr('- Dış servislere veri göndermeden önce sor.'),
          tr('- Geri alınamayan her işlem için onay al.'),
        ].join('\n'),
      }),
    ]),
    notes: Object.freeze([
      Object.freeze({ id: 'hedef', name: tr('Bugünkü hedef'), text: tr('## Bugünkü hedef\n- Hedef:\n- Kabul ölçütü:\n- Kapsam dışı:') }),
      Object.freeze({ id: 'kararlar', name: tr('Kararlar'), text: tr('## Kararlar\n- Tarih – karar – neden:\n') }),
      Object.freeze({ id: 'sorular', name: tr('Açık sorular'), text: tr('## Açık sorular\n- Soru:\n- Kime sorulacak:') }),
      Object.freeze({ id: 'baglanti', name: tr('Bağlantılar'), text: tr('## Bağlantılar\n- İlgili dosya:\n- İlgili PR/issue:\n- Doküman:') }),
      Object.freeze({ id: 'gunluk', name: tr('Oturum günlüğü'), text: tr('## Oturum günlüğü\n- Ne yapıldı:\n- Nerede kaldı:\n- Sıradaki adım:') }),
    ]),
    reminders: Object.freeze([
      Object.freeze({ id: 'su', name: tr('5 saatte bir su ver'), text: tr('Su iç ve kısa bir mola ver.'), kind: 'every', everyMin: 300, time: '', offsetMin: 0, deliver: 'show' }),
      Object.freeze({ id: 'oturum', name: tr('Oturum sonu notu yaz'), text: tr('Oturum sonu notunu yaz: ne yapıldı, sıradaki adım.'), kind: 'once', everyMin: 0, time: '', offsetMin: 60, deliver: 'show' }),
      Object.freeze({ id: 'commit', name: tr('Commit hatırlat'), text: tr('Değişiklikleri commit etmeyi düşün.'), kind: 'every', everyMin: 45, time: '', offsetMin: 0, deliver: 'show' }),
      Object.freeze({ id: 'ara', name: tr('Ara ver ve gerin'), text: tr('Ara ver, ekrandan uzaklaş, gerin.'), kind: 'every', everyMin: 90, time: '', offsetMin: 0, deliver: 'show' }),
      Object.freeze({ id: 'sabah', name: tr('Sabah planı'), text: tr('Günün planını gözden geçir.'), kind: 'daily', everyMin: 0, time: '09:00', offsetMin: 0, deliver: 'show' }),
    ]),
  });

  // Türkçe için kaba tahmin: ~3,2 karakter = 1 token.
  function estimateTokens(text) {
    const s = typeof text === 'string' ? text : '';
    return s ? Math.ceil(s.length / 3.2) : 0;
  }

  function effMode(rules) {
    return RULE_MODES.indexOf(rules.mode) >= 0 ? rules.mode : 'always';
  }

  // Kural gönderim kararı (saf). override: 'add' | 'skip' | undefined (renderer'ın "sor" yanıtı, tek seferlik).
  //  - ask açık: soru önceliklidir. Yanıt yoksa (ör. üst çubuktan "her ikisine gönder") kural EKLENMEZ.
  //  - ask kapalı, auto kapalı: kural yalnızca kayıtlı kalır, mesaja eklenmez.
  //  - ask kapalı, auto açık: mevcut davranış (always / first / brain).
  function ruleSendMode(rules) {
    const r = isObj(rules) ? rules : {};
    if (r.ask === true) return 'ask';
    return r.auto === false ? 'off' : 'auto';
  }
  function wrapRules(text) {
    return RULES_OPEN + '\n' + text + '\n' + RULES_CLOSE + '\n\n';
  }

  function describeRulesCost(rulesObj, opts) {
    const r = isObj(rulesObj) ? rulesObj : {};
    const beyinActive = !!(opts && opts.beyinActive);
    const text = typeof r.text === 'string' ? r.text.trim() : '';
    if (r.enabled !== true || !text) {
      return { tokens: 0, perMessage: false, note: tr('Kurallar kapalı; ek token yok.') };
    }
    const mode = effMode(r);
    const sm = ruleSendMode(r);
    if (sm === 'off') return { tokens: 0, perMessage: false, note: tr('Otomatik gönder kapalı: kural yalnızca kayıtlı kalır, mesaja eklenmez.') };
    if (sm === 'ask') return { tokens: estimateTokens(wrapRules(text)), perMessage: false, note: tr('Her mesajda sorulur; eklenirse yaklaşık ') + estimateTokens(wrapRules(text)) + tr(' token.') };
    if (mode === 'brain') {
      return {
        tokens: 0,
        perMessage: false,
        note: beyinActive
          ? tr('İkinci beyin özetinin parçası; ek token yok.')
          : tr('Bu mod için önce ikinci beyni bu panele bağlayın.'),
      };
    }
    const tokens = estimateTokens(wrapRules(text));
    if (mode === 'first') {
      return { tokens, perMessage: false, note: tr('Yaklaşık ') + tokens + tr(' token, yalnız oturum başında.') };
    }
    return { tokens, perMessage: true, note: tr('Yaklaşık ') + tokens + tr(' token, her mesajda.') };
  }

  // Gönderilecek metni kurar: [kurallar] + [bekleyen hatırlatıcılar] + kullanıcının mesajı (aynen).
  function composePrompt(message, slotData, opts) {
    const o = opts || {};
    const msg = message === null || message === undefined ? '' : String(message);
    const slot = isObj(slotData) ? slotData : defaultSlot();
    const rules = isObj(slot.rules) ? slot.rules : {};
    const text = typeof rules.text === 'string' ? rules.text.trim() : '';
    const mode = effMode(rules);
    const send = ruleSendMode(rules);
    const ov = o.override === 'add' || o.override === 'skip' ? o.override : '';
    // 'add': kullanıcı bu mesaja eklenmesini istedi (mod ne olursa olsun, brain hariç). 'skip': eklenmez.
    const want = ov === 'add' ? true : ov === 'skip' ? false : send === 'auto' && (mode === 'always' || o.isFirst === true);

    let prefix = '';
    let usedRules = false;
    // brain modunda kural zaten ikinci beyin özetinin parçasıdır: burada eklenmez.
    // Mesaj kuralı zaten taşıyorsa (çift ekleme) tekrar eklenmez.
    if (
      rules.enabled === true &&
      text &&
      mode !== 'brain' &&
      want &&
      msg.indexOf(RULES_OPEN) < 0
    ) {
      prefix = wrapRules(text);
      usedRules = true;
    }

    const pend = (Array.isArray(slot.pendingNext) ? slot.pendingNext : [])
      .filter((p) => typeof p === 'string' && p.trim() !== '')
      .slice(0, LIMITS.pendingNext);
    const block = pend.length ? pend.map((p) => PENDING_TAG + p.trim() + '\n').join('') + '\n' : '';

    return { text: prefix + block + msg, usedRules, usedPending: pend.length };
  }

  // Bekleyen hatırlatıcılar gönderildikten sonra temizlenmiş yeni slot.
  function clearPending(slotData) {
    const s = isObj(slotData) ? slotData : defaultSlot();
    return Object.assign({}, s, { pendingNext: [] });
  }

  function luhn(digits) {
    let sum = 0;
    let alt = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let n = digits.charCodeAt(i) - 48;
      if (alt) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      alt = !alt;
    }
    return sum % 10 === 0;
  }

  const SECRET_KEYWORD = /(?:password|passwd|sifre|şifre|parola|token|api[ _-]?key|anahtar|secret)\s*[:=]\s*(\S{6,})/i;

  // Sır gibi görünen metni yakalar. Normal cümleler ve kısa ifadeler geçer.
  function secretCheck(text) {
    const s = text === null || text === undefined ? '' : String(text);
    if (!s) return { ok: true };
    if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(s)) return { ok: false, reason: tr('Özel anahtar bloğu görünüyor.') };
    if (/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/.test(s)) return { ok: false, reason: tr('JWT görünüyor.') };
    if (/\bsk-[A-Za-z0-9_-]{20,}/.test(s)) return { ok: false, reason: tr('API anahtarı (sk-…) görünüyor.') };
    if (/\bghp_[A-Za-z0-9]{36,}/.test(s)) return { ok: false, reason: tr('GitHub token (ghp_…) görünüyor.') };
    if (/\bAKIA[0-9A-Z]{16}\b/.test(s)) return { ok: false, reason: tr('AWS erişim anahtarı görünüyor.') };
    if (/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i.test(s)) return { ok: false, reason: tr('Bearer token görünüyor.') };
    const kw = SECRET_KEYWORD.exec(s);
    if (kw) {
      const v = kw[1];
      // Yalnız düz kelime ("şifre: merhaba") değil; rakam, simge ya da uzunluk taşıyan değer sır sayılır.
      if (/\d/.test(v) || /[^A-Za-zçğıöşüÇĞİÖŞÜ]/.test(v) || v.length >= 12) {
        return { ok: false, reason: tr('Parola ya da anahtar benzeri bir değer görünüyor.') };
      }
    }
    if (/\b[A-Fa-f0-9]{32,}\b/.test(s)) return { ok: false, reason: tr('Uzun onaltılık dizi (olası anahtar) görünüyor.') };
    const b64 = s.match(/\b[A-Za-z0-9+/]{32,}={0,2}/g) || [];
    for (const c of b64) {
      if (/\d/.test(c) && /[A-Za-z]/.test(c)) return { ok: false, reason: tr('Uzun rastgele dizi (olası anahtar) görünüyor.') };
    }
    const cards = s.match(/(?:\d[ -]?){12,18}\d/g) || [];
    for (const c of cards) {
      const d = c.replace(/\D/g, '');
      if (d.length >= 13 && d.length <= 19 && luhn(d)) return { ok: false, reason: tr('Kart numarası gibi görünüyor.') };
    }
    return { ok: true };
  }

  const COMMANDS = Object.freeze([
    Object.freeze({ cmd: 'not', usage: tr('/not <metin>'), desc: tr('Notu ikinci beyne (Journal) yazar.') }),
    Object.freeze({ cmd: 'kural', usage: tr('/kural <metin>'), desc: tr('Kuralı ikinci beyne (Kurallar) yazar.') }),
    Object.freeze({ cmd: 'hatirla', usage: tr('/hatirla <zaman> <metin>'), desc: tr('Hatırlatıcı kurar. Zaman: 30dk, 2sa, 1g, 14:30, yarın 09:00.') }),
    Object.freeze({ cmd: 'ara', usage: tr('/ara <kelime>'), desc: tr('Beyin notlarında arar.') }),
    Object.freeze({ cmd: 'unut', usage: tr('/unut <numara>'), desc: tr('Hatırlatıcıyı (numara listedeki sıra) siler.') }),
    Object.freeze({ cmd: 'yardim', usage: '/yardim', desc: tr('Komut listesini gösterir.') }),
  ]);

  // Türkçe karakterleri ASCII karşılığına indirir: /hatırla ile /hatirla aynı komut.
  function cmdKey(w) {
    return w
      .toLocaleLowerCase('tr')
      .replace(/ı/g, 'i')
      .replace(/ü/g, 'u')
      .replace(/ö/g, 'o')
      .replace(/ş/g, 's')
      .replace(/ç/g, 'c')
      .replace(/ğ/g, 'g');
  }

  // İngilizce arayüzdeki komut adları.
  const COMMAND_ALIASES = Object.freeze({ note: 'not', rule: 'kural', remind: 'hatirla', find: 'ara', forget: 'unut', help: 'yardim' });

  // '/komut arg...' -> {cmd, args, forward, raw}. Komut değilse null.
  function parseCommand(text) {
    if (typeof text !== 'string') return null;
    let s = text.trim();
    if (!s || /[\r\n]/.test(s)) return null;
    if (s.charAt(0) !== '/') return null;
    let forward = false;
    const fm = /^(.*?)\s+\+$/.exec(s);
    if (fm) {
      forward = true;
      s = fm[1];
    }
    const m = /^\/([^\s/]+)(?:\s+([\s\S]*))?$/.exec(s);
    if (!m) return null;
    const word = m[1];
    if (!/^[a-zçğıöşü]+$/i.test(word)) return null;
    const typed = cmdKey(word);
    const key = Object.hasOwn(COMMAND_ALIASES, typed) ? COMMAND_ALIASES[typed] : typed;
    const known = COMMANDS.some((c) => c.cmd === key);
    let cmd;
    if (known) {
      cmd = key;
    } else if (key.length >= 3 && key.length <= 12 && s.indexOf('/', 1) < 0) {
      // Bilinmeyen ama komut biçimli; yol ya da URL gibi görünenler (içinde '/') komut sayılmaz.
      cmd = 'bilinmeyen';
    } else {
      return null;
    }
    return { cmd, args: (m[2] || '').trim(), forward, raw: text };
  }

  // Zaman ifadesi -> {ok, at, kind, time?, everyMin?} ya da {ok:false, reason}.
  function parseWhen(str, now) {
    const fail = (reason) => ({ ok: false, reason: reason || WHEN_HELP });
    if (typeof str !== 'string' || !Number.isFinite(now)) return fail(tr('Zaman bilgisi geçersiz.'));
    const s = str
      .trim()
      .toLocaleLowerCase('tr')
      .replace(/ü/g, 'u')
      .replace(/ı/g, 'i')
      .replace(/\s+/g, ' ')
      .replace(/^(every day|daily) /, 'her gun ')
      .replace(/^every /, 'her ')
      .replace(/^tomorrow /, 'yarin ');
    if (!s) return fail();
    const unitMs = (u) => (/^(dk|dakika|m)/.test(u) ? MINUTE : /^(sa|h)/.test(u) ? 60 * MINUTE : DAY);
    const UNIT = '(dk|dakika|m|min|minutes?|sa|saat|h|hours?|g|gun|d|days?)';
    let m = new RegExp('^(\\d{1,6}) ?' + UNIT + '$').exec(s);
    if (m) {
      const n = +m[1];
      const ms = n * unitMs(m[2]);
      if (n < 1 || ms > 365 * DAY) return fail(tr('Süre 1 dakika ile 365 gün arasında olmalı.'));
      return { ok: true, at: now + ms, kind: 'once' };
    }
    m = new RegExp('^her (\\d{1,6}) ?' + UNIT + '$').exec(s);
    if (m) {
      const everyMin = Math.round((+m[1] * unitMs(m[2])) / MINUTE);
      if (everyMin < 1 || everyMin > 10080) return fail(tr('Tekrar aralığı 1 dakika ile 7 gün arasında olmalı.'));
      return { ok: true, at: now + everyMin * MINUTE, kind: 'every', everyMin };
    }
    m = /^her gun (.+)$/.exec(s);
    if (m) {
      const t = parseHHMM(m[1]);
      if (!t) return fail();
      let at = clockAt(now, t.h, t.m, 0);
      if (at <= now) at = clockAt(now, t.h, t.m, 1);
      return { ok: true, at, kind: 'daily', time: t.text };
    }
    m = /^yarin (.+)$/.exec(s);
    if (m) {
      const t = parseHHMM(m[1]);
      if (!t) return fail();
      return { ok: true, at: clockAt(now, t.h, t.m, 1), kind: 'once', time: t.text };
    }
    const t = parseHHMM(s);
    if (t) {
      let at = clockAt(now, t.h, t.m, 0);
      if (at <= now) at = clockAt(now, t.h, t.m, 1);
      return { ok: true, at, kind: 'once', time: t.text };
    }
    return fail();
  }

  // Tekrarlı hatırlatıcının bir sonraki vadesi. once için mevcut at döner.
  function nextAt(rem, from) {
    const r = rem || {};
    if (r.kind === 'every') return from + Math.max(1, Math.floor(num(r.everyMin, 1))) * MINUTE;
    if (r.kind === 'daily') {
      const t = parseHHMM(r.time) || { h: 9, m: 0 };
      let at = clockAt(from, t.h, t.m, 0);
      if (at <= from) at = clockAt(from, t.h, t.m, 1);
      return at;
    }
    return r.at;
  }

  // Vadesi gelenleri bulur. Kaçırılanlar (missed) tek karta indirilir; tekrarlılar bir sonraki vadeye alınır.
  function fire(reminders, now, forceMissed) {
    const due = [];
    const updated = [];
    for (const r of Array.isArray(reminders) ? reminders : []) {
      if (!r || !r.enabled || typeof r.at !== 'number' || !(r.at <= now)) continue;
      const missed = forceMissed === true || now - r.at > MISSED_MS;
      const next = Object.assign({}, r, { lastFired: now });
      if (missed) next.missedCount = (r.missedCount || 0) + 1;
      if (r.kind === 'once') {
        next.enabled = false;
      } else {
        let at = missed ? nextAt(r, now) : nextAt(r, r.at);
        if (at <= now) at = nextAt(r, now);
        next.at = at;
      }
      due.push({ id: r.id, text: r.text, deliver: r.deliver, kind: r.kind, at: r.at, missed });
      updated.push(next);
    }
    return { due, updated };
  }

  function dueReminders(reminders, now) {
    return fire(reminders, now, false);
  }

  // Uygulama açılışında: uygulama kapalıyken kaçan her vade 'kaçırıldı' sayılır.
  function reconcileOnStart(reminders, now) {
    return fire(reminders, now, true);
  }

  function brainTarget(kind) {
    if (kind === 'not') return { kind, file: 'Journal.md' };
    if (kind === 'kural') return { kind, file: 'Kurallar.md' };
    return null;
  }

  function oneLine(s) {
    return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
  }

  // Beyin dosyasının metnine tek satır ekler. Yazmaz; yeni metni ve eylemi döner.
  function brainAppend(existingText, kind, text, dateStr) {
    const cur = typeof existingText === 'string' ? existingText : '';
    const target = brainTarget(kind);
    if (!target) return { text: cur, action: 'none', note: tr('Bilinmeyen not türü.') };
    const raw = text === null || text === undefined ? '' : String(text);
    const t = oneLine(raw);
    if (!t) return { text: cur, action: 'none', note: tr('Boş metin yazılmaz.') };
    const chk = secretCheck(raw);
    if (!chk.ok) return { text: cur, action: 'secret', note: chk.reason };

    const eol = detectEol(cur);
    const prefix = cur.length && !cur.endsWith('\n') ? cur + eol : cur;

    if (kind === 'not') {
      let line = String(dateStr === null || dateStr === undefined ? '' : dateStr) + ' - ' + t;
      if (line.length > JOURNAL_LINE_MAX) line = line.slice(0, JOURNAL_LINE_MAX - 1) + '…';
      return { text: prefix + line + eol, action: 'append', note: tr('Journal.md sonuna eklendi.') };
    }

    const next = prefix + '- ' + t + eol;
    if (next.length > KURALLAR_MAX) {
      return {
        text: cur,
        action: 'full',
        note: tr('Kurallar.md 1500 karakter sınırına ulaştı; eski maddeleri sadeleştirin.'),
      };
    }
    return { text: next, action: 'append', note: tr('Kurallar.md sonuna eklendi.') };
  }

  function panelMarkers(slot) {
    if (SLOTS.indexOf(slot) < 0) throw new Error(tr('bilinmeyen panel: ') + slot);
    return {
      begin: '<!-- dc-panel:kurallar:' + slot + ' basla -->',
      end: '<!-- dc-panel:kurallar:' + slot + ' bitti -->',
    };
  }

  // Panel kuralının işaretli bloğu. Metindeki sahte dc-işaretleri etkisiz hale getirilir.
  function brainPanelRulesBlock(slot, text) {
    const m = panelMarkers(slot);
    const body = String(text === null || text === undefined ? '' : text)
      .replace(/\r\n?/g, '\n')
      .trim()
      .replace(/<!--\s*dc-/g, '<!-- dc_');
    return [m.begin, body, m.end].join('\n');
  }

  // Blok ekler (yoksa sona), günceller (varsa), aynıysa dokunmaz. Blok dışına dokunmaz.
  function upsertMarked(existing, begin, end, blk) {
    if (typeof existing !== 'string') return { text: blk + '\n', action: 'create' };
    const eol = detectEol(existing);
    const blkE = blk.split('\n').join(eol);
    const bi = count(existing, begin);
    const ei = count(existing, end);
    if (bi === 0 && ei === 0) {
      let base = existing;
      if (base.length && !base.endsWith('\n')) base += eol;
      if (base.length) base += eol;
      return { text: base + blkE + eol, action: 'append' };
    }
    if (bi !== 1 || ei !== 1) return { text: existing, action: 'conflict' };
    const s = existing.indexOf(begin);
    const e = existing.indexOf(end);
    if (e < s) return { text: existing, action: 'conflict' };
    const stop = e + end.length;
    if (existing.slice(s, stop) === blkE) return { text: existing, action: 'same' };
    return { text: existing.slice(0, s) + blkE + existing.slice(stop), action: 'update' };
  }

  // Yalnız işaretli bloğu siler; bloğun öncesi/sonrası aynı kalır. upsertMarked'ın tersi.
  function removeMarked(existing, begin, end) {
    if (typeof existing !== 'string') return { text: '', action: 'none' };
    const bi = count(existing, begin);
    const ei = count(existing, end);
    if (bi === 0 && ei === 0) return { text: existing, action: 'none' };
    if (bi !== 1 || ei !== 1) return { text: existing, action: 'conflict' };
    const s = existing.indexOf(begin);
    const e = existing.indexOf(end);
    if (e < s) return { text: existing, action: 'conflict' };
    const eol = detectEol(existing);
    let before = existing.slice(0, s);
    let after = existing.slice(e + end.length);
    // Ekleme sırasında bloktan önce konan boş ayırıcı satır (iki satır sonu) bir tane azaltılır.
    if (before.endsWith(eol + eol)) before = before.slice(0, before.length - eol.length);
    if (after.startsWith(eol)) after = after.slice(eol.length);
    else if (after.startsWith('\n')) after = after.slice(1);
    return { text: before + after, action: 'remove' };
  }

  // Panel kurallarını kural dosyasına yazar. Boş metin bloğu kaldırır.
  function mergePanelRules(existing, slot, text) {
    const m = panelMarkers(slot);
    const body = String(text === null || text === undefined ? '' : text).trim();
    if (!body) return removeMarked(existing, m.begin, m.end);
    return upsertMarked(existing, m.begin, m.end, brainPanelRulesBlock(slot, text));
  }

  // Yalnız uygulamanın ikinci beyin bloğunu siler. Tek başına kalan işaret -> conflict (dokunmaz).
  function removeBeyinBlock(existingText) {
    return removeMarked(existingText, BEYIN_MARKERS.begin, BEYIN_MARKERS.end);
  }

  const api = {
    VERSION,
    LIMITS,
    SLOTS,
    BEYIN_MARKERS,
    COMMANDS,
    TEMPLATES,
    defaultSlot,
    defaultData,
    sanitize,
    estimateTokens,
    describeRulesCost,
    composePrompt, ruleSendMode,
    clearPending,
    secretCheck,
    parseCommand,
    parseWhen,
    nextAt,
    dueReminders,
    reconcileOnStart,
    brainTarget,
    brainAppend,
    brainPanelRulesBlock,
    mergePanelRules,
    removeBeyinBlock,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCPanel = api;
})(typeof window !== 'undefined' ? window : globalThis);
