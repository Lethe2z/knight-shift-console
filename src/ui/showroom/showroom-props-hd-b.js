'use strict';
// Vitrin HD prop'ları, B grubu (11 adet): yay, dunya, neon, blaster, disko-topu, teleskop,
// kristal, kum-saati, col-bayragi, isin-kilici, robot-yardimci.
// Kayıt: DCPropsHD.defs[id] = { w, h, anim, draw(ctx, x, y, t) }.
// (x, y) = nesnenin alt-orta noktası (tamsayı, mantıksal piksel). Kutu: x-w/2 .. x+w/2-1, y-h .. y-1; taban satırı y-1.
// Kural: yalnızca ctx.fillStyle ve ctx.fillRect (1x1 ya da küçük dikdörtgen). Kutu dışına çizim kırpılır.
// Deterministik: rastgele sayı YOK; hareket yalnızca t (saniye) ile. Zemin/raf gölgesi burada çizilmez (oda ajanı yapar).
// Işık: sol üst; 3 ton (açık / orta / koyu) + 1px koyu kontur.
// Node'da module.exports, tarayıcıda window.DCPropsHD. Boyutlar showroom-data.js ile aynıdır.
(function (g) {
  'use strict';

  const api = g.DCPropsHD || (g.DCPropsHD = {});
  api.defs = api.defs || {};

  // Kutu yardımcısı: yerel koordinatlar (0,0) = kutunun sol-üst köşesi. Kırpma garantili.
  function makeBox(ctx, x, y, w, h) {
    const bx = Math.round(x) - (w >> 1);
    const by = Math.round(y) - h;
    function rect(col, lx, ly, lw, lh) {
      let x0 = lx, y0 = ly, x1 = lx + lw, y1 = ly + lh;
      if (x0 < 0) x0 = 0;
      if (y0 < 0) y0 = 0;
      if (x1 > w) x1 = w;
      if (y1 > h) y1 = h;
      if (x1 <= x0 || y1 <= y0) return;
      ctx.fillStyle = col;
      ctx.fillRect(bx + x0, by + y0, x1 - x0, y1 - y0);
    }
    function outline(col, lx, ly, lw, lh) {
      rect(col, lx, ly, lw, 1);
      rect(col, lx, ly + lh - 1, lw, 1);
      rect(col, lx, ly, 1, lh);
      rect(col, lx + lw - 1, ly, 1, lh);
    }
    return { w, h, rect, outline };
  }

  // Üç tonlu dikdörtgen: c = { l: açık, m: orta, d: koyu }. Sol kenar açık, sağ ve alt koyu.
  function shaded(b, lx, ly, lw, lh, c) {
    b.rect(c.m, lx, ly, lw, lh);
    b.rect(c.l, lx, ly, 1, lh);
    b.rect(c.d, lx + lw - 1, ly, 1, lh);
    b.rect(c.d, lx, ly + lh - 1, lw, 1);
  }

  // Tamsayı adımlarla çizgi (1px).
  function line(b, col, x0, y0, x1, y1) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) {
      const px = n === 0 ? x0 : Math.round(x0 + (x1 - x0) * i / n);
      const py = n === 0 ? y0 : Math.round(y0 + (y1 - y0) * i / n);
      b.rect(col, px, py, 1, 1);
    }
  }

  // Dolu daire. fn(dx, dy) renk döndürürse o piksel çizilir (merkeze göre).
  function disc(b, cx, cy, r, fn) {
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.round(Math.sqrt(r * r - dy * dy));
      for (let dx = -half; dx <= half; dx++) {
        const c = fn(dx, dy);
        if (c) b.rect(c, cx + dx, cy + dy, 1, 1);
      }
    }
  }

  const defs = {};

  // ---- Yay ve ok (duvarda askılı, 36x48) ----
  defs['yay'] = {
    w: 36, h: 48, anim: false,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 36, 48);
      // askı: duvar kancası şeridi
      b.rect('#5a3a1a', 16, 0, 4, 2);
      b.rect('#8a6a3a', 17, 0, 2, 1);
      // yay gövdesi: sol tarafa kavisli, 4 piksel kalınlık
      for (let ly = 4; ly <= 43; ly++) {
        const k = (ly - 23.5) / 20;
        const xr = 22 - Math.round(8 * (1 - k * k));
        b.rect('#3a2010', xr - 2, ly, 1, 1);
        b.rect('#d89a55', xr - 1, ly, 1, 1);
        b.rect('#b8733a', xr, ly, 1, 1);
        b.rect('#8a5528', xr + 1, ly, 1, 1);
      }
      // kiriş
      line(b, '#e9e2c8', 24, 4, 24, 43);
      // ok: kirişin üstünde yatay, ucunda ok başı, arkada tüy
      b.rect('#d9c9a0', 9, 23, 24, 1);
      b.rect('#8a7a5a', 9, 24, 24, 1);
      b.rect('#9aa0a8', 6, 23, 3, 3);
      b.rect('#e6eaf0', 5, 24, 1, 1);
      b.rect('#c0392b', 30, 21, 2, 2);
      b.rect('#c0392b', 30, 26, 2, 2);
      b.rect('#c0392b', 32, 23, 2, 3);
    },
  };

  // ---- Dünya küresi (standlı, 32x36) ----
  defs['dunya'] = {
    w: 32, h: 36, anim: true,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 32, 36);
      const CX = 16, CY = 16, R = 12;
      // taban ve eksen
      shaded(b, 7, 33, 18, 3, { l: '#8a5a2a', m: '#6a4220', d: '#3a2210' });
      b.rect('#b8902a', 15, 28, 2, 5);
      // dış kontur
      disc(b, CX, CY, R + 1, () => '#0b1622');
      // dönen küre: kıtalar t ile kayar (deterministik)
      const rot = Math.floor(t * 2) % 24;
      const glint = Math.floor(t * 2) % 4 === 0 ? '#ffffff' : '#cfe9ff';
      disc(b, CX, CY, R, (dx, dy) => {
        if (dx >= -6 && dx <= -5 && dy >= -7 && dy <= -6) return glint;
        const u = (dx + R + rot) % 24;
        const land =
          (u >= 3 && u <= 8 && dy >= -8 && dy <= -3) ||
          (u >= 14 && u <= 19 && dy >= -1 && dy <= 5) ||
          (u >= 10 && u <= 12 && dy >= 7 && dy <= 9);
        const s = -dx - dy;
        if (land) return s > 8 ? '#b5e89a' : s < -8 ? '#2e7d32' : '#4caf50';
        return s > 10 ? '#7ec8ff' : s < -10 ? '#173d6e' : '#3a7bd5';
      });
    },
  };

  // ---- Neon tabela (duvarda, yatay 48x20) ----
  defs['neon'] = {
    w: 48, h: 20, anim: true,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 48, 20);
      const on = Math.floor(t * 2) % 2 === 0;
      // pano ve kontur
      b.rect('#1e1e30', 0, 0, 48, 20);
      b.outline('#0d0d18', 0, 0, 48, 20);
      // pembe neon çerçeve: yanıp sönme
      const tube = on ? '#ff4fb0' : '#9a2f6c';
      b.rect(tube, 3, 2, 42, 1);
      b.rect(tube, 3, 17, 42, 1);
      b.rect(tube, 2, 3, 1, 14);
      b.rect(tube, 45, 3, 1, 14);
      if (on) {
        b.rect('#ffd6ef', 4, 2, 40, 1);
        b.rect('#ffd6ef', 4, 17, 40, 1);
      }
      // hilal ay (sol)
      disc(b, 12, 10, 4, () => '#ffd166');
      disc(b, 14, 8, 3, () => '#1e1e30');
      // yıldızlar (titreşir)
      const tw = on ? '#fff6c8' : '#8a8260';
      b.rect(tw, 22, 4, 1, 1);
      b.rect(tw, 36, 4, 1, 1);
      b.rect(tw, 40, 13, 1, 1);
      b.rect(tw, 27, 14, 1, 1);
      // camgöbeği dalga yazı
      for (let xx = 20; xx <= 42; xx++) {
        const yy = 10 + Math.round(Math.sin((xx - 20) / 3) * 2);
        b.rect(on ? '#4fb8c8' : '#2a6f7c', xx, yy - 1, 1, 1);
        b.rect(on ? '#5ff0ff' : '#2a8fa0', xx, yy, 1, 1);
        b.rect(on ? '#d8fdff' : '#4fb8c8', xx, yy + 1, 1, 1);
      }
    },
  };

  // ---- Lazer tabanca (raf üstünde stand, 32x20) ----
  defs['blaster'] = {
    w: 32, h: 20, anim: true,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 32, 20);
      // stand: plaka ve direk
      b.rect('#6b7282', 7, 17, 18, 1);
      b.rect('#4a4f5c', 7, 18, 18, 1);
      b.rect('#2c3038', 7, 19, 18, 1);
      b.rect('#3a3f4b', 15, 8, 2, 9);
      // gövde (sağa bakar): üç tonlu
      b.rect('#5b6372', 6, 4, 20, 4);
      b.rect('#9aa3b4', 6, 4, 20, 1);
      b.rect('#2e333d', 6, 7, 20, 1);
      b.rect('#2e333d', 8, 2, 3, 2);
      b.rect('#2e333d', 26, 5, 4, 2);
      // arka dayanak, yan havalandırma çizgileri, namlu altı ray
      b.rect('#4a4f5c', 3, 4, 3, 4);
      b.rect('#9aa3b4', 3, 4, 1, 4);
      for (let vx = 17; vx <= 23; vx += 2) b.rect('#2e333d', vx, 5, 1, 2);
      b.rect('#3a3f4b', 26, 7, 4, 1);
      // namlu ucu: parlayan emitör
      b.rect(Math.floor(t * 4) % 2 === 0 ? '#ff7a7a' : '#ffd0d0', 29, 5, 2, 2);
      // enerji hücresi penceresi: yanıp söner
      b.rect(Math.floor(t * 2) % 2 === 0 ? '#2ad4ff' : '#9ff0ff', 13, 5, 4, 2);
      // tutamak ve tetik
      b.rect('#3a3f4b', 9, 8, 4, 6);
      b.rect('#5b6372', 9, 8, 1, 6);
      b.rect('#2e333d', 12, 8, 3, 1);
      b.rect('#c9ced8', 13, 9, 1, 2);
    },
  };

  // ---- Disko topu (askılı, 32x40) ----
  defs['disko-topu'] = {
    w: 32, h: 40, anim: true,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 32, 40);
      const CX = 16, CY = 16, R = 12;
      // askı kablosu
      b.rect('#8a8f9c', 15, 0, 2, 4);
      // ışın huzmeleri (topun altında, sırayla yanıp söner)
      const ph = Math.floor(t * 3);
      const beam = ['#ff6ad5', '#6ad5ff', '#ffe66a'];
      for (let k = -3; k <= 3; k++) {
        if (((k + ph) % 3 + 3) % 3 === 0) continue;
        line(b, beam[(k + 3) % 3], CX + k * 2, CY + R, CX + k * 5, 39);
      }
      // top: dış kontur, sonra aynalı kareler (4px kare, satranç deseni)
      disc(b, CX, CY, R + 1, () => '#1a1f2c');
      const spark = Math.floor(t * 4) % 6 === 0;
      disc(b, CX, CY, R, (dx, dy) => {
        if (spark && dx === 4 && dy === -3) return '#ffffff';
        if (dx >= -7 && dx <= -5 && dy >= -8 && dy <= -6) return '#ffffff';
        const flip = (Math.floor((dx + R) / 4) + Math.floor((dy + R) / 4)) % 2 === 0;
        const s = -dx - dy;
        if (s > 10) return flip ? '#f4f7ff' : '#d6deee';
        if (s > 0) return flip ? '#b8c2d6' : '#9aa5bb';
        if (s > -10) return flip ? '#6a7590' : '#5a6480';
        return flip ? '#3a4156' : '#2c3346';
      });
    },
  };

  // ---- Teleskop (üç ayaklı tripod, zeminde, 32x48) ----
  defs['teleskop'] = {
    w: 32, h: 48, anim: false,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 32, 48);
      const L = '#4a4f5c', LD = '#2c3038';
      // üç ayak: 2 piksel kalın, sol-üst ışık
      const leg = (x0, y0, x1, y1) => {
        line(b, LD, x0 + 1, y0, x1 + 1, y1);
        line(b, L, x0, y0, x1, y1);
      };
      leg(16, 25, 4, 46);
      leg(16, 25, 28, 46);
      leg(16, 25, 16, 46);
      b.rect(LD, 2, 46, 5, 2);
      b.rect(LD, 25, 46, 5, 2);
      b.rect(LD, 14, 46, 5, 2);
      // başlık (mount)
      b.rect(LD, 13, 22, 6, 4);
      b.rect('#6a7080', 14, 22, 4, 1);
      b.rect('#c9a227', 16, 25, 2, 1);
      // tüp: eğik, 6px kalınlık, üç tonlu
      for (let i = 0; i <= 20; i++) {
        const cx = 6 + i;
        const cy = Math.round(21 - 0.6 * i);
        b.rect('#dfe6f0', cx, cy - 3, 1, 1);
        b.rect('#a9b4c6', cx, cy - 2, 1, 4);
        b.rect('#5a6578', cx, cy + 2, 1, 1);
      }
      // tüp halkaları
      for (const i of [6, 13, 19]) {
        const cx = 6 + i;
        const cy = Math.round(21 - 0.6 * i);
        b.rect(LD, cx, cy - 3, 1, 6);
      }
      // göz merceği (arka) ve objektif (ön)
      b.rect(LD, 3, 19, 3, 5);
      b.rect('#6a7080', 3, 19, 1, 5);
      disc(b, 28, 8, 3, (dx, dy) => {
        if (dx === -1 && dy === -1) return '#e6f6ff';
        return dx * dx + dy * dy <= 2 ? '#5fb0e0' : LD;
      });
    },
  };

  // ---- Kristal kümesi (raf, 28x36) ----
  defs['kristal'] = {
    w: 28, h: 36, anim: true,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 28, 36);
      const CY = { l: '#e6fbff', m: '#6fd3f0', d: '#2f8fb8' };
      const PU = { l: '#f2e3ff', m: '#b07ae8', d: '#6a3aa6' };
      // kaya taban
      b.rect('#5a4a3a', 4, 33, 20, 3);
      b.rect('#7a6a58', 4, 33, 20, 1);
      b.rect('#3a2e24', 4, 35, 20, 1);
      // kristal parçaları: sol açık, orta, sağ koyu kenar
      const shards = [
        { cx: 8, base: 33, len: 16, hw: 2, tilt: -1, p: CY },
        { cx: 11, base: 33, len: 10, hw: 2, tilt: -1, p: PU },
        { cx: 14, base: 33, len: 27, hw: 3, tilt: 0, p: PU },
        { cx: 20, base: 33, len: 19, hw: 3, tilt: 1, p: CY },
      ];
      for (const s of shards) {
        for (let i = 0; i < s.len; i++) {
          const yy = s.base - i;
          const cxr = s.cx + Math.round(s.tilt * 2 * i / s.len);
          const half = Math.max(0, Math.round(s.hw * (1 - i / s.len)));
          if (half === 0) {
            b.rect(s.p.l, cxr, yy, 1, 1);
            continue;
          }
          b.rect(s.p.l, cxr - half, yy, half, 1);
          b.rect(s.p.m, cxr, yy, half - 1, 1);
          b.rect(s.p.d, cxr + half - 1, yy, 1, 1);
        }
      }
      // parıltı: en uzun parçanın ucunda artı işareti, yanıp söner
      const sp = Math.floor(t * 3) % 8;
      if (sp === 0) {
        b.rect('#ffffff', 14, 6, 1, 3);
        b.rect('#ffffff', 13, 7, 3, 1);
      } else if (sp === 1) {
        b.rect('#bff0ff', 14, 7, 1, 1);
      }
      if (sp === 4) b.rect('#ffffff', 22, 15, 1, 1);
    },
  };

  // ---- Kum saati (raf, ahşap çerçeve, 28x40) ----
  defs['kum-saati'] = {
    w: 28, h: 40, anim: true,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 28, 40);
      const cx = 14;
      const SAND = '#e8c26a', SAND_L = '#f7e0a0', GLASS = '#e4f6ff', EDGE = '#8fb8d0';
      // ahşap üst ve alt plaka, direkler
      b.rect('#b07a40', 3, 0, 22, 1);
      b.rect('#8a5a2a', 3, 1, 22, 1);
      b.rect('#5a3a1a', 3, 2, 22, 1);
      b.rect('#5a3a1a', 3, 37, 22, 1);
      b.rect('#8a5a2a', 3, 38, 22, 1);
      b.rect('#b07a40', 3, 39, 22, 1);
      b.rect('#7a4c22', 3, 3, 2, 34);
      b.rect('#9a6a36', 3, 3, 1, 34);
      b.rect('#7a4c22', 23, 3, 2, 34);
      b.rect('#4a2a10', 24, 3, 1, 34);
      // iki cam ampul: üst ampul daralarak boyun (r=18), alt ampul genişleyerek
      const hwTop = (r) => Math.round(8 * (17 - r) / 14);
      const hwBot = (r) => Math.round(8 * (r - 19) / 17);
      for (let r = 3; r <= 36; r++) {
        const hw = r === 18 ? 0 : (r <= 17 ? hwTop(r) : hwBot(r));
        b.rect(EDGE, cx - hw - 1, r, 1, 1);
        b.rect(EDGE, cx + hw + 1, r, 1, 1);
        b.rect(GLASS, cx - hw, r, 2 * hw + 1, 1);
      }
      // üst kumu: kenarlarda azalan yığın, yüzeyde parlak nokta
      for (let r = 11; r <= 16; r++) {
        const hs = hwTop(r) - 1;
        if (hs < 0) continue;
        b.rect(SAND, cx - hs, r, 2 * hs + 1, 1);
        b.rect(SAND_L, cx - hs + ((Math.floor(t * 3) + r) % (2 * hs + 1)), r, 1, 1);
      }
      // alt kum yığını
      for (let r = 30; r <= 35; r++) {
        const hs = hwBot(r) - 1;
        if (hs < 0) continue;
        b.rect(SAND, cx - hs, r, 2 * hs + 1, 1);
        b.rect(SAND_L, cx - hs + ((Math.floor(t * 3) + r) % (2 * hs + 1)), r, 1, 1);
      }
      // akan kum: boyundan aşağı damlalar (t ile kayar)
      const drip = Math.floor(t * 6);
      for (let r = 18; r <= 29; r++) {
        b.rect((r + drip) % 3 === 0 ? '#fff0b0' : SAND, cx, r, 1, 1);
      }
      // cam parlaması
      b.rect('#ffffff', cx - 6, 5, 1, 2);
      b.rect('#ffffff', cx - 1, 24, 1, 2);
    },
  };

  // ---- Çöl bayrağı (duvarda direk, 36x48) ----
  defs['col-bayragi'] = {
    w: 36, h: 48, anim: true,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 36, 48);
      const POLE = '#8a5a2a', POLE_L = '#b07a40', POLE_D = '#4a2a10';
      // direk ve uç topu
      b.rect('#e0b050', 0, 0, 4, 3);
      b.outline('#7a5a20', 0, 0, 4, 3);
      b.rect(POLE, 1, 3, 2, 44);
      b.rect(POLE_L, 1, 3, 1, 44);
      b.rect(POLE_D, 2, 3, 1, 44);
      b.rect(POLE_D, 0, 46, 4, 2);
      // dalgalanan bayrak: üst kenar sinüsle kayar
      const S0 = '#e9c46a', S1 = '#c9a050';
      const R0 = '#c8553d', R1 = '#a9432f';
      const T0 = '#2a9d8f', T1 = '#1f7468';
      const SUN = '#f4a261';
      const ph = t * 6;
      for (let c = 0; c < 30; c++) {
        const wob = Math.round(Math.sin((c - ph) / 4) * 1.6);
        const top = 8 + wob;
        const side = c >= 22;
        for (let r = 0; r < 32; r++) {
          let col;
          if (r < 10) col = side ? S1 : S0;
          else if (r < 22) col = side ? R1 : R0;
          else col = side ? T1 : T0;
          if (r >= 10 && r < 22) {
            const dx = c - 15;
            const dy = r - 16;
            if (dx * dx + dy * dy <= 16) col = SUN;
          }
          if (r >= 22 && (c + r + wob) % 7 === 0) col = side ? '#4fa89a' : '#5ec0b2';
          b.rect(col, 3 + c, top + r, 1, 1);
        }
        if (c % 10 === 5) b.rect('#8a5a2a', 3 + c, top + 32, 1, 2);
      }
    },
  };

  // ---- Işın kılıcı (stand içinde, 12x44) ----
  defs['isin-kilici'] = {
    w: 12, h: 44, anim: true,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 12, 44);
      const pulse = Math.floor(t * 2) % 2 === 0;
      const GL = pulse ? '#5ff0ff' : '#3ad0ef';
      const HALO = '#1f7fa8', HALO2 = '#0f4f6a', CORE = '#f4ffff';
      // ışık halesi (dış, orta), çekirdek, uç
      b.rect(HALO2, 3, 2, 1, 28);
      b.rect(HALO2, 8, 2, 1, 28);
      b.rect(HALO, 4, 2, 1, 28);
      b.rect(HALO, 7, 2, 1, 28);
      b.rect(GL, 4, 3, 1, 26);
      b.rect(GL, 7, 3, 1, 26);
      b.rect(CORE, 5, 2, 2, 28);
      b.rect(CORE, 5, 1, 2, 1);
      // çekirdek üzerinde hareketli parıltı
      b.rect('#ffffff', 4, 3 + (Math.floor(t * 5) % 24), 1, 1);
      // koruma (siper)
      b.rect('#c0c8d8', 1, 30, 10, 2);
      b.rect('#6a7282', 1, 31, 10, 1);
      // kabza ve kabza halkaları
      b.rect('#3a2a1e', 4, 32, 4, 6);
      b.rect('#6a4a30', 4, 33, 4, 1);
      b.rect('#6a4a30', 4, 35, 4, 1);
      b.rect('#6a4a30', 4, 37, 4, 1);
      b.rect('#c0c8d8', 4, 38, 4, 1);
      b.rect('#8a92a2', 4, 39, 4, 1);
      // stand: iki kol ve taban
      b.rect('#2e333d', 1, 32, 1, 11);
      b.rect('#2e333d', 10, 32, 1, 11);
      b.rect('#4a4f5c', 0, 42, 12, 2);
      b.rect('#6b7282', 0, 42, 12, 1);
    },
  };

  // ---- Robot yardımcı (zeminde, sevimli, 32x40) ----
  defs['robot-yardimci'] = {
    w: 32, h: 40, anim: true,
    draw(ctx, x, y, t) {
      const b = makeBox(ctx, x, y, 32, 40);
      const pulse = Math.floor(t * 2) % 2 === 0;
      const blink = Math.floor(t * 0.7) % 8 === 7;
      const M = { l: '#dfe6f0', m: '#b4bfd0', d: '#7d8799' };
      const BODY = { l: '#c4cede', m: '#9aa6b8', d: '#5a6578' };
      const FOOT = { l: '#5a6578', m: '#3a4156', d: '#2c3038' };
      // anten: ucunda yanıp sönen ışık
      b.rect('#7d8799', 15, 3, 2, 4);
      b.rect(pulse ? '#ff5a5a' : '#ffb3b3', 14, 0, 4, 3);
      b.outline('#5a2020', 14, 0, 4, 3);
      // kulaklar ve kafa
      b.rect(M.d, 6, 9, 2, 5);
      b.rect(M.d, 24, 9, 2, 5);
      shaded(b, 8, 4, 16, 14, M);
      b.outline('#2c3038', 8, 4, 16, 14);
      // ekran yüzü ve gözler (kırpar)
      b.rect('#1d2a3a', 10, 7, 12, 8);
      if (blink) {
        b.rect('#2aa8c0', 11, 10, 3, 1);
        b.rect('#2aa8c0', 18, 10, 3, 1);
      } else {
        b.rect('#5ff0ff', 11, 9, 3, 2);
        b.rect('#5ff0ff', 18, 9, 3, 2);
        b.rect('#e6ffff', 11, 9, 1, 1);
        b.rect('#e6ffff', 18, 9, 1, 1);
      }
      // gülümseme
      b.rect(pulse ? '#5ff0ff' : '#2aa8c0', 13, 12, 6, 1);
      // boyun
      b.rect('#2c3038', 13, 18, 6, 2);
      // gövde ve göğüs paneli (ışıklı)
      shaded(b, 9, 20, 14, 12, BODY);
      b.outline('#2c3038', 9, 20, 14, 12);
      b.rect('#1d2a3a', 12, 23, 8, 5);
      b.rect(pulse ? '#2fd0a0' : '#1a7a60', 13, 24, 2, 2);
      b.rect(pulse ? '#ffd166' : '#a07a30', 17, 24, 2, 2);
      b.rect('#5ff0ff', 13, 27, 6, 1);
      // kollar ve eller
      shaded(b, 4, 20, 4, 9, M);
      b.outline('#2c3038', 4, 20, 4, 9);
      shaded(b, 24, 20, 4, 9, M);
      b.outline('#2c3038', 24, 20, 4, 9);
      shaded(b, 4, 29, 4, 3, M);
      shaded(b, 24, 29, 4, 3, M);
      // bacaklar ve ayaklar
      shaded(b, 11, 32, 4, 5, BODY);
      shaded(b, 17, 32, 4, 5, BODY);
      shaded(b, 8, 37, 7, 3, FOOT);
      shaded(b, 17, 37, 7, 3, FOOT);
    },
  };

  for (const id of Object.keys(defs)) api.defs[id] = defs[id];

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : {});
