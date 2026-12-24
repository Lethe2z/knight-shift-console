'use strict';
// Ortak genel oda: sohbet panelinin ilk sekmesi (mesajlar, kişi listesi, yazı alanı), panel ayarlarındaki
// "Genel oda" bölümü ve Ayarlar penceresindeki adres alanı. Panele window.DCChatPanel köprüsüyle yerleşir.
// Saf yardımcılar DOM gerektirmez: Node'da module.exports, tarayıcıda window.DCLobiUI.
// Veri yalnız window.dc.lobi (preload) üzerinden gelir; köprü yoksa hiçbir şey kurulmaz.
// Tüm metinler textContent ile yazılır; yeni kodda HTML dizgisiyle öğe kurma yok.
(function () {
  'use strict';

  // ---------- Sabitler ----------
  const NAME_RE = /^[\p{L}\p{N}_.\-]{2,20}$/u;
  const LIMIT = { text: 500, log: 200 };
  const NOTICE_KEY = 'dc.chat.publicSeen';
  const NAME_HINT = tr('Takma ad 2–20 karakter olmalı: harf, rakam, _ . -');
  const CONN_STATES = ['off', 'connecting', 'online', 'error']; // bağlantı durumu (kullanıcı durumu değil)
  const STATUS_TEXT = { online: tr('Çevrimiçi'), away: tr('Uzakta'), busy: tr('Meşgul') };
  const STATUS_RANK = { online: 0, away: 1, busy: 2 };
  const PRIVACY_TEXT = tr('Genel odaya bağlanınca ŞU bilgiler Lobi sunucusuna gider ve bağlantı süresince bellekte tutulur: ') +
    tr('takma adın, genel anahtar parmak izin, durumun ve (istersen) oda adresin. IP adresin kaydedilmez. Parmak izin sohbet kimliğinle aynıdır; odalarda seni tanıyanlar seni Lobi’de de eşleştirebilir. ') +
    tr('Genel odadaki mesajlar kaydedilmez ama orada herkes görür. Lobi sunucusunu kuran kişi trafiği görebilir. ') +
    tr('İstediğin an kapatabilirsin.');
  const ERR_TEXT = {
    format: tr('Geçersiz istek.'),
    sig: tr('İmza doğrulanamadı; kimliğini kontrol et.'),
    ts: tr('Saatin Lobi ile arasında çok fark var; saatini kontrol et.'),
    replay: tr('Tekrarlanan istek reddedildi.'),
    name: tr('Bu ad kullanılamaz ya da kullanımda.'),
    rate: tr('Çok hızlı gönderiyorsun; biraz bekle.'),
    size: tr('Mesaj çok uzun (en fazla 500 karakter).'),
    banned: tr('Bu anahtar Lobi tarafından engellendi.'),
    denied: tr('Bu işlem için yetkin yok.'),
    full: 'Lobi dolu; biraz sonra tekrar dene.',
    replaced: tr('Aynı anahtarla başka bir yerden bağlandın.'),
    kicked: tr('Yönetici seni attı.')
  };
  const ERR_DEFAULT = tr('Bir hata oluştu.');
  const ERR_UNREACH = tr('Lobi erişilemiyor; adresi kontrol et ya da sonra tekrar dene.');
  const ADDR_HINT = tr('Adres wss://… biçiminde olmalı (örnek: wss://lobi.ornek.workers.dev).');

  // ---------- Saf yardımcılar (DOM yok) ----------
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const strOf = (v) => (v == null ? '' : String(v));

  // Ad uzunluğu: kod noktası sayımı (sunucuyla aynı)
  function textLen(s) { return Array.from(strOf(s)).length; }
  function clipText(s, max) { return Array.from(strOf(s)).slice(0, Math.max(0, max | 0)).join(''); }

  // Anahtara sabit renk: djb2 karması -> 0..359 ton
  function hueOf(key) {
    let h = 5381;
    for (const ch of strOf(key)) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
    return h % 360;
  }
  function nameColor(key) { return 'hsl(' + hueOf(key) + ', 75%, 74%)'; }

  // Rozet metni: Kapalı / Bağlanıyor / Çevrimiçi (N kişi) / Hata
  function badgeText(status, count) {
    if (status === 'online') return tr('Çevrimiçi (') + (Number(count) || 0) + tr(' kişi)');
    if (status === 'connecting') return tr('Bağlanıyor');
    if (status === 'error') return tr('Hata');
    return tr('Kapalı');
  }

  // Sunucu hata kodu -> Türkçe metin (bilinmeyen kod: genel metin; ham sunucu mesajı gösterilmez)
  function errorText(code) {
    return typeof code === 'string' && hasOwn(ERR_TEXT, code) ? ERR_TEXT[code] : ERR_DEFAULT;
  }

  // Kullanıcı sıralaması: önce durum (çevrimiçi, uzakta, meşgul), sonra ad. Girdi değişmez.
  const rankOf = (u) => (hasOwn(STATUS_RANK, u.status) ? STATUS_RANK[u.status] : 3);
  function sortUsers(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((u) => u && typeof u === 'object' && typeof u.fp === 'string' && typeof u.name === 'string')
      .slice()
      .sort((a, b) => (rankOf(a) - rankOf(b)) ||
        a.name.localeCompare(b.name, 'tr', { sensitivity: 'base' }) ||
        (a.fp < b.fp ? -1 : a.fp > b.fp ? 1 : 0));
  }

  // Dizi en çok max öğe tutar (en eskiler atılır). Aynı diziyi döndürür.
  function pushCapped(arr, item, max) {
    arr.push(item);
    if (arr.length > max) arr.splice(0, arr.length - max);
    return arr;
  }

  // HH:MM (yerel saat); geçersiz zaman boş metin
  function fmtTime(ts) {
    const n = Number(ts);
    if (!(n > 0)) return '';
    const d = new Date(n);
    if (!Number.isFinite(d.getTime())) return '';
    const p = (x) => (x < 10 ? '0' : '') + x;
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function validName(s) { return typeof s === 'string' && NAME_RE.test(s); }

  // Lobi adresi: boş = devre dışı (geçerli). Döner: null (tamam) ya da Türkçe uyarı.
  function checkAddress(s) {
    const v = strOf(s).trim();
    if (!v) return null;
    if (v.length > 300) return tr('Adres çok uzun.');
    if (/^wss:\/\/[^\s\/?#]+$/i.test(v) || /^https:\/\/[^\s\/?#]+$/i.test(v)) return null;
    if (/^ws:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(v)) return null; // yalnız yerel test
    return ADDR_HINT;
  }

  // Listenin yeniden çizilip çizilmeyeceğini anlamak için imza (yalnız görünen alanlar)
  function userSig(list) {
    if (!Array.isArray(list)) return '';
    return sortUsers(list).map((u) => [u.fp, u.name, u.status, strOf(u.room), u.since, !!u.admin].join('\u0001')).join('\u0002');
  }

  // Oda adresi yalnız https/wss olabilir (yoksa gösterme/katılma)
  function roomOk(r) { return typeof r === 'string' && /^(https|wss):\/\/[^\s\/?#]+$/i.test(r) && r.length <= 200; }

  // Engel listesi: parmak izinin kısa gösterimi (ilk 8 karakter + …)
  function shortFp(fp) {
    const s = strOf(fp);
    return s.length > 8 ? s.slice(0, 8) + '…' : s;
  }

  // Engel listesi: takma ad ya da '(bilinmiyor)'
  function banNameText(name) {
    return typeof name === 'string' && name ? clipText(name, 20) : tr('(bilinmiyor)');
  }

  // Engel zamanı: GG.AA.YYYY SS:DD (yerel). ts 0 ya da geçersizse boş metin (gösterilmez).
  function fmtDate(ts) {
    const n = Number(ts);
    if (!(n > 0)) return '';
    const d = new Date(n);
    if (!Number.isFinite(d.getTime())) return '';
    const p = (x) => (x < 10 ? '0' : '') + x;
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  // Yazılan satır: '/' ile başlıyorsa komut ({cmd, arg}), değilse mesaj ({text}); '//' düz '/' yazar
  const COMMANDS = { nick: 'nick', ad: 'nick', clear: 'clear', temizle: 'clear', help: 'help', yardim: 'help', yardım: 'help', join: 'join', katıl: 'join', leave: 'leave', ayrıl: 'leave' };
  function parseInput(line) {
    const text = strOf(line).trim();
    if (text.startsWith('//')) return { text: text.slice(1) };
    const m = /^\/(\S+)\s*(.*)$/.exec(text);
    if (!m) return { text };
    const word = m[1].toLowerCase();
    return { cmd: hasOwn(COMMANDS, word) ? COMMANDS[word] : 'unknown', arg: m[2].trim() };
  }

  // Tab ile ad tamamlama: satırın son sözcüğü bir adın başıysa tamamlanmış satır, yoksa null
  function completeName(line, names) {
    const m = /(^|\s)(\S+)$/.exec(strOf(line));
    if (!m) return null;
    const start = m[2].toLocaleLowerCase('tr');
    const hit = names.find((n) => n.toLocaleLowerCase('tr').startsWith(start));
    if (!hit) return null;
    const head = line.slice(0, line.length - m[2].length);
    return head + hit + (head ? ' ' : ': ');
  }

  // Metinde ad ayrı bir sözcük olarak geçiyor mu
  function mentions(text, name) {
    if (!name) return false;
    const safe = name.toLocaleLowerCase('tr').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|[^\\p{L}\\p{N}_])' + safe + '($|[^\\p{L}\\p{N}_])', 'u').test(strOf(text).toLocaleLowerCase('tr'));
  }

  // İki kişi listesi arasındaki fark: katılan ve ayrılan adlar
  function presenceDiff(before, after) {
    const names = (list, other) => list.filter((u) => !other.some((o) => o.fp === u.fp)).map((u) => u.name);
    return { joined: names(after, before), left: names(before, after) };
  }

  const pure = {
    NAME_RE, LIMIT, PRIVACY_TEXT, ERR_TEXT, ERR_UNREACH, STATUS_TEXT,
    textLen, clipText, hueOf, nameColor, badgeText, errorText, sortUsers, pushCapped,
    fmtTime, validName, checkAddress, userSig, roomOk, shortFp, banNameText, fmtDate,
    parseInput, completeName, mentions, presenceDiff
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  if (typeof window === 'undefined' || !window.document) return;
  window.DCLobiUI = pure;

  const api = window.dc && window.dc.lobi;
  if (!api) return; // köprü yoksa arayüz hiç başlamaz

  // ---------- DOM yardımcıları ----------
  const doc = document;
  const chat = window.DCChatPanel; // sohbet paneli (chat-ui.js)

  function el(tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(label, cls, onClick) {
    const b = el('button', 'btn sm' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function field(label, id, placeholder, max) {
    const wrap = el('div', 'lobi-field');
    const lab = el('label', 'lobi-flabel', label);
    lab.htmlFor = id;
    const inp = el('input');
    inp.type = 'text';
    inp.id = id;
    inp.autocomplete = 'off';
    inp.spellcheck = false;
    inp.maxLength = max;
    inp.placeholder = placeholder;
    wrap.append(lab, inp);
    return { wrap, input: inp };
  }
  // Kısa geçici not: 6 sn sonra silinir
  function say(node, text) {
    if (!node) return;
    node.textContent = text || '';
    clearTimeout(node._lobiT);
    if (text) node._lobiT = setTimeout(() => { node.textContent = ''; }, 6000);
  }
  // Komut çağrısı: köprü hata verirse null döner (istisna yutulur, arayüz çökmez)
  function cx(name) {
    const args = Array.prototype.slice.call(arguments, 1);
    try {
      return Promise.resolve(api[name].apply(api, args)).catch(() => null);
    } catch (_) {
      return Promise.resolve(null);
    }
  }
  function copyText(text, okMsg) {
    const c = window.navigator && window.navigator.clipboard;
    if (!text || !c || typeof c.writeText !== 'function') { note(tr('Kopyalanamadı.')); return; }
    c.writeText(text).then(() => note(okMsg), () => note(tr('Kopyalanamadı.')));
  }

  // ---------- Durum ----------
  const R = {};                 // DOM referansları
  let snap = null;              // son get() görüntüsü
  let usersSig = null;          // liste yeniden çizim imzası
  const seenLines = new Set();  // gösterilen mesajlar: yeniden bağlanınca gelen geçmiş ikinci kez yazılmaz
  let shownUsers = null;        // katıldı/ayrıldı satırları için son kişi listesi (bağlı değilken null)
  let keys = null;              // yazı alanı kısayolları (inputKeys)
  let editName = null;          // ad düzenlemeyi açar/kapatır (nickEditor)
  let openMenu = null;          // { fp, li, trig, menu }
  let dirty = false;            // panel ayar alanlarında kaydedilmemiş değişiklik
  let mDirty = false;           // Ayarlar penceresindeki adres alanı

  const myFp = () => (snap && snap.identity && snap.identity.fp) || '';
  const isAdmin = () => !!(snap && snap.admin);
  const channels = () => window.DCChannels; // özel kanallar (channel-ui.js sonra yüklenir)

  // Panel genel notu (kısa süreli)
  function note(t) { say(R.note, t); }

  // ---------- Genel oda sayfası ----------
  function buildRoom() {
    R.offline = el('div', 'lobi-offline');
    R.offlineText = el('p', 'lobi-offline-text');
    R.join = btn(tr('Genel odaya bağlan'), 'primary', goOnline);
    R.retry = btn(tr('Yeniden dene'), 'primary', onRetry);
    R.offline.append(R.offlineText, R.join, R.retry);

    R.log = el('div', 'lobi-log');
    R.log.setAttribute('role', 'log');
    R.log.setAttribute('aria-live', 'polite');
    R.log.setAttribute('aria-label', tr('Genel oda mesajları'));
    R.logEmpty = el('p', 'chat-empty', tr('Henüz mesaj yok. Yazarak başla.'));
    R.log.appendChild(R.logEmpty);
    // En alttayken alan küçülürse (pencere, yazı boyutu) son mesaj görünür kalsın
    R.log.addEventListener('scroll', () => { atBottom = isAtBottom(); });
    new ResizeObserver(() => { if (atBottom) R.log.scrollTop = R.log.scrollHeight; }).observe(R.log);

    const users = el('div', 'lobi-users');
    R.count = el('div', 'chat-users-head');
    R.ul = el('ul', 'lobi-ul');
    R.ul.setAttribute('role', 'list');
    R.ul.setAttribute('aria-label', tr('Genel odadaki kişiler'));
    users.append(R.count, R.ul);

    const body = el('div', 'lobi-body');
    body.append(R.log, users);

    R.note = el('div', 'lobi-status');
    R.note.setAttribute('role', 'status');
    return [buildNotice(), R.offline, body, R.note, buildComposer()];
  }

  // İlk girişte bir kez: burası herkese açık, adını değiştirebilir ya da çıkabilirsin
  function buildNotice() {
    const box = el('div', 'lobi-notice');
    box.hidden = localStorage.getItem(NOTICE_KEY) === '1';
    const close = () => { localStorage.setItem(NOTICE_KEY, '1'); box.hidden = true; };
    const row = el('div', 'chat-row');
    row.append(
      btn(tr('Tamam'), 'primary', close),
      btn(tr('Adımı değiştir'), 'ghost', () => { close(); editName(true); }),
      btn(tr('Odadan çık'), 'ghost', () => { close(); goOffline(); })
    );
    box.append(el('p', '', tr('Burası herkesin ortak odası. Takma adını ve yazdıklarını odadaki herkes görür.')), row);
    return box;
  }

  function buildComposer() {
    R.form = el('form', 'lobi-composer');
    R.form.noValidate = true;
    R.form.addEventListener('submit', onSend);

    const nick = nickEditor(rename);
    R.nick = nick.button;
    editName = nick.edit;

    R.input = el('input', 'lobi-input');
    R.input.type = 'text';
    R.input.maxLength = LIMIT.text;
    R.input.autocomplete = 'off';
    R.input.spellcheck = false;
    R.input.setAttribute('aria-label', tr('Genel oda mesajı'));
    R.input.addEventListener('input', updCount);
    keys = inputKeys(R.input, () => sortUsers(snap && snap.users).filter((u) => u.fp !== myFp()).map((u) => u.name), updCount);
    R.counter = el('span', 'lobi-count');
    R.counter.hidden = true;
    R.send = btn(tr('Gönder'), 'primary');
    R.send.type = 'submit';
    R.form.append(nick.button, nick.input, R.input, R.counter, R.send);
    return R.form;
  }

  // Yazı alanının başındaki ad: tıklayınca yerinde düzenlenir. save(ad) yeni adı uygular.
  function nickEditor(save) {
    const button = el('button', 'lobi-nick');
    button.type = 'button';
    button.title = tr('Takma adını değiştir');
    const input = el('input', 'lobi-nickinput');
    input.type = 'text';
    input.maxLength = 20;
    input.hidden = true;
    input.setAttribute('aria-label', tr('Takma adın'));
    function edit(on) {
      button.hidden = on;
      input.hidden = !on;
      if (!on) return;
      input.value = button.textContent;
      input.select();
      input.focus();
    }
    button.addEventListener('click', () => edit(true));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); save(input.value.trim()); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); edit(false); }
    });
    input.addEventListener('blur', () => edit(false));
    return { button, input, edit };
  }

  function rename(name) {
    if (!validName(name)) { note(NAME_HINT); return; }
    cx('setConfig', { name }).then((r) => {
      if (r === null || (r && r.ok === false)) { note((r && r.error) || tr('Kaydedilemedi.')); return; }
      editName(false);
      R.input.focus();
      note(tr('Yeni takma adın: ') + name);
      refresh();
    });
  }

  // Oda bağlantısı yalnız "Arkadaşlara çevrimiçi" durumunda kurulur; bağlanmak bu durumu da seçer.
  function goOnline() {
    return window.dc.chatStore.decide({ presence: 'friends', remember: true })
      .then(() => cx('setConfig', { visible: true })).then(refresh);
  }
  function goOffline() { return cx('setConfig', { visible: false }).then(refresh); }

  // ---------- Panel ayarlarındaki "Genel oda" bölümü ----------
  function buildRoomSettings() {
    const sec = el('section', 'chat-sec');
    const label = el('label', 'chat-check');
    R.toggle = el('input');
    R.toggle.type = 'checkbox';
    R.toggle.id = 'lobiVisible';
    R.toggle.addEventListener('change', () => (R.toggle.checked ? goOnline() : goOffline()));
    label.append(R.toggle, doc.createTextNode(tr(' Açılışta genel odaya bağlan')));
    const privacy = el('details', 'lobi-set');
    privacy.append(el('summary', 'lobi-sum2', tr('Gizlilik: kim neyi görür')), el('p', 'lobi-hint', PRIVACY_TEXT));
    sec.append(el('h3', 'chat-h', tr('Genel oda')), label, privacy, buildSettings(), buildBans());
    return sec;
  }

  // ---------- Engellenenler (yalnız yönetici) ----------
  let bansSig = null;           // engel listesi yeniden çizim imzası

  function buildBans() {
    const det = el('details', 'lobi-set lobi-bans');
    det.id = 'lobiBans';
    det.hidden = true;
    R.bansSum = el('summary', 'lobi-sum2', tr('Engellenenler (0)'));
    det.appendChild(R.bansSum);
    const row = el('div', 'chat-row');
    row.appendChild(btn(tr('Yenile'), 'ghost', () => {
      cx('banlist').then((r) => {
        if (r === null || (r && r.ok === false)) say(R.bansMsg, (r && r.error) || tr('Liste alınamadı.'));
      });
    }));
    R.bansMsg = el('div', 'lobi-status');
    R.bansMsg.setAttribute('role', 'status');
    R.bansEmpty = el('p', 'lobi-hint', tr('Engelli kimse yok.'));
    R.bansUl = el('ul', 'lobi-ul lobi-bans-ul');
    R.bansUl.setAttribute('role', 'list');
    det.append(row, R.bansMsg, R.bansEmpty, R.bansUl);
    R.bansDet = det;
    return det;
  }

  // İki tıklamalı onay: ilk tık 'Emin misin?' yazar, ikincisi uygular; 6 sn sonra eski haline döner.
  function confirmBtn(label, run) {
    const b = btn(label, 'ghost lobi-ban-btn', null);
    let armed = false;
    let t = null;
    const disarm = () => {
      armed = false;
      clearTimeout(t);
      b.textContent = label;
      b.classList.remove('armed');
    };
    b.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        b.textContent = tr('Emin misin?');
        b.classList.add('armed');
        t = setTimeout(disarm, 6000);
        return;
      }
      disarm();
      run();
    });
    return b;
  }

  function banRow(b) {
    const li = el('li', 'lobi-li lobi-ban');
    const info = el('div', 'lobi-ban-info');
    info.appendChild(el('span', 'lobi-uname', banNameText(b.name)));
    const fpEl = el('code', 'lobi-code lobi-ban-fp', shortFp(b.fp));
    fpEl.title = b.fp;
    info.appendChild(fpEl);
    const when = fmtDate(b.ts);
    if (when) info.appendChild(el('span', 'lobi-hint', tr('Engellendi: ') + when));
    const act = confirmBtn(tr('Engeli kaldır'), () => {
      cx('unban', b.fp).then((r) => {
        if (r === null || (r && r.ok === false)) say(R.bansMsg, (r && r.error) || tr('Engel kaldırılamadı.'));
      });
    });
    li.append(info, act);
    return li;
  }

  // Liste yalnız yönetici için görünür; değişmediyse yeniden çizilmez (onay durumu korunur).
  function paintBans(list) {
    if (!R.bansDet) return;
    if (!isAdmin()) {
      R.bansDet.hidden = true;
      bansSig = null;
      return;
    }
    R.bansDet.hidden = false;
    const items = Array.isArray(list) ? list.filter((b) => b && typeof b === 'object' && typeof b.fp === 'string') : [];
    R.bansSum.textContent = tr('Engellenenler (') + items.length + ')';
    R.bansEmpty.hidden = items.length > 0;
    const sig = items.map((b) => [b.fp, b.name, b.ts].join('\u0001')).join('\u0002');
    if (sig === bansSig) return;
    bansSig = sig;
    clear(R.bansUl);
    for (const b of items) R.bansUl.appendChild(banRow(b));
  }

  // Ayarlar alt bölümü: adres, takma ad, oda paylaşımı, kimlik
  function buildSettings() {
    const set = el('details', 'lobi-set');
    set.id = 'lobiSetDet';
    set.appendChild(el('summary', 'lobi-sum2', tr('Ayarlar ve kimlik')));

    R.url = field(tr('Lobi adresi'), 'lobiUrl', 'wss://…workers.dev', 300);
    R.name = field(tr('Takma ad (2–20)'), 'lobiName', tr('Takma adın'), 20);
    R.url.input.addEventListener('input', () => { dirty = true; });
    R.name.input.addEventListener('input', () => { dirty = true; });
    R.urlHint = el('p', 'lobi-hint', tr('Boş bırakırsan Lobi devre dışı kalır.'));

    const shareLab = el('label', 'lobi-check');
    R.share = el('input');
    R.share.type = 'checkbox';
    R.share.id = 'lobiShare';
    R.share.addEventListener('change', () => { dirty = true; });
    shareLab.append(R.share, doc.createTextNode(tr(' Oda adresimi paylaş')));
    R.shareWarn = el('p', 'lobi-warn', tr('Açıkken tünel adresin (oda) cevrimiçi listede herkese görünür.'));

    R.saveMsg = el('div', 'lobi-status');
    R.saveMsg.setAttribute('role', 'status');
    const saveRow = el('div', 'chat-row');
    saveRow.appendChild(btn(tr('Kaydet'), 'primary', onSaveCfg));

    // Kimlik (parmak izi ve genel anahtar kopyalanabilir)
    const idBox = el('div', 'lobi-id');
    idBox.appendChild(el('h4', 'lobi-h', tr('Kimliğim')));
    const fpRow = el('div', 'lobi-idrow');
    R.fpCode = el('code', 'lobi-code', '—');
    R.fpCopy = btn(tr('Parmak izini kopyala'), 'ghost', () => copyText(R.fpVal, tr('Parmak izi kopyalandı.')));
    fpRow.append(el('span', 'lobi-flabel', tr('Parmak izi')), R.fpCode, R.fpCopy);
    const pkRow = el('div', 'lobi-idrow');
    R.pkCode = el('code', 'lobi-code lobi-pk', '—');
    R.pkCopy = btn(tr('Genel anahtarı kopyala'), 'ghost', () => copyText(R.pkVal, tr('Genel anahtar kopyalandı.')));
    pkRow.append(el('span', 'lobi-flabel', tr('Genel anahtar')), R.pkCode, R.pkCopy);
    R.adminTag = el('p', 'lobi-hint', tr('Yöneticisin: kick/ban komutları açık.'));
    idBox.append(fpRow, pkRow, R.adminTag,
      el('p', 'lobi-hint', tr('Yönetici anahtarı: Lobi sunucusundaki ADMIN_PK değeri bu genel anahtara eşitse yönetici olursun. Adımlar: lobby-server/KURULUM.md.')));

    set.append(R.url.wrap, R.urlHint, R.name.wrap, shareLab, R.shareWarn, saveRow, R.saveMsg, idBox);
    return set;
  }

  function onRetry() {
    const cfg = (snap && snap.config) || {};
    if (!cfg.visible) return;
    cx('setConfig', { visible: false })
      .then(() => cx('setConfig', { visible: true }))
      .then(refresh);
  }

  function onSaveCfg() {
    const url = R.url.input.value.trim();
    const name = R.name.input.value.trim();
    const bad = checkAddress(url) || (validName(name) ? null : NAME_HINT);
    if (bad) { say(R.saveMsg, bad); return; }
    cx('setConfig', { url, name, shareRoom: R.share.checked }).then((r) => {
      if (r === null || (r && r.ok === false)) { say(R.saveMsg, (r && r.msg) || tr('Kaydedilemedi.')); return; }
      dirty = false;
      say(R.saveMsg, tr('Kaydedildi.'));
      refresh();
    });
  }

  // ---------- Kullanıcı listesi ----------
  function renderList(users, admin, selfFp) {
    R.count.textContent = users.length + tr(' kişi');
    const sig = userSig(users) + '|' + selfFp + '|' + (admin ? 1 : 0);
    if (sig === usersSig) return;
    usersSig = sig;
    closeMenu(false);
    clear(R.ul);
    for (const u of users) R.ul.appendChild(userRow(u, selfFp));
  }

  function userRow(u, selfFp) {
    const li = el('li', 'lobi-li');
    const self = u.fp === selfFp;
    const b = el('button', 'lobi-user' + (self ? ' me' : ''));
    b.type = 'button';
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    const st = hasOwn(STATUS_TEXT, u.status) ? u.status : '';
    const dot = el('span', 'lobi-dot ' + st);
    dot.setAttribute('aria-hidden', 'true');
    const nm = el('span', 'lobi-uname', clipText(u.name, 20));
    nm.style.setProperty('--nick', nameColor(u.fp));
    b.append(dot, nm);
    // Kendi adın kalın yazılır; dar listede ad kesilmesin diye ayrıca etiket konmaz
    if (u.admin) b.appendChild(el('span', 'lobi-tag', tr('yönetici')));
    if (roomOk(u.room)) {
      const r = el('span', 'lobi-tag lobi-room', 'oda');
      r.title = tr('Oda adresi paylaşılıyor');
      b.appendChild(r);
    }
    const label = clipText(u.name, 20) + ', ' + (STATUS_TEXT[st] || tr('durum bilinmiyor')) + (self ? tr(', sen') : '');
    b.setAttribute('aria-label', label);
    onMenu(b, () => toggleMenu(u, li, b));
    li.appendChild(b);
    return li;
  }

  // ---------- Kullanıcı menüsü (klavye: ok tuşları, Esc kapatır) ----------
  function mkItem(label, fn) {
    const b = el('button', 'lobi-mi', label);
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.addEventListener('click', () => fn(b));
    return b;
  }
  // Yönetici işlemleri için iki tıklama onayı: ilk tık etiketi değiştirir, ikincisi uygular
  function confirmItem(label, run) {
    let armed = false;
    return mkItem(label, (b) => {
      if (!armed) {
        armed = true;
        b.textContent = tr('Emin misin? ') + label;
        b.classList.add('armed');
        return;
      }
      closeMenu(true);
      run();
    });
  }

  // Sol ve sağ tık aynı menüyü açar
  function onMenu(node, open) {
    node.addEventListener('click', open);
    node.addEventListener('contextmenu', (e) => { e.preventDefault(); open(); });
  }

  // address: kişinin adını hangi yazı alanına koyacağı (genel oda ya da kanal)
  function buildMenu(u, self, address) {
    const menu = el('div', 'lobi-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', clipText(u.name, 20) + tr(' için işlemler'));
    menu.appendChild(el('strong', 'lobi-menu-name', clipText(u.name, 20)));
    if (!self) menu.appendChild(mkItem(tr('Adını yaz'), () => { closeMenu(false); address(u.name); }));
    if (!self && channels()) {
      for (const it of channels().inviteItems(u)) menu.appendChild(mkItem(it.label, () => { closeMenu(false); it.run(); }));
    }
    menu.appendChild(mkItem(tr('Parmak izini kopyala'), () => {
      closeMenu(true);
      copyText(u.fp, tr('Parmak izi kopyalandı.'));
    }));
    if (!self && roomOk(u.room)) {
      menu.appendChild(mkItem(tr('Özel odasına katıl'), () => {
        closeMenu(false);
        chat.openPrivate(u.room);
      }));
    }
    if (isAdmin() && !self && address === callOut) {
      menu.appendChild(confirmItem(tr('At (kick)'), () => { cx('kick', u.fp); }));
      menu.appendChild(confirmItem(tr('Engelle (ban)'), () => { cx('ban', u.fp); }));
    }
    menu.addEventListener('keydown', (e) => {
      const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
      const n = items.length;
      const i = items.indexOf(doc.activeElement);
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) {
        e.preventDefault();
        const j = e.key === 'ArrowDown' ? (i < 0 ? 0 : (i + 1) % n) : (i <= 0 ? n - 1 : i - 1);
        items[j].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
      } else if (e.key === 'Tab') {
        closeMenu(false);
      }
    });
    return menu;
  }

  function toggleMenu(u, li, trig, address = callOut) {
    if (openMenu && openMenu.trig === trig) { closeMenu(true); return; }
    closeMenu(false);
    const menu = buildMenu(u, u.fp === myFp(), address);
    li.appendChild(menu);
    placeMenu(menu, trig);
    trig.setAttribute('aria-expanded', 'true');
    openMenu = { fp: u.fp, li, trig, menu };
    const first = menu.querySelector('[role="menuitem"]');
    if (first) first.focus();
  }

  // Menü adın altında, kişi listesinin üstünde açılır; mesajları örtmez
  function placeMenu(menu, trig) {
    const at = trig.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    const edge = trig.closest('.chat-panel').getBoundingClientRect().right;
    menu.style.left = Math.max(4, Math.min(at.left, edge - box.width - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(at.bottom + 2, window.innerHeight - box.height - 4)) + 'px';
  }

  // Kişinin adını yazı alanına koyar
  function callOut(name) {
    const before = R.input.value;
    R.input.value = before ? before.trimEnd() + ' ' + name + ' ' : name + ': ';
    R.input.focus();
  }

  function closeMenu(refocus) {
    if (!openMenu) return;
    const m = openMenu;
    openMenu = null;
    m.menu.remove();
    m.trig.setAttribute('aria-expanded', 'false');
    if (refocus && m.trig.isConnected) m.trig.focus();
  }

  // ---------- Mesajlar ----------
  let atBottom = true;
  let lastFrom = { fp: '', ts: 0 }; // aynı kişinin art arda mesajları ferah görünümde tek başlık altında toplanır
  function isAtBottom() { return R.log.scrollHeight - R.log.scrollTop - R.log.clientHeight < 40; }

  function append(node) {
    R.logEmpty.remove();
    R.log.appendChild(node);
    while (R.log.childElementCount > LIMIT.log) R.log.firstElementChild.remove();
    if (atBottom) R.log.scrollTop = R.log.scrollHeight; // yukarıda eski mesaj okunuyorsa yerinden oynatma
  }

  function addInfo(text, cls) {
    lastFrom = { fp: '', ts: 0 };
    const line = el('div', 'lobi-line info' + (cls ? ' ' + cls : ''));
    line.append(el('span', 'lobi-t', fmtTime(Date.now())), el('span', 'lobi-x', text));
    append(line);
  }

  // Dönen: satır eklendi mi (aynı mesaj ikinci kez gelirse eklenmez)
  function addLine(m) {
    if (!m || typeof m !== 'object') return false;
    const key = [m.ts, m.fp, m.text].join('|');
    if (seenLines.has(key)) return false;
    seenLines.add(key);
    if (seenLines.size > LIMIT.log * 5) seenLines.delete(seenLines.values().next().value);
    append(messageLine(m, { myName: ((snap && snap.config) || {}).name, last: lastFrom, address: callOut }));
    lastFrom = { fp: m.fp, ts: m.ts };
    return true;
  }

  // Tek mesaj satırı (genel oda ve kanallar). Ada tıklamak adı yazar, sağ tık kişinin menüsünü açar.
  function messageLine(m, { myName, last, address, content }) {
    const self = m.fp === myFp(); // geçmişten gelen satırlarda da kendi mesajın bilinsin
    const called = !self && mentions(m.text, myName);
    const more = last.fp === m.fp && m.ts - last.ts < 5 * 60000;
    const line = el('div', 'lobi-line' + (more ? ' more' : '') + (self ? ' me' : '') + (called ? ' called' : ''));
    const name = clipText(m.name, 20);
    const n = el('button', 'lobi-n', name);
    n.type = 'button';
    n.tabIndex = -1;
    n.title = tr('Adını yaz');
    n.style.setProperty('--nick', nameColor(m.fp || m.name));
    n.addEventListener('click', () => address(name));
    n.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const here = ((snap && snap.users) || []).find((u) => u.fp === m.fp);
      toggleMenu(here || { fp: m.fp, name }, line, n, address);
    });
    line.append(el('span', 'lobi-t', fmtTime(m.ts)), n, content || el('span', 'lobi-x', clipText(m.text, LIMIT.text)));
    return line;
  }

  function onChat(m) {
    if (!addLine(m) || m.self) return;
    chat.publicMessage();
    if (window.DCChatLook.get().sound && mentions(m.text, ((snap && snap.config) || {}).name)) chat.buzz();
  }

  // Katıldı/ayrıldı satırları; ilk liste ve bağlantının koptuğu anlar yazılmaz
  function trackUsers(users, online) {
    if (online && shownUsers) {
      const diff = presenceDiff(shownUsers, users);
      for (const name of diff.joined) addInfo(clipText(name, 20) + tr(' katıldı'), 'join');
      for (const name of diff.left) addInfo(clipText(name, 20) + tr(' ayrıldı'), 'join');
    }
    shownUsers = online ? users : null;
  }

  function updCount() {
    const n = textLen(R.input.value);
    R.counter.hidden = n < LIMIT.text - 100; // sayaç yalnız sınıra yaklaşınca
    R.counter.textContent = n + '/' + LIMIT.text;
  }

  // ↑/↓ yazdıklarını geri getirir, Tab adı tamamlar. Dönen remember(satır) gönderileni hatırlar.
  function inputKeys(input, names, changed) {
    const sent = [];
    let at = 0;
    input.addEventListener('keydown', (e) => {
      let line = null;
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && sent.length) {
        at = Math.max(0, Math.min(sent.length, at + (e.key === 'ArrowUp' ? -1 : 1)));
        line = sent[at] || '';
      } else if (e.key === 'Tab' && !e.shiftKey) line = completeName(input.value, names());
      if (line === null) return;
      e.preventDefault();
      input.value = line;
      changed();
    });
    return { remember(line) { pushCapped(sent, line, 50); at = sent.length; } };
  }

  // "/join ad şifre": boş ad, kanal açma sayfasını getirir
  function joinCommand(arg) {
    const [, name, password] = /^(\S*)\s*(.*)$/.exec(arg);
    channels().join(name, password);
  }

  function runCommand(cmd, arg) {
    if (cmd === 'nick') { if (arg) rename(arg); else editName(true); }
    else if (cmd === 'clear') { R.log.replaceChildren(R.logEmpty); lastFrom = { fp: '', ts: 0 }; }
    else if (cmd === 'join' && channels()) joinCommand(arg);
    else if (cmd === 'help') {
      addInfo(tr('/nick yeni-ad · /clear ekranı temizler'));
      addInfo(tr('/join kanal şifre · kanala katılır'));
      addInfo(tr('↑ son mesajın · Tab adı tamamlar'));
    }
    else { note(tr('Bilinmeyen komut. Liste için /help yaz.')); return; }
    R.input.value = '';
  }

  function onSend(e) {
    e.preventDefault();
    const line = R.input.value.trim();
    if (!line) return;
    const { cmd, arg, text } = parseInput(line);
    if (cmd) { runCommand(cmd, arg); return; }
    if (textLen(text) > LIMIT.text) { note(errorText('size')); return; }
    keys.remember(line);
    R.input.value = '';
    updCount();
    atBottom = true;
    R.log.scrollTop = R.log.scrollHeight;
    cx('send', text).then((r) => {
      if (r === null || (r && r.ok === false)) {
        if (!R.input.value) R.input.value = line;
        updCount();
        note((r && r.msg) || errorText(r && r.code));
      }
    });
  }

  // ---------- Olaylar ----------
  function onEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    if (ev.type === 'chat' && ev.msg) onChat(ev.msg);
    else if (ev.type === 'err') note(errorText(ev.code));
    else if (ev.type === 'bans') {
      if (snap) snap.bans = ev.bans;
      paintBans(ev.bans);
    } else if (ev.type === 'state' || ev.type === 'users') refresh();
  }

  // ---------- Görüntü ----------
  function refresh() {
    return cx('get').then((s) => {
      if (!s || typeof s !== 'object') return;
      snap = s;
      if (chat) paint();
      paintModal();
    });
  }

  function paint() {
    const s = snap || {};
    const cfg = s.config || {};
    const st = s.state || { status: 'off' };
    const status = CONN_STATES.indexOf(st.status) >= 0 ? st.status : 'off';
    const users = sortUsers(s.users);
    const idn = s.identity || {};

    chat.setStatus(badgeText(status, users.length));
    R.toggle.checked = !!cfg.visible;
    R.nick.textContent = cfg.name || tr('Takma adın');

    // Çevrimdışı / hata
    const err = status === 'error';
    const off = status === 'off';
    R.offline.hidden = !(off || err);
    if (err) {
      R.offlineText.textContent = ERR_UNREACH + (st.error ? ' (' + clipText(st.error, 160) + ')' : '');
    } else if (off) {
      R.offlineText.textContent = s.blocked
        ? tr('Durumun "Çevrimdışı". Bağlanınca durumun çevrimiçi olur.')
        : tr('Genel odaya bağlı değilsin.');
    }
    R.retry.hidden = !err;
    R.join.hidden = !off;

    // Yazı alanı yalnız çevrimiçiyken açık
    const on = status === 'online';
    R.input.disabled = !on;
    R.send.disabled = !on;
    R.input.placeholder = on ? tr('Genel odaya yaz…') : status === 'connecting' ? tr('Bağlanıyor…') : tr('Bağlı değil');

    // Ayar alanları: kullanıcı düzenlemiyorsa sunucudan gelen değerle eşitlenir
    if (!dirty) {
      if (doc.activeElement !== R.url.input) R.url.input.value = cfg.url || '';
      if (doc.activeElement !== R.name.input) R.name.input.value = cfg.name || '';
      R.share.checked = !!cfg.shareRoom;
    }
    R.shareWarn.hidden = !R.share.checked;

    // Kimlik
    R.fpVal = idn.fp || '';
    R.pkVal = idn.publicKey || '';
    R.fpCode.textContent = R.fpVal || '—';
    R.pkCode.textContent = R.pkVal || '—';
    R.fpCopy.disabled = !R.fpVal;
    R.pkCopy.disabled = !R.pkVal;
    R.adminTag.hidden = !s.admin;

    renderList(users, !!s.admin, idn.fp || '');
    paintBans(s.bans);
    if (Array.isArray(s.history)) s.history.forEach(addLine);
    trackUsers(users, status === 'online');
  }

  // ---------- Ayarlar penceresindeki Lobi bölümü ----------
  let R_m = null;   // { sec, url, msg }

  function buildModalSec() {
    const sec = el('details', 'lobi-set lobi-set-modal');
    sec.id = 'lobiSettingsSec';
    sec.open = true;
    sec.appendChild(el('summary', 'lobi-sum2', tr('Lobi')));
    sec.appendChild(el('p', 'lobi-hint', tr('Lobi adresi boşsa Lobi kapalıdır. Bağlantıyı sohbet panelindeki ⚙ düğmesinden açıp kapatırsın.')));
    const f = field(tr('Lobi adresi'), 'lobiModalUrl', 'wss://…workers.dev', 300);
    f.input.addEventListener('input', () => { mDirty = true; });
    const msg = el('div', 'lobi-status');
    msg.setAttribute('role', 'status');
    const row = el('div', 'chat-row');
    row.appendChild(btn(tr('Kaydet'), 'primary', () => {
      const url = f.input.value.trim();
      const bad = checkAddress(url);
      if (bad) { say(msg, bad); return; }
      cx('setConfig', { url }).then((r) => {
        if (r === null || (r && r.ok === false)) { say(msg, tr('Kaydedilemedi.')); return; }
        mDirty = false;
        say(msg, tr('Kaydedildi.'));
        refresh();
      });
    }));
    sec.append(f.wrap, row, msg);
    R_m = { sec, url: f.input, msg };
  }

  // Ayarlar penceresi açılınca bölüm yoksa ekler (layout-edit.js ile aynı kalıp)
  function ensureModal() {
    const modal = doc.getElementById('settingsModal');
    if (!modal || !R_m) return;
    const host = modal.querySelector('.settings-panel') || modal;
    if (!host.contains(R_m.sec)) host.appendChild(R_m.sec);
    paintModal();
  }
  function paintModal() {
    if (!R_m || mDirty || doc.activeElement === R_m.url) return;
    const cfg = (snap && snap.config) || {};
    R_m.url.value = cfg.url || '';
  }

  // Kanal sayfaları (channel-ui.js) aynı parçaları kullanır
  window.DCLobiKit = { el, btn, clear, say, note, confirmBtn, nickEditor, inputKeys, onMenu, toggleMenu, closeMenu, messageLine, joinCommand, users: () => (snap && snap.users) || [] };

  // ---------- Başlangıç ----------
  // Kullanıcı menüsü dışına tıklanınca kapanır
  doc.addEventListener('click', (e) => {
    if (openMenu && !openMenu.li.contains(e.target)) closeMenu(false);
  });

  function init() {
    if (chat) {
      chat.publicHost().append(...buildRoom());
      chat.settingsHost().append(buildRoomSettings());
    }
    buildModalSec();
    ensureModal();
    const modal = doc.getElementById('settingsModal');
    if (modal) {
      new MutationObserver(ensureModal).observe(modal, { childList: true, subtree: true });
      // Ayarlar açılınca durumu tazele
      new MutationObserver(() => { if (!modal.hidden) refresh(); })
        .observe(modal, { attributes: true, attributeFilter: ['hidden'] });
    }
    if (typeof api.onEvent === 'function') {
      try { api.onEvent(onEvent); } catch (_) { /* köprü olay vermiyor: yalnız açılışta yükle */ }
    }
    refresh();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})();
