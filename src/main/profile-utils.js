'use strict';
const { tr } = require('../shared/i18n');
// Çalışma alanı profilleri: saf doğrulama ve liste işlemleri. main.js (node) kullanır; testler node'da çalışır.
// Hiçbir işlem girdi nesnesini değiştirmez; her biri yeni bir store ({profiles:[...]}) ya da {error} döndürür.
(function (g) {
  const MAX_PROFILES = 30;
  const MAX_NAME = 40;
  const MAX_TABS = 20;
  const MAX_CWD = 1000;
  const MAX_URL = 2000;
  const MODEL_RE = /^[A-Za-z0-9._-]{0,100}$/;
  const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
  const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
  // Sağlayıcı kataloğu: node'da require, tarayıcıda window.DCProviders (providers.js önce yüklenmiş olmalı).
  const PV = typeof require === 'function' ? require('../shared/providers') : g.DCProviders;
  const SLOTS = PV.SLOTS;
  const LEGACY = PV.LEGACY_PANEL; // { claude: 'left', gemini: 'right' }

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  // Ad: metin, kırpılmış; boşsa null. Uzunluk karakter (kod noktası) olarak sınırlanır.
  function cleanName(raw) {
    if (typeof raw !== 'string') return null;
    const t = raw.trim();
    if (!t) return null;
    return Array.from(t).slice(0, MAX_NAME).join('');
  }

  function isHttpUrl(s) {
    try {
      const u = new URL(s);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (e) {
      return false;
    }
  }

  // Yuva paneli: sağlayıcı geçersizse yuvanın varsayılanı (sol: claude, sağ: gemini).
  function cleanPanel(raw, slot) {
    const p = isObj(raw) ? raw : {};
    const provider = PV.isProvider(p.provider) ? p.provider : PV.DEFAULT_PROVIDER[slot];
    const cwd = typeof p.cwd === 'string' && p.cwd.length <= MAX_CWD ? p.cwd : '';
    const model = typeof p.model === 'string' && MODEL_RE.test(p.model) ? p.model : '';
    const effort = EFFORTS.includes(p.effort) ? p.effort : '';
    return { provider, cwd, model, effort };
  }

  // Yuva düzenine çevirir: { left: {...}, right: {...} }.
  // Eski biçim (anahtarlar claude/gemini, sağlayıcı alanı yok): claude -> left, gemini -> right, sağlayıcı = o anahtar.
  // Yeni biçimde yuva anahtarı önceliklidir. Saf fonksiyon: girdi değişmez.
  function toSlotPanels(raw) {
    const panels = isObj(raw) ? raw : {};
    const out = {};
    for (const slot of SLOTS) {
      if (isObj(panels[slot])) {
        out[slot] = cleanPanel(panels[slot], slot);
        continue;
      }
      const legacyKey = Object.keys(LEGACY).find((k) => LEGACY[k] === slot && isObj(panels[k]));
      out[slot] = legacyKey ? cleanPanel({ ...panels[legacyKey], provider: legacyKey }, slot) : cleanPanel(null, slot);
    }
    return out;
  }

  // Sekmeler: yalnızca metin, kırpılmış, en çok 2000 karakter, http/https, tekrarsız, en çok 20.
  function cleanTabs(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const item of raw) {
      if (out.length >= MAX_TABS) break;
      if (typeof item !== 'string') continue;
      const url = item.trim();
      if (!url || url.length > MAX_URL || seen.has(url) || !isHttpUrl(url)) continue;
      seen.add(url);
      out.push(url);
    }
    return out;
  }

  // Temiz profil ({name, panels, tabs}) ya da null. Kimlik burada üretilmez (main süreç verir).
  function sanitizeProfile(raw) {
    if (!isObj(raw)) return null;
    const name = cleanName(raw.name);
    if (!name) return null;
    return {
      name,
      panels: toSlotPanels(raw.panels),
      tabs: cleanTabs(raw.tabs),
    };
  }

  // Diskten gelen store'u temizler: bozuk öğe, geçersiz/yinelenen kimlik atlanır; en çok 30 profil.
  function sanitizeStore(raw) {
    const list = isObj(raw) && Array.isArray(raw.profiles) ? raw.profiles : [];
    const profiles = [];
    const ids = new Set();
    for (const item of list) {
      if (profiles.length >= MAX_PROFILES) break;
      if (!isObj(item) || typeof item.id !== 'string' || !ID_RE.test(item.id) || ids.has(item.id)) continue;
      const pr = sanitizeProfile(item);
      if (!pr) continue;
      ids.add(item.id);
      profiles.push({ id: item.id, ...pr });
    }
    return { profiles };
  }

  // Aynı ad varsa ' (2)', ' (3)'... ekler; ad 40 karakteri aşmaz. exceptId: kendi adı sayılmaz (yeniden adlandırma).
  function uniqueName(profiles, name, exceptId) {
    const taken = new Set(profiles.filter((p) => p.id !== exceptId).map((p) => p.name));
    if (!taken.has(name)) return name;
    for (let n = 2; ; n++) {
      const suffix = ` (${n})`;
      const base = Array.from(name).slice(0, MAX_NAME - suffix.length).join('').trimEnd();
      const candidate = base + suffix;
      if (!taken.has(candidate)) return candidate;
    }
  }

  function addProfile(store, profile, id) {
    const list = sanitizeStore(store).profiles;
    if (list.length >= MAX_PROFILES) return { error: tr`Profil sınırına ulaşıldı (en fazla ${MAX_PROFILES}).` };
    if (typeof id !== 'string' || !ID_RE.test(id)) return { error: tr('Geçersiz profil kimliği.') };
    if (list.some((p) => p.id === id)) return { error: tr('Bu profil kimliği zaten var.') };
    const clean = sanitizeProfile(profile);
    if (!clean) return { error: tr('Profil verisi geçersiz.') };
    const name = uniqueName(list, clean.name, null);
    return { profiles: [...list, { id, ...clean, name }] };
  }

  function renameProfile(store, id, name) {
    const list = sanitizeStore(store).profiles;
    const idx = list.findIndex((p) => p.id === id);
    if (idx < 0) return { error: tr('Profil bulunamadı.') };
    const clean = cleanName(name);
    if (!clean) return { error: tr('Profil adı boş olamaz.') };
    const unique = uniqueName(list, clean, id);
    return { profiles: list.map((p, i) => (i === idx ? { ...p, name: unique } : p)) };
  }

  function deleteProfile(store, id) {
    const list = sanitizeStore(store).profiles;
    if (!list.some((p) => p.id === id)) return { error: tr('Profil bulunamadı.') };
    return { profiles: list.filter((p) => p.id !== id) };
  }

  const api = {
    MAX_PROFILES,
    MAX_NAME,
    MAX_TABS,
    sanitizeProfile,
    sanitizeStore,
    toSlotPanels,
    addProfile,
    renameProfile,
    deleteProfile,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCProfile = api;
})(typeof window !== 'undefined' ? window : globalThis);
