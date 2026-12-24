/* Sohbet paneli (grup, özel mesaj, titreşim, sunucu/tünel yönetimi).
 * renderer.js'ten sonra yüklenir; yalnız window.dc.chat (preload) üzerinden konuşur.
 * Tüm metinler textContent / createElement ile yazılır; innerHTML KULLANILMAZ.
 */
(function () {
  'use strict';

  // ---------- Sabitler ----------
  const api = window.dc && window.dc.chat;
  const chatBtn = document.getElementById('chatBtn');
  const badgeEl = document.getElementById('chatBadge');
  const panel = document.getElementById('chatPanel');
  const body = document.getElementById('consoleBody');
  if (!chatBtn || !panel || !body) return;
  // Sohbet deposu köprüsü (yoksa aşağıdaki kalıcılık çağrıları hiç yapılmaz: eski davranış)
  const store = window.dc && window.dc.chatStore;
  const storeOn = !!store;

  const LS = {
    open: 'dc.chat.open',
    name: 'dc.chat.name',
    address: 'dc.chat.address',
    nudgeOff: 'dc.chat.nudgeOff'
  };
  const GROUP = 'genel';
  const MAX_LOG = 300;      // sekme başına en çok mesaj
  const MAX_TEXT = 500;     // sunucu sınırıyla aynı
  const NUDGE_WAIT = 10;    // sn; sunucu gönderen başına 10 sn bekletir
  // Ad kuralı (sunucu da doğrular): 2-20 karakter, harf/rakam/_ . -
  const NAME_RE = /^[\p{L}\p{N}_.\-]{2,20}$/u;
  const SAFE_WARN = tr('Mesajlar uçtan uca şifreli DEĞİL; sunucuyu çalıştıran kişi ve tünel sağlayıcısı (Cloudflare) görebilir. ');
  const SAFE_NOTE = tr('Sunucu kapanınca her şey silinir; mesajlar diske yazılmaz. Yazı, resim, dosya ve ses taşınır; komut taşınmaz. Dosyayı ancak sen isteyince indirir. ') +
    tr('Şifreyi yalnızca güvendiğin kişilerle paylaş.');
  const GUIDE_TEXT = tr('cloudflared.exe bulunamadı. Resmi kaynak: github.com/cloudflare/cloudflared/releases. ') +
    tr('Dosyayı indirdikten sonra SHA-256 özetini hesapla, (yayımlanmışsa) resmi özetle karşılaştır ve ') +
    tr("'cloudflared.exe seç' ile seç. Uygulama tüneli kendisi indirmez.");
  const CODE_TEXT = {
    auth: tr('Kimlik doğrulanamadı.'),
    locked: tr('Çok fazla hatalı deneme; bir süre bekle.'),
    blocked: tr('Bu adres geçici olarak engellendi.'),
    full: tr('Sunucu dolu.'),
    name: tr('Bu ad kullanılamaz ya da kullanımda.'),
    nouser: tr('Kullanıcı bulunamadı.'),
    rate: tr('Çok hızlı gönderiyorsun; biraz bekle.'),
    cooldown: tr('Titreşim için biraz bekle.'),
    key: tr('Oturum geçersiz; yeniden katıl.'),
    format: tr('Geçersiz istek.'),
    size: tr('Mesaj çok uzun (en fazla 500 karakter).')
  };
  const TUN_TEXT = {
    none: tr('Tünel kapalı'),
    ready: tr('Tünel hazır (henüz açılmadı)'),
    starting: tr('Tünel başlatılıyor…'),
    up: tr('Tünel açık'),
    error: tr('Tünel hatası')
  };
  const UNSUP_TEXT = tr('Bu platformda otomatik tünel kurulumu desteklenmiyor; sohbet yalnızca yerel/aynı ağ modunda açıldı.');
  const PHASE_TEXT = { download: tr('İndiriliyor'), verify: tr('Doğrulanıyor'), install: tr('Kuruluyor'), done: tr('Tamamlandı') };
  const FRIEND_NOTE = tr('Çevrimiçi durum yalnızca aynı odaya (sunucuya) bağlıyken görünür; merkezî sunucu yok, ') +
    tr('adres her açılışta değişir. Arkadaş listesi yalnızca bu bilgisayarda durur.');
  const EMPTY = {
    server: { running: false, starting: false, clients: 0, lanUrls: [] },
    tunnel: { status: 'none' },
    client: { status: 'off', users: [], peers: [] },
    friends: [],
    blocked: [],
    requests: { incoming: [], outgoing: [] }
  };

  // ---------- Yardımcılar ----------
  const reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const portraitMq = window.matchMedia ? window.matchMedia('(orientation: portrait)') : null;
  const reduced = () => !!(reduceMq && reduceMq.matches);

  function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* yok say */ } }
  function nudgeOff() { return lsGet(LS.nudgeOff) === '1'; }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }

  function btn(label, cls, onClick) {
    const b = el('button', 'btn sm' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.dataset.label = label;
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  function iconBtn(label, title, onClick) {
    const b = el('button', 'btn icon sm', label);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', onClick);
    return b;
  }

  // Etiket + kontrol (kontrol id'si ile ilişkilendirilir)
  function field(text, forId, control) {
    const w = el('div', 'chat-field');
    const l = el('label', 'chat-flabel', text);
    l.htmlFor = forId;
    w.append(l, control);
    return w;
  }

  // Anahtar: değer satırı (etiket solda, düğümler sağda)
  function kv(label, ...nodes) {
    const w = el('div', 'chat-kv');
    w.appendChild(el('span', 'chat-flabel', label));
    const r = el('div', 'chat-row');
    r.append(...nodes);
    w.appendChild(r);
    return w;
  }

  function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function fmtSize(n) {
    if (!n) return '—';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  // Ad karşılaştırması: büyük/küçük harf duyarsız (Türkçe locale ile)
  const lc = (s) => String(s || '').toLocaleLowerCase('tr');

  // Kısaltılmış parmak izi (tam hali title'da)
  function fpShort(fp) {
    const s = String(fp || '');
    return s ? s.slice(0, 4) + '-' + s.slice(4, 8) + '...' : '';
  }

  // Odak anahtarı (data-fk) olan öğenin odağını yeniden kurulumdan sonra geri ver
  function keepFocus(root, fn) {
    const a = document.activeElement;
    const key = a && a.dataset && a.dataset.fk && root.contains(a) ? a.dataset.fk : null;
    fn();
    if (key) {
      const n = Array.from(root.querySelectorAll('[data-fk]')).find((x) => x.dataset.fk === key);
      if (n) n.focus();
    }
  }

  // Ham IPC/Electron hata metnini anlaşılır Türkçeye çevirir ("Error invoking remote method ..." gösterilmez).
  function friendlyErr(e) {
    const raw = String((e && e.message) || e || '');
    if (/Cannot find module/i.test(raw)) return tr('Sohbet bileşeni bu sürümde eksik. Uygulamayı güncelleyin ya da yeniden derleyin.');
    const m = raw.match(/Error invoking remote method '[^']*':\s*(?:Error:\s*)?([^\n]*)/);
    return (m ? m[1] : raw) || tr('İşlem başarısız.');
  }

  // Çağrıyı Promise'e sarar; hata olsa bile {ok,error} biçiminde döner.
  function callApi(name, ...args) {
    let p;
    try {
      p = api && typeof api[name] === 'function'
        ? api[name](...args)
        : Promise.resolve({ ok: false, error: tr('Sohbet kullanılamıyor.') });
    } catch (e) {
      p = Promise.resolve({ ok: false, error: friendlyErr(e) });
    }
    return Promise.resolve(p).then(
      (r) => r || { ok: false, error: tr('Boş yanıt.') },
      (e) => ({ ok: false, error: friendlyErr(e) })
    );
  }

  // Hata bilgisini çıkarır: {ok:false,error:'metin'} ya da {error:{code,text,retry}}
  function errOf(r) {
    const e = r && r.error;
    if (e && typeof e === 'object') {
      return { code: e.code || r.code || '', text: e.text || e.message || '', retry: Number(e.retry || r.retry) || 0 };
    }
    return {
      code: (r && r.code) || '',
      text: typeof e === 'string' && e ? e : tr('İşlem başarısız.'),
      retry: Number(r && r.retry) || 0
    };
  }

  // Durum yanıtını normalize eder (ChatState ya da {state: ChatState})
  function normState(r) {
    if (!r || typeof r !== 'object') return null;
    if (r.state && typeof r.state === 'object' && (r.state.server || r.state.client)) return r.state;
    if (r.server || r.client) return r;
    return null;
  }

  // ---------- Durum ----------
  let st = null;               // ChatState (sunucudan)
  let view = 'connect';        // özel oda sayfası: 'connect' | 'talk'
  let page = window.dc && window.dc.lobi ? 'public' : 'private'; // 'public' (ortak genel oda) | 'private' | 'settings'
  let channels = null;         // özel kanal arayüzü (channel-ui.js)
  let channelId = '+';
  let settingsReturn = page;   // ayarlar kapanınca dönülecek sayfa
  let publicUnread = 0;        // genel odada okunmamış mesaj
  let talkShown = false;       // sohbet ekranı DOM'da görünür mü (renderAll'da güncellenir)
  let isOpen = false;
  let closeTimer = 0;
  let activeTab = GROUP;
  const tabs = new Map();      // id -> {id, kind:'group'|'pm', peer, unread}
  const logs = new Map();      // id -> [{kind:'msg'|'sys'|'nudge'|'err', from, text, ts, self}]
  const mutes = new Map();     // küçük harf ad -> görünen ad
  const refs = {};
  let attach = null; // ek gönderme (chat-attach-ui.js)
  let tunInfo = null;          // tunnelInfo() sonucu
  let nudgeUntil = 0;
  let nudgeTimer = 0;
  let shakeTimer = 0;
  let openBusy = false;        // "Sohbeti aç" akışı sürüyor
  let dlgBusy = false;         // tünel kurulum penceresinde indirme sürüyor
  let dlgInfo = null;          // tunnelInstallInfo() sonucu (pencere açıkken)
  let dlgReturn = null;        // pencere açılmadan önceki odak

  tabs.set(GROUP, { id: GROUP, kind: 'group', peer: '', unread: 0 });
  logs.set(GROUP, []);

  const S = () => st || EMPTY;
  function ensureSt() {
    if (!st) st = JSON.parse(JSON.stringify(EMPTY));
    return st;
  }
  const me = () => (S().client && S().client.name) || '';
  const isMe = (n) => !!n && lc(n) === lc(me());
  const isMuted = (n) => mutes.has(lc(n));
  // Çevrimiçi durumu (chatStore.prefs.presence): friends | hidden | offline | null
  const presenceVal = () => (storePrefs && storePrefs.presence) || null;
  const isOffline = () => presenceVal() === 'offline';
  const csu = () => window.DCChatStoreUI || null;

  // ---------- Sohbet deposu (window.dc.chatStore) ----------
  // Kalıcı konuşmalar: 'room:<sahip>' (oda) ve 'pm:<ad>' (özel mesaj). Genel (Lobi) sohbet burada YOK.
  const ROOM_LOCAL = 'room:yerel';
  const HIDDEN_NOTE = tr('Çevrimdışı görün açık: odadakiler seni yine görür (oda protokolü gereği).');
  const OFFLINE_HINT = tr('Çevrimdışısın: Ayarlar > Sohbet’ten durumunu değiştir');
  const FRIEND_STAT_TTL = 180000; // arkadaş durumu: 3 dk veri gelmezse satır kalkar
  const convBytes = new Map();    // konuşma id -> gerçek bayt (sağ tık onayındaki boyut için)
  const frStat = new Map();       // arkadaş fp -> {name, sess, np, at} (sohbetteki durum satırı)
  let sessState = null;           // chatSession: {totalMs, currentMs, online}
  let forgetId = '';              // geçmişi silinecek sekmenin id'si (onay penceresi açıkken)
  let forgetReturn = null;        // onay penceresi kapanınca odak buraya döner
  let menuEl = null;              // açık sekme bağlam menüsü
  let menuReturn = null;          // menü kapanınca odak buraya döner
  let groupConv = ROOM_LOCAL;   // GROUP sekmesinin bağlı olduğu oda konuşması
  let storeUnread = new Map();  // sekmesi olmayan konuşmaların okunmamış sayısı (rozete dahil)
  let storeHist = {};           // son bilinen geçmiş haritası (yalnız yükleme için)
  let seenConvs = new Set();    // son durumda görülen konuşma id'leri (silineni anlamak için)
  let storePrefs = null;        // son bilinen çevrimiçi tercihi
  let hiddenNoted = false;      // gizli mod bilgi satırı oturumda bir kez yazılır

  // Depo çağrısı: her zaman Promise (ya da köprü yoksa null); hata yutulur
  function storeCall(name, ...args) {
    if (!store || typeof store[name] !== 'function') return null;
    try {
      return Promise.resolve(store[name](...args)).then((r) => r || null, () => null);
    } catch (_) {
      return null;
    }
  }

  function roomConvId() {
    const o = (S().client || {}).owner;
    return o ? 'room:' + String(o) : ROOM_LOCAL;
  }

  function roomLabel() {
    const o = (S().client || {}).owner;
    if (!o) return tr('Oda');
    const p = peersArr().find((x) => x.fp === o);
    return (p && typeof p.name === 'string' && p.name) || tr('Oda');
  }

  const convOf = (t) => (t.id === GROUP ? groupConv : t.id);
  const labelOf = (t) => (t.kind === 'pm' ? t.peer : roomLabel());

  // Okunmamışı sıfırlar; yalnız değer varsa depoya bildirir
  function resetUnread(t) {
    if (!t) return;
    const had = t.unread > 0;
    t.unread = 0;
    if (had && storeOn) storeCall('clearUnread', convOf(t));
  }

  function keyOf(e) {
    return [e.kind || '', e.ts || 0, e.from || '', e.text || ''].join('|');
  }

  // Depodaki mesajları günlük biçimine çevirir (bozuk kayıtlar düşer)
  function histEntries(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((m) => m && typeof m === 'object' && typeof m.text === 'string')
      .map((m) => ({ kind: 'msg', from: String(m.from || ''), text: m.text, ts: Number(m.ts) || 0, self: !!m.self }));
  }

  // Geçmiş + bellekteki satırlar; yinelenenler atılır, zamana göre sıralanır, MAX_LOG'a kırpılır
  function mergeLogs(hist, cur) {
    const seen = new Set(hist.map(keyOf));
    const all = hist.concat(cur.filter((e) => !seen.has(keyOf(e))));
    all.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    return all.slice(-MAX_LOG);
  }

  function loadHistInto(id) {
    if (!tabs.has(id)) return;
    const conv = id === GROUP ? groupConv : id;
    logs.set(id, mergeLogs(histEntries(storeHist[conv]), logs.get(id) || []));
  }

  function persistEntry(t, e) {
    storeCall('append', convOf(t), { kind: t.kind === 'pm' ? 'pm' : 'room', label: labelOf(t) },
      { from: e.from, text: e.text, ts: e.ts, self: !!e.self });
  }

  // Oda sahibi belli olunca (ya da değişince) GROUP sekmesini o odanın konuşmasına bağlar
  function bindGroup() {
    if (!storeOn) return;
    const id = roomConvId();
    if (id === groupConv) return;
    const t = tabs.get(GROUP);
    const prev = groupConv;
    if (t) {
      if (t.unread > 0) storeUnread.set(prev, t.unread);
      else storeUnread.delete(prev);
    }
    groupConv = id;
    if (t) {
      t.unread = storeUnread.get(id) || 0;
      storeUnread.delete(id);
    }
    loadHistInto(GROUP);
    renderTabs();
    if (talkShown && activeTab === GROUP) renderLog();
  }

  // Depodan silinmiş konuşmanın ekrandaki kopyası temizlenir
  function forgetConv(id) {
    storeUnread.delete(id);
    const gone = id === groupConv ? GROUP : (tabs.has(id) ? id : null);
    if (!gone) return;
    const t = tabs.get(gone);
    t.unread = 0;
    logs.set(gone, []);
    if (talkShown && activeTab === gone) renderLog();
  }

  // Depo durumunu uygular. first: açılış (PM sekmeleri açılır, okunmamışlar tabs'a yüklenir)
  function applyStoreState(s, first) {
    if (!storeOn || !s || typeof s !== 'object' || !Array.isArray(s.convs)) return;
    const prevPres = presenceVal();
    storePrefs = s.prefs && typeof s.prefs === 'object' ? s.prefs : null;
    storeHist = s.history && typeof s.history === 'object' ? s.history : {};
    const convs = s.convs.filter((c) => c && typeof c.id === 'string');
    const ids = new Set(convs.map((c) => c.id));
    for (const id of seenConvs) if (!ids.has(id)) forgetConv(id);
    seenConvs = ids;
    convBytes.clear();
    for (const c of convs) convBytes.set(c.id, Math.max(0, Number(c.bytes) || 0));
    for (const c of convs) {
      const n = Math.max(0, Math.floor(Number(c.unread)) || 0);
      if (first && c.kind === 'pm' && typeof c.label === 'string' && 'pm:' + lc(c.label) === c.id) {
        const tid = ensureTab(c.label, true);
        if (tid) tabs.get(tid).unread = n;
        continue;
      }
      if (first && c.id === groupConv) {
        const g = tabs.get(GROUP);
        if (g) g.unread = n;
        loadHistInto(GROUP);
        continue;
      }
      const live = c.kind === 'pm' ? tabs.has(c.id) : c.id === groupConv;
      if (live) continue;
      if (n > 0) storeUnread.set(c.id, n);
      else storeUnread.delete(c.id);
    }
    renderTabs();
    // Çevrimiçi durumu değişti (ör. Çevrimdışı ol): bağlantı ekranı ve üst şerit yeniden çizilir
    if (presenceVal() !== prevPres) renderAll();
    if (first && isOpen && talkShown) renderLog();
  }

  function refreshStore(first) {
    const p = storeCall('get');
    if (!p) return Promise.resolve();
    return p.then((r) => { if (r && r.ok) applyStoreState(r.state, !!first); });
  }

  function onStoreEvent(ev) {
    if (ev && typeof ev === 'object' && ev.state) applyStoreState(ev.state, false);
  }

  // Arkadaş/istek/engel/eş verisi: eksik ya da bozuk alanlara karşı savunmacı okuma
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const friendsArr = () => arr(S().friends).filter((f) => typeof f.fp === 'string');
  const blockedArr = () => arr(S().blocked).filter((b) => typeof b.fp === 'string');
  const peersArr = () => arr((S().client || {}).peers).filter((p) => typeof p.name === 'string');
  const reqArr = (kind) => arr((S().requests || {})[kind]).filter((x) => typeof x.fp === 'string');
  const blockedHas = (fp) => blockedArr().some((b) => b.fp === fp);
  const outHas = (fp) => reqArr('outgoing').some((x) => x.fp === fp);
  const peerByName = (name) => peersArr().find((p) => lc(p.name) === lc(name)) || null;
  const normFrom = (f) => (f && typeof f === 'object'
    ? { name: String(f.name || ''), fp: String(f.fp || '') }
    : { name: String(f || ''), fp: '' });

  // ---------- Panel iskeleti (bir kez kurulur; güncellemeler değer/etiket ile yapılır) ----------
  function build() {
    panel.textContent = '';
    panel.setAttribute('aria-label', tr('Sohbet'));

    const look = window.DCChatLook.create(panel);

    // Üst çubuk
    const head = el('div', 'chat-head');
    head.appendChild(el('span', 'chat-title', tr('Sohbet')));
    refs.connInfo = el('span', 'chat-conninfo');
    refs.gear = iconBtn('⚙', tr('Sohbet ayarları'), toggleSettings);
    refs.close = iconBtn('✕', tr('Paneli kapat'), () => closePanel());
    head.append(refs.connInfo, look.maxButton, refs.gear, refs.close);

    refs.tabs = el('div', 'chat-tabs');
    refs.tabs.setAttribute('role', 'tablist');
    refs.tabs.setAttribute('aria-label', tr('Sohbet sekmeleri'));
    refs.tabs.addEventListener('keydown', onTabKey);

    refs.name = buildNameInput();
    refs.dlg = buildDialog();
    refs.connScr = el('div', 'chat-screen chat-connscr');
    refs.backToTalk = btn(tr('← Sohbete dön'), 'primary', onRoomInfo);
    refs.connScr.append(refs.backToTalk, el('p', 'chat-note', SAFE_WARN), buildOpen(), buildJoin(), buildAdvanced(), el('p', 'chat-hint', SAFE_NOTE));

    refs.talkScr = buildTalk();
    refs.talkScr.hidden = true;

    refs.publicScr = el('div', 'chat-screen chat-publicscr'); // içini lobby-ui.js doldurur
    refs.chanScr = el('div', 'chat-screen chat-chanscr');     // özel kanallar: channel-ui.js doldurur
    refs.setScr = el('div', 'chat-screen chat-setscr');
    refs.setScr.append(btn(tr('← Sohbete dön'), 'ghost', toggleSettings), look.section, buildNudgeSetting());

    panel.append(look.grip, head, refs.tabs, refs.publicScr, refs.chanScr, refs.connScr, refs.talkScr, refs.setScr, refs.dlg, buildForget());
  }

  function buildNudgeSetting() {
    const sec = el('section', 'chat-sec');
    const label = el('label', 'chat-check');
    refs.gmute = el('input');
    refs.gmute.type = 'checkbox';
    refs.gmute.addEventListener('change', () => lsSet(LS.nudgeOff, refs.gmute.checked ? '1' : '0'));
    label.append(refs.gmute, document.createTextNode(tr(' Titreşimleri sessize al')));
    sec.append(el('h3', 'chat-h', tr('Özel oda')), label);
    return sec;
  }

  // ---------- Sayfalar: genel oda, özel oda, ayarlar ----------
  function showPage(next, id) {
    page = next;
    if (id !== undefined) channelId = id;
    if (page === 'public') publicUnread = 0;
    renderAll();
  }

  function toggleSettings() {
    if (page === 'settings') { showPage(settingsReturn); return; }
    settingsReturn = page;
    showPage('settings');
  }

  // Genel oda (lobby-ui.js) bu köprüyle panele yerleşir.
  window.DCChatPanel = {
    // Özel kanallar: { host(öğe), tabs() -> [{id,label,unread}], show(id), info(id) }. '+' kanal açma ve katılma sayfasıdır.
    attachChannels(c) { channels = c; c.host(refs.chanScr); renderAll(); },
    channelsChanged: () => renderAll(),
    showChannel(id) {
      if (!isOpen) setOpen(true, false);
      showPage(id === null ? 'public' : 'channel', id === null ? undefined : id);
    },
    channelVisible: (id) => isOpen && page === 'channel' && channelId === id,
    showOwnRoom() { view = 'connect'; showPage('private'); },
    publicHost: () => refs.publicScr,
    settingsHost: () => refs.setScr,
    setStatus(text) { refs.publicStatus = text; refs.connInfo.textContent = connInfoText(); },
    // Genel odaya mesaj geldi; ekranda değilse okunmamış sayılır
    publicMessage() {
      if (isOpen && page === 'public') return;
      publicUnread++;
      renderTabs();
    },
    openPrivate(address) {
      refs.addr.value = address;
      view = 'connect';
      if (!isOpen) setOpen(true, false);
      showPage('private');
      refs.pass.input.focus();
    },
    buzz,
  };

  function pwRow(id, readonly) {
    const row = el('div', 'chat-pwrow');
    const input = el('input');
    input.type = 'password';
    input.id = id;
    input.autocomplete = 'off';
    input.spellcheck = false;
    if (readonly) input.readOnly = true;
    const t = btn(tr('Göster'), 'ghost');
    t.setAttribute('aria-pressed', 'false');
    t.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      t.textContent = show ? tr('Gizle') : tr('Göster');
      t.dataset.label = t.textContent;
      t.setAttribute('aria-pressed', String(show));
    });
    row.append(input, t);
    return { row, input, toggle: t };
  }

  function buildJoin() {
    const sec = el('form', 'chat-sec');
    sec.noValidate = true;
    sec.addEventListener('submit', onJoin);
    sec.appendChild(el('h3', 'chat-h', tr('Bir odaya katıl')));

    refs.addr = el('input');
    refs.addr.type = 'text';
    refs.addr.id = 'chatAddr';
    refs.addr.autocomplete = 'off';
    refs.addr.spellcheck = false;
    refs.addr.maxLength = 300;
    refs.addr.placeholder = tr('ws://192.168.1.5:7070 veya https://…');

    refs.pass = pwRow('chatPass', false);

    refs.joinBtn = btn(tr('Katıl'), 'primary');
    refs.joinBtn.type = 'submit';
    refs.leaveBtn = btn(tr('Ayrıl'), 'ghost', onLeave);
    refs.connMsg = el('div', 'chat-status');
    refs.connMsg.setAttribute('role', 'status');

    const row = el('div', 'chat-row');
    row.append(refs.joinBtn, refs.leaveBtn);
    sec.append(
      field(tr('Adres'), 'chatAddr', refs.addr),
      field(tr('Parola'), 'chatPass', refs.pass.row),
      row,
      refs.connMsg
    );
    return sec;
  }

  function buildOwner() {
    const sec = el('div', 'chat-sec');
    sec.appendChild(el('h3', 'chat-h', tr('Sunucu sahibi')));

    refs.srvBtn = btn(tr('Sunucuyu başlat'), 'primary', onSrvToggle);
    refs.lan = el('input');
    refs.lan.type = 'checkbox';
    refs.lan.id = 'chatLan';
    const lanLabel = el('label', 'chat-check');
    lanLabel.htmlFor = 'chatLan';
    lanLabel.append(refs.lan, document.createTextNode(tr(' Aynı ağdaki cihazlar da katılsın (LAN)')));
    const lanNote = el('div', 'chat-hint', tr('Açıksa aynı Wi-Fi/ağdaki herkes parolayla katılabilir. Varsayılan kapalı.'));
    refs.srvClients = el('div', 'chat-hint');
    refs.srvMsg = el('div', 'chat-status');
    refs.srvMsg.setAttribute('role', 'status');

    const r1 = el('div', 'chat-row');
    r1.appendChild(refs.srvBtn);
    sec.append(r1, lanLabel, lanNote, refs.srvClients, refs.srvMsg);

    // Sunucu çalışırken görünen bilgiler
    refs.srvInfo = el('div', 'chat-srvinfo');
    refs.srvInfo.hidden = true;
    refs.localUrl = el('span', 'chat-code');
    refs.lanList = el('ul', 'chat-ul');
    refs.lanList.setAttribute('aria-label', tr('LAN adresleri'));
    refs.pw = pwRow('chatOwnerPw', true);
    refs.pwCopy = btn(tr('Kopyala'), 'ghost', () => copyText(refs.pw.input.value, refs.pwCopy));
    refs.pw.row.appendChild(refs.pwCopy);

    refs.joinUrl = el('input');
    refs.joinUrl.type = 'text';
    refs.joinUrl.readOnly = true;
    refs.joinUrl.spellcheck = false;
    refs.joinUrl.id = 'chatJoinUrl';
    refs.joinUrl.setAttribute('aria-label', tr('Katılım bağlantısı'));
    refs.joinCopy = btn(tr('Kopyala'), 'ghost', () => copyText(refs.joinUrl.value, refs.joinCopy));
    refs.joinRow = el('div', 'chat-pwrow');
    refs.joinRow.append(refs.joinUrl, refs.joinCopy);
    refs.noTunnel = el('div', 'chat-hint', tr('Dış bağlantı (tünel) kapalı: yalnızca yerel ağdaki cihazlar katılabilir.'));
    refs.joinNote = el('div', 'chat-hint', tr('Adres her açılışta değişir; her yeni açılışta yeni katılım bağlantısı oluşur.'));

    refs.srvInfo.append(
      kv(tr('Yerel adres'), refs.localUrl),
      el('div', 'chat-flabel', tr('LAN adresleri')),
      refs.lanList,
      kv(tr('Parola'), refs.pw.row),
      el('div', 'chat-flabel', tr('Katılım bağlantısı (tünel)')),
      refs.joinRow,
      refs.joinNote,
      refs.noTunnel
    );
    sec.appendChild(refs.srvInfo);
    return sec;
  }

  function buildTunnel() {
    const sec = el('div', 'chat-sec');
    sec.appendChild(el('h3', 'chat-h', tr('Dış erişim (Cloudflare tüneli)')));

    refs.tunStatus = el('div', 'chat-status');
    refs.tunGuide = el('div', 'chat-hint', GUIDE_TEXT);

    refs.tunInfo = el('div', 'chat-srvinfo');
    refs.tunPath = el('span', 'chat-code');
    refs.tunSize = el('span', 'chat-hint');
    refs.tunVer = el('span', 'chat-hint');
    refs.tunHash = el('span', 'chat-code');
    refs.tunHashCopy = btn(tr('Kopyala'), 'ghost', () => copyText(tunInfo && tunInfo.sha256, refs.tunHashCopy));
    refs.tunInfo.append(
      kv(tr('Dosya'), refs.tunPath),
      kv(tr('Boyut'), refs.tunSize),
      refs.tunVer,
      kv('SHA-256', refs.tunHash, refs.tunHashCopy)
    );
    refs.tunInfo.hidden = true;

    refs.tunPick = btn(tr('cloudflared.exe seç'), '', onPick);
    refs.tunToggle = btn(tr('Tüneli aç'), 'primary', onTunToggle);
    const row = el('div', 'chat-row');
    row.append(refs.tunPick, refs.tunToggle);

    refs.tunConfirm = el('div', 'chat-confirm');
    refs.tunConfirm.hidden = true;
    refs.tunConfirmText = el('div', 'chat-warn');
    refs.tunConfirmOk = btn(tr('Onayla ve tüneli aç'), 'primary', onTunConfirm);
    refs.tunConfirmNo = btn(tr('Vazgeç'), 'ghost', () => {
      refs.tunConfirm.hidden = true;
      refs.tunToggle.focus();
    });
    const crow = el('div', 'chat-row');
    crow.append(refs.tunConfirmOk, refs.tunConfirmNo);
    refs.tunConfirm.append(refs.tunConfirmText, crow);

    sec.append(refs.tunStatus, refs.tunGuide, refs.tunInfo, row, refs.tunConfirm);
    return sec;
  }

  // Ad alanı: "Sohbeti aç" ve elle katılım aynı alanı kullanır
  function buildNameInput() {
    const n = el('input');
    n.type = 'text';
    n.id = 'chatName';
    n.autocomplete = 'off';
    n.spellcheck = false;
    n.maxLength = 20;
    n.placeholder = tr('Ad (2-20 karakter)');
    n.value = lsGet(LS.name) || '';
    return n;
  }

  // Bağlantı ekranının en üstü: birincil "Sohbeti aç" ve "Yalnızca yerel aç"
  function buildOpen() {
    const sec = el('form', 'chat-sec chat-open');
    sec.noValidate = true;
    sec.addEventListener('submit', onOpenNet);
    sec.appendChild(el('h3', 'chat-h', tr('Kendi odanı aç')));

    refs.openNet = btn(tr('🌐 Sohbeti aç (internet)'), 'primary');
    refs.openNet.type = 'submit';
    refs.openLocal = btn(tr('Yalnızca yerel aç'), 'ghost', onOpenLocal);
    refs.openMsg = el('div', 'chat-status');
    refs.openMsg.setAttribute('role', 'status');

    const row = el('div', 'chat-row');
    row.append(refs.openNet, refs.openLocal);
    sec.append(
      field(tr('Kullanıcı adı'), 'chatName', refs.name),
      row,
      refs.openMsg,
      el('div', 'chat-hint', tr('İnternet modu Cloudflare tüneli kullanır. Tünel programı ilk kullanımda indirilir ve onayın olmadan indirilmez.'))
    );
    return sec;
  }

  // Tünel kurulum onay penceresi (panel içinde, role=dialog, odak tuzaklı)
  function buildDialog() {
    const d = el('div', 'chat-modal');
    d.hidden = true;
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    d.setAttribute('aria-labelledby', 'chatDlgTitle');
    d.addEventListener('keydown', onDlgKey);

    const card = el('div', 'chat-modalcard');
    refs.dlgCard = card;
    const title = el('h3', 'chat-dtitle', tr('Tünel programı indirilsin mi?'));
    title.id = 'chatDlgTitle';

    refs.dWhat = el('span', 'chat-code');
    refs.dSrc = el('span', 'chat-code');
    refs.dSize = el('span', 'chat-code');
    refs.dHash = el('span', 'chat-code');
    refs.dHashCopy = btn(tr('Kopyala'), 'ghost', () => copyText(refs.dHash.textContent, refs.dHashCopy));
    refs.dDest = el('span', 'chat-code');

    refs.dProg = el('div', 'chat-progress');
    refs.dProg.hidden = true;
    refs.dProg.setAttribute('role', 'progressbar');
    refs.dProg.setAttribute('aria-label', tr('İndirme ilerlemesi'));
    refs.dProg.setAttribute('aria-valuemin', '0');
    refs.dProg.setAttribute('aria-valuemax', '100');
    refs.dPfill = el('div', 'chat-pfill');
    refs.dProg.appendChild(refs.dPfill);
    refs.dProgTxt = el('div', 'chat-hint');

    refs.dMsg = el('div', 'chat-status');
    refs.dMsg.setAttribute('role', 'status');

    refs.dInstall = btn(tr('İndir ve kur'), 'primary', onInstallClick);
    refs.dCancel = btn(tr('Vazgeç (yalnızca yerel)'), 'ghost', onDlgCancel);
    const row = el('div', 'chat-row');
    row.append(refs.dInstall, refs.dCancel);

    card.append(
      title,
      kv(tr('Ne indirilecek'), refs.dWhat),
      kv(tr('Kaynak'), refs.dSrc),
      kv(tr('Boyut'), refs.dSize),
      kv('SHA-256', refs.dHash, refs.dHashCopy),
      kv(tr('Nereye konacak'), refs.dDest),
      el('div', 'chat-hint', tr('Özet koda gömülü beklenen değerle karşılaştırılır; uyuşmazsa dosya silinir.')),
      refs.dProg,
      refs.dProgTxt,
      refs.dMsg,
      row
    );
    d.appendChild(card);
    return d;
  }

  // Sunucu bilgisi ve elle tünel seçimi katlanır bölümde; sunucu çalışınca kendiliğinden açılır
  function buildAdvanced() {
    const det = el('details', 'chat-adv');
    refs.advDet = det;
    det.append(el('summary', 'chat-advsum', tr('Sunucu ve tünel ayarları')), buildOwner(), buildTunnel());
    return det;
  }

  // Arkadaşlar: katlanabilir bölüm + her zaman görünen dürüst not
  function buildFriends() {
    const wrap = el('div', 'chat-friendswrap');
    const det = el('details', 'chat-friends');
    det.open = false; // dar/dikey panelde mesaj günlüğünü ezmesin; gelen istek olunca kendiliğinden açılır
    refs.frDet = det;
    refs.frSum = el('summary', 'chat-frsum', tr('Arkadaşlar (0)'));
    refs.frBody = el('div', 'chat-friendsbody');
    refs.frInc = el('ul', 'chat-ul');
    refs.frInc.setAttribute('aria-label', tr('Gelen arkadaşlık istekleri'));
    refs.frOut = el('ul', 'chat-ul');
    refs.frOut.setAttribute('aria-label', tr('Giden arkadaşlık istekleri'));
    refs.frFr = el('ul', 'chat-ul');
    refs.frFr.setAttribute('aria-label', tr('Arkadaş listesi'));
    refs.frBl = el('ul', 'chat-ul');
    refs.frBl.setAttribute('aria-label', tr('Engellenenler'));
    refs.frBody.append(
      (refs.frIncH = el('div', 'chat-fsub', tr('Gelen istekler'))), refs.frInc,
      (refs.frOutH = el('div', 'chat-fsub', tr('Giden istekler'))), refs.frOut,
      el('div', 'chat-fsub', tr('Arkadaşlar')), refs.frFr,
      (refs.frBlH = el('div', 'chat-fsub', tr('Engellenenler'))), refs.frBl
    );
    refs.frBody.append(el('p', 'chat-fnote', FRIEND_NOTE));
    det.append(refs.frSum, refs.frBody);
    wrap.append(det);
    return wrap;
  }

  function buildTalk() {
    const scr = el('div', 'chat-screen chat-talkscr');

    refs.body = el('div', 'chat-body');

    refs.usersBox = el('div', 'chat-users');
    refs.usersHead = el('div', 'chat-users-head', tr('Çevrimiçi (0)'));
    refs.users = el('ul', 'chat-ul');
    refs.users.setAttribute('aria-label', tr('Çevrimiçi kişiler'));
    refs.usersBox.append(refs.usersHead, refs.users);

    refs.main = el('div', 'chat-main');

    refs.pmBar = el('div', 'chat-pmbar');
    refs.pmBar.hidden = true;
    refs.pmPeer = el('span', 'chat-pmpeer');
    refs.pmNudge = btn(tr('📳 Titreşim gönder'), '', () => {
      const t = tabs.get(activeTab);
      if (t && t.kind === 'pm') sendNudge(t.peer);
    });
    refs.pmNudge.dataset.nudge = '';
    refs.pmBar.append(refs.pmPeer, refs.pmNudge);

    refs.log = el('div', 'chat-log');
    refs.log.setAttribute('role', 'log');
    refs.log.setAttribute('aria-live', 'polite');
    refs.log.setAttribute('aria-relevant', 'additions');
    refs.log.setAttribute('aria-label', tr('Mesaj günlüğü'));

    refs.composer = el('form', 'chat-composer');
    refs.composer.noValidate = true;
    refs.composer.addEventListener('submit', onSend);
    refs.input = el('input');
    refs.input.type = 'text';
    refs.input.id = 'chatText';
    refs.input.maxLength = MAX_TEXT;
    refs.input.autocomplete = 'off';
    refs.input.spellcheck = false;
    refs.input.setAttribute('aria-label', tr('Mesaj yaz'));
    refs.input.placeholder = tr('Odaya yaz…');
    refs.input.addEventListener('input', updateCount);
    refs.count = el('span', 'chat-count');
    refs.count.hidden = true;
    refs.sendBtn = btn(tr('Gönder'), 'primary');
    refs.sendBtn.type = 'submit';
    refs.composer.append(refs.input, refs.count, refs.sendBtn);

    refs.talkMsg = el('div', 'chat-status');
    refs.talkMsg.setAttribute('role', 'status');

    attach = window.DCChatAttach ? window.DCChatAttach.create({
      api, log: refs.log, composer: refs.composer, input: refs.input, say: setTalkMsg,
      target: () => { const t = tabs.get(activeTab); return t && t.kind === 'pm' ? t.peer : ''; },
    }) : null;

    refs.main.append(refs.pmBar, refs.log, refs.composer, refs.talkMsg);
    refs.body.append(refs.main, refs.usersBox);
    const bar = el('div', 'chat-roombar');
    bar.append(btn(tr('Oda bilgisi ve ayrılma'), 'ghost', onRoomInfo));
    scr.append(bar, buildFriends(), refs.body);
    return scr;
  }

  // ---------- Metin/durum satırları ----------
  function setConnMsg(t) { if (refs.connMsg) refs.connMsg.textContent = t || ''; }
  function setSrvMsg(t) { if (refs.srvMsg) refs.srvMsg.textContent = t || ''; }
  function setTalkMsg(t) { if (refs.talkMsg) refs.talkMsg.textContent = t || ''; }
  function showStatus(t) {
    if (talkShown) setTalkMsg(t);
    else setConnMsg(t);
  }

  function copyText(text, b) {
    if (!text || !b) return;
    try {
      navigator.clipboard.writeText(String(text)).then(() => {
        const label = b.dataset.label || b.textContent;
        b.dataset.label = label;
        b.textContent = tr('Kopyalandı');
        setTimeout(() => { b.textContent = label; }, 1500);
      }, () => { /* hata yutulur */ });
    } catch (_) { /* hata yutulur */ }
  }

  // ---------- Görünüm güncellemeleri ----------
  function connInfoText() {
    const s = S().server || {};
    const c = S().client || {};
    if (isOffline()) return tr('Çevrimdışısın');
    if (page === 'channel') return channels.info(channelId);
    if (page !== 'private') return refs.publicStatus || '';
    if (c.status === 'on') return tr('Bağlı · ') + (c.users || []).length + tr(' kişi');
    if (c.status === 'connecting') return tr('Bağlanıyor…');
    if (s.running) return tr('Sunucu çalışıyor · ') + (s.clients || 0) + tr(' istemci');
    return tr('Bağlı değil');
  }

  function renderAll() {
    const c = S().client || {};
    const showTalk = page === 'private' && c.status === 'on' && view === 'talk';
    refs.publicScr.hidden = page !== 'public';
    refs.setScr.hidden = page !== 'settings';
    refs.chanScr.hidden = page !== 'channel';
    if (page === 'channel') channels.show(channelId);
    refs.talkScr.hidden = !showTalk;
    refs.connScr.hidden = page !== 'private' || showTalk;
    refs.backToTalk.hidden = c.status !== 'on';
    refs.gear.setAttribute('aria-pressed', String(page === 'settings'));
    refs.connInfo.textContent = connInfoText();
    refs.gmute.checked = nudgeOff();
    renderConn();
    renderServer();
    renderTunnel();
    renderTabs();
    if (showTalk) {
      renderUsers();
      renderFriends();
      renderPmBar();
      if (!talkShown) renderLog();
    }
    talkShown = showTalk;
    refreshNudgeUi();
  }

  function renderConn() {
    const c = S().client || {};
    const status = c.status || 'off';
    refs.joinBtn.disabled = status !== 'off';
    const idle = status === 'off' && !openBusy;
    // Çevrimdışıyken "Sohbeti aç" pasif; neden açıklanır (tıklanamasa da metin görünür)
    const off = isOffline();
    refs.openNet.disabled = !idle || off;
    refs.openLocal.disabled = !idle || off;
    if (off) setOpenMsg(OFFLINE_HINT);
    else if (refs.openMsg && refs.openMsg.textContent === OFFLINE_HINT) setOpenMsg('');
    refs.joinBtn.textContent = status === 'connecting' ? tr('Bağlanıyor…') : tr('Katıl');
    refs.leaveBtn.disabled = status === 'off';
  }

  function renderLanList(list) {
    const key = list.join('|');
    if (refs.lanList.dataset.key === key) return;
    refs.lanList.dataset.key = key;
    refs.lanList.textContent = '';
    if (!list.length) {
      refs.lanList.appendChild(el('li', 'chat-hint', tr('LAN adresi yok (yalnızca bu bilgisayar).')));
      return;
    }
    for (const u of list) {
      const li = el('li', 'chat-li');
      li.appendChild(el('span', 'chat-code', u));
      refs.lanList.appendChild(li);
    }
  }

  function renderServer() {
    const s = S().server || {};
    const t = S().tunnel || {};
    const running = !!s.running;
    const starting = !!s.starting;
    refs.srvBtn.textContent = running ? tr('Sunucuyu durdur') : starting ? tr('Başlatılıyor…') : tr('Sunucuyu başlat');
    refs.srvBtn.dataset.label = refs.srvBtn.textContent;
    refs.srvBtn.disabled = starting;
    refs.srvBtn.className = 'btn sm' + (running ? '' : ' primary');
    refs.lan.disabled = running || starting;
    if (running && refs.srvInfo.hidden) refs.advDet.open = true;
    refs.srvInfo.hidden = !running;
    refs.srvClients.textContent = running ? tr('Bağlı istemci: ') + (s.clients || 0) : '';
    refs.localUrl.textContent = s.localUrl || '—';
    renderLanList(Array.isArray(s.lanUrls) ? s.lanUrls : []);
    refs.pw.input.value = running && s.password ? s.password : '';
    const tunnelUp = t.status === 'up' && !!t.url;
    refs.joinRow.hidden = !tunnelUp;
    refs.noTunnel.hidden = tunnelUp;
    refs.joinNote.hidden = !tunnelUp;
    refs.joinUrl.value = tunnelUp ? t.url : '';
    if (tunnelUp && refs.openMsg.textContent === TUN_TEXT.starting) setOpenMsg('');
    if (s.error) setSrvMsg(s.error);
  }

  function renderTunnel() {
    const t = S().tunnel || {};
    const status = t.status || 'none';
    const running = !!(S().server && S().server.running);
    const live = status === 'up' || status === 'starting';
    let text = TUN_TEXT[status] || TUN_TEXT.none;
    if (status === 'error' && t.error) text += ': ' + t.error;
    refs.tunStatus.textContent = text;
    refs.tunToggle.textContent = live ? tr('Tüneli kapat') : tr('Tüneli aç');
    refs.tunToggle.dataset.label = refs.tunToggle.textContent;
    refs.tunToggle.className = 'btn sm' + (live ? ' ghost' : ' primary');
    const found = !!(tunInfo && tunInfo.found);
    refs.tunToggle.disabled = !live && (!running || !found);
    refs.tunPick.disabled = live;
  }

  function renderTunnelInfo(info) {
    tunInfo = info || null;
    const found = !!(tunInfo && tunInfo.found);
    refs.tunGuide.hidden = found;
    refs.tunInfo.hidden = !found;
    if (!found) {
      refs.tunConfirm.hidden = true;
    } else {
      refs.tunPath.textContent = tunInfo.path || '';
      refs.tunSize.textContent = fmtSize(tunInfo.size);
      refs.tunVer.textContent = tunInfo.version ? tr('Sürüm: ') + tunInfo.version : '';
      refs.tunVer.hidden = !tunInfo.version;
      refs.tunHash.textContent = tunInfo.sha256 || tr('(hesaplanamadı)');
      refs.tunHashCopy.disabled = !tunInfo.sha256;
    }
    renderTunnel();
  }

  function refreshTunnelInfo() {
    if (!api) return;
    callApi('tunnelInfo').then((r) => {
      const info = r && typeof r.found === 'boolean' ? r : (r && r.info) || null;
      renderTunnelInfo(info);
    });
  }

  // Sekme çubuğu: genel oda, özel oda ve açık özel mesajlar
  function tabButton({ key, label, selected, unread, onClick }) {
    const b = el('button', 'btn sm chat-tab' + (selected ? ' primary' : ''), label);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(selected));
    b.tabIndex = selected ? 0 : -1;
    b.dataset.fk = 'tab:' + key;
    if (unread > 0) b.appendChild(el('span', 'chat-tbadge', unread > 99 ? '99+' : String(unread)));
    b.addEventListener('click', onClick);
    return b;
  }

  function ownRoomInUse() {
    const c = S().client || {};
    return page === 'private' || (c.status && c.status !== 'off') || !!(S().server || {}).running;
  }

  function renderTabs() {
    const connected = (S().client || {}).status === 'on';
    keepFocus(refs.tabs, () => {
      refs.tabs.textContent = '';
      if (window.dc && window.dc.lobi) {
        const wrap = el('div', 'chat-tabwrap');
        wrap.appendChild(tabButton({ key: 'public', label: tr('# genel'), selected: page === 'public', unread: publicUnread, onClick: () => showPage('public') }));
        refs.tabs.appendChild(wrap);
      }
      for (const t of channels ? channels.tabs() : []) {
        const wrap = el('div', 'chat-tabwrap');
        wrap.appendChild(tabButton({ key: 'ch:' + t.id, label: '# ' + t.label, selected: page === 'channel' && channelId === t.id, unread: t.unread, onClick: () => showPage('channel', t.id) }));
        refs.tabs.appendChild(wrap);
      }
      for (const t of tabs.values()) {
        if (t.kind === 'pm' && !connected) continue; // özel mesajlar odaya bağlıyken yazılır
        // Kendi bilgisayarından açılan oda: yalnız kullanılırken sekmesi durur (yolu "+" sayfasında)
        if (t.kind !== 'pm' && channels && !ownRoomInUse()) continue;
        const wrap = el('div', 'chat-tabwrap');
        const label = t.kind === 'pm' ? '@ ' + t.peer : (connected ? '' : '+ ') + tr('Özel oda');
        const b = tabButton({ key: t.id, label, selected: page === 'private' && (t.id === activeTab || !connected), unread: t.unread, onClick: () => setActive(t.id, false) });
        b.dataset.tab = t.id;
        b.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          openTabMenu(t.id, b, e.clientX, e.clientY);
        });
        wrap.appendChild(b);
        if (t.kind === 'pm') {
          const x = el('button', 'chat-tabx', '✕');
          x.type = 'button';
          x.title = t.peer + tr(' sekmesini kapat');
          x.setAttribute('aria-label', t.peer + tr(' sekmesini kapat'));
          x.addEventListener('click', (e) => { e.stopPropagation(); closeTab(t.id); });
          wrap.appendChild(x);
        }
        refs.tabs.appendChild(wrap);
      }
      if (channels) {
        const plus = tabButton({ key: 'ch:+', label: '+', selected: page === 'channel' && channelId === '+', onClick: () => showPage('channel', '+') });
        plus.title = tr('Özel kanal aç ya da katıl');
        plus.setAttribute('aria-label', plus.title);
        const wrap = el('div', 'chat-tabwrap');
        wrap.appendChild(plus);
        refs.tabs.appendChild(wrap);
      }
    });
    updateBadge();
  }

  // Kendi oturum satırı: yalnız arkadaşlara çevrimiçi ve oturum çevrimiçiyken ("Çevrimiçi · 35 dk")
  function selfSessText() {
    const u = csu();
    if (!u || presenceVal() !== 'friends' || !sessState || !sessState.online) return '';
    return u.sessLine(sessState.currentMs);
  }

  // Arkadaşın durum satırı (pstat): süre + çalan parça + "♪ Dinle". Veri yoksa null.
  function friendStatNode(fp, name) {
    const s = frStat.get(fp);
    if (!s) return null;
    const wrap = el('div', 'chat-fstat');
    const ft = csu() ? csu().friendSessText(s.sess) : { text: '', title: '' };
    if (ft.text) {
      const t = el('span', 'chat-hint', ft.text);
      if (ft.title) t.title = ft.title;
      wrap.appendChild(t);
    }
    if (s.np && typeof s.np.name === 'string' && s.np.name) {
      wrap.appendChild(el('span', 'chat-np', '♪ ' + s.np.name.slice(0, 40)));
      const b = fkBtn(tr('♪ Dinle'), 'ghost', 'fr-np:' + fp, () => listenNp(s.np, b));
      b.classList.add('chat-np-btn');
      b.title = (name || tr('Arkadaş')) + tr(' parçasını birlikte dinle');
      wrap.appendChild(b);
    }
    return wrap.childNodes.length ? wrap : null;
  }

  // "♪ Dinle": doğrulama ve çalma renderer tarafında (__dcListen). Başarıda düğme 2 sn "Çalıyor" olur.
  function listenNp(np, b) {
    const fn = window.__dcListen;
    if (typeof fn !== 'function') { setTalkMsg(tr('Müzik kullanılamıyor.')); return; }
    let ok = false;
    try { ok = fn(np) === true; } catch (_) { ok = false; }
    if (!ok) { setTalkMsg(tr('Geçersiz paylaşım')); return; }
    b.textContent = tr('Çalıyor');
    setTimeout(() => { b.textContent = tr('♪ Dinle'); }, 2000);
  }

  // Arkadaş durumu: snapshot (friendStatus) ya da pstat olayı; süresi dolanlar atılır
  function syncFriendStat(list) {
    const now = Date.now();
    frStat.clear();
    for (const f of arr(list)) {
      if (typeof f.fp === 'string') frStat.set(f.fp, { name: String(f.name || ''), sess: f.sess || null, np: f.np || null, at: now });
    }
  }

  function pruneFriendStat() {
    const now = Date.now();
    let changed = false;
    for (const [fp, s] of frStat) {
      if (now - s.at > FRIEND_STAT_TTL) { frStat.delete(fp); changed = true; }
    }
    if (changed && talkShown) renderFriends();
  }

  // Kişi listesi: ad, PM aç, 🔔/🔕 sessize al, 📳 titreşim
  function renderUsers() {
    keepFocus(refs.users, () => {
      const list = (S().client && S().client.users) || [];
      refs.usersHead.textContent = tr('Çevrimiçi (') + list.length + ')';
      refs.users.textContent = '';
      for (const name of list) {
        const li = el('li', 'chat-user');
        if (isMe(name)) {
          li.classList.add('me');
          li.appendChild(el('span', 'chat-uname', name + tr(' (sen)')));
          const sl = selfSessText();
          if (sl) li.appendChild(el('span', 'chat-sess', sl));
        } else {
          const nm = el('button', 'chat-uname', name);
          nm.type = 'button';
          nm.title = tr('Özel mesaj aç');
          nm.dataset.fk = 'pm:' + lc(name);
          nm.addEventListener('click', () => openPm(name));

          const muted = isMuted(name);
          const mb = el('button', 'btn icon sm', muted ? '🔕' : '🔔');
          mb.type = 'button';
          mb.dataset.fk = 'mute:' + lc(name);
          mb.setAttribute('aria-pressed', String(muted));
          const mlabel = name + tr(' için titreşimleri ') + (muted ? tr('aç') : tr('sessize al'));
          mb.title = mlabel;
          mb.setAttribute('aria-label', mlabel);
          mb.addEventListener('click', () => setMute(name, !isMuted(name)));

          const nb = el('button', 'btn icon sm', '📳');
          nb.type = 'button';
          nb.dataset.nudge = '';
          nb.dataset.fk = 'nudge:' + lc(name);
          nb.title = name + tr(' kişisine titreşim gönder');
          nb.setAttribute('aria-label', nb.title);
          nb.addEventListener('click', () => sendNudge(name));

          li.append(nm, mb, nb);
          addVitrinUi(li, name);
          addFriendUi(li, name);
        }
        refs.users.appendChild(li);
      }
    });
    refreshNudgeUi();
  }

  function renderPmBar() {
    const t = tabs.get(activeTab);
    const pm = !!t && t.kind === 'pm';
    refs.pmBar.hidden = !pm;
    if (pm) refs.pmPeer.textContent = tr('Özel: ') + t.peer;
    refs.input.placeholder = pm ? t.peer + tr(' kişisine yaz…') : tr('Odaya yaz…');
    refs.input.setAttribute('aria-label', pm ? t.peer + tr(' kişisine mesaj yaz') : tr('Mesaj yaz'));
    refreshNudgeUi();
  }

  // Kişi listesinde: doğrulanmış, arkadaş olmayan ve engelli olmayan kişiye "Arkadaş ekle"
  function addFriendUi(li, name) {
    const p = peerByName(name);
    if (!p) return;
    if (!p.fp) {
      li.appendChild(el('span', 'chat-hint chat-addf', tr('doğrulanamayan misafir')));
      return;
    }
    if (p.verified !== true || p.friend === true || blockedHas(p.fp)) return;
    if (outHas(p.fp)) {
      li.appendChild(el('span', 'chat-hint chat-addf', tr('İstek bekliyor')));
      return;
    }
    const b = btn(tr('Arkadaş ekle'), 'ghost', () => onFriendRequest(name, p));
    b.classList.add('chat-addf');
    b.dataset.fk = 'addf:' + lc(name);
    b.title = tr('Parmak izi: ') + p.fp;
    li.appendChild(b);
  }

  // Vitrin pop-up'ı (showroom-ui.js). Yalnız kimliği doğrulanmış (fp'li) ve odadaki kişiler için.
  function openVitrin(name) {
    if (window.DCVitrinUI && typeof window.DCVitrinUI.openProfile === 'function') window.DCVitrinUI.openProfile(name);
  }
  function addVitrinUi(li, name) {
    const p = peerByName(name);
    if (!p || !p.fp || p.verified !== true) return;
    const b = btn(tr('Vitrin'), 'ghost', () => openVitrin(name));
    b.title = tr('Vitrinini gör');
    b.setAttribute('aria-label', name + tr(' vitrinini gör'));
    b.classList.add('chat-vt');
    b.dataset.fk = 'vt:' + lc(name);
    li.appendChild(b);
  }

  // ---------- Arkadaşlar paneli ----------
  function fkBtn(label, cls, fk, onClick) {
    const b = btn(label, cls, onClick);
    b.dataset.fk = fk;
    return b;
  }

  function fillList(ul, nodes, emptyText) {
    ul.textContent = '';
    if (!nodes.length) {
      ul.appendChild(el('li', 'chat-hint', emptyText));
      return;
    }
    for (const n of nodes) ul.appendChild(n);
  }

  function renderFriends() {
    if (!refs.frBody) return;
    keepFocus(refs.frBody, () => {
      const inc = reqArr('incoming');
      const out = reqArr('outgoing');
      const fl = friendsArr();
      const bl = blockedArr();
      refs.frSum.textContent = tr('Arkadaşlar (') + fl.length + ')' + (inc.length ? ' · ' + inc.length + tr(' istek') : '');

      fillList(refs.frInc, inc.map((x) => {
        const li = el('li', 'chat-fr');
        li.title = tr('Parmak izi: ') + x.fp;
        const txt = el('div', 'chat-frtxt', String(x.name || fpShort(x.fp)) + tr(' seni arkadaş olarak eklemek istiyor '));
        txt.appendChild(el('span', 'chat-code', fpShort(x.fp)));
        const row = el('div', 'chat-row');
        row.append(
          fkBtn(tr('Kabul'), 'primary', 'in-ok:' + x.fp, () => onFrespond(x.fp, true)),
          fkBtn(tr('Reddet'), 'ghost', 'in-no:' + x.fp, () => onFrespond(x.fp, false)),
          fkBtn(tr('Engelle'), 'ghost', 'in-bl:' + x.fp, () => onFblock(x.fp, true))
        );
        li.append(txt, row);
        return li;
      }), tr('Gelen istek yok.'));

      fillList(refs.frOut, out.map((x) => {
        const li = el('li', 'chat-fr');
        li.title = tr('Parmak izi: ') + x.fp;
        li.append(
          el('span', 'chat-frname', String(x.name || fpShort(x.fp))),
          el('span', 'chat-hint', 'bekliyor'),
          el('span', 'chat-code', fpShort(x.fp))
        );
        return li;
      }), tr('Giden istek yok.'));

      fillList(refs.frFr, fl.map((f) => {
        const li = el('li', 'chat-fr');
        li.title = tr('Parmak izi: ') + f.fp;
        const nmTxt = String(f.name || fpShort(f.fp));
        const dot = el('span', 'chat-dot');
        dot.classList.toggle('on', !!f.online);
        dot.setAttribute('aria-hidden', 'true');
        let nm;
        if (f.online) {
          nm = el('button', 'chat-uname chat-frname', nmTxt);
          nm.type = 'button';
          nm.title = tr('Özel mesaj aç');
          nm.dataset.fk = 'fr-pm:' + f.fp;
          nm.addEventListener('click', () => openPm(nmTxt));
        } else {
          nm = el('span', 'chat-uname chat-frname off', nmTxt);
        }
        const row = el('div', 'chat-row');
        // Vitrin: yalnız çevrimiçi (aynı odadaki) arkadaş için
        if (f.online && f.name) row.appendChild(fkBtn(tr('Vitrin'), 'ghost', 'fr-vt:' + f.fp, () => openVitrin(f.name)));
        row.append(
          fkBtn(tr('Kaldır'), 'ghost', 'fr-rm:' + f.fp, () => onFremove(f.fp)),
          fkBtn(tr('Engelle'), 'ghost', 'fr-bl:' + f.fp, () => onFblock(f.fp, true))
        );
        li.append(dot, nm, el('span', 'chat-hint', f.online ? tr('çevrimiçi') : tr('çevrimdışı')), el('span', 'chat-code', fpShort(f.fp)), row);
        const stNode = friendStatNode(f.fp, nmTxt);
        if (stNode) li.appendChild(stNode);
        return li;
      }), tr('Henüz arkadaş yok.'));

      fillList(refs.frBl, bl.map((b) => {
        const li = el('li', 'chat-fr');
        li.title = tr('Parmak izi: ') + b.fp;
        li.append(
          el('span', 'chat-frname', String(b.name || fpShort(b.fp))),
          el('span', 'chat-code', fpShort(b.fp)),
          fkBtn(tr('Engeli kaldır'), 'ghost', 'fr-ub:' + b.fp, () => onFblock(b.fp, false))
        );
        return li;
      }), tr('Engellenen kimse yok.'));

      // Boş bölümleri gizle (yer kazan); gelen istek varsa bölüm açılır.
      for (const [hd, ul, n] of [[refs.frIncH, refs.frInc, inc.length], [refs.frOutH, refs.frOut, out.length], [refs.frBlH, refs.frBl, bl.length]]) {
        hd.hidden = n === 0;
        ul.hidden = n === 0;
      }
      if (inc.length && refs.frDet) refs.frDet.open = true;
    });
  }

  function makeEntry(e) {
    const kindCls = e.kind === 'msg' ? (e.self ? 'me' : 'them') : e.kind;
    const row = el('div', 'chat-line ' + kindCls);
    row.appendChild(el('span', 'chat-t', fmtTime(e.ts)));
    if (e.kind === 'msg') {
      row.appendChild(el('span', 'chat-n', e.from));
    }
    row.appendChild(e.file && attach ? attach.card(e.file, e.self) : el('span', 'chat-x', e.text));
    return row;
  }

  function renderLog() {
    const list = logs.get(activeTab) || [];
    refs.log.textContent = '';
    if (!list.length) {
      refs.log.appendChild(el('p', 'chat-empty', tr('Henüz mesaj yok. Yazarak başla.')));
    } else {
      const frag = document.createDocumentFragment();
      for (const e of list) frag.appendChild(makeEntry(e));
      refs.log.appendChild(frag);
    }
    refs.log.scrollTop = refs.log.scrollHeight;
  }

  // Yeni satırı ekle; kullanıcı en alttaysa otomatik kaydır
  function appendDom(e) {
    const log = refs.log;
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const empty = log.querySelector('.chat-empty');
    if (empty) empty.remove();
    log.appendChild(makeEntry(e));
    while (log.children.length > MAX_LOG) log.removeChild(log.firstElementChild);
    if (near) log.scrollTop = log.scrollHeight;
  }

  function updateCount() {
    refs.count.hidden = refs.input.value.length < MAX_TEXT - 100; // sayaç yalnız sınıra yaklaşınca
    refs.count.textContent = refs.input.value.length + '/' + MAX_TEXT;
  }

  function updateBadge() {
    let n = publicUnread;
    for (const t of channels ? channels.tabs() : []) n += t.unread;
    for (const t of tabs.values()) n += t.unread;
    for (const v of storeUnread.values()) n += v;
    badgeEl.textContent = n > 99 ? '99+' : String(n);
    badgeEl.hidden = n === 0;
    chatBtn.setAttribute('aria-label', n ? tr('Sohbet, ') + n + tr(' okunmamış') : tr('Sohbet'));
  }

  // ---------- Sekme bağlam menüsü ve "Geçmişi sil" onayı ----------
  // Sağ tık (ya da klavyede ContextMenu / Shift+F10) yalnız PM ve oda sekmelerinde. Lobi genel oda burada yok.
  // Sekmeyi kapatmak (x) geçmişi SİLMEZ; silme yalnız bu onaydan yapılır.
  function openTabMenu(id, anchor, x, y) {
    if (!tabs.has(id) || !anchor) return;
    closeTabMenu(false);
    menuReturn = anchor;
    const m = el('div', 'chat-ctx');
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', tr('Sekme işlemleri'));
    const item = el('button', 'chat-ctx-item', tr('Geçmişi sil'));
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.addEventListener('click', () => {
      closeTabMenu(false);
      openForget(id, anchor);
    });
    m.appendChild(item);
    m.addEventListener('keydown', onMenuKey);
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    const px = typeof x === 'number' ? x : r.left;
    const py = typeof y === 'number' ? y : r.bottom;
    m.style.left = Math.max(4, Math.min(px, window.innerWidth - 200)) + 'px';
    m.style.top = Math.max(4, Math.min(py, window.innerHeight - 60)) + 'px';
    menuEl = m;
    document.addEventListener('pointerdown', onMenuOutside, true);
    item.focus();
  }

  function closeTabMenu(refocus) {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
    document.removeEventListener('pointerdown', onMenuOutside, true);
    const back = menuReturn;
    menuReturn = null;
    if (refocus && back && back.isConnected) back.focus();
  }

  // Menü dışına tıklanınca kapanır
  function onMenuOutside(e) {
    if (menuEl && !menuEl.contains(e.target)) closeTabMenu(false);
  }

  function onMenuKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeTabMenu(true);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Tab') return;
    e.preventDefault();
    if (e.key === 'Tab') { closeTabMenu(true); return; }
    const items = Array.from(menuEl ? menuEl.querySelectorAll('[role="menuitem"]') : []);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const n = e.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1);
    items[n].focus();
  }

  // Onay penceresi (role=dialog, odak tuzaklı). Varsayılan odak "Vazgeç".
  function buildForget() {
    const m = el('div', 'chat-modal');
    m.hidden = true;
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-labelledby', 'chatForgetTitle');
    m.addEventListener('keydown', onForgetKey);
    const card = el('div', 'chat-modalcard');
    refs.fgCard = card;
    const title = el('h3', 'chat-dtitle', tr('Geçmişi sil'));
    title.id = 'chatForgetTitle';
    refs.fgText = el('p', 'chat-warn', '');
    refs.fgCancel = btn(tr('Vazgeç'), 'ghost', () => closeForget());
    refs.fgOk = btn(tr('Sil'), 'danger', onForgetOk);
    const row = el('div', 'chat-row');
    row.append(refs.fgOk, refs.fgCancel);
    card.append(title, refs.fgText, row);
    m.appendChild(card);
    refs.forget = m;
    return m;
  }

  function openForget(id, returnEl) {
    const t = tabs.get(id);
    if (!t || !refs.forget) return;
    forgetId = id;
    forgetReturn = returnEl || null;
    const bytes = convBytes.get(convOf(t)) || 0;
    refs.fgText.textContent = csu()
      ? csu().forgetText(bytes)
      : tr('Bu sohbetin geçmişi silinecek. Geri alınamaz.');
    refs.forget.hidden = false;
    refs.fgCancel.focus();
  }

  function closeForget() {
    if (!refs.forget || refs.forget.hidden) return;
    refs.forget.hidden = true;
    forgetId = '';
    const back = forgetReturn;
    forgetReturn = null;
    if (back && back.isConnected) back.focus();
  }

  function onForgetKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeForget();
      return;
    }
    if (e.key !== 'Tab') return;
    const f = Array.from(refs.fgCard.querySelectorAll('button')).filter((x) => !x.disabled);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    const a = document.activeElement;
    if (e.shiftKey && (a === first || !refs.fgCard.contains(a))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (a === last || !refs.fgCard.contains(a))) { e.preventDefault(); first.focus(); }
  }

  // Onaylanınca yalnız bu konuşma silinir (depo), ekrandaki günlük temizlenir; kota olayı depodan gelir
  function onForgetOk() {
    const t = tabs.get(forgetId);
    if (!t) { closeForget(); return; }
    const cid = convOf(t);
    closeForget();
    const p = storeCall('clear', [cid]);
    if (p) p.then((r) => { if (r && r.ok === false) setTalkMsg(errOf(r).text || tr('Silinemedi.')); });
    forgetConv(cid);
    convBytes.delete(cid);
    renderTabs();
  }

  // ---------- Sekme ve mesaj işlemleri ----------
  // noRefresh: açılışta (applyStoreState) gereksiz get() çağrısını atlar
  function ensureTab(peer, noRefresh) {
    const name = String(peer || '').trim();
    if (!name) return null;
    const id = 'pm:' + lc(name);
    if (!tabs.has(id)) {
      tabs.set(id, { id, kind: 'pm', peer: name, unread: 0 });
      logs.set(id, []);
      if (storeOn) {
        if (storeUnread.has(id)) {
          tabs.get(id).unread = storeUnread.get(id);
          storeUnread.delete(id);
        }
        loadHistInto(id);
        if (!noRefresh) {
          refreshStore(false).then(() => {
            if (!tabs.has(id)) return;
            loadHistInto(id);
            if (talkShown && activeTab === id) renderLog();
          });
        }
      }
    }
    return id;
  }

  function setActive(id, focusInput) {
    if (!tabs.has(id)) return;
    activeTab = id;
    if ((S().client || {}).status === 'on') {
      view = 'talk';
      resetUnread(tabs.get(id));
    }
    talkShown = false; // günlük yeni sekme için yeniden çizilsin
    showPage('private');
    if (focusInput && refs.input) refs.input.focus();
  }

  function openPm(name) {
    if (isMe(name)) return;
    const id = ensureTab(name);
    if (id) setActive(id, true);
  }

  function closeTab(id) {
    if (id === GROUP || !tabs.has(id)) return;
    // Sekme kapanır, geçmiş ve okunmamış sayısı depoda kalır (silme yalnız kota kutusundan)
    const closed = tabs.get(id);
    if (closed.unread > 0) storeUnread.set(id, closed.unread);
    tabs.delete(id);
    logs.delete(id);
    if (activeTab === id) activeTab = GROUP;
    if (talkShown) {
      renderTabs();
      renderLog();
      renderPmBar();
    } else {
      updateBadge();
    }
  }

  function addEntry(id, e) {
    let list = logs.get(id);
    if (!list) { list = []; logs.set(id, list); }
    list.push(e);
    if (list.length > MAX_LOG) list.splice(0, list.length - MAX_LOG);
    const t = tabs.get(id);
    // Yalnız oda ve özel mesajlar kalıcı; sys/err/titreşim ve genel (Lobi) sohbet kaydedilmez
    if (storeOn && t && e.kind === 'msg' && (id === GROUP || t.kind === 'pm')) persistEntry(t, e);
    const visible = isOpen && talkShown && activeTab === id;
    if (visible) appendDom(e);
    else if (t && (e.kind === 'msg' || e.kind === 'nudge') && !e.self) {
      t.unread++;
      if (storeOn) storeCall('markUnread', convOf(t));
    }
    renderTabs();
  }

  function addSys(id, text) {
    addEntry(id, { kind: 'sys', text, ts: Date.now(), self: false });
  }

  // Sekmeler arasında ok tuşları
  function onTabKey(e) {
    // Klavyeyle bağlam menüsü: ContextMenu tuşu ya da Shift+F10 (sekme odaktaysa)
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const tb = e.target && e.target.closest ? e.target.closest('.chat-tab') : null;
      const id = tb ? tb.dataset.tab : activeTab; // genel oda sekmesinin menüsü yok
      const anchor = tb || Array.from(refs.tabs.querySelectorAll('.chat-tab')).find((x) => x.dataset.tab === id) || null;
      if (anchor && tabs.has(id)) {
        e.preventDefault();
        openTabMenu(id, anchor, null, null);
      }
      return;
    }
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const btns = Array.from(refs.tabs.querySelectorAll('.chat-tab'));
    if (!btns.length) return;
    const i = btns.findIndex((b) => b.getAttribute('aria-selected') === 'true');
    const next = (i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length;
    e.preventDefault();
    btns[next].click();
    refs.tabs.querySelectorAll('.chat-tab')[next].focus();
  }

  async function onSend(e) {
    e.preventDefault();
    if (attach && attach.hasPending() && !(await attach.sendPending())) return;
    const text = refs.input.value.trim();
    if (!text) return;
    if (text.length > MAX_TEXT) { setTalkMsg(tr('En fazla 500 karakter.')); return; }
    const t = tabs.get(activeTab);
    const r = t && t.kind === 'pm'
      ? await callApi('sendPm', t.peer, text)
      : await callApi('sendMsg', text);
    if (r && r.ok) {
      refs.input.value = '';
      updateCount();
      setTalkMsg('');
    } else {
      setTalkMsg(errOf(r).text || tr('Gönderilemedi.'));
    }
  }

  // ---------- Titreşim ----------
  function nudgeLeft() {
    return Math.max(0, Math.ceil((nudgeUntil - Date.now()) / 1000));
  }

  function refreshNudgeUi() {
    const left = nudgeLeft();
    panel.querySelectorAll('[data-nudge]').forEach((b) => {
      b.disabled = left > 0;
      if (b === refs.pmNudge) {
        b.textContent = left > 0 ? '📳 ' + left + tr(' sn bekle') : tr('📳 Titreşim gönder');
      } else {
        b.title = left > 0 ? left + tr(' sn bekle') : b.getAttribute('aria-label') || tr('Titreşim gönder');
      }
    });
  }

  function startCooldown(sec) {
    nudgeUntil = Date.now() + Math.max(1, Number(sec) || NUDGE_WAIT) * 1000;
    if (!nudgeTimer) {
      nudgeTimer = setInterval(() => {
        refreshNudgeUi();
        if (nudgeLeft() === 0) { clearInterval(nudgeTimer); nudgeTimer = 0; }
      }, 250);
    }
    refreshNudgeUi();
  }

  async function sendNudge(name) {
    if (nudgeLeft() > 0) return;
    const r = await callApi('nudge', name);
    if (r && r.ok) {
      startCooldown(NUDGE_WAIT);
      setTalkMsg(name + tr(' kişisine titreşim gönderildi.'));
    } else {
      const e = errOf(r);
      if (e.code === 'cooldown') startCooldown(e.retry || NUDGE_WAIT);
      setTalkMsg(e.text || tr('Titreşim gönderilemedi.'));
    }
  }

  async function setMute(name, on) {
    const key = lc(name);
    if (on) mutes.set(key, name); else mutes.delete(key);
    renderUsers();
    const r = await callApi('mute', name, on);
    if (!r || !r.ok) {
      if (on) mutes.delete(key); else mutes.set(key, name);
      renderUsers();
      setTalkMsg(errOf(r).text || tr('Sessize alma değiştirilemedi.'));
    }
  }

  // Gelen titreşim: sallanma (ya da erişilebilirlikte çerçeve) + iki tonlu ses + sohbet satırı
  function shake() {
    const b = document.body;
    b.classList.remove('dc-nudge');
    void b.offsetWidth;
    b.classList.add('dc-nudge');
    clearTimeout(shakeTimer);
    shakeTimer = setTimeout(() => b.classList.remove('dc-nudge'), 600);
  }

  let actx = null;
  function getCtx() {
    try {
      if (!actx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        actx = new AC();
      }
      if (actx.state === 'suspended' && actx.resume) actx.resume().catch(() => {});
      return actx;
    } catch (_) {
      return null;
    }
  }

  function buzz() {
    const ctx = getCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime;
      [0, 0.18].forEach((off, i) => {
        const s = t0 + off;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = i === 0 ? 660 : 880;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.12, s + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.14);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(s);
        osc.stop(s + 0.15);
      });
    } catch (_) { /* ses hatası yutulur */ }
  }

  function onNudge(from) {
    if (!from || isMuted(from) || nudgeOff()) return;
    shake();
    buzz();
    const id = ensureTab(from);
    if (id) addEntry(id, { kind: 'nudge', text: from + tr(' sana titreşim gönderdi'), ts: Date.now(), self: false });
  }

  // ---------- Olaylar ----------
  function addUser(name) {
    const c = ensureSt().client;
    if (!Array.isArray(c.users)) c.users = [];
    if (!c.users.some((u) => lc(u) === lc(name))) c.users.push(name);
  }

  function removeUser(name) {
    const c = ensureSt().client;
    if (!Array.isArray(c.users)) c.users = [];
    c.users = c.users.filter((u) => lc(u) !== lc(name));
  }

  function onErr(ev) {
    const code = ev.code || '';
    const text = ev.text || CODE_TEXT[code] || tr('Bir hata oluştu.');
    if (code === 'cooldown') startCooldown(ev.retry || NUDGE_WAIT);
    showStatus(text);
  }

  function applyState(s, silent) {
    if (!s) return;
    const prev = (S().client && S().client.status) || 'off';
    const prevTunnel = (S().tunnel && S().tunnel.status) || 'none';
    st = s;
    if (!st.server) st.server = {};
    if (!st.tunnel) st.tunnel = { status: 'none' };
    if (!st.client) st.client = { status: 'off', users: [] };
    if (!Array.isArray(st.client.users)) st.client.users = [];
    syncFriendStat(st.friendStatus);
    const cur = st.client.status || 'off';

    bindGroup();
    if (cur === 'on' && prev !== 'on') {
      view = 'talk';
      setConnMsg('');
      if (!silent) addSys(GROUP, tr('Sunucuya bağlandın.'));
      if (storeOn && storePrefs && storePrefs.presence === 'hidden' && !hiddenNoted) {
        hiddenNoted = true;
        addSys(GROUP, HIDDEN_NOTE);
      }
      // Sunucu bağlantı başına sessize alma tutar: yeniden bağlanınca tekrar uygula
      for (const name of mutes.values()) callApi('mute', name, true);
    }
    if (cur === 'off' && prev === 'on') {
      view = 'connect';
      if (!silent) addSys(GROUP, tr('Bağlantı kesildi.'));
    }
    if (cur !== 'on' && st.client.error) setConnMsg(st.client.error);

    renderAll();
    if (st.tunnel.status !== prevTunnel) refreshTunnelInfo();
    if (view === 'connect' && st.tunnel.status !== prevTunnel) {
      if (st.tunnel.status === 'up') setOpenMsg(tr('Tünel açık. Katılım bağlantısı ve parola "Sunucu sahibi" bölümünde.'));
      else if (st.tunnel.status === 'error') setOpenMsg(tr('Tünel hatası') + (st.tunnel.error ? ': ' + st.tunnel.error : '.'));
    }
  }

  function handleEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    switch (ev.type) {
      case 'state':
        applyState(normState(ev), false);
        break;
      case 'msg':
        addEntry(GROUP, { kind: 'msg', from: ev.from, text: ev.text, ts: ev.ts || Date.now(), self: isMe(ev.from) });
        break;
      case 'pm': {
        const peer = isMe(ev.from) ? ev.to : ev.from;
        const id = ensureTab(peer);
        if (id) addEntry(id, { kind: 'msg', from: ev.from, text: ev.text, ts: ev.ts || Date.now(), self: isMe(ev.from) });
        break;
      }
      case 'file': {
        const self = isMe(ev.from);
        const id = ev.to ? ensureTab(self ? ev.to : ev.from) : GROUP;
        const text = '📎 ' + ev.file.name; // geçmişte yalnız adı kalır
        if (id) addEntry(id, { kind: 'msg', from: ev.from, text, file: ev.file, ts: ev.ts || Date.now(), self });
        break;
      }
      case 'nudge':
        onNudge(ev.from);
        break;
      case 'join':
        addUser(ev.name);
        if (!isMe(ev.name)) addSys(GROUP, ev.name + tr(' katıldı'));
        renderUsers();
        break;
      case 'leave':
        removeUser(ev.name);
        addSys(GROUP, ev.name + tr(' ayrıldı'));
        renderUsers();
        break;
      case 'sys':
        addSys(GROUP, ev.text);
        break;
      case 'err':
        onErr(ev);
        break;
      case 'install':
        onInstallEv(ev);
        break;
      case 'freq':
        onFreq(ev);
        break;
      case 'fresp':
        onFresp(ev);
        break;
      case 'pstat':
        // Arkadaş durumu (imzalı, yalnız arkadaşlardan): süre ve çalan parça satırı
        if (typeof ev.fp === 'string') {
          frStat.set(ev.fp, { name: String(ev.name || ''), sess: ev.sess || null, np: ev.np || null, at: Date.now() });
          if (talkShown) renderFriends();
        }
        break;
      default:
        break;
    }
  }

  // ---------- Bağlantı ve sunucu eylemleri ----------
  async function onJoin(e) {
    e.preventDefault();
    const address = refs.addr.value.trim();
    const password = refs.pass.input.value;
    const name = refs.name.value.trim();
    if (!address) { setConnMsg(tr('Adres gerekli.')); return; }
    if (!password) { setConnMsg(tr('Parola gerekli.')); return; }
    if (!NAME_RE.test(name)) { setConnMsg(tr('Ad 2-20 karakter olmalı; harf, rakam, _ . - kullanabilirsin.')); return; }
    setConnMsg(tr('Bağlanılıyor…'));
    // Parola hiçbir yere yazılmaz (ne URL ne localStorage)
    lsSet(LS.address, address);
    lsSet(LS.name, name);
    const r = await callApi('join', { address, password, name });
    if (r && r.ok) {
      refs.pass.input.value = '';
      setConnMsg('');
    } else {
      setConnMsg(errOf(r).text || tr('Bağlanılamadı.'));
    }
  }

  async function onLeave() {
    const r = await callApi('leave');
    if (r && r.ok === false) setConnMsg(errOf(r).text || tr('Ayrılamadı.'));
    else setConnMsg('');
  }

  async function onSrvToggle() {
    const s = S().server || {};
    if (s.running) {
      setSrvMsg(tr('Durduruluyor…'));
      const r = await callApi('serverStop');
      setSrvMsg(r && r.ok === false ? (errOf(r).text || tr('Durdurulamadı.')) : '');
      return;
    }
    setSrvMsg('');
    const r = await callApi('serverStart', { lan: refs.lan.checked });
    if (r && r.ok === false) setSrvMsg(errOf(r).text || tr('Başlatılamadı.'));
  }

  async function onPick() {
    const r = await callApi('tunnelPick');
    if (r && r.ok === false) {
      const e = errOf(r);
      if (e.text) setSrvMsg(e.text);
      return;
    }
    refreshTunnelInfo();
  }

  async function onTunToggle() {
    const t = S().tunnel || {};
    const live = t.status === 'up' || t.status === 'starting';
    if (live) {
      const r = await callApi('tunnelStop');
      setSrvMsg(r && r.ok === false ? (errOf(r).text || tr('Tünel kapatılamadı.')) : '');
      return;
    }
    if (!tunInfo || !tunInfo.found) { setSrvMsg(tr('Önce cloudflared.exe seç.')); return; }
    // Açmadan önce açık onay (iki adım)
    refs.tunConfirmText.textContent = tr('Bu programı çalıştıracaksın: ') + (tunInfo.path || '') +
      ' (SHA-256: ' + (tunInfo.sha256 || tr('hesaplanamadı')) + tr(') — resmi kaynaktan indirdiysen ve özet eşleşiyorsa devam et.');
    refs.tunConfirm.hidden = false;
    refs.tunConfirmOk.focus();
  }

  async function onTunConfirm() {
    refs.tunConfirm.hidden = true;
    // Gelişmiş bölümünde kullanıcı iki adımda onayladı: güvenilmeyen ikili için açık onay
    const r = await callApi('tunnelStart', { confirmUntrusted: true });
    setSrvMsg(r && r.ok === false ? (errOf(r).text || tr('Tünel başlatılamadı.')) : '');
  }

  // Özel oda: mesajlar ile oda bilgisi (adres, parola, ayrılma) arasında geçiş
  function onRoomInfo() {
    view = view === 'talk' ? 'connect' : 'talk';
    if (view === 'connect') refreshTunnelInfo();
    renderAll();
  }

  // ---------- Sohbeti aç (internet) ve tünel kurulumu ----------
  function setOpenMsg(t) { if (refs.openMsg) refs.openMsg.textContent = t || ''; }

  function setOpenBusy(b) {
    openBusy = !!b;
    renderConn();
  }

  // Ad zorunlu (2-20); geçersizse mesaj verir ve null döner
  function readOpenName() {
    const name = refs.name.value.trim();
    if (!NAME_RE.test(name)) {
      setOpenMsg(tr('Önce kullanıcı adı gir (2-20 karakter; harf, rakam, _ . - kullanabilirsin).'));
      refs.name.focus();
      return null;
    }
    return name;
  }

  // Kurulum bilgisi: {supported, installed, version, url, size, sha256, destDir} ya da null
  function installInfoOf(r) {
    if (!r || typeof r !== 'object' || r.ok === false) return null;
    const info = r.info && typeof r.info === 'object' ? r.info : r;
    return info && typeof info === 'object' ? info : null;
  }

  async function startTunnelAuto() {
    const r = await callApi('tunnelStart', {});
    if (r && r.ok === false) setOpenMsg(errOf(r).text || tr('Tünel başlatılamadı.'));
    else setOpenMsg(tr('Tünel başlatılıyor…'));
  }

  async function onOpenNet(e) {
    if (e) e.preventDefault();
    if (openBusy) return;
    if (isOffline()) { setOpenMsg(OFFLINE_HINT); return; }
    const name = readOpenName();
    if (!name) return;
    setOpenBusy(true);
    setOpenMsg(tr('Sohbet açılıyor…'));
    const r = await callApi('openChat', { internet: true, lan: false, name });
    if (!r || r.ok === false) {
      setOpenBusy(false);
      setOpenMsg(errOf(r).text || tr('Sohbet açılamadı.'));
      return;
    }
    lsSet(LS.name, name);

    const ir = await callApi('tunnelInstallInfo');
    const info = installInfoOf(ir);
    if (!info) {
      setOpenBusy(false);
      setOpenMsg(errOf(ir).text || tr('Tünel bilgisi alınamadı.'));
      return;
    }
    if (info.supported === false) {
      setOpenBusy(false);
      setOpenMsg(UNSUP_TEXT);
      return;
    }
    if (info.installed) {
      const ti = await callApi('tunnelInfo');
      if (ti && ti.trusted) {
        setOpenBusy(false);
        await startTunnelAuto();
        return;
      }
    }
    setOpenBusy(false);
    setOpenMsg('');
    openInstallDialog(info);
  }

  async function onOpenLocal() {
    if (openBusy) return;
    if (isOffline()) { setOpenMsg(OFFLINE_HINT); return; }
    const name = readOpenName();
    if (!name) return;
    setOpenBusy(true);
    setOpenMsg(tr('Sohbet açılıyor…'));
    const r = await callApi('openChat', { internet: false, lan: false, name });
    setOpenBusy(false);
    if (!r || r.ok === false) {
      setOpenMsg(errOf(r).text || tr('Sohbet açılamadı.'));
      return;
    }
    lsSet(LS.name, name);
    setOpenMsg(tr('Sohbet yalnızca yerel modda açık.'));
  }

  // Kurulum penceresi
  function setDlgBusy(b) {
    dlgBusy = !!b;
    refs.dInstall.disabled = dlgBusy;
    refs.dCancel.disabled = dlgBusy;
  }

  function setProgress(ev) {
    if (!ev) {
      refs.dProg.hidden = true;
      refs.dPfill.style.width = '0%';
      refs.dProg.removeAttribute('aria-valuenow');
      refs.dProgTxt.textContent = '';
      return;
    }
    const total = Number(ev.total) || 0;
    const rec = Number(ev.received) || 0;
    refs.dProg.hidden = false;
    if (total > 0) {
      const pct = Math.max(0, Math.min(100, Math.round((rec * 100) / total)));
      refs.dPfill.style.width = pct + '%';
      refs.dProg.setAttribute('aria-valuenow', String(pct));
    } else {
      refs.dProg.removeAttribute('aria-valuenow');
    }
    const ph = PHASE_TEXT[ev.phase] || String(ev.phase || '');
    refs.dProgTxt.textContent = ph + (total > 0 ? ' · ' + fmtSize(rec) + ' / ' + fmtSize(total) : '');
  }

  function openInstallDialog(info) {
    dlgInfo = info;
    const a = document.activeElement;
    dlgReturn = a && a !== document.body ? a : null;
    refs.dWhat.textContent = 'cloudflared ' + (info.version || '') + ' (Windows x64)';
    refs.dSrc.textContent = (info.url || '') + tr(' (yalnızca github.com resmî sürümü)');
    refs.dSize.textContent = fmtSize(info.size);
    refs.dHash.textContent = info.sha256 || tr('(bilinmiyor)');
    refs.dHashCopy.disabled = !info.sha256;
    refs.dDest.textContent = info.destDir || '';
    refs.dMsg.textContent = '';
    setProgress(null);
    setDlgBusy(false);
    refs.dlg.hidden = false;
    refs.dInstall.focus();
  }

  function closeInstallDialog() {
    refs.dlg.hidden = true;
    dlgInfo = null;
    const back = dlgReturn && dlgReturn.isConnected ? dlgReturn : refs.openNet;
    dlgReturn = null;
    if (back && back.focus) back.focus();
  }

  // Vazgeç: indirme yok, sohbet yerel modda kalır
  function onDlgCancel() {
    if (dlgBusy) return;
    closeInstallDialog();
    setOpenMsg(tr('Sohbet yalnızca yerel modda açık. Tüneli istersen "Gelişmiş" bölümünden açabilirsin.'));
  }

  async function onInstallClick() {
    if (dlgBusy || !dlgInfo) return;
    const info = dlgInfo;
    refs.dMsg.textContent = '';
    setDlgBusy(true);
    setProgress({ phase: 'download', received: 0, total: info.size });
    const r = await callApi('tunnelInstall', info.version);
    setDlgBusy(false);
    if (!r || r.ok === false) {
      setProgress(null);
      refs.dMsg.textContent = errOf(r).text || tr('Kurulum başarısız.');
      refs.dInstall.focus();
      return;
    }
    closeInstallDialog();
    await startTunnelAuto();
  }

  function onInstallEv(ev) {
    if (!refs.dlg.hidden) setProgress(ev);
  }

  // Pencere odak tuzağı; Esc = Vazgeç (indirme sürüyorsa yok sayılır, panel de kapanmaz)
  function onDlgKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onDlgCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    const f = Array.from(refs.dlgCard.querySelectorAll('button, input, [tabindex]'))
      .filter((x) => !x.disabled && x.tabIndex >= 0);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    const a = document.activeElement;
    if (e.shiftKey && (a === first || !refs.dlgCard.contains(a))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (a === last || !refs.dlgCard.contains(a))) {
      e.preventDefault();
      first.focus();
    }
  }

  // ---------- Arkadaş eylemleri ve olayları ----------
  // Durum yanıtını yeniden al (sunucu/ana süreç tek doğruluk kaynağı)
  function refreshState() {
    return callApi('state').then((r) => applyState(normState(r), true));
  }

  function ensureReq(kind) {
    ensureSt();
    if (!st.requests || typeof st.requests !== 'object') st.requests = {};
    if (!Array.isArray(st.requests[kind])) st.requests[kind] = [];
    return st.requests[kind];
  }

  function dropReq(kind, fp) {
    const list = ensureReq(kind);
    const i = list.findIndex((x) => x && x.fp === fp);
    if (i >= 0) list.splice(i, 1);
  }

  function onFriendRequest(name, peer) {
    callApi('friendRequest', name).then((r) => {
      if (!r || r.ok === false) {
        setTalkMsg(errOf(r).text || tr('İstek gönderilemedi.'));
        return;
      }
      if (peer && peer.fp) ensureReq('outgoing').push({ fp: peer.fp, name, ts: Date.now() });
      setTalkMsg(tr('Arkadaşlık isteği gönderildi: ') + name);
      renderUsers();
      renderFriends();
      refreshState();
    });
  }

  async function onFrespond(fp, accept) {
    const r = await callApi('friendRespond', fp, !!accept);
    if (!r || r.ok === false) {
      setTalkMsg(errOf(r).text || tr('İşlem başarısız.'));
      return;
    }
    dropReq('incoming', fp);
    setTalkMsg(accept ? tr('Arkadaş eklendi.') : tr('İstek reddedildi.'));
    renderFriends();
    refreshState();
  }

  async function onFblock(fp, on) {
    const r = await callApi('friendBlock', fp, !!on);
    if (!r || r.ok === false) {
      setTalkMsg(errOf(r).text || tr('İşlem başarısız.'));
      return;
    }
    if (on) {
      dropReq('incoming', fp);
      dropReq('outgoing', fp);
    }
    setTalkMsg(on ? tr('Engellendi.') : tr('Engel kaldırıldı.'));
    renderFriends();
    refreshState();
  }

  async function onFremove(fp) {
    const r = await callApi('friendRemove', fp);
    if (!r || r.ok === false) {
      setTalkMsg(errOf(r).text || tr('İşlem başarısız.'));
      return;
    }
    setTalkMsg(tr('Arkadaşlıktan çıkarıldı.'));
    renderFriends();
    refreshState();
  }

  function onFreq(ev) {
    const from = normFrom(ev.from);
    if (!from.fp) return;
    const inc = ensureReq('incoming');
    if (!inc.some((x) => x && x.fp === from.fp)) inc.push({ fp: from.fp, name: from.name, ts: Date.now() });
    addSys(GROUP, (from.name || fpShort(from.fp)) + tr(' seni arkadaş olarak eklemek istiyor'));
    renderFriends();
    refreshState();
  }

  function onFresp(ev) {
    const from = normFrom(ev.from);
    if (!from.fp) return;
    dropReq('outgoing', from.fp);
    const who = from.name || fpShort(from.fp);
    addSys(GROUP, who + (ev.ok === true ? tr(' arkadaşlık isteğini kabul etti') : tr(' arkadaşlık isteğini reddetti')));
    renderUsers();
    renderFriends();
    refreshState();
  }

  // ---------- Açma / kapama ----------
  function layoutCheck() {
    const w = panel.getBoundingClientRect().width;
    panel.classList.toggle('chat-wide', w >= 360);
  }

  function setOpen(next, instant) {
    isOpen = !!next;
    lsSet(LS.open, isOpen ? '1' : '0');
    clearTimeout(closeTimer);
    closeTimer = 0;
    const anim = !instant && !reduced();
    chatBtn.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) {
      panel.hidden = false;
      if (anim) {
        panel.classList.add('opening');
        void panel.offsetWidth; // başlangıç biçimini uygula
        requestAnimationFrame(() => {
          panel.classList.remove('opening');
          panel.classList.add('open');
        });
      } else {
        panel.classList.remove('opening');
        panel.classList.add('open');
      }
      if (page === 'public') publicUnread = 0;
      if (page === 'private') resetUnread(tabs.get(activeTab));
      if (view === 'connect') refreshTunnelInfo();
      renderAll();
      // Açıkken birikmiş mesajları göster
      if (talkShown) renderLog();
    } else {
      panel.classList.remove('open');
      if (anim) {
        panel.classList.add('opening');
        closeTimer = setTimeout(() => {
          closeTimer = 0;
          panel.hidden = true;
          panel.classList.remove('opening');
        }, 260);
      } else {
        panel.hidden = true;
        panel.classList.remove('opening');
      }
    }
    updateBadge();
  }

  function closePanel() {
    closeTabMenu(false);
    setOpen(false, false);
    chatBtn.focus();
  }

  // ---------- Başlangıç ----------
  build();
  layoutCheck();
  if (window.ResizeObserver) new ResizeObserver(layoutCheck).observe(panel);
  else window.addEventListener('resize', layoutCheck);
  if (portraitMq && portraitMq.addEventListener) portraitMq.addEventListener('change', layoutCheck);

  refs.addr.value = lsGet(LS.address) || '';
  refs.name.value = lsGet(LS.name) || '';
  renderAll();

  chatBtn.addEventListener('click', () => setOpen(!isOpen, false));

  // Esc: önce tünel onayını kapat, yoksa paneli kapat (odak #chatBtn'ye döner)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen) return;
    if (!panel.contains(document.activeElement)) return;
    e.preventDefault();
    if (refs.tunConfirm && !refs.tunConfirm.hidden) {
      refs.tunConfirm.hidden = true;
      refs.tunToggle.focus();
      return;
    }
    closePanel();
  });

  // Ses bağlamı ilk kullanıcı etkileşiminde oluşturulur (tarayıcı kuralı)
  ['pointerdown', 'keydown'].forEach((type) => {
    document.addEventListener(type, () => { getCtx(); }, { once: true, capture: true });
  });

  if (!api) {
    chatBtn.disabled = true;
    chatBtn.title = tr('Sohbet kullanılamıyor');
    setConnMsg(tr('Sohbet kullanılamıyor.'));
  } else {
    if (typeof api.onEvent === 'function') api.onEvent(handleEvent);
    callApi('state').then((r) => applyState(normState(r), true));
    refreshTunnelInfo();
  }

  // Oturum süresi (chatSession): kendi satırı ve arkadaş durumu için; dakika değişince olay gelir
  const session = window.dc && window.dc.chatSession;
  if (session) {
    if (typeof session.onEvent === 'function') {
      session.onEvent((ev) => {
        if (!ev || ev.type !== 'session' || !ev.state || typeof ev.state !== 'object') return;
        sessState = ev.state;
        if (talkShown) renderUsers();
      });
    }
    if (typeof session.get === 'function') {
      Promise.resolve(session.get()).then((s) => {
        if (s && typeof s === 'object') { sessState = s; if (talkShown) renderUsers(); }
      }, () => {});
    }
  }
  // Arkadaş durumu süresi: 15 sn'de bir eskileri at (3 dk veri gelmezse satır kalkar)
  setInterval(pruneFriendStat, 15000);

  // Sohbet deposu: kayıtlı PM sekmeleri, okunmamışlar ve geçmiş (köprü yoksa bu blok atlanır)
  if (storeOn) {
    if (typeof store.onEvent === 'function') store.onEvent(onStoreEvent);
    refreshStore(true);
  }

  setOpen(lsGet(LS.open) !== '0', true); // ilk açılışta sohbet açık gelir
})();
