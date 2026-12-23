'use strict';
// Tema arka plan bulanıklığı (0-12 px). Saf kurallar burada: clamp, CSS değeri, kalıcı değer yükleme/kaydetme.
// Yalnız tema ARKA PLANI bulanıklaşır (body::before/::after, #aurora, #fx, tema canavar tuvalleri); paneller,
// metinler, maskotlar ve vitrin net kalır. 0 iken <html> üzerinde .bg-blur sınıfı YOKTUR: hiçbir filter uygulanmaz (CPU).
// Uygulama: <html style="--bg-blur: Npx"> ve .bg-blur sınıfı (bg-blur.css). Node'da module.exports, tarayıcıda window.DCBgBlur.
(function (g) {
  'use strict';

  const MIN = 0, MAX = 12, DEFAULT = 0;
  // Yeni varsayılan 3 px. Eski kayıtlarda 0 kalmışsa (henüz taşınmadıysa) bir kez 3'e çıkar; sonradan 0 seçen 0'da kalır.
  const START = 3;
  function resolveStart(raw, migrated) {
    if (raw === undefined || raw === null) return { value: START, migrate: true };
    const v = clampBlur(raw);
    if (migrated !== true && v === 0) return { value: START, migrate: true };
    return { value: v, migrate: migrated !== true };
  }

  // Herhangi bir girdiyi 0..12 arasında tamsayıya çevirir. Sayı değilse varsayılan (0).
  function clampBlur(v) {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT;
    return Math.min(MAX, Math.max(MIN, Math.round(n)));
  }
  // CSS değişkeni değeri: 0 -> '0px' (filtre kuralı yalnız .bg-blur ile açılır), n -> 'npx'.
  function cssValue(n) { return clampBlur(n) + 'px'; }

  let cur = DEFAULT;
  let store = null;
  const listeners = [];

  // Uygulama: <html> üzerinde değişken ve sınıf. 0 ise sınıf kaldırılır (filter hiç eklenmez).
  function applyTo(root, n) {
    if (!root) return;
    if (root.style && typeof root.style.setProperty === 'function') root.style.setProperty('--bg-blur', cssValue(n));
    if (root.classList) root.classList.toggle('bg-blur', n > 0);
  }

  function init(opts) {
    const o = opts || {};
    store = o.load && o.save ? { load: o.load, save: o.save } : null;
    let v = DEFAULT;
    try { if (store) v = clampBlur(store.load()); } catch (e) { v = DEFAULT; }
    cur = v;
    applyTo(g.document ? g.document.documentElement : null, cur);
    return cur;
  }
  function get() { return cur; }
  function set(v) {
    const n = clampBlur(v);
    cur = n;
    applyTo(g.document ? g.document.documentElement : null, n);
    if (store) { try { store.save(n); } catch (e) { /* yoksay */ } }
    for (const fn of listeners) { try { fn(n); } catch (e) { /* yoksay */ } }
    return n;
  }
  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }

  const api = { MIN, MAX, DEFAULT, START, resolveStart, clampBlur, cssValue, init, get, set, onChange };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else if (g) g.DCBgBlur = api;
})(typeof window !== 'undefined' ? window : globalThis);
