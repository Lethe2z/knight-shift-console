'use strict';
// Vitrin HD prop çizimleri (A grubu): ilk 11 prop, 256x144 mantıksal piksel ızgarasında.
// Kayıt: DCPropsHD.defs[id] = { w, h, anim, draw(ctx, x, y, t) }.
// (x, y) = nesnenin ALT-ORTA noktası (ayak/taban); taban satırı y-1. Kutu dışına çizim yok.
// Zemine/rafa gölge çizilmez (oda ajanı ekler). Math.random YOK: tüm animasyon t'ye (saniye) bağlı.
// Yalnızca fillRect(px,py,1,1) ve fillStyle kullanılır; koordinatlar tamsayıdır.
(function (g) {
  // ---- Renk yardımcıları ----
  function hx(c) { return [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)); }
  function mixc(a, b, f) {
    const A = hx(a), B = hx(b);
    return '#' + A.map((v, k) => Math.round(v + (B[k] - v) * f).toString(16).padStart(2, '0')).join('');
  }
  function rgba(c, a) {
    const v = hx(c);
    return `rgba(${v[0]},${v[1]},${v[2]},${a})`;
  }
  // 3 ton + kontur: sol-üst ışık, sağ-alt gölge.
  function tones(base) {
    return { o: '#1a1410', d: mixc(base, '#000000', 0.38), b: base, l: mixc(base, '#ffffff', 0.32) };
  }
  const tfix = (t) => (Number.isFinite(t) ? t : 0);

  // ---- Kutu (çizim tuvali) ----
  // Kutu: x-floor(w/2)..x+ceil(w/2)-1, y-h..y-1. put() kutu dışını sessizce atar.
  function box(ctx, x, y, w, h) {
    const L = Math.round(x) - Math.floor(w / 2);
    const T = Math.round(y) - h;
    const put = (i, j, col) => {
      i = Math.round(i); j = Math.round(j);
      if (i < 0 || j < 0 || i >= w || j >= h) return;
      ctx.fillStyle = col;
      ctx.fillRect(L + i, T + j, 1, 1);
    };
    const b = { w, h, put };
    b.rect = (i0, j0, i1, j1, col) => {
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) put(i, j, col);
    };
    b.frame = (i0, j0, i1, j1, col) => {
      for (let i = i0; i <= i1; i++) { put(i, j0, col); put(i, j1, col); }
      for (let j = j0; j <= j1; j++) { put(i0, j, col); put(i1, j, col); }
    };
    // Bresenham çizgisi; th=2 ise yatay olarak bir piksel kalınlık.
    b.line = (i0, j0, i1, j1, col, th) => {
      const dx = Math.abs(i1 - i0), sx = i0 < i1 ? 1 : -1;
      const dy = -Math.abs(j1 - j0), sy = j0 < j1 ? 1 : -1;
      let err = dx + dy, i = i0, j = j0;
      for (let guard = 0; guard < 400; guard++) {
        put(i, j, col);
        if (th > 1) put(i + 1, j, col);
        if (i === i1 && j === j1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; i += sx; }
        if (e2 <= dx) { err += dx; j += sy; }
      }
    };
    b.disc = (cx, cy, r, col) => {
      for (let j = cy - r; j <= cy + r; j++) {
        for (let i = cx - r; i <= cx + r; i++) {
          if ((i - cx) * (i - cx) + (j - cy) * (j - cy) <= r * r) put(i, j, col);
        }
      }
    };
    return b;
  }

  // Küre/disk: kontur + 3 ton (sol-üst ışık). ok(i,j) false dönerse piksel atlanır.
  function sphere(b, cx, cy, r, base, ok) {
    const T = tones(base);
    for (let j = cy - r - 1; j <= cy + r + 1; j++) {
      for (let i = cx - r - 1; i <= cx + r + 1; i++) {
        if (ok && !ok(i, j)) continue;
        const dx = i - cx, dy = j - cy, d2 = dx * dx + dy * dy;
        if (d2 <= r * r) {
          const s = dx + dy;
          b.put(i, j, s < -r * 0.55 ? T.l : s > r * 0.6 ? T.d : T.b);
        } else if (d2 <= (r + 1) * (r + 1)) {
          b.put(i, j, T.o);
        }
      }
    }
  }

  // Yatay "şerit": sol kenar kontur, sol iki sütun parlak, sağ iki sütun gölge.
  function band(b, j, xl, xr, T) {
    for (let i = xl; i <= xr; i++) b.put(i, j, i <= xl + 1 ? T.l : i >= xr - 1 ? T.d : T.b);
    b.put(xl, j, T.o);
    b.put(xr, j, T.o);
  }

  // 3x5 piksel rakamlar (saat için).
  const DIG = {
    1: ['.#.', '##.', '.#.', '.#.', '###'],
    2: ['###', '..#', '###', '#..', '###'],
    3: ['###', '..#', '.##', '..#', '###'],
    6: ['###', '#..', '###', '#.#', '###'],
    9: ['###', '#.#', '###', '..#', '###'],
  };
  function digit(b, n, i0, j0, ink) {
    const g2 = DIG[n];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g2[r][c] === '#') b.put(i0 + c, j0 + r, ink);
  }

  // =====================================================================
  // kitap (28x20): üç kitap yığını; her kitapta gövde, altın şerit, sayfa kenarı.
  // =====================================================================
  function bookRow(b, i0, j0, bw, base) {
    const T = tones(base), bh = 6, i1 = i0 + bw - 1, j1 = j0 + bh - 1;
    b.rect(i0, j0, i1, j1, T.b);
    b.rect(i0 + 1, j0 + 1, i0 + 2, j1 - 1, T.l);   // sol parlak şerit
    b.rect(i1 - 2, j0 + 1, i1 - 1, j1 - 1, T.d);   // sağ gölge
    b.rect(i0 + 3, j0 + 2, i1 - 3, j0 + 2, '#e3bb55'); // altın şerit
    b.rect(i0 + 4, j0 + 3, i0 + 5, j0 + 3, '#e3bb55'); // başlık noktası
    b.rect(i0 + 3, j1 - 1, i1 - 3, j1 - 1, '#efe3c0'); // sayfa kenarı (krem)
    b.frame(i0, j0, i1, j1, T.o);
  }
  function drawKitap(ctx, x, y) {
    const b = box(ctx, x, y, 28, 20);
    bookRow(b, 0, 14, 28, '#b5382f'); // alt kitap (kırmızı)
    bookRow(b, 2, 8, 24, '#2f7a4a');  // orta (yeşil)
    bookRow(b, 4, 2, 22, '#2d5ea8');  // üst (mavi)
    b.put(20, 2, '#d8e6ff');          // yer işareti ucu
    b.put(21, 3, '#d8e6ff');
  }

  // =====================================================================
  // saksı (28x36): terakota saksı, toprak, üç yapraklı bitki ve küçük çiçek.
  // =====================================================================
  function drawSaksi(ctx, x, y) {
    const b = box(ctx, x, y, 28, 36);
    const P = tones('#c46a3e'), R = tones('#d88250');
    // toprak
    b.rect(3, 22, 24, 23, '#4a2e1a');
    b.rect(4, 22, 23, 22, '#6b4428');
    b.put(8, 22, '#8a5e3a'); b.put(17, 23, '#8a5e3a');
    // dudak (üst kenar) ve gövde (hafif daralan)
    for (let j = 24; j <= 27; j++) band(b, j, 1, 26, R);
    for (let j = 28; j <= 35; j++) {
      const hw = 13 - Math.round(((j - 28) * 3) / 7);
      band(b, j, 14 - hw, 13 + hw, P);
    }
    b.rect(9, 30, 9, 33, mixc('#c46a3e', '#ffffff', 0.5)); // seramik parlaklığı
    // gövde-alt kontur
    b.rect(10, 35, 18, 35, P.o);
    // gövde (sapları): bitki
    b.line(13, 22, 13, 4, '#3f7a32', 2);
    b.line(14, 20, 16, 9, '#3f7a32', 1);
    sphere(b, 7, 15, 4, '#5fb04e');
    sphere(b, 21, 12, 4, '#4c9f45');
    sphere(b, 9, 7, 3, '#5fb04e');
    sphere(b, 19, 4, 3, '#4c9f45');
    sphere(b, 14, 2, 2, '#f08ab4');
    b.put(14, 2, '#ffe6f0');
  }

  // =====================================================================
  // lamba (28x44): masa lambası; abajur, ampul ve aydınlatma konisi (yanıp söner).
  // =====================================================================
  function drawLamba(ctx, x, y, t) {
    const tt = tfix(t);
    const b = box(ctx, x, y, 28, 44);
    const M = tones('#8c98a3');
    const pulse = 0.5 + 0.5 * Math.sin(tt * 3);
    // ışık konisi (yarı saydam; ampulden aşağı genişler)
    const a = (0.10 + 0.06 * pulse).toFixed(2);
    for (let j = 18; j <= 37; j++) {
      const hw = 3 + Math.floor((j - 18) * 0.6);
      for (let i = 18 - hw; i <= 19 + hw; i++) b.put(i, j, `rgba(255,236,160,${a})`);
    }
    // taban (üç sıra, yuvarlak köşeli)
    b.rect(7, 40, 20, 40, M.l);
    b.rect(4, 41, 23, 42, M.b);
    b.rect(4, 42, 23, 42, M.d);
    b.frame(4, 41, 23, 42, M.o);
    // kol
    b.line(13, 39, 18, 18, M.d, 2);
    b.line(13, 39, 18, 18, M.b, 1);
    // abajur (üst geniş alt): sol kenar 14->6, sağ kenar 23->27, j 7..15
    const SH = tones('#2f8f8a');
    for (let j = 7; j <= 14; j++) {
      const f = (j - 7) / 8;
      const xl = Math.round(14 + (6 - 14) * f), xr = Math.round(23 + (27 - 23) * f);
      band(b, j, xl, xr, SH);
    }
    for (let i = 7; i <= 26; i++) b.put(i, 15, i <= 8 || i >= 25 ? SH.o : '#fff3c2');
    b.rect(12, 6, 17, 6, SH.o);
    // ampul (yanıp sönen parlaklık)
    const bulb = mixc('#ffe9a0', '#ffffff', 0.5 * pulse);
    sphere(b, 18, 17, 2, bulb);
    b.put(17, 16, '#ffffff');
  }

  // =====================================================================
  // saat (32x32): duvar saati; rakamlar, akrep/yelkovan ve saniye ibresi (t saniye).
  // =====================================================================
  function drawSaat(ctx, x, y, t) {
    const tt = tfix(t);
    const b = box(ctx, x, y, 32, 32);
    const cx = 16, cy = 16, ink = '#2a1d14';
    for (let j = 0; j < 32; j++) {
      for (let i = 0; i < 32; i++) {
        const dx = i - cx, dy = j - cy, d = Math.hypot(dx, dy);
        if (d > 15) continue;
        if (d > 14) b.put(i, j, '#1a1410');
        else if (d > 12.5) b.put(i, j, dx + dy < 0 ? '#c99a5a' : '#8a5c2c');
        else if (d > 10.5 && dx + dy > 7) b.put(i, j, '#e6dbbd');
        else b.put(i, j, '#f7f0dc');
      }
    }
    // rakamlar: 12 (üst), 3 (sağ), 6 (alt), 9 (sol)
    digit(b, 1, 13, 6, ink);
    digit(b, 2, 17, 6, ink);
    digit(b, 3, 24, 14, ink);
    digit(b, 6, 15, 22, ink);
    digit(b, 9, 7, 14, ink);
    // dakika işaretleri (radyus 12); rakam olmayan yerler
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      b.put(cx + Math.round(12 * Math.sin(a)), cy - Math.round(12 * Math.cos(a)), ink);
    }
    const hand = (deg, len, col, th) => {
      const a = (deg * Math.PI) / 180;
      b.line(cx, cy, cx + Math.round(len * Math.sin(a)), cy - Math.round(len * Math.cos(a)), col, th);
    };
    hand(305, 6, ink, 2);                 // akrep (10'u gösterir)
    hand(60, 9, ink, 2);                  // yelkovan (10 dk)
    const s = ((Math.floor(tt) % 60) + 60) % 60;
    hand(s * 6, 11, '#c8362b', 1);        // saniye ibresi
    b.disc(cx, cy, 1, '#c8362b');
    b.put(cx, cy, ink);
  }

  // =====================================================================
  // kupa (28x32): kırmızı kupa, krem bant, kahve yüzeyi, kulp ve durağan buhar.
  // =====================================================================
  function drawKupa(ctx, x, y) {
    const b = box(ctx, x, y, 28, 32);
    const T = tones('#d8553c');
    // gövde
    for (let j = 9; j <= 29; j++) band(b, j, 2, 19, T);
    b.rect(3, 30, 18, 30, '#6a2418');         // taban
    b.rect(3, 17, 18, 18, '#f4e6c8');         // krem bant
    b.rect(3, 17, 18, 17, '#e2d2ae');
    // dudak ve kahve yüzeyi
    b.rect(2, 7, 19, 7, T.o);
    b.rect(2, 8, 19, 8, '#ffb8a0');
    b.rect(3, 9, 18, 9, '#4a2a16');
    b.rect(5, 9, 7, 9, '#7a4a24');
    // kulp (sağ taraf halka)
    for (let j = 11; j <= 23; j++) {
      for (let i = 20; i <= 26; i++) {
        const dx = i - 19, dy = j - 17, d2 = dx * dx + dy * dy;
        if (d2 >= 12 && d2 <= 30) b.put(i, j, dy < 0 ? T.l : T.b);
        else if (d2 > 30 && d2 <= 42) b.put(i, j, T.o);
      }
    }
    // buhar (durağan kıvrımlar)
    const steam = '#cfd6dd';
    [6, 12, 16].forEach((si) => {
      for (let m = 0; m < 7; m++) b.put(si + (m % 4 < 2 ? 0 : 1), 6 - m, steam);
    });
  }

  // =====================================================================
  // gitar (24x48): elektro gitar; boyun, perdeler, teller, manyetikler, köprü ve düğmeler.
  // =====================================================================
  function drawGitar(ctx, x, y) {
    const b = box(ctx, x, y, 24, 48);
    const WOOD = '#5a3a22', STR = '#c9ced6', SILV = '#cfd4da';
    // başlık ve akort mandalları
    b.rect(8, 1, 15, 4, '#3a2414');
    b.frame(8, 1, 15, 4, '#1a1410');
    b.put(7, 2, SILV); b.put(7, 4, SILV); b.put(16, 2, SILV); b.put(16, 4, SILV);
    // boyun ve teller
    b.rect(10, 5, 13, 24, WOOD);
    b.rect(10, 5, 10, 24, '#1a1410');
    b.rect(13, 5, 13, 24, '#1a1410');
    b.rect(11, 5, 12, 24, STR);
    for (const j of [8, 12, 16, 20]) b.rect(10, j, 13, j, '#d9d2c0');
    // gövde: alt ve üst göbek
    sphere(b, 12, 37, 9, '#b3262e');
    sphere(b, 12, 27, 6, '#b3262e');
    // manyetikler (siyah, gümüş üst şerit)
    b.rect(8, 25, 15, 26, '#1c1c1c'); b.rect(8, 25, 15, 25, SILV);
    b.rect(8, 29, 15, 30, '#1c1c1c'); b.rect(8, 29, 15, 29, SILV);
    // köprü
    b.rect(8, 37, 15, 37, SILV);
    b.rect(8, 38, 15, 38, '#8c939b');
    // düğmeler
    sphere(b, 17, 33, 1, '#efe8d0');
    sphere(b, 17, 38, 1, '#efe8d0');
  }

  // =====================================================================
  // radyo (40x28): retro radyo; kadran ışığı ve iğne (t'ye bağlı), hoparlör ızgarası.
  // =====================================================================
  function drawRadyo(ctx, x, y, t) {
    const tt = tfix(t);
    const b = box(ctx, x, y, 40, 28);
    const W = tones('#a2662e');
    // kasa
    b.rect(1, 9, 38, 26, W.b);
    b.rect(1, 9, 38, 10, W.l);
    b.rect(1, 25, 38, 26, W.d);
    for (let i = 3; i <= 36; i += 8) b.put(i, 19, '#8f5524');  // ahşap damar
    b.frame(1, 9, 38, 26, W.o);
    // kulp ve anten
    b.rect(12, 3, 27, 3, '#3b2415');
    b.rect(12, 4, 12, 8, '#3b2415');
    b.rect(27, 4, 27, 8, '#3b2415');
    b.line(33, 9, 38, 2, '#2b2b2b', 1);
    sphere(b, 38, 1, 1, '#c9d2da');
    // hoparlör ızgarası
    b.rect(4, 12, 24, 23, '#d9bd7e');
    b.frame(4, 12, 24, 23, W.o);
    for (let j = 13; j <= 22; j++) {
      for (let i = 5; i <= 23; i++) if (i % 3 === 1 && j % 2 === 0) b.put(i, j, '#6b4a24');
    }
    // kadran penceresi (ışık yanıp söner, iğne kayar)
    const glow = mixc('#ffb347', '#ffe9b0', 0.5 + 0.5 * Math.sin(tt * 2));
    b.rect(27, 11, 36, 16, '#2b1d12');
    b.rect(28, 12, 35, 15, glow);
    for (let i = 28; i <= 35; i += 2) b.put(i, 15, '#6b4a24');
    const nx = 28 + Math.round((Math.sin(tt * 0.5) + 1) * 3.5);
    b.line(nx, 12, nx, 15, '#c8362b', 1);
    b.frame(27, 11, 36, 16, W.o);
    // düğmeler ve güç ışığı
    sphere(b, 29, 21, 2, '#3a3a3a');
    sphere(b, 35, 21, 2, '#3a3a3a');
    b.put(33, 24, Math.floor(tt) % 2 === 0 ? '#7dff7a' : '#2a5a2a');
    // ayaklar (zemine değen)
    b.rect(4, 27, 7, 27, '#2b1d12');
    b.rect(32, 27, 35, 27, '#2b1d12');
  }

  // =====================================================================
  // kar küresi (32x40): cam kubbe, köy silueti, kar taneleri (t'ye bağlı), taban.
  // =====================================================================
  function drawKar(ctx, x, y, t) {
    const tt = tfix(t);
    const b = box(ctx, x, y, 32, 40);
    const cx = 16, cy = 15, R = 14;
    for (let j = 0; j < 40; j++) {
      for (let i = 0; i < 32; i++) {
        const dx = i - cx, dy = j - cy, d2 = dx * dx + dy * dy;
        if (d2 > R * R) continue;
        if (d2 > (R - 1) * (R - 1)) { b.put(i, j, '#5b7f94'); continue; }
        if (dx <= -7 && dy <= -3 && dy >= -10 && d2 >= 64 && d2 <= 144) { b.put(i, j, '#f4fbff'); continue; }
        b.put(i, j, dy >= 12 ? '#dcecf5' : dy >= 10 ? '#ffffff' : '#bfe6f5');
      }
    }
    // köy silueti (kar zemininin üstünde)
    b.rect(9, 20, 13, 24, '#c96a4a');
    b.rect(8, 19, 14, 19, '#7a3a2a');
    b.put(11, 22, '#ffe07a');
    b.rect(16, 17, 20, 24, '#d9c3a1');
    b.rect(15, 16, 21, 16, '#6b5a4a');
    b.put(18, 20, '#ffe07a');
    b.rect(24, 21, 24, 24, '#5a3a22');
    sphere(b, 24, 19, 2, '#2f7a3f');
    // kar taneleri (deterministik; t'ye göre düşer)
    for (let k = 0; k < 14; k++) {
      const yy = 3 + ((k * 7 + Math.floor(tt * (2 + (k % 3)))) % 22);
      const xx = 5 + ((k * 13) % 22) + Math.round(Math.sin(tt * 1.5 + k));
      const dx = xx - cx, dy = yy - cy;
      if (dx * dx + dy * dy > (R - 2) * (R - 2)) continue;
      b.put(xx, yy, '#ffffff');
      if (k % 3 === 0) {
        b.put(xx - 1, yy, '#ffffff'); b.put(xx + 1, yy, '#ffffff');
        b.put(xx, yy - 1, '#ffffff'); b.put(xx, yy + 1, '#ffffff');
      }
    }
    // boyun ve taban (gövde, plaka)
    b.rect(12, 30, 19, 33, '#5a3a22');
    b.frame(12, 30, 19, 33, '#1a1410');
    b.rect(5, 34, 26, 38, '#7a4a2a');
    b.rect(5, 34, 26, 34, '#a8703f');
    b.rect(6, 36, 25, 37, '#5a3a22');
    b.frame(5, 34, 26, 38, '#1a1410');
  }

  // =====================================================================
  // ışık zinciri (64x16): tel + 10 ampul; ampuller sırayla yanıp söner (t'ye bağlı).
  // =====================================================================
  function drawIsik(ctx, x, y, t) {
    const tt = tfix(t);
    const b = box(ctx, x, y, 64, 16);
    const wire = (i) => 2 + Math.round(4 * Math.sin((Math.PI * i) / 63));
    for (let i = 0; i < 64; i++) b.put(i, wire(i), '#2a2a2a');
    b.rect(0, 1, 1, 3, '#4a4a4a');                 // fiş
    const COL = ['#ffd34d', '#ff6b6b', '#6bd1ff', '#8dff7a'];
    const step = Math.floor(tt * 2);
    for (let k = 0; k < 10; k++) {
      const i = 4 + 6 * k;
      const wj = wire(i), cj = wj + 2;
      const c = COL[k % 4];
      const on = (step + k) % 3 !== 0;
      if (on) {
        const halo = rgba(c, 0.22);
        for (let dj = -2; dj <= 2; dj++) {
          for (let di = -2; di <= 2; di++) {
            if (Math.abs(di) <= 1 && Math.abs(dj) <= 1) continue;
            b.put(i + di, cj + dj, halo);
          }
        }
      }
      b.rect(i - 1, cj - 1, i + 1, cj + 1, on ? mixc(c, '#000000', 0.1) : mixc(c, '#000000', 0.6));
      if (on) b.put(i, cj, mixc(c, '#ffffff', 0.6));
      b.put(i, cj - 2, '#3a3a3a');                 // duy
    }
  }

  // =====================================================================
  // kılıç ve kalkan (40x48): duvar panosu (ahşap), iki braket, kalkan ve kılıç askıda.
  // =====================================================================
  function drawKilic(ctx, x, y) {
    const b = box(ctx, x, y, 40, 48);
    const M = tones('#7a828a'), GOLD = '#d8a93a';
    // ahşap pano
    b.rect(1, 1, 38, 46, '#6b4a2b');
    for (let i = 8; i <= 38; i += 8) b.rect(i, 1, i, 46, '#3e2a18');
    b.frame(1, 1, 38, 46, '#2a1c10');
    b.put(4, 4, '#c9b38a'); b.put(35, 4, '#c9b38a');
    b.put(4, 43, '#c9b38a'); b.put(35, 43, '#c9b38a');
    // kalkan (kıvrımlı, altın kenarlı)
    for (let j = 14; j <= 38; j++) {
      const hw = j <= 24 ? 6 : Math.round(6 - ((j - 24) * 6) / 14);
      const xl = 11 - hw, xr = 10 + hw;
      const T = tones('#9a2a2a');
      for (let i = xl; i <= xr; i++) {
        const col = i === xl || i === xr ? GOLD : i <= xl + 2 ? T.l : i >= xr - 2 ? T.d : T.b;
        b.put(i, j, col);
      }
    }
    b.rect(10, 16, 11, 35, GOLD);                  // dikey ambleme
    b.rect(5, 21, 16, 22, GOLD);                   // yatay ambleme
    // kılıç (dikey, kılıç ucu üstte)
    b.put(27, 3, '#eef4f8');
    for (let j = 4; j <= 28; j++) {
      b.put(25, j, '#2a2f36'); b.put(29, j, '#2a2f36');
      b.put(26, j, '#eef4f8'); b.put(27, j, '#c9d3dc'); b.put(28, j, '#7d8995');
    }
    b.rect(21, 29, 33, 29, '#eac15a');
    b.rect(21, 30, 33, 30, '#a57a22');
    b.frame(21, 29, 33, 30, '#2a1c10');
    b.rect(26, 31, 28, 35, '#5a2e1a');
    for (const j of [32, 34]) b.rect(26, j, 28, j, '#8a5a3a');
    sphere(b, 27, 38, 2, GOLD);
    // braketler ve kanca
    b.rect(8, 11, 13, 11, M.b);
    b.rect(10, 12, 11, 13, M.d);
    b.rect(25, 1, 29, 1, M.b);
    b.put(27, 2, M.d);
  }

  // =====================================================================
  // lav lambası (28x44): cam gövde, iki sıvı tonu, yüzen mum topakları (t'ye bağlı), metal taban.
  // =====================================================================
  function lavHalf(j) {
    return 4 + Math.round(((j - 6) * 4) / 30); // j 6..36 arası yarı genişlik
  }
  function drawLav(ctx, x, y, t) {
    const tt = tfix(t);
    const b = box(ctx, x, y, 28, 44);
    const M = tones('#9aa6b0'), GLASS = '#2a1030';
    const pulse = 0.5 + 0.5 * Math.sin(tt * 1.5);
    // metal kapak ve alt kasa
    for (let j = 2; j <= 5; j++) band(b, j, 11, 16, M);
    for (let j = 37; j <= 39; j++) band(b, j, 8, 19, M);
    b.rect(7, 40, 20, 40, M.l);
    b.rect(4, 41, 23, 41, M.b);
    b.rect(4, 42, 23, 42, M.d);
    b.frame(4, 41, 23, 42, M.o);
    // sıvı gövdesi
    for (let j = 6; j <= 36; j++) {
      const hw = lavHalf(j), xl = 14 - hw, xr = 13 + hw;
      const frac = ((j - 6) / 30) * 0.6 + (j >= 28 ? 0.2 * pulse : 0);
      const base = mixc('#c83f8f', '#ffa24a', frac);
      for (let i = xl; i <= xr; i++) {
        b.put(i, j, i === xl || i === xr ? GLASS : i <= xl + 2 ? '#ff9ad8' : i >= xr - 2 ? '#8a2a72' : base);
      }
    }
    // mum topakları (yuvarlak, cam içinde kalır)
    const inGlass = (i, j) => {
      if (j < 7 || j > 35) return false;
      const hw = lavHalf(j);
      return i >= 14 - hw + 1 && i <= 13 + hw - 1;
    };
    for (let k = 0; k < 3; k++) {
      const bx = 14 + Math.round(2.5 * Math.sin(tt * 0.6 + k * 2.3));
      const by = 12 + k * 9 + Math.round(3 * Math.cos(tt * 0.5 + k * 1.7));
      sphere(b, bx, by, k === 1 ? 3 : 2, '#ffb36a', inGlass);
    }
  }

  // ---- Kayıt ----
  const defs = {
    kitap: { w: 28, h: 20, anim: false, draw: drawKitap },
    saksi: { w: 28, h: 36, anim: false, draw: drawSaksi },
    lamba: { w: 28, h: 44, anim: true, draw: drawLamba },
    saat: { w: 32, h: 32, anim: true, draw: drawSaat },
    kupa: { w: 28, h: 32, anim: false, draw: drawKupa },
    gitar: { w: 24, h: 48, anim: false, draw: drawGitar },
    radyo: { w: 40, h: 28, anim: true, draw: drawRadyo },
    'kar-kuresi': { w: 32, h: 40, anim: true, draw: drawKar },
    'isik-zinciri': { w: 64, h: 16, anim: true, draw: drawIsik },
    kilic: { w: 40, h: 48, anim: false, draw: drawKilic },
    'lav-lambasi': { w: 28, h: 44, anim: true, draw: drawLav },
  };

  const api = g.DCPropsHD || {};
  api.defs = api.defs || {};
  Object.keys(defs).forEach((id) => { api.defs[id] = defs[id]; });
  g.DCPropsHD = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
