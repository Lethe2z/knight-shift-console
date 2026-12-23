'use strict';
// Hareketli katman kaydı (tek kanca): her hareketli katmanın bir kimliği ve setPaused(bool) vardır.
// Başka bir oturum (yerleşim düzenleyicisi) yalnızca bunu kullanır:
//   MovingLayers.list()                  -> [{id, kind, paused}]
//   MovingLayers.setPaused(id, bool)     -> bulundu mu (id '*' = hepsi)
//   MovingLayers.register(id, kind, {setPaused(bool)})   (yeni katman eklemek için; kaydı kaldıran dönüş verir)
// Yerleşik kimlikler: 'fx-bg' (arka plan efekti), 'mascot-all' (tüm maskotlar), 'mascot-N' (tek sahne).
(function (g) {
  const reg = new Map(); // id -> {kind, api, paused}
  function register(id, kind, api) {
    if (typeof id !== 'string' || !/^[a-z0-9_-]{1,32}$/.test(id) || !api || typeof api.setPaused !== 'function') return () => {};
    reg.set(id, { kind: String(kind || 'katman'), api, paused: false });
    return () => reg.delete(id);
  }
  function dyn() {
    const out = [];
    const M = g.Mascots;
    if (M && M.layerIds) for (const l of M.layerIds()) out.push({ id: l.id, kind: l.kind });
    return out;
  }
  function list() {
    const out = [];
    for (const [id, r] of reg) out.push({ id, kind: r.kind, paused: r.paused });
    for (const d of dyn()) out.push({ id: d.id, kind: d.kind, paused: false });
    return out;
  }
  function setPaused(id, v) {
    const p = !!v;
    if (id === '*') { for (const k of reg.keys()) setPaused(k, p); return true; }
    const r = reg.get(String(id));
    if (r) { r.api.setPaused(p); r.paused = p; return true; }
    if (g.Mascots && g.Mascots.setLayerPaused) return g.Mascots.setLayerPaused(id, p);
    return false;
  }
  if (g.FX && g.FX.setUserPaused) register('fx-bg', 'efekt', { setPaused: g.FX.setUserPaused });
  if (g.Mascots && g.Mascots.setPaused) register('mascot-all', 'maskot', { setPaused: g.Mascots.setPaused });
  g.MovingLayers = { register, list, setPaused };
  if (typeof module !== 'undefined' && module.exports) module.exports = g.MovingLayers;
})(typeof window !== 'undefined' ? window : globalThis);
