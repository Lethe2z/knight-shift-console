'use strict';
/* Piksel gramofon (48x44 mantıksal piksel): ahşap kutu, dönen plak, pikap kolu (pivot kutunun
   üstünde, 3x3 taban), kutunun arkasından çıkıp genişleyen pirinç huni, yükselen notalar.
   Dinlenmede kol kutunun üstünde yatay durur; çalarken plağın üstüne iner.
   Statik kısım (kutu + huni) tema başına önbelleğe alınır; durgunken çizim atlanır; 30 fps sınırı. */
(function (g) {
  'use strict';
  const W = 48, H = 44;
  const BASE = { body: '#5a3b26', top: '#7a5236', edge: '#3b2418', label: '#c8433b', brass: '#d6a046', brassD: '#9a6b25', note: '#e9d5ff', hornIn: '#2a1a0a' };
  const DOOM = { body: '#3a1c12', top: '#5a2a1e', edge: '#1a0a06', label: '#ff4a1c', brass: '#8a8a90', brassD: '#4a4a52', note: '#ffb000', hornIn: '#0c0606' };

  // Kayıt noktaları (mantıksal piksel)
  const BOX = { x: 2, y: 30, w: 26, h: 12 };
  const REC = { cx: 11, cy: 20, r: 9 };
  const PIVOT = { x: 21, y: 26 };          // kol pivotu (kutunun üstünde, huniden solda)
  const ARM_REST = { x: 13, y: 25 };       // dinlenme: kutunun üstünde yatay
  const ARM_PLAY = { x: 16, y: 17 };       // çalarken: plağın üstünde
  const HORN_BASE = { x: 25, y: 31 };      // huni kutunun arka-sağ üstünden başlar
  const HORN_MOUTH = { x: 42, y: 11 };     // ağız (elips)

  function create(host, o) {
    o = o || {};
    const st = new g.Mascots.Stage(host, W, H, { min: 2, max: o.max || 8, fitH: true, fps: 30 });
    st.playing = false;
    st.vel = 0;
    st.rot = 0;
    st.arm = 0; // 0 = dinlenme, 1 = plakta
    st.notes = [];
    st.noteT = 0;
    st.lastTheme = null;
    st.cache = { key: null, canvas: null };
    st.setPlaying = (v) => { st.playing = !!v; };

    st.update = (dt) => {
      st.t += dt;
      const target = st.playing ? 3.4 : 0;
      st.vel += (target - st.vel) * Math.min(1, dt * (st.playing ? 2.5 : 0.9));
      if (!st.playing && Math.abs(st.vel) < 0.01) st.vel = 0;
      st.rot += st.vel * dt;
      const armTarget = st.playing ? 1 : 0;
      st.arm += (armTarget - st.arm) * Math.min(1, dt * 4);
      if (Math.abs(st.arm - armTarget) < 0.002) st.arm = armTarget;
      if (st.playing) {
        st.noteT -= dt;
        if (st.noteT <= 0) {
          st.noteT = 0.35 + Math.random() * 0.4;
          st.notes.push({ x: 40 + Math.random() * 2, y: 7 + Math.random(), t: 0 });
        }
      }
      for (const n of st.notes) { n.t += dt; n.x += 2 * dt; n.y -= 3 * dt; }
      st.notes = st.notes.filter((n) => n.t < 1.4);
    };

    // Çizim gereksiz değilse yapılır: durgun ve notasız gramofon yeniden çizilmez.
    st.needsDraw = () => {
      const themeNow = document.documentElement.dataset.theme || '';
      return st.playing || Math.abs(st.vel) > 0 || st.arm !== (st.playing ? 1 : 0) || st.notes.length > 0 || themeNow !== st.lastTheme;
    };

    function paletteFor() {
      return document.documentElement.dataset.theme === 'doom' ? DOOM : BASE;
    }

    // Kutu + huni: değişmez, tema başına bir kez çizilir.
    function staticLayer(P) {
      const key = P === DOOM ? 'doom' : 'base';
      if (st.cache.key === key) return st.cache.canvas;
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const c = cv.getContext('2d');

      // Ahşap kutu
      c.fillStyle = P.body; c.fillRect(BOX.x, BOX.y, BOX.w, BOX.h);
      c.fillStyle = P.top; c.fillRect(BOX.x, BOX.y, BOX.w, 1);
      c.fillStyle = P.edge;
      c.fillRect(BOX.x, BOX.y + BOX.h - 1, BOX.w, 1);
      c.fillRect(BOX.x, BOX.y, 1, BOX.h);
      c.fillRect(BOX.x + BOX.w - 1, BOX.y, 1, BOX.h);
      c.fillRect(BOX.x + 4, BOX.y + 5, BOX.w - 8, 1);
      c.fillStyle = P.brass; c.fillRect(13, 36, 3, 2); // kapak tokası

      // Huni: kutunun arkasından başlar, ağza doğru genişler (yarıçap ~1 -> ~5 px).
      const steps = 40;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = HORN_BASE.x + (HORN_MOUTH.x - HORN_BASE.x) * u;
        const y = HORN_BASE.y + (HORN_MOUTH.y - HORN_BASE.y) * u;
        const r = 1 + 4 * u;
        const x0 = Math.floor(x - r), x1 = Math.ceil(x + r), y0 = Math.floor(y - r), y1 = Math.ceil(y + r);
        for (let py = y0; py <= y1; py++) {
          for (let px = x0; px <= x1; px++) {
            const dx = px + 0.5 - x, dy = py + 0.5 - y;
            if (dx * dx + dy * dy > r * r) continue;
            // Alt-sol kenar koyu, üst-sağ parlak (metal hissi)
            c.fillStyle = dy + dx * 0.6 > 0 ? P.brassD : P.brass;
            c.fillRect(px, py, 1, 1);
          }
        }
      }
      // Ağız elipsi: pirinç çerçeve + iç gölge
      const mx = HORN_MOUTH.x, my = HORN_MOUTH.y;
      for (let py = my - 6; py <= my + 6; py++) {
        for (let px = mx - 4; px <= mx + 4; px++) {
          const e = ((px + 0.5 - mx) / 4) ** 2 + ((py + 0.5 - my) / 6) ** 2;
          if (e > 1) continue;
          c.fillStyle = e > 0.5 ? P.brassD : P.brass;
          if (e <= 0.3) c.fillStyle = P.hornIn; // iç gölge
          c.fillRect(px, py, 1, 1);
        }
      }
      st.cache = { key, canvas: cv };
      return cv;
    }

    st.draw = () => {
      const c = st.ctx;
      const P = paletteFor();
      st.lastTheme = document.documentElement.dataset.theme || '';
      c.clearRect(0, 0, W, H);
      c.drawImage(staticLayer(P), 0, 0);

      // Plak (sektörler kare kare parlar)
      const { cx, cy, r } = REC;
      const r2 = r * r;
      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
          const dx = x - cx, dy = y - cy;
          const d2 = dx * dx + dy * dy;
          if (d2 > r2) continue;
          let col;
          if (d2 <= 2) col = P.brass;
          else if (d2 <= 12) col = P.label;
          else if (d2 >= 66) col = '#0c0c12';
          else {
            const rr = Math.sqrt(d2);
            const a = Math.atan2(dy, dx) + st.rot;
            const q = Math.PI / 2;
            const sheen = ((a % q) + 2 * Math.PI) % q < 0.5;
            const groove = Math.floor(rr) % 2;
            col = sheen ? '#4a4a5c' : groove ? '#1d1d26' : '#15151d';
          }
          c.fillStyle = col;
          c.fillRect(x, y, 1, 1);
        }
      }

      // Pikap: 3x3 taban (kutunun üstünde), pivot, kol
      c.fillStyle = P.brassD; c.fillRect(PIVOT.x - 2, PIVOT.y + 1, 3, 3);
      c.fillStyle = P.brass; c.fillRect(PIVOT.x - 1, PIVOT.y - 1, 2, 2);
      const u = st.arm;
      const hx = Math.round(ARM_REST.x + (ARM_PLAY.x - ARM_REST.x) * u);
      const hy = Math.round(ARM_REST.y + (ARM_PLAY.y - ARM_REST.y) * u + (st.playing ? Math.sin(st.t * 2) * 0.4 : 0));
      const steps = Math.max(Math.abs(hx - PIVOT.x), Math.abs(hy - PIVOT.y));
      c.fillStyle = P.brass;
      for (let i = 0; i <= steps; i++) {
        const k = steps ? i / steps : 0;
        c.fillRect(Math.round(PIVOT.x + (hx - PIVOT.x) * k), Math.round(PIVOT.y + (hy - PIVOT.y) * k), 1, 1);
      }
      c.fillStyle = P.brassD; c.fillRect(hx - 1, hy - 1, 2, 2); // kafa

      // Notalar huni ağzından yükselir (çizim alanında kalır)
      for (const n of st.notes) {
        c.globalAlpha = Math.max(0, 1 - n.t / 1.4);
        c.fillStyle = P.note;
        const nx = Math.round(n.x), ny = Math.round(n.y);
        c.fillRect(nx + 1, ny, 1, 4);
        c.fillRect(nx, ny + 3, 2, 1);
      }
      c.globalAlpha = 1;
    };
    return st;
  }

  // Düzen: gramofon sahnesi bir Mascots Stage'idir; host bazlı dondurma Mascots üzerinden yapılır.
  function setHostPaused(hostEl, p) {
    if (g.Mascots && g.Mascots.setHostPaused) g.Mascots.setHostPaused(hostEl, p);
  }

  g.Gramophone = { create, setHostPaused };
})(window);
