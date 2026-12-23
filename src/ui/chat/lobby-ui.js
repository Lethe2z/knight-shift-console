'use strict';
// Lobi arayüzü: sohbet panelinde "Lobi" bölümü (rıza anahtarı, liste, genel oda, ayarlar, kimlik)
// ve Ayarlar penceresinde kısa bir "Lobi" bölümü (adres + Kaydet).
// Saf yardımcılar DOM gerektirmez: Node'da module.exports, tarayıcıda window.DCLobiUI.
// Veri yalnız window.dc.lobi (preload) üzerinden gelir; köprü yoksa hiçbir şey kurulmaz.
// Tüm metinler textContent ile yazılır; yeni kodda HTML dizgisiyle öğe kurma yok.
(function () {
  'use strict';

  // ---------- Sabitler ----------
  const NAME_RE = /^[\p{L}\p{N}_.\-]{2,20}$/u;
  const LIMIT = { text: 500, log: 200 };
  const TABS = ['list', 'chat'];
  const CONN_STATES = ['off', 'connecting', 'online', 'error']; // bağlantı durumu (kullanıcı durumu değil)
  const STATUS_TEXT = { online: tr('Çevrimiçi'), away: tr('Uzakta'), busy: tr('Meşgul') };
  const STATUS_RANK = { online: 0, away: 1, busy: 2 };
  const CONSENT_TEXT = tr('Lobiye bağlanırsan ŞU bilgiler Lobi sunucusuna gider ve bağlantı süresince bellekte tutulur: ') +
    tr('takma adın, genel anahtar parmak izin, durumun ve (istersen) oda adresin. IP adresin kaydedilmez. Parmak izin sohbet kimliğinle aynıdır; odalarda seni tanıyanlar seni Lobi’de de eşleştirebilir. ') +
    tr('Genel odadaki mesajlar kaydedilmez ama orada herkes görür. Lobi sunucusunu kuran kişi trafiği görebilir. ') +
    tr('Katılınca durumun "Arkadaşlara çevrimiçi" olur. İstediğin an kapatabilirsin.');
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
  function nameColor(key) { return 'hsl(' + hueOf(key) + ', 65%, 62%)'; }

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

  const pure = {
    NAME_RE, LIMIT, CONSENT_TEXT, ERR_TEXT, ERR_UNREACH, STATUS_TEXT,
    textLen, clipText, hueOf, nameColor, badgeText, errorText, sortUsers, pushCapped,
    fmtTime, validName, checkAddress, userSig, roomOk, shortFp, banNameText, fmtDate
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  if (typeof window === 'undefined' || !window.document) return;
  window.DCLobiUI = pure;

  const api = window.dc && window.dc.lobi;
  if (!api) return; // köprü yoksa arayüz hiç başlamaz

  // ---------- DOM yardımcıları ----------
  const doc = document;
  const panel = doc.getElementById('chatPanel');
  const chatBtn = doc.getElementById('chatBtn');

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
  const R_pan = {};
  const R_tab = {};
  let snap = null;              // son get() görüntüsü
  let usersSig = null;          // liste yeniden çizim imzası
  let logLoaded = false;        // geçmiş yalnız bir kez yüklenir
  let openMenu = null;          // { fp, li, trig, menu }
  let curTab = 'chat';
  let openedOnce = false;       // ortak oda varsa bölüm ilk görünüşte açık gelir
  let dirty = false;            // panel ayar alanlarında kaydedilmemiş değişiklik
  let mDirty = false;           // Ayarlar penceresindeki adres alanı

  const myFp = () => (snap && snap.identity && snap.identity.fp) || '';
  const isAdmin = () => !!(snap && snap.admin);

  // Panel genel notu (kısa süreli)
  function note(t) { say(R.note, t); }

  // ---------- Panel bölümü ----------
  function buildSec() {
    const det = el('details', 'lobi-sec');
    det.id = 'lobiSec';
    const sum = el('summary', 'lobi-sum');
    sum.appendChild(el('span', 'lobi-title', tr('Lobi')));
    R.badge = el('span', 'lobi-badge', tr('Kapalı'));
    sum.appendChild(R.badge);
    det.appendChild(sum);

    // Açık rıza anahtarı (varsayılan kapalı)
    const sw = el('label', 'lobi-check lobi-switch');
    R.toggle = el('input');
    R.toggle.type = 'checkbox';
    R.toggle.id = 'lobiVisible';
    R.toggle.setAttribute('role', 'switch');
    sw.append(R.toggle, doc.createTextNode(tr(' Çevrimiçi görün')));
    det.appendChild(sw);
    R.toggle.addEventListener('change', () => {
      if (R.toggle.checked) { R.toggle.checked = false; showConsent(true); return; }
      showConsent(false);
      cx('setConfig', { visible: false }).then(refresh);
    });

    // Rıza metni: yalnız açarken görünür
    R.consent = el('div', 'lobi-consent');
    R.consent.hidden = true;
    R.consent.appendChild(el('p', 'lobi-consent-text', CONSENT_TEXT));
    R.joinName = field(tr('Takma ad (2–20)'), 'lobiJoinName', tr('Takma adın'), 20);
    R.consent.appendChild(R.joinName.wrap);
    const cRow = el('div', 'chat-row');
    R.yes = btn(tr('Anladım, genel odaya katıl'), 'primary', () => {
      const name = R.joinName.input.value.trim();
      if (!name || !validName(name)) { note(tr('Takma ad 2–20 karakter olmalı: harf, rakam, _ . -')); R.joinName.input.focus(); return; }
      showConsent(false);
      // Oda bağlantısı yalnız "Arkadaşlara çevrimiçi" durumunda kurulur; katılmak bu durumu da seçer.
      window.dc.chatStore.decide({ presence: 'friends', remember: true })
        .then(() => cx('setConfig', { name, visible: true })).then(refresh).then(() => selectTab('chat', false));
    });
    const no = btn(tr('Vazgeç'), 'ghost', () => { showConsent(false); paint(); });
    cRow.append(R.yes, no);
    R.consent.appendChild(cRow);
    det.appendChild(R.consent);

    // Çevrimdışı / hata durumu
    R.offline = el('div', 'lobi-offline');
    R.offlineText = el('p', 'lobi-hint');
    R.retry = btn(tr('Yeniden dene'), 'ghost', onRetry);
    R.join = btn(tr('Genel odaya katıl'), 'primary', () => showConsent(true));
    R.offline.append(R.offlineText, R.join, R.retry);
    det.appendChild(R.offline);

    // Sekmeler: Liste / Genel oda
    R.tabBar = el('div', 'lobi-tabs');
    R.tabBar.setAttribute('role', 'tablist');
    const tabLabel = { list: tr('Liste'), chat: tr('Genel oda') };
    for (const key of TABS) {
      const b = el('button', 'lobi-tab', tabLabel[key]);
      b.type = 'button';
      b.id = 'lobiTab-' + key;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', 'lobiPan-' + key);
      b.addEventListener('click', () => selectTab(key, false));
      b.addEventListener('keydown', onTabKey);
      R_tab[key] = b;
      R.tabBar.appendChild(b);
    }
    det.appendChild(R.tabBar);

    // Liste sekmesi
    R_pan.list = el('div', 'lobi-pan');
    R_pan.list.id = 'lobiPan-list';
    R_pan.list.setAttribute('role', 'tabpanel');
    R_pan.list.setAttribute('aria-labelledby', 'lobiTab-list');
    R.count = el('div', 'lobi-hint');
    R.ul = el('ul', 'lobi-ul');
    R.ul.setAttribute('role', 'list');
    R.noUsers = el('p', 'lobi-hint', tr('Şu an kimse görünmüyor.'));
    R_pan.list.append(R.count, R.ul, R.noUsers);

    // Genel oda sekmesi
    R_pan.chat = el('div', 'lobi-pan');
    R_pan.chat.id = 'lobiPan-chat';
    R_pan.chat.setAttribute('role', 'tabpanel');
    R_pan.chat.setAttribute('aria-labelledby', 'lobiTab-chat');
    R.log = el('div', 'lobi-log');
    R.log.setAttribute('role', 'log');
    R.log.setAttribute('aria-live', 'polite');
    R.log.setAttribute('aria-label', tr('Genel oda mesajları'));
    R.logEmpty = el('p', 'lobi-hint', tr('Henüz mesaj yok.'));
    R.chatHint = el('p', 'lobi-hint', tr('Çevrimiçi olunca yazabilirsin.'));
    R.form = el('form', 'lobi-composer');
    R.form.noValidate = true;
    R.form.addEventListener('submit', onSend);
    R.input = el('input');
    R.input.type = 'text';
    R.input.maxLength = LIMIT.text;
    R.input.autocomplete = 'off';
    R.input.spellcheck = false;
    R.input.placeholder = tr('Genel odaya yaz…');
    R.input.setAttribute('aria-label', tr('Genel oda mesajı'));
    R.input.addEventListener('input', updCount);
    R.counter = el('span', 'lobi-count', '0/' + LIMIT.text);
    R.send = btn(tr('Gönder'), 'primary');
    R.send.type = 'submit';
    R.form.append(R.input, R.counter, R.send);
    R_pan.chat.append(R.log, R.logEmpty, R.chatHint, R.form);

    // Kısa notlar
    R.note = el('div', 'lobi-status');
    R.note.setAttribute('role', 'status');

    det.append(R_pan.list, R_pan.chat, R.note, buildBans(), buildSettings());
    selectTab('list', false);
    return det;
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

  function showConsent(on) {
    R.consent.hidden = !on;
    R.join.hidden = on;
    if (!on) return;
    if (!R.joinName.input.value) R.joinName.input.value = ((snap && snap.config) || {}).name || '';
    (R.joinName.input.value ? R.yes : R.joinName.input).focus();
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
    const bad = checkAddress(url) || (validName(name) ? null : tr('Takma ad 2–20 karakter olmalı: harf, rakam, _ . -'));
    if (bad) { say(R.saveMsg, bad); return; }
    cx('setConfig', { url, name, shareRoom: R.share.checked }).then((r) => {
      if (r === null || (r && r.ok === false)) { say(R.saveMsg, (r && r.msg) || tr('Kaydedilemedi.')); return; }
      dirty = false;
      say(R.saveMsg, tr('Kaydedildi.'));
      refresh();
    });
  }

  // Sekme seçimi (roving tabindex; ok tuşları ile gezinme)
  function selectTab(key, focus) {
    curTab = key;
    for (const k of TABS) {
      const on = k === key;
      R_tab[k].setAttribute('aria-selected', String(on));
      R_tab[k].tabIndex = on ? 0 : -1;
      R_pan[k].hidden = !on;
    }
    if (focus) R_tab[key].focus();
  }
  function onTabKey(e) {
    const i = TABS.indexOf(curTab);
    let j;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') j = (i + 1) % TABS.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = TABS.length - 1;
    else return;
    e.preventDefault();
    selectTab(TABS[j], true);
  }

  // ---------- Kullanıcı listesi ----------
  function renderList(users, admin, selfFp) {
    R.count.textContent = users.length ? users.length + tr(' kişi görünüyor') : '';
    R.noUsers.hidden = users.length > 0;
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
    b.append(dot, nm);
    if (self) b.appendChild(el('span', 'lobi-tag', tr('sen')));
    if (u.admin) b.appendChild(el('span', 'lobi-tag', tr('yönetici')));
    if (roomOk(u.room)) {
      const r = el('span', 'lobi-tag lobi-room', 'oda');
      r.title = tr('Oda adresi paylaşılıyor');
      b.appendChild(r);
    }
    const label = clipText(u.name, 20) + ', ' + (STATUS_TEXT[st] || tr('durum bilinmiyor')) + (self ? tr(', sen') : '');
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => toggleMenu(u, li, b));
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

  function buildMenu(u, self) {
    const menu = el('div', 'lobi-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', clipText(u.name, 20) + tr(' için işlemler'));
    menu.appendChild(mkItem(tr('Parmak izini kopyala'), () => {
      closeMenu(true);
      copyText(u.fp, tr('Parmak izi kopyalandı.'));
    }));
    if (!self && roomOk(u.room)) {
      menu.appendChild(mkItem(tr('Odasına katıl (adresi doldur)'), () => {
        closeMenu(true);
        joinRoom(u.room);
      }));
      menu.appendChild(el('p', 'lobi-hint', tr('Arkadaş ya da özel mesaj için ortak odaya gir: adres doldurulur, Katıl de.')));
    }
    if (isAdmin() && !self) {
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

  function toggleMenu(u, li, trig) {
    if (openMenu && openMenu.fp === u.fp) { closeMenu(true); return; }
    closeMenu(false);
    const menu = buildMenu(u, u.fp === myFp());
    li.appendChild(menu);
    trig.setAttribute('aria-expanded', 'true');
    openMenu = { fp: u.fp, li, trig, menu };
    const first = menu.querySelector('[role="menuitem"]');
    if (first) first.focus();
  }

  function closeMenu(refocus) {
    if (!openMenu) return;
    const m = openMenu;
    openMenu = null;
    m.menu.remove();
    m.trig.setAttribute('aria-expanded', 'false');
    if (refocus && m.trig.isConnected) m.trig.focus();
  }

  // Oda adresini bağlantı ekranına yazar; ekran açılamazsa adres panoya kopyalanır
  function joinRoom(room) {
    const addr = doc.getElementById('chatAddr');
    const connScr = panel && panel.querySelector('.chat-connscr');
    const gear = panel && panel.querySelector('button[aria-label="Bağlantı ayarları"]');
    if (!addr || !connScr) {
      copyText(room, tr('Adres panoya kopyalandı; sohbet bağlantı ekranında yapıştır.'));
      return;
    }
    addr.value = room;
    if (panel && panel.hidden && chatBtn) chatBtn.click();
    if (connScr.hidden && gear) gear.click();
    addr.focus();
    note(tr('Adres alana yazıldı; Katıl ile bağlan.'));
  }

  // ---------- Genel oda ----------
  function addLine(m) {
    if (!m || typeof m !== 'object') return;
    const line = el('div', 'lobi-line' + (m.self ? ' me' : ''));
    const t = el('span', 'lobi-t', fmtTime(m.ts));
    const n = el('span', 'lobi-n', clipText(m.name, 20));
    n.style.color = nameColor(m.fp || m.name);
    const x = el('span', 'lobi-x', clipText(m.text, LIMIT.text));
    line.append(t, n, x);
    R.log.appendChild(line);
    while (R.log.childElementCount > LIMIT.log) R.log.removeChild(R.log.firstElementChild);
    R.logEmpty.hidden = true;
    R.log.scrollTop = R.log.scrollHeight;
  }

  // Geçmiş yalnız ilk kez yüklenir (yeniden bağlanmada sunucu geçmişi tekrar yollar)
  function loadHistory(list) {
    if (logLoaded || !Array.isArray(list) || !list.length) return;
    logLoaded = true;
    for (const m of list) addLine(m);
  }

  function updCount() {
    R.counter.textContent = textLen(R.input.value) + '/' + LIMIT.text;
  }

  function onSend(e) {
    e.preventDefault();
    const t = R.input.value.trim();
    if (!t) return;
    if (textLen(t) > LIMIT.text) { note(errorText('size')); return; }
    R.input.value = '';
    updCount();
    cx('send', t).then((r) => {
      if (r === null || (r && r.ok === false)) {
        if (!R.input.value) R.input.value = t;
        updCount();
        note((r && r.msg) || errorText(r && r.code));
      }
    });
  }

  // ---------- Olaylar ----------
  function onEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    if (ev.type === 'chat' && ev.msg) addLine(ev.msg);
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
      paint();
      paintModal();
    });
  }

  function paint() {
    if (!R.badge) return;
    const s = snap || {};
    const cfg = s.config || {};
    const st = s.state || { status: 'off' };
    const status = CONN_STATES.indexOf(st.status) >= 0 ? st.status : 'off';
    const users = sortUsers(s.users);
    const idn = s.identity || {};

    R.badge.textContent = badgeText(status, users.length);
    R.badge.className = 'lobi-badge ' + status;
    if (R.consent.hidden) R.toggle.checked = !!cfg.visible;

    // Çevrimdışı / hata
    const err = status === 'error';
    const off = status === 'off';
    R.offline.hidden = !(off || err);
    if (err) {
      R.offlineText.textContent = ERR_UNREACH + (st.error ? ' (' + clipText(st.error, 160) + ')' : '');
    } else if (off) {
      R.offlineText.textContent = !cfg.url
        ? tr('Lobi adresi girilmedi. Aşağıdaki Ayarlar bölümünden adresi yaz.')
        : cfg.visible && s.blocked
          ? tr('Genel oda için Ayarlar > Sohbet’ten durumunu "Arkadaşlara çevrimiçi ol" yap.')
          : tr('Herkes aynı genel odada buluşur; adres ya da parola gerekmez.');
    }
    R.retry.hidden = !err;
    R.join.hidden = !off || cfg.visible === true || !cfg.url || !R.consent.hidden;
    if (cfg.url && !openedOnce) { openedOnce = true; doc.getElementById('lobiSec').open = true; }

    // Genel oda girişi yalnız çevrimiçiyken açık
    const on = status === 'online';
    R.input.disabled = !on;
    R.send.disabled = !on;
    R.chatHint.hidden = on;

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
    loadHistory(s.history);
    R.logEmpty.hidden = R.log.childElementCount > 0;
  }

  // ---------- Ayarlar penceresindeki Lobi bölümü ----------
  let R_m = null;   // { sec, url, msg }

  function buildModalSec() {
    const sec = el('details', 'lobi-set lobi-set-modal');
    sec.id = 'lobiSettingsSec';
    sec.open = true;
    sec.appendChild(el('summary', 'lobi-sum2', tr('Lobi')));
    sec.appendChild(el('p', 'lobi-hint', tr('Lobi adresi boşsa Lobi kapalıdır. Çevrimiçi görünmek için sohbet panelindeki Lobi bölümünü kullan.')));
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

  // ---------- Başlangıç ----------
  function ensurePanel() {
    if (!panel || !R.sec) return;
    if (R.sec.parentNode === panel) return;
    const note0 = panel.querySelector(':scope > .chat-note');
    if (note0) panel.insertBefore(R.sec, note0);
    else panel.appendChild(R.sec);
  }

  // Kullanıcı menüsü dışına tıklanınca kapanır
  doc.addEventListener('click', (e) => {
    if (openMenu && !openMenu.li.contains(e.target)) closeMenu(false);
  });

  function init() {
    if (panel) {
      R.sec = buildSec();
      ensurePanel();
      // Sohbet paneli yeniden kurulursa bölümü yeniden ekle
      new MutationObserver(ensurePanel).observe(panel, { childList: true });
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
