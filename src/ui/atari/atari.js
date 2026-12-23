'use strict';
// Gece otoyolu penceresi: ana menü, oyun, sonuç, rıza ve skor tablosu.
// Güvenlik: HTML metni dizgeden üretilmez; tüm metinler textContent. Satır içi script ve olay işleyici YOK.
// Bağımlılıklar (window üzerinden): DCAtariGame (atari-game-utils.js), DCAtariArt (atari-art.js),
// dc.atari (atari-preload.js; sözleşme B). dc.atari yoksa oyun yerel çalışır, skor gönderilmez.
(function () {
  'use strict';

  const G = window.DCAtariGame || null;
  const A = window.DCAtariArt || null;
  const API = (window.dc && window.dc.atari) || null;
  const DATA = API && API.data ? API.data : null;

  const WIDTH = 160;
  const HEIGHT = 120;
  const CALM_MS = 1000 / 30;   // "animasyonları durdur": 30 fps üst sınır
  const FULL_MS = 1000 / 60;   // normal: 60 fps üst sınır
  const SEED_IDLE = 20260101;  // ana menü arka plan kareleri

  const $ = function (id) { return document.getElementById(id); };
  const canvas = $('game');
  const ctx = canvas && canvas.getContext ? canvas.getContext('2d', { alpha: false }) : null;
  const PANELS = { title: $('vTitle'), over: $('vOver'), consent: $('vConsent'), scores: $('vScores') };

  let view = 'title';       // title | playing | over | consent | scores
  let backView = 'title';   // skor tablosundan dönülecek ekran
  let game = null;
  let raf = 0;
  let loopOn = false;
  let lastTs = 0;
  let calmFlag = false;
  let paused = false;
  let heldL = false;
  let heldR = false;
  let tapL = false;
  let tapR = false;
  let token = 0;            // her yeni oyunda artar; eski asenkron sonuçlar yok sayılır
  let pending = null;       // rıza bekleyen sonuç: { score, dur, tk }
  let overIsNew = false;
  const hudLast = {};       // HUD: yalnız değişen metin yazılır

  // ---------- Yardımcılar ----------
  function isCalm() {
    let v = null;
    try { v = localStorage.getItem('dc.anim.off'); } catch (e) { v = null; }
    if (v === '1' || v === 'true') return true;
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function isTyping(t) {
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || !!t.isContentEditable);
  }

  function cell(cls, text) {
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    return s;
  }

  function clearChildren(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  // Skor binlik noktayla yazılır (12.345): uzun sayılar bir bakışta okunur.
  function fmt(n) {
    return String(Math.max(0, Math.floor(Number(n) || 0))).replace(/\B(?=(\d{3})+$)/g, '.');
  }

  function setStatus(text) {
    $('overStatus').textContent = text;
  }

  function statusText(r) {
    if (!r || !r.ok) return tr('Gönderilemedi');
    if (r.sent) return tr('Skor tabloda #') + r.rank;
    if (r.reason === 'consent' || r.reason === 'offline' || r.reason === 'unconfigured') return tr('Yerel rekor');
    return tr('Gönderilemedi');
  }

  // ---------- Ekran geçişleri ----------
  function setView(name) {
    view = name;
    for (const k of Object.keys(PANELS)) {
      if (PANELS[k]) PANELS[k].hidden = k !== name;
    }
    const hud = $('hud');
    if (hud) hud.hidden = name !== 'playing';
    // Skor tablosunda arka plan yalnız manzara: araba düğmelerin arkasında kesik görünmez.
    if (name !== 'playing') draw();
    // Güç LED'i her ekranda (menü, oyun sonu, rıza, skor) yanık kalır.
    const led = $('led');
    if (led) led.className = 'led on';
    focusFirst(name);
  }

  function focusFirst(name) {
    let el = null;
    if (name === 'consent') {
      el = $('nameBox').hidden ? PANELS.consent.querySelector('button[data-act="yes"]') : $('nameIn');
    } else if (name === 'scores') {
      el = $('scoreList');
    } else if (PANELS[name]) {
      el = PANELS[name].querySelector('button');
    }
    if (el && el.focus) el.focus();
    markSelected(el);
  }

  // Seçili düğme sınıfla da işaretlenir: pencere odağı başka yerdeyken menü imleci kaybolmaz.
  function markSelected(el) {
    for (const b of document.querySelectorAll('.mi.sel')) b.classList.remove('sel');
    if (el && el.classList && el.classList.contains('mi')) el.classList.add('sel');
  }

  function moveFocus(dir) {
    const panel = PANELS[view];
    if (!panel) return;
    const items = Array.prototype.filter.call(panel.querySelectorAll('button, input'), function (el) {
      return !el.closest('[hidden]');
    });
    if (!items.length) return;
    let i = items.indexOf(document.activeElement);
    i = i < 0 ? 0 : (i + dir + items.length) % items.length;
    items[i].focus();
    markSelected(items[i]);
  }

  function closeWindow() {
    if (API && typeof API.close === 'function') API.close();
    else window.close();
  }

  function goBack() {
    setView(backView === 'over' ? 'over' : 'title');
    if (view === 'title') refreshBest();
  }

  // ---------- Çizim, ölçek, döngü ----------
  function fitCanvas() {
    if (!canvas) return;
    const scr = $('screen');
    const w = scr && scr.clientWidth ? scr.clientWidth : 480;
    const h = scr && scr.clientHeight ? scr.clientHeight : 360;
    const s = Math.max(1, Math.floor(Math.min(w / WIDTH, h / HEIGHT)));
    canvas.style.width = (WIDTH * s) + 'px';
    canvas.style.height = (HEIGHT * s) + 'px';
    if (ctx) ctx.imageSmoothingEnabled = false;
  }

  function draw() {
    if (!ctx || !A || !game) return;
    const snap = game.snapshot();
    A.drawFrame(ctx, snap, game.state.t, { calm: calmFlag, scenery: view === 'scores', noMoon: view !== 'playing' });
    if (view === 'playing') drawHud(snap);
  }

  function hudText(id, text) {
    if (hudLast[id] === text) return;
    hudLast[id] = text;
    const el = $(id);
    if (el) el.textContent = text;
  }

  // Ekran üstü gösterge: skor, yol hızından türetilen km/sa (60..150 px/sn -> 84..210), etkin kombo çarpanı.
  function drawHud(snap) {
    const last = game.state.lastNearT;
    const live = last !== null && snap.t - last <= G.COMBO_WINDOW;
    const mult = live ? Math.max(1, Math.min(snap.combo, G.COMBO_MAX)) : 1;
    hudText('hudScore', fmt(snap.score));
    hudText('hudSpeed', String(Math.round(snap.speed * 1.4)));
    hudText('hudCombo', 'x' + mult);
    const el = $('hudCombo');
    if (el && hudLast.live !== live) {
      hudLast.live = live;
      el.className = live ? 'hot' : '';
    }
  }

  function startLoop() {
    if (loopOn) return;
    loopOn = true;
    lastTs = 0;
    raf = requestAnimationFrame(frame);
  }

  function stopLoop() {
    loopOn = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function frame(ts) {
    raf = 0;
    if (!loopOn || !game) return;
    const minMs = calmFlag ? CALM_MS : FULL_MS;
    if (lastTs && ts - lastTs < minMs - 1) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const dt = lastTs ? ts - lastTs : 0;
    lastTs = ts;
    const inp = { left: heldL || tapL, right: heldR || tapR };
    tapL = false;
    tapR = false;
    game.step(inp, dt);
    draw();
    if (game.state.over) {
      stopLoop();
      onGameOver();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function showPause(text) {
    const p = $('pauseHint');
    p.textContent = text;
    p.hidden = false;
  }

  function hidePause() {
    $('pauseHint').hidden = true;
  }

  // by: 'user' (P tuşu) ya da 'blur' (pencere odağı / görünürlük)
  function pauseGame(by) {
    if (view !== 'playing' || paused) return;
    paused = true;
    stopLoop();
    heldL = false;
    heldR = false;
    tapL = false;
    tapR = false;
    showPause(by === 'blur' ? tr('DURAKLADI - devam için bir tuşa bas') : tr('DURAKLADI - devam için P tuşuna bas'));
  }

  function resumeGame() {
    if (!paused) return;
    paused = false;
    hidePause();
    calmFlag = isCalm();
    startLoop();
  }

  function startGame() {
    if (!G || !A || !canvas) return;
    token += 1;
    const seed = Math.floor(Math.random() * 0x7fffffff);
    game = G.createGame({ seed: seed });
    paused = false;
    heldL = false;
    heldR = false;
    tapL = false;
    tapR = false;
    hidePause();
    calmFlag = isCalm();
    fitCanvas();
    setView('playing');
    draw();
    startLoop();
  }

  // ---------- Oyun sonu, rıza, gönderim ----------
  function onGameOver() {
    const s = game.state;
    const score = s.score;
    const dur = Math.max(5, Math.min(7200, Math.ceil(s.durSec)));
    const tk = token;
    overIsNew = false;
    $('overScore').textContent = tr('SKOR ') + fmt(score);
    setStatus(tr('Kaydediliyor...'));
    setView('over');
    finishScore(score, dur, tk);
  }

  async function finishScore(score, dur, tk) {
    if (!DATA) {
      setStatus(tr('Yerel rekor'));
      return;
    }
    let rec = null;
    try { rec = await DATA.recordLocal(score); } catch (e) { rec = null; }
    if (tk !== token) return;
    if (rec && rec.ok) {
      overIsNew = !!rec.isNewBest;
      $('overScore').textContent = tr('SKOR ') + fmt(score) + (overIsNew ? tr(' · YENİ REKOR') : '');
      $('bestLine').textContent = tr('En iyi skor: ') + fmt(rec.best);
    }
    let info = null;
    try { info = await DATA.get(); } catch (e) { info = null; }
    if (tk !== token) return;
    if (info && info.ok && info.consent === null && info.networkAllowed) {
      // İlk gönderimden önce bir kez riza sor (ağ yoksa ya da çevrimdışıysa sorulmaz).
      pending = { score: score, dur: dur, tk: tk };
      askConsent(info.name);
      return;
    }
    await sendScore(score, dur, tk);
  }

  function askConsent(name) {
    $('consentErr').textContent = '';
    $('nameIn').value = '';
    $('nameBox').hidden = !!name;
    setView('consent');
  }

  async function answerConsent(yes) {
    const p = pending;
    if (!p || p.tk !== token) {
      pending = null;
      setView('over');
      return;
    }
    pending = null;
    if (!yes) {
      if (DATA) { try { await DATA.setConsent(false); } catch (e) { /* yalnız yerel kalır */ } }
      setView('over');
      setStatus(tr('Yerel rekor'));
      return;
    }
    if (DATA && !$('nameBox').hidden) {
      const name = $('nameIn').value.trim();
      let nr = null;
      try { nr = await DATA.setName(name); } catch (e) { nr = null; }
      if (!nr || !nr.ok) {
        pending = p;
        $('consentErr').textContent = tr('Ad 2-20 karakter olmalı: harf, rakam, _ . -');
        return;
      }
    }
    if (DATA) {
      try { await DATA.setConsent(true); } catch (e) { /* aşağıda submit yerel döner */ }
    }
    setView('over');
    await sendScore(p.score, p.dur, p.tk);
  }

  async function sendScore(score, dur, tk) {
    if (!DATA) {
      setStatus(tr('Yerel rekor'));
      return;
    }
    setStatus(tr('Gönderiliyor...'));
    let r = null;
    try { r = await DATA.submit({ score: score, dur: dur }); } catch (e) { r = null; }
    if (tk !== token) return;
    setStatus(statusText(r));
  }

  // ---------- Skor tablosu ----------
  // Sunucu henüz yayında değil: ekran dürüst söyler, yerel en iyi skoru gösterir. Bekleme sınırlı: askıda kalmaz.
  const SCORES_WAIT_MS = 4000;
  const OFFLINE_SRC = tr('Çevrimiçi skor tablosu yakında.');
  const OFFLINE_ME = tr('Skorların bu cihazda kayıtlı.');

  // p en geç ms içinde yanıt vermezse (ya da hata verirse) null ile çözülür.
  function withDeadline(p, ms) {
    return new Promise(function (resolve) {
      const timer = setTimeout(function () { resolve(null); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(timer); resolve(v); }, function () { clearTimeout(timer); resolve(null); });
    });
  }

  // Sunucu yok / ulaşılamıyor: yalnızca yerel en iyi skor (tek satır, "Sen").
  async function localScores() {
    let best = 0;
    if (DATA) {
      const g = await withDeadline(Promise.resolve().then(function () { return DATA.get(); }), SCORES_WAIT_MS);
      best = g && g.ok ? Number(g.best) || 0 : 0;
    }
    const items = best > 0 ? [{ rank: 1, name: tr('Sen'), fp8: '', score: best, ts: null }] : [];
    return { ok: true, source: 'local', items: items, me: items.length ? { rank: 1, score: best } : null };
  }

  async function openScores() {
    backView = view === 'playing' ? 'title' : view;
    setView('scores');
    clearChildren($('scoreList'));
    $('scoreSrc').textContent = tr('Yükleniyor...');
    $('scoreMe').textContent = '';
    let r = null;
    if (DATA) r = await withDeadline(Promise.resolve().then(function () { return DATA.list(); }), SCORES_WAIT_MS);
    if (view !== 'scores') return;
    if (!r || !r.ok) r = await localScores();
    renderScores(r);
  }

  function renderScores(r) {
    const list = $('scoreList');
    clearChildren(list);
    const remote = r.source === 'remote';
    $('scoreSrc').textContent = remote ? tr('Herkese açık skor tablosu (ilk 50)') : OFFLINE_SRC;
    $('scoreMe').textContent = remote
      ? (r.me ? tr('Sen: #') + r.me.rank + tr(' · skor ') + fmt(r.me.score) : tr('Sen: listede yok'))
      : OFFLINE_ME;
    const items = r.items || [];
    if (!items.length) {
      const li = document.createElement('li');
      li.appendChild(cell('col-name', tr('Henüz skor yok')));
      list.appendChild(li);
    }
    for (const it of items) {
      const li = document.createElement('li');
      if (r.me && it.rank === r.me.rank) li.className = 'me';
      const d = new Date(it.ts);
      const dateText = isNaN(d.getTime()) ? '' : d.toLocaleDateString(DCI18n.locale(), { day: '2-digit', month: '2-digit', year: '2-digit' });
      li.appendChild(cell('col-rank', '#' + it.rank));
      const nameCell = cell('col-name', String(it.name || ''));
      nameCell.title = String(it.name || '');   // dar sütunda kısalan ad üzerine gelince tam okunur
      li.appendChild(nameCell);
      li.appendChild(cell('col-fp', String(it.fp8 || '').slice(0, 4)));
      li.appendChild(cell('col-score', fmt(it.score)));
      li.appendChild(cell('col-date', dateText));
      list.appendChild(li);
    }
    list.scrollTop = 0;
  }

  function scrollList(delta) {
    const list = $('scoreList');
    list.scrollTop += delta;
  }

  async function refreshBest() {
    if (!DATA) {
      $('bestLine').textContent = '';
      return;
    }
    try {
      const r = await DATA.get();
      $('bestLine').textContent = r && r.ok ? tr('En iyi skor: ') + fmt(r.best) : '';
    } catch (e) {
      $('bestLine').textContent = '';
    }
  }

  // ---------- Eylemler ve klavye ----------
  function act(name) {
    if (name === 'start') startGame();
    else if (name === 'scores') openScores();
    else if (name === 'quit') closeWindow();
    else if (name === 'back') goBack();
    else if (name === 'yes') answerConsent(true);
    else if (name === 'no') answerConsent(false);
  }

  function onClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
    if (!b || b.disabled) return;
    act(b.getAttribute('data-act'));
  }

  function onKeyDown(e) {
    const k = e.key;
    if (k === 'Escape') {
      e.preventDefault();
      if (view === 'scores') goBack();
      else closeWindow();
      return;
    }
    if (view === 'playing') {
      if (paused) {
        e.preventDefault();
        if (!e.repeat) resumeGame();
        return;
      }
      if (k === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        if (!e.repeat) { heldL = true; tapL = true; }
        return;
      }
      if (k === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        if (!e.repeat) { heldR = true; tapR = true; }
        return;
      }
      if (e.code === 'KeyP') {
        e.preventDefault();
        if (!e.repeat) pauseGame('user');
      }
      return;
    }
    if (isTyping(e.target)) {
      if (k === 'Enter' && view === 'consent') {
        e.preventDefault();
        answerConsent(true);
      }
      return;
    }
    if (view === 'scores') {
      if (k === 'ArrowUp' || k === 'ArrowDown') {
        e.preventDefault();
        scrollList(k === 'ArrowUp' ? -24 : 24);
      } else if (k === 'Enter') {
        e.preventDefault();
        goBack();
      }
      return;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault();
      moveFocus(k === 'ArrowDown' ? 1 : -1);
    }
  }

  function onKeyUp(e) {
    if (e.key === 'ArrowLeft' || e.code === 'KeyA') heldL = false;
    if (e.key === 'ArrowRight' || e.code === 'KeyD') heldR = false;
  }

  // ---------- Başlangıç ----------
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', function () { pauseGame('blur'); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseGame('blur');
  });
  document.addEventListener('click', onClick);
  document.addEventListener('focusin', function (e) { markSelected(e.target); });
  window.addEventListener('resize', fitCanvas);

  fitCanvas();
  if (G) {
    game = G.createGame({ seed: SEED_IDLE });
    calmFlag = isCalm();
    draw();
  }
  setView('title');
  refreshBest();
})();
