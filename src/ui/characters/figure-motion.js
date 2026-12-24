'use strict';
// Şövalye ve tavuğun akıcı hareketi (Medieval Launcher'daki koşu sahnesinin fiziği). Kareler arasında zıplama yok:
// her çizimde bacaklar iki yürüyüş karesi arasında, gövde/kafa/kumaş/kılıç zamana göre HD piksel piksel yer değiştirir.
// Şekiller ve renkler sprites-hd.js katmanlarından gelir; burada yeni çizim yoktur, yalnız hareket vardır.
// Saf hesap: çıktı yalnız (figür, durum, t) girdisine bağlıdır. Tarayıcıda window.DCFigure, Node'da module.exports.
(function (g) {
  const RAD = Math.PI / 180;
  const lerp = (a, b, u) => a + (b - a) * u;
  const ease = (u) => 1 - (1 - u) * (1 - u);
  const wave = (x) => Math.sin(x) ** 2;

  // ---- Zamanlama ----
  const STEP = 0.07;          // koşuda bir yürüyüş karesi (sn)
  const CHICKEN_STEP = 0.11;
  const SWING = 0.62;         // bir kılıç hareketi (sn)
  const WINDUP = 0.42, STRIKE_END = 0.62; // hareketin payları: gerilme, vuruş, toparlanma
  const KEYS = [0, 3, 2, 1];  // ileri giden ayak havada, geri giden ayak yerde kalsın diye kare sırası
  const REST = -35;           // iki vuruş arasındaki kılıç açısı (derece; eksi yukarı)
  // from/to: vuruşun başladığı ve bittiği açı; pull/push: kolun gerilme ve vuruş boyu (hücre)
  const SWINGS = [
    { from: -125, to: 55, pull: 3, push: 3.6 },          // yukarıdan indirme
    { from: -8, to: 0, pull: 1.6, push: 5.4, thrust: true }, // saplama
    { from: 58, to: -110, pull: 3, push: 3.6 },          // aşağıdan yukarı
  ];

  // Kılıç durumu: açı (radyan), kol boyu, bükülme, esneme ve vuruş izi.
  function swing(mode, t) {
    if (mode === 'dance') return { angle: -1.1 + Math.sin(t * 6) * 0.4, reach: 2.6, bend: -Math.cos(t * 6 - 0.5), stretch: 0.05 * Math.sin(t * 12), strike: 0 };
    if (mode !== 'run') return { angle: REST * RAD + 0.05 * Math.sin(t * 2.4), reach: 2.4, bend: 0.3 * Math.sin(t * 2.4 - 0.6), stretch: 0, strike: 0 };
    const s = SWINGS[Math.floor(t / SWING) % SWINGS.length], u = (t % SWING) / SWING;
    const dir = s.thrust ? 0 : Math.sign(s.to - s.from);
    if (u < WINDUP) {
      const k = ease(u / WINDUP);
      return { angle: lerp(REST, s.from, k) * RAD, reach: lerp(3, s.pull, k), bend: dir * 0.7 * Math.sin(Math.PI * u / WINDUP), stretch: 0, strike: 0 };
    }
    if (u < STRIKE_END) {
      const k = (u - WINDUP) / (STRIKE_END - WINDUP);
      return {
        angle: lerp(s.from, s.to, k) * RAD, reach: lerp(s.pull, s.push, ease(k)), bend: -dir * 1.8 * Math.sin(Math.PI * k),
        stretch: 0.1 * Math.sin(Math.PI * k), strike: k, trailFrom: s.thrust ? null : s.from * RAD,
      };
    }
    const k = (u - STRIKE_END) / (1 - STRIKE_END);
    return { angle: lerp(s.to, REST, ease(k)) * RAD, reach: lerp(s.push, 3, ease(k)), bend: dir * 1.2 * Math.sin(3 * Math.PI * k) * Math.exp(-2.5 * k), stretch: 0, strike: 0 };
  }

  // Adım durumu: p = 0..4 arası sürekli yürüyüş karesi.
  function gait(who, mode, t) {
    if (mode === 'run') return (t / (who === 'chicken' ? CHICKEN_STEP : STEP)) % 4;
    if (mode === 'dance') return (t * (who === 'chicken' ? 8 : 4)) % 4;
    return 0;
  }

  // ---- Hazırlık: figürün katmanları bir kez HD piksele çevrilir, sonraki karelerde yalnız taşınır ----
  // Bir satırdaki dolu hücreler -> bitişik parçalar [{x, colors}]
  function runsOf(cells, row) {
    const line = cells.filter((c) => c.r === row).sort((a, b) => a.c - b.c), runs = [];
    for (const c of line) {
      const last = runs[runs.length - 1];
      if (last && last.x + last.colors.length === c.c) last.colors.push(c.col);
      else runs.push({ x: c.c, colors: [c.col] });
    }
    return runs;
  }
  function halves(run) {
    const m = Math.ceil(run.colors.length / 2);
    return [{ x: run.x, colors: run.colors.slice(0, m) }, { x: run.x + m, colors: run.colors.slice(m) }];
  }
  // Dört yürüyüş karesinden iki bacak ve (etek gibi) bitişik satırlar. Dönen: { skirt: [satır][kare], near: [kare][satır], far, top }
  function legsOf(frames, who, top, bottom) {
    const table = frames.map((cells) => { const rows = []; for (let r = top; r <= bottom; r++) rows.push(runsOf(cells, r)); return rows; });
    const count = bottom - top + 1, skirt = [];
    // Tavukta bitişik satır da iki bacaktır (ayaklar üst üste); şövalyede üstten başlayan bitişik satırlar kalça/etektir.
    while (who === 'knight' && skirt.length < count && table.every((rows) => rows[skirt.length].length <= 1)) skirt.push(table.map((rows) => rows[skirt.length][0] || null));
    const near = [], far = [];
    table.forEach((rows, f) => {
      const left = [], right = [];
      for (const runs of rows.slice(skirt.length)) {
        const single = runs.length === 1 && (who === 'chicken' || runs[0].colors.length >= 4);
        const [a, b] = single ? halves(runs[0]) : runs;
        if (a) left.push(a);
        if (b && b.colors.length) right.push(b);
      }
      const nearIsRight = f < 2;
      near.push(nearIsRight ? right : left);
      far.push(nearIsRight ? left : right);
    });
    return { skirt, near, far, top: top + skirt.length };
  }

  function build(HD, who, rs, opt) {
    const n = opt.size === 32 ? 2 : 3, armed = who === 'knight' && !!opt.sword;
    const layersAt = (frame, t) => HD.sourceLayers(who, frame, { ...opt, armPose: armed ? HD.swordPose('idle', 0) : null, noArm: true, sekil: rs.sekil, t, reduced: false }, rs.pal, rs.acc, false);
    const warm = HD.warmOf(opt.costume);
    const pixels = (layer) => HD.layerPixels(layer.cells, who, n, warm);
    const base = layersAt(0, 0);
    const legCells = [0, 1, 2, 3].map((f) => [...layersAt(f, 0).find((l) => l.name === 'legs').cells.values()].map((c) => ({ ...c, col: warm ? HD.warmHex(c.col, warm) : c.col })));
    const rows = legCells.flat().map((c) => c.r);
    const fig = {
      who, n, HD,
      axis: Math.round(HD.SRC.ANCHOR[who].ax * n), ground: (HD.SRC.ANCHOR[who].bot + 1) * n,
      layers: base.filter((l) => l.name !== 'legs').map((l) => ({ name: l.name, front: l.front, px: pixels(l) })),
      flicker: base.some((l) => l.flicker) ? layersAt(0, null).filter((l) => l.name !== 'legs').map((l) => ({ name: l.name, front: l.front, px: pixels(l) })) : null,
      legs: legsOf(legCells, who, Math.min(...rows), Math.max(...rows)),
      outline: HD.outlineColor(rs, opt),
    };
    if (armed) Object.assign(fig, HD.armKit(rs, opt, n));
    return fig;
  }

  const cache = new Map();
  function figure(HD, who, rs, opt) {
    const key = [who, opt.size, opt.costume, !!opt.headless, !!opt.sword, rs.sekil, rs.acc ? rs.acc.ox + '.' + rs.acc.oy + rs.acc.rows + Object.values(rs.acc.pal) : '', Object.values(rs.pal)].join('|');
    let fig = cache.get(key);
    if (!fig) {
      if (cache.size >= 60) cache.delete(cache.keys().next().value);
      cache.set(key, fig = build(HD, who, rs, opt));
    }
    return fig;
  }

  // ---- Çizim alanı: renk dizisi; (0,0) = figürün alt-orta noktası ----
  class Sheet {
    constructor(n) {
      this.w = 52 * n; this.h = 36 * n; this.ox = 24 * n; this.oy = 32 * n;
      this.data = new Array(this.w * this.h).fill(null);
      this.head = new Uint8Array(this.w * this.h); // başın kapladığı yer: eşya ve kol arkasından geçer
      this.top = this.h; this.bottom = 0;          // dolu satır aralığı
    }
    clear() { this.data.fill(null); this.head.fill(0); this.top = this.h; this.bottom = 0; }
    // Alan dışı ve zeminin altı: -1
    index(x, y) {
      const sx = x + this.ox, sy = y + this.oy;
      return y >= 0 || sx < 2 || sy < 2 || sx >= this.w - 2 ? -1 : sy * this.w + sx;
    }
    set(i, c) {
      const row = Math.floor(i / this.w);
      if (row < this.top) this.top = row;
      if (row > this.bottom) this.bottom = row;
      this.data[i] = c;
    }
    put(x, y, c) { const i = this.index(x, y); if (i >= 0) this.set(i, c); }
    // Başın arkasında kalan pikseli atlar.
    putBehind(x, y, c) { const i = this.index(x, y); if (i >= 0 && !this.head[i]) this.set(i, c); }
    markHead(x, y) {
      const i = this.index(x, y);
      if (i >= 0) for (const j of [i, i - 1, i + 1, i - this.w, i + this.w]) this.head[j] = 1;
    }
    // Hareketle iki parça arasında açılan 1-2 piksellik yarıkları komşu renkle kapatır.
    closeGaps() {
      const d = this.data, w = this.w;
      for (let i = this.top * w; i < this.bottom * w; i++) {
        if (!d[i] && d[i - w] && (d[i + w] || d[i + 2 * w])) d[i] = d[i - w];
      }
    }
    outline(color) {
      const d = this.data, w = this.w, edge = [];
      for (let i = (this.top - 1) * w; i < (this.bottom + 2) * w; i++) if (!d[i] && (d[i - 1] || d[i + 1] || d[i - w] || d[i + w])) edge.push(i);
      for (const i of edge) this.set(i, color);
    }
    // Bu alanı (aynı boyutta) başka bir alanın üstüne, başın arkasına yapıştırır.
    pasteBehind(target) {
      for (let i = this.top * this.w; i < (this.bottom + 1) * this.w; i++) if (this.data[i] && !target.head[i]) target.set(i, this.data[i]);
    }
    // mono: tek renk siluet (kilitli önizleme)
    blit(ctx, X, Y, mono) {
      const d = this.data, w = this.w;
      let count = 0;
      if (mono) ctx.fillStyle = mono;
      for (let y = this.top; y <= this.bottom; y++) for (let x = 0; x < w;) {
        const c = d[y * w + x];
        let e = x + 1;
        if (c) {
          while (e < w && (mono ? d[y * w + e] : d[y * w + e] === c)) e++;
          if (!mono) ctx.fillStyle = c;
          ctx.fillRect(X + x - this.ox, Y + y - this.oy, e - x, 1);
          count += e - x;
        }
        x = e;
      }
      return count;
    }
  }
  const sheets = {};
  function sheetOf(n, use) {
    const key = use + n, s = sheets[key] || (sheets[key] = new Sheet(n));
    s.clear();
    return s;
  }

  // ---- Parçalar ----
  function drawRow(sheet, fig, y, left, width, run, bottom) {
    const w = Math.max(1, Math.round(width)), x0 = Math.round(left);
    for (let i = 0; i < w; i++) {
      const c = run.colors[Math.min(run.colors.length - 1, Math.floor(i / w * run.colors.length))];
      sheet.put(x0 + i, y, i === 0 ? fig.HD.light(c, 0.12) : i === w - 1 || bottom ? fig.HD.shade(c, 0.12) : c);
    }
  }
  // Bir bacak: a ve b karesindeki satırlar arasında u oranında. lift: ayağın yerden yüksekliği (HD px).
  function drawLeg(sheet, fig, a, b, u, top, hipY, lift) {
    if (!a.length || !b.length) return;
    const { n } = fig, y0 = top * n - fig.ground + hipY, y1 = Math.round(lerp(top + a.length, top + b.length, u) * n) - fig.ground - lift;
    for (let y = y0; y < y1; y++) {
      const v = (y - y0) / (y1 - y0), ra = a[Math.floor(v * a.length)], rb = b[Math.floor(v * b.length)];
      drawRow(sheet, fig, y, lerp(ra.x, rb.x, u) * n - fig.axis, lerp(ra.colors.length, rb.colors.length, u) * n, u < 0.5 ? ra : rb, y === y1 - 1);
    }
  }
  function drawLegs(sheet, fig, p, hipY) {
    const { legs, n } = fig, k = Math.floor(p) % 4, u = p - Math.floor(p), a = KEYS[k], b = KEYS[(k + 1) % 4];
    const chicken = fig.who === 'chicken';
    // Tavuğun karelerinde kalkan ayak çizili değil: ileri giden ayak yay çizer.
    const lift = (forward) => (chicken && forward ? Math.round(n * Math.sin(Math.PI * ((p + 4) % 2) / 2)) : 0);
    drawLeg(sheet, fig, legs.far[a], legs.far[b], u, legs.top, hipY, lift(p < 2));
    drawLeg(sheet, fig, legs.near[a], legs.near[b], u, legs.top, hipY, lift(p >= 2));
    legs.skirt.forEach((frames, r) => {
      const ra = frames[a], rb = frames[b];
      if (!ra || !rb) return;
      for (let i = 0; i < n; i++) {
        const y = (legs.top - legs.skirt.length + r) * n + i - fig.ground + hipY;
        drawRow(sheet, fig, y, lerp(ra.x, rb.x, u) * n - fig.axis, lerp(ra.colors.length, rb.colors.length, u) * n, u < 0.5 ? ra : rb, false);
      }
    });
  }

  // Katmanın her pikseline yer değişimi uygular. move(x, y) -> [dx, dy] (HD px)
  function drawLayer(sheet, layer, move) {
    for (const p of layer.px) { const [dx, dy] = move(p.x, p.y); sheet.put(p.x + dx, p.y + dy, p.c); }
  }
  // Kumaş zinciri: omuzdan uzaklaştıkça artan, geriye doğru ilerleyen dalga.
  function clothMove(fig, layer, t, dy, k) {
    const right = Math.max(...layer.px.map((p) => p.x));
    const speed = k.run ? 15 : k.dance ? 8 : 2.2, size = k.run ? 0.2 : k.dance ? 0.14 : 0.05;
    return (x) => {
      const u = (right - x) / fig.n;
      return [0, dy + Math.round(Math.min(1.6, size * u) * fig.n * Math.sin(speed * t - 0.75 * u))];
    };
  }
  // Başlık: tepesi gövdenin gerisinde kalıp salınır (tüy, şapka, kulak, saç). from: sallanmaya başlayan satır (HD px)
  function headMove(fig, t, dx, dy, k, from) {
    const lean = k.run ? -0.8 + 0.9 * Math.sin(t * 2 * Math.PI / (2 * STEP) - 1.2) : k.dance ? 1.1 * Math.sin(t * 6 - 1) : 0.45 * Math.sin(t * 2.2);
    return (x, y) => {
      const h = Math.max(0, from - y) / fig.n;
      return [dx + Math.round(lean * h * fig.n / 5), dy];
    };
  }

  // Kol: omuzdan ele kalın çizgi, ucunda yumruk.
  function drawArm(sheet, fig, sx, sy, hx, hy) {
    const { n, arm } = fig, len = Math.hypot(hx - sx, hy - sy) || 1, r = n * 0.85;
    const nx = -(hy - sy) / len, ny = (hx - sx) / len;
    const dot = (px, py, c) => sheet.putBehind(Math.round(px), Math.round(py), c);
    for (let a = 0; a <= len; a += 0.5) for (let b = -r; b <= r; b += 0.5) {
      const c = b < -r / 3 ? arm.light : b > r / 2 ? arm.dark : arm.main;
      dot(sx + (hx - sx) * a / len + (nx * b) * (ny >= 0 ? 1 : -1), sy + (hy - sy) * a / len + (ny * b) * (ny >= 0 ? 1 : -1), c);
    }
    const f = n * 1.05;
    for (let y = -f; y <= f; y += 0.5) for (let x = -f; x <= f; x += 0.5) {
      if (x * x + y * y <= f * f * 1.35) dot(hx + x, hy + y, y < -f / 3 ? arm.handLight : y > f / 2 ? arm.handDark : arm.hand);
    }
  }
  // Eldeki eşya: yatay çizimi HD pikselde döndürülür, uca doğru bükülür, vuruşta uzar.
  function drawWeapon(sheet, fig, hx, hy, s) {
    const { n, weapon } = fig, cs = Math.cos(s.angle), sn = Math.sin(s.angle), R = Math.ceil(weapon.reach * (1 + s.stretch)) + n;
    const L = 11 * n, B = s.bend * n, H = weapon.half + Math.abs(B) * 1.3 + 1, X = Math.round(hx), Y = Math.round(hy);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const across = y * cs - x * sn;
      if (across > H || across < -H) continue;
      const along = x * cs + y * sn, a = along > 0 ? along / (1 + s.stretch) : along, u = Math.max(0, a) / L;
      const c = weapon.at(Math.round(a), Math.round(across - B * u * u));
      if (c) sheet.put(X + x, Y + y, c);
    }
  }
  // Vuruş izi: ucun geçtiği yay (saplamada hız çizgileri). Dönen: [{x, y, alpha}]
  function trailOf(fig, hx, hy, s) {
    const out = [], { n, weapon } = fig;
    if (!s.strike) return out;
    if (s.trailFrom == null) {
      for (let i = 0; i < 3; i++) for (let j = 0; j < n * (3 - i); j++) out.push({ x: Math.round(hx + weapon.reach + n + i * 2 * n + j), y: Math.round(hy) + (i - 1) * n, alpha: 0.5 - i * 0.13 });
      return out;
    }
    const seen = new Set(), sweep = s.angle - s.trailFrom, span = Math.max(-1.7, Math.min(1.7, sweep));
    for (let k = 0; k <= 1; k += 0.012) for (let r = 0; r < n * (1.3 - k); r++) {
      const a = s.angle - span * k, x = Math.round(hx + Math.cos(a) * (weapon.reach - r)), y = Math.round(hy + Math.sin(a) * (weapon.reach - r));
      const key = x + ',' + y;
      if (y < 0 && !seen.has(key)) { seen.add(key); out.push({ x, y, alpha: 0.6 * (1 - k) }); }
    }
    return out;
  }

  // ---- Çizim ----
  function paintKnight(sheet, fig, t, k, breath, o) {
    const { n } = fig, p = gait('knight', k.mode, t), hold = o.hold, s = hold ? { angle: hold.angle || 0, bend: hold.bend || 0, stretch: 0, strike: 0 } : swing(k.mode, t);
    const crouch = Math.round((o.crouch || 0) * n);
    const bob = k.run || k.dance ? -Math.round(n * 0.9 * wave(Math.PI * p / 2)) : 0;
    const dy = bob + breath + crouch, lunge = s.strike ? Math.round(n * 0.7 * Math.sin(Math.PI * s.strike)) : 0;
    const layers = fig.flicker && Math.sin(t * 9) > 0 ? fig.flicker : fig.layers;
    const cloth = (l) => l.name === 'cloth', head = (l) => l.name === 'head';
    const move = (l) => (cloth(l) ? clothMove(fig, l, t, dy, k) : head(l) ? headMove(fig, t, lunge, dy, k, 3 * n - fig.ground) : () => [lunge, dy]);
    for (const l of layers) if (!l.front) drawLayer(sheet, l, move(l));
    drawLegs(sheet, fig, p, bob + crouch);
    for (const l of layers) if (l.front && !head(l)) drawLayer(sheet, l, move(l));
    for (const l of layers) if (l.front && head(l)) drawLayer(sheet, l, move(l));
    sheet.closeGaps();
    if (!fig.weapon) { sheet.outline(fig.outline); return []; }
    for (const l of layers) if (l.front && head(l)) {
      const m = move(l);
      for (const q of l.px) { const [mx, my] = m(q.x, q.y); sheet.markHead(q.x + mx, q.y + my); }
    }
    const armAngle = s.angle * 0.55 + (k.run ? 20 : 12) * RAD;
    const sx = 8 * n - fig.axis + lunge, sy = 8.6 * n - fig.ground + dy;
    const hx = hold ? (hold.x + 0.5) * n - fig.axis : sx + Math.cos(armAngle) * s.reach * n;
    const hy = hold ? (hold.y + 0.5) * n - fig.ground + dy : sy + Math.sin(armAngle) * s.reach * n;
    if (!hold || !hold.empty) {
      // Eşya kendi konturunu taşır: gövdenin üstünde de okunur.
      const own = sheetOf(n, 'weapon');
      drawWeapon(own, fig, hx, hy, s);
      own.outline(fig.outline);
      own.pasteBehind(sheet);
    }
    drawArm(sheet, fig, sx, sy, hx, hy);
    sheet.outline(fig.outline);
    return trailOf(fig, hx, hy, s);
  }

  function paintChicken(sheet, fig, t, k, o) {
    const { n } = fig, p = gait('chicken', k.mode, t), moving = k.run || k.dance;
    const dy = moving ? -Math.round(n * (k.dance ? 1.6 : 0.8) * wave(Math.PI * p / 2)) : Math.round(0.5 + 0.5 * Math.sin(t * 2.4)) ;
    const nod = moving ? Math.round(n * (1 + Math.cos(Math.PI * p / 2))) : Math.round(n * 0.4 * (1 + Math.sin(t * 1.3)));
    const tail = (x) => { const u = Math.max(0, 2 * n - (x + fig.axis)) / n; return Math.round(u * n * (moving ? 0.3 : 0.12) * Math.sin(t * (moving ? 18 : 2.6) - u)); };
    for (const l of fig.layers) if (!l.front) drawLayer(sheet, l, clothMove(fig, l, t, dy, k));
    drawLegs(sheet, fig, p, moving ? dy : 0);
    for (const l of fig.layers) if (l.front && l.name === 'body') drawLayer(sheet, l, (x) => [0, dy + tail(x)]);
    // Boyun: kafa ileri giderken arada kalan boşluk gövde rengiyle dolar.
    const neck = fig.layers.find((l) => l.name === 'body').px.find((q) => q.y === 5 * n - fig.ground + 1 && q.x === 6 * n - fig.axis + 1);
    if (neck) for (let y = 3 * n; y < 4 * n; y++) for (let x = 5 * n; x < 6 * n + nod; x++) sheet.put(x - fig.axis, y - fig.ground + dy, neck.c);
    for (const l of fig.layers) if (l.front && l.name !== 'body') drawLayer(sheet, l, l.name === 'head' ? headMove(fig, t, nod, dy, k, n - fig.ground) : (x) => [0, dy + tail(x)]);
    sheet.closeGaps();
    for (const q of o.hat || []) sheet.put(q.x + nod, q.y + dy, q.c); // başa takılan eşya kafayla gider
    sheet.outline(fig.outline);
    return [];
  }

  // o: { size 48|32, mode run|dance|idle, t, costume, headless, sword, mono, reduced }. (x, y) = alt-orta nokta.
  // hold {x, y, angle, bend, empty}: sabit duruşta el hücresi ve eşya açısı (empty: boş el). crouch: çömelme (hücre).
  // hat: tavuğun başındaki eşyanın pikselleri [{x, y, c}].
  // sword yoksa sağ kol gövdede durur (önizleme, savaş sahnesi). mono: tek renk siluet.
  function draw(HD, ctx, who, rs, x, y, o) {
    const mode = o.reduced ? 'idle' : o.mode || 'idle', t = o.reduced ? 0 : o.t || 0;
    const fig = figure(HD, who, rs, o), sheet = sheetOf(fig.n, 'figure'), k = { mode, run: mode === 'run', dance: mode === 'dance' };
    const breath = mode === 'idle' && !o.reduced ? Math.round(0.5 + 0.5 * Math.sin(t * 2.4)) : 0;
    const trail = who === 'knight' ? paintKnight(sheet, fig, t, k, breath, o) : paintChicken(sheet, fig, t, k, o);
    const X = Math.round(x), Y = Math.round(y), alpha = ctx.globalAlpha;
    ctx.fillStyle = fig.weapon ? fig.weapon.glow : '#ffffff';
    for (const q of trail) { ctx.globalAlpha = q.alpha; ctx.fillRect(X + q.x, Y + q.y, 1, 1); }
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    return sheet.blit(ctx, X, Y, o.mono);
  }

  // Ayak arkasında kalkan toz: [{x, y, alpha}] (figürün alt-orta noktasına göre HD px)
  function dust(t, n) {
    return [0, 1, 2, 3].map((i) => {
      const age = (t * 3 + i * 0.25) % 1;
      return { x: -Math.round((4 + age * 9) * n), y: -n - Math.round(age * 3 * n), alpha: 0.8 * (1 - age) };
    });
  }

  const api = { draw, swing, gait, dust, figure, SWING };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCFigure = api;
})(typeof window !== 'undefined' ? window : globalThis);
