'use strict';
// Oda radyosu: SAF mantık (doğrulama, eşzamanlama planı, yayın kararı). Ses AKTARILMAZ; yalnızca eşzamanlı KOMUT:
// {videoId, konum, çalıyor mu}. Dinleyici kendi YouTube oynatıcısıyla aynı videoyu açar ve konuma sarar.
// Node'da (module.exports) ve tarayıcıda (window.DCRadio) çalışır.
(function (g) {
  const VID_RE = /^[A-Za-z0-9_-]{11}$/;   // YouTube video kimliği tam 11 karakter
  const MAX_POS = 24 * 3600;              // saniye (24 saat)
  const MAX_SEQ = 1e9;
  const LIMITS = Object.freeze({
    RADIO_BURST: 3,          // yayıncı kovası: kapasite 3,
    RADIO_PER_SEC: 0.5,      // 2 saniyede 1 komut
    HEARTBEAT_MS: 10000,     // yayıncı en çok 10 sn'de bir konum bildirir
    JUMP_SEC: 4,             // beklenen konumdan bu kadar sapma = atlama/sarma (hemen yayınla)
    DRIFT_SEC: 3,            // dinleyici bu kadar kayarsa sarar
    MAX_AGE_MS: 10 * 60 * 1000, // imzalı komutun en çok yaşı (geç katılana önbellekten verilirken)
    DEFAULT_VOLUME: 0.5,     // dinleyici varsayılan sesi
  });

  const isVideoId = (s) => typeof s === 'string' && VID_RE.test(s);
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

  // Yayıncıdan gelen/giden komut. Kapalı: {on:false, seq}. Açık: {on:true, vid, pos, playing, seq}
  // Dönüş: {ok:true, radio} (YENİ nesne) | {ok:false, reason}
  function validateRadio(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'format' };
    if (!Number.isInteger(raw.seq) || raw.seq < 0 || raw.seq > MAX_SEQ) return { ok: false, reason: 'seq' };
    if (typeof raw.on !== 'boolean') return { ok: false, reason: 'on' };
    if (!raw.on) return { ok: true, radio: { on: false, seq: raw.seq } };
    if (!isVideoId(raw.vid)) return { ok: false, reason: 'vid' };
    if (!isNum(raw.pos) || raw.pos < 0 || raw.pos > MAX_POS) return { ok: false, reason: 'pos' };
    if (typeof raw.playing !== 'boolean') return { ok: false, reason: 'playing' };
    return { ok: true, radio: { on: true, vid: raw.vid, pos: Math.round(raw.pos * 10) / 10, playing: raw.playing, seq: raw.seq } };
  }

  // Alındığı andan itibaren beklenen konum (saniye)
  function expectedPos(radio, receivedAt, now) {
    if (!radio || !radio.on) return 0;
    const el = radio.playing ? Math.max(0, now - receivedAt) / 1000 : 0;
    return Math.min(MAX_POS, radio.pos + el);
  }

  // Dinleyici planı. cur: {vid, pos|null, playing} yerel oynatıcının durumu (yoksa null).
  // Dönüş: {action:'stop'} | {action:'load', vid, start} | {action:'seek', pos} | {action:'play'} | {action:'pause'} | {action:'none'}
  function planSync(cur, radio, receivedAt, now) {
    if (!radio || !radio.on) return { action: 'stop' };
    const want = expectedPos(radio, receivedAt, now);
    if (!cur || cur.vid !== radio.vid) return { action: 'load', vid: radio.vid, start: Math.floor(want) };
    if (radio.playing && !cur.playing) return { action: 'play' };
    if (!radio.playing && cur.playing) return { action: 'pause' };
    if (isNum(cur.pos) && Math.abs(cur.pos - want) > LIMITS.DRIFT_SEC) return { action: 'seek', pos: Math.floor(want) };
    return { action: 'none' };
  }

  // Yayıncı: şimdi komut gönderilmeli mi? last: {vid, playing, pos, at, on}|null, cur: {vid, pos, playing}
  function shouldPublish(last, cur, now) {
    if (!cur || !isVideoId(cur.vid)) return false;
    if (!last || !last.on) return true;
    if (last.vid !== cur.vid || last.playing !== cur.playing) return true;
    const exp = last.playing ? last.pos + Math.max(0, now - last.at) / 1000 : last.pos;
    if (isNum(cur.pos) && Math.abs(cur.pos - exp) > LIMITS.JUMP_SEC) return true;
    return now - last.at >= LIMITS.HEARTBEAT_MS;
  }

  // Sunucu önbelleğinden geç katılana: bekleme süresi kadar ilerletilmiş komut (çalıyorsa)
  function ageRadio(radio, ageMs) {
    if (!radio || !radio.on) return radio;
    if (!radio.playing) return { ...radio };
    return { ...radio, pos: Math.min(MAX_POS, Math.round((radio.pos + Math.max(0, ageMs) / 1000) * 10) / 10) };
  }

  // YouTube iframe bilgisinden (infoDelivery) çalma bilgisi. Güvenilmeyen girdi: yalnızca sayı/kimlik alınır.
  function readInfoDelivery(info) {
    if (!info || typeof info !== 'object') return null;
    const out = {};
    if (isNum(info.currentTime) && info.currentTime >= 0 && info.currentTime <= MAX_POS) out.pos = info.currentTime;
    if (Number.isInteger(info.playerState)) out.state = info.playerState; // 1 çalıyor, 2 duraklatıldı
    const vd = info.videoData;
    if (vd && typeof vd === 'object' && isVideoId(vd.video_id)) out.vid = vd.video_id;
    return Object.keys(out).length ? out : null;
  }

  const api = { LIMITS, VID_RE, isVideoId, validateRadio, expectedPos, planSync, shouldPublish, ageRadio, readInfoDelivery };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCRadio = api;
})(typeof window !== 'undefined' ? window : globalThis);
