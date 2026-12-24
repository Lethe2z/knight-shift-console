'use strict';
// Vitrin arayüzü: vitrin sekmesi (sahne, bahçe, düzenleme, TV, paylaşım), müzik sekmesi kartı ve
// arkadaş/kullanıcı vitrin pop-up'ı (profil). Bağımlılıklar window üzerinden: DCVitrinData, DCFlower,
// DCVitrin (doğrulayıcı), DCArt (showroom-art.js; yoksa çizim atlanır), Mascots, Themes, window.dc.
// Güvenlik: innerHTML/insertAdjacentHTML YOK; tüm metinler textContent. Uzaktan gelen (arkadaş) özet
// yalnızca katalog kimlikleriyle aranır, bulunamayan alan atlanır; hiçbir alan HTML/URL olarak yorumlanmaz.
// Hareket: prefers-reduced-motion'da t=0 sabit kare, animasyon yok.
(function () {
  const D = window.DCVitrinData;
  const F = window.DCFlower;
  if (!D || !F) return;

  const V = window.DCVitrin || null;
  const LY = window.DCVitrinLayout || null; // serbest konum (sürükle-bırak) yardımcıları
  const DC = () => window.dc || {};
  const VA = () => DC().vitrin;
  const art = () => window.DCArt || null;
  const RM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(RM && RM.matches);
  // Ultima Diyarı teması aktif mi? (themes-extra.css: html[data-theme="ultima"])
  const ultimaOn = () => !!(document.documentElement && document.documentElement.dataset.theme === 'ultima');
  // Seçili tema kimliği (html data-theme; yoksa null). Pencere manzarası ve zemin lekesi bunu izler.
  const themeKey = () => { const v = document.documentElement && document.documentElement.dataset.theme; return v ? String(v) : null; };
  const ANIM_MS = 3000;          // çürüme animasyonu süresi (saksı başına)
  const PROFILE_WAIT_MS = 16000; // chat-manager 15 sn bekler; biraz pay
  const ID_RE = /^[a-z0-9_-]{1,24}$/;
  const KIND = { wall: 'duvar', shelf: 'raf', floor: 'zemin' };
  const REASON = {
    bad_pot: tr('Saksı bulunamadı.'),
    pot_locked: tr('Bu saksı henüz açılmadı.'),
    bad_species: tr('Bu tür tanınmıyor.'),
    species_locked: tr('Bu tür henüz açılmadı.'),
    occupied: tr('Saksıda zaten bir çiçek var.'),
    empty: tr('Saksı boş.'),
    dead: tr('Bu çiçek çürüdü; önce kaldırmalısın.'),
    already: tr('Bu pencerede zaten sulandı.'),
    not_ready: tr('Çiçek henüz kesilemez (tam açmış ve canlı olmalı).'),
    cut_full: tr('Vitrin dolu (en çok 4 kesilmiş çiçek).'),
    alive: tr('Çiçek canlı; yalnız çürüyenler kaldırılabilir.'),
    bad_slot: tr('Yuva bulunamadı.'),
    bad_prop: tr('Eşya bulunamadı.'),
    wrong_kind: tr('Bu eşya bu yuvaya uymaz.'),
    locked: tr('Bu öğe henüz açılmadı.'),
    bad_channel: tr('Kanal bulunamadı.'),
    bad_value: tr('Geçersiz seçim.'),
    bad_room: tr('Oda bulunamadı.'),
    bad_model: tr('TV modeli bulunamadı.'),
    bad_pos: tr('Konum geçersiz.'),
    not_placed: tr('Eşya yuvada değil; önce bir yuvaya yerleştir.'),
  };

  // ---- Küçük yardımcılar ----
  function h(tag, attrs, kids) {
    const n = document.createElement(tag);
    const a = attrs || {};
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (v === null || v === undefined || v === false) { if (typeof v === 'boolean') n[k] = false; continue; }
      if (k === 'text') n.textContent = String(v);
      else if (k === 'class') n.className = v;
      else if (k === 'on') for (const ev of Object.keys(v)) n.addEventListener(ev, v[ev]);
      else if (typeof v === 'boolean') n[k] = v;
      else n.setAttribute(k, String(v));
    }
    for (const c of kids || []) if (c) n.appendChild(c);
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  // Yeniden kurulan kontrolde odak korunur (data-k anahtarıyla).
  function keepFocus(root, fn) {
    const a = document.activeElement;
    const key = a && a.dataset && a.dataset.k && root.contains(a) ? a.dataset.k : null;
    fn();
    if (key) {
      const n = Array.from(root.querySelectorAll('[data-k]')).find((x) => x.dataset.k === key);
      if (n && !n.disabled) n.focus();
    }
  }
  // Katalog araması: yalnız kendi (hasOwn) tablolarımızda; uzak veri ASLA anahtar olarak kullanılmaz.
  function own(obj, k) { return obj && typeof k === 'string' && Object.prototype.hasOwnProperty.call(obj, k) ? obj[k] : null; }
  const idOk = (x) => typeof x === 'string' && ID_RE.test(x);
  const ci = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const lc = (s) => String(s || '').toLocaleLowerCase('tr');
  const kindName = (k) => own(KIND, k) || 'yuva';
  const propName = (id) => { const p = own(D.PROP_BY_ID, id); return p ? p.name : ''; };
  // Eşya boyutu: çizim kaynağı (HD tanımı ya da katalog) ile aynı; kutular bununla hesaplanır.
  function dimsOf(id) {
    const A = art();
    const d = A && A.propDims ? A.propDims(id) : null;
    return d || own(D.PROP_BY_ID, id);
  }
  const trimDot = (x) => x.toFixed(1).replace(/\.0$/, '');
  function fmtTok(n) {
    const v = Math.max(0, Number(n) || 0);
    if (v >= 1e6) return trimDot(v / 1e6) + 'M';
    if (v >= 1000) return trimDot(v / 1000) + 'k';
    return String(Math.round(v));
  }
  function fmtDur(ms) {
    if (!(ms > 0)) return tr('şimdi');
    const m = Math.ceil(ms / 60000);
    const hh = Math.floor(m / 60), mm = m % 60;
    return hh ? hh + tr(' sa ') + mm + tr(' dk') : mm + tr(' dk');
  }
  // Saksı açılış seviyesi: i. saksı (0'dan) için POTS_BY_LEVEL'de ilk sayısı i'yi aşan seviye.
  function potLevel(i) {
    for (const [lv, c] of D.RULES.POTS_BY_LEVEL) if (i < c) return lv;
    return 0;
  }
  function shown(el) { return !!el && el.isConnected && el.getClientRects().length > 0; }
  function mixHex(a, b, t) {
    const pa = hexRgb(a), pb = hexRgb(b);
    return '#' + [0, 1, 2].map((i) => Math.round(pa[i] + (pb[i] - pa[i]) * t).toString(16).padStart(2, '0')).join('');
  }
  function hexRgb(x) { const s = x.replace('#', ''); return [0, 2, 4].map((i) => parseInt(s.substr(i, 2), 16)); }

  // CSS rengi (herhangi bir geçerli renk) -> #rrggbb. Geçersizse def.
  let scratch = null;
  function toHex(css, def) {
    try {
      if (!scratch) { scratch = document.createElement('canvas'); scratch.width = 1; scratch.height = 1; }
      const c = scratch.getContext('2d');
      c.fillStyle = '#010203';
      const before = c.fillStyle;
      c.fillStyle = css || '';
      if (c.fillStyle === before) return def;
      c.clearRect(0, 0, 1, 1);
      c.fillRect(0, 0, 1, 1);
      const d = c.getImageData(0, 0, 1, 1).data;
      return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
    } catch (e) { return def; }
  }
  let colorsCache = null;
  function roomCol() {
    if (colorsCache) return colorsCache;
    const cs = getComputedStyle(document.documentElement);
    const g = (n, d) => toHex(cs.getPropertyValue(n).trim(), d);
    const bg = g('--bg', '#1b1a26'), panel = g('--panel', '#2a2440'), panel2 = g('--panel2', '#352d52');
    const border = g('--border', '#4a3f6e'), accent = g('--accent', '#c77dff'), acc2 = g('--accent2', '#8fd0ff');
    const floor = mixHex(bg, accent, 0.15);
    colorsCache = {
      wall: panel, wall2: panel2, floor, floor2: mixHex(floor, '#000000', 0.25),
      trim: border, shelf: mixHex(panel2, acc2, 0.2), shadow: mixHex(bg, '#000000', 0.4),
    };
    return colorsCache;
  }

  // ---- Model normalizasyonu (sahne girdisi). Tüm alanlar katalogla doğrulanır. ----
  // m: {level, skin:{k,c}, slots:{yuva:prop}, tv:{on,ch}|null, cut:[{s,cb}]}
  function normModel(m) {
    const src = m || {};
    const level = Math.max(1, ci(src.level) || 1);
    const sk = src.skin || {};
    const skin = { k: idOk(sk.k) ? sk.k : 'klasik', c: idOk(sk.c) ? sk.c : 'klasik' };
    const slots = {};
    const sl = src.slots && typeof src.slots === 'object' ? src.slots : {};
    for (const slot of D.SLOTS) {
      const pid = sl[slot.id];
      const p = typeof pid === 'string' ? own(D.PROP_BY_ID, pid) : null;
      if (p && p.kind === slot.kind && p.level <= level) slots[slot.id] = p.id;
    }
    let tv = null;
    if (src.tv && level >= D.TV_UNLOCK_LEVEL) {
      const ch = typeof src.tv.ch === 'string' ? own(D.CHANNEL_BY_ID, src.tv.ch) : null;
      // TV modeli: bilinmeyen ya da eksik kimlik 'modern' (eski TV) sayılır.
      const tm = V && typeof V.isTvModel === 'function' && V.isTvModel(src.tv.tm) ? src.tv.tm : 'modern';
      if (ch && ch.level <= level) tv = { on: src.tv.on === true, ch: ch.id, tm };
    }
    const cut = [];
    for (const c of Array.isArray(src.cut) ? src.cut : []) {
      if (cut.length >= D.RULES.MAX_CUT) break;
      const sp = c && typeof c.s === 'string' ? own(D.SPECIES_BY_ID, c.s) : null;
      if (sp) cut.push({ s: sp.id, cb: ci(c.cb) });
    }
    const room = V && typeof V.isRoom === 'function' && V.isRoom(src.room) ? src.room : 'varsayilan';
    // Serbest konumlar: yalnız yerleşik eşyalar; sayı değilse yok sayılır (yuva konumu kullanılır).
    const pos = {};
    const sp = src.pos && typeof src.pos === 'object' ? src.pos : {};
    for (const slot of D.SLOTS) {
      const pid = slots[slot.id];
      const q = pid ? own(sp, pid) : null;
      if (q && Number.isFinite(Number(q.x)) && Number.isFinite(Number(q.y))) pos[pid] = { x: Math.round(Number(q.x)), y: Math.round(Number(q.y)) };
    }
    return { level, skin, slots, tv, cut, room, pos };
  }
  function isAnimatedModel(m) {
    if (m.tv && m.tv.on) return true;
    if (ultimaOn()) return true; // Ultima: mesale alevi ve eşya parıltısı animasyonludur (reduced-motion'da paint zaten durur)
    // Pencereli odalarda dış manzara (kuş, yağmur, yıldız, dalga) animasyonludur; eşya olmasa da boyama sürmeli.
    if (m.room === 'varsayilan' || m.room === 'ortacag' || m.room === 'saray') return true;
    for (const k of Object.keys(m.slots)) { const p = own(D.PROP_BY_ID, m.slots[k]); if (p && p.anim) return true; }
    return false;
  }

  // ---- Çizim döngüsü: tek zamanlayıcı; animasyonda ~15 fps (rAF), boşta 1 sn ----
  const painters = new Set();
  let loopRaf = 0, loopTimer = 0, lastFrame = 0;
  function frame() {
    loopRaf = 0; loopTimer = 0;
    if (!painters.size) return;
    const now = performance.now();
    let fast = false;
    if (!reduced()) {
      for (const p of painters) { if (p.shown() && p.animated()) { fast = true; break; } }
    }
    if (!fast || now - lastFrame >= 60) {
      lastFrame = now;
      const t = reduced() ? 0 : now / 1000;
      for (const p of Array.from(painters)) if (p.shown()) p.paint(t);
    }
    if (fast) loopRaf = requestAnimationFrame(frame);
    else loopTimer = setTimeout(frame, 1000);
  }
  function kick() { if (!loopRaf && !loopTimer) frame(); }
  function flush() {
    const t = reduced() ? 0 : performance.now() / 1000;
    for (const p of Array.from(painters)) if (p.shown()) p.paint(t);
  }

  // ---- Sahne (ortak): vitrin, müzik kartı ve profil pop-up'ı bunu kullanır ----
  // opts: {hits (varsayılan true), maxScale (2..6), readonly}. Dönüş: {update(model), setEdit(e), dispose()}
  // setEdit(e): e = {selected: yuvaId|null, onSlot(yuvaId)} ya da null (düzenleme kapalı).
  let uid = 0;
  function renderScene(host, model0, opts) {
    const o = opts || {};
    const hitsOn = o.hits !== false;
    const maxS = Math.max(2, Math.min(6, Math.floor(o.maxScale || 6)));
    const root = h('div', { class: 'vt-scene' + (o.readonly ? ' ro' : '') });
    const canvas = h('canvas', { class: 'vt-canvas', width: D.SCENE.w, height: D.SCENE.h, 'aria-hidden': 'true' });
    const avatars = h('div', { class: 'vt-avatars', 'aria-hidden': 'true' });
    const hits = h('div', { class: 'vt-hits' });
    const tip = h('div', { class: 'vt-tip', role: 'tooltip', id: 'vt-tip-' + (++uid), hidden: true });
    const region = h('div', { class: 'vt-region', hidden: true, 'aria-hidden': 'true' });
    const live = h('div', { class: 'vt-live', 'aria-live': 'polite', role: 'status' });
    root.append(canvas, avatars, region, hits, tip, live);
    host.appendChild(root);
    const ctx = canvas.getContext('2d');

    let model = normModel(model0);
    let edit = null;
    let scale = 0;
    let avKey = '';
    let avHandles = [];
    let dirty = true;
    let dead = false;
    let ro = null;
    let lastTheme = null; // son çizilen tema kimliği (tema değişince yeniden çizim için)

    // ---- Düzenle modu: serbest konumda sürükle-bırak (fare, dokunmatik, klavye). Yalnız edit.onMove olan sahne. ----
    // drag: {mode:'mouse'|'kb', pid, sid, kind, w, h, x, y, from, moved, offX, offY, sx, sy, ptr}
    // pending: gönderilmiş ama IPC yanıtı gelmemiş konum (yanıt gelince model güncel konumu gösterir).
    let drag = null;
    let pending = null;
    let rove = null; // klavye odağında olan yuva (roving tabindex); null: ilk yuva
    let suppressClick = false; // sürüklemeden sonra gelen tıklamayı yut (yuva seçici açılmasın)
    const canEdit = () => !!(edit && edit.onMove && LY);
    // Sahne ölçeği (CSS px -> sanal piksel); canvas CSS ölçeğiyle birlikte değişir.
    function vpt(e) {
      const r = canvas.getBoundingClientRect();
      const kx = r.width ? D.SCENE.w / r.width : 1;
      const ky = r.height ? D.SCENE.h / r.height : 1;
      return { x: (e.clientX - r.left) * kx, y: (e.clientY - r.top) * ky };
    }
    // Eşyanın güncel ayak noktası: sürükleme > bekleyen > model (serbest) > yuva.
    function curPos(slot, pid) {
      if (drag && drag.pid === pid) return { x: drag.x, y: drag.y };
      if (pending && pending.id === pid) return { x: pending.x, y: pending.y };
      const p = model.pos && own(model.pos, pid);
      return p ? { x: p.x, y: p.y } : { x: slot.ax, y: slot.ay };
    }
    // Çizime giden serbest konumlar: yuva konumundan farklı olanlar (eşit olanlar yuva kabul edilir).
    function effPosMap() {
      const out = {};
      for (const slot of D.SLOTS) {
        const pid = model.slots[slot.id];
        if (!pid) continue;
        const p = curPos(slot, pid);
        if (p.x !== slot.ax || p.y !== slot.ay) out[pid] = p;
      }
      return out;
    }
    function announce(text) { live.textContent = text; }
    function showRegion(kind) {
      const R = LY && LY.REGIONS ? LY.REGIONS[kind] : null;
      if (!R) return;
      region.className = 'vt-region vt-region-' + kind;
      region.style.left = R.x0 * scale + 'px';
      region.style.top = R.y0 * scale + 'px';
      region.style.width = (R.x1 - R.x0) * scale + 'px';
      region.style.height = (R.y1 - R.y0) * scale + 'px';
      region.hidden = false;
    }
    function hideRegion() { region.hidden = true; }
    function repaint() {
      if (dead) return;
      dirty = true;
      buildHits();
      paint(reduced() ? 0 : performance.now() / 1000);
    }
    function endDrag() {
      const d = drag;
      drag = null;
      window.removeEventListener('pointermove', onDragMove);
      window.removeEventListener('pointerup', onDragUp);
      window.removeEventListener('pointercancel', onDragCancel);
      hideRegion();
      return d;
    }
    // Konumu gönder: yanıt gelince (başarı ya da hata) bekleyen konum kalkar; hata ise eski konuma döner.
    function commit(pid, x, y) {
      pending = { id: pid, x, y };
      repaint();
      const r = edit && edit.onMove ? edit.onMove(pid, x, y) : null;
      const settle = () => { pending = null; repaint(); };
      Promise.resolve(r).then(settle, settle);
    }
    function onDragMove(e) {
      if (!drag || drag.mode !== 'mouse' || e.pointerId !== drag.ptr) return;
      if (!drag.moved) {
        if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 4) return; // küçük titreme: tıklama say
        drag.moved = true;
      }
      const p = vpt(e);
      const c = LY.nearestValid(drag.kind, p.x - drag.offX, p.y - drag.offY, drag.w, drag.h);
      if (!c) return;
      drag.x = c.x;
      drag.y = c.y;
      showRegion(drag.kind);
      repaint();
    }
    function onDragUp(e) {
      if (!drag || drag.mode !== 'mouse' || e.pointerId !== drag.ptr) return;
      const d = endDrag();
      if (!d || !d.moved) return; // yalnız tıklama: yuva seçici normal akışta açılır
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      if (d.x !== d.from.x || d.y !== d.from.y) commit(d.pid, d.x, d.y);
      else repaint();
    }
    function onDragCancel(e) {
      if (!drag || drag.mode !== 'mouse' || e.pointerId !== drag.ptr) return;
      endDrag();
      repaint();
    }
    hits.addEventListener('pointerdown', (e) => {
      if (drag || !canEdit() || (e.button !== undefined && e.button !== 0)) return;
      const btn = e.target && e.target.closest ? e.target.closest('.vt-hit') : null;
      const k = btn ? btn.getAttribute('data-k') || '' : '';
      if (k.indexOf('slot:') !== 0) return;
      const sid = k.slice(5);
      const slot = D.SLOT_BY_ID[sid];
      const pid = model.slots[sid];
      const prop = pid ? own(D.PROP_BY_ID, pid) : null;
      if (!slot || !prop) return;
      const cur = curPos(slot, pid);
      const p = vpt(e);
      drag = { mode: 'mouse', pid, sid, kind: slot.kind, w: prop.w, h: prop.h, x: cur.x, y: cur.y, from: cur,
        moved: false, offX: p.x - cur.x, offY: p.y - cur.y, sx: e.clientX, sy: e.clientY, ptr: e.pointerId };
      window.addEventListener('pointermove', onDragMove);
      window.addEventListener('pointerup', onDragUp);
      window.addEventListener('pointercancel', onDragCancel);
    });
    // Sürüklemeden sonraki tıklamayı yut (yalnız bir kez).
    hits.addEventListener('click', (e) => {
      if (!suppressClick) return;
      suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
    function startKb(sid, pid) {
      const slot = D.SLOT_BY_ID[sid];
      const prop = own(D.PROP_BY_ID, pid);
      if (!slot || !prop) return;
      const cur = curPos(slot, pid);
      drag = { mode: 'kb', pid, sid, kind: slot.kind, w: prop.w, h: prop.h, x: cur.x, y: cur.y, from: cur, moved: true };
      showRegion(slot.kind);
      announce(prop.name + tr(' taşınıyor. Ok tuşları kaydırır (Shift ile 8 piksel), Enter bırakır, Escape iptal eder. x ') + cur.x + ', y ' + cur.y);
      repaint();
    }
    // Yuva düğmesinde klavye: Enter ile taşıma modu; ok tuşları odağı yuvalar arasında gezdirir (roving).
    // Taşıma modunda ok tuşları 1 piksel (Shift 8), Enter bırakır, Escape iptal eder.
    function onItemKey(e, sid) {
      if (!canEdit()) return;
      const key = e.key;
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
      if (drag && drag.mode === 'kb') {
        e.preventDefault();
        e.stopPropagation();
        if (delta) {
          const step = e.shiftKey ? 8 : 1;
          const c = LY.nearestValid(drag.kind, drag.x + delta[0] * step, drag.y + delta[1] * step, drag.w, drag.h);
          if (c) {
            drag.x = c.x;
            drag.y = c.y;
            announce('x ' + c.x + ', y ' + c.y);
            repaint();
          }
        } else if (key === 'Enter') {
          const d = endDrag();
          if (d.x !== d.from.x || d.y !== d.from.y) {
            commit(d.pid, d.x, d.y);
            announce(tr('Yerleştirildi: x ') + d.x + ', y ' + d.y);
          } else {
            announce(tr('Konum değişmedi: x ') + d.x + ', y ' + d.y);
            repaint();
          }
        } else if (key === 'Escape') {
          endDrag();
          announce(tr('Taşıma iptal edildi'));
          repaint();
        }
        return;
      }
      const pid = model.slots[sid];
      if (key === 'Enter' && pid) {
        e.preventDefault();
        startKb(sid, pid);
        return;
      }
      if (!delta) return;
      e.preventDefault();
      const btns = Array.from(hits.querySelectorAll('.vt-hit[data-k^="slot:"]'));
      const i = btns.findIndex((b) => b.getAttribute('data-k') === 'slot:' + sid);
      const step = delta[0] + delta[1] > 0 ? 1 : -1;
      const next = btns.length ? btns[(i + step + btns.length) % btns.length] : null;
      if (!next) return;
      rove = next.getAttribute('data-k').slice(5);
      buildHits();
      const again = hits.querySelector('.vt-hit[data-k="slot:' + rove + '"]');
      if (again) again.focus();
    }

    function showTip(b, label) {
      clear(tip);
      tip.appendChild(h('div', { class: 'vt-tip-t', text: label.t }));
      if (label.s) tip.appendChild(h('div', { class: 'vt-tip-s', text: label.s }));
      const W = D.SCENE.w * scale;
      const cx = b.offsetLeft + b.offsetWidth / 2;
      const half = 120;
      tip.style.left = (W > 2 * half ? Math.min(W - half, Math.max(half, cx)) : W / 2) + 'px';
      const below = b.offsetTop < 44; // üstte yer yoksa altta göster
      tip.classList.toggle('below', below);
      tip.style.top = (below ? b.offsetTop + b.offsetHeight + 6 : Math.max(0, b.offsetTop - 6)) + 'px';
      tip.hidden = false;
    }
    function hideTip() { tip.hidden = true; }

    function hitBtn(x, y, w, hgt, label, key, onClick) {
      const b = h('button', { type: 'button', class: 'vt-hit', 'data-k': key, 'aria-label': label.s ? label.t + '. ' + label.s : label.t });
      b.style.left = x * scale + 'px';
      b.style.top = y * scale + 'px';
      b.style.width = w * scale + 'px';
      b.style.height = hgt * scale + 'px';
      const show = () => showTip(b, label);
      b.addEventListener('pointerenter', show);
      b.addEventListener('pointerleave', hideTip);
      b.addEventListener('focus', show);
      b.addEventListener('blur', hideTip);
      if (onClick) b.addEventListener('click', onClick);
      hits.appendChild(b);
      return b;
    }

    // Atari kabini (TV ile ayni kilit): kesfedilebilir: uzerine gelince imlec el olur, hafif cerceve ve "Atari: oynamak icin tikla" ipucu cikar.
    // Duzenleme modunda oyun ACILMAZ.
    // Yuvalardan ONCE eklenir: eşya düğmeleri kabinin ustune binerse onlar onceliklidir.
    function atariHit() {
      const A = window.DCVitrinAtari;
      if (!A || !A.RECT) return;
      const R = A.RECT;
      const b = h('button', { type: 'button', class: 'vt-atari', 'aria-label': tr('Atari oyunu: oynamak için tıkla'), title: tr('Atari: oynamak için tıkla') });
      b.style.left = R.x * scale + 'px';
      b.style.top = R.y * scale + 'px';
      b.style.width = R.w * scale + 'px';
      b.style.height = R.h * scale + 'px';
      // Normalde gorunmez; uzerine gelince/odakta .vt-atari:hover CSS'i ince cerceve cizer.
      b.style.position = 'absolute';
      b.style.background = 'transparent';
      b.style.border = '0';
      b.style.padding = '0';
      b.style.margin = '0';
      b.style.cursor = edit ? 'default' : 'pointer';
      b.style.zIndex = '0';
      b.style.pointerEvents = edit ? 'none' : 'auto';
      b.addEventListener('click', () => {
        if (edit) return;
        const a = window.dc && window.dc.atari;
        if (a && typeof a.open === 'function') Promise.resolve(a.open()).catch(() => {});
      });
      hits.appendChild(b);
    }

    function buildHits() {
      if (!hitsOn || !scale) { clear(hits); return; }
      keepFocus(hits, () => {
        clear(hits);
        const editing = !!edit;
        if (model.tv) atariHit();
        for (const slot of D.SLOTS) {
          const pid = model.slots[slot.id];
          const prop = pid ? own(D.PROP_BY_ID, pid) : null;
          if (!prop && !editing) continue;
          const dm = prop ? dimsOf(prop.id) : null;
          const bw = dm ? dm.w : 16, bh = dm ? dm.h : 12;
          // Eşyanın yeri: serbest konum (sürükleme/bekleyen/kayıtlı) ya da yuva. Düğmeler y'ye göre üst üste biner.
          const cp = prop ? curPos(slot, prop.id) : { x: slot.ax, y: slot.ay };
          const label = prop
            ? { t: prop.name, s: editing ? tr('Değiştirmek için tıkla, taşımak için sürükle') : '' }
            : { t: tr('Boş yuva (') + kindName(slot.kind) + ')', s: tr('Eşya seçmek için tıkla') };
          const b = hitBtn(cp.x - Math.floor(bw / 2), cp.y - bh, bw, bh, label, 'slot:' + slot.id,
            editing ? () => { if (edit && edit.onSlot) edit.onSlot(slot.id); } : null);
          b.style.zIndex = String(Math.round(cp.y));
          if (editing) {
            b.classList.add('vt-edit');
            if (edit.selected === slot.id) b.classList.add('sel');
            // Roving tabindex: tek tab durağı (odaktaki ya da ilk yuva), diğerleri ok tuşlarıyla gezilir.
            const stop = rove ? rove : D.SLOTS[0].id;
            b.tabIndex = slot.id === stop ? 0 : -1;
            b.addEventListener('keydown', (e) => onItemKey(e, slot.id));
          }
        }
        if (model.tv) {
          const ch = own(D.CHANNEL_BY_ID, model.tv.ch);
          const t = 'TV: ' + (ch ? ch.name : '') + (model.tv.on ? '' : tr(' (kapalı)'));
          const A = art(), P = D.TV_POS;
          const R = (A && A.TV_BOX) || { x: P.ax - P.w / 2, y: P.ay - P.h, w: P.w, h: P.h };
          hitBtn(R.x, R.y, R.w, R.h, { t, s: '' }, 'tv', null);
        }
        model.cut.forEach((c, i) => {
          if (i >= D.VASES.length) return;
          const v = D.VASES[i];
          const sp = own(D.SPECIES_BY_ID, c.s);
          const names = Object.keys(model.slots).map((k) => propName(model.slots[k])).filter(Boolean);
          hitBtn(v.ax - 4, v.ay - 16, 8, 16, {
            t: tr('Kesilmiş ') + (sp ? sp.name : tr('çiçek')) + tr(' · kombo: ') + F.comboLabel(c.cb).text,
            s: names.length ? tr('Vitrinde: ') + names.join(', ') : tr('Vitrinde eşya yok'),
          }, 'vase:' + i, null);
        });
      });
    }

    // Karakterler: HD (DCSpritesHD) varsa sahne tuvalinde çizilir; yoksa eski DOM önizlemesi (yedek).
    function syncAvatars() {
      // Düşük grafik kalitesinde karakterler DOM önizlemesiyle çizilir (showroom-art.js drawScene onları atlar).
      const hd = !!(window.DCSpritesHD && typeof window.DCSpritesHD.draw === 'function')
        && (!window.DCGfx || window.DCGfx.isHigh());
      const k = model.skin.k + '|' + model.skin.c + '|' + scale + '|' + (hd ? 'hd' : 'dom');
      if (k === avKey || !scale) return;
      avKey = k;
      for (const hdl of avHandles) { try { hdl.dispose(); } catch (e) { /* yok say */ } }
      avHandles = [];
      clear(avatars);
      if (hd) return;
      const ks = Math.max(1, Math.round(scale / 2));
      for (const who of ['knight', 'chicken']) {
        const pos = D.AVATAR_POS[who];
        const box = h('div', { class: 'vt-avatar' });
        box.style.left = pos.ax * scale + 'px';
        box.style.top = pos.ay * scale + 'px';
        avatars.appendChild(box);
        const skin = model.skin[who === 'knight' ? 'k' : 'c'];
        if (window.Mascots && window.Mascots.preview) {
          avHandles.push(window.Mascots.preview(box, who, skin, { scale: ks, pose: 'idle', locked: false }));
        }
      }
    }

    // Tek ortak sahne kompozisyonu (showroom-art.js drawScene): arkadaş pop-up'ı da burayı kullanır.
    function drawAll(t, A) {
      const theme = themeKey(); // Seçili tema: pencere manzarası ve zemin lekesi; Ultima'da eşya/TV/karakter stili
      if (A.drawScene) {
        A.drawScene(ctx, { colors: roomCol(), room: model.room, slots: model.slots, pos: effPosMap(),
          lift: drag && drag.moved ? drag.pid : null, tv: model.tv, cut: model.cut, skin: model.skin, t, theme, reduced: reduced() });
        return;
      }
      A.drawRoom(ctx, roomCol(), { theme, t, reduced: reduced() });
    }

    function paint(t) {
      if (dead || !scale) return;
      const A = art();
      if (!A) return;
      // Tema değiştiyse (ör. ayarlardan geçiş) bir sonraki karede yeniden çiz.
      const th = themeKey();
      if (th !== lastTheme) { lastTheme = th; dirty = true; }
      if (!dirty && (!isAnimatedModel(model) || reduced())) return;
      dirty = false;
      ctx.imageSmoothingEnabled = false;
      drawAll(reduced() ? 0 : t, A);
    }

    function applyScale(s) {
      scale = s;
      // Tam sayı ölçek; sahne konteyneri ortalanır (yan şeritler eşit).
      root.style.width = D.SCENE.w * s + 'px';
      canvas.style.width = D.SCENE.w * s + 'px';
      canvas.style.height = D.SCENE.h * s + 'px';
      syncAvatars();
      buildHits();
      dirty = true;
      paint(reduced() ? 0 : performance.now() / 1000);
    }
    function measure() {
      const w = host.clientWidth || 0;
      const s = Math.max(2, Math.min(maxS, Math.floor(w / D.SCENE.w)));
      if (s !== scale) applyScale(s);
    }

    const painter = {
      shown: () => shown(root),
      animated: () => !dead && isAnimatedModel(model),
      paint,
      invalidate: () => { dirty = true; },
      // Grafik kalitesi değişti: karakterler (tuval ya da DOM) yeniden kurulur, sahne bir sonraki karede çizilir.
      quality: () => { if (!dead) { syncAvatars(); dirty = true; } },
    };
    painters.add(painter);
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      ro.observe(host);
    }
    kick();

    function update(m) {
      if (dead) return;
      model = normModel(m);
      dirty = true;
      syncAvatars();
      buildHits();
      paint(reduced() ? 0 : performance.now() / 1000);
    }
    function setEdit(e) {
      edit = e || null;
      root.classList.toggle('vt-editing', canEdit());
      if (!canEdit()) { if (drag) endDrag(); announce(''); }
      repaint();
    }
    function dispose() {
      if (dead) return;
      dead = true;
      if (drag) endDrag();
      painters.delete(painter);
      if (ro) ro.disconnect();
      for (const hd of avHandles) { try { hd.dispose(); } catch (e) { /* yok say */ } }
      avHandles = [];
      root.remove();
    }
    return { update, setEdit, dispose };
  }

  // ==== Vitrin sekmesi (kendi vitrin) ====
  const S = {
    host: null, sceneHost: null, view: null, recvAt: 0, prog: null,
    ui: { editing: false, slot: null, picker: null, confirm: null },
    anim: null, animQueue: [],
    scene: null, music: null, potPainters: [], tabPainter: null,
    sumEl: null, cutEl: null, tvEl: null, shareEl: null, palEl: null, potsEl: null,
    roomEl: null, roomList: null, roomCards: [], roomPainter: null, roomDirty: true,
    modelWrap: null, modelList: null, modelCards: [], modelPainter: null, modelDirty: true,
    chWrap: null, chDial: null, chRemote: null,
    statusEl: null, toastEl: null, editBtn: null, resetBtn: null, editHint: null, confirmT: 0, toastT: 0,
  };

  const nowV = () => (S.view ? S.view.now + (Date.now() - S.recvAt) : 0);
  const findPot = (id) => (S.view && S.view.pots ? S.view.pots.find((p) => p.id === id) || null : null);
  // Canlı çürüme oranı: modelin alındığı andan beri gerçek zamanda ilerler (çürük = 1.2).
  function rotLive(p) {
    if (!p || !p.species) return 0;
    if (p.dead) return 1.2;
    return Math.min(1.2, (p.rot || 0) + (Date.now() - S.recvAt) / F.rotMs(p.species));
  }
  // Ekranda gösterilen çürüme: animasyon sırası gelmemişse kayıtlı seenRot (donuk), aksi halde canlı.
  function potRot(p) {
    if (S.anim && S.anim.id === p.id) return S.anim.cur;
    if (S.animQueue.indexOf(p.id) >= 0) return p.seenRot || 0;
    return rotLive(p);
  }

  function say(el, text, bad) {
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('bad', !!bad);
    if (el === S.toastEl && text) {
      el.classList.add('on');
      clearTimeout(S.toastT);
      S.toastT = setTimeout(() => el.classList.remove('on'), 4200);
    }
  }
  // Model-dışı eylem sonucu: ok ise okText (metin ya da r'den metin üreten fonksiyon), değilse neden.
  function act(promise, okText, where) {
    const out = where || S.toastEl;
    return Promise.resolve(promise).then((r) => {
      if (r && r.ok) {
        if (okText) say(out, typeof okText === 'function' ? okText(r) : okText, false);
        return r;
      }
      say(out, REASON[r && r.reason] || tr('İşlem yapılamadı.'), true);
      return r;
    }, () => say(out, tr('İşlem yapılamadı.'), true));
  }

  function sceneOwn() {
    const v = S.view;
    const sh = v.show || { slots: {}, tv: null };
    const sk = (S.prog && S.prog.skin) || {};
    // Profil görünümü (sabit skin) doluysa vitrin onu gösterir; boşsa seçili karakter.
    const pl = (v.profile && v.profile.look) || {};
    return normModel({
      level: v.level,
      skin: { k: pl.k || sk.knight, c: pl.c || sk.chicken },
      room: sh.room,
      slots: sh.slots || {},
      pos: sh.pos || {},
      tv: v.tvUnlocked && sh.tv ? { on: !!sh.tv.on, ch: sh.tv.channel, tm: sh.tv.model } : null,
      cut: (v.cut || []).map((c) => ({ s: c.species, cb: c.combo })),
    });
  }

  function onView(v) {
    if (!v || typeof v !== 'object' || !S.host) return;
    const first = !S.view;
    S.view = v;
    S.recvAt = Date.now();
    if (first) seedAnim();
    refreshAll();
  }
  function onProg(p) {
    if (!p || !p.state) return;
    S.prog = p.state;
    refreshAll();
  }

  // İlk model geldiğinde: her saksı için seenRot < canlı ise sırayla oynat (reduced-motion: anında).
  function seedAnim() {
    S.animQueue = [];
    S.anim = null;
    for (const p of S.view.pots) {
      if (!p.species) continue;
      const r = rotLive(p);
      if ((p.seenRot || 0) >= r - 0.01) continue;
      if (reduced()) VA().markSeen(p.id, r);
      else S.animQueue.push(p.id);
    }
  }
  function tickAnim() {
    if (!S.view) return;
    const now = Date.now();
    if (!S.anim) {
      while (S.animQueue.length) {
        const id = S.animQueue.shift();
        const p = findPot(id);
        if (!p || !p.species) continue;
        S.anim = { id, from: p.seenRot || 0, to: rotLive(p), start: now, cur: p.seenRot || 0 };
        break;
      }
      if (!S.anim) return;
    }
    const a = S.anim;
    const k = Math.min(1, Math.max(0, (now - a.start) / ANIM_MS));
    a.cur = a.from + (a.to - a.from) * k;
    if (k >= 1) {
      S.anim = null;
      VA().markSeen(a.id, a.to);
    }
  }

  function refreshAll() {
    if (!S.host || !S.view) return;
    const m = sceneOwn();
    if (S.scene) {
      S.scene.setEdit(S.ui.editing ? { selected: S.ui.slot, onSlot: pickSlot, onMove: moveItem } : null);
      S.scene.update(m);
    }
    if (S.music) S.music.update(m);
    renderSummary();
    renderCut();
    renderRoom();
    renderTv();
    renderShare();
    renderPalette();
    renderPots();
  }

  function pickSlot(id) {
    S.ui.slot = S.ui.slot === id ? null : id;
    refreshAll();
  }
  function toggleEdit() {
    S.ui.editing = !S.ui.editing;
    if (!S.ui.editing) S.ui.slot = null;
    S.editBtn.setAttribute('aria-pressed', String(S.ui.editing));
    S.editBtn.classList.toggle('on', S.ui.editing);
    S.editBtn.textContent = S.ui.editing ? tr('Bitti') : tr('Düzenle');
    S.resetBtn.hidden = !S.ui.editing;
    S.editHint.hidden = !S.ui.editing;
    refreshAll();
  }
  // Sürükle-bırak sonucu: konumu kaydet (sunucu bölge/çakışma kurallarını uygular). Yanıt {ok} döner.
  function moveItem(pid, x, y) {
    const v = VA();
    if (!v || typeof v.setPos !== 'function') return null;
    return act(v.setPos(pid, x, y), null, S.statusEl);
  }
  // Yuvalara sıfırla: tüm serbest konumlar silinir (geri alınamaz; onay istenmez, düğme açıklaması bunu söyler).
  function resetItems() {
    const v = VA();
    if (!v || typeof v.resetPos !== 'function') return;
    act(v.resetPos(), tr('Eşyalar yuvalarına döndü.'), S.statusEl);
  }

  function renderSummary() {
    const v = S.view;
    const xp = ci(S.prog && S.prog.xp);
    keepFocus(S.sumEl, () => {
      clear(S.sumEl);
      S.sumEl.appendChild(h('span', { text: tr('Seviye ') + v.level + ' · ' + xp + ' XP' }));
      S.sumEl.appendChild(h('span', { text: tr('Ortalama günlük token ≈ ') + fmtTok(v.avgDailyTokens) }));
    });
  }

  function renderCut() {
    const el = S.cutEl;
    keepFocus(el, () => {
      clear(el);
      const list = S.view.cut || [];
      el.appendChild(h('div', { class: 'vt-h2', text: tr('Vitrindeki kesilmiş çiçekler (') + list.length + '/' + D.RULES.MAX_CUT + ')' }));
      if (!list.length) { el.appendChild(h('p', { class: 'vt-hint', text: tr('Henüz kesilmiş çiçek yok.') })); return; }
      const ul = h('ul', { class: 'vt-cl' });
      for (const c of list) {
        const sp = own(D.SPECIES_BY_ID, c.species);
        ul.appendChild(h('li', { class: 'vt-cl-i' }, [
          h('span', { text: (sp ? sp.name : tr('Çiçek')) + tr(' · Kombo: ') + F.comboLabel(c.combo).text }),
          h('button', { type: 'button', class: 'btn sm ghost', 'data-k': 'rm:' + c.id, text: tr('Kaldır'),
            on: { click: () => act(VA().removeCut(c.id), tr('Kaldırıldı.')) } }),
        ]));
      }
      el.appendChild(ul);
    });
  }

  function renderTv() {
    const v = S.view;
    const el = S.tvEl;
    keepFocus(el, () => {
      clear(el);
      el.appendChild(h('h3', { class: 'vt-h', text: 'TV' }));
      if (!v.tvUnlocked) {
        el.appendChild(h('p', { class: 'vt-hint', text: tr('TV seviye ') + D.TV_UNLOCK_LEVEL + tr("'te açılır.") }));
        return;
      }
      const on = !!v.show.tv.on;
      const cur = v.show.tv.channel;
      // Açma/kapama: durum noktalı tek anahtar (role=switch); yazı her iki durumda da "TV: Açık" / "TV: Kapalı".
      el.appendChild(h('button', { type: 'button', class: 'vt-switch' + (on ? ' on' : ''), role: 'switch',
        'aria-checked': String(on), 'data-k': 'tv-on', on: { click: () => act(VA().setTv({ on: !on })) } }, [
        h('span', { class: 'vt-switch-dot', 'aria-hidden': 'true' }),
        h('span', { class: 'vt-switch-txt', text: on ? tr('TV: Açık') : tr('TV: Kapalı') }),
      ]));
      const cn = own(D.CHANNEL_BY_ID, cur);
      el.appendChild(h('p', { class: 'vt-hint', text: tr('Seçili kanal: ') + (cn ? cn.name : '') }));
      // Kanal kontrolü: eski TV'de donen kadran, yeni nesilde kumanda tuşları (kanal adı listesi yok).
      const TM = window.DCTvModels || null;
      const kind = TM && typeof TM.control === 'function' ? TM.control(v.show.tv.model) : 'remote';
      clear(S.chWrap);
      S.chWrap.appendChild(kind === 'dial' ? S.chDial.btn : S.chRemote.wrap);
      el.appendChild(S.chWrap);
      paintChannelControls(v);
      if (S.modelWrap) { el.appendChild(S.modelWrap); renderModels(); }
    });
  }

  // ---- Kanal kontrolü: eski TV'de donen kadran (tıkla = sonraki; sağ tık / Shift+tık = önceki; Sol/Sağ ok),
  // yeni nesil TV'de kumandadaki CH− / CH+ tuşları ve ortada kanal numarası. Kilitli kanallar atlanır (stepChannel).
  // Kontroller bir kez kurulur; her TV güncellemesinde yalnız ibre açısı, etiket ve aria-label değişir.
  function chStep(dir) {
    const v = S.view, V = VA();
    if (!v || !v.tvUnlocked || !V || typeof V.stepChannel !== 'function') return;
    const cur = v.show.tv.channel;
    const next = V.stepChannel(v.unlockedChannels, cur, dir);
    if (next && next !== cur) act(V.setTv({ channel: next }));
  }
  const DIAL_TIP = tr('Tıkla: sonraki, sağ tık: önceki');
  function buildChannelControls() {
    const knob = h('span', { class: 'vt-dial-knob', 'aria-hidden': 'true' });
    const txt = h('span', { class: 'vt-dial-txt', 'aria-hidden': 'true' });
    // Kanal çizgileri: kadranın çevresinde her kanal için bir tick (ibre açısıyla aynı dağılım); aktif olan vurgulanır.
    const nCh = Math.max(1, D.TV_CHANNELS.length);
    const ticks = [];
    for (let i = 0; i < nCh; i++) {
      const tk = h('span', { class: 'vt-dial-tick', 'aria-hidden': 'true' });
      tk.style.setProperty('--a', (-135 + (270 * i) / Math.max(1, nCh - 1)) + 'deg');
      ticks.push(tk);
    }
    const wrap = h('span', { class: 'vt-dial-wrap', 'aria-hidden': 'true' }, [
      h('span', { class: 'vt-dial-face' }, [knob]), h('span', { class: 'vt-dial-ring' }, ticks),
    ]);
    const tip = h('span', { class: 'vt-dial-tip', 'aria-hidden': 'true', text: DIAL_TIP });
    // Konum ipucu: kadranın iki yanında ‹ › oklar (sol = önceki yön sağ tık, sağ = sonraki yön tıklama).
    const arrL = h('span', { class: 'vt-dial-arrow', 'aria-hidden': 'true', text: '‹' });
    const arrR = h('span', { class: 'vt-dial-arrow', 'aria-hidden': 'true', text: '›' });
    const btn = h('button', { type: 'button', class: 'vt-dial', 'data-k': 'ch-dial' }, [arrL, wrap, arrR, txt, tip]);
    btn.title = DIAL_TIP;
    btn.addEventListener('click', (e) => chStep(e.shiftKey ? -1 : 1));
    btn.addEventListener('contextmenu', (e) => { e.preventDefault(); chStep(-1); });
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); chStep(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); chStep(-1); }
    });
    S.chDial = { btn, knob, txt, ticks };
    const num = h('span', { class: 'vt-remote-num', 'aria-hidden': 'true' });
    const down = h('button', { type: 'button', class: 'btn sm', 'data-k': 'ch-down', 'aria-label': tr('Önceki kanal'), text: 'CH −',
      on: { click: () => chStep(-1) } });
    const up = h('button', { type: 'button', class: 'btn sm', 'data-k': 'ch-up', 'aria-label': tr('Sonraki kanal'), text: 'CH +',
      on: { click: () => chStep(1) } });
    const body = h('span', { class: 'vt-remote-body', 'aria-hidden': 'true' }, [h('span', { class: 'vt-remote-ir' }), num]);
    S.chRemote = { wrap: h('div', { class: 'vt-remote', role: 'group', 'aria-label': tr('Kumanda: kanal seçimi') }, [down, body, up]), num };
    S.chWrap = h('div', { class: 'vt-ch-ctl' });
  }
  // Açı: ilk kanal -135°, son kanal +135° (kanal sırası TV_CHANNELS'a göre; kilitli kanallar da yerini tutar).
  function paintChannelControls(v) {
    if (!S.chDial || !S.chRemote || !D) return;
    const cur = v.show.tv.channel;
    const list = D.TV_CHANNELS;
    const idx = Math.max(0, list.findIndex((c) => c.id === cur));
    const cn = own(D.CHANNEL_BY_ID, cur);
    const name = cn ? cn.name : '';
    const label = tr('KANAL ') + (idx + 1) + '/' + list.length;
    const d = S.chDial;
    d.btn.setAttribute('aria-label', tr('Kanal: ') + name + ' (' + label + ')');
    d.btn.title = DIAL_TIP;
    d.txt.textContent = label;
    const ang = -135 + (270 * idx) / Math.max(1, list.length - 1);
    d.knob.style.transition = reduced() ? 'none' : '';
    d.knob.style.transform = 'rotate(' + ang + 'deg)';
    d.ticks.forEach((tk, i) => { tk.classList.toggle('on', i === idx); });
    S.chRemote.num.textContent = (idx + 1) + '/' + list.length;
    S.chRemote.wrap.setAttribute('aria-label', tr('Kumanda: kanal ') + name + ' (' + label + ')');
  }

  // ---- Oda seçici: varsayılan + DCRooms.IDS (5 kart). Radyo grubu; ok tuşları; kart çizimi oda odasıdır (eşya yok). ----
  const ROOM_W = 256, ROOM_H = 144; // oda sanal ızgarası (vitrin-art GEOM ile aynı)
  function roomIdList() {
    const R = window.DCRooms;
    return ['varsayilan'].concat(R && Array.isArray(R.IDS) ? R.IDS : []);
  }
  function roomName(id) {
    if (id === 'varsayilan') return tr('Varsayılan oda');
    const R = window.DCRooms;
    return (R && R.NAMES && own(R.NAMES, id)) || id;
  }
  // Tek kartı çizer. Varsayılan oda vitrinle aynı (tema güdümlü); diğerleri DCRooms.drawRoom (sabit palet,
  // yalnız pencere manzarası temayı izler).
  function paintRoomCard(cv, id, t) {
    const cx = cv.getContext ? cv.getContext('2d') : null;
    if (!cx) return;
    cx.imageSmoothingEnabled = false;
    if (id === 'varsayilan') {
      const A = art();
      if (A && typeof A.drawRoom === 'function') A.drawRoom(cx, roomCol(), { theme: themeKey(), t, reduced: reduced() });
    } else if (window.DCRooms && typeof window.DCRooms.drawRoom === 'function') {
      window.DCRooms.drawRoom(cx, id, { theme: themeKey(), t, reduced: reduced() });
    }
  }
  function pickRoom(id) {
    act(VA().setRoom(id));
  }
  // Ok tuşları: odak ve seçim birlikte taşınır (radyo grubu davranışı). Enter/Boşluk: seç.
  function onRoomKey(e) {
    const list = S.roomCards;
    const i = list.findIndex((c) => c.card === e.currentTarget);
    if (i < 0) return;
    let j = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % list.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + list.length) % list.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = list.length - 1;
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); pickRoom(list[i].id); return; }
    if (j < 0) return;
    e.preventDefault();
    list[j].card.focus();
    pickRoom(list[j].id);
  }
  // Kartlar bir kez kurulur; her güncellemede yalnız seçim durumu (aria-checked, sel, tabindex) değişir.
  function buildRoomCards() {
    clear(S.roomList);
    S.roomCards = roomIdList().map((id) => {
      const cv = h('canvas', { class: 'vt-room-cv', width: ROOM_W, height: ROOM_H, 'aria-hidden': 'true' });
      const card = h('div', { class: 'vt-room-card', role: 'radio', tabindex: '-1', 'aria-checked': 'false', 'data-k': 'room:' + id }, [
        cv, h('span', { class: 'vt-room-name', text: roomName(id) }),
      ]);
      card.addEventListener('click', () => pickRoom(id));
      card.addEventListener('keydown', onRoomKey);
      S.roomList.appendChild(card);
      return { id, card, cv };
    });
    S.roomDirty = true;
  }
  function renderRoom() {
    if (!S.roomList || !S.roomCards.length || !S.view) return;
    const cur = S.view.show && S.view.show.room ? S.view.show.room : 'varsayilan';
    for (const c of S.roomCards) {
      const on = c.id === cur;
      c.card.setAttribute('aria-checked', String(on));
      c.card.classList.toggle('sel', on);
      c.card.tabIndex = on ? 0 : -1;
    }
  }

  // ---- TV modeli seçici: 5 model (DCTvModels.IDS). Radyo grubu; ok tuşları; önizleme canvas'ı (80x72, TV 8,14'te). ----
  // Önizleme kanalı: vitrindeki seçili kanal. Hareket azaltmada t=0 sabit kare (painter yalnız değişince çizer).
  const MODEL_W = 80, MODEL_H = 72, MODEL_OX = 8, MODEL_OY = 14;
  function modelIdList() {
    const T = window.DCTvModels;
    return T && Array.isArray(T.IDS) ? T.IDS : [];
  }
  function modelName(id) {
    const T = window.DCTvModels;
    return (T && T.NAMES && own(T.NAMES, id)) || id;
  }
  // Tek önizleme: modelin çerçevesi (modern: null = mevcut gövde) + kanal ekranı; overlay drawTv içinde.
  function paintModelCard(cv, id, t) {
    const cx = cv.getContext ? cv.getContext('2d') : null;
    const A = art();
    if (!cx || !A || typeof A.drawTv !== 'function') return;
    cx.imageSmoothingEnabled = false;
    cx.clearRect(0, 0, MODEL_W, MODEL_H);
    const T = window.DCTvModels;
    const f = T && typeof T.frame === 'function' ? T.frame(id) : null;
    const ch = S.view && S.view.show && S.view.show.tv ? S.view.show.tv.channel : 'araba';
    A.drawTv(cx, MODEL_OX, MODEL_OY, ch, t, true, undefined, f || undefined);
  }
  function pickModel(id) {
    act(VA().setTvModel(id));
  }
  // Ok tuşları: odak ve seçim birlikte taşınır (radyo grubu). Enter/Boşluk: seç.
  function onModelKey(e) {
    const list = S.modelCards;
    const i = list.findIndex((c) => c.card === e.currentTarget);
    if (i < 0) return;
    let j = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % list.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + list.length) % list.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = list.length - 1;
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); pickModel(list[i].id); return; }
    if (j < 0) return;
    e.preventDefault();
    list[j].card.focus();
    pickModel(list[j].id);
  }
  // Kartlar bir kez kurulur; her TV güncellemesinde yalnız seçim durumu değişir (renderTv).
  function buildModelCards() {
    S.modelList = h('div', { class: 'vt-model-list', role: 'radiogroup', 'aria-label': tr('TV modeli') });
    S.modelCards = modelIdList().map((id) => {
      const cv = h('canvas', { class: 'vt-model-cv', width: MODEL_W, height: MODEL_H, 'aria-hidden': 'true' });
      const card = h('div', { class: 'vt-model-card', role: 'radio', tabindex: '-1', 'aria-checked': 'false', 'data-k': 'tm:' + id }, [
        cv, h('span', { class: 'vt-model-name', text: modelName(id) }),
      ]);
      card.addEventListener('click', () => pickModel(id));
      card.addEventListener('keydown', onModelKey);
      S.modelList.appendChild(card);
      return { id, card, cv };
    });
    S.modelWrap = h('div', { class: 'vt-model-row' }, [h('span', { class: 'vt-hint', text: 'Model' }), S.modelList]);
    S.modelDirty = true;
  }
  function renderModels() {
    if (!S.modelCards.length || !S.view) return;
    const cur = S.view.show && S.view.show.tv && S.view.show.tv.model ? S.view.show.tv.model : 'modern';
    for (const c of S.modelCards) {
      const on = c.id === cur;
      c.card.setAttribute('aria-checked', String(on));
      c.card.classList.toggle('sel', on);
      c.card.tabIndex = on ? 0 : -1;
    }
    S.modelDirty = true; // kanal/model değişince önizleme yeniden çizilsin (hareket azaltmada da)
  }

  function renderShare() {
    const el = S.shareEl;
    keepFocus(el, () => {
      clear(el);
      el.appendChild(h('h3', { class: 'vt-h', text: tr('Vitrinimi kim görebilir?') }));
      const cur = S.view.share.visibility;
      const grp = h('div', { class: 'vt-radios', role: 'radiogroup', 'aria-label': tr('Vitrin görünürlüğü') });
      const opts = [['friends', tr('Sadece arkadaşlar (varsayılan)')], ['all', tr('Herkes')], ['off', tr('Kimse')]];
      for (const [val, label] of opts) {
        const inp = h('input', { type: 'radio', name: 'vt-vis', value: val, 'data-k': 'vis:' + val,
          on: { change: () => { if (inp.checked) act(VA().setVisibility(val), tr('Görünürlük güncellendi.')); } } });
        inp.checked = cur === val;
        grp.appendChild(h('label', { class: 'vt-radio' }, [inp, h('span', { text: label })]));
      }
      el.appendChild(grp);
    });
  }

  function renderPalette() {
    const el = S.palEl;
    keepFocus(el, () => {
      clear(el);
      const slot = S.ui.editing && S.ui.slot ? own(D.SLOT_BY_ID, S.ui.slot) : null;
      el.hidden = !slot;
      if (!slot) return;
      const v = S.view;
      const cur = v.show.slots[slot.id] || null;
      el.appendChild(h('div', { class: 'vt-pal-h' }, [
        h('strong', { text: tr('Yuva: ') + kindName(slot.kind) }),
        cur ? h('button', { type: 'button', class: 'btn sm ghost', 'data-k': 'unplace', text: tr('Kaldır'),
          on: { click: () => act(VA().unplace(slot.id), tr('Kaldırıldı.'), S.statusEl) } }) : null,
        h('button', { type: 'button', class: 'btn sm ghost', 'data-k': 'palclose', text: tr('Kapat'),
          on: { click: () => { S.ui.slot = null; refreshAll(); } } }),
      ]));
      const grid = h('div', { class: 'vt-pal-grid' });
      for (const p of D.PROPS) {
        if (p.kind !== slot.kind) continue;
        const open = v.unlockedProps.indexOf(p.id) >= 0;
        const sel = cur === p.id;
        const item = h('button', {
          type: 'button', class: 'vt-pal-item' + (open ? '' : ' locked') + (sel ? ' sel' : ''),
          'data-k': 'pal:' + p.id, 'aria-pressed': String(sel), disabled: !open,
          'aria-label': p.name + (open ? '' : tr(', seviye ') + p.level + tr(', kilitli')),
          on: { click: () => act(VA().place(slot.id, p.id), tr('Yerleştirildi.'), S.statusEl) },
        }, [previewCanvas(p), h('span', { class: 'vt-pal-n', text: p.name }),
          open ? null : h('span', { class: 'vt-pal-lv', text: tr('Seviye ') + p.level })]);
        grid.appendChild(item);
      }
      el.append(grid, S.statusEl);
    });
  }
  // Palet önizlemesi: drawProp t=0, tamsayı ölçek 3.
  function previewCanvas(p) {
    const dm = dimsOf(p.id) || p;
    const cv = h('canvas', { class: 'vt-pal-cv', width: dm.w + 2, height: dm.h + 2, 'aria-hidden': 'true' });
    cv.style.width = (dm.w + 2) * 3 + 'px';
    cv.style.height = (dm.h + 2) * 3 + 'px';
    const A = art();
    if (A) {
      const ctx = cv.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      A.drawProp(ctx, p.id, 1, 1, 0);
    }
    return cv;
  }

  function renderPots() {
    const box = S.potsEl;
    keepFocus(box, () => {
      for (const pp of S.potPainters) painters.delete(pp);
      S.potPainters = [];
      clear(box);
      S.view.pots.forEach((p, i) => {
        const c = potCard(p, i);
        box.appendChild(c.el);
        if (c.painter) { painters.add(c.painter); S.potPainters.push(c.painter); }
      });
    });
    kick();
  }

  function potCard(p, i) {
    const head = h('div', { class: 'vt-pot-h', text: tr('Saksı ') + (i + 1) });
    const card = h('article', { class: 'vt-pot' + (p.locked ? ' locked' : '') + (p.dead ? ' dead' : ''), 'aria-label': tr('Saksı ') + (i + 1) });
    if (p.locked) {
      card.append(head, h('div', { class: 'vt-lock', text: tr('🔒 Seviye ') + potLevel(i) + tr("'de açılır") }));
      return { el: card, painter: null };
    }
    if (!p.species) {
      const open = S.ui.picker === p.id;
      card.append(head, h('div', { class: 'vt-empty', text: tr('Boş saksı') }),
        h('button', { type: 'button', class: 'btn sm primary', 'data-k': 'plant:' + p.id, 'aria-expanded': String(open),
          text: open ? tr('Vazgeç') : tr('Çiçek dik'),
          on: { click: () => { S.ui.picker = open ? null : p.id; renderPots(); } } }),
        ...(open ? [pickerEl(p)] : []));
      return { el: card, painter: null };
    }
    const sp = own(D.SPECIES_BY_ID, p.species);
    const cv = h('canvas', { class: 'vt-flower', width: 16, height: 26, 'aria-hidden': 'true' });
    cv.style.width = '80px';
    cv.style.height = '130px';
    const cd = h('div', { class: 'vt-pot-cd' });
    const kids = [
      head,
      cv,
      h('div', { class: 'vt-pot-name', text: sp ? sp.name : tr('Çiçek') }),
      h('div', { class: 'vt-pot-meta', text: tr('Evre: ') + (D.STAGE_NAMES[p.stage] || '') + (p.dead ? '' : tr(' · Çürüme: ') + (D.DECAY_NAMES[p.decay] || '')) }),
      h('div', { class: 'vt-pot-combo', text: tr('Kombo: ') + F.comboLabel(p.combo).text }),
    ];
    if (p.stage >= D.RULES.MAX_STAGE && !p.dead) {
      kids.push(h('div', { class: 'vt-pot-mult', text: 'x' + p.comboMult + tr(' · Sonraki sulamada ~') + (D.RULES.COMBO_BASE_XP * p.comboMult) + ' XP' }));
    }
    kids.push(cd);
    const act2 = h('div', { class: 'vt-pot-act' });
    if (p.dead) {
      act2.appendChild(h('button', { type: 'button', class: 'btn sm', 'data-k': 'clr:' + p.id, text: tr('Kaldır'),
        on: { click: () => act(VA().clearPot(p.id), tr('Saksı boşaltıldı.')) } }));
    } else {
      act2.appendChild(h('button', { type: 'button', class: 'btn sm primary', 'data-k': 'water:' + p.id, text: tr('Sula'),
        disabled: !p.canWater,
        on: { click: () => act(VA().water(p.id), (r) => tr('Sulandı! +') + r.xp + ' XP' + (r.grew ? tr(' · çiçek büyüdü') : '')) } }));
      if (p.canCut) {
        const armed = S.ui.confirm === p.id;
        act2.appendChild(h('button', { type: 'button', class: 'btn sm', 'data-k': 'cut:' + p.id,
          text: armed ? tr('Emin misin?') : tr('Kes'), on: { click: () => onCut(p) } }));
      }
    }
    kids.push(act2);
    card.append(...kids);

    let lastKey = '';
    const painter = {
      shown: () => shown(card),
      animated: () => !!(S.anim && S.anim.id === p.id),
      invalidate: () => { lastKey = ''; },
      paint(t) {
        const q = findPot(p.id);
        if (!q || !q.species) return;
        const A = art();
        const rot = potRot(q);
        const anim = !!(S.anim && S.anim.id === q.id);
        const key = [q.species, q.stage, Math.round(rot * 200), anim ? Math.floor(t * 15) : 0].join('|');
        if (A && key !== lastKey) {
          lastKey = key;
          const ctx = cv.getContext('2d');
          ctx.clearRect(0, 0, 16, 26);
          A.drawFlower(ctx, 0, 0, q.species, q.stage, rot, t);
        }
        let txt = '';
        if (!q.dead && !q.canWater && q.nextWaterAt > 0) txt = tr('Sonraki pencere: ') + fmtDur(q.nextWaterAt - nowV());
        if (cd.textContent !== txt) cd.textContent = txt;
      },
    };
    return { el: card, painter };
  }

  function onCut(p) {
    if (S.ui.confirm !== p.id) {
      S.ui.confirm = p.id;
      clearTimeout(S.confirmT);
      S.confirmT = setTimeout(() => {
        if (S.ui.confirm === p.id) { S.ui.confirm = null; renderPots(); }
      }, 5000);
      renderPots();
      return;
    }
    S.ui.confirm = null;
    clearTimeout(S.confirmT);
    act(VA().cut(p.id), (r) => tr('Kesildi! +') + r.xp + ' XP');
  }

  // Tür seçici: sınıflara göre gruplu; önerilen sınıf rozetli; kilitli türler kilitli.
  function pickerEl(p) {
    const v = S.view;
    const box = h('div', { class: 'vt-picker' });
    box.appendChild(h('div', { class: 'vt-hint', text: tr('Ortalama günlük token ≈ ') + fmtTok(v.avgDailyTokens) }));
    for (const hk of ['sik', 'orta', 'seyrek']) {
      const hab = D.HABITS[hk];
      const grp = h('div', { class: 'vt-hab' });
      grp.append(
        h('div', { class: 'vt-hab-h' }, [
          h('strong', { text: hab.label }),
          v.suggestedHabit === hk ? h('span', { class: 'vt-badge', text: tr('Önerilen') }) : null,
        ]),
        h('p', { class: 'vt-hint', text: hab.desc }));
      const list = h('div', { class: 'vt-sp-list' });
      for (const sp of D.SPECIES) {
        if (sp.habit !== hk) continue;
        const open = v.species.indexOf(sp.id) >= 0;
        list.appendChild(h('button', {
          type: 'button', class: 'btn sm' + (open ? '' : ' locked'), 'data-k': 'sp:' + sp.id, disabled: !open,
          text: open ? sp.name : tr('🔒 Seviye ') + sp.level,
          on: { click: () => { S.ui.picker = null; act(VA().plant(p.id, sp.id), () => sp.name + tr(' dikildi.')); } },
        }));
      }
      grp.appendChild(list);
      box.appendChild(grp);
    }
    return box;
  }

  function buildTab() {
    S.host.classList.add('vt-root');
    clear(S.host);
    S.sumEl = h('div', { class: 'vt-sum' });
    S.cutEl = h('div', { class: 'vt-cutlist' });
    const top = h('div', { class: 'vt-top' }, [h('h2', { class: 'vt-title', text: tr('Vitrin') }), S.sumEl, S.cutEl]);
    S.editBtn = h('button', { type: 'button', class: 'btn sm', 'aria-pressed': 'false', text: tr('Düzenle'),
      title: tr('Yuvalara eşya yerleştir, kaldır ya da sürükleyerek taşı'), on: { click: toggleEdit } });
    S.resetBtn = h('button', { type: 'button', class: 'btn sm', hidden: true, text: tr('Yuvalara sıfırla'),
      title: tr('Tüm eşyaları serbest konumlarından çıkarıp yuvalarına döndürür. Bu işlem geri alınamaz.'), on: { click: resetItems } });
    S.editHint = h('span', { class: 'vt-hint', hidden: true,
      text: tr('Eşyayı sürükleyerek taşı. Klavye: Tab ile seç, Enter ile taşı, ok tuşları ile kaydır.') });
    S.statusEl = h('div', { class: 'vt-status', role: 'status' });
    S.sceneHost = h('div', { class: 'vt-scene-host' });
    S.palEl = h('div', { class: 'vt-palette vt-panel', hidden: true });
    S.roomList = h('div', { class: 'vt-room-list', role: 'radiogroup', 'aria-label': tr('Vitrin odası') });
    S.roomEl = h('section', { class: 'vt-panel vt-room', 'aria-label': tr('Oda') }, [h('h3', { class: 'vt-h', text: tr('Oda') }), S.roomList]);
    S.tvEl = h('section', { class: 'vt-panel vt-tv', 'aria-label': 'TV' });
    S.shareEl = h('section', { class: 'vt-panel vt-share', 'aria-label': tr('Paylaşım') });
    const colA = h('div', { class: 'vt-col vt-col-a' }, [
      h('div', { class: 'vt-bar' }, [S.editBtn, S.resetBtn, S.editHint]),
      S.sceneHost, S.palEl, S.roomEl, S.tvEl, S.shareEl,
    ]);
    S.potsEl = h('div', { class: 'vt-pots' });
    const colB = h('section', { class: 'vt-col vt-col-b vt-panel', 'aria-label': tr('Bahçe') }, [
      h('h3', { class: 'vt-h', text: tr('Bahçe') }), S.potsEl,
    ]);
    S.toastEl = h('div', { class: 'vt-toast', role: 'status' });
    S.host.append(top, h('div', { class: 'vt-grid' }, [colA, colB]), S.toastEl);
    S.scene = renderScene(S.sceneHost, normModel(null), { hits: true, maxScale: 6 });
    S.tabPainter = {
      shown: () => shown(S.host),
      animated: () => !!(S.anim || S.animQueue.length),
      paint: () => { if (S.view) tickAnim(); },
    };
    painters.add(S.tabPainter);
    // Oda kartları: hareket azaltmada yalnız değişince (ilk kez, tema/kalite değişince) çizilir; aksi halde animasyonlu.
    buildRoomCards();
    S.roomPainter = {
      shown: () => shown(S.roomEl),
      animated: () => !reduced(),
      paint: (t) => {
        if (!S.roomDirty && reduced()) return;
        S.roomDirty = false;
        for (const c of S.roomCards) paintRoomCard(c.cv, c.id, t);
      },
      invalidate: () => { S.roomDirty = true; },
      quality: () => { S.roomDirty = true; },
    };
    painters.add(S.roomPainter);
    buildChannelControls();
    buildModelCards();
    S.modelPainter = {
      shown: () => shown(S.modelWrap),
      animated: () => !reduced(),
      paint: (t) => {
        if (!S.modelDirty && reduced()) return;
        S.modelDirty = false;
        for (const c of S.modelCards) paintModelCard(c.cv, c.id, t);
      },
    };
    painters.add(S.modelPainter);
    kick();
  }

  // Müzik sekmesi kartı: salt-okunur önizleme + "Vitrine git".
  function buildMusicCard() {
    const left = document.querySelector('#view-music .music-left');
    if (!left || left.querySelector('.vt-card')) return;
    const hostEl = h('div', { class: 'vt-card-host' });
    const go = h('button', { type: 'button', class: 'btn sm', text: tr('Vitrine git'),
      on: { click: () => { const t = document.querySelector('.tab[data-tab="vitrin"]'); if (t) t.click(); } } });
    left.appendChild(h('section', { class: 'vt-card', 'aria-label': tr('Vitrin önizlemesi') }, [
      h('div', { class: 'vt-card-h' }, [h('strong', { text: tr('Vitrin') }), go]),
      hostEl,
    ]));
    S.music = renderScene(hostEl, normModel(null), { hits: false, maxScale: 3, readonly: true });
  }

  // ==== Profil pop-up'ı (arkadaş/kullanıcı vitrini) ====
  let prof = null; // {modal, title, closeB, body, key, timer, scene, opener}

  function ensureProfile() {
    if (prof) return;
    const title = h('h2', { class: 'settings-title', id: 'vtProfTitle', text: tr('Vitrin') });
    const closeB = h('button', { type: 'button', class: 'btn sm', 'aria-label': tr('Kapat'), text: '✕', on: { click: closeProfile } });
    const body = h('div', { class: 'settings-body vt-prof-body' });
    const panel = h('div', { class: 'settings-panel vt-prof-panel' }, [h('div', { class: 'settings-head' }, [title, closeB]), body]);
    const modal = h('div', { id: 'vtProfModal', class: 'settings-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'vtProfTitle', hidden: true }, [panel]);
    modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeProfile(); });
    document.body.appendChild(modal);
    prof = { modal, title, closeB, body, key: null, timer: 0, scene: null, opener: null };
  }
  function closeProfileScene() {
    if (prof && prof.scene) { prof.scene.dispose(); prof.scene = null; }
  }
  function closeProfile() {
    if (!prof || prof.modal.hidden) return;
    clearTimeout(prof.timer);
    prof.key = null;
    closeProfileScene();
    prof.modal.hidden = true;
    const o = prof.opener;
    if (o && o.isConnected && typeof o.focus === 'function') o.focus();
  }
  function setProfBody(nodes) {
    closeProfileScene();
    clear(prof.body);
    for (const n of nodes) prof.body.appendChild(n);
  }
  function finishProfile(msg) {
    clearTimeout(prof.timer);
    prof.key = null;
    setProfBody([h('p', { class: 'vt-hint', role: 'status', text: msg })]);
  }
  // Uzak özet: doğrulayıcıdan geçer; geçmezse null.
  // Paylaşılan serbest konumlar (ps: [[yuvaId,x,y]]) -> {eşyaKimliği: {x,y}} (normModel girdisi). Yoksa boş.
  function psMap(s) {
    const out = {};
    for (const t of Array.isArray(s.ps) ? s.ps : []) {
      const pid = s.sl[t[0]];
      if (pid) out[pid] = { x: t[1], y: t[2] };
    }
    return out;
  }

  function checkSummary(raw) {
    if (!V || typeof V.validateSummary !== 'function') return null;
    const r = V.validateSummary(raw);
    return r && r.ok ? r.summary : null;
  }

  function openProfile(name) {
    if (typeof name !== 'string' || !name.trim()) return;
    ensureProfile();
    const nm = name.trim().slice(0, 40);
    const key = lc(nm);
    prof.opener = document.activeElement;
    prof.title.textContent = tr('Vitrin · ') + nm;
    setProfBody([h('p', { class: 'vt-hint', role: 'status', text: tr('Yükleniyor…') })]);
    prof.modal.hidden = false;
    prof.closeB.focus();
    prof.key = key;
    clearTimeout(prof.timer);
    prof.timer = setTimeout(() => { if (prof && prof.key === key) finishProfile(tr('Cevap gelmedi.')); }, PROFILE_WAIT_MS);
    const vg = DC().chat && DC().chat.vitrinGet;
    if (typeof vg !== 'function') { finishProfile(tr('Sohbet kullanılamıyor.')); return; }
    Promise.resolve(vg(nm)).then((r) => {
      if (!prof || prof.key !== key) return;
      if (!r || r.ok !== true) {
        const e = r && r.error;
        finishProfile(typeof e === 'string' && e ? e : (e && typeof e.text === 'string' ? e.text : tr('Vitrin istenemedi.')));
      }
    }, () => { if (prof && prof.key === key) finishProfile(tr('Vitrin istenemedi.')); });
  }

  // Sohbet olayı: yalnız açık pop-up'ın beklediği ad için.
  function onChatEvent(ev) {
    if (!ev || ev.type !== 'vitrin' || !prof || !prof.key) return;
    if (lc(ev.name) !== prof.key) return;
    clearTimeout(prof.timer);
    if (ev.ok === true && ev.summary) {
      const s = checkSummary(ev.summary);
      if (s) { renderProfile(s); return; }
      finishProfile(tr('Vitrin verisi geçersiz.'));
      return;
    }
    if (ev.reason === 'private') finishProfile(tr('Bu kişi vitrinini göstermiyor (ya da arkadaş değilsiniz).'));
    else if (ev.reason === 'timeout') finishProfile(tr('Cevap gelmedi.'));
    else finishProfile(tr('Vitrin gösterilemedi.'));
    prof.key = null;
  }

  function renderProfile(s) {
    prof.key = null;
    clear(prof.body);
    const sceneHost = h('div', { class: 'vt-scene-host vt-prof-scene' });
    prof.body.appendChild(h('div', { class: 'vt-prof-meta' }, [
      h('span', { text: tr('Seviye ') + s.lv + ' · ' + s.xp + ' XP' }),
      h('span', { text: tr('Ortalama günlük token ≈ ') + fmtTok(s.ta) }),
    ]));
    // Poz önizlemesi (yalnız paylaşılan poz varsa ve DCProfileArt yüklüyse). Sabit kare, animasyon yok.
    const PA = window.DCProfileArt;
    if (s.po && PA && typeof PA.drawPose === 'function') {
      const cv = document.createElement('canvas');
      const n = PA.detail(2);
      cv.width = PA.W * n; cv.height = PA.H * n;
      cv.className = 'vt-prof-pose';
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', tr('Poz: ') + s.po);
      const cx = cv.getContext ? cv.getContext('2d') : null;
      if (cx) PA.drawPose(cx, s.po, { k: s.sk.k, c: s.sk.c }, 0, n);
      prof.body.appendChild(cv);
    }
    prof.body.appendChild(sceneHost);
    closeProfileScene();
    prof.scene = renderScene(sceneHost, normModel({
      level: s.lv, skin: { k: s.sk.k, c: s.sk.c }, room: s.rm, slots: s.sl, tv: s.tv, pos: psMap(s),
      cut: s.ct.map((c) => ({ s: c.s, cb: c.cb })),
    }), { hits: true, maxScale: 3, readonly: true });
    prof.body.appendChild(h('h4', { class: 'vt-h', text: tr('Bahçe') }));
    if (!s.fl.length) { prof.body.appendChild(h('p', { class: 'vt-hint', text: tr('Bahçede çiçek yok.') })); return; }
    const ul = h('ul', { class: 'vt-plist' });
    const A = art();
    for (const f of s.fl) {
      const sp = own(D.SPECIES_BY_ID, f.s);
      if (!sp) continue;
      const cv = h('canvas', { class: 'vt-flower', width: 16, height: 26, 'aria-hidden': 'true' });
      cv.style.width = '48px';
      cv.style.height = '78px';
      if (A) A.drawFlower(cv.getContext('2d'), 0, 0, sp.id, f.st, [0.2, 0.55, 0.85, 1.2][f.d] || 0.2, 0);
      ul.appendChild(h('li', { class: 'vt-pli' }, [cv, h('div', null, [
        h('div', { class: 'vt-pot-name', text: sp.name }),
        h('div', { class: 'vt-pot-meta', text: (D.STAGE_NAMES[f.st] || '') + tr(' · Çürüme: ') + (D.DECAY_NAMES[f.d] || '') }),
        h('div', { class: 'vt-pot-combo', text: tr('Kombo: ') + F.comboLabel(f.cb).text }),
      ])]));
    }
    prof.body.appendChild(ul);
  }

  // Müzik sekmesi ve vitrin sekmesi için tema değişince yeniden boya.
  function onTheme() {
    colorsCache = null;
    for (const p of painters) if (p.invalidate) p.invalidate();
    flush();
  }

  // Grafik kalitesi (Yüksek/Düşük) değişince tüm vitrin sahneleri ve karakterleri yeniden kurulur.
  function onGfx() {
    for (const p of Array.from(painters)) if (p.quality) p.quality();
    flush();
  }

  function mountMusic() { if (VA()) buildMusicCard(); }

  function init() {
    const dc = DC();
    if (dc.vitrin && document.getElementById('view-vitrin')) {
      S.host = document.getElementById('view-vitrin');
      buildTab();
      mountMusic();
      VA().get().then(onView).catch(() => {});
      VA().onUpdate(onView);
    }
    if (dc.progress) {
      if (typeof dc.progress.get === 'function') dc.progress.get().then(onProg).catch(() => {});
      if (typeof dc.progress.onUpdate === 'function') dc.progress.onUpdate(onProg);
    }
    if (dc.chat && typeof dc.chat.onEvent === 'function') dc.chat.onEvent(onChatEvent);
    if (window.Themes && typeof window.Themes.onChange === 'function') window.Themes.onChange(onTheme);
    if (window.DCGfx && typeof window.DCGfx.onChange === 'function') window.DCGfx.onChange(onGfx);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && prof && !prof.modal.hidden) closeProfile();
    });
    kick();
  }

  window.DCVitrinUI = { openProfile };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
