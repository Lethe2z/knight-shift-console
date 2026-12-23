'use strict';
// Vitrin pencere dış manzarası. SAF modül: yalnız put(x,y,renk) ve run(x,y,w,h,renk) çağırır; çizimi çağıran yapar.
// Manzara YALNIZ camın içinde (cam şekli: dikdörtgen ya da kemer) çizilir. Çerçeve ve haç çubukları çağıran tarafından
// bu çizimin ÜSTÜNE çizilir; hiçbir piksel cam dışına taşmaz.
// Manzara türleri: gece (koyu gökyüzü, yıldız kırpışma, hilal ay, kayan yıldız, geçen bulut, şehir siluetinde
// yanıp sönen pencereler), yagmur (koyu gök, tepe siluetı, damlalar), kar (alacakaranlık, çam, kar taneleri),
// kus (gündüz gökyüzü, bulut, geçen kuşlar), gunbatimi (turuncu gökyüzü, güneş, tepe siluetı, kuşlar).
// Rastgelelik YOK: hash() ile (aynı t -> aynı kare). Yalnız tek piksel ve yatay koşu (run); gradyan yok.
// Node'da module.exports, tarayıcıda window.DCPencere.
(function (g) {
  'use strict';

  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const fin = (t) => (Number.isFinite(t) ? t : 0);
  const mod = (a, m) => ((a % m) + m) % m;
  // Deterministik sahte-rastgele [0,1): tamsayı girdilerden hash (üreteç değil).
  function hash(a, b, c) {
    let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x165667b1, 0x27d4eb2f);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  // Cam şekilleri (oda koordinatları, sahne 256x144). rect: x..x+w-1, y..y+h-1. arch: y0..y1 arasında
  // merkez (cx,cy), yarıçap r; üst yarı yuvarlak (sqrt), alt yarı düz r genişlik (room çizimiyle aynı).
  const SPEC = Object.freeze({
    varsayilan: Object.freeze({ glass: Object.freeze({ type: 'rect', x: 152, y: 8, w: 46, h: 36 }) }),
    ultima: Object.freeze({ glass: Object.freeze({ type: 'arch', cx: 175, cy: 32, r: 21, y0: 11, y1: 46 }) }),
    ortacag: Object.freeze({ glass: Object.freeze({ type: 'rect', x: 166, y: 10, w: 21, h: 30 }) }),
    saray: Object.freeze({ glass: Object.freeze({ type: 'rect', x: 174, y: 12, w: 21, h: 27 }) }),
  });
  const KEYS = Object.freeze(Object.keys(SPEC));

  // Tema -> manzara türü (yalnız varsayılan oda; bilinmeyen tema: gece).
  const KIND_BY_THEME = Object.freeze({
    gece: 'gece', kizil: 'gece', semavi: 'gece', ay: 'gece', cthulhu: 'gece', col: 'gece', galaksi: 'gece',
    kozmik: 'gece', borealis: 'gece', murekkep: 'gece', uzay: 'gece', terminal: 'gece', despot: 'gece',
    doom: 'yagmur', cyberpunk: 'yagmur', steampunk: 'yagmur',
    yilbasi: 'kar', buz: 'kar',
    orman: 'kus', vaha: 'kus', sakura: 'kus', mercan: 'kus', wukong: 'kus',
    ghetto: 'alacakaranlik', miami: 'denizgunbatimi', ortadunya: 'dagkule',
    gunbatimi: 'gunbatimi', ultima: 'gunbatimi',
  });
  // Tema güdümlü pencereler (varsayılan, ortaçağ, saray): tür tema eşlemesinden gelir; tema yoksa gece.
  // Ultima odası kendi gün batımı manzarasını kullanır (tema değerinden bağımsız).
  const KIND_BY_ROOM = Object.freeze({ ultima: 'gunbatimi' });
  // Işık huzmesi rengi manzarayla uyumlu: gece ay ışığı (soğuk mavi-mor), gün batımı ve gündüz sıcak,
  // yağmur ve kar çok soluk soğuk (yoğunluk yarısı). BEAM_DIR: güneş/ışık kaynağının cam içindeki tarafı;
  // gün batımında güneş sağda olduğundan leke sola kayar, diğerlerinde ışık sol üstten gelir (sağa kayar).
  const BEAM_BY_KIND = Object.freeze({ gece: '#9fa8ff', yagmur: '#a8c0e0', kar: '#a8c0e0', kus: '#ffe6a8', gunbatimi: '#ffc07a', alacakaranlik: '#ffb070', denizgunbatimi: '#ffc07a', dagkule: '#ffe6a8' });
  const BEAM_K_BY_KIND = Object.freeze({ gece: 1, yagmur: 0.5, kar: 0.5, kus: 1, gunbatimi: 1, alacakaranlik: 0.8, denizgunbatimi: 1, dagkule: 1 });
  // Güneş/ışık tarafı: gün batımında güneş sağda (-1); miami'de sol (+1).
const BEAM_DIR_BY_KIND = Object.freeze({ gece: 1, yagmur: 1, kar: 1, kus: 1, gunbatimi: -1, alacakaranlik: 1, denizgunbatimi: 1, dagkule: 1 });

  function kindFor(key, theme) {
    if (hasOwn(KIND_BY_ROOM, key)) return KIND_BY_ROOM[key];
    if (key === 'varsayilan' || key === 'ortacag' || key === 'saray') {
      return typeof theme === 'string' && hasOwn(KIND_BY_THEME, theme) ? KIND_BY_THEME[theme] : 'gece';
    }
    return 'gece';
  }
  function beamColor(key, theme) {
    const k = kindFor(key, theme);
    return hasOwn(BEAM_BY_KIND, k) ? BEAM_BY_KIND[k] : '#ffe6a8';
  }
  // Huzme stili: { color, k (yoğunluk çarpanı), dir (+1 sağa, -1 sola kayma) }. Oda ya da tema manzarasına göre.
  function beamStyle(key, theme) {
    const k = kindFor(key, theme);
    return {
      color: beamColor(key, theme),
      k: hasOwn(BEAM_K_BY_KIND, k) ? BEAM_K_BY_KIND[k] : 1,
      dir: hasOwn(BEAM_DIR_BY_KIND, k) ? BEAM_DIR_BY_KIND[k] : 1,
    };
  }
  // Ay: 7x7 elle yazılmış hilal (kuzeydoğu yönü; '#' dolu). Yalnız gece manzarasında, cam sol üstünde.
  const MOON = Object.freeze(['..###..', '.##....', '##.....', '##.....', '##.....', '.##....', '..###..']);
  const MOON_COLOR = '#fff3d0';

  // Cam şekli yardımcıları.
  function spanAt(sp, y) {
    if (sp.type === 'rect') return (y >= sp.y && y < sp.y + sp.h) ? [sp.x, sp.x + sp.w - 1] : null;
    if (y < sp.y0 || y > sp.y1) return null;
    const dy = y - sp.cy;
    const ri = y <= sp.cy ? Math.sqrt(Math.max(0, sp.r * sp.r - dy * dy)) : sp.r;
    const x0 = Math.round(sp.cx - ri);
    return [x0, x0 + Math.round(2 * ri)];
  }
  function boxOf(sp) {
    if (sp.type === 'rect') return { x: sp.x, y: sp.y, w: sp.w, h: sp.h };
    return { x: sp.cx - sp.r, y: sp.y0, w: 2 * sp.r + 1, h: sp.y1 - sp.y0 + 1 };
  }
  // Bir noktanın cam içinde olup olmadığı (testler ve dış çağıranlar için).
  function glassContains(key, x, y) {
    if (!hasOwn(SPEC, key)) return false;
    const s = spanAt(SPEC[key].glass, Math.round(y));
    return !!s && Math.round(x) >= s[0] && Math.round(x) <= s[1];
  }
  function glassBox(key) {
    return hasOwn(SPEC, key) ? boxOf(SPEC[key].glass) : null;
  }
  // Zemin lekesi geometrisi: CX = camın orta sütunu (haç/dikme), hw0 = cam yarı genişliği. Pencere konumuna ve
  // genişliğine göre hizalanır (varsayılan: 175/23, ultima: 175/21 ile aynı sonuç).
  function zeminGeometri(key) {
    const b = glassBox(key);
    if (!b) return null;
    return { CX: Math.floor(b.x + b.w / 2), hw0: Math.floor(b.w / 2) };
  }

  // Zemin lekesi (ortak: varsayılan, ultima, ortaçağ, saray odaları): pencerenin 4 camını gösteren eğik ışık;
  // 2 sütun x 2 satır paralelkenar, aralarında 1 px ara satır ve 2 px sütun gölgesi. Ufuktan ~9 px aşağı başlar
  // (arada ışıksız şerit); satır başına sağa (dir=+1) ya da sola (dir=-1) yavaş kayar. İç alfa ~0.18 (style.k ile),
  // dış 2 px dama ~0.08. Duvarda huzme YOK.
  // o: {CX, HZ, hw0, style:{color,k,dir}}. paint(x,y,w,h,renk,alfa): yatay koşu; çağıran alfayı uygular.
  // Çağrı: zemin ve hali çizildikten sonra, eşyalardan önce.
  function zeminLeke(paint, o) {
    if (typeof paint !== 'function' || !o || !o.style) return false;
    const { CX, HZ, hw0, style } = o;
    const hwEnd = hw0 + 8;                 // lekenin başlangıç yarı genişliği (cam genişliğinden büyür)
    const sW = 0;                          // duvar huzmesi yok: kayma satır başına sıfırdan başlar
    const OFF = 9;                         // ufuktan (HZ) aşağı boşluk: leke ile duvar arasında ışıksız şerit
    const ROWS = 24, GAP = 11;             // 0..10 üst pencere sırası, 11 ara gölge, 12..23 alt sıra
    for (let r = 0; r < ROWS; r++) {
      if (r === GAP) continue;
      const y = HZ + OFF + r;
      const hw = Math.round(hwEnd + r * 0.6);
      const s = sW + style.dir * Math.round(0.7 * r);
      const panes = [[CX - hw + s, CX - 2 + s], [CX + 1 + s, CX + hw + s]];
      for (const [a, b] of panes) {
        if (b - a - 3 >= 0) paint(a + 2, y, b - a - 3, 1, style.color, 0.18 * style.k);
        for (const x of [a, a + 1, b - 1, b]) {
          if (x >= a && x <= b && (x + y) % 2 === 0 && !(x >= a + 2 && x <= b - 2)) paint(x, y, 1, 1, style.color, 0.08 * style.k);
        }
      }
    }
    return true;
  }

  // Düşük grafik ya da azaltılmış hareket: t sabit (kare değişmez).
  function lowGfx() { return !!(g && g.DCGfx && typeof g.DCGfx.isHigh === 'function' && !g.DCGfx.isHigh()); }

  // ---- Çizim yardımcıları (S: { sp, bb, px, row, t }) ----
  // px: cam içindeyse tek piksel. row: y satırını cam genişliğine kırpıp koşu olarak boyar.
  function bandsPaint(S, bands) {
    for (let y = S.bb.y; y < S.bb.y + S.bb.h; y++) {
      const f = (y - S.bb.y) / S.bb.h;
      let c = bands[bands.length - 1][1];
      for (const b of bands) if (f < b[0]) { c = b[1]; break; }
      const sp = spanAt(S.sp, y);
      if (sp) S.run(sp[0], y, sp[1] - sp[0] + 1, 1, c);
    }
  }
  function hillsPaint(S, color, baseFrac, amp, seed) {
    const bb = S.bb;
    for (let x = bb.x; x < bb.x + bb.w; x++) {
      const top = Math.round(bb.y + bb.h * baseFrac + amp * Math.sin(x * 0.4 + seed) + amp * 0.5 * Math.sin(x * 1.1 + seed * 2));
      for (let y = top; y < bb.y + bb.h; y++) S.px(x, y, color);
    }
  }
  // avoid: {x,y,w,h} dikdörtgen (ay kutusu); yıldız bu kutunun içine düşerse atlanır.
  function stars(S, n, t, frac, avoid) {
    const bb = S.bb;
    for (let i = 0; i < n; i++) {
      const sx = bb.x + Math.floor(hash(i, 1, 7) * bb.w), sy = bb.y + Math.floor(hash(i, 2, 7) * bb.h * frac);
      if (avoid && sx >= avoid.x && sx < avoid.x + avoid.w && sy >= avoid.y && sy < avoid.y + avoid.h) continue;
      const v = Math.sin(t * (0.8 + hash(i, 4, 7) * 1.6) + hash(i, 3, 7) * 6.283);
      if (v > 0.35) S.px(sx, sy, '#fff7d6');
      else if (v > -0.4) S.px(sx, sy, '#4a5080');
    }
  }
  function cloud(S, cx, cy, color) {
    const rows = [[2, 9], [0, 12], [1, 11]];
    for (let r = 0; r < rows.length; r++) for (let x = rows[r][0]; x < rows[r][1]; x++) S.px(cx + x, cy + r, color);
  }
  function drifting(S, t, speed, cy, color, phase) {
    const bb = S.bb;
    const cx = bb.x + mod(t * speed + phase, bb.w + 16) - 12;
    cloud(S, cx, cy, color);
  }
  function birds(S, t, n, color) {
    const bb = S.bb;
    for (let i = 0; i < n; i++) {
      const spd = 4 + (i % 3) * 1.5;
      const bx = bb.x + mod(hash(i, 1, 5) * bb.w + t * spd, bb.w + 10) - 5;
      const by = bb.y + 3 + Math.floor(hash(i, 2, 5) * (bb.h * 0.5));
      const wing = Math.floor(t * 3 + i) % 2 === 0 ? -1 : 1;
      S.px(bx - 2, by + wing, color); S.px(bx - 1, by, color); S.px(bx, by, color);
      S.px(bx + 1, by, color); S.px(bx + 2, by + wing, color);
    }
  }

  // ---- Manzara türleri ----
  function sceneGece(S, t) {
    const bb = S.bb;
    bandsPaint(S, [[0.4, '#0a0e24'], [0.7, '#161c42'], [1, '#252b5a']]);
    // Ay kutusu: cam sol üstünde 7x7; yıldızlar bu kutuya binmez.
    const moonBox = { x: bb.x + 3, y: bb.y + 3, w: 7, h: 7 };
    stars(S, 14, t, 0.6, moonBox);
    // Hilal ay: elle yazılmış 7x7 satırlar (MOON), açık krem; cam içinde (S.px cam dışını zaten kırpar).
    for (let r = 0; r < MOON.length; r++) {
      for (let c = 0; c < 7; c++) if (MOON[r].charAt(c) === '#') S.px(moonBox.x + c, moonBox.y + r, MOON_COLOR);
    }
    // Kayan yıldız: 9 sn'de bir, 1.2 sn; sağ üstten sola eğik kuyruklu.
    const ph = mod(t, 9);
    if (ph < 1.2) {
      const u = ph / 1.2, hx = bb.x + bb.w - 2 - u * 22, hy = bb.y + 2 + u * 9;
      S.px(hx, hy, '#ffffff');
      for (let k = 1; k <= 4; k++) S.px(hx + k * 2, hy - k, k < 3 ? '#9fb0ff' : '#4a5080');
    }
    drifting(S, t, 1.5, bb.y + 13, '#2e3870', 0);
    // Şehir siluetinde yanıp sönen pencereler (soluk, serin tonlu).
    for (let i = 0; i < 9; i++) {
      const bx = bb.x + i * 5 - 1;
      const hb = 5 + Math.floor(hash(i, 13, 0) * 8);
      const top = bb.y + bb.h - hb;
      for (let x = bx; x < bx + 4; x++) for (let y = top; y < bb.y + bb.h; y++) S.px(x, y, '#0a0d20');
      for (let y = top + 2; y < bb.y + bb.h - 1; y += 3) {
        for (let x = bx + 1; x < bx + 3; x += 1) {
          const lit = hash(i * 7 + y, x, Math.floor(t * 0.5 + hash(i, y, 20) * 3)) > 0.55;
          if (lit) S.px(x, y, '#b8c4e0');
        }
      }
    }
  }

  function sceneYagmur(S, t) {
    const bb = S.bb;
    bandsPaint(S, [[0.5, '#1a2232'], [1, '#2a3446']]);
    hillsPaint(S, '#121825', 0.74, 1.5, 1.0);
    for (let i = 0; i < 26; i++) {
      const spd = 26 + hash(i, 3, 9) * 22;
      const x = bb.x + Math.floor(hash(i, 1, 9) * bb.w);
      const y = bb.y + Math.floor(mod(hash(i, 2, 9) * bb.h + t * spd, bb.h));
      S.px(x, y, '#a9c6e6');
      S.px(x, y - 1, '#4a6080');
    }
  }

  function sceneKar(S, t) {
    const bb = S.bb;
    bandsPaint(S, [[0.55, '#263a56'], [0.8, '#3e557a'], [1, '#dfe9f5']]);
    // Çam siluetleri (kar zemininin üstünde).
    for (let i = 0; i < 4; i++) {
      const tx = bb.x + 3 + i * 12 + Math.floor(hash(i, 1, 8) * 3);
      const th = 7 + Math.floor(hash(i, 2, 8) * 4);
      const base = bb.y + bb.h - 4;
      for (let k = 0; k <= th; k++) {
        const hw = Math.floor(k / 2);
        for (let x = tx - hw; x <= tx + hw; x++) S.px(x, base - th + k, '#1c2e2c');
      }
    }
    for (let i = 0; i < 30; i++) {
      const spd = 5 + hash(i, 3, 4) * 6;
      const y = bb.y + Math.floor(mod(hash(i, 2, 4) * bb.h + t * spd, bb.h));
      const x = bb.x + Math.floor(mod(hash(i, 1, 4) * bb.w + Math.sin(t * 1.3 + i) * 1.5, bb.w));
      S.px(x, y, hash(i, 5, 4) > 0.5 ? '#ffffff' : '#c8d8f0');
    }
  }

  function sceneKus(S, t) {
    bandsPaint(S, [[0.6, '#6fb0e4'], [0.82, '#9fd2f2'], [1, '#5f9a58']]);
    drifting(S, t, 2, S.bb.y + 6, '#ffffff', 0);
    drifting(S, t, 1.2, S.bb.y + 16, '#e8f4ff', 40);
    birds(S, t, 5, '#2a3a5a');
  }

  function sceneGunbatimi(S, t) {
    const bb = S.bb;
    bandsPaint(S, [[0.4, '#5a2a40'], [0.68, '#c0603a'], [0.9, '#f0a050'], [1, '#6a3a28']]);
    // Güneş (sabit yarım disk, tepe siluetinin arkasında)
    const sx = bb.x + Math.round(bb.w * 0.68), sy = bb.y + Math.round(bb.h * 0.7), sr = 5;
    for (let y = sy - sr; y <= sy + sr; y++) {
      for (let x = sx - sr; x <= sx + sr; x++) {
        if ((x - sx) * (x - sx) + (y - sy) * (y - sy) <= sr * sr) S.px(x, y, '#ffe9a8');
      }
    }
    hillsPaint(S, '#3a2016', 0.8, 1.2, 2.0);
    birds(S, t, 3, '#2a1a18');
  }

  // Alacakaranlık (ghetto): koyu mor gökten turuncuya; favela siluetinde yanıp sönen sıcak pencereler.
  function sceneAlacakaranlik(S, t) {
    const bb = S.bb;
    bandsPaint(S, [[0.35, '#2a1a3a'], [0.6, '#6a3a5a'], [0.85, '#c0704a'], [1, '#3a2030']]);
    drifting(S, t, 1.1, bb.y + 5, '#7a4a6a', 10);
    for (let i = 0; i < 12; i++) {
      const bx = bb.x + i * 4 - 2;
      const hb = 4 + Math.floor(hash(i, 21, 0) * 9);
      const top = bb.y + bb.h - hb;
      for (let x = bx; x < bx + 5; x++) for (let y = top; y < bb.y + bb.h; y++) S.px(x, y, '#1a1020');
      // Çatıdan çıkan tel ya da anten
      if (hash(i, 22, 0) > 0.5) S.px(bx + 2, top - 1, '#1a1020');
      for (let y = top + 1; y < bb.y + bb.h - 1; y += 2) {
        for (let x = bx + 1; x < bx + 4; x += 2) {
          const lit = hash(i * 5 + y, x, Math.floor(t * 0.7 + hash(i, y, 23) * 4)) > 0.45;
          if (lit) S.px(x, y, '#ffcf70');
        }
      }
    }
  }

  // Gün batımı deniz (miami): turuncu-pembe gök, güneş ufukta yarım, dalgalı mavi-mor deniz, eğik palmiye.
  function sceneDenizGunbatimi(S, t) {
    const bb = S.bb;
    const hz = bb.y + Math.round(bb.h * 0.62);
    bandsPaint(S, [[0.25, '#4a2050'], [0.5, '#c04a6a'], [0.62, '#f08a50'], [1, '#2a5a8a']]);
    // Güneş: sol tarafta, ufuğun üstünde yarım disk
    const sx = bb.x + Math.round(bb.w * 0.3), sy = hz - 1, sr = 5;
    for (let y = sy - sr; y <= sy; y++) {
      for (let x = sx - sr; x <= sx + sr; x++) {
        if ((x - sx) * (x - sx) + (y - sy) * (y - sy) <= sr * sr) S.px(x, y, '#ffe0a0');
      }
    }
    // Dalgalar: deniz satırlarında kayan açık çizgiler
    for (let y = hz + 2; y < bb.y + bb.h; y += 3) {
      const off = Math.floor(mod(t * 6 + y * 2, bb.w));
      for (let x = bb.x + off - 4; x < bb.x + off; x++) S.px(x, y, '#9fc4e8');
    }
    // Palmiye (sağda): kıvrık gövde ve yaprak tepesi
    const px0 = bb.x + Math.round(bb.w * 0.8);
    for (let k = 0; k <= 16; k++) {
      const x = px0 + Math.round((k * k) * 0.02) + Math.round(k * 0.3);
      S.px(x, hz - k, '#1a1020');
    }
    const top = [px0 + 5, hz - 16];
    for (const [dx, dy] of [[-4, 1], [-3, -1], [-1, -2], [1, -2], [3, -1], [4, 1]]) {
      for (let k = 1; k <= 3; k++) S.px(top[0] + dx * k / 2, top[1] + dy * k / 2, '#1a1020');
    }
    // Yavaş geçen bulut
    drifting(S, t, 1.2, bb.y + 4, '#f8b8a0', 30);
  }

  // Dağ ve kule (ortadunya): açık gök, uzak mavi-gri dağ, yeşil tepeler, kule (pencere yanar, bayrak dalgalanır).
  function sceneDagKule(S, t) {
    const bb = S.bb;
    bandsPaint(S, [[0.5, '#9fd2f2'], [0.7, '#e8e0b0'], [1, '#c8b070']]);
    drifting(S, t, 1.4, bb.y + 6, '#ffffff', 5);
    hillsPaint(S, '#7a9ab0', 0.55, 3, 3.0);
    hillsPaint(S, '#4a6a40', 0.74, 2, 4.0);
    // Kule: sol-üst bölgede ince gövde, tepe ve küçük bayrak
    const tx = bb.x + Math.round(bb.w * 0.7), top = bb.y + 9;
    for (let y = top; y < bb.y + bb.h; y++) for (let x = tx - 2; x <= tx + 2; x++) S.px(x, y, '#3a3a48');
    for (let k = 0; k < 4; k++) for (let x = tx - 3 + k; x <= tx + 3 - k; x++) S.px(x, top - 1 - k, '#3a3a48');
    S.px(tx, top - 5, '#3a3a48');
    const wave = t > 0 && Math.sin(t * 3) > 0 ? 1 : 0;
    S.px(tx + 1, top - 5, '#c04a3a'); S.px(tx + 2, top - 5 + wave, '#c04a3a'); S.px(tx + 3, top - 5 + wave, '#c04a3a');
    S.px(tx, top + 3, '#ffd98a'); S.px(tx, top + 4, '#ffd98a');
  }

  const SCENE = { gece: sceneGece, yagmur: sceneYagmur, kar: sceneKar, kus: sceneKus, gunbatimi: sceneGunbatimi,
    alacakaranlik: sceneAlacakaranlik, denizgunbatimi: sceneDenizGunbatimi, dagkule: sceneDagKule };

  // Ana giriş. put(x,y,renk): tek piksel. run(x,y,w,h,renk): yatay koşu (verilmezse put ile). Hepsi cam içinde.
  // key: 'varsayilan' | 'ultima' | 'ortacag' | 'saray'. theme: 'varsayilan', 'ortacag', 'saray' için kullanılır (ultima sabit).
  // reduced=true ya da Düşük grafik: t=0 (sabit kare). Geçersiz key: hiçbir şey çizmez, false döner.
  function drawSky(put, key, theme, t, reduced, run) {
    if (typeof put !== 'function' || !hasOwn(SPEC, key)) return false;
    const sp = SPEC[key].glass;
    const bb = boxOf(sp);
    const rowRun = typeof run === 'function' ? run : (x, y, w, h, c) => {
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(xx, yy, c);
    };
    const S = {
      sp, bb,
      px: (x, y, c) => {
        const X = Math.round(x), Y = Math.round(y);
        const s = spanAt(sp, Y);
        if (s && X >= s[0] && X <= s[1]) put(X, Y, c);
      },
      run: rowRun,
    };
    const kind = kindFor(key, theme);
    const fn = hasOwn(SCENE, kind) ? SCENE[kind] : sceneGece;
    const tt = reduced || lowGfx() ? 0 : fin(t);
    fn(S, tt);
    return true;
  }

  const api = { KEYS, SPEC, KIND_BY_THEME, kindFor, beamColor, beamStyle, glassContains, glassBox, zeminGeometri, zeminLeke, drawSky, MOON, MOON_COLOR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else if (g) g.DCPencere = api;
})(typeof window !== 'undefined' ? window : globalThis);
