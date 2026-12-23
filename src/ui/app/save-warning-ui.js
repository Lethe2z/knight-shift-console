'use strict';
// Kayıt dosyası uyarısı: bozuk bir kayıt son sağlam kopyadan geri yüklenince ya da sıfırlanınca kısa bir şerit gösterir.
// Metin yalnızca textContent ile yazılır (HTML olarak yorumlanmaz). Ana süreç {file, kind, ts} gönderir; file dosya adıdır.
(function () {
  const LABELS = { 'vitrin.json': tr('Vitrin'), 'progress.json': tr('İlerleme (XP)') };
  const label = (file) => LABELS[file] || String(file);

  function messageFor(n) {
    if (n.kind === 'restored') return tr('Kayıt dosyası (') + label(n.file) + tr(') bozuktu; son sağlam kopyadan geri yüklendi.');
    return tr('Kayıt dosyası (') + label(n.file) + tr(') bozuktu ve geri yüklenemedi; sıfırdan başlandı. Bozuk dosya yanına yedeklendi.');
  }

  let host = null;
  function ensureHost() {
    if (host && host.isConnected) return host;
    host = document.createElement('div');
    host.className = 'kayit-uyari-host';
    document.body.appendChild(host);
    return host;
  }

  function show(n) {
    if (!n || typeof n !== 'object') return;
    const el = document.createElement('div');
    el.className = 'kayit-uyari ' + (n.kind === 'reset' ? 'warn' : 'ok');
    el.setAttribute('role', 'status');
    el.title = tr('Kapatmak için tıkla');
    el.textContent = messageFor(n);
    el.addEventListener('click', () => el.remove());
    ensureHost().appendChild(el);
    setTimeout(() => el.remove(), 8000);
  }

  if (window.dc && typeof window.dc.onStorageNotice === 'function') window.dc.onStorageNotice(show);
})();
