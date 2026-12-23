'use strict';
// Ayarlar penceresinde "Atari" alt bölümü (Sohbet bölümünün altı): yalnız rıza durumu, takma ad ve yerel rekor.
// Saf yardımcılar Node'da module.exports; tarayıcıda window.DCAtariSettingsUI.
// Veri yalnız window.dc.atari.settings (preload) üzerinden gelir; köprü yoksa DOM'a hiç dokunulmaz.
// Metinler textContent ile yazılır; HTML dizgisiyle öğe kurulmaz.
(function () {
  'use strict';

  // Takma ad kuralı lobby-ui.js / lobi-core ile aynı: 2..20 karakter, harf, rakam, _ . -
  const NAME_RE = /^[\p{L}\p{N}_.\-]{2,20}$/u;
  const CONSENT_LABEL = tr('Atari skorumu herkese açık tabloda paylaş');
  const CONSENT_HINT = tr('Açıkken skorun ve takma adın herkese açık Atari tablosunda görünür. Kapalıyken skorun yalnız bu bilgisayarda kalır.');
  const NAME_HINT = tr('Takma ad 2 ile 20 karakter olmalı; tabloda bu adla görünürsün.');
  const NAME_BAD = tr('Takma ad 2 ile 20 karakter olmalı; harf, rakam, _ . - kullanılabilir.');

  function validName(s) {
    return typeof s === 'string' && NAME_RE.test(s);
  }

  function localText(best) {
    const n = Number(best);
    return tr('Yerel en yüksek skor: ') + (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
  }

  // Paylaşım açıkken ama gönderim yapılamıyorsa (Lobi kapalı ya da çevrimdışı) kısa not; diğer durumlarda boş.
  function netText(d) {
    if (!d || typeof d !== 'object') return '';
    if (d.consent !== true || d.networkAllowed === true) return '';
    return tr('Şu an skor gönderilmez (Lobi kapalı ya da çevrimdışısın); skorun yalnız bu bilgisayarda tutulur.');
  }

  const pure = { validName, CONSENT_LABEL, CONSENT_HINT, NAME_HINT, NAME_BAD, localText, netText };

  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  if (typeof window === 'undefined' || !window.document) return;
  window.DCAtariSettingsUI = pure;
  const bridge = window.dc && window.dc.atari && window.dc.atari.settings;
  if (!bridge) return; // köprü yoksa arayüz hiç kurulmaz

  const doc = document;
  const R = {};
  let dirtyName = false; // kullanıcı ad alanını değiştirdi: yenilemede üzerine yazılmaz
  let busy = false;

  function el(tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function setText(n, t) {
    if (!n) return;
    const s = t == null ? '' : String(t);
    if (n.textContent !== s) n.textContent = s;
  }
  // Köprü çağrısı: her zaman {ok,...} ile çözülür; istisna yutulur
  function call(name, ...args) {
    try {
      return Promise.resolve(bridge[name](...args)).then(
        (r) => r || { ok: false, error: tr('Boş yanıt.') },
        (e) => ({ ok: false, error: String((e && e.message) || e) })
      );
    } catch (e) {
      return Promise.resolve({ ok: false, error: String((e && e.message) || e) });
    }
  }
  function errText(r, fallback) {
    const e = r && r.error;
    return typeof e === 'string' && e ? e : fallback;
  }

  function build() {
    const sec = el('section', 'atari-set');
    sec.id = 'atariSettingsSec';
    sec.setAttribute('aria-labelledby', 'atariSetTitle');
    const h3 = el('h3', 'settings-sec-t', 'Atari');
    h3.id = 'atariSetTitle';

    R.consent = el('input');
    R.consent.type = 'checkbox';
    R.consent.id = 'atariSetConsent';
    const lab = el('label', 'cs-check');
    lab.append(R.consent, doc.createTextNode(' ' + CONSENT_LABEL));
    R.consentHint = el('p', 'cs-hint', CONSENT_HINT);

    R.nameIn = el('input');
    R.nameIn.type = 'text';
    R.nameIn.id = 'atariSetName';
    R.nameIn.maxLength = 20;
    R.nameIn.placeholder = tr('Takma ad');
    R.nameIn.setAttribute('aria-label', tr('Takma ad'));
    R.nameIn.addEventListener('input', () => { dirtyName = true; });
    R.save = el('button', 'btn sm primary', tr('Kaydet'));
    R.save.type = 'button';
    R.save.addEventListener('click', onSaveName);
    const row = el('div', 'chat-row');
    row.append(R.nameIn, R.save);
    R.nameHint = el('p', 'cs-hint', NAME_HINT);

    R.local = el('p', 'cs-hint');
    R.net = el('p', 'cs-hint');
    R.msg = el('div', 'cs-status');
    R.msg.setAttribute('role', 'status');

    R.consent.addEventListener('change', onConsent);
    sec.append(h3, lab, R.consentHint, R.nameHint, row, R.local, R.net, R.msg);
    R.sec = sec;
  }

  function refresh() {
    if (busy) return;
    call('get').then((r) => {
      if (r.ok === false) { setText(R.msg, errText(r, tr('Atari bilgisi okunamadı.'))); return; }
      R.consent.checked = r.consent === true;
      if (!dirtyName && doc.activeElement !== R.nameIn) R.nameIn.value = typeof r.name === 'string' ? r.name : '';
      setText(R.local, localText(r.best));
      setText(R.net, netText(r));
    });
  }

  function onConsent() {
    const want = R.consent.checked;
    busy = true;
    setText(R.msg, '');
    call('setConsent', want).then((r) => {
      busy = false;
      if (r.ok === false) {
        R.consent.checked = !want;
        setText(R.msg, errText(r, tr('Kaydedilemedi.')));
        return;
      }
      setText(R.msg, want ? tr('Paylaşım açık.') : tr('Paylaşım kapalı.'));
      refresh();
    });
  }

  function onSaveName() {
    const name = R.nameIn.value.trim();
    if (!validName(name)) { setText(R.msg, NAME_BAD); return; }
    busy = true;
    setText(R.msg, '');
    call('setName', name).then((r) => {
      busy = false;
      if (r.ok === false) { setText(R.msg, errText(r, tr('Kaydedilemedi.'))); return; }
      dirtyName = false;
      setText(R.msg, tr('Takma ad kaydedildi.'));
      refresh();
    });
  }

  // Sohbet bölümünün (cs-set) hemen altına; yoksa penceren sonuna. Zaten varsa dokunmaz.
  function ensure() {
    const modal = doc.getElementById('settingsModal');
    if (!modal || !R.sec) return;
    const host = modal.querySelector('.settings-body') || modal.querySelector('.settings-panel') || modal;
    if (host.contains(R.sec)) return;
    const anchor = host.querySelector('.cs-set');
    if (anchor && anchor.parentNode === host) host.insertBefore(R.sec, anchor.nextSibling);
    else host.appendChild(R.sec);
  }

  build();
  ensure();
  const modal = doc.getElementById('settingsModal');
  if (modal) {
    new MutationObserver(ensure).observe(modal, { childList: true, subtree: true });
    new MutationObserver(() => { if (!modal.hidden) refresh(); })
      .observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  }
  refresh();
})();
