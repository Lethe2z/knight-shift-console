// Sayfaya, kendi betiklerinden önce girer. Electron'un preload ortamını (contextBridge, ipcRenderer) ve <webview> etiketini taklit eder.
(() => {
  if (window !== window.top || location.protocol !== 'file:') return; // YouTube çerçevesine girmez
  const kopru = window.chrome.webview;
  const yolla = (o) => kopru.postMessage(JSON.stringify(o));
  // Tarayıcı motoru, çerçeve geçmişi varken betiğin window.close() çağrısını reddeder; pencereyi kabuk kapatır.
  window.close = () => yolla({ wv: 0, op: 'pencereyi-kapat' });
  const bekleyen = new Map(), dinleyen = new Map(), gomulu = new Map();
  let sira = 0;
  const coz = (_k, v) => (v && typeof v === 'object' && typeof v.__b64 === 'string' ? Uint8Array.from(atob(v.__b64), (c) => c.charCodeAt(0)) : v);
  kopru.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.wv) { const g = gomulu.get(m.wv); if (g) g(m); return; }
    if (m.r) {
      const p = bekleyen.get(m.r);
      if (!p) return;
      bekleyen.delete(m.r);
      if (m.err != null) p[1](new Error(m.err)); else p[0](m.b ? JSON.parse(JSON.stringify(m.v), coz) : m.v);
      return;
    }
    for (const cb of [...(dinleyen.get(m.ch) || [])]) { try { cb({}, ...m.a); } catch (err) { console.error(err); } }
  });
  const ipcRenderer = {
    invoke(ch, ...a) {
      while (a.length && a[a.length - 1] === undefined) a.pop();
      return new Promise((ok, ret) => { const r = ++sira; bekleyen.set(r, [ok, ret]); yolla({ r, ch, a }); });
    },
    on(ch, cb) { if (!dinleyen.has(ch)) dinleyen.set(ch, new Set()); dinleyen.get(ch).add(cb); return ipcRenderer; },
    removeListener(ch, cb) { const s = dinleyen.get(ch); if (s) s.delete(cb); return ipcRenderer; },
  };
  const dondur = (o) => { for (const k of Object.keys(o)) if (o[k] && typeof o[k] === 'object') dondur(o[k]); return Object.freeze(o); };
  const contextBridge = { exposeInMainWorld: (ad, o) => Object.defineProperty(window, ad, { value: dondur(o), enumerable: true }) };

  // <webview>: sayfadaki kutunun yerini izler, gerçek tarayıcı görünümünü kabuk o kutunun üstüne koyar.
  // Kutunun üstünü bir menü ya da pencere kapatırsa görünüm gizlenir, yoksa menünün üstünde kalırdı.
  const asil = document.createElement;
  let wvSira = 0;
  Document.prototype.createElement = function (ad, ...x) {
    const el = asil.call(this, ad, ...x);
    if (String(ad).toLowerCase() !== 'webview') return el;
    const wv = ++wvSira;
    let src = '', acik = false, son = '', geri = false, ileri = false;
    const op = (o, d) => yolla({ wv, op: o, ...d });
    const olc = () => {
      if (!el.isConnected) { if (acik) { op('kapat'); gomulu.delete(wv); return; } requestAnimationFrame(olc); return; }
      if (!acik) { acik = true; op('ac', { src }); }
      const r = el.getBoundingClientRect();
      let gor = r.width > 1 && r.height > 1 && document.visibilityState === 'visible';
      if (gor) {
        ust: for (const fx of [0.02, 0.25, 0.5, 0.75, 0.98]) for (const fy of [0.02, 0.25, 0.5, 0.75, 0.98]) {
          const t = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
          if (t && t !== el && !t.contains(el)) { gor = false; break ust; }
        }
      }
      const d = { x: r.left, y: r.top, g: r.width, h: r.height, gor };
      const j = JSON.stringify(d);
      if (j !== son) { son = j; op('yer', d); }
      setTimeout(() => requestAnimationFrame(olc), 60);
    };
    gomulu.set(wv, (m) => {
      if ('geri' in m) { geri = m.geri; ileri = m.ileri; }
      const e = new Event(m.t);
      for (const k of ['url', 'title', 'isMainFrame']) if (k in m) e[k] = m[k];
      el.dispatchEvent(e);
    });
    Object.defineProperty(el, 'src', { get: () => src, set: (v) => { src = String(v); if (acik) op('git', { src }); } });
    el.canGoBack = () => geri; el.canGoForward = () => ileri;
    el.goBack = () => op('geri'); el.goForward = () => op('ileri'); el.reload = () => op('yenile');
    requestAnimationFrame(olc);
    return el;
  };

  ((require) => {
    /*PRELOAD*/
  })((ad) => { if (ad !== 'electron') throw new Error('yok: ' + ad); return { contextBridge, ipcRenderer }; });
})();
