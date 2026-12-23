'use strict';
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem('dc.' + k);
        return v === null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set(k, v) {
      try { localStorage.setItem('dc.' + k, JSON.stringify(v)); } catch (e) { /* yoksay */ }
    },
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  // ---- Mini markdown: render-utils.js (saf, test edilebilir) ----
  const R = window.DCRender;
  const md = (src) => R.md(src);

  // ---- Sabitler ----
  // Sağlayıcı kataloğu (modeller, eforlar, CLI adları) providers.js'ten gelir; yuvalar 'left' ve 'right'tır.
  const PV = window.DCProviders;
  const SLOTS = PV.SLOTS;
  const SLOT_LABEL = PV.SLOT_LABEL;
  const PROVIDER_IDS = PV.PROVIDER_IDS;

  const Mascots = window.Mascots;
  const Gramophone = window.Gramophone;
  const Themes = window.Themes;

  // panels: yuva kimliği ('left'|'right') -> durum. Sağlayıcı p.provider'dadır.
  const panels = {};
  let cliPaths = { claude: null, gemini: null, gpt: null };
  let gramo = null;     // piksel gramofon (Müzik sekmesi)
  let dance = null;     // Müzik sekmesi dans sahnesi
  let homeScene = null; // Tarayıcı boş sayfa sahnesi
  let topChase = null;  // başlık kovalamacası

  const doomOn = () => Themes.current() === 'doom';

  // ---- Grafik kalitesi (Yüksek/Düşük): sahneler kurulmadan ÖNCE yüklenir ----
  // Kalite değişince konsol panel sahneleri ve tarayıcı boş sayfa sahnesi seçilen kaliteye göre yeniden kurulur.
  if (window.DCGfx) {
    window.DCGfx.init({
      load: () => store.get('gfx.quality', 'high'),
      save: (v) => store.set('gfx.quality', v),
    });
    // Grafik kalitesi <html data-gfx>: miami gece animasyonu (CSS) ve fx.js (kıvılcım) bunu okur
    document.documentElement.dataset.gfx = window.DCGfx.get();
    window.DCGfx.onChange((q) => {
      document.documentElement.dataset.gfx = q;
      if (window.FX && window.FX.refresh) window.FX.refresh();
      Object.values(panels).forEach((p) => {
        if (p.el.msgs.querySelector('.empty')) mountEmpty(p);
      });
      mountHome();
    });
  }

  // ---- Karakter animasyon hızı (Temalar > Görünüm): kalıcı yüzde; maskot döngüsüne çarpan olarak gider ----
  if (window.DCAnimHiz) {
    window.DCAnimHiz.init({
      load: () => store.get('anim.hiz', window.DCAnimHiz.DEFAULT),
      save: (v) => store.set('anim.hiz', v),
      apply: (c) => { if (window.Mascots && window.Mascots.setUserSpeed) window.Mascots.setUserSpeed(c); },
    });
  }

  // ---- Tema arka plan bulanıklığı (0-12 px): kalıcı değer store'dan; 0 iken hiçbir filter eklenmez ----
  if (window.DCBgBlur) {
    window.DCBgBlur.init({
      load: () => {
        const r = window.DCBgBlur.resolveStart(store.get('bg.blur', null), store.get('bg.blur.m', false));
        if (r.migrate) { store.set('bg.blur.m', true); store.set('bg.blur', r.value); }
        return r.value;
      },
      save: (v) => { store.set('bg.blur.m', true); store.set('bg.blur', v); },
    });
  }

  // ---- Boş durum sahneleri ----
  // Maskot yuvaya bağlıdır: sol = şövalye, sağ = tavuk (sağlayıcı değişse de aynı kalır).
  const slotFocus = (slot) => (slot === 'left' ? 'knight' : 'chicken');
  function makeEmptyScene(host, slot) {
    if (doomOn()) return Mascots.battle(host, { min: 2, max: 6, fitH: true });
    return Mascots.chaseHD(host, { focus: slotFocus(slot), min: 2, max: 9, fitH: true });
  }
  function disposeBig(p) {
    if (p.big) { p.big.dispose(); p.big = null; }
  }
  function mountEmpty(p) {
    disposeBig(p);
    p.el.msgs.innerHTML = tr('<div class="empty"><div class="slot-big"></div><p>Bir şey yaz…</p></div>');
    p.el.panel.classList.remove('has-msgs');
    p.big = makeEmptyScene(p.el.msgs.querySelector('.slot-big'), p.id);
  }
  function clearEmpty(p) {
    const e = p.el.msgs.querySelector('.empty');
    if (e) { disposeBig(p); e.remove(); }
    p.el.panel.classList.add('has-msgs');
  }
  function mountHome() {
    if (homeScene) homeScene.dispose();
    const host = $('#brHomeScene');
    homeScene = doomOn()
      ? Mascots.battle(host, { min: 2, max: 12, fitH: true })
      : Mascots.chaseHD(host, { min: 2, max: 12, fitH: true, mode: 'run' });
  }

  // Aktiflik: CLI çalışıyorsa veya müzik çalıyorsa maskotlar 1.3x hızlanır
  function isPlayingNow() {
    return ytMode ? ytPlaying : !audio.paused && !!audio.getAttribute('src');
  }
  function updateActivity() {
    const busy = Object.values(panels).some((p) => p.busy) || !!(window.DCSessionTabs && window.DCSessionTabs.anyBusy());
    const playing = isPlayingNow();
    if (Mascots) Mascots.setSpeed(busy || playing ? 1.3 : 1);
    Object.values(panels).forEach((p) => { if (p.mini) p.mini.setMode(p.busy ? 'run' : 'idle'); });
    if (dance) dance.setMode(playing ? 'dance' : 'idle');
    if (gramo) gramo.setPlaying(playing);
    $('#miniplayer').classList.toggle('playing', playing);
    if (window.DCSessionTabs) window.DCSessionTabs.onActivity();
  }

  // ---- Yuva ve sağlayıcı yardımcıları ----
  // Yuva kimliği 'left' | 'right'; sağlayıcı p.provider ('claude' | 'gemini' | 'gpt'). Katalog: providers.js.
  const provOr = (v, slot) => (PV.isProvider(v) ? v : PV.DEFAULT_PROVIDER[slot]);
  const provLabel = (prov) => (PV.getProvider(prov) || { label: String(prov) }).label;
  const slotName = (p) => PV.slotTitle(p.id, p.provider); // ör. "Claude (sol)"
  const presetModels = (prov) => PV.modelIds(prov).filter((v) => v && v !== '__custom__');
  function effortLabel(prov, v) {
    const x = PV.getProvider(prov);
    const hit = x && x.efforts.find(([e]) => e === v);
    return hit ? hit[1] : String(v);
  }
  // Model/efor çifti sağlayıcıya uygun değilse düzeltilir: model '' (Varsayılan), efor modele göre süzülür.
  function validChoice(prov, model, effort) {
    let m = typeof model === 'string' ? model : '';
    if (!PV.isValidModel(prov, m) || m === '__custom__') m = '';
    if (prov === 'gemini' && /^gemini-2\.5/.test(m)) m = ''; // eski Gemini 2.5 seçimleri artık geçerli değil
    const e = typeof effort === 'string' && PV.effortsFor(prov, m).includes(effort) ? effort : '';
    return { model: m, effort: e };
  }

  // Tek seferlik göç: eski claude.* / gemini.* ayarları left.* / right.* anahtarlarına taşınır (sağlayıcı = eski anahtar).
  function migrateSlotStore() {
    if (store.get('slots.migrated', false) === true) return;
    const has = (k) => { try { return localStorage.getItem('dc.' + k) !== null; } catch (e) { return false; } };
    const drop = (k) => { try { localStorage.removeItem('dc.' + k); } catch (e) { /* yoksay */ } };
    for (const [oldId, slot] of Object.entries(PV.LEGACY_PANEL)) {
      let moved = false;
      for (const k of ['model', 'effort', 'cwd']) {
        if (!has(oldId + '.' + k)) continue;
        moved = true;
        if (!has(slot + '.' + k)) store.set(slot + '.' + k, store.get(oldId + '.' + k, ''));
        drop(oldId + '.' + k);
      }
      if (moved && !has(slot + '.provider')) store.set(slot + '.provider', oldId);
    }
    store.set('slots.migrated', true);
  }

  // ---- Yuva paneli oluşturma ----
  function createPanel(slot) {
    const host = $('#panel-' + slot);
    const prov = provOr(store.get(slot + '.provider', null), slot);
    const label = provLabel(prov);
    const ch = validChoice(prov, store.get(slot + '.model', ''), store.get(slot + '.effort', ''));
    host.dataset.provider = prov;
    host.innerHTML = tr`
      <div class="panel-head">
        <div class="title-row">
          <span class="dot"></span>
          <select class="prov-sel" aria-label="${esc(SLOT_LABEL[slot])} yuvanın sağlayıcısı" title="${esc(PV.slotTitle(slot, prov))}">${PROVIDER_IDS.map((id) => `<option value="${id}">${esc(provLabel(id))}</option>`).join('')}</select>
          <span class="slot-tag">${esc(SLOT_LABEL[slot])}</span>
          <span class="status">boşta</span>
          <span class="mini-slot"></span>
          <span class="spacer"></span>
          <button class="btn ghost sm stop" title="Süreci durdur">Durdur</button>
          <button class="btn ghost sm clear" title="Ekranı ve oturumu temizle">Temizle</button>
          <button class="btn ghost sm tpl-btn" title="İstem şablonları" aria-haspopup="dialog" aria-expanded="false">Şablonlar</button>
        </div>
        <div class="cwd-row">
          <button class="btn ghost sm cwd-btn"><span><span class="ico-e">📁</span> Çalışma klasörü</span></button>
          <span class="cwd-path"></span>
        </div>
      </div>
      <div class="ctrl-bar">
        <div class="seg models"></div>
        <div class="seg efforts"></div>
      </div>
      <div class="custom-row" hidden>
        <input class="custom-input" type="text" aria-label="Özel model adı" placeholder="model adı, örn. gemini-4-neon-high" spellcheck="false">
        <button class="btn sm custom-apply">Uygula</button>
        <span class="custom-err" role="alert" hidden></span>
      </div>
      <div class="warn" hidden></div>
      <div class="messages" role="log" aria-live="polite" aria-label="${esc(label)} yanıtları"></div>
      <div class="input-row">
        <textarea class="input" rows="2" aria-label="${esc(label)} mesajı" placeholder="Mesaj yaz… (Enter gönderir, Shift+Enter satır)"></textarea>
        <button class="btn primary send">Gönder</button>
      </div>`;

    const p = {
      id: slot,          // yuva kimliği: 'left' | 'right'
      provider: prov,    // 'claude' | 'gemini' | 'gpt'
      label,             // sağlayıcının görünen adı
      model: ch.model,
      effort: ch.effort,
      cwd: store.get(slot + '.cwd', ''),
      busy: false,
      turn: null,
      big: null,
      mini: null,
      el: {
        panel: host,
        dot: $('.dot', host),
        provSel: $('.prov-sel', host),
        status: $('.status', host),
        miniSlot: $('.mini-slot', host),
        stop: $('.stop', host),
        clear: $('.clear', host),
        tplBtn: $('.tpl-btn', host),
        cwdBtn: $('.cwd-btn', host),
        cwdPath: $('.cwd-path', host),
        models: $('.models', host),
        efforts: $('.efforts', host),
        customRow: $('.custom-row', host),
        customInput: $('.custom-input', host),
        customApply: $('.custom-apply', host),
        customErr: $('.custom-err', host),
        warn: $('.warn', host),
        msgs: $('.messages', host),
        input: $('.input', host),
        send: $('.send', host),
      },
    };
    // Oturum sekmeleri (session-tabs.js): yuva nesnesi etkin oturum üzerinde çalışan bir vekil olur; yoksa düz nesne.
    const hp = window.DCSessionTabs ? window.DCSessionTabs.attach(p, {
      mountEmpty, disposeBig, renderControls, renderCwd, renderStatus, syncPanelLabels, validChoice, provLabel,
      updateActivity, toast: panelToast, send: sendTo, renderLog,
    }) : p;
    panels[slot] = hp;
    bindPanel(hp);
    renderControls(hp);
    renderCwd(hp);
    hp.mini = Mascots.chase(p.el.miniSlot, { scale: 2, focus: slotFocus(slot), mode: 'idle', temaLook: true });
    mountEmpty(hp);
    return hp;
  }

  function bindPanel(p) {
    const el = p.el;

    el.provSel.addEventListener('change', () => setProvider(p, el.provSel.value));

    el.models.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const v = b.dataset.v;
      if (v === '__custom__') {
        el.customRow.hidden = false;
        el.customInput.value = p.model && !presetModels(p.provider).includes(p.model) ? p.model : '';
        el.customInput.focus();
        return;
      }
      setModel(p, v);
    });
    // GPT: model açılır listesi (select).
    el.models.addEventListener('change', (e) => {
      const s = e.target.closest('select.model-sel');
      if (s) setModel(p, s.value);
    });

    el.customApply.addEventListener('click', () => applyCustom(p));
    el.customInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyCustom(p);
      if (e.key === 'Escape') el.customRow.hidden = true;
    });

    el.efforts.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const v = b.dataset.v;
      p.effort = p.effort === v ? '' : v;
      store.set(p.id + '.effort', p.effort);
      renderControls(p);
    });

    el.cwdBtn.addEventListener('click', async () => {
      const dir = await window.dc.pickFolder();
      if (!dir) return;
      p.cwd = dir;
      store.set(p.id + '.cwd', dir);
      renderCwd(p);
    });

    el.warn.addEventListener('click', async (e) => {
      if (!e.target.closest('.recheck')) return;
      try {
        cliPaths = await window.dc.detectCli(true);
      } catch (err) {
        pushSeg(p, { kind: 'err', text: tr('Tarama hatası: ') + (err && err.message) });
      }
      Object.values(panels).forEach(renderStatus);
    });

    el.stop.addEventListener('click', async () => {
      try {
        const res = await window.dc.cliStop(p.id, p.sid);
        if (res && !res.ok && res.error) pushSeg(p, { kind: 'err', text: res.error });
      } catch (err) {
        pushSeg(p, { kind: 'err', text: tr('Durdurma hatası: ') + (err && err.message) });
      }
    });

    el.clear.addEventListener('click', () => {
      if (p.busy) return;
      p.turn = null;
      window.dc.cliClear(p.id, p.sid);
      mountEmpty(p);
    });

    el.send.addEventListener('click', () => sendFromInput(p));
    bindTemplates(p); // şablon düğmesi ve '/' slash listesi
    el.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendFromInput(p);
      }
    });

    // Çapraz aktarım düğmeleri (yanıt balonu ve kod blokları): tek olay dinleyici, sonradan eklenen öğeler için de çalışır.
    el.msgs.addEventListener('click', (e) => {
      const cb = e.target.closest('.code-xfer');
      if (cb) {
        if (p.turn) return; // akış sürerken kod düğmesi etkisiz
        const code = cb.closest('pre.code');
        const text = code ? code.querySelector('code').textContent : '';
        if (text) openXferMenu(cb, p, fenceText(text));
        return;
      }
      const mb = e.target.closest('.xfer-btn');
      if (mb) {
        const msg = mb.closest('.msg.assistant');
        const text = msg ? replyText.get(msg) : '';
        if (text) openXferMenu(mb, p, text);
      }
    });
  }

  // Model seçimi: yuvanın modeli değişir, efor listesi yeniden süzülür.
  function setModel(p, v) {
    p.el.customRow.hidden = true;
    p.model = v;
    store.set(p.id + '.model', p.model);
    renderControls(p);
  }

  // Sağlayıcı değişikliği: model ve efor sağlayıcının varsayılanına döner, konuşma sıfırlanır.
  // Ekrandaki yanıtlar kalır; araya "— sağlayıcı değişti: X —" ayracı konur. Çalışırken yapılmaz.
  function setProvider(p, prov) {
    if (!PV.isProvider(prov) || prov === p.provider) { p.el.provSel.value = p.provider; return; }
    if (p.busy) {
      p.el.provSel.value = p.provider;
      panelToast(p, tr('Yuva çalışıyor; bitince sağlayıcıyı değiştir.'));
      return;
    }
    const hadMsgs = !!p.el.msgs.querySelector('.msg');
    p.provider = prov;
    p.label = provLabel(prov);
    p.model = '';
    p.effort = '';
    p.el.panel.dataset.provider = prov;
    p.el.customRow.hidden = true;
    store.set(p.id + '.provider', prov);
    store.set(p.id + '.model', '');
    store.set(p.id + '.effort', '');
    syncPanelLabels(p);
    const provNote = hadMsgs ? tr`— sağlayıcı değişti: ${p.label} —` : '';
    if (hadMsgs) {
      const d = document.createElement('div');
      d.className = 'prov-divider';
      d.setAttribute('role', 'separator');
      d.textContent = provNote;
      p.el.msgs.appendChild(d);
      scrollBottom(p);
    }
    window.dc.cliClear(p.id, p.sid, provNote).catch(() => {}); // yeni konuşma: sonraki gönderim bu sağlayıcıyla yeni oturum açar
    renderControls(p);
  }

  // Sağlayıcıya bağlı metinler: başlık kutusu, erişilebilirlik etiketleri.
  function syncPanelLabels(p) {
    p.el.msgs.setAttribute('aria-label', tr`${p.label} yanıtları`);
    p.el.input.setAttribute('aria-label', tr`${p.label} mesajı`);
    p.el.provSel.title = slotName(p);
  }

  // Sağlayıcı listesi: kurulu olmayan sağlayıcı soluk gösterilir ama seçilebilir (seçilince uyarı çıkar).
  function renderProvSel(p) {
    const html = PROVIDER_IDS.map((id) => {
      const missing = !cliPaths[id];
      return `<option value="${id}"${id === p.provider ? ' selected' : ''}${missing ? ' class="missing"' : ''}>${esc(provLabel(id))}${missing ? tr(' · kurulu değil') : ''}</option>`;
    }).join('');
    const sel = p.el.provSel;
    if (sel.dataset.key === html) return;
    sel.dataset.key = html;
    sel.innerHTML = html;
  }

  // ---- Çapraz panel aktarımı ----
  const INPUT_MAX = 200000; // main.js MAX_MESSAGE ile aynı
  const XFER_MODES = [['review', tr('İncele')], ['critique', tr('Eleştir')], ['continue', tr('Devam ettir')], ['raw', tr('Olduğu gibi gönder')]];
  const XFER_PREFIX = {
    review: (src) => tr`Aşağıdaki ${src} yanıtını incele; hataları ve eksikleri belirt:\n\n`,
    critique: (src) => tr`Aşağıdaki ${src} yanıtını eleştir; neyi farklı yapardın?\n\n`,
    continue: (src) => tr`Aşağıdaki ${src} yanıtından devam et ve işi ilerlet:\n\n`,
    raw: () => '',
  };
  const replyText = new WeakMap(); // yanıt balonu (.msg.assistant) -> yalnızca metin segmentlerinin birleşimi
  let xferMenu = null;
  let xferOpen = null; // {anchor, src, payload}

  // Karşı yuva ("diğer").
  const otherPanel = (p) => panels[p.id === 'left' ? 'right' : 'left'];

  // Kod metnini ``` çitiyle sarar; kod içinde ``` varsa çit uzatılır.
  function fenceText(code) {
    let fence = '```';
    while (code.includes(fence)) fence += '`';
    return `${fence}\n${code}\n${fence}`;
  }

  // Panel başlığında kısa süreli (3 sn) uyarı.
  function panelToast(p, msg) {
    let t = p.el.panel.querySelector('.xfer-toast');
    if (!t) {
      t = document.createElement('div');
      t.className = 'xfer-toast';
      t.setAttribute('role', 'status');
      p.el.panel.querySelector('.panel-head').appendChild(t);
    }
    t.textContent = msg;
    clearTimeout(t._tm);
    t._tm = setTimeout(() => t.remove(), 3000);
  }

  // Karşı panelin giriş kutusuna metin yerleştirir; gönderilmez.
  function transferTo(src, mode, payload) {
    const dst = otherPanel(src);
    if (dst.busy) {
      panelToast(dst, tr`${slotName(dst)} şu an çalışıyor; bitince tekrar dene.`);
      return;
    }
    placeInInput(dst, XFER_PREFIX[mode](src.label) + payload);
  }

  // Giriş kutusuna ekler (mevcut metnin altına); INPUT_MAX'ı aşarsa kırpar ve uyarır. Kırpıldıysa true döner.
  function placeInInput(dst, add) {
    const cur = dst.el.input.value;
    let next = cur.trim() ? cur + '\n\n\n' + add : add;
    let truncated = false;
    if (next.length > INPUT_MAX) {
      next = next.slice(0, INPUT_MAX);
      // Yarım kalan yüzey çiftini (surrogate) at.
      if (/[\uD800-\uDBFF]$/.test(next)) next = next.slice(0, -1);
      truncated = true;
    }
    dst.el.input.value = next;
    dst.el.input.focus();
    dst.el.input.setSelectionRange(next.length, next.length);
    if (truncated) panelToast(dst, tr`Metin ${INPUT_MAX} karaktere kırpıldı.`);
    return truncated;
  }

  function ensureXferMenu() {
    if (xferMenu) return xferMenu;
    xferMenu = document.createElement('div');
    xferMenu.className = 'xfer-menu';
    xferMenu.setAttribute('role', 'menu');
    xferMenu.hidden = true;
    xferMenu.innerHTML = '<div class="xfer-head"></div>' + XFER_MODES.map(([m, l]) =>
      `<button type="button" role="menuitem" class="xfer-item" data-mode="${m}">${l}</button>`).join('');
    xferMenu.addEventListener('click', (e) => {
      const b = e.target.closest('.xfer-item');
      if (!b || !xferOpen) return;
      const { src, payload } = xferOpen;
      closeXferMenu(false);
      transferTo(src, b.dataset.mode, payload);
    });
    xferMenu.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const items = $$('.xfer-item', xferMenu);
      const i = items.indexOf(document.activeElement);
      const n = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[n].focus();
    });
    document.body.appendChild(xferMenu);
    return xferMenu;
  }

  function closeXferMenu(restoreFocus) {
    if (!xferMenu || xferMenu.hidden) return;
    const anchor = xferOpen && xferOpen.anchor;
    xferMenu.hidden = true;
    xferOpen = null;
    if (restoreFocus && anchor && anchor.isConnected) anchor.focus({ preventScroll: true });
  }

  // Menüyü çapaya göre konumlandırır; çapa görünür alandan çıkarsa kapatır.
  function placeXferMenu() {
    if (!xferOpen || !xferMenu || xferMenu.hidden) return;
    const a = xferOpen.anchor;
    const r = a.getBoundingClientRect();
    if (!a.isConnected || r.bottom < 0 || r.top > window.innerHeight) { closeXferMenu(false); return; }
    const w = xferMenu.offsetWidth;
    const h = xferMenu.offsetHeight;
    const left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    xferMenu.style.left = left + 'px';
    xferMenu.style.top = top + 'px';
  }

  function openXferMenu(anchor, src, payload) {
    if (xferOpen && xferOpen.anchor === anchor) { closeXferMenu(true); return; }
    closeXferMenu(false);
    const m = ensureXferMenu();
    const dst = otherPanel(src);
    m.setAttribute('aria-label', tr`${slotName(dst)} yuvasına aktar`);
    m.querySelector('.xfer-head').textContent = tr`Hedef: ${slotName(dst)}`;
    xferOpen = { anchor, src, payload };
    m.hidden = false;
    placeXferMenu();
    m.querySelector('.xfer-item').focus({ preventScroll: true });
  }

  // Dışarı tıklama, Esc, yeniden boyutlandırma ve kaydırma menüyü yönetir.
  document.addEventListener('pointerdown', (e) => {
    if (!xferOpen) return;
    if (e.target.closest && e.target.closest('.xfer-menu, .xfer-btn, .code-xfer')) return;
    closeXferMenu(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && xferOpen) {
      e.preventDefault();
      closeXferMenu(true);
    }
  });
  window.addEventListener('resize', placeXferMenu);
  document.addEventListener('scroll', placeXferMenu, true);

  function applyCustom(p) {
    const v = p.el.customInput.value.trim();
    if (!v) return;
    // Gemini model adı harf/rakamla başlamalı ve yalnızca [A-Za-z0-9._-] içermeli.
    if (p.provider !== 'gemini' || !PV.isValidModel('gemini', v)) {
      p.el.customErr.textContent = tr('Geçersiz model adı: harf/rakamla başlamalı; yalnızca harf, rakam, . _ - kullanılabilir.');
      p.el.customErr.hidden = false;
      p.el.customInput.setAttribute('aria-invalid', 'true');
      p.el.customInput.focus();
      return;
    }
    p.el.customErr.hidden = true;
    p.el.customInput.removeAttribute('aria-invalid');
    p.model = v;
    store.set(p.id + '.model', p.model);
    p.el.customRow.hidden = true;
    renderControls(p);
  }

  // Model ve efor çizimi: düğme şeridi (Claude, Gemini) ya da açılır liste (GPT modelleri); eforlar modele göre süzülür.
  function renderControls(p) {
    const info = PV.getProvider(p.provider);
    const isCustom = p.provider === 'gemini' && !!p.model && !presetModels('gemini').includes(p.model);
    if (p.provider === 'gpt') {
      p.el.models.innerHTML = `<select class="model-sel" aria-label="${esc(p.label)} modeli">${info.models.map(([v, l]) =>
        `<option value="${esc(v)}"${v === p.model ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    } else {
      p.el.models.innerHTML = info.models.map(([v, l]) => {
        const on = v === '__custom__' ? isCustom : v === p.model;
        const label = v === '__custom__' && isCustom ? tr('Özel: ') + p.model : l;
        return `<button data-v="${esc(v)}" class="${on ? 'on' : ''}" title="${esc(label)}">${esc(label)}</button>`;
      }).join('');
    }

    // Efor düğmeleri: yalnızca seçili modelin desteklediği değerler. Geçersiz kalan seçim temizlenir.
    const effs = PV.effortsFor(p.provider, p.model);
    if (p.effort && !effs.includes(p.effort)) {
      p.effort = '';
      store.set(p.id + '.effort', '');
    }
    p.el.efforts.classList.remove('disabled');
    p.el.efforts.removeAttribute('title');
    p.el.efforts.innerHTML = effs.map((v) =>
      `<button data-v="${esc(v)}" class="${p.effort === v ? 'on' : ''}">${esc(effortLabel(p.provider, v))}</button>`).join('');
    renderStatus(p);
  }

  function renderCwd(p) {
    p.el.cwdPath.textContent = p.cwd || tr('(varsayılan: kullanıcı klasörü)');
    p.el.cwdPath.title = p.cwd || '';
  }

  function renderStatus(p) {
    if (p.inactive) return; // arka plandaki oturum ortak durum satırını değiştirmez (session-tabs.js)
    const info = PV.getProvider(p.provider);
    const found = !!cliPaths[p.provider];
    p.el.dot.className = 'dot ' + (p.busy ? 'busy' : found ? 'idle' : 'off');
    p.el.status.textContent = p.busy ? tr('çalışıyor') : found ? tr('boşta') : tr('kurulu değil');
    p.el.send.disabled = !found || p.busy;
    p.el.stop.disabled = !p.busy;
    p.el.clear.disabled = p.busy;
    p.el.provSel.disabled = p.busy; // çalışırken sağlayıcı listesi devre dışı
    renderProvSel(p);
    if (found) {
      p.el.warn.hidden = true;
    } else {
      p.el.warn.hidden = false;
      p.el.warn.innerHTML = tr`${esc(info.label)} CLI bulunamadı (${esc(info.cli)}): PATH'te olduğundan emin ol. <button class="btn sm recheck">Yeniden tara</button>`;
      if (window.DCCliInstall) p.el.warn.append(window.DCCliInstall.controls(p.provider));
    }
  }

  // ---- Mesaj akışı ----
  function scrollBottom(p) {
    const m = p.el.msgs;
    m.scrollTop = m.scrollHeight;
  }

  function appendUser(p, text) {
    clearEmpty(p);
    const d = document.createElement('div');
    d.className = 'msg user';
    d.innerHTML = `<div class="who">${tr('Sen')}</div><div class="body">${md(text)}</div>`;
    p.el.msgs.appendChild(d);
    scrollBottom(p);
  }

  function startTurn(p) {
    clearEmpty(p);
    const d = document.createElement('div');
    d.className = 'msg assistant';
    d.innerHTML = `<div class="who">${esc(p.label)}</div><div class="body"></div>`;
    p.el.msgs.appendChild(d);
    p.turn = { body: d.querySelector('.body'), msg: d, segs: [], sawDelta: false, hasText: false, raf: 0, timer: 0, lastRender: 0 };
    p.el.panel.classList.add('is-streaming');
    renderTurn(p);
    scrollBottom(p);
  }

  function ensureTurn(p) {
    if (!p.turn) startTurn(p);
  }

  // Metin segmenti: kapanmış bloklar bir kez çizilir ve DOM'da kalır; yalnızca açık kuyruk yeniden çizilir.
  const isPre = (e) => e.tagName === 'PRE';
  function blockEl(b) {
    const tpl = document.createElement('template');
    tpl.innerHTML = R.blockHtml(b);
    const el = tpl.content.firstElementChild;
    // Kod bloğu: sağ üstte aktarım düğmesi. Düğme kod metnine girmez (metin <code>'dan okunur).
    if (isPre(el)) {
      const bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'code-xfer';
      bt.title = tr('Diğer yuvaya aktar');
      bt.setAttribute('aria-label', tr('Kod bloğunu diğer yuvaya aktar'));
      bt.textContent = '⇄';
      el.appendChild(bt);
    }
    return el;
  }

  function makeSegEl(s) {
    const el = document.createElement('div');
    if (s.kind === 'text') {
      el.className = 'txt';
      s.scan = R.createScanner();
      s.closedN = 0;   // DOM'a yazılmış kapanmış blok sayısı
      s.tailList = []; // açık kuyruk blokları (veri)
      s.tailEls = [];  // açık kuyruk blokları (DOM)
      s.tailKey = '';
    } else {
      el.innerHTML = segHtml(s);
    }
    return el;
  }

  // closed: tüm kapanmış bloklar; tail: açık kuyruk. Yalnızca gerekli DOM düğümleri değişir.
  function setTextDom(s, closed, tail, key) {
    const oldList = s.tailList;
    const oldEls = s.tailEls;
    const newClosed = closed.slice(s.closedN);
    // Eski kuyruğun başındaki bloklar kapandıysa düğümleri yerinde bırakılır (kod kaydırması ve seçim korunur).
    let kept = 0;
    while (kept < newClosed.length && kept < oldList.length
      && oldList[kept].code === newClosed[kept].code && oldList[kept].text === newClosed[kept].text) kept++;
    const oldPre = oldEls.find(isPre);
    const scroll = oldPre && kept === 0 ? oldPre.scrollTop : 0;
    oldEls.forEach((e, i) => { if (i >= kept) e.remove(); });
    newClosed.slice(kept).forEach((b) => s.el.appendChild(blockEl(b)));
    s.closedN = closed.length;
    s.tailList = tail;
    s.tailKey = key;
    s.tailEls = tail.map((b) => {
      const e = blockEl(b);
      s.el.appendChild(e);
      return e;
    });
    const newPre = s.tailEls.find(isPre);
    if (newPre && scroll) newPre.scrollTop = scroll;
  }

  function syncText(s) {
    R.feed(s.scan, s.text);
    const tail = R.tailBlocks(s.scan, s.text);
    const key = R.tailKey(tail);
    if (s.scan.closed.length === s.closedN && key === s.tailKey) return;
    setTextDom(s, s.scan.closed, tail, key);
  }

  function finalizeText(s) {
    const all = R.finalize(s.scan, s.text);
    setTextDom(s, all, [], '');
  }

  function segHtml(s) {
    switch (s.kind) {
      case 'tool':
        return `<div class="tool-card">🔧 <b>${esc(s.name)}</b>${s.input ? ` <span>${esc(s.input.slice(0, 160))}</span>` : ''}</div>`;
      case 'err':
        return `<div class="err">${esc(s.text)}</div>`;
      case 'raw':
        return `<pre class="raw">${esc(s.text)}</pre>`;
      case 'warn':
        return `<div class="seg-warn">${esc(s.text)}</div>`;
      default:
        return '';
    }
  }

  // Yalnızca değişen segment/blok yeniden çizilir; tamamlanmış öğelere dokunulmaz.
  // Otomatik kaydırma: kullanıcı en alta 60 px'den yakınsa takip edilir.
  function renderTurn(p) {
    const t = p.turn;
    if (!t) return;
    const t0 = performance.now();
    const msgs = p.el.msgs;
    const near = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight <= 60;
    if (!t.segs.length) {
      if (!t.typing) {
        t.body.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
        t.typing = t.body.firstElementChild;
      }
    } else {
      if (t.typing) { t.typing.remove(); t.typing = null; }
      for (const s of t.segs) {
        if (!s.el) { s.el = makeSegEl(s); t.body.appendChild(s.el); }
        if (s.kind === 'text') syncText(s);
      }
    }
    t.lastRender = performance.now();
    if (near) scrollBottom(p);
    // Test kancası: yalnızca DC_FAKE_STREAM ile başlatılan geliştirme ölçümünde dizi tanımlanır.
    if (window.__dcTimings) window.__dcTimings.push(t.lastRender - t0);
  }

  // Akış sırasında en fazla 120 ms'de bir yeniden çizim (throttle).
  const RENDER_GAP_MS = 120;
  function scheduleRender(p) {
    const t = p.turn;
    if (!t || t.raf || t.timer) return;
    const wait = Math.max(0, RENDER_GAP_MS - (performance.now() - (t.lastRender || 0)));
    t.timer = setTimeout(() => {
      if (!p.turn) return;
      p.turn.timer = 0;
      p.turn.raf = requestAnimationFrame(() => {
        if (!p.turn) return;
        p.turn.raf = 0;
        renderTurn(p);
      });
    }, wait);
  }

  function finishTurn(p) {
    if (!p.turn) return;
    if (p.turn.raf) cancelAnimationFrame(p.turn.raf);
    if (p.turn.timer) clearTimeout(p.turn.timer);
    // Aktarım için yalnızca metin segmentleri (araç kartları ve hatalar hariç); placeholder'dan önce alınır.
    const replyBody = p.turn.segs.filter((s) => s.kind === 'text').map((s) => s.text).join('\n\n');
    const msg = p.turn.msg;
    if (!p.turn.segs.length) p.turn.segs.push({ kind: 'text', text: tr('(yanıt yok)') });
    renderTurn(p);
    // Son kez: açık kuyruk da kapanır (yarım ``` kod kutusu olarak kalır), tam render ile aynı çıktı.
    for (const s of p.turn.segs) if (s.kind === 'text' && s.el) finalizeText(s);
    p.turn = null;
    p.el.panel.classList.remove('is-streaming');
    if (msg && replyBody.trim()) {
      replyText.set(msg, replyBody);
      const tools = document.createElement('div');
      tools.className = 'msg-tools';
      tools.innerHTML = tr('<button type="button" class="btn ghost sm xfer-btn" title="Diğer yuvaya aktarma seçenekleri">⇄ Diğer yuva</button>');
      msg.appendChild(tools);
    }
  }

  function pushSeg(p, seg) {
    ensureTurn(p);
    p.turn.segs.push(seg);
    scheduleRender(p);
  }

  function addText(p, text, sep) {
    ensureTurn(p);
    const segs = p.turn.segs;
    const last = segs[segs.length - 1];
    if (last && last.kind === 'text') {
      last.text += (sep ? '\n\n' : '') + text;
    } else {
      segs.push({ kind: 'text', text });
    }
    p.turn.hasText = true;
    scheduleRender(p);
  }

  // Kayıtlı yazışmayı (session-live.js) canlı akışla aynı çizimle ekrana koyar. host: oturumun mesaj alanı.
  function renderLog(host, items) {
    const box = document.createElement('div');
    const q = { id: '', label: '', turn: null, big: null, el: { panel: document.createElement('div'), msgs: box } };
    for (const it of Array.isArray(items) ? items : []) {
      if (it.t === 'sen') appendUser(q, it.text);
      else if (it.t === 'ayrac') {
        const d = document.createElement('div');
        d.className = 'prov-divider';
        d.setAttribute('role', 'separator');
        d.textContent = it.text;
        box.appendChild(d);
      } else if (it.t === 'yanit') {
        q.label = provLabel(it.provider);
        startTurn(q);
        q.turn.segs = it.segs.map((s) => ({ ...s }));
        finishTurn(q);
      }
    }
    host.append(...box.childNodes);
  }

  // ---- CLI olayları ----
  window.dc.onCliEvent((ev) => {
    const p = window.DCSessionTabs ? window.DCSessionTabs.forEvent(panels[ev.panel], ev) : panels[ev.panel];
    if (!p) return;
    switch (ev.type) {
      case 'start':
        ensureTurn(p);
        break;
      case 'session':
        break;
      case 'text_delta':
        if (!ev.text) break;
        ensureTurn(p);
        p.turn.sawDelta = true; // parça akışı geldiyse tam 'text' olayı aynı metni ikinci kez eklemez
        addText(p, ev.text, false);
        break;
      case 'text':
        ensureTurn(p);
        if (!p.turn.sawDelta && ev.text) addText(p, ev.text, true);
        break;
      case 'tool':
        pushSeg(p, { kind: 'tool', name: ev.name, input: ev.input || '' });
        break;
      case 'result':
        ensureTurn(p);
        if (ev.isError) pushSeg(p, { kind: 'err', text: ev.text || tr('Hata') });
        else if (!p.turn.hasText && ev.text) addText(p, ev.text, false);
        break;
      case 'raw':
        pushSeg(p, { kind: 'raw', text: ev.text });
        break;
      case 'stderr':
        if (ev.text && ev.text.trim()) pushSeg(p, { kind: 'err', text: ev.text.trimEnd() });
        break;
      case 'auth':
        // Metin ana süreçten geldiyse (gpt) onu göster; yoksa sağlayıcıya özgü kendi mesajımız.
        pushSeg(p, { kind: 'err', text: ev.text || (p.provider === 'claude'
          ? tr('claude girişi gerekli: bir terminalde `claude` çalıştırıp /login yap (kod/şifreyi uygulamaya girme).')
          : p.provider === 'gpt'
            ? tr('codex girişi gerekli: bir terminalde `codex` çalıştırıp giriş yap (kod/şifreyi uygulamaya girme).')
            : tr('agy girişi gerekli: bir terminalde `agy` çalıştırıp giriş yap (kod/şifreyi uygulamaya girme).')) });
        break;
      case 'stall':
        pushSeg(p, { kind: 'warn', text: tr`Uzun süredir çıktı yok (${ev.minutes} dk). Süreç hâlâ çalışıyor; gerekirse Durdur ile bitir.` });
        break;
      case 'error':
        pushSeg(p, { kind: 'err', text: tr('Hata: ') + ev.text });
        break;
      case 'exit':
        ensureTurn(p);
        // Kullanıcı "Durdur" dediyse kırmızı hata gösterme.
        if (ev.stopped) pushSeg(p, { kind: 'warn', text: tr('Durduruldu.') });
        else if (ev.code !== 0) pushSeg(p, { kind: 'err', text: tr`Süreç kodu ${ev.code} ile bitti` + (ev.detail ? '\n' + ev.detail : '') });
        p.busy = false;
        finishTurn(p);
        renderStatus(p);
        updateActivity();
        break;
      default:
        break;
    }
  });

  // ---- Gönderme ----
  // Gönderim başarısızsa busy asla takılı kalmaz (finally).
  // permOnce: yalnız bu mesaj için izin düzeyi (yetki bildirimi).
  async function sendTo(p, text, permOnce) {
    text = (text || '').trim();
    if (!text || !cliPaths[p.provider] || p.busy) return false;
    p.busy = true;
    renderStatus(p);
    updateActivity();
    appendUser(p, text);
    startTurn(p);
    let started = false;
    try {
      const res = await window.dc.cliSend({
        panel: p.id,
        provider: p.provider,
        message: text,
        model: p.model,
        effort: p.effort,
        cwd: p.cwd,
        sid: p.sid || '',
        permOnce: typeof permOnce === 'string' ? permOnce : '',
      });
      if (res && res.ok) {
        started = true;
        return true;
      }
      pushSeg(p, { kind: 'err', text: (res && res.error) || tr('Gönderilemedi') });
      return false;
    } catch (err) {
      pushSeg(p, { kind: 'err', text: tr('Gönderim hatası: ') + (err && err.message ? err.message : err) });
      return false;
    } finally {
      if (!started) {
        p.busy = false;
        finishTurn(p);
        renderStatus(p);
        updateActivity();
      }
    }
  }

  // Giriş kutusu gönderimden önce temizlenir; gönderim reddedilirse metin geri konur.
  async function sendFromInput(p) {
    const text = p.el.input.value;
    if (!text.trim() || p.busy) return;
    p.el.input.value = '';
    const ok = await sendTo(p, text);
    if (!ok && !p.el.input.value) p.el.input.value = text;
  }

  const sendAllText = $('#sendAllText');
  async function sendAll() {
    const text = sendAllText.value;
    if (!text.trim()) return;
    sendAllText.value = '';
    const results = await Promise.all(SLOTS.map((slot) => sendTo(panels[slot], text)));
    if (!results.some(Boolean) && !sendAllText.value) sendAllText.value = text;
  }
  $('#sendAllBtn').addEventListener('click', sendAll);
  sendAllText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendAll();
    }
  });

  // ---- Genişlik ayırıcı ----
  const split = $('#split');
  const splitter = $('#splitter');
  let ratio = clamp(Number(store.get('split', 0.5)) || 0.5, 0.2, 0.8);
  function applySplit() {
    split.style.gridTemplateColumns = `${ratio}fr 6px ${1 - ratio}fr`;
    splitter.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  }
  applySplit();
  const endDrag = (e) => {
    if (splitter.hasPointerCapture && splitter.hasPointerCapture(e.pointerId)) splitter.releasePointerCapture(e.pointerId);
    splitter.classList.remove('drag');
    store.set('split', ratio);
  };
  splitter.addEventListener('pointerdown', (e) => {
    splitter.setPointerCapture(e.pointerId);
    splitter.classList.add('drag');
  });
  splitter.addEventListener('pointermove', (e) => {
    if (!splitter.hasPointerCapture(e.pointerId)) return;
    const r = split.getBoundingClientRect();
    ratio = clamp((e.clientX - r.left) / r.width, 0.2, 0.8);
    applySplit();
  });
  splitter.addEventListener('pointerup', endDrag);
  splitter.addEventListener('pointercancel', endDrag);
  splitter.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    ratio = clamp(ratio + (e.key === 'ArrowLeft' ? -0.02 : 0.02), 0.2, 0.8);
    applySplit();
    store.set('split', ratio);
  });

  // ---- Sekmeler ----
  let browserInited = false;
  function showTab(name) {
    $$('.tab').forEach((b) => {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    // Arka plan efektleri tarayıcı sekmesinde durur (performans).
    if (window.FX) window.FX.setPaused(name === 'browser');
    if (name === 'browser' && !browserInited) {
      browserInited = true;
      newTab('');
    }
  }
  $$('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  window.dc.onTabShortcut((name) => showTab(name));

  // ---- Tam ekran ----
  const fsBtn = $('#fsBtn');
  function setFs(on) {
    fsBtn.innerHTML = on ? tr('⤓ <span class="lbl">Pencereli</span>') : tr('⛶ <span class="lbl">Tam ekran</span>');
    fsBtn.classList.toggle('primary', on);
  }
  fsBtn.addEventListener('click', () => window.dc.toggleFullscreen());
  window.dc.onFullscreen(setFs);
  window.dc.isFullscreen().then(setFs);

  // ---- Masaüstü bildirimleri ----
  const notifyBtn = $('#notifyBtn');
  const soundBtn = $('#soundBtn');
  let notifyOn = store.get('notify.enabled', true) === true;
  let soundOn = store.get('notify.sound', false) === true;
  let audioCtx = null;

  // AudioContext tembel oluşur. İlk oluşum ses düğmesi tıklamasında (kullanıcı hareketi) yapılır ki
  // sonradan ana süreçten gelen bildirim bipi de çalabilsin.
  function ensureAudio() {
    if (audioCtx) return audioCtx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audioCtx = Ctx ? new Ctx() : null;
    return audioCtx;
  }
  // Harici dosya yok: kısa, yumuşak bir sinüs bipi (880 Hz, ~0.15 sn).
  function playBeep() {
    try {
      const ctx = ensureAudio();
      if (!ctx) return;
      const start = () => {
        const t0 = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.08, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.16);
      };
      if (ctx.state === 'suspended') ctx.resume().then(start, () => {});
      else start();
    } catch (err) {
      /* ses desteklenmiyor: sessizce geç */
    }
  }

  function paintNotify() {
    notifyBtn.innerHTML = (notifyOn ? '🔔' : '🔕') + tr(' <span class="lbl">Bildirim</span>');
    notifyBtn.classList.toggle('primary', notifyOn);
    notifyBtn.setAttribute('aria-pressed', String(notifyOn));
    notifyBtn.title = notifyOn ? tr('Masaüstü bildirimi açık (pencere arkadayken haber verir)') : tr('Masaüstü bildirimi kapalı');
    soundBtn.innerHTML = (soundOn ? '🔊' : '🔇') + tr(' <span class="lbl">Ses</span>');
    soundBtn.classList.toggle('primary', soundOn);
    soundBtn.setAttribute('aria-pressed', String(soundOn));
    soundBtn.title = soundOn ? tr('Bildirim sesi açık') : tr('Bildirim sesi kapalı');
  }
  function pushNotify() {
    window.dc.setNotify({ enabled: notifyOn, sound: soundOn }).catch(() => {});
  }
  notifyBtn.addEventListener('click', () => {
    notifyOn = !notifyOn;
    store.set('notify.enabled', notifyOn);
    paintNotify();
    pushNotify();
  });
  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    store.set('notify.sound', soundOn);
    paintNotify();
    pushNotify();
    if (soundOn) playBeep(); // ön izleme
  });
  window.dc.onBeep(() => playBeep());
  window.dc.onFocusPanel((panel) => {
    if (!panels[panel]) return;
    showTab('console');
    panels[panel].el.input.focus();
  });
  paintNotify();
  pushNotify();

  // ---- Işık zinciri (yılbaşı teması, CSS ile görünür) ----
  $('#lights').innerHTML = Array.from({ length: 40 }, (_, i) =>
    `<i style="--i:${i};--c:${['#c8433b', '#d8a84a', '#2f9e5b'][i % 3]}"></i>`).join('');

  // ---- Müzik ----
  const audio = $('#audio');
  const ytWrap = $('#ytWrap');
  const ytFrame = $('#ytFrame');
  const plEl = $('#playlist');
  const nowTitle = $('#nowTitle');
  const nowSub = $('#nowSub');
  const miniTitle = $('#miniTitle');
  const miniPlay = $('#miniPlay');
  const btnPlay = $('#btnPlay');
  const btnShuffle = $('#btnShuffle');
  const btnRepeat = $('#btnRepeat');
  const seek = $('#seek');
  const volume = $('#volume');
  const volMini = $('#miniVolume'); // alt çubuk ses kaydırıcısı (aynı durum)
  const muteBtn = $('#miniMute');   // alt çubuk sessize al düğmesi
  const musicMsg = $('#musicMsg');

  const YT = window.DCYt;
  const MD = window.DCMusicDefaults; // tema varsayılanları + ses yardımcıları (music-defaults.js)
  const YT_ORIGIN = 'https://www.youtube.com';

  // Çalma listesi öğeleri: yerel dosya {name, src} | YouTube {type:'yt-video'|'yt-playlist', id, list?, name}
  const isYtItem = (t) => !!t && (t.type === 'yt-video' || t.type === 'yt-playlist');
  // Kayıttan gelen YouTube öğesini doğrula (yalnızca tür+kimlik+başlık); yerel öğeler olduğu gibi kalır.
  function restoreItem(t) {
    if (!t || typeof t !== 'object') return null;
    if (!isYtItem(t)) return t;
    const ok = t.type === 'yt-video' ? YT.isVideoId(t.id) : YT.isListId(t.id);
    if (!ok) return null;
    const item = { type: t.type, id: t.id, name: typeof t.name === 'string' ? t.name.slice(0, 120) : 'YouTube · ' + t.id };
    if (t.type === 'yt-video' && t.list !== undefined) {
      if (!YT.isListId(t.list)) return null;
      item.list = t.list;
    }
    return item;
  }
  let playlist = store.get('playlist', []).map(restoreItem).filter(Boolean);
  let idx = -1;
  // "Sıradaki olarak ekle" kuyruğu: çalma listesi öğelerinin referansları (bellekte, kalıcı değil).
  let queue = [];
  let shuffle = store.get('shuffle', false);
  let repeat = store.get('repeat', 'off'); // off | all | one
  let ytMode = false;
  let ytPlaying = false;
  let ytCur = null;   // yüklü YouTube kaynağı: {vid, list, mix}
  let ytTitle = '';   // idx = -1 iken (doğrudan çalınan YouTube) gösterilen başlık
  let radioHook = null; // radio-ui.js: yerel çalma başlayınca radyodan çıkmak için çağrılır
  let ytReady = false; // iframe'den YouTube mesajı alındı: postMessage komutları güvenilir
  const ytInfo = { pos: null, at: 0, vid: null, state: -1 }; // oynatıcının bildirdiği konum (radyo için)

  // ---- Müzik paylaşımı (sohbet): yalnız "Dinlediğim müziği arkadaşlarıma göster" açıkken ----
  // Gönderilen: YouTube kimliği + ad + (biliniyorsa) konum. Yerel dosya ve ses bağlantısı ASLA gönderilmez.
  // Kural: shareMusic kapalıyken bu bloktan hiçbir chat çağrısı yapılmaz (kapanışta null chat-store-ui'den gider).
  const chatApi = window.dc && window.dc.chat;
  const chatStoreApi = window.dc && window.dc.chatStore;
  const SHARE_MIN_MS = 5000;          // aynı kanal: en çok 5 sn'de bir gönderim
  const LOCAL_NOTE = tr('Yerel dosya, paylaşılamaz');
  let shareMusicOn = false;
  let shareKey = '';                  // son gönderilen parçanın anahtarı (konum hariç)
  let shareAt = 0;                    // son gönderim zamanı
  let sharePending = null;            // 5 sn kuralı nedeniyle bekleyen parça {np, key}
  let shareTimer = 0;

  // Şu an çalan: {np} (YouTube), {local:true} (yerel/ses bağlantısı) ya da null (çalan yok)
  function currentShare() {
    if (ytMode && ytCur) {
      const id = YT.isVideoId(ytCur.vid) ? ytCur.vid : null;
      const list = YT.isListId(ytCur.list) ? ytCur.list : null;
      if (!id && !list) return null;
      const cur = idx >= 0 ? playlist[idx] : null;
      const name = String((cur ? cur.name : ytTitle) || 'YouTube').slice(0, 100);
      const np = { name };
      if (id) np.id = id;
      if (list) np.list = list;
      // Konum: yalnız biliniyorsa (oynatıcı bildirdiyse), tamsayı saniye, 0..86400
      if (ytInfo.pos !== null) {
        const p = Math.floor(ytInfo.pos + (ytPlaying ? (performance.now() - ytInfo.at) / 1000 : 0));
        if (Number.isFinite(p) && p >= 0 && p <= 86400) np.pos = p;
      }
      return { np };
    }
    if (!ytMode && idx >= 0 && playlist[idx]) return { local: true };
    return null;
  }

  // Kimlik anahtarı: aynı parça için konumun DEĞERİ değişince tekrar gönderilmez; yalnız konumun
  // ilk kez bilinmesi (hp) bir kez daha gönderim sebebidir (böylece "birlikte dinle" konumu bir kez gider)
  function shareKeyOf(np) {
    return np ? JSON.stringify({ id: np.id || null, list: np.list || null, name: np.name, hp: np.pos !== undefined ? 1 : 0 }) : '';
  }

  function flushShare() {
    const p = sharePending;
    sharePending = null;
    if (!p || !shareMusicOn || !chatApi || typeof chatApi.setNowPlaying !== 'function') return;
    if (p.key === shareKey) return;
    shareKey = p.key;
    shareAt = Date.now();
    // Konum gönderim anında taze alınır; parça aynı kaldıysa bekleyen çerçevenin np'si kullanılır
    const sh = currentShare();
    const fresh = sh && sh.np && shareKeyOf(sh.np) === p.key ? sh.np : null;
    const np = fresh || p.np;
    try { Promise.resolve(chatApi.setNowPlaying(np)).catch(() => {}); } catch (_) { /* yok say */ }
  }

  function publishShare(np) {
    const key = shareKeyOf(np);
    if (key === shareKey && !sharePending) return;
    sharePending = { np, key };
    const wait = SHARE_MIN_MS - (Date.now() - shareAt);
    if (wait <= 0) { clearTimeout(shareTimer); shareTimer = 0; flushShare(); return; }
    if (!shareTimer) shareTimer = setTimeout(() => { shareTimer = 0; flushShare(); }, wait);
  }

  // Çalan öğe değişince / başlayınca / durunca çağrılır. shareMusic kapalıyken hiçbir şey yapmaz.
  function syncNowPlaying() {
    if (!shareMusicOn) return;
    const sh = currentShare();
    if (sh && sh.local) {
      publishShare(null);
      if (!musicMsg.textContent || musicMsg.textContent === LOCAL_NOTE) musicMsg.textContent = LOCAL_NOTE;
      return;
    }
    publishShare(sh && sh.np ? sh.np : null);
  }

  function applySharePrefs(s) {
    const pr = s && s.prefs && typeof s.prefs === 'object' ? s.prefs : null;
    const on = !!pr && pr.shareMusic === true;
    if (on === shareMusicOn) return;
    shareMusicOn = on;
    if (!on) {
      clearTimeout(shareTimer);
      shareTimer = 0;
      sharePending = null;
      shareKey = '';
      return;
    }
    syncNowPlaying();
  }

  if (chatStoreApi) {
    if (typeof chatStoreApi.onEvent === 'function') chatStoreApi.onEvent((ev) => { if (ev && ev.state) applySharePrefs(ev.state); });
    if (typeof chatStoreApi.get === 'function') {
      Promise.resolve(chatStoreApi.get()).then((r) => { if (r && r.ok !== false && r.state) applySharePrefs(r.state); }, () => {});
    }
  }

  // Arkadaşın "♪ Dinle" isteği (chat-ui.js çağırır): yalnız doğrulanmış YouTube kimlikleri; tek seferlik çalma,
  // listeye EKLENMEZ. Başarıda true; geçersizse musicMsg'e yazar ve false döner.
  window.__dcListen = function (np) {
    const bad = () => { musicMsg.textContent = tr('Geçersiz paylaşım'); return false; };
    if (!np || typeof np !== 'object') return bad();
    if (np.id !== undefined && !YT.isVideoId(np.id)) return bad();
    if (np.list !== undefined && !YT.isListId(np.list)) return bad();
    const vid = YT.isVideoId(np.id) ? np.id : null;
    const list = YT.isListId(np.list) ? np.list : null;
    if (!vid && !list) return bad();
    const ref = { vid, list, mix: !!list && list.startsWith('RD') };
    const start = Number.isInteger(np.pos) && np.pos > 0 && np.pos <= 86400 ? np.pos : 0;
    if (!YT.embedUrl(Object.assign({ start }, ref))) return bad();
    const name = typeof np.name === 'string' && np.name ? np.name.slice(0, 100) : 'YouTube';
    startYt(ref, -1, name, start);
    return true;
  };
  let dragging = false;

  // Ses tek kaynak: düzey 'volume', sessiz 'volume.muted', sessizden önceki düzey 'volume.premute'.
  // Kayıtlı ses yoksa %15. Müzik kaydırıcısı ve alt çubuk aynı yolu (setVolumeUI) kullanır.
  // Elle ayarlanmış ses ('volume' kaydı var) korunur; yoksa temaya göre varsayılan (doom %5, diğerleri %15).
  const volUserSet = () => store.get('volume', null) !== null;
  const themeNow = () => ((window.Themes && Themes.current && Themes.current()) || 'gece');
  const volBase = volUserSet() ? MD.clampVolume(store.get('volume', MD.DEFAULT_VOLUME)) : MD.defaultVolumeFor(themeNow());
  let volState = {
    volume: volBase,
    muted: store.get('volume.muted', false) === true,
    premute: store.get('volume.premute', null) === null ? volBase : MD.clampVolume(store.get('volume.premute', MD.DEFAULT_VOLUME)),
  };
  // Durumu yerel sese ve iki kaydırıcıya/sessize al düğmesine yansıtır (kaydetmez).
  function paintVolume() {
    const eff = MD.effectiveVolume(volState); // sessizde 0
    audio.volume = eff;
    volume.value = eff;
    volMini.value = eff;
    muteBtn.textContent = volState.muted ? '🔇' : '🔊';
    muteBtn.classList.toggle('on', volState.muted);
    muteBtn.setAttribute('aria-pressed', volState.muted ? 'true' : 'false');
    const lbl = volState.muted ? tr('Sesi aç') : tr('Sessize al');
    muteBtn.setAttribute('aria-label', lbl);
    muteBtn.title = lbl;
  }
  // Tek giriş noktası: eylemi uygular, kaydeder, ekrana yansıtır; YouTube açıksa onun sesi de güncellenir.
  function setVolumeUI(action) {
    volState = MD.nextVolumeState(volState, action);
    store.set('volume', volState.volume);
    store.set('volume.muted', volState.muted);
    store.set('volume.premute', volState.premute);
    paintVolume();
    if (ytMode) applyYtVolume();
  }
  paintVolume();
  // Tema değişince, ses hiç elle ayarlanmadıysa o temanın varsayılanına geç (kaydetmeden).
  function applyThemeVolume() {
    if (volUserSet()) return;
    const v = MD.defaultVolumeFor(themeNow());
    volState = { volume: v, muted: volState.muted, premute: v };
    paintVolume();
    if (ytMode) applyYtVolume();
  }

  function fmt(s) {
    if (!isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60).toString().padStart(2, '0');
    return `${m}:${sec}`;
  }

  // Süre/konum göstergesini sıfırla (liste temizlenince ya da çalan parça silinince).
  function resetTimeline() {
    $('#tCur').textContent = '0:00';
    $('#tDur').textContent = '0:00';
    seek.value = 0;
    dragging = false;
  }

  // Öğeler DOM API ile kurulur: başlıklar textContent olarak yazılır (innerHTML yok).
  function renderPlaylist() {
    plEl.textContent = '';
    if (!playlist.length) {
      const empty = document.createElement('li');
      empty.style.cursor = 'default';
      empty.textContent = tr('Liste boş');
      plEl.appendChild(empty);
      return;
    }
    playlist.forEach((t, i) => {
      const li = document.createElement('li');
      li.dataset.i = String(i);
      if (i === idx) li.classList.add('cur');
      const ico = document.createElement('span');
      ico.className = 'pl-ico';
      ico.setAttribute('aria-hidden', 'true');
      ico.textContent = t.type === 'yt-playlist' ? '📃' : t.type === 'yt-video' ? '▶' : '🎵';
      const name = document.createElement('span');
      name.className = 'pl-name';
      name.textContent = t.name;
      const del = document.createElement('button');
      del.className = 'pl-del';
      del.dataset.d = String(i);
      del.title = tr('Listeden çıkar');
      del.setAttribute('aria-label', tr('Listeden çıkar'));
      del.textContent = '×';
      li.append(ico, name, del);
      plEl.appendChild(li);
    });
  }

  function renderNow() {
    const cur = idx >= 0 ? playlist[idx] : null;
    const title = ytMode ? (cur ? cur.name : ytTitle) : cur ? cur.name : tr('Hiçbir şey çalmıyor');
    nowTitle.textContent = title;
    nowSub.textContent = ytMode
      ? (cur ? `YouTube · ${idx + 1} / ${playlist.length}` : 'YouTube')
      : idx >= 0 ? `${idx + 1} / ${playlist.length}` : tr('Dosya ekle ya da bir URL yapıştır');
    miniTitle.textContent = title;
    const playing = isPlayingNow();
    btnPlay.textContent = playing ? '❚❚' : '▶';
    miniPlay.textContent = playing ? '❚❚' : '▶';
    miniPlay.classList.toggle('caliyor', playing); // piksel ikonlu temalar duruma göre çizer
    btnShuffle.classList.toggle('on', shuffle);
    btnRepeat.classList.toggle('on', repeat !== 'off');
    btnRepeat.textContent = repeat === 'one' ? '🔂' : '🔁';
    btnRepeat.dataset.tekrar = repeat; // piksel ikonlu tema doğru çizimi seçsin
    updateActivity();
    syncNowPlaying();
  }

  function stopYT() {
    if (!ytMode) return;
    ytMode = false;
    ytPlaying = false;
    ytCur = null;
    ytReady = false;
    ytFrame.src = 'about:blank';
    ytWrap.hidden = true;
    syncNowPlaying();
  }

  // YouTube kaynağını yükler. i: çalma listesindeki indeks (doğrudan çalınan için -1).
  function startYt(ref, i, title, start) {
    if (radioHook) radioHook();
    audio.pause();
    resetTimeline();
    idx = i;
    ytMode = true;
    ytPlaying = true;
    ytReady = false;
    ytInfo.pos = null; ytInfo.vid = null; ytInfo.state = -1;
    ytTitle = title;
    ytCur = { vid: ref.vid, list: ref.list, mix: ref.mix };
    ytWrap.hidden = false;
    // start: yalnız "birlikte dinle" (__dcListen) için; ytCur'de saklanmaz (tekrar/sonraki yüklemelerde kullanılmaz)
    ytFrame.src = YT.embedUrl(Object.assign({}, ytCur, { start: start || 0 }));
    musicMsg.textContent = '';
    renderPlaylist();
    renderNow();
  }

  // YouTube oynatıcısına IFrame API komutu. Yalnızca oynatıcı mesaj vermeye başladıysa (ytReady) gönderilir.
  function ytCmd(func, args) {
    if (!ytMode || !ytReady || !ytFrame.contentWindow) return false;
    try {
      ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), YT_ORIGIN);
      return true;
    } catch (e) {
      return false;
    }
  }

  // Kaydırıcının güncel sesini YouTube oynatıcısına uygular. YouTube yeni öğede sesi kendi sıfırlayabildiği
  // için her öğe başladığında (ve oynatıcı hazır olduğunda) çağrılır.
  function applyYtVolume() {
    ytCmd('setVolume', [MD.ytVolumeLevel(Number(volume.value))]);
  }

  function ytHandshake() {
    if (!ytMode || ytFrame.getAttribute('src') === 'about:blank' || !ytFrame.contentWindow) return;
    try {
      ytFrame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), YT_ORIGIN);
    } catch (e) { /* yoksay: düşerse ytReady false kalır, eski davranış devreye girer */ }
  }

  let playIndex = function playIndex(i) {
    if (i < 0 || i >= playlist.length) return;
    const item = playlist[i];
    if (isYtItem(item)) {
      const ref = item.type === 'yt-video'
        ? { vid: item.id, list: item.list || null }
        : { vid: null, list: item.id };
      ref.mix = !!ref.list && ref.list.startsWith('RD');
      if (!YT.embedUrl(ref)) { musicMsg.textContent = tr('Bu YouTube öğesi geçersiz.'); return; }
      startYt(ref, i, item.name);
      return;
    }
    stopYT();
    idx = i;
    audio.src = item.src;
    audio.play().catch((err) => {
      if (err && err.name !== 'AbortError') musicMsg.textContent = tr('Oynatılamadı: ') + err.message;
    });
    musicMsg.textContent = '';
    renderPlaylist();
    renderNow();
  };

  // Sonraki öğe: kuyruk (yalnız ileri) > karıştır > sıra/tekrar. Saf kural music-defaults.js nextAfter'da.
  function pickNext(step) {
    queue = MD.queuePrune(playlist, queue);
    return MD.nextAfter({ playlist, idx, queue, shuffle, repeat, step, rng: Math.random });
  }
  // Kuyruktaki sıradaki öğenin indeksi (yoksa -1); önce ayıklanmış kuyruk kullanılır.
  function pickQueued() {
    queue = MD.queuePrune(playlist, queue);
    return MD.queueNextIndex(playlist, queue);
  }

  function togglePlay() {
    if (ytMode) {
      // Konum korunsun diye önce postMessage; oynatıcı henüz hazır değilse eski yönteme (about:blank) düşülür.
      const blank = ytFrame.getAttribute('src') === 'about:blank';
      if (ytPlaying) {
        if (!ytCmd('pauseVideo')) ytFrame.src = 'about:blank';
        ytPlaying = false;
      } else if (blank) {
        ytFrame.src = YT.embedUrl(ytCur);
        ytReady = false;
        ytPlaying = true;
      } else {
        if (!ytCmd('playVideo')) ytFrame.src = YT.embedUrl(ytCur);
        ytPlaying = true;
      }
      renderNow();
      return;
    }
    if (!audio.src) {
      // Hiçbir şey yüklü değil. Liste boşsa tema önerisi eklenip çalınır; doluysa yalnızca kullanıcının listesi çalınır.
      if (playlist.length) playIndex(idx >= 0 ? idx : 0);
      else playThemeMusic();
      return;
    }
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }

  // YouTube adresi için ortak ayrıştırma. Dönüş: ref | null (null ise mesaj gösterilmiş olabilir).
  function parseYtOrMsg(url) {
    const ref = YT.parseYouTube(url);
    if (!ref && YT.isYouTubeUrl(url)) musicMsg.textContent = tr('Geçersiz YouTube linki.');
    return ref;
  }

  function ytDefaultName(ref) {
    return 'YouTube · ' + (ref.vid || ref.list);
  }

  // Doğrudan çal: liste dışında, tek seferlik.
  function playUrl(raw) {
    const url = (raw || '').trim();
    if (!url) return;
    const ref = parseYtOrMsg(url);
    if (ref) {
      startYt(ref, -1, ytDefaultName(ref));
      return;
    }
    if (YT.isYouTubeUrl(url)) return;
    if (!/^https:\/\//i.test(url)) {
      musicMsg.textContent = tr('Yalnızca https adresleri kabul edilir (http reddedildi). YouTube linki de olabilir.');
      return;
    }
    playlist.push({ name: url.length > 60 ? url.slice(0, 57) + '…' : url, src: url });
    store.set('playlist', playlist);
    playIndex(playlist.length - 1);
  }

  // Başlığı main süreçten al (oEmbed). Alınamazsa ad olduğu gibi kalır.
  function fetchYtName(item) {
    const canon = YT.canonicalUrl(item.type === 'yt-video' ? { vid: item.id } : { list: item.id });
    if (!canon || !window.dc || typeof window.dc.ytTitle !== 'function') return;
    window.dc.ytTitle(canon).then((title) => {
      if (!title || playlist.indexOf(item) < 0) return;
      item.name = title;
      store.set('playlist', playlist);
      renderPlaylist();
      if (ytMode && idx >= 0 && playlist[idx] === item) renderNow();
    }).catch(() => {});
  }

  // "Sıradaki olarak ekle": öğeyi aktif öğenin hemen arkasına koyar ve kuyruğa alır; çalan parça kesilmez.
  // Hiçbir şey çalmıyorsa (liste boş ya da idx<0 ve YouTube modu kapalı) doğrudan çalar.
  function addNext(item) {
    const idle = playlist.length === 0 || (idx < 0 && !ytMode);
    const pos = MD.queueInsertPos(playlist, idle ? -1 : idx, queue);
    playlist.splice(pos, 0, item);
    store.set('playlist', playlist);
    if (isYtItem(item)) fetchYtName(item);
    if (idle) {
      playIndex(pos); // kuyruğa almaz: doğrudan çalınır (playIndex sarmalayıcısı kuyruğu zaten temizler)
      return pos;
    }
    queue.push(item);
    renderPlaylist();
    renderNow();
    return pos;
  }

  // "+ Listeye ekle": YouTube video/liste bağlantısını çalma listesine ekler (çalmaz).
  function addYtToList() {
    const raw = ($('#urlInput').value || '').trim();
    if (!raw) return;
    const ref = parseYtOrMsg(raw);
    if (!ref) {
      if (!YT.isYouTubeUrl(raw)) musicMsg.textContent = tr('Listeye yalnızca YouTube linki eklenebilir.');
      return;
    }
    const item = ytItemFromRef(ref);
    playlist.push(item);
    store.set('playlist', playlist);
    renderPlaylist();
    renderNow();
    musicMsg.textContent = '';
    $('#urlInput').value = '';
    fetchYtName(item);
  }

  // ---- Tema varsayılan müziği (music-defaults.js) ----
  // Varsayılan liste yalnızca "Tema müziğini çal" düğmesine (ya da liste boşken mini oynat düğmesine) basılınca eklenir.
  const currentTheme = () => (window.Themes && Themes.current()) || 'gece';

  // YouTube referansından çalma listesi öğesi (addYtToList ve tema varsayılanı ortak kullanır).
  function ytItemFromRef(ref, name) {
    const label = name || ytDefaultName(ref);
    if (ref.vid) {
      const item = { type: 'yt-video', id: ref.vid, name: label };
      if (ref.list) item.list = ref.list;
      return item;
    }
    return { type: 'yt-playlist', id: ref.list, name: label };
  }
  const sameItem = (a, b) => a.type === b.type && a.id === b.id && (a.list || null) === (b.list || null);

  // Temanın varsayılan öğesi; bağlantı ayrıştırılamazsa null.
  function themeDefaultItem(themeId) {
    const ref = YT.parseYouTube(MD.urlFor(themeId));
    return ref ? ytItemFromRef(ref, tr('Tema müziği · ') + (themeId === MD.DOOM_ID ? 'Doom soundtrack' : tr('önerilen karışım'))) : null;
  }

  // Öğeyi listeye ekler (zaten varsa tekrar eklemez); listedeki indeksini döndürür.
  function ensureListed(want) {
    let i = playlist.findIndex((t) => sameItem(t, want));
    if (i < 0) {
      playlist.push(want);
      store.set('playlist', playlist);
      i = playlist.length - 1;
      renderPlaylist();
      fetchYtName(want);
    }
    return i;
  }
  // Varsayılanı listeye ekler; listedeki indeksini döndürür (öğe yoksa -1).
  function ensureThemeDefault(themeId) {
    const want = themeDefaultItem(themeId);
    return want ? ensureListed(want) : -1;
  }

  // "Tema müziğini çal" ve nothing-loaded durumunda oynat düğmesi: varsayılanı ekle ve çal.
  function playThemeMusic() {
    const i = ensureThemeDefault(currentTheme());
    if (i < 0) { musicMsg.textContent = tr('Tema müziği bağlantısı geçersiz.'); return; }
    playIndex(i);
  }

  $('#btnThemeMusic').addEventListener('click', playThemeMusic);

  // ---- Temanın kendi müziği + Otomatik çal (theme-music-utils.js saf kuralları) ----
  const TM = window.DCThemeMusic;
  const btnThemeOwn = $('#btnThemeOwn');
  const btnThemeAuto = $('#btnThemeAuto');
  const themeMusicHint = $('#themeMusicHint');
  const THEME_OWN_MISSING = tr('Bu tema için henüz bağlantı yok');
  const THEME_HINT_DEFAULT = tr('Bu temanın önerilen listesi çalma listesine eklenir ve başlar');
  let themeAuto = TM.loadAutoPref(store.get('themeAutoPlay', true)); // varsayılan AÇIK

  // Temanın kendi bağlantısının çalma listesi öğesi; bağlantı yoksa ya da geçersizse null.
  function themeOwnItem(themeId) {
    const ref = TM.themeOwnRef(themeId, MD.THEME_LINKS, YT.parseYouTube);
    return ref ? ytItemFromRef(ref) : null;
  }
  // Düğme durumu, açıklama ve Otomatik çal göstergesi (tema değişince de çağrılır).
  function refreshThemeMusicUi() {
    const hasOwn = !!themeOwnItem(currentTheme());
    btnThemeOwn.disabled = !hasOwn;
    btnThemeOwn.title = hasOwn ? tr('Bu temanın kendi müziğini çalar') : THEME_OWN_MISSING;
    themeMusicHint.textContent = hasOwn ? THEME_HINT_DEFAULT : THEME_OWN_MISSING;
    btnThemeAuto.setAttribute('aria-pressed', String(themeAuto));
    btnThemeAuto.classList.toggle('on', themeAuto);
    btnThemeAuto.textContent = themeAuto ? tr('✓ Otomatik çal: Açık') : tr('Otomatik çal: Kapalı');
  }
  // "Tema müziğini çal": temanın kendi öğesini listeye ekler ve çalar.
  function playThemeOwn() {
    const want = themeOwnItem(currentTheme());
    if (!want) { musicMsg.textContent = THEME_OWN_MISSING; return; }
    playIndex(ensureListed(want));
  }
  // Otomatik çal: açıkken ve temanın bağlantısı varsa çalar; yoksa hiçbir şey yapmaz.
  function autoPlayThemeMusic() {
    if (TM.autoPlayAction(themeAuto, currentTheme(), MD.THEME_LINKS, YT.parseYouTube) !== 'play') return;
    const want = themeOwnItem(currentTheme());
    if (want) playIndex(ensureListed(want));
  }

  btnThemeOwn.addEventListener('click', playThemeOwn);
  btnThemeAuto.addEventListener('click', () => {
    themeAuto = !themeAuto;
    store.set('themeAutoPlay', themeAuto);
    refreshThemeMusicUi();
  });
  if (window.Themes) Themes.onChange(() => { applyThemeVolume(); refreshThemeMusicUi(); autoPlayThemeMusic(); });

  $('#urlPlay').addEventListener('click', () => {
    playUrl($('#urlInput').value);
    $('#urlInput').value = '';
  });
  $('#urlInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      playUrl(e.target.value);
      e.target.value = '';
    }
  });
  $('#urlAdd').addEventListener('click', addYtToList);

  // ---- Alt çubuk "+" (sıradaki olarak ekle) popover'ı ----
  const miniAdd = $('#miniAdd');
  const miniAddPop = $('#miniAddPop');
  const miniAddInput = $('#miniAddInput');
  const miniAddGo = $('#miniAddGo');
  const miniAddMsg = $('#miniAddMsg');
  const addOpen = () => !miniAddPop.hidden;
  // Kapatır; restoreFocus true ise odak '+' düğmesine döner (klavye kullanıcısı için).
  function closeAdd(restoreFocus) {
    if (!addOpen()) return;
    miniAddPop.hidden = true;
    miniAdd.setAttribute('aria-expanded', 'false');
    miniAddMsg.textContent = '';
    if (restoreFocus) miniAdd.focus();
  }
  function openAdd() {
    miniAddMsg.textContent = '';
    miniAddPop.hidden = false;
    miniAdd.setAttribute('aria-expanded', 'true');
    miniAddInput.focus();
  }
  function submitAdd() {
    const r = MD.classifyTrackInput(miniAddInput.value, { parseYouTube: YT.parseYouTube, isYouTubeUrl: YT.isYouTubeUrl });
    if (r.kind === 'error') { miniAddMsg.textContent = r.text; return; } // popover açık kalır, girdi korunur
    const item = r.kind === 'yt' ? ytItemFromRef(r.ref) : { name: r.name, src: r.src };
    addNext(item);
    musicMsg.textContent = tr('Sıradaki olarak eklendi: ') + item.name;
    miniAddInput.value = '';
    closeAdd(true);
  }
  miniAdd.addEventListener('click', () => { if (addOpen()) closeAdd(true); else openAdd(); });
  miniAddGo.addEventListener('click', submitAdd);
  miniAddInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitAdd(); }
  });
  miniAddPop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeAdd(true); }
  });
  // Popover ve '+' dışına tıklanınca kapanır.
  document.addEventListener('pointerdown', (e) => {
    if (!addOpen()) return;
    if (miniAddPop.contains(e.target) || miniAdd.contains(e.target)) return;
    closeAdd(false);
  });

  // ---- Radyo köprüsü (radio-ui.js kullanır): yalnızca YouTube; yerel dosyalar paylaşılamaz ----
  window.DCPlayerBridge = {
    setHook(fn) { radioHook = typeof fn === 'function' ? fn : null; },
    // {vid, pos, playing} | null (YouTube çalmıyorsa). pos: bildirimden, çalıyorsa geçen süre eklenir.
    getPlayback() {
      if (!ytMode || !ytCur) return null;
      const vid = YT.isVideoId(ytInfo.vid) ? ytInfo.vid : YT.isVideoId(ytCur.vid) ? ytCur.vid : null;
      if (!vid) return null;
      let pos = null;
      if (ytInfo.pos !== null) pos = ytInfo.pos + (ytPlaying ? (performance.now() - ytInfo.at) / 1000 : 0);
      return { vid, pos, playing: ytPlaying };
    },
    localPlaying() { return !ytMode && !!audio.getAttribute('src') && !audio.paused; },
    load(vid, start) {
      if (!YT.isVideoId(vid)) return false;
      audio.pause();
      resetTimeline();
      idx = -1;
      ytMode = true; ytPlaying = true; ytReady = false;
      ytInfo.pos = null; ytInfo.vid = null; ytInfo.state = -1;
      ytTitle = tr('📻 Radyo');
      ytCur = { vid, list: null, mix: false };
      ytWrap.hidden = false;
      ytFrame.src = YT.embedUrl({ vid, list: null, start: Math.floor(start) || 0 });
      musicMsg.textContent = '';
      renderPlaylist();
      renderNow();
      return true;
    },
    seek(pos) { return ytCmd('seekTo', [Math.max(0, Number(pos) || 0), true]); },
    play() { const ok = ytCmd('playVideo'); if (ok) ytPlaying = true; renderNow(); return ok; },
    pause() { const ok = ytCmd('pauseVideo'); if (ok) ytPlaying = false; renderNow(); return ok; },
    stop() { stopYT(); renderNow(); },
    setVolume(v) { setVolumeUI({ type: 'set', value: v }); },
  };
  // Yerel çalma/kullanıcı seçimi radyoyu bırakır: kullanıcı kendi müziğine döner.
  const _playIndex = playIndex;
  playIndex = function (i) {
    if (radioHook) radioHook();
    _playIndex(i);
    syncNowPlaying(); // yerel dosya ise "Yerel dosya, paylaşılamaz" notu (shareMusic açıkken)
    // Çalınan öğe kuyruktaysa kuyruktan çıkar (tüketildi).
    const it = i >= 0 && i < playlist.length ? playlist[i] : null;
    const q = it ? queue.indexOf(it) : -1;
    if (q >= 0) queue.splice(q, 1);
  };

  // YouTube oynatıcısı mesajları. Yalnızca bu iframe'in, youtube.com kökenli mesajları işlenir.
  function onYtState(info) {
    if (info === 1) { ytPlaying = true; applyYtVolume(); renderNow(); return; } // oynatılıyor (her yeni öğede ses yeniden uygulanır)
    if (info === 2) { ytPlaying = false; renderNow(); return; }     // duraklatıldı
    if (info !== 0) return;                                          // 0 = bitti (diğerleri yok sayılır)
    ytPlaying = false;
    // Kuyrukta bekleyen öğe varsa (liste bağlamında da olsa) önce o çalınır.
    if (repeat !== 'one') {
      const q = pickQueued();
      if (q >= 0) { playIndex(q); return; }
    }
    // Liste bağlamında (videoseries / video+list / karışım) ilerlemeyi YouTube yapar; yalnızca tek video
    // öğesi bitince listedeki sonraki öğeye geçilir.
    if (!ytCur || ytCur.list) { renderNow(); return; }
    if (repeat === 'one') {
      ytFrame.src = YT.embedUrl(ytCur);
      ytReady = false;
      ytPlaying = true;
      renderNow();
      return;
    }
    if (idx < 0) { renderNow(); return; } // liste dışı tek seferlik video: ilerleme yok
    const j = pickNext(1);
    if (j < 0) renderNow();
    else playIndex(j);
  }

  function onYtError(code) {
    if (ytCur && ytCur.mix) {
      if (ytCur.list && ytCur.vid) {
        // Karışım listesi gömülemiyor: yalnızca videoyu çal.
        ytCur = { vid: ytCur.vid, list: null, mix: false };
        ytFrame.src = YT.embedUrl(ytCur);
        ytReady = false;
        ytPlaying = true;
        musicMsg.textContent = tr('Bu karışım listesi gömülemiyor, tek video olarak çalınıyor');
      } else {
        ytPlaying = false;
        musicMsg.textContent = tr('Bu karışım listesi gömülemiyor.');
      }
      renderNow();
      return;
    }
    ytPlaying = false;
    musicMsg.textContent = MD.ytErrorText(code);
    renderNow();
  }

  window.addEventListener('message', (e) => {
    if (!ytMode || e.origin !== YT_ORIGIN || !ytFrame.contentWindow || e.source !== ytFrame.contentWindow) return;
    let d = e.data;
    if (typeof d === 'string') {
      try { d = JSON.parse(d); } catch (err) { return; }
    }
    if (!d || typeof d !== 'object') return;
    const wasReady = ytReady;
    ytReady = true;
    if (!wasReady) applyYtVolume(); // oynatıcı ilk kez yanıt verdi: sesi %(kaydırıcı) değerine getir
    if (d.event === 'infoDelivery' && window.DCRadio) {
      const inf = window.DCRadio.readInfoDelivery(d.info);
      if (inf) {
        if (inf.pos !== undefined) { ytInfo.pos = inf.pos; ytInfo.at = performance.now(); }
        if (inf.vid) ytInfo.vid = inf.vid;
        if (inf.state !== undefined) ytInfo.state = inf.state;
        // Konum ilk kez bilinince paylaşımı güncelle (kimlik aynıysa yalnız bu bir kez gider)
        if (inf.pos !== undefined) syncNowPlaying();
      }
    }
    if (d.event === 'onStateChange' && typeof d.info === 'number') onYtState(d.info);
    else if (d.event === 'onError') onYtError(d.info);
  });

  ytFrame.addEventListener('load', () => {
    if (!ytMode || ytFrame.getAttribute('src') === 'about:blank') return;
    ytReady = false;
    ytHandshake();
    // Oynatıcı ilk mesajı kaçırdıysa bir kez daha dene.
    setTimeout(() => { if (!ytReady) ytHandshake(); }, 1500);
  });

  $('#addTracks').addEventListener('click', async () => {
    const picked = await window.dc.pickMusic();
    if (!picked.length) return;
    playlist = playlist.concat(picked);
    store.set('playlist', playlist);
    renderPlaylist();
    if (idx < 0 && !ytMode) playIndex(playlist.length - picked.length);
  });

  $('#clearPl').addEventListener('click', () => {
    audio.pause();
    audio.removeAttribute('src');
    stopYT();
    playlist = [];
    queue = [];
    idx = -1;
    store.set('playlist', playlist);
    resetTimeline();
    renderPlaylist();
    renderNow();
  });

  plEl.addEventListener('click', (e) => {
    const del = e.target.closest('.pl-del');
    if (del) {
      const i = Number(del.dataset.d);
      if (i === idx) {
        audio.pause();
        audio.removeAttribute('src');
        stopYT();
        idx = -1;
        resetTimeline();
      } else if (i < idx) idx--;
      playlist.splice(i, 1);
      queue = MD.queuePrune(playlist, queue);
      store.set('playlist', playlist);
      renderPlaylist();
      renderNow();
      return;
    }
    const li = e.target.closest('li[data-i]');
    if (li) playIndex(Number(li.dataset.i));
  });

  $('#btnPlay').addEventListener('click', togglePlay);
  miniPlay.addEventListener('click', togglePlay);
  // Ileri/geri: karar music-defaults.js navDecide'da (liste baglamli YouTube ogesinde siralamayi YouTube yonetir;
  // gidilecek yer yoksa sessiz kalinmaz, kisa bilgi gosterilir).
  function navigate(step) {
    // Kuyrukta bekleyen öğe varsa ileri her zaman onu çalar (liste bağlamlı YouTube öğesi çalarken bile).
    if (step > 0) {
      const q = pickQueued();
      if (q >= 0) { playIndex(q); return; }
    }
    const d = MD.navDecide({ step, n: playlist.length, idx, shuffle, repeat, ytMode, ytCur, ytReady });
    if (d.action === 'yt') {
      if (ytCmd(d.func)) { musicMsg.textContent = ''; return; }
      musicMsg.textContent = tr('YouTube oynatıcısı yanıt vermedi.');
      return;
    }
    if (d.action === 'msg') { musicMsg.textContent = d.text; return; }
    const j = shuffle && playlist.length > 1 ? pickNext(step) : d.index;
    playIndex(j);
  }
  const nextTrack = () => navigate(1);
  $('#btnNext').addEventListener('click', nextTrack);
  $('#miniNext').addEventListener('click', nextTrack);
  // Önceki: 3 sn'den uzun çalındıysa başa sarar, değilse bir önceki öğe. Ana ve alt çubuk düğmesi aynı işlevi kullanır.
  function prevTrack() {
    // YouTube modunda audio ogesi kullanilmiyor: currentTime'a bakilmaz.
    if (!ytMode && audio.currentTime > 3) { audio.currentTime = 0; return; }
    navigate(-1);
  }
  $('#btnPrev').addEventListener('click', prevTrack);
  $('#miniPrev').addEventListener('click', prevTrack);
  btnShuffle.addEventListener('click', () => {
    shuffle = !shuffle;
    store.set('shuffle', shuffle);
    renderNow();
  });
  btnRepeat.addEventListener('click', () => {
    repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
    store.set('repeat', repeat);
    renderNow();
  });
  miniTitle.addEventListener('click', () => showTab('music'));

  volume.addEventListener('input', () => setVolumeUI({ type: 'set', value: Number(volume.value) }));
  volMini.addEventListener('input', () => setVolumeUI({ type: 'set', value: Number(volMini.value) }));
  muteBtn.addEventListener('click', () => setVolumeUI({ type: 'toggleMute' }));

  // Kaydırıcı sürüklemesi her durumda bırakılır (pointerup / pointercancel / yakalama kaybı).
  const endSeekDrag = () => { dragging = false; };
  seek.addEventListener('pointerdown', (e) => {
    dragging = true;
    try { seek.setPointerCapture(e.pointerId); } catch (err) { /* yoksay */ }
  });
  seek.addEventListener('pointerup', endSeekDrag);
  seek.addEventListener('pointercancel', endSeekDrag);
  seek.addEventListener('lostpointercapture', endSeekDrag);
  seek.addEventListener('input', () => {
    if (audio.duration) audio.currentTime = (Number(seek.value) / 1000) * audio.duration;
  });

  audio.addEventListener('timeupdate', () => {
    $('#tCur').textContent = fmt(audio.currentTime);
    if (!dragging && audio.duration) seek.value = Math.round((audio.currentTime / audio.duration) * 1000);
  });
  audio.addEventListener('loadedmetadata', () => {
    $('#tDur').textContent = fmt(audio.duration);
  });
  audio.addEventListener('play', renderNow);
  audio.addEventListener('pause', renderNow);
  audio.addEventListener('ended', () => {
    if (repeat === 'one') {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      return;
    }
    const j = pickNext(1);
    if (j < 0) renderNow();
    else playIndex(j);
  });
  audio.addEventListener('error', () => {
    if (audio.getAttribute('src')) musicMsg.textContent = tr('Ses kaynağı oynatılamadı.');
  });

  // Gramofon ve dans sahnesi (Müzik sekmesi)
  gramo = Gramophone.create($('#gramoWrap'), { max: 6 });
  dance = Mascots.chase($('#danceWrap'), { mode: 'idle', min: 2, max: 7, fitH: true });

  renderPlaylist();
  renderNow();
  // Açılışta tema düğmeleri ve (açıksa) temanın kendi müziği.
  refreshThemeMusicUi();
  autoPlayThemeMusic();

  // ---- Tarayıcı (webview sekmeleri) ----
  const brList = $('#brList');
  const brStage = $('#brStage');
  const brAddr = $('#brAddr');
  const brHome = $('#brHome');
  let tabs = [];
  let activeId = 0;
  let tabSeq = 0;

  // Adres mı arama mı? localhost[:port] ve IPv4 adresleri URL sayılır.
  function resolveInput(s) {
    const t = s.trim();
    if (/^https?:\/\//i.test(t)) return t;
    if (/^localhost(:\d{1,5})?(\/\S*)?$/i.test(t)) return 'http://' + t;
    if (/^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?(\/\S*)?$/.test(t)) return 'http://' + t;
    if (/^[^\s]+\.[^\s]{2,}(\/.*)?$/.test(t) && !/\s/.test(t)) return 'https://' + t;
    return 'https://www.google.com/search?q=' + encodeURIComponent(t);
  }

  function activeTab() {
    return tabs.find((t) => t.id === activeId) || null;
  }

  function renderTabs() {
    brList.innerHTML = tabs.map((t) =>
      `<div class="br-tab ${t.id === activeId ? 'on' : ''}" data-id="${t.id}">
         <span class="fav ${t.loading ? 'spin' : ''}"></span>
         <span class="t-title">${esc(t.title)}</span>
         <button class="t-x" data-x="${t.id}" title="Sekmeyi kapat" aria-label="Sekmeyi kapat">×</button>
       </div>`).join('');
  }

  // Adresi olan sekme bir webview'da açılır; adresi olmayan sekme boş sayfa (sahne) gösterir.
  function ensureWebview(tab) {
    if (tab.wv) return tab.wv;
    const wv = document.createElement('webview');
    wv.setAttribute('partition', 'persist:dc-browser');
    // src, DOM'a eklenmeden ÖNCE verilir: ana süreç will-attach-webview'da src'yi denetler.
    wv.src = tab.url;
    brStage.insertBefore(wv, brHome);
    tab.wv = wv;

    wv.addEventListener('page-title-updated', (e) => {
      tab.title = e.title || tab.title;
      renderTabs();
    });
    const onNav = (e) => {
      if (e.isMainFrame === false) return;
      tab.url = e.url;
      if (tab.id === activeId) brAddr.value = e.url;
    };
    wv.addEventListener('did-navigate', onNav);
    wv.addEventListener('did-navigate-in-page', onNav);
    wv.addEventListener('did-start-loading', () => { tab.loading = true; renderTabs(); });
    wv.addEventListener('did-stop-loading', () => { tab.loading = false; renderTabs(); });
    // Yeni pencere istekleri ana süreçten 'ui:open-tab' ile gelir (new-window dinleyicisi kaldırıldı).
    return wv;
  }

  // Ana süreç, webview'ın açmak istediği http(s) bağlantıları yeni sekmede açtırır.
  window.dc.onOpenTab((url) => {
    if (/^https?:\/\//i.test(url)) newTab(url);
  });

  function activate(id) {
    activeId = id;
    const t = activeTab();
    tabs.forEach((x) => { if (x.wv) x.wv.classList.toggle('show', x === t && !!x.url); });
    brHome.hidden = !!(t && t.url);
    brAddr.value = t ? t.url : '';
    renderTabs();
  }

  function newTab(url) {
    const id = ++tabSeq;
    const tab = { id, wv: null, title: tr('Yeni sekme'), url: url || '', loading: false };
    tabs.push(tab);
    if (tab.url) ensureWebview(tab);
    activate(id);
  }

  function closeTab(id) {
    const t = tabs.find((x) => x.id === id);
    if (!t) return;
    if (t.wv) t.wv.remove();
    tabs = tabs.filter((x) => x.id !== id);
    if (!tabs.length) newTab('');
    else if (activeId === id) activate(tabs[tabs.length - 1].id);
    else renderTabs();
  }

  brList.addEventListener('click', (e) => {
    const x = e.target.closest('.t-x');
    if (x) { closeTab(Number(x.dataset.x)); return; }
    const tab = e.target.closest('.br-tab');
    if (tab) activate(Number(tab.dataset.id));
  });
  $('#brNew').addEventListener('click', () => newTab(''));
  $('#brBack').addEventListener('click', () => {
    const t = activeTab();
    try { if (t && t.wv && t.wv.canGoBack()) t.wv.goBack(); } catch (e) { /* hazır değil */ }
  });
  $('#brFwd').addEventListener('click', () => {
    const t = activeTab();
    try { if (t && t.wv && t.wv.canGoForward()) t.wv.goForward(); } catch (e) { /* hazır değil */ }
  });
  $('#brReload').addEventListener('click', () => {
    const t = activeTab();
    try { if (t && t.wv) t.wv.reload(); } catch (e) { /* hazır değil */ }
  });
  brAddr.addEventListener('focus', () => brAddr.select());
  brAddr.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const t = activeTab();
    if (!t) return;
    if (!brAddr.value.trim()) return; // boş girdide Enter hiçbir şey yapmaz
    const url = resolveInput(brAddr.value);
    const fresh = !t.wv;
    t.url = url;
    const wv = ensureWebview(t);
    if (!fresh) wv.src = url;
    activate(t.id);
    brAddr.blur();
  });

  // ---- Çalışma alanı profilleri ----
  // Profil: {id, name, panels:{left:{provider,cwd,model,effort}, right:{...}}, tabs:[url]}. Kalıcılık ana süreçte.
  const profBtn = $('#profBtn');
  const profPop = $('#profPop');
  const profSaveOpen = $('.prof-save-open', profPop);
  const profSaveBox = $('.prof-savebox', profPop);
  const profNameInput = $('.prof-name', profPop);
  const profSaveOk = $('.prof-save-ok', profPop);
  const profSaveCancel = $('.prof-save-cancel', profPop);
  const profMsgEl = $('.prof-msg', profPop);
  const profList = $('.prof-list', profPop);
  let profiles = [];
  let profRenameId = null; // satır içi yeniden adlandırma açık olan profil
  let profDelId = null;    // "Emin misin?" onayı bekleyen profil
  let profSaving = false;
  let profMsgTimer = 0;

  // Kısa bilgi satırı: 'warn' kalıcı kalır, 'ok' 3 sn sonra gizlenir.
  function profMsg(text, kind) {
    clearTimeout(profMsgTimer);
    if (!text) {
      profMsgEl.hidden = true;
      profMsgEl.textContent = '';
      return;
    }
    profMsgEl.className = 'prof-msg ' + (kind === 'warn' ? 'warn' : 'ok');
    profMsgEl.textContent = text;
    profMsgEl.hidden = false;
    if (kind !== 'warn') profMsgTimer = setTimeout(() => profMsg(''), 3000);
  }

  // Özet: "sol: GPT · gpt-6.3-astra · Yüksek · klasör · sekmeler"
  function profSummary(pr) {
    const part = (slot) => {
      const x = pr.panels[slot];
      const bits = [provLabel(x.provider), x.model || tr('varsayılan model')];
      if (x.effort) bits.push(effortLabel(x.provider, x.effort));
      return `${SLOT_LABEL[slot]}: ${bits.join(' · ')}`;
    };
    const folder = pr.panels.left.cwd || pr.panels.right.cwd;
    const folderName = folder ? folder.split(/[\\/]/).filter(Boolean).pop() || folder : tr('varsayılan klasör');
    const tabText = pr.tabs.length ? `${pr.tabs.length} sekme` : tr('sekme yok');
    return `${part('left')} · ${part('right')} · ${folderName} · ${tabText}`;
  }

  function renderProfList() {
    profList.textContent = '';
    if (!profiles.length) {
      const empty = document.createElement('li');
      empty.className = 'prof-empty';
      empty.textContent = tr('Henüz profil yok');
      profList.appendChild(empty);
      return;
    }
    for (const pr of profiles) {
      const li = document.createElement('li');
      li.className = 'prof-row';
      li.dataset.id = pr.id;
      if (profRenameId === pr.id) {
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'prof-ren-input';
        inp.maxLength = 40;
        inp.spellcheck = false;
        inp.value = pr.name;
        inp.setAttribute('aria-label', tr('Yeni profil adı (Enter kaydeder, Esc iptal)'));
        li.appendChild(inp);
      } else {
        const load = document.createElement('button');
        load.type = 'button';
        load.className = 'prof-load';
        load.dataset.act = 'load';
        load.title = tr('Bu profili yükle');
        const nm = document.createElement('span');
        nm.className = 'prof-name-t';
        nm.textContent = pr.name;
        const sub = document.createElement('span');
        sub.className = 'prof-sub';
        sub.textContent = profSummary(pr);
        sub.title = profSummary(pr);
        load.append(nm, sub);
        const ren = document.createElement('button');
        ren.type = 'button';
        ren.className = 'prof-ico';
        ren.dataset.act = 'ren';
        ren.title = tr('Yeniden adlandır');
        ren.setAttribute('aria-label', tr('Yeniden adlandır: ') + pr.name);
        ren.textContent = '✎';
        const del = document.createElement('button');
        del.type = 'button';
        del.dataset.act = 'del';
        const confirming = profDelId === pr.id;
        del.className = 'prof-ico' + (confirming ? ' confirm' : '');
        del.title = confirming ? tr('Silmek için tekrar tıkla') : tr('Sil');
        del.setAttribute('aria-label', (confirming ? tr('Emin misin? ') : tr('Sil: ')) + pr.name);
        del.textContent = confirming ? tr('Emin misin?') : '🗑';
        li.append(load, ren, del);
      }
      profList.appendChild(li);
    }
  }

  function setProfOpen(on) {
    profPop.hidden = !on;
    profBtn.setAttribute('aria-expanded', String(on));
    if (!on) {
      profSaveBox.hidden = true;
      profRenameId = null;
      profDelId = null;
      profMsg('');
      return;
    }
    profSaveBox.hidden = true;
    profRenameId = null;
    profDelId = null;
    profMsg('');
    refreshProfiles();
  }

  async function refreshProfiles() {
    try {
      const list = await window.dc.profilesList();
      profiles = Array.isArray(list) ? list : [];
    } catch (err) {
      profiles = [];
      profMsg(tr('Profiller okunamadı.'), 'warn');
    }
    renderProfList();
  }

  // Yalnızca profilin kayıt alanları: cwd, model, effort (tarayıcı hariç).
  const capturePanel = (p) => ({ provider: p.provider, cwd: p.cwd || '', model: p.model || '', effort: p.effort || '' });
  const openTabUrls = () => tabs.map((t) => t.url).filter((u) => /^https?:\/\//i.test(u || ''));
  const defaultProfName = () => tr('Profil ') + (profiles.length + 1);

  async function profSaveCurrent() {
    if (profSaving) return;
    const name = profNameInput.value.trim() || defaultProfName();
    profSaving = true;
    try {
      const res = await window.dc.profilesSave({
        name,
        panels: { left: capturePanel(panels.left), right: capturePanel(panels.right) },
        tabs: openTabUrls(),
      });
      if (!res || !res.ok) {
        profMsg((res && res.error) || tr('Profil kaydedilemedi'), 'warn');
        return;
      }
      profiles = Array.isArray(res.profiles) ? res.profiles : profiles;
      profSaveBox.hidden = true;
      profNameInput.value = '';
      renderProfList();
      profMsg(tr('Profil kaydedildi.'), 'ok');
    } catch (err) {
      profMsg(tr('Profil kaydedilemedi.'), 'warn');
    } finally {
      profSaving = false;
    }
  }

  // Yükleme: bir panel çalışıyorsa hiçbir şey değişmez. Sekmeler yalnızca profilde adres varsa değiştirilir.
  function profLoad(id) {
    const pr = profiles.find((x) => x.id === id);
    if (!pr) return;
    if (SLOTS.some((slot) => panels[slot].busy)) {
      profMsg(tr('Bir yuva çalışıyor; bitince ya da Durdur ile durdurup tekrar dene.'), 'warn');
      return;
    }
    for (const slot of SLOTS) {
      const p = panels[slot];
      const src = pr.panels[slot];
      // Sağlayıcı değiştiyse yuva sıfırlanır (ayraç, yeni konuşma); ardından profilin model/efor/klasörü uygulanır.
      setProvider(p, provOr(src.provider, slot));
      const ch = validChoice(p.provider, src.model, src.effort);
      p.model = ch.model;
      p.effort = ch.effort;
      p.cwd = src.cwd || '';
      p.el.customRow.hidden = true;
      store.set(slot + '.model', p.model);
      store.set(slot + '.cwd', p.cwd);
      store.set(slot + '.effort', p.effort);
      renderControls(p);
      renderCwd(p);
    }
    if (pr.tabs.length) {
      browserInited = true;
      tabs.forEach((t) => { if (t.wv) t.wv.remove(); });
      tabs = [];
      activeId = 0;
      pr.tabs.forEach((u) => newTab(u));
    }
    profMsg(tr('Profil yüklendi: ') + pr.name, 'ok');
  }

  async function profRename(id, name) {
    try {
      const res = await window.dc.profilesRename(id, name);
      if (!res || !res.ok) {
        profMsg((res && res.error) || tr('Yeniden adlandırılamadı'), 'warn');
        return;
      }
      profiles = res.profiles;
      profRenameId = null;
      renderProfList();
    } catch (err) {
      profMsg(tr('Yeniden adlandırılamadı.'), 'warn');
    }
  }

  async function profDelete(id) {
    profDelId = null;
    try {
      const res = await window.dc.profilesDelete(id);
      if (!res || !res.ok) {
        profMsg((res && res.error) || tr('Profil silinemedi'), 'warn');
        renderProfList();
        return;
      }
      profiles = res.profiles;
      renderProfList();
      profMsg(tr('Profil silindi.'), 'ok');
    } catch (err) {
      profMsg(tr('Profil silinemedi.'), 'warn');
      renderProfList();
    }
  }

  profBtn.addEventListener('click', () => setProfOpen(profPop.hidden));
  profSaveOpen.addEventListener('click', () => {
    profSaveBox.hidden = !profSaveBox.hidden;
    profRenameId = null;
    profDelId = null;
    renderProfList();
    if (!profSaveBox.hidden) {
      profNameInput.value = '';
      profNameInput.placeholder = defaultProfName();
      profNameInput.focus();
    }
  });
  profSaveOk.addEventListener('click', profSaveCurrent);
  profSaveCancel.addEventListener('click', () => { profSaveBox.hidden = true; profNameInput.value = ''; });
  profNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); profSaveCurrent(); }
    if (e.key === 'Escape') { e.stopPropagation(); profSaveBox.hidden = true; profNameInput.value = ''; }
  });

  profList.addEventListener('click', (e) => {
    const row = e.target.closest('.prof-row');
    const act = e.target.closest('[data-act]');
    if (!row || !act) return;
    const id = row.dataset.id;
    if (act.dataset.act === 'load') {
      profDelId = null;
      profLoad(id);
    } else if (act.dataset.act === 'ren') {
      profDelId = null;
      profRenameId = id;
      renderProfList();
      const inp = profList.querySelector('.prof-ren-input');
      if (inp) { inp.focus(); inp.select(); }
    } else if (act.dataset.act === 'del') {
      if (profDelId !== id) {
        profDelId = id;
        renderProfList();
        return;
      }
      profDelete(id);
    }
  });
  // Satır içi ad düzenleme: Enter kaydeder, Esc iptal eder (belgeye yayılmaz, menü kapanmaz).
  profList.addEventListener('keydown', (e) => {
    const inp = e.target.closest && e.target.closest('.prof-ren-input');
    if (!inp) return;
    const row = inp.closest('.prof-row');
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      profRename(row.dataset.id, inp.value);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      profRenameId = null;
      renderProfList();
    }
  });

  // Dışarı tıklama (pointerdown: DOM yeniden çizilmeden önce), Esc kapatır.
  document.addEventListener('pointerdown', (e) => {
    if (profPop.hidden) return;
    if (profPop.contains(e.target) || profBtn.contains(e.target)) return;
    setProfOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !profPop.hidden) {
      setProfOpen(false);
      profBtn.focus({ preventScroll: true });
    }
  });

  // ---- İstem şablonları ----
  // Şablonlar ana süreçte saklanır; tplCache her yükleme/kayıt/silmede yenilenir (saf süzme/doğrulama: template-utils.js).
  // Yönetici paneli tek bir öğedir: açıldığı panelin içine taşınır. Slash listesi de tek öğedir; etkin girişin kapsayıcısına taşınır.
  const TD = window.DCTemplate;
  const TPL_TARGET_LABEL = { panel: tr('Bu panel'), both: tr('Her iki panel') };
  let tplCache = [];
  let tplLoadErr = false;
  let tplOwner = null;     // yönetici paneli açık olan panel (p); kapalıysa null
  let tplEditId = null;    // düzenlenen şablonun kimliği; yeni şablonda null
  let tplDelId = null;     // "Emin misin?" bekleyen şablon
  let tplResetArmed = false;
  let tplSaving = false;
  let tplMsgTimer = 0;
  let slashEl = null;      // tek slash listesi
  let slash = null;        // {input, panel, items, idx}; panel null ise #sendAllText
  const tplPreview = (t) => t.text.replace(/\s+/g, ' ').slice(0, 60);

  const tplPop = document.createElement('div');
  tplPop.className = 'tpl-pop';
  tplPop.hidden = true;
  tplPop.setAttribute('role', 'dialog');
  tplPop.setAttribute('aria-label', tr('İstem şablonları'));
  tplPop.innerHTML = tr`
    <div class="tpl-head">
      <span class="tpl-title">İstem şablonları</span>
      <span class="spacer"></span>
      <button type="button" class="btn ghost sm tpl-reset">Varsayılanlara dön</button>
    </div>
    <div class="tpl-msg" role="alert" hidden></div>
    <ul class="tpl-list" aria-label="Kayıtlı şablonlar"></ul>
    <div class="tpl-form">
      <div class="tpl-form-t">Yeni şablon</div>
      <input type="text" class="tpl-f-name" maxlength="60" spellcheck="false" aria-label="Şablon adı" placeholder="Şablon adı">
      <textarea class="tpl-f-text" maxlength="20000" rows="4" aria-label="Şablon metni" placeholder="İstem metni"></textarea>
      <div class="tpl-form-row">
        <select class="tpl-f-target" aria-label="Hedef">
          <option value="panel">Bu panel</option>
          <option value="both">Her iki panel</option>
        </select>
        <span class="spacer"></span>
        <button type="button" class="btn sm primary tpl-f-save">Kaydet</button>
        <button type="button" class="btn sm ghost tpl-f-cancel">İptal</button>
      </div>
    </div>`;
  const tplQ = (sel) => $(sel, tplPop);

  function tplMsg(text, kind) {
    const el = tplQ('.tpl-msg');
    clearTimeout(tplMsgTimer);
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.className = 'tpl-msg ' + (kind === 'warn' ? 'warn' : 'ok');
    el.textContent = text;
    el.hidden = false;
    if (kind !== 'warn') tplMsgTimer = setTimeout(() => tplMsg(''), 3000);
  }

  function tplBadge(t) {
    const b = document.createElement('span');
    b.className = 'tpl-badge';
    b.textContent = TPL_TARGET_LABEL[t.target] || TPL_TARGET_LABEL.panel;
    return b;
  }

  function renderTplList() {
    const ul = tplQ('.tpl-list');
    ul.textContent = '';
    if (!tplCache.length) {
      const empty = document.createElement('li');
      empty.className = 'tpl-empty';
      empty.textContent = tr('Henüz şablon yok');
      ul.appendChild(empty);
      return;
    }
    for (const t of tplCache) {
      const li = document.createElement('li');
      li.className = 'tpl-row';
      li.dataset.id = t.id;

      const ap = document.createElement('button');
      ap.type = 'button';
      ap.className = 'tpl-apply';
      ap.dataset.act = 'apply';
      ap.title = tr('Bu şablonu uygula');
      const nm = document.createElement('span');
      nm.className = 'tpl-name-t';
      nm.textContent = t.name;
      ap.appendChild(nm);
      if (t.target === 'both') ap.appendChild(tplBadge(t));
      const pv = document.createElement('span');
      pv.className = 'tpl-prev';
      pv.textContent = tplPreview(t);
      ap.appendChild(pv);

      const ed = document.createElement('button');
      ed.type = 'button';
      ed.className = 'tpl-ico';
      ed.dataset.act = 'edit';
      ed.title = tr('Düzenle');
      ed.setAttribute('aria-label', t.name + tr(' şablonunu düzenle'));
      ed.textContent = '✎';

      const armed = tplDelId === t.id;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'tpl-ico' + (armed ? ' confirm' : '');
      del.dataset.act = 'del';
      del.title = armed ? tr('Silmek için tekrar tıkla') : tr('Sil');
      del.setAttribute('aria-label', t.name + tr(' şablonunu sil'));
      del.textContent = armed ? tr('Emin misin?') : '🗑';

      li.append(ap, ed, del);
      ul.appendChild(li);
    }
  }

  function tplResetView() {
    const b = tplQ('.tpl-reset');
    b.textContent = tplResetArmed ? tr('Emin misin? Özel şablonların silinir') : tr('Varsayılanlara dön');
    b.classList.toggle('confirm', tplResetArmed);
  }

  function tplFormReset() {
    tplEditId = null;
    tplQ('.tpl-f-name').value = '';
    tplQ('.tpl-f-text').value = '';
    tplQ('.tpl-f-target').value = 'panel';
    tplQ('.tpl-form-t').textContent = tr('Yeni şablon');
  }

  function tplFillForm(id) {
    const t = tplCache.find((x) => x.id === id);
    if (!t) return;
    tplEditId = id;
    tplQ('.tpl-f-name').value = t.name;
    tplQ('.tpl-f-text').value = t.text;
    tplQ('.tpl-f-target').value = t.target;
    tplQ('.tpl-form-t').textContent = tr('Şablonu düzenle');
    tplMsg('');
    renderTplList();
    tplQ('.tpl-f-name').focus();
  }

  // Şablonu uygular: kaynak panelin kutusuna (üzerine yazar, göndermez). 'both' ya da kaynak yoksa #sendAllText'e.
  function placeTemplate(t, p) {
    const box = !p || t.target === 'both' ? sendAllText : p.el.input;
    box.value = t.text;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }

  async function refreshTemplates() {
    try {
      const res = await window.dc.templatesList();
      if (res && res.ok) {
        tplCache = res.templates;
        tplLoadErr = false;
      } else {
        tplLoadErr = true;
      }
    } catch (err) {
      tplLoadErr = true;
    }
    renderTplList();
  }

  async function tplSave() {
    if (tplSaving) return;
    const name = tplQ('.tpl-f-name').value.trim();
    const text = tplQ('.tpl-f-text').value.trim();
    if (!name) { tplMsg(tr('Şablon adı boş olamaz.'), 'warn'); return; }
    if (!text) { tplMsg(tr('Şablon metni boş olamaz.'), 'warn'); return; }
    tplSaving = true;
    try {
      const data = { name, text, target: tplQ('.tpl-f-target').value };
      if (tplEditId) data.id = tplEditId;
      const res = await window.dc.templatesSave(data);
      if (!res || !res.ok) {
        tplMsg((res && res.error) || tr('Şablon kaydedilemedi'), 'warn');
        return;
      }
      tplCache = res.templates;
      tplFormReset();
      tplDelId = null;
      renderTplList();
      tplMsg(tr('Şablon kaydedildi.'), 'ok');
    } catch (err) {
      tplMsg(tr('Şablon kaydedilemedi.'), 'warn');
    } finally {
      tplSaving = false;
    }
  }

  async function tplDelete(id) {
    tplDelId = null;
    try {
      const res = await window.dc.templatesDelete(id);
      if (!res || !res.ok) {
        tplMsg((res && res.error) || tr('Şablon silinemedi'), 'warn');
        renderTplList();
        return;
      }
      tplCache = res.templates;
      if (tplEditId === id) tplFormReset();
      renderTplList();
      tplMsg(tr('Şablon silindi.'), 'ok');
    } catch (err) {
      tplMsg(tr('Şablon silinemedi.'), 'warn');
      renderTplList();
    }
  }

  // İlk tıklama onay ister, ikinci tıklama varsayılanlara döndürür.
  async function tplResetClick() {
    if (!tplResetArmed) {
      tplResetArmed = true;
      tplDelId = null;
      tplResetView();
      renderTplList();
      return;
    }
    tplResetArmed = false;
    tplResetView();
    try {
      const res = await window.dc.templatesReset();
      if (!res || !res.ok) {
        tplMsg((res && res.error) || tr('Şablonlar sıfırlanamadı'), 'warn');
        return;
      }
      tplCache = res.templates;
      tplDelId = null;
      tplFormReset();
      renderTplList();
      tplMsg(tr('Varsayılan şablonlar yüklendi.'), 'ok');
    } catch (err) {
      tplMsg(tr('Şablonlar sıfırlanamadı.'), 'warn');
    }
  }

  // Yükseklik: başlığın altından başlar, panelin görünür alanını aşmaz.
  function tplPos() {
    if (!tplOwner) return;
    const host = tplOwner.el.panel;
    const top = host.querySelector('.panel-head').offsetHeight + 6;
    tplPop.style.top = top + 'px';
    tplPop.style.maxHeight = Math.max(80, host.clientHeight - top - 8) + 'px';
  }
  window.addEventListener('resize', tplPos);

  function tplClose() {
    if (!tplOwner) return;
    tplOwner.el.tplBtn.setAttribute('aria-expanded', 'false');
    tplOwner = null;
    tplPop.hidden = true;
    tplEditId = null;
    tplDelId = null;
    tplResetArmed = false;
    tplMsg('');
  }

  function tplToggle(p) {
    if (tplOwner === p) { tplClose(); return; }
    tplClose();
    tplOwner = p;
    tplFormReset();
    tplDelId = null;
    tplResetArmed = false;
    tplResetView();
    tplMsg(tplLoadErr ? tr('Şablonlar okunamadı.') : '', 'warn');
    p.el.tplBtn.setAttribute('aria-expanded', 'true');
    p.el.panel.appendChild(tplPop);
    tplPop.hidden = false;
    renderTplList();
    tplPos();
  }

  tplQ('.tpl-reset').addEventListener('click', tplResetClick);
  tplQ('.tpl-f-save').addEventListener('click', tplSave);
  tplQ('.tpl-f-cancel').addEventListener('click', () => { tplFormReset(); tplMsg(''); });
  tplQ('.tpl-list').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (!act || !tplOwner) return;
    const id = act.closest('.tpl-row').dataset.id;
    const kind = act.dataset.act;
    if (kind === 'apply') {
      const t = tplCache.find((x) => x.id === id);
      if (!t) return;
      const p = tplOwner;
      tplClose();
      placeTemplate(t, p);
      return;
    }
    tplResetArmed = false;
    tplResetView();
    if (kind === 'edit') {
      tplDelId = null;
      tplFillForm(id);
    } else if (kind === 'del') {
      if (tplDelId !== id) {
        tplDelId = id;
        renderTplList();
        return;
      }
      tplDelete(id);
    }
  });

  // Dışarı tıklama (pointerdown: DOM yeniden çizilmeden önce) ve Esc kapatır. Şablon düğmesi kendi tıklamasında yönetir.
  document.addEventListener('pointerdown', (e) => {
    if (!tplOwner) return;
    if (tplPop.contains(e.target) || (e.target.closest && e.target.closest('.tpl-btn'))) return;
    tplClose();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tplOwner) {
      e.preventDefault();
      const btn = tplOwner.el.tplBtn;
      tplClose();
      btn.focus({ preventScroll: true });
    }
  });

  // ---- Slash listesi: giriş '/' ile başlıyor ve satır sonu yoksa, girişin hemen üstünde açılır ----
  function slashEnsureEl() {
    if (slashEl) return slashEl;
    slashEl = document.createElement('div');
    slashEl.className = 'tpl-slash';
    slashEl.hidden = true;
    const ul = document.createElement('ul');
    ul.className = 'tpl-s-list';
    ul.setAttribute('role', 'listbox');
    ul.setAttribute('aria-label', tr('İstem şablonları önerileri'));
    // Fare basışı giriş odağını almasın; tıklama seçimi uygular.
    ul.addEventListener('mousedown', (e) => e.preventDefault());
    ul.addEventListener('click', (e) => {
      const li = e.target.closest('[data-idx]');
      if (!li || !slash) return;
      const t = slash.items[Number(li.dataset.idx)];
      if (t) slashApply(t);
    });
    slashEl.appendChild(ul);
    return slashEl;
  }

  function slashScrollSel() {
    const ul = slashEl.querySelector('.tpl-s-list');
    const li = ul.querySelector('.on');
    if (!li) return;
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight) {
      ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight;
    }
  }

  function slashRender() {
    const el = slashEnsureEl();
    const host = slash.input.parentElement;
    if (el.parentElement !== host) host.appendChild(el);
    const ul = el.querySelector('.tpl-s-list');
    // Panel içinde taşmasın: girişin üstündeki boşluk kadar yükseklik.
    const room = host.closest('.panel') ? host.offsetTop - 12 : 180;
    ul.style.maxHeight = Math.max(48, Math.min(180, room)) + 'px';
    ul.textContent = '';
    if (!slash.items.length) {
      const empty = document.createElement('li');
      empty.className = 'tpl-s-empty';
      empty.textContent = tr('Eşleşen şablon yok');
      ul.appendChild(empty);
    } else {
      slash.items.forEach((t, i) => {
        const li = document.createElement('li');
        const on = i === slash.idx;
        li.className = 'tpl-s-item' + (on ? ' on' : '');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(on));
        li.dataset.idx = String(i);
        const nm = document.createElement('span');
        nm.className = 'tpl-s-name';
        nm.textContent = t.name;
        const pv = document.createElement('span');
        pv.className = 'tpl-s-prev';
        pv.textContent = tplPreview(t);
        li.append(nm, pv);
        if (t.target === 'both') li.appendChild(tplBadge(t));
        ul.appendChild(li);
      });
    }
    el.hidden = false;
    slashScrollSel();
  }

  function slashClose() {
    slash = null;
    if (slashEl) slashEl.hidden = true;
  }

  function slashSync(input, p) {
    const v = input.value;
    if (!v.startsWith('/') || /[\r\n]/.test(v)) {
      slashClose();
      return;
    }
    slash = { input, panel: p, items: TD.filterTemplates(tplCache, v.slice(1)), idx: 0 };
    slashRender();
  }

  // Seçim: 'panel' hedefi kaynak panelin kutusuna konur (komut metni silinir, gönderilmez); 'both' ve #sendAllText kaynağı her zaman #sendAllText'e.
  function slashApply(t) {
    const p = slash.panel;
    slashClose();
    if (p && t.target === 'both') p.el.input.value = '';
    placeTemplate(t, p);
  }

  // Capture aşamasında çalışır: liste açıkken ok/Enter/Esc bu dinleyicide tüketilir; Enter kutuyu göndermez.
  function slashKey(e, input) {
    if (!slash || slash.input !== input) return;
    const n = slash.items.length;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) {
      slash.idx = (slash.idx + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      slashRender();
    } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      if (n) slashApply(slash.items[slash.idx]);
    } else if (e.key === 'Escape') {
      slashClose();
    } else {
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function bindTemplateInput(input, p) {
    input.addEventListener('keydown', (e) => slashKey(e, input), true);
    input.addEventListener('input', () => slashSync(input, p));
    input.addEventListener('blur', () => { if (slash && slash.input === input) slashClose(); });
  }

  function bindTemplates(p) {
    p.el.tplBtn.addEventListener('click', () => tplToggle(p));
    bindTemplateInput(p.el.input, p);
  }

  bindTemplateInput(sendAllText, null);
  refreshTemplates();

  // ---- Oturum geçmişi çekmecesi ----
  // Kayıtlar ana süreçte tutulur; burada yalnızca listeleme, detay ve aktarım var. Dinamik metin
  // textContent ya da DCRender.md (kendi içinde kaçışlı) ile yazılır; yol ve ham HTML hiç işlenmez.
  const histBtn = $('#histBtn');
  const histDrawer = $('#histDrawer');
  const histClose = $('#histClose');
  const histEnable = $('#histEnable');
  const histNote = $('#histNote');
  const histQ = $('#histQ');
  const histPanelSel = $('#histPanel');
  const histFrom = $('#histFrom');
  const histTo = $('#histTo');
  const histCount = $('#histCount');
  const histList = $('#histList');
  const histStats = $('#histStats');
  const histClearBtn = $('#histClearAll');
  const histListView = $('#histListView');
  const histDetailView = $('#histDetailView');
  const histBack = $('#histBack');
  const histMeta = $('#histMeta');
  const histConv = $('#histConv');
  const histToLeft = $('#histToLeft');
  const histToRight = $('#histToRight');
  const histDelBtn = $('#histDel');
  const histNotice = $('#histNotice');
  // Kaydın sağlayıcısı: provider alanı; eski kayıtta panel alanı claude/gemini ise o. Yeni kayıtta panel = yuva.
  const histProv = (rec) => (PV.isProvider(rec.provider) ? rec.provider : PV.isProvider(rec.panel) ? rec.panel : '');
  let histOn = store.get('history.enabled', true) === true;
  let histCur = null;     // detay açıkken gösterilen kayıt
  let histReq = 0;        // arama yanıt sırası: eski sonuç yenisini ezmesin
  let histTimer = 0;      // yazarken 250 ms gecikme
  let histNoticeTimer = 0;
  let histArm = '';      // 'clear' | 'del': ikinci tıklama onayı bekleniyor
  let histArmTimer = 0;

  // Çekmece üst çubuğun altından, mini oynatıcının üstüne kadar uzanır.
  function placeHistDrawer() {
    const top = $('#topwrap').getBoundingClientRect().bottom;
    const mini = $('#miniplayer');
    histDrawer.style.top = top + 'px';
    histDrawer.style.bottom = (mini ? mini.getBoundingClientRect().height : 0) + 'px';
  }

  function histDate(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(DCI18n.locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function histStatus(rec) {
    if (rec.stopped) return tr('Durduruldu');
    if (rec.error) return rec.code == null ? tr('Hata') : `Hata (kod ${rec.code})`;
    if (rec.code === 0) return tr('Tamamlandı');
    return rec.code == null ? '—' : `Kod ${rec.code}`;
  }

  // Kısa bilgi satırı (çekmece içinde). ok olanlar 3 sn sonra gizlenir.
  function histNoticeMsg(text, kind) {
    clearTimeout(histNoticeTimer);
    histNotice.className = 'hist-notice ' + (kind === 'warn' ? 'warn' : 'ok');
    histNotice.textContent = text;
    histNotice.hidden = false;
    if (kind !== 'warn') histNoticeTimer = setTimeout(() => { histNotice.hidden = true; }, 3000);
  }

  // Silme ve temizleme düğmeleri: ilk tıklama onay ister, 4 sn içinde ikinci tıklama uygular.
  function histArmReset() {
    clearTimeout(histArmTimer);
    histArm = '';
    histClearBtn.textContent = tr('Tüm geçmişi sil');
    histDelBtn.textContent = tr('Sil');
  }
  function histArmFor(kind) {
    histArmReset();
    histArm = kind;
    if (kind === 'clear') histClearBtn.textContent = tr('Emin misin? Geri alınamaz');
    else histDelBtn.textContent = tr('Emin misin?');
    histArmTimer = setTimeout(histArmReset, 4000);
  }

  function histRenderList(res) {
    const items = res && Array.isArray(res.items) ? res.items : [];
    const total = res && Number.isFinite(res.total) ? res.total : items.length;
    histList.textContent = '';
    if (!res) histCount.textContent = tr('Kayıtlar okunamadı.');
    else if (!total) histCount.textContent = tr('Kayıt yok');
    else histCount.textContent = tr`${total} kayıt` + (total > items.length ? tr` · en yeni ${items.length} gösteriliyor` : '');
    for (const s of items) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hist-row';
      btn.dataset.id = String(s.id);
      const top = document.createElement('span');
      top.className = 'hist-top';
      const when = document.createElement('span');
      when.className = 'hist-when';
      when.textContent = histDate(s.ts);
      const badge = document.createElement('span');
      const prov = histProv(s);
      badge.className = 'hist-badge ' + (prov || '');
      badge.textContent = prov ? provLabel(prov) : '';
      const model = document.createElement('span');
      model.className = 'hist-model';
      model.textContent = s.model || tr('varsayılan model');
      top.append(when, badge, model);
      const prev = document.createElement('span');
      prev.className = 'hist-prev';
      prev.textContent = s.preview || tr('(boş)');
      btn.append(top, prev);
      li.appendChild(btn);
      histList.appendChild(li);
    }
  }

  async function histSearch() {
    const req = ++histReq;
    const q = { q: histQ.value.slice(0, 200), provider: histPanelSel.value, from: histFrom.value, to: histTo.value };
    let res = null;
    try {
      res = await window.dc.historySearch(q);
    } catch (err) {
      res = null;
    }
    if (req !== histReq) return;
    histRenderList(res);
  }

  async function histLoadStats() {
    try {
      const st = await window.dc.historyStats();
      histStats.textContent = tr`${st.count} kayıt · ${(st.bytes / 1048576).toFixed(2)} MB`;
    } catch (err) {
      histStats.textContent = '';
    }
  }

  function histShowList() {
    histArmReset();
    histCur = null;
    histDetailView.hidden = true;
    histListView.hidden = false;
    histSearch();
    histLoadStats();
  }

  function histRenderDetail(rec) {
    histMeta.textContent = '';
    const prov = histProv(rec);
    const rows = [
      [tr('Tarih'), histDate(rec.ts)],
      [tr('Sağlayıcı'), prov ? provLabel(prov) : ''],
      [tr('Yuva'), SLOT_LABEL[rec.panel] || ''],
      ['Model', rec.model || tr('varsayılan')],
      [tr('Klasör'), rec.cwd || tr('varsayılan klasör')],
      [tr('Durum'), histStatus(rec)],
    ];
    for (const [k, v] of rows) {
      const row = document.createElement('div');
      row.className = 'hist-meta-row';
      const kk = document.createElement('span');
      kk.className = 'hist-k';
      kk.textContent = k;
      const vv = document.createElement('span');
      vv.className = 'hist-v';
      vv.textContent = v;
      row.append(kk, vv);
      histMeta.appendChild(row);
    }
    histConv.textContent = '';
    const user = document.createElement('div');
    user.className = 'msg user';
    user.innerHTML = `<div class="who">${tr('Sen')}</div><div class="body">${md(rec.message)}</div>`;
    const asst = document.createElement('div');
    asst.className = 'msg assistant';
    const who = document.createElement('div');
    who.className = 'who';
    who.textContent = prov ? provLabel(prov) : '';
    const body = document.createElement('div');
    body.className = 'body';
    if (rec.reply) body.innerHTML = md(rec.reply);
    else body.textContent = tr('(yanıt yok)');
    asst.append(who, body);
    for (const t of Array.isArray(rec.tools) ? rec.tools : []) {
      const card = document.createElement('div');
      card.className = 'tool-card';
      const nm = document.createElement('b');
      nm.textContent = t.name || tr('araç');
      card.append('🔧 ', nm);
      if (t.input) {
        const inp = document.createElement('span');
        inp.textContent = ' ' + t.input;
        card.appendChild(inp);
      }
      asst.appendChild(card);
    }
    histConv.append(user, asst);
  }

  async function histShow(id) {
    histArmReset();
    let rec = null;
    try {
      rec = await window.dc.historyGet(id);
    } catch (err) {
      rec = null;
    }
    if (!rec) {
      histNoticeMsg(tr('Kayıt okunamadı.'), 'warn');
      return;
    }
    histCur = rec;
    histRenderDetail(rec);
    histListView.hidden = true;
    histDetailView.hidden = false;
    histConv.scrollTop = 0;
  }

  // Konuşmayı seçilen yuvanın giriş kutusuna koyar (gönderilmez). Yuva çalışıyorsa hiçbir şey yapılmaz.
  function histTransfer(target) {
    const rec = histCur;
    const dst = panels[target];
    if (!rec || !dst) return;
    if (dst.busy) {
      const msg = tr`${slotName(dst)} şu an çalışıyor; bitince tekrar dene.`;
      panelToast(dst, msg);
      histNoticeMsg(msg, 'warn');
      return;
    }
    const text = tr`Önceki konuşma:\n\nSen: ${rec.message}\n\nYanıt: ${rec.reply || tr('(yanıt yok)')}`;
    const truncated = placeInInput(dst, text);
    histNoticeMsg(tr`${slotName(dst)} giriş kutusuna eklendi (gönderilmedi).` + (truncated ? tr` Metin ${INPUT_MAX} karaktere kırpıldı.` : ''), 'ok');
  }

  function histOpen() {
    histDrawer.hidden = false;
    histBtn.setAttribute('aria-expanded', 'true');
    placeHistDrawer();
    histShowList();
    histQ.focus({ preventScroll: true });
  }

  function histCloseDrawer(refocus) {
    histArmReset();
    histNotice.hidden = true;
    histDrawer.hidden = true;
    histCur = null;
    histBtn.setAttribute('aria-expanded', 'false');
    if (refocus) histBtn.focus({ preventScroll: true });
  }

  function paintHistEnable() {
    histEnable.checked = histOn;
    histNote.hidden = histOn;
  }

  histBtn.addEventListener('click', () => (histDrawer.hidden ? histOpen() : histCloseDrawer(false)));
  histClose.addEventListener('click', () => histCloseDrawer(true));
  histBack.addEventListener('click', () => histShowList());
  histList.addEventListener('click', (e) => {
    const b = e.target.closest('.hist-row');
    if (b) histShow(b.dataset.id);
  });
  histQ.addEventListener('input', () => {
    clearTimeout(histTimer);
    histTimer = setTimeout(histSearch, 250);
  });
  for (const el of [histPanelSel, histFrom, histTo]) el.addEventListener('change', histSearch);
  histEnable.addEventListener('change', () => {
    histOn = histEnable.checked;
    store.set('history.enabled', histOn);
    window.dc.historySetEnabled(histOn).catch(() => {});
    paintHistEnable();
  });
  histToLeft.addEventListener('click', () => histTransfer('left'));
  histToRight.addEventListener('click', () => histTransfer('right'));
  histDelBtn.addEventListener('click', async () => {
    if (!histCur) return;
    if (histArm !== 'del') {
      histArmFor('del');
      return;
    }
    histArmReset();
    const id = histCur.id;
    let r = null;
    try {
      r = await window.dc.historyDelete(id);
    } catch (err) {
      r = null;
    }
    if (!r || !r.ok) {
      histNoticeMsg(tr('Kayıt silinemedi.'), 'warn');
      return;
    }
    histShowList();
    histNoticeMsg(tr('Kayıt silindi.'), 'ok');
  });
  histClearBtn.addEventListener('click', async () => {
    if (histArm !== 'clear') {
      histArmFor('clear');
      return;
    }
    histArmReset();
    let r = null;
    try {
      r = await window.dc.historyClear();
    } catch (err) {
      r = null;
    }
    if (!r || !r.ok) {
      histNoticeMsg(tr('Geçmiş silinemedi.'), 'warn');
      return;
    }
    histSearch();
    histLoadStats();
    histNoticeMsg(tr('Tüm geçmiş silindi.'), 'ok');
  });

  // Dışarı tıklama ve Esc çekmeceyi kapatır (düğmenin kendi tıklaması hariç).
  document.addEventListener('pointerdown', (e) => {
    if (histDrawer.hidden) return;
    if (histDrawer.contains(e.target) || histBtn.contains(e.target)) return;
    histCloseDrawer(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !histDrawer.hidden) histCloseDrawer(true);
  });
  window.addEventListener('resize', () => { if (!histDrawer.hidden) placeHistDrawer(); });

  paintHistEnable();
  window.dc.historySetEnabled(histOn).catch(() => {});

  // ---- Başlık kovalamacası (ölçek 3) ----
  topChase = Mascots.chase($('#miniChase'), { scale: 3, mode: 'run', temaLook: true });

  // ---- Paneller ----
  migrateSlotStore();
  createPanel('left');
  createPanel('right');
  mountHome();

  // ---- Tema ----
  Mascots.refreshTheme();
  Themes.onChange(() => {
    Mascots.refreshTheme();
    Object.values(panels).forEach((p) => {
      if (p.el.msgs.querySelector('.empty')) mountEmpty(p);
    });
    mountHome();
  });
  window.dc.onTheme((name) => Themes.apply(name));

  updateActivity();
  (async () => {
    window.addEventListener('dc:cli-installed', async () => {
      cliPaths = await window.dc.detectCli(false);
      Object.values(panels).forEach(renderStatus);
    });
    try {
      cliPaths = await window.dc.detectCli(false);
      // Açılışta eksik CLI / giriş yok yardımcısı (bir kez; "Bir daha gösterme" ile kapanır).
      if (window.DCAccountsUI) window.DCAccountsUI.maybeShowHelper();
    } catch (err) {
      console.error(tr('CLI taraması başarısız:'), err);
    }
    // Pencere yeniden yüklendiyse çalışan panelleri senkronla (busy takılmasın, durdur çalışsın).
    try {
      const st = await window.dc.cliStatus();
      for (const slot of SLOTS) {
        if (st && st[slot] && panels[slot]) panels[slot].busy = true;
      }
    } catch (err) {
      /* durum alınamadıysa boşta varsay */
    }
    Object.values(panels).forEach(renderStatus);
    updateActivity();
  })();
})();
