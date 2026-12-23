'use strict';
// Karakter animasyon hızı (yüzde): şövalye, tavuk ve diğer maskot sahneleri. 100 = eski hız (varsayılan).
// Uygulama: Mascots.setUserSpeed(carpan); müzik/ajan çalışırken gelen otomatik hızlanma (setSpeed) bununla çarpılır.
// Saf kurallar + bellekteki durum; kalıcı depolama init({load, save, apply}) ile bağlanır (renderer.js: 'anim.hiz').
// Tarayıcıda window.DCAnimHiz, Node'da module.exports.
(function (g) {
  const MIN = 25, MAX = 200, STEP = 5, DEFAULT = 100;
  // Herhangi bir girdiyi 25..200 arasında 5'in katına çevirir. Sayı değilse varsayılan (100).
  function clampHiz(v) {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT;
    return Math.min(MAX, Math.max(MIN, Math.round(n / STEP) * STEP));
  }
  let cur = DEFAULT, store = null, apply = null;
  const listeners = [];
  const uygula = () => { if (apply) { try { apply(cur / 100); } catch (e) { /* yoksay */ } } };

  function init(opts) {
    const o = opts || {};
    store = o.load && o.save ? { load: o.load, save: o.save } : null;
    apply = typeof o.apply === 'function' ? o.apply : null;
    cur = DEFAULT;
    try { if (store) cur = clampHiz(store.load()); } catch (e) { cur = DEFAULT; }
    uygula();
    return cur;
  }
  function get() { return cur; }
  function set(v) {
    cur = clampHiz(v);
    uygula();
    if (store) { try { store.save(cur); } catch (e) { /* yoksay */ } }
    for (const fn of listeners) { try { fn(cur); } catch (e) { /* yoksay */ } }
    return cur;
  }
  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }

  const api = { MIN, MAX, STEP, DEFAULT, clampHiz, init, get, set, onChange };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCAnimHiz = api;
})(typeof window !== 'undefined' ? window : globalThis);
