'use strict';
// Grafik kalitesi: "high" (Yüksek, varsayılan) = yeni HD çizimler (DCSpritesHD, ChaseHD, DCPropsHD, vitrin HD karakterleri);
// "low" (Düşük) = eski hal: orijinal 16x16 sprite'lar, vitrin sahnesinde eski küçük eşyalar, DOM önizlemesi.
// Oda geometrisi ve ızgara (256x144) iki kalitede AYNI kalır; eski 192x112 oda geri gelmez.
// Üst çubuk (topChase/miniChase), mini kovalamacalar, profil pozları ve karakter ekranı önizlemeleri HER İKİ kalitede 16x16 kalır.
// Saf çekirdek: seçim fonksiyonları (pick*) durumdan bağımsızdır. Durum bellekte tutulur; kalıcı depolama
// init({load, save}) ile bağlanır (renderer.js: localStorage 'gfx.quality'). Tarayıcıda window.DCGfx, Node'da module.exports.
(function (g) {
  'use strict';

  const QUALITIES = Object.freeze(['high', 'low']);
  const DEFAULT = 'high';
  const HD_SIZE = 48;   // konsol HD sprite sınıfı (sprites-hd.js: 48 => N=3)
  const ORIG_SIZE = 16; // eski orijinal sprite boyutu

  let current = DEFAULT;
  let store = null;     // {load(), save(v)} — init ile bağlanır
  const listeners = new Set();

  // Geçersiz ya da tanınmayan değer varsayılana ('high') düşer.
  function normalize(v) {
    return typeof v === 'string' && QUALITIES.indexOf(v) !== -1 ? v : DEFAULT;
  }

  // Kalıcı depolamayı bağlar; yükler (bildirim yapılmaz: sahneler henüz kurulmadı). load/save hata atarsa yok sayılır.
  function init(opts) {
    const o = opts || {};
    store = typeof o.save === 'function' ? { load: o.load, save: o.save } : null;
    let v = DEFAULT;
    try {
      if (typeof o.load === 'function') v = o.load();
    } catch (e) {
      v = DEFAULT;
    }
    current = normalize(v);
    return current;
  }

  function get() { return current; }

  // Değer değiştiyse kaydeder ve dinleyicilere haber verir. Dönüş: uygulanan kalite.
  function set(v) {
    const n = normalize(v);
    const changed = n !== current;
    current = n;
    if (store) {
      try { store.save(n); } catch (e) { /* yoksay: kayıt başarısızsa bellekteki değer geçerli */ }
    }
    if (changed) {
      for (const cb of Array.from(listeners)) {
        try { cb(n); } catch (e) { console.error(tr('DCGfx dinleyicisi başarısız:'), e); }
      }
    }
    return n;
  }

  // Kalite değişince cb(yeniKalite) çağrılır. Dönüş: kaldırma fonksiyonu.
  function onChange(cb) {
    if (typeof cb !== 'function') return () => {};
    listeners.add(cb);
    return () => { listeners.delete(cb); };
  }

  function isHigh() { return current === 'high'; }

  // Karakter sprite'ı. who/skinId: HD çizim her iki karakter ve tüm skin'leri aynı yoldan çizer; sonuç yalnız kaliteye bağlıdır.
  function pickSprite(quality, who, skinId) {
    void who; void skinId;
    return normalize(quality) === 'high' ? { kind: 'hd', size: HD_SIZE } : { kind: 'orig', size: ORIG_SIZE };
  }

  // Sahne kurulumu: HD kovalamaca ya da eski kovalamaca.
  function pickScene(quality) {
    return normalize(quality) === 'high' ? 'chaseHD' : 'chase';
  }

  // Eşya: HD tanımı varsa ve kalite yüksekse 'hd', değilse 'orig'.
  function pickProp(quality, id, hasHd) {
    void id;
    return normalize(quality) === 'high' && !!hasHd ? 'hd' : 'orig';
  }

  // Vitrin karakter avatarı: yüksekte ve HD varsa tuval, değilse DOM önizlemesi.
  function pickAvatar(quality, hasHd) {
    return normalize(quality) === 'high' && !!hasHd ? 'canvasHD' : 'domPreview';
  }

  const api = {
    QUALITIES, DEFAULT, normalize, init, get, set, onChange, isHigh,
    pickSprite, pickScene, pickProp, pickAvatar,
  };
  g.DCGfx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
