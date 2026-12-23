'use strict';
/* Arka plan efektleri (tek tuval, içeriğin arkasında): yılbaşı karı, DOOM cehennem sahnesi,
   Cthulhu derin deniz (kabarcık, sis, nadir neon gözler), Steampunk buhar (dişliler, buhar
   bulutları, kıvılcım), Cyberpunk neon ızgara (ufuk, gökdelenler, glitch). 30 fps.
   Yeni modlar: moon (ay ışığı), petals (taç yaprakları), reef (mercan resifi), dust (çöl
   vahası), rain (kod yağmuru), goldcloud (altın bulutlar), stars (kutup ışığı yıldızları),
   cloud (semavi bulutlar), cosmos (kozmik yıldız ve kayan yıldız), sandstorm (çöl kum fırtınası,
   iki ay), hyperspace (galaksi ışık çizgileri), embers (Ultima Diyarı: kâğıt rengi kor kıvılcımlar
   ve alttan yayılan mum ışığı), fireflies (Orta Dünya: ateş böcekleri ve düşen yapraklar, ≤70 parça).
   Hepsi ≤90 parça, şeffaf tuval.
   Azaltılmış hareket: sandstorm ve hyperspace döngü yerine TEK sabit kare çizer.
   Mod 'none' iken, sekme duraklatılmışken (Tarayıcı) veya belge gizliyken döngü DURUR. */
(function (g) {
  'use strict';
  const canvas = document.getElementById('fx');
  const ctx = canvas.getContext('2d');
  const reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let mode = 'none';
  let paused = false;
  let userPaused = false; // dış kanca (MovingLayers): sekme duraklatmasından bağımsız
  let layerPaused = false; // Düzen: katman donduruldu (layout-edit.js); setPaused'dan bağımsız ikinci bayrak
  let W = 0, H = 0;
  let parts = [];
  let flash = 0;
  let nextFlash = 6;
  let last = 0;
  let clock = 0;
  let raf = 0;
  let staticLayer = null; // cehennem arka planı (gökyüzü, tepeler, kale) önbelleği
  let staticKey = '';
  let deepLayer = null; // derin deniz arka planı (degrade + R'lyeh ufku) önbelleği
  let deepKey = '';
  let eyes = [];        // derin deniz: nadir açılıp kapanan neon gözler
  let steamLayer = null; // steampunk sepya zemin önbelleği
  let steamKey = '';
  let gearSprite = null; // steampunk: dişli, offscreen'e BİR KEZ çizilir
  let gears = [];        // steampunk: yavaş dönen, zıt yönlü dişliler
  let puffs = [];        // steampunk: yükselen buhar bulutları
  let sparks = [];       // steampunk: nadir kehribar kıvılcımlar
  let cyberLayer = null; // cyberpunk zemin + ufuk parlaması önbelleği
  let cyberSky = null;   // cyberpunk gökdelen siluetleri; ayrı önbellek katmanı
  let cyberKey = '';
  let cyberParts = [];   // cyberpunk: yükselen neon parçacıklar
  const CY_HORIZON = 0.62; // cyberpunk ufuk çizgisinin ekran oranı (yukarıdan)
  let glitchNext = 2, glitchLeft = 0; // glitch: bir sonraki şerit ve kalan süre
  let glitchY = 0, glitchH = 0, glitchDx = 0, glitchC = '#ff2a85'; // aktif glitch şeridi

  // Yeni modlar: sabit renkler (tema değişkeni yok). Durum her seed'de sıfırlanır.
  const NEW_MODES = ['embers', 'fireflies', 'miamiglow', 'embersmoke', 'moon', 'petals', 'reef', 'dust', 'rain', 'goldcloud', 'stars', 'cloud', 'cosmos', 'sandstorm', 'hyperspace'];
  // Azaltılmış hareket açıkken bu modlar hareketsiz tek kare olarak çizilir (döngü çalışmaz).
  const STILL_MODES = ['sandstorm', 'hyperspace'];
  const RAIN_CH = '0123456789ABCDEFXZ<>/{}=+*';
  const RAIN_CELL = 16;   // kod yağmuru hücre yüksekliği (px)
  const glowCache = {};   // rgb -> yumuşak radyal leke sprite'ı (boyuttan bağımsız, BİR KEZ çizilir)
  let twinkle = [];       // yanıp sönen yıldızlar (moon, dust, stars, cosmos)
  let rainCols = [];      // kod yağmuru sütunları
  let blobs = [];         // yavaş kayan yumuşak bulutlar (goldcloud, cloud)
  let beam = null;        // semavi: ara sıra ışık huzmesi
  let beamNext = 6;
  let shoot = null;       // kozmik: kayan yıldız
  let shootNext = 5;
  let heat = [];          // çöl: yatay ısı titremesi şeritleri (sandstorm)

  const reducedMotion = () => !!(reduceMq && reduceMq.matches);
  const isStill = () => reducedMotion() && STILL_MODES.indexOf(mode) >= 0;
  // Düşük grafik kalitesinde miami kıvılcımı kapanır (renderer.js <html data-gfx> yazar).
  const lowGfx = () => document.documentElement.dataset.gfx === 'low';
  const effectiveMode = () => (reducedMotion() && !isStill() ? 'none'
    : ((mode === 'miamiglow' || mode === 'embersmoke') && lowGfx() ? 'none' : mode));

  function resize() {
    W = canvas.width = window.innerWidth;
    H = canvas.height = window.innerHeight;
    staticLayer = null;
    deepLayer = null;
    steamLayer = null;
    cyberLayer = null;
    cyberSky = null;
    seed();
    drawStill();
  }

  function spawn(p, initial) {
    if (mode === 'deep') return spawnBubble(p, initial);
    p.x = Math.random() * W;
    p.ph = Math.random() * 6;
    if (mode === 'snow') {
      p.y = initial ? Math.random() * H : -6;
      p.r = 0.8 + Math.random() * 2.2;
      p.vy = 18 + Math.random() * 30;
      p.a = 0.5 + Math.random() * 0.5;
    } else {
      p.y = initial ? Math.random() * H : H * 0.92;
      p.vy = -(25 + Math.random() * 45);
      p.r = 1 + Math.random() * 1.6;
      p.c = Math.random() < 0.6 ? '#ffb000' : '#ff4a1c';
    }
    return p;
  }

  function seed() {
    parts = [];
    seedEyes();
    if (mode === 'none') return;
    if (mode === 'steam') { seedSteam(); return; }
    if (mode === 'cyber') { seedCyber(); return; }
    if (NEW_MODES.indexOf(mode) >= 0) { seedNew(); return; }
    const n = mode === 'snow' ? Math.min(180, Math.round((W * H) / 9000))
      : mode === 'deep' ? 60 : 70;
    for (let i = 0; i < n; i++) parts.push(spawn({}, true));
  }

  // Derin deniz kabarcığı: yukarı süzülür, hafif yatay salınır, yeşil-beyaz halka çizilir.
  function spawnBubble(p, initial) {
    p.x = Math.random() * W;
    p.ph = Math.random() * 6;
    p.y = initial ? Math.random() * H : H + 6;
    p.vy = -(12 + Math.random() * 24);
    p.r = 1 + Math.random() * 3;
    p.a = 0.25 + Math.random() * 0.35;
    // Çoğu neon yeşil, bir kısmı neon mor
    p.c = Math.random() < 0.3 ? '181,92,255' : '42,255,178';
    return p;
  }

  // Dört sabit göz konumu; W,H oranına bağlı rastgele. Her göz 7-16 sn'de bir 1.2 sn açılıp kapanır.
  function seedEyes() {
    eyes = [];
    if (mode !== 'deep') return;
    for (let i = 0; i < 4; i++) {
      eyes.push({
        x: W * (0.1 + 0.8 * ((i + Math.random()) / 4)),
        y: H * (0.12 + 0.7 * Math.random()),
        wait: 3 + Math.random() * 12, // sonraki kırpışa kalan süre
        blink: -1,                    // -1: kapalı; değilse kırpışın geçen süresi
      });
    }
  }

  function drawSnow(dt, t) {
    ctx.fillStyle = '#f4efe2';
    for (const p of parts) {
      p.x += Math.sin(p.ph + t) * 12 * dt;
      p.y += p.vy * dt;
      if (p.y > H + 4) spawn(p, false);
      ctx.globalAlpha = p.a || 0.9;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Değişmeyen cehennem katmanı: bir kez çizilir, her karede kopyalanır.
  function buildHellStatic() {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const c = off.getContext('2d');
    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0a0202');
    sky.addColorStop(0.55, '#3a0a03');
    sky.addColorStop(0.85, '#7a1d06');
    sky.addColorStop(1, '#2a0601');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);

    const glow = c.createRadialGradient(W * 0.5, H * 0.7, 10, W * 0.5, H * 0.7, H * 0.6);
    glow.addColorStop(0, 'rgba(255,120,20,0.35)');
    glow.addColorStop(1, 'rgba(255,120,20,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);

    c.fillStyle = '#120303';
    c.beginPath();
    c.moveTo(0, H);
    for (let x = 0; x <= W; x += 24) {
      const y = H * 0.66 - Math.sin(x * 0.006 + 1.3) * H * 0.05 - Math.sin(x * 0.02) * H * 0.015;
      c.lineTo(x, y);
    }
    c.lineTo(W, H);
    c.closePath();
    c.fill();
    drawCastle(c);
    return off;
  }

  function drawCastle(c) {
    c.fillStyle = '#0c0202';
    const cx0 = W * 0.72, cw = W * 0.18, base = H * 0.68, top = H * 0.46;
    c.fillRect(cx0, top, cw, base - top);
    const towers = [[0.0, 0.1, 0.12], [0.42, 0.16, 0.2], [0.9, 0.1, 0.12]];
    for (const [fx, fw, fh] of towers) {
      const tx = cx0 + cw * fx, tw = cw * fw, th = H * fh;
      c.fillRect(tx, top - th, tw, th + 6);
      c.beginPath();
      c.moveTo(tx - 2, top - th);
      c.lineTo(tx + tw / 2, top - th - H * 0.05);
      c.lineTo(tx + tw + 2, top - th);
      c.fill();
    }
  }

  function drawHell(dt, t) {
    const key = W + 'x' + H;
    if (!staticLayer || staticKey !== key) {
      staticLayer = buildHellStatic();
      staticKey = key;
    }
    ctx.drawImage(staticLayer, 0, 0);

    // Kor ve kıvılcımlar
    for (const p of parts) {
      p.y += p.vy * dt;
      p.x += Math.sin(p.ph + t * 2) * 10 * dt;
      if (p.y < -6) spawn(p, false);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x, p.y, p.r * 1.6, p.r * 1.6);
    }
    ctx.globalAlpha = 1;

    // Kaynayan lav şeridi
    const lh = H * 0.1;
    const lg = ctx.createLinearGradient(0, H - lh, 0, H);
    lg.addColorStop(0, '#ffb000');
    lg.addColorStop(0.35, '#ff4a1c');
    lg.addColorStop(1, '#5a0c02');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 12) {
      ctx.lineTo(x, H - lh + Math.sin(x * 0.03 + t * 2) * 3 + Math.sin(x * 0.011 - t) * 4);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // Ara sıra turuncu flaş
    nextFlash -= dt;
    if (nextFlash <= 0) { flash = 0.25; nextFlash = 6 + Math.random() * 6; }
    if (flash > 0) {
      ctx.fillStyle = 'rgba(255,120,30,' + flash.toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
      flash = Math.max(0, flash - dt * 1.5);
    }
  }

  // Derin deniz zemini: koyu yeşil-mor dikey degrade, bir kez çizilip kopyalanır.
  function buildDeepStatic() {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const c = off.getContext('2d');
    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#020807');
    sky.addColorStop(0.45, '#06231f');
    sky.addColorStop(0.8, '#120b30');
    sky.addColorStop(1, '#07051a');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);
    // Alttan gelen mor, uzak bir ışık (R'lyeh'in aşağıdan parıltısı)
    const glow = c.createRadialGradient(W * 0.5, H, 0, W * 0.5, H, H * 0.7);
    glow.addColorStop(0, 'rgba(109,40,217,0.22)');
    glow.addColorStop(1, 'rgba(109,40,217,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
    return off;
  }

  // Yavaşça kayan sis bantları: yumuşak, sinüslü kenarlı, yarı saydam.
  function drawFogBands(t) {
    for (let i = 0; i < 3; i++) {
      const yc = H * (0.25 + i * 0.25);
      const bh = H * 0.16;
      const rgb = i === 1 ? '109,40,217' : '63,191,143';
      const g = ctx.createLinearGradient(0, yc - bh, 0, yc + bh);
      g.addColorStop(0, 'rgba(' + rgb + ',0)');
      g.addColorStop(0.5, 'rgba(' + rgb + ',0.09)');
      g.addColorStop(1, 'rgba(' + rgb + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, yc - bh);
      for (let x = 0; x <= W; x += 32) {
        ctx.lineTo(x, yc - bh + Math.sin(x * 0.005 + t * 0.25 + i * 2) * bh * 0.3);
      }
      for (let x = W; x >= 0; x -= 32) {
        ctx.lineTo(x, yc + bh + Math.sin(x * 0.004 - t * 0.2 + i) * bh * 0.3);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawEyes(dt) {
    for (const e of eyes) {
      if (e.blink < 0) {
        e.wait -= dt;
        if (e.wait <= 0) e.blink = 0;
        continue;
      }
      e.blink += dt;
      const k = e.blink / 1.2;
      if (k >= 1) {
        e.blink = -1;
        e.wait = 7 + Math.random() * 9;
        continue;
      }
      const o = Math.sin(k * Math.PI); // açıklık: 0 -> 1 -> 0
      const ry = Math.max(0.4, 3.2 * o);
      // Hafif mor hale
      ctx.globalAlpha = 0.18 * o;
      ctx.fillStyle = '#8b5cf6';
      ctx.beginPath();
      ctx.ellipse(e.x, e.y, 16, ry * 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
      // İki parlak neon yeşil-sarı elips
      ctx.globalAlpha = 0.55 + 0.45 * o;
      ctx.fillStyle = '#d4ff9e';
      ctx.beginPath();
      ctx.ellipse(e.x - 6, e.y, 4, ry, 0, 0, Math.PI * 2);
      ctx.ellipse(e.x + 6, e.y, 4, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Alt kenarda 3 koyu dokunaç siluetı; quadraticCurveTo ile yavaşça sallanır.
  function drawTentacles(t) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(2,8,10,0.85)';
    for (let i = 0; i < 3; i++) {
      const x0 = W * (0.15 + i * 0.35);
      const sway = Math.sin(t * 0.6 + i * 1.7);
      ctx.lineWidth = 22 - i * 4;
      ctx.beginPath();
      ctx.moveTo(x0, H + 10);
      ctx.quadraticCurveTo(x0 + sway * 40, H - H * 0.09, x0 + Math.cos(t * 0.4 + i) * 22, H - H * 0.22);
      ctx.stroke();
    }
  }

  function drawDeep(dt, t) {
    const key = W + 'x' + H;
    if (!deepLayer || deepKey !== key) {
      deepLayer = buildDeepStatic();
      deepKey = key;
    }
    ctx.drawImage(deepLayer, 0, 0);
    drawFogBands(t);

    // Kabarcıklar: yeşil-beyaz halka çizgisi
    ctx.lineWidth = 1;
    for (const p of parts) {
      p.y += p.vy * dt;
      p.x += Math.sin(p.ph + t * 1.2) * 8 * dt;
      if (p.y < -6) spawnBubble(p, false);
      ctx.strokeStyle = 'rgba(' + p.c + ',' + p.a.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    drawTentacles(t);
    drawEyes(dt);
  }

  // ---- Steampunk: sepya zemin, tel-kafes dişliler, buhar bulutları, kıvılcım ----
  function seedSteam() {
    gears = [
      { x: W * 0.04, y: H * 0.08, r: 58, spd: 0.22, dir: 1, a: 0.22 },
      { x: W * 0.97, y: H * 0.14, r: 44, spd: 0.3, dir: -1, a: 0.2 },
      { x: W * 0.02, y: H * 0.94, r: 46, spd: 0.26, dir: -1, a: 0.2 },
      { x: W * 0.98, y: H * 0.9, r: 62, spd: 0.18, dir: 1, a: 0.22 },
      { x: W * 0.5, y: H * 0.02, r: 30, spd: 0.34, dir: 1, a: 0.14 },
    ];
    for (const g of gears) g.ang = Math.random() * 6;
    puffs = [];
    for (let i = 0; i < 14; i++) puffs.push(spawnPuff({}, true));
    sparks = [];
  }

  function spawnPuff(p, initial) {
    p.x = Math.random() * W;
    p.y = initial ? Math.random() * H : H + 20;
    p.vy = -(10 + Math.random() * 14);
    p.r = 20 + Math.random() * 40;
    p.a = 0.1 + Math.random() * 0.1;     // yarı saydam: içerik okunaklı kalsın
    p.life = initial ? Math.random() * 8 : 0;
    p.max = 8 + Math.random() * 6;
    p.ph = Math.random() * 6;
    return p;
  }

  // Sepya-kahve degrade zemin; bir kez çizilip kopyalanır.
  function buildSteamStatic() {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const c = off.getContext('2d');
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#1d1510');
    bg.addColorStop(0.5, '#2a1a0e');
    bg.addColorStop(1, '#120d0a');
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    // Alttan sıcak kehribar parıltı (gaz lambası)
    const glow = c.createRadialGradient(W * 0.5, H, 0, W * 0.5, H, H * 0.6);
    glow.addColorStop(0, 'rgba(255,179,71,0.14)');
    glow.addColorStop(1, 'rgba(255,179,71,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
    return off;
  }

  // Tel-kafes dişli: çerçeve, dişler, göbek ve kollar; yalnızca çizgi (dolgu yok).
  function buildGearSprite() {
    const S = 128;
    const off = document.createElement('canvas');
    off.width = S;
    off.height = S;
    const c = off.getContext('2d');
    const cx = S / 2, R = 44;
    c.strokeStyle = '#ffb347';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(cx, cx, R, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.arc(cx, cx, R - 8, 0, Math.PI * 2);
    c.stroke();
    for (let i = 0; i < 12; i++) {
      c.save();
      c.translate(cx, cx);
      c.rotate((i / 12) * Math.PI * 2);
      c.strokeRect(-4, -R - 8, 8, 10);
      c.restore();
    }
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      c.moveTo(cx + Math.cos(a) * 8, cx + Math.sin(a) * 8);
      c.lineTo(cx + Math.cos(a) * (R - 8), cx + Math.sin(a) * (R - 8));
    }
    c.stroke();
    c.beginPath();
    c.arc(cx, cx, 8, 0, Math.PI * 2);
    c.stroke();
    return off;
  }

  function drawSteam(dt, t) {
    const key = W + 'x' + H;
    if (!steamLayer || steamKey !== key) {
      steamLayer = buildSteamStatic();
      steamKey = key;
    }
    if (!gearSprite) gearSprite = buildGearSprite();
    ctx.drawImage(steamLayer, 0, 0);

    // Dişliler: yavaş ve zıt yönlü dönüş; her kare önbellekteki sprite kopyalanır
    for (const g of gears) {
      g.ang += g.spd * g.dir * dt;
      ctx.save();
      ctx.globalAlpha = g.a;
      ctx.translate(g.x, g.y);
      ctx.rotate(g.ang);
      ctx.drawImage(gearSprite, -g.r, -g.r, g.r * 2, g.r * 2);
      ctx.restore();
    }

    // Buhar bulutları: genişleyerek yükselir ve solar
    for (const p of puffs) {
      p.life += dt;
      p.y += p.vy * dt;
      p.x += Math.sin(p.ph + t * 0.5) * 6 * dt;
      p.r += 5 * dt;
      if (p.life >= p.max || p.y < -p.r) { spawnPuff(p, false); continue; }
      const fade = Math.sin((p.life / p.max) * Math.PI); // 0 -> 1 -> 0
      ctx.fillStyle = 'rgba(190,150,100,' + (p.a * fade).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ara sıra kehribar kıvılcım
    if (sparks.length < 8 && Math.random() < 0.04) {
      sparks.push({ x: Math.random() * W, y: H * (0.6 + Math.random() * 0.4), vy: -(30 + Math.random() * 40), life: 0.6 + Math.random() * 0.6 });
    }
    ctx.fillStyle = '#ffd89b';
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life -= dt;
      if (s.life <= 0) { sparks.splice(i, 1); continue; }
      s.y += s.vy * dt;
      ctx.globalAlpha = Math.min(1, s.life);
      ctx.fillRect(s.x, s.y, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  // ---- Cyberpunk: neon grid, ufuk parlaması, gökdelen siluet, glitch şeridi ----
  function seedCyber() {
    cyberParts = [];
    for (let i = 0; i < 18; i++) {
      cyberParts.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vy: -(12 + Math.random() * 22),
        s: Math.random() < 0.5 ? 1 : 2,
        c: Math.random() < 0.7 ? '#ff2a85' : '#00f0ff',
        a: 0.25 + Math.random() * 0.35,
      });
    }
    glitchNext = 2 + Math.random() * 1;
    glitchLeft = 0;
  }

  // Koyu mor-lacivert degrade ve ufuktaki soluk pembe parlama; bir kez çizilip kopyalanır.
  function buildCyberStatic() {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const c = off.getContext('2d');
    const y0 = H * CY_HORIZON;
    const sky = c.createLinearGradient(0, 0, 0, y0);
    sky.addColorStop(0, '#07060f');
    sky.addColorStop(1, '#1a0f3a');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, y0);
    const ground = c.createLinearGradient(0, y0, 0, H);
    ground.addColorStop(0, '#120a2a');
    ground.addColorStop(1, '#07060f');
    c.fillStyle = ground;
    c.fillRect(0, y0, W, H - y0);
    // Ufukta soluk pembe parlama bandı
    const glow = c.createRadialGradient(W * 0.5, y0, 0, W * 0.5, y0, W * 0.6);
    glow.addColorStop(0, 'rgba(255,42,133,0.28)');
    glow.addColorStop(1, 'rgba(255,42,133,0)');
    c.save();
    c.translate(0, y0);
    c.scale(1, 0.25);
    c.translate(0, -y0);
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
    c.restore();
    c.fillStyle = 'rgba(255,42,133,0.6)';
    c.fillRect(0, y0, W, 1);
    return off;
  }

  // Uzak gökdelen siluetleri (piksel bloklu); pencere noktalarının bazıları neon. Ayrı önbellek.
  function buildCyberSky() {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const c = off.getContext('2d');
    const y0 = H * CY_HORIZON;
    const n = 7;
    const cell = 6;
    const neon = ['#ff2a85', '#00f0ff', '#ffe600'];
    for (let i = 0; i < n; i++) {
      const bw = Math.round((W / n) * (0.7 + Math.random() * 0.5) / cell) * cell;
      const bx = Math.round((W * i) / n + Math.random() * (W / n) * 0.4);
      const bh = Math.round(H * (0.12 + Math.random() * 0.26) / cell) * cell;
      const top = y0 - bh;
      c.fillStyle = '#0c0920';
      c.fillRect(bx, top, bw, y0 - top);
      c.fillStyle = 'rgba(255,42,133,0.35)';
      c.fillRect(bx, top, bw, 1);
      // Tepede blok anten
      if (Math.random() < 0.5) {
        c.fillStyle = '#0c0920';
        c.fillRect(bx + Math.floor(bw / 2) - 2, top - cell, 4, cell);
      }
      // Pencereler: seyrek, bazıları neon
      for (let wy = top + cell; wy < y0 - cell; wy += cell * 2) {
        for (let wx = bx + cell; wx < bx + bw - cell; wx += cell * 2) {
          const r = Math.random();
          if (r < 0.1) {
            c.fillStyle = neon[Math.floor(Math.random() * neon.length)];
            c.globalAlpha = 0.55;
            c.fillRect(wx, wy, 2, 2);
          } else if (r < 0.16) {
            c.fillStyle = '#2a2350';
            c.globalAlpha = 0.6;
            c.fillRect(wx, wy, 2, 2);
          }
        }
      }
      c.globalAlpha = 1;
    }
    return off;
  }

  function drawCyber(dt, t) {
    const key = W + 'x' + H;
    if (!cyberLayer || cyberKey !== key) {
      cyberLayer = buildCyberStatic();
      cyberSky = buildCyberSky();
      cyberKey = key;
    }
    ctx.drawImage(cyberLayer, 0, 0);
    ctx.drawImage(cyberSky, 0, 0);

    const y0 = H * CY_HORIZON;
    const vx = W * 0.5;
    // Perspektif ızgara: dikey çizgiler ufuk noktasına yakınsar, yatay çizgiler aşağı kayar
    ctx.strokeStyle = '#00f0ff33';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -8; i <= 8; i++) {
      ctx.moveTo(vx, y0);
      ctx.lineTo(vx + i * W * 0.12, H);
    }
    const phase = (t * 0.35) % 1;
    for (let i = 0; i < 12; i++) {
      const p = (i + phase) / 12;
      if (p > 1) continue;
      const yl = y0 + (H - y0) * p * p;
      ctx.moveTo(0, yl);
      ctx.lineTo(W, yl);
    }
    ctx.stroke();

    // Yükselen az sayıda neon parçacık
    for (const p of cyberParts) {
      p.y += p.vy * dt;
      if (p.y < -4) { p.y = H + 4; p.x = Math.random() * W; }
      ctx.globalAlpha = p.a;
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x, p.y, p.s, p.s);
    }
    ctx.globalAlpha = 1;

    // Glitch: 2-3 sn'de bir 1-2 karelik yatay kayma şeridi
    if (glitchLeft > 0) {
      glitchLeft -= dt;
      const gy = glitchY, gh = glitchH;
      const dx = glitchDx;
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = glitchC;
      ctx.fillRect(0, gy, W, gh);
      ctx.globalAlpha = 1;
      ctx.drawImage(canvas, 0, gy, W, gh, dx, gy, W, gh);
    } else {
      glitchNext -= dt;
      if (glitchNext <= 0) {
        glitchY = Math.random() * H;
        glitchH = 3 + Math.floor(Math.random() * 5);
        glitchDx = (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 12);
        glitchC = Math.random() < 0.5 ? '#ff2a85' : '#ffe600';
        glitchLeft = 0.04 + Math.random() * 0.03;
        glitchNext = 2 + Math.random() * 1;
      }
    }
  }

  // ---- Yeni modlar ----
  // Yumuşak radyal leke: rgb başına bir kez çizilir; çizimde ölçeklenip kopyalanır.
  function glowSprite(rgb) {
    if (glowCache[rgb]) return glowCache[rgb];
    const S = 128;
    const off = document.createElement('canvas');
    off.width = S;
    off.height = S;
    const c = off.getContext('2d');
    const gr = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, 'rgba(' + rgb + ',1)');
    gr.addColorStop(0.5, 'rgba(' + rgb + ',0.45)');
    gr.addColorStop(1, 'rgba(' + rgb + ',0)');
    c.fillStyle = gr;
    c.fillRect(0, 0, S, S);
    glowCache[rgb] = off;
    return off;
  }

  // Leke çizer: (x,y) merkezli, rx/ry yarıçaplı. globalAlpha çağıran tarafından ayarlanır.
  function blot(sp, x, y, rx, ry) {
    ctx.drawImage(sp, x - rx, y - ry, rx * 2, ry * 2);
  }

  // Yanıp sönen sabit yıldız listesi; her yıldızın kendi fazı ve hızı var.
  function makeTwinkle(n, maxR, aMin, aMax, colors) {
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 0.5 + Math.random() * maxR,
        a: aMin + Math.random() * (aMax - aMin),
        sp: 0.6 + Math.random() * 1.6,
        ph: Math.random() * 6,
        c: colors[Math.floor(Math.random() * colors.length)],
      });
    }
    return out;
  }

  function drawTwinkle(list, t) {
    for (const s of list) {
      ctx.globalAlpha = s.a * (0.5 + 0.5 * Math.sin(t * s.sp + s.ph));
      ctx.fillStyle = s.c;
      ctx.fillRect(s.x, s.y, s.r * 2, s.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  // Yavaş kayan bulut lekesi: sağa doğru süzülür, ekrandan çıkınca soldan döner.
  function makeBlob(rgb, y, speed, alpha) {
    const rx = Math.max(120, W * (0.1 + Math.random() * 0.1));
    return { x: Math.random() * (W + 2 * rx) - rx, y: y, rx: rx, ry: rx * 0.42, vx: speed, a: alpha, img: glowSprite(rgb) };
  }

  function stepBlobs(dt) {
    for (const b of blobs) {
      b.x += b.vx * dt;
      if (b.x - b.rx > W) b.x = -b.rx;
      ctx.globalAlpha = b.a;
      blot(b.img, b.x, b.y, b.rx, b.ry);
    }
    ctx.globalAlpha = 1;
  }

  // Yükselen küçük parıltılar (altın kıvılcım / toz).
  function spawnSpark(p, initial) {
    p.x = Math.random() * W;
    p.y = initial ? Math.random() * H : H + 6;
    p.vy = -(12 + Math.random() * 26);
    p.r = 0.8 + Math.random() * 1.2;
    p.ph = Math.random() * 6;
    p.a = 0.35 + Math.random() * 0.5;
    return p;
  }

  function drawSparks(dt, t, color) {
    ctx.fillStyle = color;
    for (const p of parts) {
      p.y += p.vy * dt;
      p.x += Math.sin(p.ph + t) * 8 * dt;
      if (p.y < -6) spawnSpark(p, false);
      ctx.globalAlpha = p.a;
      ctx.fillRect(p.x, p.y, p.r * 2, p.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  // Taç yaprağı: yavaş düşer, yana sallanır, dönerek süzülür.
  function spawnPetal(p, initial) {
    p.x = Math.random() * W;
    p.y = initial ? Math.random() * H : -12;
    p.vy = 16 + Math.random() * 22;
    p.r = 4 + Math.random() * 4;
    p.ph = Math.random() * 6;
    p.rot = Math.random() * 6;
    p.spin = (Math.random() - 0.5) * 1.6;
    const pal = ['#ff8fb8', '#ffc2da', '#ffa6c9'];
    p.c = pal[Math.floor(Math.random() * pal.length)];
    return p;
  }

  // Mercan/aqua kabarcık: yükselir, hafif salınır.
  function spawnReef(p, initial) {
    p.x = Math.random() * W;
    p.y = initial ? Math.random() * H : H + 8;
    p.vy = -(10 + Math.random() * 22);
    p.r = 1.2 + Math.random() * 3;
    p.ph = Math.random() * 6;
    p.a = 0.25 + Math.random() * 0.3;
    p.c = Math.random() < 0.6 ? '#2fd6c4' : '#ff7a6b';
    return p;
  }

  // Çöl kumu zerreciği: yatay sürüklenir, ekrandan çıkınca soldan girer.
  function spawnDust(p, initial) {
    p.x = initial ? Math.random() * W : -4;
    p.y = Math.random() * H;
    p.vx = 40 + Math.random() * 60;
    p.r = 0.6 + Math.random() * 1.0;
    p.a = 0.3 + Math.random() * 0.3;
    p.ph = Math.random() * 6;
    p.c = Math.random() < 0.5 ? '#f0a63a' : '#ffd28a';
    return p;
  }

  // Kod yağmuru sütunu: başı aşağı iner, arkasında soluk iz kalır.
  function rainReset(c, initial) {
    c.y = initial ? Math.random() * H : -Math.random() * H * 0.4;
    c.vy = 28 + Math.random() * 36;
    c.len = 5 + Math.floor(Math.random() * 5);
  }

  function seedRain() {
    const n = Math.min(70, Math.max(1, Math.floor(W / RAIN_CELL)));
    const step = W / n;
    for (let i = 0; i < n; i++) {
      const c = { x: i * step + Math.random() * step * 0.5, y: 0, vy: 0, len: 0 };
      rainReset(c, true);
      rainCols.push(c);
    }
  }

  // Durum sıfırlama + modun başlangıç parçacıkları.
  function seedNew() {
    twinkle = [];
    rainCols = [];
    blobs = [];
    beam = null;
    beamNext = 6;
    shoot = null;
    shootNext = 4 + Math.random() * 6;
    heat = [];
    if (mode === 'moon') {
      twinkle = makeTwinkle(45, 1.2, 0.35, 0.85, ['#e8eefb', '#cfd8ee']);
    } else if (mode === 'petals') {
      for (let i = 0; i < 40; i++) parts.push(spawnPetal({}, true));
    } else if (mode === 'reef') {
      for (let i = 0; i < 50; i++) parts.push(spawnReef({}, true));
    } else if (mode === 'dust') {
      twinkle = makeTwinkle(15, 1.2, 0.3, 0.7, ['#fff3dc']);
      for (let i = 0; i < 60; i++) parts.push(spawnDust({}, true));
    } else if (mode === 'rain') {
      seedRain();
    } else if (mode === 'goldcloud') {
      for (let i = 0; i < 7; i++) blobs.push(makeBlob('255,160,60', H * (0.1 + Math.random() * 0.8), 6 + Math.random() * 8, 0.13));
      for (let i = 0; i < 40; i++) parts.push(spawnSpark({}, true));
    } else if (mode === 'stars') {
      twinkle = makeTwinkle(80, 1.6, 0.4, 1.0, ['#ffffff', '#e6fffb', '#7ff6ea', '#9fe9ff']);
    } else if (mode === 'cloud') {
      const rows = [[0.18, 9, 0.2], [0.45, 14, 0.15], [0.75, 20, 0.11]];
      for (const [fy, sp, a] of rows) {
        for (let i = 0; i < 4; i++) blobs.push(makeBlob('255,255,255', H * (fy + (Math.random() - 0.5) * 0.08), sp, a));
      }
      for (let i = 0; i < 40; i++) parts.push(spawnSpark({}, true));
    } else if (mode === 'cosmos') {
      twinkle = makeTwinkle(70, 1.5, 0.35, 0.95, ['#eef0ff', '#9aa3d8', '#7aa2ff']);
    } else if (mode === 'sandstorm') {
      heat = [{ y: H * 0.22, h: 26, ph: 0 }, { y: H * 0.52, h: 34, ph: 2 }, { y: H * 0.78, h: 22, ph: 4 }];
      for (let i = 0; i < 70; i++) parts.push(spawnGrain({}, true));
    } else if (mode === 'hyperspace') {
      for (let i = 0; i < 80; i++) parts.push(spawnStar({}, true));
    } else if (mode === 'embers') {
      for (let i = 0; i < 60; i++) parts.push(spawnEmber({}, true));
    } else if (mode === 'fireflies') {
      for (let i = 0; i < 26; i++) parts.push(spawnFirefly({}, true));
      for (let i = 0; i < 30; i++) parts.push(spawnLeaf({}, true));
    } else if (mode === 'miamiglow') {
      miamiT = 0;
      twinkle = makeTwinkle(36, 1.4, 0.45, 1.0, ['#eef7ff', '#2bf0ff', '#ff4fd8']);
    } else if (mode === 'embersmoke') {
      for (let i = 0; i < 10; i++) parts.push(spawnFireSpark({}, true));
      for (let i = 0; i < 5; i++) parts.push(spawnFireSmoke({}, true));
    }
  }

  // Miami: gece safhasında (48 sn döngü, CSS keyframes ile aynı oranlar) yavaş yanıp sönen az sayıda neon yıldız.
  // Dökme yağmur/kar YOK. Zamanlama CSS'e yaklaşık bağlıdır (her ikisi tema seçiminde başlar).
  const MIAMI_CYCLE = 48;
  let miamiT = 0;
  // Gece yoğunluğu 0..1: %0-35 gün batımı (0), %35-50 geçiş, %50-85 gece (1), %85-100 geçiş.
  function miamiNight(t) {
    const p = (t % MIAMI_CYCLE) / MIAMI_CYCLE;
    if (p < 0.35) return 0;
    if (p < 0.5) return (p - 0.35) / 0.15;
    if (p < 0.85) return 1;
    return (1 - p) / 0.15;
  }
  function drawMiamiGlow(dt) {
    miamiT += dt;
    const k = miamiNight(miamiT);
    if (k <= 0) return;
    for (const s of twinkle) {
      ctx.globalAlpha = k * s.a * (0.45 + 0.55 * Math.sin(miamiT * s.sp * 0.35 + s.ph));
      ctx.fillStyle = s.c;
      ctx.fillRect(s.x, s.y, s.r * 2, s.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  // Ay ışığı: seyrek gümüş yıldızlar + sağ üstte yumuşak ay parlaması.
  function drawMoon(dt, t) {
    const m = Math.min(W, H);
    ctx.globalAlpha = 0.5;
    blot(glowSprite('184,199,234'), W * 0.86, H * 0.14, m * 0.2, m * 0.2);
    ctx.globalAlpha = 0.2;
    blot(glowSprite('127,155,214'), W * 0.86, H * 0.14, m * 0.5, m * 0.5);
    drawTwinkle(twinkle, t);
  }

  // Taç yaprakları: yavaş düşer, sallanır ve döner.
  function drawPetals(dt, t) {
    for (const p of parts) {
      p.y += p.vy * dt;
      p.x += Math.sin(p.ph + t * 0.9) * 14 * dt;
      p.rot += p.spin * dt;
      if (p.y > H + 12) spawnPetal(p, false);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // Mercan resifi: üstten yavaş kayan 3 ışık huzmesi + yükselen mercan/aqua kabarcıklar.
  function drawReef(dt, t) {
    for (let i = 0; i < 3; i++) {
      const x0 = W * (0.15 + i * 0.32) + Math.sin(t * 0.15 + i * 2) * W * 0.05;
      const w = W * 0.09;
      ctx.fillStyle = 'rgba(47,214,196,' + (0.05 + 0.02 * Math.sin(t * 0.4 + i)).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0 + w, 0);
      ctx.lineTo(x0 + w * 3.2, H);
      ctx.lineTo(x0 + w * 2.2, H);
      ctx.closePath();
      ctx.fill();
    }
    for (const p of parts) {
      p.y += p.vy * dt;
      p.x += Math.sin(p.ph + t * 1.2) * 8 * dt;
      if (p.y < -6) spawnReef(p, false);
      ctx.globalAlpha = p.a;
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Çöl vahası: sıcak kum zerrecikleri yatay sürüklenir + seyrek yıldız.
  function drawDust(dt, t) {
    drawTwinkle(twinkle, t);
    for (const p of parts) {
      p.x += p.vx * dt;
      p.y += Math.sin(p.ph + t) * 6 * dt;
      if (p.x > W + 4) spawnDust(p, false);
      ctx.globalAlpha = p.a;
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x, p.y, p.r * 2, p.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  // Kod yağmuru: yeşil harf sütunları, yavaş ve soluk; her karede rastgele karakter.
  function drawRain(dt) {
    ctx.font = '14px Consolas, "Courier New", monospace';
    for (const c of rainCols) {
      c.y += c.vy * dt;
      if (c.y - c.len * RAIN_CELL > H) rainReset(c, false);
      for (let k = 0; k < c.len; k++) {
        const yy = c.y - k * RAIN_CELL;
        if (yy < 0 || yy > H) continue;
        ctx.fillStyle = k === 0 ? '#c8ffd8' : '#39ff7a';
        ctx.globalAlpha = k === 0 ? 0.8 : 0.45 * (1 - k / c.len) + 0.05;
        ctx.fillText(RAIN_CH.charAt(Math.floor(Math.random() * RAIN_CH.length)), c.x, yy);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Altın bulutlar: sıcak turuncu-altın lekeler yavaşça kayar, üstte altın kıvılcımlar yükselir.
  function drawGoldCloud(dt, t) {
    stepBlobs(dt);
    drawSparks(dt, t, '#ffd166');
  }

  // Kutup ışığı yıldızları: soğuk beyaz/turkuaz kırpışma.
  function drawStars(dt, t) {
    drawTwinkle(twinkle, t);
  }

  // Semavi: beyaz yumuşak bulut katmanları, altın toz, ara sıra ince ışık huzmesi.
  function drawCloud(dt, t) {
    stepBlobs(dt);
    drawSparks(dt, t, '#f4c95d');
    beamNext -= dt;
    if (!beam && beamNext <= 0) {
      beam = { x: W * (0.2 + Math.random() * 0.6), life: 0, max: 5 };
      beamNext = 8 + Math.random() * 6;
    }
    if (beam) {
      beam.life += dt;
      if (beam.life >= beam.max) {
        beam = null;
      } else {
        const k = Math.sin((beam.life / beam.max) * Math.PI) * 0.07;
        const x = beam.x, w = W * 0.05, dx = W * 0.16;
        ctx.fillStyle = 'rgba(255,241,184,' + k.toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + w, 0);
        ctx.lineTo(x + w - dx, H);
        ctx.lineTo(x - dx, H);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Kayan yıldız: nadir, tek seferde bir tane; kuyruklu kısa çizgi, solarak söner.
  function drawShoot(dt) {
    if (!shoot) {
      shootNext -= dt;
      if (shootNext <= 0) {
        shoot = { x: Math.random() * W * 0.7, y: Math.random() * H * 0.3, vx: W * 0.55, vy: H * 0.3, life: 0, max: 0.9 };
        shootNext = 8 + Math.random() * 8;
      }
      return;
    }
    shoot.life += dt;
    if (shoot.life >= shoot.max) { shoot = null; return; }
    const hx = shoot.x + shoot.vx * shoot.life;
    const hy = shoot.y + shoot.vy * shoot.life;
    ctx.globalAlpha = 1 - shoot.life / shoot.max;
    ctx.strokeStyle = '#eef0ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(hx - shoot.vx * 0.12, hy - shoot.vy * 0.12);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Kozmik: yıldız kırpışması + soluk nebula lekeleri + ara sıra kayan yıldız.
  function drawCosmos(dt, t) {
    const m = Math.max(W, H);
    ctx.globalAlpha = 0.1;
    blot(glowSprite('122,162,255'), W * 0.22, H * 0.3, m * 0.3, m * 0.2);
    ctx.globalAlpha = 0.09;
    blot(glowSprite('199,125,255'), W * 0.8, H * 0.65, m * 0.3, m * 0.22);
    ctx.globalAlpha = 0.05;
    blot(glowSprite('255,211,110'), W * 0.55, H * 0.08, m * 0.2, m * 0.12);
    ctx.globalAlpha = 1;
    drawTwinkle(twinkle, t);
    drawShoot(dt);
  }

  // Çöl kum tanesi: güçlü yatay rüzgârla savrulur, ekrandan çıkınca soldan yeniden girer.
  function spawnGrain(p, initial) {
    p.x = initial ? Math.random() * W : -4;
    p.y = Math.random() * H;
    p.vx = 160 + Math.random() * 200;
    p.r = 0.5 + Math.random() * 1.2;
    p.a = 0.25 + Math.random() * 0.4;
    p.ph = Math.random() * 6;
    const pal = ['#e07a3c', '#f4cf7a', '#c9a27a'];
    p.c = pal[Math.floor(Math.random() * pal.length)];
    return p;
  }

  // Çöl gezegeni: gökte iki soluk ay (sabit), yatay kum fırtınası, üç yarı saydam ısı titremesi şeridi.
  function drawSandstorm(dt, t) {
    const m = Math.min(W, H);
    // Birinci ay: sağ üstte, sıcak gümüş
    ctx.globalAlpha = 0.16;
    blot(glowSprite('255,240,220'), W * 0.84, H * 0.13, m * 0.2, m * 0.2);
    ctx.globalAlpha = 0.5;
    blot(glowSprite('232,226,210'), W * 0.84, H * 0.13, m * 0.05, m * 0.05);
    // İkinci ay: solda ve daha küçük, soluk mavi
    ctx.globalAlpha = 0.12;
    blot(glowSprite('143,169,230'), W * 0.66, H * 0.22, m * 0.13, m * 0.13);
    ctx.globalAlpha = 0.4;
    blot(glowSprite('201,216,255'), W * 0.66, H * 0.22, m * 0.03, m * 0.03);
    ctx.globalAlpha = 1;
    // Isı titremesi: yavaşça yukarı-aşağı süzülen yarı saydam şeritler
    for (const b of heat) {
      const y = b.y + Math.sin(t * 0.6 + b.ph) * 6;
      ctx.fillStyle = 'rgba(255,190,110,' + (0.03 + 0.02 * Math.sin(t * 0.9 + b.ph)).toFixed(3) + ')';
      ctx.fillRect(0, y, W, b.h);
    }
    // Kum taneleri
    for (const p of parts) {
      p.x += p.vx * dt;
      p.y += Math.sin(p.ph + t * 2) * 10 * dt;
      if (p.x > W + 4) spawnGrain(p, false);
      ctx.globalAlpha = p.a;
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x, p.y, p.r * 2, p.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  // Galaksi ışık çizgisi: merkezden dışa doğru, yavaşça hızlanarak süzülür; yanıp sönme yok.
  function spawnStar(p, initial) {
    p.ang = Math.random() * Math.PI * 2;
    p.d = initial ? Math.random() * Math.hypot(W, H) * 0.5 : Math.random() * 15;
    const k = Math.random();
    p.c = k < 0.6 ? '#7fd8ff' : (k < 0.8 ? '#ffc53d' : '#ff6b5e');
    return p;
  }

  // Galaksi: ortada soluk neon mavi merkez, dışarı akan ışık çizgileri (sıcak sarı-kırmızı ile dengeli).
  function drawHyperspace(dt) {
    const cx = W / 2, cy = H / 2, R = Math.hypot(W, H) / 2;
    ctx.globalAlpha = 0.12;
    blot(glowSprite('53,200,255'), cx, cy, R * 0.35, R * 0.35);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.2;
    for (const p of parts) {
      p.d += (8 + p.d * 0.9) * dt;
      if (p.d > R) spawnStar(p, false);
      const cos = Math.cos(p.ang), sin = Math.sin(p.ang);
      const x = cx + cos * p.d, y = cy + sin * p.d;
      const len = Math.min(60, 2 + p.d * 0.06);
      ctx.globalAlpha = Math.min(1, p.d / (R * 0.35)) * 0.85;
      ctx.strokeStyle = p.c;
      ctx.beginPath();
      ctx.moveTo(x - cos * len, y - sin * len);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Ultima Diyarı: yukarı süzülen kor kıvılcımları (altın-turuncu, hafif salınımlı), alttan mum ışığı.
  const EMBER_COLORS = ['#ffb347', '#ff7a2e', '#f4d27a'];
  function spawnEmber(p, initial) {
    p.x = Math.random() * W;
    p.y = initial ? Math.random() * H : H + 6;
    p.vy = -(14 + Math.random() * 30);
    p.r = 0.7 + Math.random() * 1.3;
    p.ph = Math.random() * 6;
    p.a = 0.4 + Math.random() * 0.5;
    p.c = EMBER_COLORS[Math.floor(Math.random() * EMBER_COLORS.length)];
    return p;
  }
  function drawEmbers(dt, t) {
    // Alt orta: sıcak mum ışığı (yumuşak, sabit)
    ctx.globalAlpha = 0.10;
    blot(glowSprite('212,160,68'), W * 0.5, H * 1.02, W * 0.55, H * 0.3);
    ctx.globalAlpha = 1;
    for (const p of parts) {
      p.y += p.vy * dt;
      p.x += Math.sin(p.ph + t * 1.3) * 6 * dt;
      if (p.y < -6) spawnEmber(p, false);
      ctx.globalAlpha = p.a * (0.75 + 0.25 * Math.sin(t * 4 + p.ph));
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x, p.y, p.r * 2, p.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  // Ghetto: varil ateşi. Kıvılcım (1-2 px keskin kare, yukarı süzülür, salınır) ve duman (önceden hazır
  // radyal sprite, yavaş büyür ve soğur). Toplam 10 + 5 = 15 parça (≤30). Düşük kalitede data-gfx ile kapanır.
  const SMOKE_WARM = '94,82,75';  // #5e524b: varile yakın sıcak is
  const SMOKE_COLD = '56,63,75';  // #383f4b: yukarıda soğuk gece dumanı
  function spawnFireSpark(p, initial) {
    p.kind = 's';
    p.bx = W * (0.88 + Math.random() * 0.08);  // pencerenin sağ-alt bölgesi
    p.by = H * (0.9 + Math.random() * 0.07);
    p.vy = 12 + Math.random() * 16;            // 12-28 px/sn
    p.amp = 4 + Math.random() * 4;             // yatay salınım ±4-8 px
    p.ph = Math.random() * 6;
    p.sz = Math.random() < 0.5 ? 1 : 2;
    p.life = 1.2 + Math.random() * 1.4;        // 1.2-2.6 sn
    p.age = initial ? Math.random() * p.life : 0;
    return p;
  }
  function spawnFireSmoke(p, initial) {
    p.kind = 'm';
    p.bx = W * (0.86 + Math.random() * 0.1);
    p.by = H * (0.84 + Math.random() * 0.06);
    p.vy = 6 + Math.random() * 6;              // 6-12 px/sn
    p.drift = 3 + Math.random() * 3;           // rüzgâr +3-6 px/sn
    p.ph = Math.random() * 6;
    p.life = 3.5 + Math.random() * 2;          // 3.5-5.5 sn
    p.age = initial ? Math.random() * p.life : 0;
    return p;
  }
  function drawEmbersmoke(dt) {
    for (const p of parts) {
      p.age += dt;
      if (p.age >= p.life) {
        if (p.kind === 's') spawnFireSpark(p, false); else spawnFireSmoke(p, false);
        continue;
      }
      const u = p.age / p.life;
      const x0 = p.bx;
      const y = p.by - p.vy * p.age;
      if (p.kind === 's') {
        const x = x0 + Math.sin(p.age * 3 + p.ph) * p.amp;
        ctx.globalAlpha = 0.85 * (1 - u);
        ctx.fillStyle = u < 0.2 ? '#ffe28a' : (u < 0.6 ? '#f08a38' : '#b84a1e');
        ctx.fillRect(Math.round(x), Math.round(y), p.sz, p.sz);
      } else {
        const x = x0 + p.drift * p.age + Math.sin(p.age * 0.9 + p.ph) * 3;
        const r = 6 + 10 * u;                  // 6 -> 16 px yumuşak öbek
        ctx.globalAlpha = 0.24 * Math.sin(Math.PI * u); // tepe en fazla 0.24
        blot(glowSprite(u < 0.5 ? SMOKE_WARM : SMOKE_COLD), x, y, r, r);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Orta Dünya: ateş böcekleri (sıcak sarı, yumuşak nabız atan, yavaş süzülen noktalar) ve düşen yapraklar.
  // Tek parts dizisi: p.leaf ayırır. Toplam 26 + 30 = 56 parça (≤70).
  const FIREFLY_RGB = '255,214,120';
  const LEAF_COLORS = ['#6bbf73', '#4f9a5c', '#c4933f', '#d9a74a'];
  function spawnFirefly(p, initial) {
    p.leaf = false;
    p.x = Math.random() * W;
    p.y = Math.random() * H;
    p.vx = (Math.random() - 0.5) * 12;
    p.vy = (Math.random() - 0.5) * 8;
    p.r = 5 + Math.random() * 5;       // glow yarıçapı (px)
    p.ph = Math.random() * 6;
    p.fq = 0.8 + Math.random() * 0.8;  // nabız hızı
    return p;
  }
  function spawnLeaf(p, initial) {
    p.leaf = true;
    p.x = Math.random() * W;
    p.y = initial ? Math.random() * H : -12;
    p.vy = 14 + Math.random() * 18;
    p.r = 3 + Math.random() * 2.5;
    p.ph = Math.random() * 6;
    p.rot = Math.random() * 6;
    p.spin = (Math.random() - 0.5) * 1.2;
    p.c = LEAF_COLORS[Math.floor(Math.random() * LEAF_COLORS.length)];
    return p;
  }
  function drawFireflies(dt, t) {
    // Alt orta: çok soluk vadi ışığı (sabit)
    ctx.globalAlpha = 0.07;
    blot(glowSprite('214,167,74'), W * 0.5, H * 1.02, W * 0.6, H * 0.3);
    for (const p of parts) {
      if (p.leaf) {
        // Düşen yaprak: yavaş iner, yana salınır, dönerek süzülür
        p.y += p.vy * dt;
        p.x += Math.sin(p.ph + t * 0.8) * 18 * dt;
        p.rot += p.spin * dt;
        if (p.y > H + 12) spawnLeaf(p, false);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r, p.r * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        // Ateş böceği: yavaş süzülür, kenardan çıkınca karşı kenardan girer; parlaklık yumuşak nabız atar
        p.x += (p.vx + Math.sin(p.ph + t * 0.4) * 4) * dt;
        p.y += (p.vy + Math.cos(p.ph + t * 0.3) * 3) * dt;
        if (p.x < -10) p.x = W + 10; else if (p.x > W + 10) p.x = -10;
        if (p.y < -10) p.y = H + 10; else if (p.y > H + 10) p.y = -10;
        const pulse = Math.pow(Math.max(0, Math.sin(t * p.fq + p.ph)), 3);
        ctx.globalAlpha = 0.12 + 0.6 * pulse;
        blot(glowSprite(FIREFLY_RGB), p.x, p.y, p.r, p.r);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Mod çizimi: döngü karesi ve azaltılmış hareketteki tek kare bu zinciri kullanır.
  function drawMode(dt, t) {
    if (mode === 'snow') drawSnow(dt, t);
    else if (mode === 'hell') drawHell(dt, t);
    else if (mode === 'deep') drawDeep(dt, t);
    else if (mode === 'steam') drawSteam(dt, t);
    else if (mode === 'cyber') drawCyber(dt, t);
    else if (mode === 'moon') drawMoon(dt, t);
    else if (mode === 'petals') drawPetals(dt, t);
    else if (mode === 'reef') drawReef(dt, t);
    else if (mode === 'dust') drawDust(dt, t);
    else if (mode === 'rain') drawRain(dt);
    else if (mode === 'goldcloud') drawGoldCloud(dt, t);
    else if (mode === 'stars') drawStars(dt, t);
    else if (mode === 'cloud') drawCloud(dt, t);
    else if (mode === 'cosmos') drawCosmos(dt, t);
    else if (mode === 'sandstorm') drawSandstorm(dt, t);
    else if (mode === 'hyperspace') drawHyperspace(dt);
    else if (mode === 'embers') drawEmbers(dt, t);
    else if (mode === 'fireflies') drawFireflies(dt, t);
    else if (mode === 'miamiglow') drawMiamiGlow(dt);
    else if (mode === 'embersmoke') drawEmbersmoke(dt);
  }

  // Azaltılmış hareket: hareketli modlar yerine tek sabit kare çizilir (zaman ilerlemez).
  function drawStill() {
    if (!isStill()) return;
    ctx.clearRect(0, 0, W, H);
    drawMode(0, clock);
  }

  function shouldRun() {
    return effectiveMode() !== 'none' && !paused && !userPaused && !layerPaused && !document.hidden && !isStill();
  }

  function ensureLoop() {
    if (!raf && shouldRun()) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }

  function frame(now) {
    raf = 0;
    if (!shouldRun()) return;
    raf = requestAnimationFrame(frame);
    if (now - last < 33) return; // ~30 fps
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.033;
    last = now;
    clock += dt;
    ctx.clearRect(0, 0, W, H);
    drawMode(dt, clock);
  }

  function applyVisibility() {
    canvas.style.display = effectiveMode() === 'none' ? 'none' : 'block';
  }

  // Piksel sahneli temada (--pk-sahne) kendi zeminini boyayan efektler sahneyi örtmesin.
  const SAHNE_FX = { hell: 'embers', deep: 'none', steam: 'none', cyber: 'none' };
  const sahneli = () => !!getComputedStyle(document.documentElement).getPropertyValue('--pk-sahne').trim();

  function setMode(m) {
    mode = SAHNE_FX[m] && sahneli() ? SAHNE_FX[m] : m;
    applyVisibility();
    seed();
    drawStill();
    ensureLoop();
  }

  function setPaused(p) {
    paused = !!p;
    ensureLoop();
  }

  // Düzen: katman dondurma. Donmuş katman son karesinde kalır, döngü durur.
  function setLayerPaused(p) {
    layerPaused = !!p;
    ensureLoop();
  }

  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', ensureLoop);
  if (reduceMq && reduceMq.addEventListener) {
    reduceMq.addEventListener('change', () => { applyVisibility(); drawStill(); ensureLoop(); });
  }
  resize();
  function setUserPaused(p) { userPaused = !!p; ensureLoop(); }
  // Kalite ya da hareket tercihi değişince canvas görünürlüğünü ve döngüyü yeniden değerlendirir.
  function refresh() {
    applyVisibility();
    drawStill();
    ensureLoop();
  }

  g.FX = { setMode, setPaused, setUserPaused, setLayerPaused, refresh };
})(window);
