'use strict';
// Sohbet depolama arayüzü: açılış tercih penceresi, kota kutusu, bekleyen mesaj uyarı çubuğu
// ve Ayarlar penceresinde "Sohbet" bölümü.
// Saf yardımcılar DOM gerektirmez: Node'da module.exports, tarayıcıda window.DCChatStoreUI.
// Veri yalnız window.dc.chatStore (preload) üzerinden gelir; köprü yoksa DOM'a hiç dokunulmaz.
// Tüm metinler textContent ile yazılır; yeni kodda HTML dizgisiyle öğe kurulmaz.
(function () {
  'use strict';

  // ---------- Saf yardımcılar ----------
  const MB = 1048576;
  const QUOTA_STEP = 5 * MB;   // kota adımı (state.quota yoksa yedek)
  const CONFIRM_MS = 6000;     // "Tümünü sil" onay penceresi süresi

  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  // Virgül ondalık, en çok 1 hane; tam sayıysa ondalık yazılmaz (5 -> "5", 2.3 -> "2,3")
  function mbPlain(bytes) {
    const r = Math.round((num(bytes) / MB) * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1).replace('.', ',');
  }

  // Konuşma boyutu: 0,05 MB altı KB, değilse "2,3 MB"
  function fmtMB(bytes) {
    const n = num(bytes);
    if (n < 0.05 * MB) return Math.round(n / 1024) + ' KB';
    return mbPlain(n) + ' MB';
  }

  function quotaBytes(s) {
    const q = num(s && s.quota);
    return q || QUOTA_STEP * Math.max(1, Math.floor(Number(s && s.quotaSteps)) || 1);
  }

  function usedBytes(s) { return num(s && s.used); }
  // Dolu: kota doldu YA DA siradaki mesaj sigmadi (kullanim kotanin biraz altinda olsa da bekleyen mesaj varsa depo doludur).
  function isFull(s) { return usedBytes(s) >= quotaBytes(s) || pendingCount(s) > 0; }
  function pendingCount(s) { return Math.max(0, Math.floor(Number(s && s.pending)) || 0); }

  function usageText(s) {
    return tr('Sohbet depolama: ') + mbPlain(usedBytes(s)) + ' / ' + mbPlain(quotaBytes(s)) + ' MB';
  }

  function quotaTitle(s) { return tr('Sohbet deposu doldu (') + mbPlain(quotaBytes(s)) + ' MB)'; }
  function pendingText(n) { return n + tr(' mesaj bellekte bekliyor: depo dolu.'); }
  function kindText(kind) { return kind === 'room' ? tr('Oda') : tr('Özel mesaj'); }

  function convRowText(c) {
    return c.label + ' · ' + kindText(c.kind) + ' · ' + fmtMB(c.bytes) + ' · ' + (Number(c.count) || 0) + tr(' mesaj');
  }

  // Geçerli konuşmalar; en büyük önce, boyut eşitse ada göre (Türkçe sıralama)
  function sortConvs(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((c) => c && typeof c === 'object' && typeof c.id === 'string')
      .map((c) => ({
        id: c.id,
        kind: c.kind === 'room' ? 'room' : 'pm',
        label: String(c.label || c.id),
        bytes: num(c.bytes),
        count: Number(c.count) || 0,
        unread: Number(c.unread) || 0
      }))
      .sort((a, b) => (b.bytes - a.bytes) || a.label.localeCompare(b.label, 'tr'));
  }

  // Liste yeniden çizim imzası: içerik değişmeden DOM yenilenmez (odak korunur)
  function listSig(convs) {
    return convs.map((c) => [c.id, c.bytes, c.count, c.label].join('\u0001')).join('\u0002');
  }

  // Üç çevrimiçi durum. Geçersiz değer null döner.
  const PRESENCE_LABEL = {
    friends: tr('Arkadaşlara çevrimiçi ol'),
    hidden: tr('Çevrimdışı görün'),
    offline: tr('Çevrimdışı ol')
  };
  const PRESENCE_DESC = {
    friends: tr('Herkesin ortak genel odasında başlarsın: takma adın, durumun ve oraya yazdıkların odadakilere görünür.'),
    hidden: tr('Bağlı kalırsın, mesaj alıp gönderirsin; Lobi’ye bağlanılmaz, arkadaşlara durum/süre/müzik gitmez. Bir odadaysan oradakiler seni yine görür.'),
    offline: tr('Hiçbir bağlantı kurulmaz; mesaj gelmez. Geri dönünce yalnız daha önce alınıp okunmamış mesajların korunur.')
  };
  const MUSIC_CONSENT = tr('Dinlediğin YouTube parçasının adı ve bağlantı kimliği arkadaşlarına gösterilir. Yerel dosyalar ve ses bağlantıları paylaşılmaz.');
  const OFFLINE_NOTE = tr('Çevrimdışısın: Ayarlar > Sohbet’ten durumunu değiştir.');

  function presenceOf(v) {
    return v === 'friends' || v === 'hidden' || v === 'offline' ? v : null;
  }

  // Tercih kaydı. "Her açılışta sor" işaretliyse remember=false; değilse seçilen durum hatırlanır.
  // Durum seçili değilse ve sormak da işaretli değilse kayıt yoktur (null).
  function prefsPayload(presence, ask) {
    const p = presenceOf(presence);
    if (ask) return p ? { presence: p, remember: false } : { remember: false };
    return p ? { presence: p, remember: true } : null;
  }

  // Süre metni (chat-session-utils.fmtDuration ile birebir aynı; tarayıcıda o dosya yüklenmez):
  // "12 sa 40 dk" | "35 dk" | "2 sa" | "<1 dk"
  function fmtDur(ms) {
    const safe = Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0;
    const totalMin = Math.floor(safe / 60000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h === 0 && m === 0) return tr('<1 dk');
    if (h === 0) return m + tr(' dk');
    if (m === 0) return h + tr(' sa');
    return h + tr(' sa ') + m + tr(' dk');
  }

  // Kendi satırı: yalnız çevrimiçiyken (ms: şu anki oturum)
  function sessLine(ms) {
    return tr('Çevrimiçi · ') + fmtDur(ms);
  }

  // Arkadaş satırı: sess {cur: sn, tot: dk}. Metin: "Çevrimiçi · 12 dk"; ipucu: "Toplam 40 sa" (varsa)
  function friendSessText(sess) {
    if (!sess || typeof sess !== 'object') return { text: '', title: '' };
    const cur = Number(sess.cur);
    const tot = Number(sess.tot);
    const text = Number.isFinite(cur) && cur >= 0 ? tr('Çevrimiçi · ') + fmtDur(cur * 1000) : '';
    const title = Number.isFinite(tot) && tot > 0 ? tr('Toplam ') + fmtDur(tot * 60000) : '';
    return { text, title };
  }

  // Konuşma silme onayı (sağ tık > Geçmişi sil). bytes: konuşmanın gerçek boyutu
  function forgetText(bytes) {
    return tr('Bu sohbetin geçmişi silinecek (≈ ') + fmtMB(bytes) + tr(' boşalır). Geri alınamaz.');
  }

  // Hata metni: {error:{text}} ya da {error:'metin'}; yoksa verilen varsayılan
  function errText(r, fallback) {
    const e = r && r.error;
    if (e && typeof e === 'object' && typeof e.text === 'string' && e.text) return e.text;
    if (typeof e === 'string' && e) return e;
    return fallback;
  }

  const pure = {
    MB, QUOTA_STEP, CONFIRM_MS, fmtMB, mbPlain, usageText, quotaBytes, isFull, pendingCount,
    quotaTitle, pendingText, kindText, convRowText, sortConvs, listSig, prefsPayload, errText,
    PRESENCE_LABEL, PRESENCE_DESC, MUSIC_CONSENT, OFFLINE_NOTE, presenceOf, fmtDur, sessLine,
    friendSessText, forgetText
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  if (typeof window === 'undefined' || !window.document) return;
  window.DCChatStoreUI = pure;

  const store = window.dc && window.dc.chatStore;
  if (!store) return; // köprü yoksa arayüz hiç kurulmaz (eski davranış)

  // ---------- Durum ----------
  const doc = document;
  const panel = doc.getElementById('chatPanel');
  const chatBtn = doc.getElementById('chatBtn');
  const R = {};                // DOM referansları
  let st = null;               // son depo durumu
  let quotaMode = null;        // null | 'auto' (dolu, kendiliğinden açıldı) | 'manage' (Ayarlar'dan)
  let wantQuota = false;       // tercih penceresi açıkken kota olayı geldi: pencere kapanınca göster
  let prefDone = false;        // tercih bu oturumda verildi (yeniden sorulmaz)
  let returnFocus = null;      // modal kapanınca odak buraya döner
  let confirmT = 0;
  let confirmArmed = false;
  let busy = false;
  let rowsSig = null;
  const picked = new Set();    // kota kutusunda seçili konuşma id'leri

  // ---------- DOM yardımcıları ----------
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

  function withId(n, id) { n.id = id; return n; }

  // Aynı metin yeniden yazılmaz (gözlemci döngüsünü ve odak kaymasını önler)
  function setText(n, t) {
    if (!n) return;
    const s = t == null ? '' : String(t);
    if (n.textContent !== s) n.textContent = s;
  }

  // Depo çağrısı: her zaman {ok,...} biçiminde çözülür; istisna yutulur
  function call(name, ...args) {
    try {
      return Promise.resolve(store[name](...args)).then(
        (r) => r || { ok: false, error: tr('Boş yanıt.') },
        (e) => ({ ok: false, error: String((e && e.message) || e) })
      );
    } catch (e) {
      return Promise.resolve({ ok: false, error: String((e && e.message) || e) });
    }
  }

  function radio(id, name, value, label, desc) {
    const w = el('label', 'cs-radio');
    const inp = el('input');
    inp.type = 'radio';
    inp.id = id;
    inp.name = name;
    inp.value = value;
    const body = el('span', 'cs-radio-body');
    body.appendChild(el('span', 'cs-radio-t', label));
    if (desc) {
      const d = el('span', 'cs-hint', desc);
      d.id = id + 'Desc';
      inp.setAttribute('aria-describedby', d.id);
      body.appendChild(d);
    }
    w.append(inp, body);
    return { w, inp };
  }

  function check(id, label, checked) {
    const w = el('label', 'cs-check');
    const inp = el('input');
    inp.type = 'checkbox';
    inp.id = id;
    inp.checked = !!checked;
    w.append(inp, doc.createTextNode(' ' + label));
    return { w, inp };
  }

  // ---------- Modal yardımcıları (odak içeride kalır, kapanınca geri döner) ----------
  function focusables(m) {
    return Array.from(m.querySelectorAll('button, input, select, textarea, [tabindex]'))
      .filter((n) => !n.disabled && n.tabIndex >= 0 && !n.closest('[hidden]'));
  }

  function openModal(m, focusEl) {
    if (!m || !m.hidden) return;
    returnFocus = doc.activeElement;
    m.hidden = false;
    const target = focusEl || focusables(m)[0] || m;
    if (target && typeof target.focus === 'function') target.focus();
  }

  function closeModal(m) {
    if (!m || m.hidden) return;
    m.hidden = true;
    const back = returnFocus;
    returnFocus = null;
    if (back && back.isConnected && typeof back.focus === 'function') back.focus();
  }

  function onModalKey(m, e, onEsc) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (onEsc) onEsc();
      return;
    }
    if (e.key !== 'Tab') return;
    const f = focusables(m);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    const a = doc.activeElement;
    if (!m.contains(a)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }

  function makeModal(labelId, onEsc) {
    const m = el('div', 'cs-modal');
    m.hidden = true;
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-labelledby', labelId);
    m.addEventListener('keydown', (e) => onModalKey(m, e, onEsc));
    const card = el('div', 'cs-card');
    m.appendChild(card);
    doc.body.appendChild(m);
    return { m, card };
  }

  // ---------- Tercih penceresi (açılışta, karar verilene kadar kapanmaz) ----------
  function buildPref() {
    const { m, card } = makeModal('csPrefTitle', null);
    R.pref = m;
    card.appendChild(withId(el('h3', 'cs-title', tr('Çevrimiçi durumun')), 'csPrefTitle'));

    const fs = el('fieldset', 'cs-fset');
    fs.appendChild(el('legend', 'cs-legend', tr('Durumunu seç')));
    R.prefFriends = radio('csPrefFriends', 'csPref', 'friends', PRESENCE_LABEL.friends, PRESENCE_DESC.friends);
    R.prefHidden = radio('csPrefHidden', 'csPref', 'hidden', PRESENCE_LABEL.hidden, PRESENCE_DESC.hidden);
    R.prefOffline = radio('csPrefOffline', 'csPref', 'offline', PRESENCE_LABEL.offline, PRESENCE_DESC.offline);
    fs.append(R.prefFriends.w, R.prefHidden.w, R.prefOffline.w);

    R.prefRemember = check('csPrefRemember', tr('Tercihimi hatırla'), true);
    R.prefMsg = el('div', 'cs-status');
    R.prefMsg.setAttribute('role', 'status');
    R.prefGo = btn(tr('Devam'), 'primary', onPrefGo);
    const row = el('div', 'chat-row cs-foot');
    row.appendChild(R.prefGo);
    card.append(fs, R.prefRemember.w, R.prefMsg, row);
  }

  // Seçili durum: friends | hidden | offline (varsayılan Arkadaşlara çevrimiçi ol)
  function pickedPresence() {
    if (R.prefHidden.inp.checked) return 'hidden';
    if (R.prefOffline.inp.checked) return 'offline';
    return 'friends';
  }

  function showPref() {
    const p = (st && st.prefs) || {};
    R.prefHidden.inp.checked = p.presence === 'hidden';
    R.prefOffline.inp.checked = p.presence === 'offline';
    R.prefFriends.inp.checked = p.presence !== 'hidden' && p.presence !== 'offline';
    R.prefRemember.inp.checked = true;
    setText(R.prefMsg, '');
    openModal(R.pref, R.prefFriends.inp);
  }

  function closePref() {
    closeModal(R.pref);
    if (wantQuota) {
      wantQuota = false;
      if (st) apply(st, true);
    }
  }

  function onPrefGo() {
    if (busy) return;
    const presence = pickedPresence();
    const remember = R.prefRemember.inp.checked;
    busy = true;
    R.prefGo.disabled = true;
    setText(R.prefMsg, '');
    call('decide', { presence, remember }).then((r) => {
      busy = false;
      R.prefGo.disabled = false;
      if (r.ok === false) { setText(R.prefMsg, errText(r, tr('Kaydedilemedi.'))); return; }
      prefDone = true;
      closePref();
    });
  }

  // ---------- Kota kutusu (dolu: otomatik; Ayarlar'dan: yönetim) ----------
  function buildQuota() {
    const { m, card } = makeModal('csQuotaTitle', () => closeQuota());
    R.quota = m;
    R.qTitle = withId(el('h3', 'cs-title', ''), 'csQuotaTitle');
    R.qText = el('p', 'cs-hint');
    R.qUsage = el('p', 'cs-hint');
    R.qEmpty = el('p', 'cs-hint', tr('Silinecek konuşma yok.'));
    R.qList = el('div', 'cs-list');
    R.qList.setAttribute('role', 'group');
    R.qList.setAttribute('aria-label', tr('Konuşmalar'));
    R.qDelSel = btn(tr('Seçilenleri sil'), 'danger', onDelSelected);
    R.qDelAll = btn(tr('Tümünü sil'), 'danger', onDelAll);
    R.qAdd = btn(tr('+5 MB ekle'), 'primary', onAddQuota);
    R.qClose = btn(tr('Şimdi değil'), 'ghost', () => closeQuota());
    R.qMsg = el('div', 'cs-status');
    R.qMsg.setAttribute('role', 'status');
    const row = el('div', 'chat-row cs-foot');
    row.append(R.qDelSel, R.qDelAll, R.qAdd, R.qClose);
    card.append(R.qTitle, R.qText, R.qUsage, R.qEmpty, R.qList, R.qMsg, row);
  }

  function updateSelBtn() {
    if (R.qDelSel) R.qDelSel.disabled = picked.size === 0;
  }

  function rebuildRows(convs) {
    R.qList.textContent = '';
    for (const c of convs) {
      const row = el('label', 'cs-row');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = picked.has(c.id);
      cb.addEventListener('change', () => {
        if (cb.checked) picked.add(c.id);
        else picked.delete(c.id);
        updateSelBtn();
      });
      row.append(cb, el('span', 'cs-row-t', convRowText(c)));
      R.qList.appendChild(row);
    }
  }

  function renderQuota() {
    if (!st || !R.quota) return;
    const convs = sortConvs(st.convs);
    const n = pendingCount(st);
    setText(R.qTitle, quotaMode === 'manage'
      ? tr('Sohbet deposu (') + mbPlain(quotaBytes(st)) + ' MB)'
      : quotaTitle(st));
    setText(R.qText, n ? pendingText(n) + tr(' Yer açmak için konuşma seç ya da depoyu büyüt.') : '');
    setText(R.qUsage, usageText(st));
    const sig = listSig(convs);
    if (sig !== rowsSig) {
      rowsSig = sig;
      rebuildRows(convs);
    }
    for (const id of Array.from(picked)) if (!convs.some((c) => c.id === id)) picked.delete(id);
    R.qList.hidden = convs.length === 0;
    R.qEmpty.hidden = convs.length > 0;
    R.qDelAll.disabled = convs.length === 0;
    setText(R.qClose, quotaMode === 'manage' ? tr('Kapat') : tr('Şimdi değil'));
    updateSelBtn();
  }

  function openQuota(mode) {
    if (!st) return;
    quotaMode = mode;
    renderQuota();
    openModal(R.quota, null);
  }

  function closeQuota() {
    if (!quotaMode) return;
    quotaMode = null;
    resetConfirm();
    closeModal(R.quota);
  }

  function resetConfirm() {
    clearTimeout(confirmT);
    confirmT = 0;
    confirmArmed = false;
    if (R.qDelAll) R.qDelAll.textContent = tr('Tümünü sil');
  }

  function onDelSelected() {
    const ids = Array.from(picked);
    if (!ids.length || busy) return;
    busy = true;
    call('clear', ids).then((r) => {
      busy = false;
      if (r.ok === false) { setText(R.qMsg, errText(r, tr('Silinemedi.'))); return; }
      picked.clear();
      setText(R.qMsg, tr('Seçilen konuşmalar silindi.'));
    });
  }

  // İki tık: ilki onay ister ("Emin misin? Geri alınamaz"), ikincisi siler; süre dolunca sıfırlanır
  function onDelAll() {
    if (busy) return;
    if (!confirmArmed) {
      confirmArmed = true;
      R.qDelAll.textContent = tr('Emin misin? Geri alınamaz');
      confirmT = setTimeout(resetConfirm, CONFIRM_MS);
      return;
    }
    resetConfirm();
    busy = true;
    call('clearAll').then((r) => {
      busy = false;
      if (r.ok === false) { setText(R.qMsg, errText(r, tr('Silinemedi.'))); return; }
      picked.clear();
      setText(R.qMsg, tr('Tüm sohbet geçmişi silindi.'));
    });
  }

  function onAddQuota() {
    if (busy) return;
    busy = true;
    call('addQuota').then((r) => {
      busy = false;
      if (r.ok === false) setText(R.qMsg, errText(r, tr('Kota artırılamadı.')));
      else setText(R.qMsg, tr('Depo 5 MB artırıldı.'));
    });
  }

  // ---------- Uyarı çubuğu (bekleyen mesaj) ve panel kapalıyken #chatBtn işareti ----------
  function buildBar() {
    R.bar = el('div', 'cs-warn');
    R.bar.setAttribute('role', 'status');
    R.bar.hidden = true;
    R.barText = el('span', 'cs-warn-t');
    R.barBtn = btn(tr('Çöz'), 'primary', () => openQuota('auto'));
    R.bar.append(R.barText, R.barBtn);
    if (chatBtn) {
      R.pend = el('span', 'cs-pend', '!');
      R.pend.hidden = true;
      chatBtn.appendChild(R.pend);
    }
  }

  function placeBar() {
    if (!panel || !R.bar) return;
    if (panel.firstChild !== R.bar) panel.insertBefore(R.bar, panel.firstChild);
  }

  function updateBar() {
    const n = pendingCount(st);
    R.bar.hidden = n === 0;
    setText(R.barText, pendingText(n));
  }

  function updateIndicator() {
    if (!R.pend) return;
    const n = pendingCount(st);
    const show = n > 0 && !!panel && panel.hidden;
    R.pend.hidden = !show;
    if (show) R.pend.title = pendingText(n);
  }

  // ---------- Ayarlar penceresinde "Sohbet" bölümü ----------
  function buildSet() {
    const sec = el('section', 'cs-set');
    sec.setAttribute('aria-labelledby', 'csSetTitle');
    sec.appendChild(withId(el('h3', 'settings-sec-t', tr('Sohbet')), 'csSetTitle'));
    R.set = sec;

    R.setUsage = el('p', 'cs-hint');
    R.setTrack = el('div', 'cs-bar');
    R.setTrack.setAttribute('role', 'progressbar');
    R.setTrack.setAttribute('aria-label', tr('Sohbet depolama kullanımı'));
    R.setTrack.setAttribute('aria-valuemin', '0');
    R.setTrack.setAttribute('aria-valuemax', '100');
    R.setFill = el('div', 'cs-fill');
    R.setTrack.appendChild(R.setFill);
    R.setManage = btn(tr('Depolamayı yönet'), 'ghost', () => openQuota('manage'));

    const fs = el('fieldset', 'cs-fset');
    fs.appendChild(el('legend', 'cs-legend', tr('Çevrimiçi durumu')));
    R.setFriends = radio('csSetFriends', 'csSetPresence', 'friends', PRESENCE_LABEL.friends, PRESENCE_DESC.friends);
    R.setHidden = radio('csSetHidden', 'csSetPresence', 'hidden', PRESENCE_LABEL.hidden, PRESENCE_DESC.hidden);
    R.setOffline = radio('csSetOffline', 'csSetPresence', 'offline', PRESENCE_LABEL.offline, PRESENCE_DESC.offline);
    R.setFriends.inp.addEventListener('change', onSetPresence);
    R.setHidden.inp.addEventListener('change', onSetPresence);
    R.setOffline.inp.addEventListener('change', onSetPresence);
    fs.append(R.setFriends.w, R.setHidden.w, R.setOffline.w);

    R.setAsk = check('csSetAsk', tr('Her açılışta sor'), false);
    R.setAsk.inp.addEventListener('change', onSetPresence);

    // Paylaşım: oturum süresi (varsayılan açık) ve müzik (varsayılan kapalı, açarken rıza penceresi)
    R.setShareSession = check('csSetShareSession', tr('Oturum süremi arkadaşlarıma göster'), true);
    R.setShareSession.inp.addEventListener('change', onShareSession);
    R.setShareSessionNote = el('p', 'cs-hint', tr('Yalnızca arkadaşlarına ve yalnızca çevrimiçiyken gider.'));
    R.setShareMusic = check('csSetShareMusic', tr('Dinlediğim müziği arkadaşlarıma göster'), false);
    R.setShareMusic.inp.addEventListener('change', onShareMusic);

    R.setMsg = el('div', 'cs-status');
    R.setMsg.setAttribute('role', 'status');
    R.setNote = el('p', 'cs-note',
      tr('Sohbet yerelde tutulur: kimlik, arkadaşlar, odalar, geçmiş ve okundu bilgisi bu bilgisayardan çıkmaz.'));

    sec.append(R.setUsage, R.setTrack, R.setManage, fs, R.setAsk.w,
      R.setShareSession.w, R.setShareSessionNote, R.setShareMusic.w, R.setMsg, R.setNote);
  }

  function ensureSet() {
    const modal = doc.getElementById('settingsModal');
    if (!modal || !R.set) return;
    const host = modal.querySelector('.settings-body') || modal.querySelector('.settings-panel') || modal;
    if (!host.contains(R.set)) host.appendChild(R.set);
  }

  function onSetPresence() {
    const presence = R.setFriends.inp.checked ? 'friends'
      : (R.setOffline.inp.checked ? 'offline' : (R.setHidden.inp.checked ? 'hidden' : null));
    const p = prefsPayload(presence, R.setAsk.inp.checked);
    if (!p) { setText(R.setMsg, tr('Önce bir çevrimiçi durum seç.')); return; }
    call('setPrefs', p).then((r) => {
      setText(R.setMsg, r.ok === false ? errText(r, tr('Kaydedilemedi.')) : tr('Kaydedildi.'));
    });
  }

  function onShareSession() {
    call('setPrefs', { shareSession: R.setShareSession.inp.checked }).then((r) => {
      setText(R.setMsg, r.ok === false ? errText(r, tr('Kaydedilemedi.')) : tr('Kaydedildi.'));
    });
  }

  // Müzik paylaşımı kapatılınca gönderilen parça hemen silinir (arkadaşlarda kalmasın)
  function clearNowPlaying() {
    const dc = window.dc && window.dc.chat;
    if (dc && typeof dc.setNowPlaying === 'function') {
      try { Promise.resolve(dc.setNowPlaying(null)).catch(() => {}); } catch (_) { /* yok say */ }
    }
  }

  function onShareMusic() {
    if (R.setShareMusic.inp.checked) {
      // Açmak için açık rıza: onaylanmadan kayıt yapılmaz
      openModal(R.consent, R.consentNo);
      return;
    }
    clearNowPlaying();
    call('setPrefs', { shareMusic: false }).then((r) => {
      setText(R.setMsg, r.ok === false ? errText(r, tr('Kaydedilemedi.')) : tr('Müzik paylaşımı kapalı.'));
    });
  }

  // Rıza penceresi (role=dialog, Esc = Vazgeç). Vazgeç: kutu işaretsiz kalır, hiçbir kayıt yazılmaz.
  function buildConsent() {
    const { m, card } = makeModal('csMusicTitle', () => cancelConsent());
    R.consent = m;
    card.appendChild(withId(el('h3', 'cs-title', tr('Müzik paylaşımı')), 'csMusicTitle'));
    card.appendChild(el('p', 'cs-hint', MUSIC_CONSENT));
    R.consentMsg = el('div', 'cs-status');
    R.consentMsg.setAttribute('role', 'status');
    R.consentOk = btn(tr('Aç'), 'primary', onConsentOk);
    R.consentNo = btn(tr('Vazgeç'), 'ghost', () => cancelConsent());
    const row = el('div', 'chat-row cs-foot');
    row.append(R.consentOk, R.consentNo);
    card.append(R.consentMsg, row);
  }

  function cancelConsent() {
    if (!R.consent || R.consent.hidden) return;
    closeModal(R.consent);
    R.setShareMusic.inp.checked = false;
    setText(R.consentMsg, '');
  }

  function onConsentOk() {
    if (busy) return;
    busy = true;
    R.consentOk.disabled = true;
    call('setPrefs', { shareMusic: true }).then((r) => {
      busy = false;
      R.consentOk.disabled = false;
      if (r.ok === false) { setText(R.consentMsg, errText(r, tr('Kaydedilemedi.'))); return; }
      setText(R.setMsg, tr('Müzik paylaşımı açık: yalnızca çevrimiçiyken ve arkadaşlarınla.'));
      R.setShareMusic.inp.checked = true;
      setText(R.consentMsg, '');
      closeModal(R.consent);
    });
  }

  function paintSet() {
    if (!st || !R.set) return;
    const pct = Math.max(0, Math.min(100, Math.round((usedBytes(st) / quotaBytes(st)) * 100)));
    setText(R.setUsage, usageText(st));
    R.setFill.style.width = pct + '%';
    R.setTrack.setAttribute('aria-valuenow', String(pct));
    const pr = st.prefs && typeof st.prefs === 'object' ? st.prefs : {};
    R.setFriends.inp.checked = pr.presence === 'friends';
    R.setOffline.inp.checked = pr.presence === 'offline';
    R.setHidden.inp.checked = pr.presence !== 'friends' && pr.presence !== 'offline';
    R.setAsk.inp.checked = pr.remember === false;
    R.setShareSession.inp.checked = pr.shareSession !== false;
    // Rıza penceresi açıkken kutu, kullanıcının seçimini ezmesin
    if (R.consent && R.consent.hidden) R.setShareMusic.inp.checked = pr.shareMusic === true;
  }

  // ---------- Durum uygulama ----------
  // quotaEv: 'quota' olayı ya da açılış; yalnız bu durumda kota kutusu kendiliğinden açılır
  function apply(s, quotaEv) {
    if (!s || typeof s !== 'object') return;
    st = s;
    const pending = pendingCount(s);
    const prefs = s.prefs && typeof s.prefs === 'object' ? s.prefs : {};
    if (prefs.decided === false && !prefDone && R.pref.hidden) showPref();
    const needQuota = !!quotaEv && pending > 0 && isFull(s);
    if (!R.pref.hidden) {
      if (needQuota) wantQuota = true;
    } else if (needQuota && quotaMode !== 'manage') {
      openQuota('auto');
    } else if (quotaMode === 'auto' && (pending === 0 || !isFull(s))) {
      closeQuota();
    }
    if (quotaMode) renderQuota();
    updateBar();
    updateIndicator();
    paintSet();
  }

  function refresh(first) {
    return call('get').then((r) => {
      if (r.ok !== false && r.state) apply(r.state, !!first);
    });
  }

  function onEvent(ev) {
    if (!ev || typeof ev !== 'object' || !ev.state) return;
    apply(ev.state, ev.type === 'quota');
  }

  // ---------- Başlangıç ----------
  buildPref();
  buildQuota();
  buildBar();
  buildSet();
  buildConsent();
  placeBar();
  ensureSet();

  if (panel) {
    new MutationObserver(placeBar).observe(panel, { childList: true });
    new MutationObserver(updateIndicator).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  }
  const modal = doc.getElementById('settingsModal');
  if (modal) {
    new MutationObserver(ensureSet).observe(modal, { childList: true, subtree: true });
    new MutationObserver(() => { if (!modal.hidden) refresh(false); })
      .observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  }

  if (typeof store.onEvent === 'function') store.onEvent(onEvent);
  refresh(true);
})();
