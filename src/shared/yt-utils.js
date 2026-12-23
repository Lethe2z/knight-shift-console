'use strict';
// YouTube bağlantılarını ayrıştırır; gömme (embed), kanonik ve oEmbed adreslerini üretir.
// Saf fonksiyonlar: tarayıcıda (renderer.js), main.js'te ve node testlerinde çalışır.
// Kimlikler burada doğrulanır; iframe adresine yalnızca doğrulanmış ve kodlanmış değerler girer.
(function (g) {
  const VID_RE = /^[A-Za-z0-9_-]{6,20}$/;
  const LIST_RE = /^[A-Za-z0-9_-]{10,64}$/;
  const YT_HOSTS = ['youtube.com', 'youtube-nocookie.com', 'youtu.be'];
  const EMBED_BASE = 'https://www.youtube.com/embed/';
  // Kanonik adres (başlık sorgusu için): yalnızca bu biçimler kabul edilir.
  const CANON_RE = /^https:\/\/www\.youtube\.com\/(?:watch\?v=([A-Za-z0-9_-]{6,20})|playlist\?list=([A-Za-z0-9_-]{10,64}))$/;

  const isVideoId = (s) => typeof s === 'string' && VID_RE.test(s);
  const isListId = (s) => typeof s === 'string' && LIST_RE.test(s);

  // Ana makine adı (www./m./music. öneki atılmış) ya da null (http/https dışı veya geçersiz adres).
  function hostOf(raw) {
    try {
      const u = new URL(String(raw).trim());
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      return u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    } catch (e) {
      return null;
    }
  }

  // YouTube'a ait bir adres mi? (geçersiz kimlik taşısa bile true; ayrıştırma ayrıca yapılır)
  function isYouTubeUrl(raw) {
    const h = hostOf(raw);
    return !!h && YT_HOSTS.includes(h);
  }

  // -> null | { vid, list, mix, kind }   kind: 'video' | 'playlist' | 'video-in-list'
  // Geçersiz kimlikli parametre yok sayılır; hiç geçerli kimlik kalmazsa null.
  function parseYouTube(raw) {
    if (!isYouTubeUrl(raw)) return null;
    const host = hostOf(raw);
    let u;
    try { u = new URL(String(raw).trim()); } catch (e) { return null; }
    let vid = null;
    if (host === 'youtu.be') {
      vid = u.pathname.slice(1).split('/')[0];
    } else if (u.pathname === '/watch') {
      vid = u.searchParams.get('v');
    } else {
      const m = /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(u.pathname);
      if (m && m[1] !== 'videoseries') vid = m[1];
    }
    const v = isVideoId(vid) ? vid : null;
    const listRaw = u.searchParams.get('list');
    const l = isListId(listRaw) ? listRaw : null;
    if (!v && !l) return null;
    return {
      vid: v,
      list: l,
      mix: !!l && l.startsWith('RD'),
      kind: v && l ? 'video-in-list' : v ? 'video' : 'playlist',
    };
  }

  // Gömme adresi. Kimlikler yeniden doğrulanır ve kodlanır.
  function embedUrl(ref) {
    if (!ref) return null;
    // Radyo: yalnızca tek video için, 0..86400 tamsayı başlangıç saniyesi
    const st = Number.isInteger(ref.start) && ref.start > 0 && ref.start <= 86400 ? '&start=' + ref.start : '';
    const vid = isVideoId(ref.vid) ? ref.vid : null;
    const list = isListId(ref.list) ? ref.list : null;
    // start yalnız tek video (video+list dahil) dallarında; videoseries'te başlangıç anlamsız
    if (vid && list) {
      return EMBED_BASE + encodeURIComponent(vid) + '?list=' + encodeURIComponent(list) +
        '&autoplay=1&rel=0&enablejsapi=1' + st;
    }
    if (list) return EMBED_BASE + 'videoseries?list=' + encodeURIComponent(list) + '&autoplay=1&rel=0&enablejsapi=1';
    if (vid) return EMBED_BASE + encodeURIComponent(vid) + '?autoplay=1&rel=0&enablejsapi=1' + st;
    return null;
  }

  // Öğenin kanonik adresi (başlık için). Video öncelikli.
  function canonicalUrl(ref) {
    if (!ref) return null;
    if (isVideoId(ref.vid)) return 'https://www.youtube.com/watch?v=' + ref.vid;
    if (isListId(ref.list)) return 'https://www.youtube.com/playlist?list=' + ref.list;
    return null;
  }

  // Yalnızca kanonik biçimdeki adres için oEmbed uç noktası; değilse null.
  function oembedUrl(url) {
    const m = CANON_RE.exec(String(url));
    if (!m) return null;
    const canon = m[1] ? 'https://www.youtube.com/watch?v=' + m[1] : 'https://www.youtube.com/playlist?list=' + m[2];
    return 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(canon);
  }

  const api = { isVideoId, isListId, isYouTubeUrl, parseYouTube, embedUrl, canonicalUrl, oembedUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCYt = api;
})(typeof window !== 'undefined' ? window : globalThis);
