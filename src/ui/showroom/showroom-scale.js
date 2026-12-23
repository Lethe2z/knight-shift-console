'use strict';
// Vitrin eşya ölçeği: her eşyanın gerçekçi boyu (cm) → hedef piksel yüksekliği → çizim çarpanı.
// Referans: sovalye (şövalye sprite'ı, boy 170 cm) sahnede KNIGHT_PX piksel yüksekliğinde çizilir (size 32, ölçülmüş).
// Formül: px(cm) = READ_FLOOR_PX + cm * (KNIGHT_PX - READ_FLOOR_PX) / KNIGHT_CM.
//   READ_FLOOR_PX: okunabilirlik tabanı. Saf orantı 9,5 cm'lik kupayı ~2 piksel yapar (görünmez); taban ile
//   kupa ~6 px, teleskop ~27 px olur. Taban 0 yapılırsa tam orantı (px = cm * KNIGHT_PX / 170) kullanılır.
//   Taban yalnız küçük eşyaları büyütür; sıra (kupa < kitap < gitar < teleskop) korunur (doğrusal, artan).
// Saf mantık: çizim yapmaz, durum tutmaz. Hiçbir fonksiyon hata fırlatmaz: bilinmeyen kimlik null döner.
// Node'da module.exports, tarayıcıda window.DCVitrinScale. Veri: showroom-data.js (katalog yükseklikleri).
(function (g) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const dataApi = () => (isNode ? require('../../shared/showroom-data') : g.DCVitrinData);

  const KNIGHT_CM = 170;   // sovalye gerçek boyu (referans)
  const KNIGHT_PX = 36;    // sovalye sprite'ının sahnede (size 32) ölçülen yüksekliği, piksel
  const READ_FLOOR_PX = 4; // okunabilirlik tabanı (piksel); 0 = tam orantı
  const SCALE_MIN = 0.05;  // çarpan alt sınırı (güvenlik)
  const SCALE_MAX = 1;     // çarpan üst sınırı: eşyalar yalnız küçülür (büyütme çizimi kutusundan taşırır)

  // Gerçekçi gerçeklik yüksekliği (cm). Kimlikler showroom-data.js PROPS ile birebir (test bunu denetler).
  // Duvar eşyaları için: yüksekliği (ya da en uzun kenarı) yazılır.
  const CM = Object.freeze({
    'kitap': 14,          // kitap yığını (3-4 kitap)
    'saksi': 35,          // bitki saksısı + bitki
    'lamba': 45,          // masa lambası
    'saat': 30,           // duvar saati (çap)
    'kupa': 9.5,          // kupa
    'gitar': 100,         // elektro gitar
    'radyo': 25,          // retro radyo
    'kar-kuresi': 15,     // kar küresi
    'isik-zinciri': 12,   // ışık zinciri (lamba sırası yüksekliği)
    'kilic': 95,          // kılıç ve kalkan (kılıç uzunluğu)
    'lav-lambasi': 35,    // lav lambası
    'yay': 150,           // yay ve ok
    'dunya': 35,          // dünya küresi (standıyla)
    'neon': 25,           // neon tabela
    'blaster': 25,        // lazer tabanca
    'disko-topu': 30,     // disko topu (çap)
    'teleskop': 120,      // teleskop (tripod dahil)
    'kristal': 25,        // kristal
    'kum-saati': 30,      // kum saati
    'col-bayragi': 200,   // çöl bayrağı (direk + bayrak)
    'isin-kilici': 90,    // ışın kılıcı
    'robot-yardimci': 50, // robot yardımcı
  });

  const pxPerCm = () => (KNIGHT_PX - READ_FLOOR_PX) / KNIGHT_CM;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);

  // Gerçekçi cm değeri (yalnız kayıtlı kimlikler). Bilinmeyen: null.
  function cmOf(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(CM, id) ? CM[id] : null;
  }
  // cm → hedef piksel yüksekliği. Negatif/sayı olmayan girdi: null.
  function pxOfCm(cm) {
    if (!finite(cm) || cm < 0) return null;
    return READ_FLOOR_PX + cm * pxPerCm();
  }
  // Eşyanın hedef piksel yüksekliği.
  function targetPx(id) {
    const cm = cmOf(id);
    return cm === null ? null : pxOfCm(cm);
  }
  // Çizim çarpanı: hedef piksel / eşyanın doğal ÇİZİM yüksekliği. natH (ölçülen çizim yüksekliği, piksel) verilmezse
  // katalog yüksekliği kullanılır. Geçersiz ya da bilinmeyen kimlik: null.
  function scaleOf(id, natH) {
    const px = targetPx(id);
    const D = dataApi();
    if (px === null || !D || !D.PROP_BY_ID || !Object.prototype.hasOwnProperty.call(D.PROP_BY_ID, id)) return null;
    const nat = finite(natH) && natH > 0 ? natH : Number(D.PROP_BY_ID[id].h);
    if (!finite(nat) || nat <= 0) return null;
    const s = px / nat;
    return Math.min(SCALE_MAX, Math.max(SCALE_MIN, s));
  }
  // Doğal (w,h) → ölçekli (w,h) tamsayı. s null ise doğal değerler.
  function scaledDims(w, h, s) {
    if (!finite(w) || !finite(h)) return null;
    if (!finite(s) || s <= 0) return { w: Math.round(w), h: Math.round(h) };
    return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
  }
  // Sovalye referansına göre oran (eşyanın gerçek boyu / sovalye boyu). Test ve raporlama için.
  function ratioToKnight(id) {
    const cm = cmOf(id);
    return cm === null ? null : cm / KNIGHT_CM;
  }

  const api = {
    KNIGHT_CM, KNIGHT_PX, READ_FLOOR_PX, SCALE_MIN, SCALE_MAX, CM,
    pxPerCm, cmOf, pxOfCm, targetPx, scaleOf, scaledDims, ratioToKnight,
  };
  if (isNode) module.exports = api;
  else g.DCVitrinScale = api;
})(typeof window !== 'undefined' ? window : globalThis);
