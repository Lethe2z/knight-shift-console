'use strict';
// Tema kendi müziği ve "Otomatik çal" kuralları (saf fonksiyonlar, DOM yok).
// Veri (tema id -> kendi bağlantısı) music-defaults.js içindeki THEME_LINKS'tedir; burada yalnızca doğrulama ve karar.
// Tarayıcıda window.DCThemeMusic, node testlerinde module.exports olarak kullanılır.
(function (g) {
  // Tema kimliği için kayıtlı ham bağlantı. Harita yoksa, kimlik metin değilse ya da değer boşsa ''.
  function themeOwnUrl(themeId, links) {
    if (typeof themeId !== 'string' || !links || typeof links !== 'object') return '';
    if (!Object.prototype.hasOwnProperty.call(links, themeId)) return '';
    const v = links[themeId];
    return typeof v === 'string' ? v.trim() : '';
  }

  // Bağlantı yalnızca https ve geçerli bir YouTube adresiyse ref döner (parseYouTube sonucu); aksi halde null.
  function validThemeRef(raw, parseYouTube) {
    if (typeof raw !== 'string' || !/^https:\/\//i.test(raw.trim())) return null;
    if (typeof parseYouTube !== 'function') return null;
    return parseYouTube(raw.trim()) || null;
  }

  // Temanın kendi bağlantısının ref'i; yoksa ya da geçersizse null (UI düğmesi devre dışı kalır).
  function themeOwnRef(themeId, links, parseYouTube) {
    return validThemeRef(themeOwnUrl(themeId, links), parseYouTube);
  }

  // Otomatik çal: yalnızca açıkken ve temanın geçerli bağlantısı varken 'play'; diğer durumlarda 'none'.
  function autoPlayAction(enabled, themeId, links, parseYouTube) {
    if (enabled !== true) return 'none';
    return themeOwnRef(themeId, links, parseYouTube) ? 'play' : 'none';
  }

  // Kayıtlı tercih: varsayılan AÇIK; yalnızca kullanıcı açıkça kapattıysa (false) kapalı.
  function loadAutoPref(raw) {
    return raw !== false;
  }

  const api = { themeOwnUrl, validThemeRef, themeOwnRef, autoPlayAction, loadAutoPref };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCThemeMusic = api;
})(typeof window !== 'undefined' ? window : globalThis);
