'use strict';
// Tema -> varsayılan YouTube listesi eşlemesi. Yalnızca veri + saf fonksiyonlar.
// Hellish (doom) kendi listesine sahip; bilinmeyen ya da diğer tüm temalar için varsayılan karışım kullanılır.
// Yeni tema eklendiğinde bu dosyanın değişmesi gerekmez (yalnızca özel eşleme gerekirse MAP'e eklenir).
// Tarayıcıda window.DCMusicDefaults, node testlerinde module.exports olarak kullanılır.
(function (g) {
  const DOOM_ID = 'doom';
  const DOOM_URL = 'https://www.youtube.com/watch?v=Jm932Sqwf5E&list=RDJm932Sqwf5E&start_radio=1';
  const DEFAULT_URL = 'https://www.youtube.com/watch?v=WWjDHX-s-vc&list=RDWWjDHX-s-vc&start_radio=1';
  const ULTIMA_ID = 'ultima';
  const ULTIMA_URL = 'https://www.youtube.com/watch?v=M8oJgt91M9g&list=RDM8oJgt91M9g&start_radio=1';
  const MAP = Object.freeze({ [DOOM_ID]: DOOM_URL, [ULTIMA_ID]: ULTIMA_URL });

  // Tema kimliği -> varsayılan bağlantı. Özel eşleme yoksa (bilinmeyen kimlik dahil) DEFAULT_URL.
  function urlFor(themeId) {
    return typeof themeId === 'string' && Object.prototype.hasOwnProperty.call(MAP, themeId)
      ? MAP[themeId]
      : DEFAULT_URL;
  }

  // Ses seviyesi (0..1). Kayıtlı değer yoksa DEFAULT_VOLUME (%15) kullanılır; sayı olmayan değer varsayılana,
  // aralık dışı değer [0,1] sınırına çekilir.
  const DEFAULT_VOLUME = 0.15;
  // Temaya göre başlangıç sesi: Hellish (doom) %5, diğerleri %15. Kullanıcı elle ayarladıysa renderer buna bakmaz.
  const DOOM_VOLUME = 0.05;
  function defaultVolumeFor(themeId) { return themeId === DOOM_ID ? DOOM_VOLUME : DEFAULT_VOLUME; }
  function clampVolume(v) {
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) return DEFAULT_VOLUME;
    return Math.min(1, Math.max(0, n));
  }
  // YouTube IFrame API setVolume için 0..100 tam sayı.
  function ytVolumeLevel(v) {
    return Math.round(clampVolume(v) * 100);
  }

  // Ses durumu: volume = seviye (sessizken de korunur), muted = sessiz mi, premute = sessize almadan önceki seviye.
  // Duyulan ses: effectiveVolume (sessizde 0). action: {type:'set', value} | {type:'toggleMute'}.
  const MIN_LEVEL = 0.01;
  function effectiveVolume(state) {
    const s = state && typeof state === 'object' ? state : {};
    return s.muted === true ? 0 : clampVolume(s.volume);
  }
  function nextVolumeState(state, action) {
    const s = state && typeof state === 'object' ? state : {};
    const cur = clampVolume(s.volume);
    const pre = clampVolume(s.premute);
    const muted = s.muted === true;
    const type = action && typeof action === 'object' ? action.type : undefined;
    if (type === 'set') {
      const v = clampVolume(action.value);
      if (v > 0) return { volume: v, muted: false, premute: v };
      // Sıfıra çekildi: sessizlik durumu korunur, geri dönüş için son sıfır olmayan seviye saklanır.
      return { volume: 0, muted, premute: cur >= MIN_LEVEL ? cur : pre };
    }
    if (type === 'toggleMute') {
      if (!muted) return { volume: cur, muted: true, premute: cur >= MIN_LEVEL ? cur : pre };
      const back = pre < MIN_LEVEL ? DEFAULT_VOLUME : pre;
      return { volume: back, muted: false, premute: back };
    }
    return { volume: cur, muted, premute: pre }; // bilinmeyen işlem: durum değişmez
  }


  // Ileri/geri karari (saf). Girdi: {step:+1|-1, n, idx, shuffle, repeat, ytMode, ytCur, ytReady}
  // Donus: {action:'yt', func} | {action:'play', index} | {action:'msg', text}
  // Kural: yalniz liste baglamli YouTube ogesi (videoseries) ya da uygulama listesinde gidecek baska ogesi
  // olmayan 'video+list' (karisim/radyo) ogesinde siralamayi YouTube yonetir; aksi halde uygulama listesi.
  function navDecide(o) {
    const step = o.step < 0 ? -1 : 1;
    const n = o.n | 0;
    const cur = o.ytMode ? o.ytCur : null;
    const hasList = !!(cur && cur.list);
    const func = step > 0 ? 'nextVideo' : 'previousVideo';
    let j = -1;
    if (n > 0) {
      if (o.shuffle && n > 1) j = (o.idx + 1) % n; // gercek secim renderer'da rastgele; burada yalniz 'var' bilgisi
      else {
        j = o.idx + step;
        if (j >= n) j = o.repeat === 'all' ? 0 : -1;
        else if (j < 0) j = o.repeat === 'all' ? n - 1 : 0;
      }
    }
    const other = j >= 0 && j !== o.idx; // uygulama listesinde gidilecek BASKA oge var mi
    if (hasList && (!cur.vid || !other)) {
      if (o.ytReady) return { action: 'yt', func };
      return { action: 'msg', text: tr('YouTube oynatıcısı henüz hazır değil, birkaç saniye sonra tekrar dene.') };
    }
    if (j < 0) return { action: 'msg', text: tr('Listede başka parça yok.') };
    if (!other && step > 0) return { action: 'msg', text: tr('Listede başka parça yok.') };
    return { action: 'play', index: j };
  }

  // ---- Sıradaki kuyruğu (saf). queue: çalma listesi öğelerinin referansları (FIFO). ----
  // Yeni öğe: aktif öğenin (idx) hemen sonrasına; önünde zaten kuyruk öğeleri varsa onların ardına (FIFO).
  // idx < 0 (aktif öğe yok) ise listenin başı (0). Dönüş en çok playlist.length.
  function queueInsertPos(playlist, idx, queue) {
    const list = Array.isArray(playlist) ? playlist : [];
    if (!(idx >= 0)) return 0;
    const q = Array.isArray(queue) ? queue : [];
    const n = list.length;
    let pos = Math.min(idx + 1, n);
    while (pos < n && q.includes(list[pos])) pos++;
    return pos;
  }
  // Kuyruktaki ilk, hâlâ çalma listesinde olan öğenin indeksi; yoksa -1.
  function queueNextIndex(playlist, queue) {
    const list = Array.isArray(playlist) ? playlist : [];
    const q = Array.isArray(queue) ? queue : [];
    for (const item of q) {
      const i = list.indexOf(item);
      if (i >= 0) return i;
    }
    return -1;
  }
  // Çalma listesinde artık olmayan öğeleri ayıklar; yeni dizi döner.
  function queuePrune(playlist, queue) {
    const list = Array.isArray(playlist) ? playlist : [];
    const q = Array.isArray(queue) ? queue : [];
    return q.filter((item) => list.includes(item));
  }
  // Sonraki/önceki öğe (saf). Önce kuyruk (yalnız ileri), sonra karıştır, sonra sıra/tekrar kuralı.
  // rng: [0,1) değer döndüren fonksiyon (test için enjekte edilir). Dönüş indeks ya da -1.
  function nextAfter(o) {
    const list = Array.isArray(o.playlist) ? o.playlist : [];
    const n = list.length;
    if (!n) return -1;
    const step = o.step < 0 ? -1 : 1;
    if (step > 0) {
      const q = queueNextIndex(list, o.queue);
      if (q >= 0) return q;
    }
    const idx = typeof o.idx === 'number' ? o.idx : -1;
    if (o.shuffle && n > 1) {
      const rng = typeof o.rng === 'function' ? o.rng : Math.random;
      for (let k = 0; k < 50; k++) {
        const r = Math.floor(rng() * n);
        if (r !== idx) return r;
      }
      return (idx + 1) % n; // rng hep aynı değeri verirse sonsuz döngüye girme
    }
    const j = idx + step;
    if (j >= n) return o.repeat === 'all' ? 0 : -1;
    if (j < 0) return o.repeat === 'all' ? n - 1 : 0;
    return j;
  }

  // Kullanıcı girdisini sınıflandırır (saf). Dönüş:
  //  {kind:'yt', ref} | {kind:'audio', name, src} | {kind:'error', text}
  // deps: { parseYouTube(raw)->ref|null, isYouTubeUrl(raw)->bool } (yt-utils.js)
  function classifyTrackInput(raw, deps) {
    const url = (typeof raw === 'string' ? raw : '').trim();
    if (!url) return { kind: 'error', text: tr('Bir adres yapıştır.') };
    const ref = deps.parseYouTube(url);
    if (ref) return { kind: 'yt', ref };
    if (deps.isYouTubeUrl(url)) return { kind: 'error', text: tr('Geçersiz YouTube linki.') };
    if (!/^https:\/\//i.test(url)) return { kind: 'error', text: tr('Yalnızca https adresleri kabul edilir.') };
    return { kind: 'audio', name: url.length > 60 ? url.slice(0, 57) + '…' : url, src: url };
  }

  // Temaların kendi müzikleri (tema id -> https YouTube adresi): kullanıcının inceleme aracında verdiği bağlantılar.
  // YouTube'un otomatik karışım listeleri (RD…) atıldı; gerçek çalma listeleri (borealis, despot) korundu.
  // Boş değer ('') = bağlantı yok: "Tema müziğini çal" devre dışı. Uydurma ya da yer tutucu URL YAZILMAZ.
  const THEME_LINKS = Object.freeze({
    gece: 'https://www.youtube.com/watch?v=CtfjYTpSnr8',
    yilbasi: 'https://www.youtube.com/watch?v=OlEFzJlhegQ',
    kizil: 'https://www.youtube.com/watch?v=7gtIh5dF9Xk',
    buz: 'https://www.youtube.com/watch?v=3IR2uSh27-8',
    orman: 'https://www.youtube.com/watch?v=wKEeVPfK8nw',
    gunbatimi: 'https://www.youtube.com/watch?v=UEffVJY5klI',
    doom: 'https://www.youtube.com/watch?v=Jm932Sqwf5E',
    cthulhu: 'https://www.youtube.com/watch?v=9QOBpjfZdGQ',
    steampunk: 'https://www.youtube.com/watch?v=AT2Ip-YvvZk',
    cyberpunk: 'https://www.youtube.com/watch?v=7ld4WViDMRs',
    ay: 'https://www.youtube.com/watch?v=X-WDqH4pePE',
    sakura: 'https://www.youtube.com/watch?v=SFqF66OLfC0',
    mercan: 'https://www.youtube.com/watch?v=ekgKQmDLV3U',
    vaha: 'https://www.youtube.com/watch?v=SBZZsC33_rs',
    terminal: 'https://www.youtube.com/watch?v=AGLWerWHrgY',
    wukong: 'https://www.youtube.com/watch?v=xfr_zdqXrH8',
    borealis: 'https://www.youtube.com/watch?v=TzR_2ogKYVk&list=PL3-t0phqeBhxd3m74Xz6uoR8mTEt5h5R3',
    murekkep: 'https://www.youtube.com/watch?v=2PfU8MGw3VM',
    semavi: 'https://www.youtube.com/watch?v=YT8sytpD1Ro',
    kozmik: 'https://www.youtube.com/watch?v=fsxvm6W4EoY',
    col: 'https://www.youtube.com/watch?v=uTmBeR32GRA',
    galaksi: 'https://www.youtube.com/watch?v=9WGj1bLS-yg',
    ultima: 'https://www.youtube.com/watch?v=M8oJgt91M9g',
    miami: 'https://www.youtube.com/watch?v=IGqlVF2q22M',
    ortadunya: 'https://www.youtube.com/watch?v=2l6ehfyk6NA',
    ghetto: 'https://www.youtube.com/watch?v=m9k7SJmPAAQ',
    despot: 'https://www.youtube.com/watch?v=iszF0jqCUho&list=OLAK5uy_lCsCr7Fa11EAfXbi-YYiuKz3_K8ZM8Yas',
  });

  // YouTube hata kodu -> anlaşılır Türkçe ileti (101/150/152/153: video sahibi gömmeyi kapatmış; başka bağlantı UYDURULMAZ).
  function ytErrorText(code) {
    const c = Number(code);
    if (c === 101 || c === 150 || c === 152 || c === 153) return tr('Bu videonun sahibi başka sitelerde (uygulama içinde) oynatılmasına izin vermiyor. Müziği YouTube\'da açabilir ya da çalma listesine başka bir bağlantı ekleyebilirsin.');
    if (c === 100) return tr('Bu video kaldırılmış ya da özel yapılmış.');
    if (c === 2 || c === 5) return tr('Bu bağlantı oynatılamadı (geçersiz ya da desteklenmeyen video).');
    return tr('YouTube bu öğeyi oynatamadı (hata ') + String(code) + ').';
  }

  const api = { ytErrorText, navDecide, DOOM_ID, DOOM_URL, ULTIMA_ID, ULTIMA_URL, DEFAULT_URL, urlFor, THEME_LINKS, DEFAULT_VOLUME, DOOM_VOLUME, defaultVolumeFor, clampVolume, ytVolumeLevel, effectiveVolume, nextVolumeState, queueInsertPos, queueNextIndex, queuePrune, nextAfter, classifyTrackInput };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCMusicDefaults = api;
})(typeof window !== 'undefined' ? window : globalThis);
