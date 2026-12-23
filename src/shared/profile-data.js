'use strict';
// Profil pozları: SAF veri ve yardımcılar. Node'da (module.exports) ve tarayıcıda (window.DCProfile) çalışır.
// Poz seviye kilitleri TEK yerde: POSE_LEVELS. Seviyeyi değiştirmek için yalnızca oradaki sayıyı düzenleyin.
// Girdi nesnesi değiştirilmez; sanitizeProfile her zaman yeni nesne döner.
(function (g) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const ID_RE = /^[a-z0-9_-]{1,24}$/;

  // Seviye kilitleri (poz kimliği -> açılış seviyesi). Başlangıçta seviye 1'de olanlar açıktır.
  const POSE_LEVELS = Object.freeze({
    'tavuk-bindirme': 1,
    'selfie': 1,
    'yumurta-saskinligi': 5,
    'dans-ikilisi': 12,
    'tavuk-kalkani': 20,
    'destansi-bakis': 1,
    'kilic-selami': 1,
    'ejderha-golgesi': 8,
    'tavuk-krali': 16,
    'son-savas': 25,
  });

  // Tablo: ad, tür (komik | ciddi), seviye (POSE_LEVELS'ten) ve kısa açıklama.
  const POSE_TABLE = [
    ['tavuk-bindirme', tr('Tavuk Bindirme'), 'funny', tr('Tavuk şövalyenin kafasında oturur.')],
    ['selfie', tr('Tavuklu Selfie'), 'funny', tr('Şövalye kolunu uzatmış, tavuk yanında poz verir; minik flaş.')],
    ['yumurta-saskinligi', tr('Yumurta Şaşkınlığı'), 'funny', tr('Tavuk yumurta bırakmış, şövalyenin üstünde \'!\'.')],
    ['dans-ikilisi', tr('Dans İkilisi'), 'funny', tr('İkisi de zıplıyor; etrafta notalar.')],
    ['tavuk-kalkani', tr('Tavuk Kalkanı'), 'funny', tr('Şövalye tavuğun arkasına saklanmış, tavuk kabarık.')],
    ['destansi-bakis', tr('Destansı Bakış'), 'serious', tr('Kılıç yere dayalı, tavuk yanında kararlı; arkada rüzgârlı ışık.')],
    ['kilic-selami', tr('Kılıç Selamı'), 'serious', tr('Kılıç dik tutulmuş, tavuk başını eğip selam veriyor.')],
    ['ejderha-golgesi', tr('Ejderha Gölgesi'), 'serious', tr('Arkada büyük ejderha silueti ve alev kızılı gökyüzü.')],
    ['tavuk-krali', tr('Tavuk Kralı'), 'serious', tr('Şövalye diz çökmüş, tavuğun başında taç.')],
    ['son-savas', tr('Son Savaş'), 'serious', tr('Sırt sırta; kılıç yukarıda, yıldırım ve parlama.')],
  ];

  const POSES = Object.freeze(POSE_TABLE.map(([id, name, kind, desc]) => Object.freeze({
    id, name, kind, level: POSE_LEVELS[id], desc,
  })));
  const POSE_IDS = Object.freeze(POSES.map((p) => p.id));
  const DEFAULT_POSE = 'destansi-bakis';

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const poseById = (id) => (typeof id === 'string' ? POSES.find((p) => p.id === id) || null : null);
  const isPoseId = (s) => typeof s === 'string' && ID_RE.test(s) && !!poseById(s);
  const poseUnlocked = (id, level) => {
    const p = poseById(id);
    return !!p && Number.isFinite(level) && level >= p.level;
  };
  const unlockedPoses = (level) => POSES.filter((p) => poseUnlocked(p.id, level));
  const defaultPose = () => DEFAULT_POSE;
  // Görünüm kimliği (skin): ID_RE'ye uyan metin ya da null (= seçili karakteri kullan).
  const lookId = (v) => (typeof v === 'string' && ID_RE.test(v) ? v : null);

  // Bozuk / eksik veri: poz geçersizse varsayılan; görünüm yalnızca geçerli kimlik ya da null.
  function sanitizeProfile(raw) {
    const r = isObj(raw) ? raw : {};
    const lk = isObj(r.look) ? r.look : {};
    return {
      pose: isPoseId(r.pose) ? r.pose : DEFAULT_POSE,
      look: { k: lookId(lk.k), c: lookId(lk.c) },
    };
  }

  const api = {
    POSE_LEVELS, POSES, POSE_IDS, DEFAULT_POSE, ID_RE,
    poseById, isPoseId, poseUnlocked, unlockedPoses, defaultPose, lookId, sanitizeProfile,
  };
  if (isNode) module.exports = api;
  else g.DCProfile = api;
})(typeof window !== 'undefined' ? window : globalThis);
