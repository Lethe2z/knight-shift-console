'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Her on* fonksiyonu, dinleyiciyi kaldıran bir fonksiyon döndürür (ipcRenderer'ın kendisini sızdırmaz).
const subscribe = (channel, map) => (cb) => {
  const listener = (_e, d) => cb(map ? map(d) : d);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('dc', {
  setLanguage: (language) => ipcRenderer.invoke('app:setLanguage', String(language)),
  cliInstall: {
    states: () => ipcRenderer.invoke('cliInstall:states'),
    download: (id) => ipcRenderer.invoke('cliInstall:download', String(id)),
    install: (id) => ipcRenderer.invoke('cliInstall:install', String(id)),
    dismiss: (id) => ipcRenderer.invoke('cliInstall:dismiss', String(id)),
    onChanged: subscribe('cliInstall:changed'),
  },
  update: { check: () => ipcRenderer.invoke('update:check'), install: () => ipcRenderer.invoke('update:install'),
    current: () => ipcRenderer.invoke('update:current'),
    onProgress: (cb) => { if (typeof cb === 'function') ipcRenderer.on('update:progress', (_e, percent) => cb(percent)); } },
  detectCli: (force) => ipcRenderer.invoke('cli:detect', force === true),
  cliStatus: () => ipcRenderer.invoke('cli:status'),
  // Gönderme: yalnızca bilinen alanlar geçer (panel = yuva 'left'|'right', provider = 'claude'|'gemini'|'gpt').
  // Değerler ana süreçte yeniden doğrulanır.
  cliSend: (opts) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    const s = (v) => (typeof v === 'string' ? v : '');
    return ipcRenderer.invoke('cli:send', {
      panel: s(o.panel),
      provider: s(o.provider),
      message: s(o.message),
      model: s(o.model),
      effort: s(o.effort),
      permOnce: s(o.permOnce),
      cwd: s(o.cwd),
      sid: s(o.sid),
    });
  },
  cliStop: (panel, sid) => ipcRenderer.invoke('cli:stop', panel, typeof sid === 'string' ? sid : ''),
  cliClear: (panel, sid, ayrac) => ipcRenderer.invoke('cli:clear', panel, typeof sid === 'string' ? sid : '', typeof ayrac === 'string' ? ayrac.slice(0, 200) : ''),
  onCliEvent: subscribe('cli:event'),
  // Oturum sekmeleri + Token tasarrufu + ortak beceri deposu: doğrulama ana süreçte.
  session: {
    get: () => ipcRenderer.invoke('session:get'),
    save: (st) => ipcRenderer.invoke('session:save', st && typeof st === 'object' ? st : {}),
    usage: (slot, sid) => ipcRenderer.invoke('session:usage', String(slot), String(sid)),
    onAuto: subscribe('session:auto'),
  },
  social: {
    get: () => ipcRenderer.invoke('social:get'),
    save: (st) => ipcRenderer.invoke('social:save', st && typeof st === 'object' ? st : {}),
  },
  git: {
    status: () => ipcRenderer.invoke('git:status'),
    login: () => ipcRenderer.invoke('git:login'),
    repos: () => ipcRenderer.invoke('git:repos'),
    link: (o, n, d) => ipcRenderer.invoke('git:link', String(o || ''), String(n || ''), String(d || '')),
    repoStatus: (d) => ipcRenderer.invoke('git:repoStatus', String(d || '')),
    diff: (d, f, st) => ipcRenderer.invoke('git:diff', String(d || ''), String(f || ''), st === true),
    log: (d) => ipcRenderer.invoke('git:log', String(d || '')),
    prepare: (kind, p) => ipcRenderer.invoke('git:prepare', String(kind || ''), p && typeof p === 'object' ? p : {}),
    write: (kind, p, gid) => ipcRenderer.invoke('git:write', String(kind || ''), p && typeof p === 'object' ? p : {}, String(gid || '')),
    setConsole: (on) => ipcRenderer.invoke('git:setConsole', on === true),
    openConsole: (d) => ipcRenderer.invoke('git:openConsole', String(d || '')),
    pickFolder: () => ipcRenderer.invoke('git:pickFolder'),
  },
  skill: {
    status: () => ipcRenderer.invoke('skill:status'),
    setConfig: (c) => {
      const o = c && typeof c === 'object' ? c : {};
      return ipcRenderer.invoke('skill:setConfig', {
        repoUrl: typeof o.repoUrl === 'string' ? o.repoUrl : '',
        contributor: typeof o.contributor === 'string' ? o.contributor : '',
      });
    },
    pick: (kind) => ipcRenderer.invoke('skill:pick', kind === 'folder' ? 'folder' : 'files'),
    publish: (i) => {
      const o = i && typeof i === 'object' ? i : {};
      const s2 = (v) => (typeof v === 'string' ? v : '');
      return ipcRenderer.invoke('skill:publish', { name: s2(o.name), description: s2(o.description), body: s2(o.body), stageId: s2(o.stageId) });
    },
  },
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  pickMusic: () => ipcRenderer.invoke('music:pick'),
  toggleFullscreen: () => ipcRenderer.invoke('win:toggleFullscreen'),
  isFullscreen: () => ipcRenderer.invoke('win:isFullscreen'),
  onFullscreen: subscribe('win:fullscreen'),
  // Temalı pencere şeridi (window-ui.js)
  pencere: {
    kucult: () => ipcRenderer.invoke('win:minimize'),
    buyut: () => ipcRenderer.invoke('win:toggleMaximize'),
    kapat: () => ipcRenderer.invoke('win:close'),
    buyukMu: () => ipcRenderer.invoke('win:isMaximized'),
    onBuyuk: subscribe('win:maximized'),
  },
  onTabShortcut: subscribe('ui:tab'),
  onTheme: subscribe('ui:theme'),
  onOpenTab: subscribe('ui:open-tab'),
  ytTitle: (url) => ipcRenderer.invoke('yt:title', url),
  // Masaüstü bildirimleri: yalnızca boolean alanlar gönderilir; ana süreç de doğrular.
  setNotify: (cfg) => ipcRenderer.invoke('notify:setConfig', {
    enabled: !!cfg && cfg.enabled === true,
    sound: !!cfg && cfg.sound === true,
  }),
  onFocusPanel: subscribe('ui:focus-panel'),
  // Ajan bildirimleri: dosyalar yalnızca bildirim kimliği + sıra numarasıyla istenir (yol gönderilemez).
  // Ajan kotaları: yalnız okuma
  quota: {
    list: () => ipcRenderer.invoke('quota:list'),
    refresh: () => ipcRenderer.invoke('quota:refresh'),
    onChanged: subscribe('quota:changed'),
  },
  notes: {
    list: () => ipcRenderer.invoke('notes:list'),
    read: (id, on) => ipcRenderer.invoke('notes:read', String(id), on !== false),
    pin: (id, on) => ipcRenderer.invoke('notes:pin', String(id), on === true),
    answer: (id, t) => ipcRenderer.invoke('notes:answer', String(id), String(t).slice(0, 80)),
    remove: (id) => ipcRenderer.invoke('notes:remove', String(id)),
    readAll: () => ipcRenderer.invoke('notes:readAll'),
    clearRead: () => ipcRenderer.invoke('notes:clearRead'),
    file: (id, i) => ipcRenderer.invoke('notes:file', String(id), Number(i)),
    open: (id, i) => ipcRenderer.invoke('notes:open', String(id), Number(i)),
    run: (id, i) => ipcRenderer.invoke('notes:run', String(id), Number(i)),
    settings: () => ipcRenderer.invoke('notes:settings'),
    setAllowRun: (on) => ipcRenderer.invoke('notes:setAllowRun', on === true),
    trash: (id, list) => ipcRenderer.invoke('notes:trash', String(id), (Array.isArray(list) ? list : []).slice(0, 200).map(Number)),
    reveal: (id, i) => ipcRenderer.invoke('notes:reveal', String(id), Number(i)),
    onChanged: subscribe('notes:changed'),
  },
  onBeep: subscribe('ui:beep'),
  // Kayıt dosyası geri yükleme/sıfırlama uyarısı: {file, kind:'restored'|'reset', ts} (yalnız ana süreçten gelir).
  onStorageNotice: subscribe('storage:notice'),
  // Çalışma alanı profilleri: doğrulama ve kalıcılık ana süreçte.
  profilesList: () => ipcRenderer.invoke('profiles:list'),
  profilesSave: (data) => ipcRenderer.invoke('profiles:save', data),
  profilesRename: (id, name) => ipcRenderer.invoke('profiles:rename', id, name),
  profilesDelete: (id) => ipcRenderer.invoke('profiles:delete', id),
  // İstem şablonları: doğrulama ve kalıcılık ana süreçte.
  templatesList: () => ipcRenderer.invoke('templates:list'),
  templatesSave: (tpl) => ipcRenderer.invoke('templates:save', tpl),
  templatesDelete: (id) => ipcRenderer.invoke('templates:delete', id),
  templatesReset: () => ipcRenderer.invoke('templates:reset'),
  // Oturum geçmişi: girdi burada da daraltılır; ana süreç yeniden doğrular.
  historySetEnabled: (on) => ipcRenderer.invoke('history:setEnabled', on === true),
  historySearch: (q) => {
    const o = q && typeof q === 'object' ? q : {};
    // Süzme sağlayıcıya göre; eski 'panel' alanı da kabul edilir (ana süreç ikisini de doğrular).
    return ipcRenderer.invoke('history:search', {
      q: typeof o.q === 'string' ? o.q : '',
      provider: typeof o.provider === 'string' ? o.provider : typeof o.panel === 'string' ? o.panel : '',
      from: typeof o.from === 'string' ? o.from : '',
      to: typeof o.to === 'string' ? o.to : '',
    });
  },
  historyGet: (id) => ipcRenderer.invoke('history:get', typeof id === 'string' ? id : ''),
  historyDelete: (id) => ipcRenderer.invoke('history:delete', typeof id === 'string' ? id : ''),
  historyClear: () => ipcRenderer.invoke('history:clear'),
  historyStats: () => ipcRenderer.invoke('history:stats'),
  // İkinci Beyin: doğrulama ve dosya yazımı ana süreçte; renderer yalnızca ayar ve onay gönderir.
  beyin: {
    getConfig: () => ipcRenderer.invoke('beyin:getConfig'),
    setConfig: (c) => {
      const o = c && typeof c === 'object' ? c : {};
      return ipcRenderer.invoke('beyin:setConfig', {
        enabled: o.enabled === true,
        mode: typeof o.mode === 'string' ? o.mode : '',
        dir: typeof o.dir === 'string' ? o.dir : '',
      });
    },
    plan: (dir) => ipcRenderer.invoke('beyin:plan', typeof dir === 'string' ? dir : ''),
    apply: (dir, paths) => ipcRenderer.invoke('beyin:apply', typeof dir === 'string' ? dir : '',
      Array.isArray(paths) ? paths.filter((p) => typeof p === 'string').slice(0, 20) : []),
    pickDir: () => ipcRenderer.invoke('dialog:pickFolder'),
  },
  // Panel sekmeleri ve panel bazlı beyin. Çalışma klasörü ve sağlayıcı DOM/localStorage'dan okunup ana sürece bağlam olarak verilir (orada doğrulanır).
  panel: (() => {
    const ctx = () => {
      const o = {};
      for (const s of ['left', 'right']) {
        let cwd = '';
        try { cwd = JSON.parse(localStorage.getItem('dc.' + s + '.cwd') || '""') || ''; } catch (e) { cwd = ''; }
        const el = document.getElementById('panel-' + s);
        o[s] = { cwd: typeof cwd === 'string' ? cwd : '', provider: el && el.dataset ? el.dataset.provider : '' };
      }
      return o;
    };
    return {
      get: () => ipcRenderer.invoke('panel:get', ctx()),
      save: (slot, part, value) => ipcRenderer.invoke('panel:save', String(slot), String(part), value),
      sendOverride: (slot, v) => ipcRenderer.invoke('panel:sendOverride', String(slot), String(v)),
      presetsGet: () => ipcRenderer.invoke('panel:presetsGet'),
      presetsSave: (st) => ipcRenderer.invoke('panel:presetsSave', st && typeof st === 'object' ? st : {}),
      ack: (slot, id, action) => ipcRenderer.invoke('panel:ack', String(slot), String(id), String(action)),
      brainSave: (o) => ipcRenderer.invoke('panel:brainSave', { slot: String(o && o.slot), kind: String(o && o.kind), text: String((o && o.text) || '') }, ctx()),
      search: (slot, q) => ipcRenderer.invoke('panel:search', String(slot), String(q || ''), ctx()),
      brainSlotPlan: (slot, action) => ipcRenderer.invoke('panel:slotPlan', String(slot), String(action), ctx()),
      brainSlotApply: (slot, action) => ipcRenderer.invoke('panel:slotApply', String(slot), String(action), ctx()),
      setBrainMode: (slot, mode) => ipcRenderer.invoke('panel:setBrainMode', String(slot), String(mode)),
      onReminder: (cb) => { if (typeof cb === 'function') ipcRenderer.on('panel:reminder', (_e, p) => cb(p)); },
    };
  })(),
  // XP / seviye / yemek: durum ve kurallar ana süreçte.
  // Lobi: ortak rehber ve genel oda. Kimlik özel anahtarı ve ağ ana süreçte kalır.
  lobi: {
    get: () => ipcRenderer.invoke('lobi:get'),
    setConfig: (c) => ipcRenderer.invoke('lobi:setConfig', c && typeof c === 'object' ? {
      url: typeof c.url === 'string' ? c.url : undefined,
      name: typeof c.name === 'string' ? c.name : undefined,
      visible: typeof c.visible === 'boolean' ? c.visible : undefined,
      shareRoom: typeof c.shareRoom === 'boolean' ? c.shareRoom : undefined,
    } : {}),
    send: (t) => ipcRenderer.invoke('lobi:send', String(t == null ? '' : t)),
    kick: (fp) => ipcRenderer.invoke('lobi:kick', String(fp)),
    ban: (fp) => ipcRenderer.invoke('lobi:ban', String(fp)),
    unban: (fp) => ipcRenderer.invoke('lobi:unban', String(fp)),
    banlist: () => ipcRenderer.invoke('lobi:banlist'),
    me: () => ipcRenderer.invoke('lobi:me'),
    channel: (op, name, arg) => ipcRenderer.invoke('lobi:channel', String(op), String(name), String(arg == null ? '' : arg)),
    channelFile: (o) => ipcRenderer.invoke('lobi:channelFile', { ch: String(o.ch), name: String(o.name), data: String(o.data) }),
    channelGetFile: (id) => ipcRenderer.invoke('lobi:channelGetFile', String(id)),
    channelSaveFile: (id) => ipcRenderer.invoke('lobi:channelSaveFile', String(id)),
    onEvent: (cb) => { if (typeof cb === 'function') ipcRenderer.on('lobi:event', (_e, ev) => cb(ev)); },
  },
  // Atari: ana pencere yalnız oyunu açar ve Ayarlar'daki rıza/ad alanlarını okur-yazar; skor gönderimi oyun penceresinde.
  atari: {
    open: () => ipcRenderer.invoke('atari:open'),
    settings: {
      get: () => ipcRenderer.invoke('atari:data:get'),
      setConsent: (b) => ipcRenderer.invoke('atari:data:setConsent', b === true),
      setName: (s) => ipcRenderer.invoke('atari:data:setName', typeof s === 'string' ? s.slice(0, 40) : ''),
    },
  },
  // Sohbet yerel deposu: geçmiş, kota, okunmamışlar, tercih. Dosyalar ana süreçte; ağa çıkmaz.
  chatStore: (() => {
    const s = (v) => (v == null ? '' : String(v));
    const pref = (p) => {
      const o = p && typeof p === 'object' ? p : {};
      const r = {};
      if (o.presence === null || typeof o.presence === 'string') r.presence = o.presence;
      if (typeof o.remember === 'boolean') r.remember = o.remember;
      if (typeof o.shareSession === 'boolean') r.shareSession = o.shareSession;
      if (typeof o.shareMusic === 'boolean') r.shareMusic = o.shareMusic;
      return r;
    };
    return {
      get: () => ipcRenderer.invoke('chatStore:get'),
      append: (id, meta, msg) => ipcRenderer.invoke('chatStore:append', s(id),
        { kind: s(meta && meta.kind), label: s(meta && meta.label) },
        { from: s(msg && msg.from), text: s(msg && msg.text), ts: msg && typeof msg.ts === 'number' ? msg.ts : undefined, self: !!(msg && msg.self === true) }),
      markUnread: (id) => ipcRenderer.invoke('chatStore:markUnread', s(id)),
      clearUnread: (id) => ipcRenderer.invoke('chatStore:clearUnread', s(id)),
      clear: (ids) => ipcRenderer.invoke('chatStore:clear', Array.isArray(ids) ? ids.map(s) : []),
      clearAll: () => ipcRenderer.invoke('chatStore:clearAll'),
      addQuota: () => ipcRenderer.invoke('chatStore:addQuota'),
      setPrefs: (p) => ipcRenderer.invoke('chatStore:setPrefs', pref(p)),
      decide: (p) => ipcRenderer.invoke('chatStore:decide', pref(p)),
      onEvent: (cb) => { if (typeof cb === 'function') ipcRenderer.on('chatStore:event', (_e, ev) => cb(ev)); },
    };
  })(),
  // Oturum süresi (çevrimiçiyken sayılır). Sayım ana süreçte; renderer yalnız okur.
  chatSession: {
    get: () => ipcRenderer.invoke('chatSession:get'),
    onEvent: subscribe('chatSession:event'),
  },
  progress: {
    get: () => ipcRenderer.invoke('progress:get'),
    feed: (who, confirmed) => ipcRenderer.invoke('progress:feed', String(who), confirmed === true),
    setSkin: (who, id) => ipcRenderer.invoke('progress:setSkin', String(who), String(id)),
    onUpdate: (cb) => { if (typeof cb === 'function') ipcRenderer.on('progress:update', (_e, p) => cb(p)); },
    onXpReset: (cb) => { if (typeof cb === 'function') ipcRenderer.on('progress:xp-reset', (_e, n) => cb(n)); },
    restoreBackup: () => ipcRenderer.invoke('progress:restore-backup'),
  },
  // Vitrin / çiçek bahçesi: durum ve kurallar ana süreçte; renderer yalnızca kimlik gönderir.
  vitrin: {
    get: () => ipcRenderer.invoke('vitrin:get'),
    plant: (pot, species) => ipcRenderer.invoke('vitrin:plant', String(pot), String(species)),
    water: (pot) => ipcRenderer.invoke('vitrin:water', String(pot)),
    cut: (pot) => ipcRenderer.invoke('vitrin:cut', String(pot)),
    clearPot: (pot) => ipcRenderer.invoke('vitrin:clearPot', String(pot)),
    removeCut: (id) => ipcRenderer.invoke('vitrin:removeCut', String(id)),
    markSeen: (pot, ratio) => ipcRenderer.invoke('vitrin:markSeen', String(pot), Number(ratio)),
    place: (slot, prop) => ipcRenderer.invoke('vitrin:place', String(slot), String(prop)),
    unplace: (slot) => ipcRenderer.invoke('vitrin:unplace', String(slot)),
    // Serbest konum: x,y sayı olmalı (ana süreç ayrıca doğrular). Yuvalara sıfırla: tüm serbest konumlar silinir.
    setPos: (prop, x, y) => ipcRenderer.invoke('vitrin:setPos', String(prop), x, y),
    resetPos: () => ipcRenderer.invoke('vitrin:resetPos'),
    setTv: (patch) => {
      const p = patch && typeof patch === 'object' ? patch : {};
      return ipcRenderer.invoke('vitrin:setTv', {
        on: typeof p.on === 'boolean' ? p.on : undefined,
        channel: typeof p.channel === 'string' ? p.channel : undefined,
      });
    },
    setVisibility: (v) => ipcRenderer.invoke('vitrin:setVisibility', String(v)),
    setRoom: (id) => ipcRenderer.invoke('vitrin:setRoom', String(id)),
    setTvModel: (id) => ipcRenderer.invoke('vitrin:setTvModel', String(id)),
    setProfile: (pose, k, c) => ipcRenderer.invoke('vitrin:setProfile', String(pose), k == null ? null : String(k), c == null ? null : String(c)),
    onUpdate: (cb) => { if (typeof cb === 'function') ipcRenderer.on('vitrin:update', (_e, p) => cb(p)); },
  },
  // Hesaplar: giriş/çıkış ana süreçte; renderer parola, kod ya da token görmez, yalnızca sağlayıcı kimliği gönderir.
  auth: {
    status: () => ipcRenderer.invoke('auth:status'),
    login: (id) => ipcRenderer.invoke('auth:login', typeof id === 'string' ? id : ''),
    logout: (id, confirmed) => ipcRenderer.invoke('auth:logout', typeof id === 'string' ? id : '', confirmed === true),
    openOfficial: (id) => ipcRenderer.invoke('auth:openOfficial', typeof id === 'string' ? id : ''),
    helperGet: () => ipcRenderer.invoke('auth:helperGet'),
    helperDismiss: () => ipcRenderer.invoke('auth:helperDismiss'),
  },
  // Sohbet: sunucu, tünel ve istemci ana süreçte; oturum anahtarı renderer'a gelmez.
  chat: {
    state: () => ipcRenderer.invoke('chat:state'),
    serverStart: (o) => ipcRenderer.invoke('chat:serverStart', { lan: !!o && o.lan === true }),
    serverStop: () => ipcRenderer.invoke('chat:serverStop'),
    join: (o) => {
      const x = o && typeof o === 'object' ? o : {};
      const s = (v) => (typeof v === 'string' ? v : '');
      return ipcRenderer.invoke('chat:join', { address: s(x.address), password: s(x.password), name: s(x.name) });
    },
    leave: () => ipcRenderer.invoke('chat:leave'),
    sendMsg: (text) => ipcRenderer.invoke('chat:sendMsg', typeof text === 'string' ? text : ''),
    sendPm: (to, text) => ipcRenderer.invoke('chat:sendPm', typeof to === 'string' ? to : '', typeof text === 'string' ? text : ''),
    sendFile: (o) => ipcRenderer.invoke('chat:sendFile', { name: String(o.name), to: String(o.to || ''), data: String(o.data) }),
    getFile: (id) => ipcRenderer.invoke('chat:getFile', String(id)),
    saveFile: (id) => ipcRenderer.invoke('chat:saveFile', String(id)),
    nudge: (to) => ipcRenderer.invoke('chat:nudge', typeof to === 'string' ? to : ''),
    mute: (name, on) => ipcRenderer.invoke('chat:mute', typeof name === 'string' ? name : '', on === true),
    tunnelInfo: () => ipcRenderer.invoke('chat:tunnelInfo'),
    tunnelPick: () => ipcRenderer.invoke('chat:tunnelPick'),
    tunnelStart: (o) => ipcRenderer.invoke('chat:tunnelStart', { confirmUntrusted: !!o && o.confirmUntrusted === true }),
    tunnelInstallInfo: () => ipcRenderer.invoke('chat:tunnelInstallInfo'),
    tunnelInstall: (version) => ipcRenderer.invoke('chat:tunnelInstall', typeof version === 'string' ? version : ''),
    openChat: (o) => {
      const x = o && typeof o === 'object' ? o : {};
      return ipcRenderer.invoke('chat:openChat', { internet: x.internet === true, lan: x.lan === true, name: typeof x.name === 'string' ? x.name : '' });
    },
    friendRequest: (name) => ipcRenderer.invoke('chat:friendRequest', typeof name === 'string' ? name : ''),
    friendRespond: (fp, accept) => ipcRenderer.invoke('chat:friendRespond', typeof fp === 'string' ? fp : '', accept === true),
    friendRemove: (fp) => ipcRenderer.invoke('chat:friendRemove', typeof fp === 'string' ? fp : ''),
    friendBlock: (fp, on) => ipcRenderer.invoke('chat:friendBlock', typeof fp === 'string' ? fp : '', on === true),
    tunnelStop: () => ipcRenderer.invoke('chat:tunnelStop'),
    vitrinGet: (name) => ipcRenderer.invoke('chat:vitrinGet', typeof name === 'string' ? name : ''),
    radioPublish: (o) => {
      const x = o && typeof o === 'object' ? o : {};
      return ipcRenderer.invoke('chat:radioPublish', { on: x.on === true, vid: typeof x.vid === 'string' ? x.vid : '', pos: Number(x.pos), playing: x.playing === true });
    },
    // Su an calan parca (null = yok). Yalniz {id?, list?, name, pos?}; arkadaslara paylasim kurali ana surecte.
    setNowPlaying: (o) => {
      if (o === null || o === undefined) return ipcRenderer.invoke('chat:setNowPlaying', null);
      const x = typeof o === 'object' ? o : {};
      const np = { name: typeof x.name === 'string' ? x.name : '' };
      if (typeof x.id === 'string') np.id = x.id;
      if (typeof x.list === 'string') np.list = x.list;
      if (Number.isInteger(x.pos)) np.pos = x.pos;
      return ipcRenderer.invoke('chat:setNowPlaying', np);
    },
    onEvent: subscribe('chat:event'),
  },
});
