'use strict';
// Vitrin yerleşim yardımcıları: eşyaların serbest konumu (sürükle-bırak). SAF mantık, durum değiştirmez.
// Node'da (module.exports) ve tarayıcıda (window.DCVitrinLayout) çalışır. Veri: showroom-data.js.
// Konvensiyon: (x,y) eşyanın ALT-ORTA noktasıdır (yuva ax,ay ile aynı). Kutu: sol = x - floor(w/2), üst = y - h.
// Bölgeler (sahne 256x144, geometri showroom-art.js drawRoom ile aynı):
//   wall  : duvar. Kutu tamamen duvar alanında (üst >= 0, alt <= SK-4 = 84).
//   shelf : tek tahta raf. y SABİT (SHELF_Y = 83); yalnız x serbest; raf x aralığı 4..142 (uzunluk 139).
//   floor : zemin. Ayak noktası derinlik aralığında (HZ+6 = 98 .. 140); x tüm genişlik.
// Hiçbir fonksiyon hata fırlatmaz: sayı olmayan girdi null döndürür.
(function (g) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const dataApi = () => (isNode ? require('./showroom-data') : g.DCVitrinData);

  const W = 256, H = 144;
  const HZ = 92, SK = 88, SHELF_Y = 83;
  const SHELF_X0 = 4, SHELF_X1 = 143; // [4,143): raf tahtası vitrin-art drawRoom'da fr(B, 4, 81, 139, 1)
  const FLOOR_Y0 = HZ + 6, FLOOR_Y1 = 140;
  const WALL_Y1 = SK - 4;
  const KINDS = Object.freeze(['wall', 'shelf', 'floor']);

  // Arayüz vurgusu için bölge dikdörtgenleri (sanal piksel, [x0,x1) × [y0,y1)).
  const REGIONS = Object.freeze({
    wall: Object.freeze({ x0: 0, y0: 0, x1: W, y1: WALL_Y1 + 1 }),
    shelf: Object.freeze({ x0: SHELF_X0, y0: SHELF_Y - 3, x1: SHELF_X1, y1: SHELF_Y + 4 }),
    floor: Object.freeze({ x0: 0, y0: FLOOR_Y0, x1: W, y1: H }),
  });

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const clamp = (v, lo, hi) => (lo > hi ? lo : Math.min(hi, Math.max(lo, v)));

  // Tam sayı piksel. Sayı değilse null.
  function snap(x, y) {
    if (!isNum(x) || !isNum(y)) return null;
    return { x: Math.round(x) + 0, y: Math.round(y) + 0 }; // + 0: -0 değil 0
  }

  // Bölgeye göre ayak noktasının izin verilen aralığı (kutu bölgenin içinde kalsın diye).
  function limits(kind, w, h) {
    const l = Math.floor(w / 2), r = w - l;
    if (kind === 'shelf') return { xMin: SHELF_X0 + l, xMax: SHELF_X1 - r, yMin: SHELF_Y, yMax: SHELF_Y };
    if (kind === 'floor') return { xMin: l, xMax: W - r, yMin: FLOOR_Y0, yMax: FLOOR_Y1 };
    return { xMin: l, xMax: W - r, yMin: h, yMax: WALL_Y1 };
  }

  // Noktayı tür bölgesine kenetler (tam sayı). Tür bilinmiyorsa ya da girdi sayı değilse null.
  function clampToRegion(kind, x, y, w, h) {
    if (KINDS.indexOf(kind) < 0) return null;
    const s = snap(x, y);
    if (!s || !isNum(w) || !isNum(h) || w <= 0 || h <= 0) return null;
    const L = limits(kind, Math.round(w), Math.round(h));
    return { x: clamp(s.x, L.xMin, L.xMax), y: clamp(s.y, L.yMin, L.yMax) };
  }

  // Bir eşya kendi türünün bölgesinde kalır: birakilan nokta baska bolgedeyse en yakin gecerli noktaya oturur.
  function nearestValid(kind, x, y, w, h) {
    return clampToRegion(kind, x, y, w, h);
  }

  // Noktanın hangi bölgede olduğu (vurgu/ipucu için). Raf şeridi duvar aralığının içinde olduğundan önce denenir.
  // Duvar ile zemin arasındaki boşluk (85..97) bölge değildir: null.
  function regionAt(x, y) {
    const s = snap(x, y);
    if (!s) return null;
    if (s.y >= FLOOR_Y0) return s.y <= FLOOR_Y1 + 4 ? 'floor' : null;
    if (s.x >= SHELF_X0 && s.x < SHELF_X1 && Math.abs(s.y - SHELF_Y) <= 3) return 'shelf';
    if (s.y <= WALL_Y1) return 'wall';
    return null;
  }

  // Kutu (alt-orta noktadan): {l, t, r, b}; b ve r dışlayıcı.
  function boxOf(x, y, w, h) {
    const l = Math.round(x) - Math.floor(w / 2);
    return { l, t: Math.round(y) - h, r: l + w, b: Math.round(y) };
  }
  // Yatay ve dikey kesişim (kenar temasları çakışma sayılmaz).
  function overlaps(a, b) {
    return a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  }

  // Çakışma çözümü. items: [{id,x,y,w,h}] (aynı bölgedeki diğer eşyalar); moving: {id,kind,x,y,w,h,from?}.
  // Önce taşınanın (kenetlenmiş) noktası denenir; çakışırsa x ekseninde 1 pikselle önce sağa, sonra sola,
  // en yakın boş konum seçilir. Boş yer yoksa moving.from (eski geçerli konum) kenetlenerek döner; o da yoksa null.
  function resolveOverlap(items, moving) {
    const list = Array.isArray(items) ? items : [];
    const m = moving || {};
    const start = clampToRegion(m.kind, m.x, m.y, m.w, m.h);
    if (!start) return null;
    const others = list.filter((it) => it && it.id !== m.id && isNum(it.x) && isNum(it.y) && isNum(it.w) && isNum(it.h))
      .map((it) => boxOf(it.x, it.y, it.w, it.h));
    const free = (p) => {
      const bx = boxOf(p.x, p.y, Math.round(m.w), Math.round(m.h));
      return !others.some((o) => overlaps(bx, o));
    };
    if (free(start)) return start;
    const maxD = W;
    for (let d = 1; d <= maxD; d++) {
      for (const dir of [1, -1]) {
        const c = clampToRegion(m.kind, start.x + dir * d, start.y, m.w, m.h);
        if (c && free(c)) return c;
      }
    }
    if (m.from) return clampToRegion(m.kind, m.from.x, m.from.y, m.w, m.h);
    return null;
  }

  // Çizim sırası: y'ye göre (büyük y öne, sonra çizilir); eşit y'de kimlik sırası. Kararlı; girdiyi değiştirmez.
  function zOrder(items) {
    return (Array.isArray(items) ? items.slice() : []).sort((a, b) => {
      const d = a.y - b.y;
      if (d !== 0) return d;
      const ia = String(a.id), ib = String(b.id);
      return ia < ib ? -1 : ia > ib ? 1 : 0;
    });
  }

  // Yuva varsayılan konumu (ax, ay). Bilinmeyen yuva: null.
  function defaultPos(slotId) {
    const D = dataApi();
    const s = D.SLOT_BY_ID[slotId];
    return s ? { x: s.ax, y: s.ay } : null;
  }

  // Yerleşim haritası: {yuvaId: propId} ve {propId: {x,y}} -> yuva katalog sırasında liste.
  // free=true: serbest konum kullanılır; false: yuva konumu. Geçersiz serbest konum yuvaya düşer.
  function toSlotOrFree(slots, pos) {
    const D = dataApi();
    const out = [];
    const sl = slots && typeof slots === 'object' ? slots : {};
    const ps = pos && typeof pos === 'object' ? pos : {};
    for (const slot of D.SLOTS) {
      const pid = sl[slot.id];
      if (typeof pid !== 'string' || !D.PROP_BY_ID[pid]) continue;
      const p = Object.prototype.hasOwnProperty.call(ps, pid) ? ps[pid] : null;
      const free = !!p && isNum(p.x) && isNum(p.y);
      out.push({ slotId: slot.id, propId: pid, kind: slot.kind, x: free ? p.x : slot.ax, y: free ? p.y : slot.ay, free });
    }
    return out;
  }

  const api = {
    W, H, HZ, SK, SHELF_Y, SHELF_X0, SHELF_X1, REGIONS, KINDS,
    snap, clampToRegion, nearestValid, regionAt, boxOf, overlaps, resolveOverlap, zOrder, defaultPos, toSlotOrFree,
  };
  if (isNode) module.exports = api;
  else g.DCVitrinLayout = api;
})(typeof window !== 'undefined' ? window : globalThis);
