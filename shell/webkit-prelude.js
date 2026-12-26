// Yalnız Mac ve Linux: Safari motorunu prelude.js'in beklediği WebView2 köprüsüne benzetir; pencere sürüklemeyi ve YouTube ara sayfasını ekler.
(() => {
  if (window !== window.top || location.protocol !== 'file:') return;
  const kabuk = window.webkit.messageHandlers.dc;
  let dinle = () => {};
  window.chrome = { webview: { postMessage: (s) => kabuk.postMessage(s), addEventListener: (_tur, f) => { dinle = f; } } };
  Object.defineProperty(window, '__dcAl', { value: (s) => dinle({ data: s }) });

  // Bu motor -webkit-app-region tanımaz: üst şeridin boş yerine basınca pencereyi kabuk taşır.
  const serit = (e) => e.button === 0 && e.target.closest('#pencereCubugu, .tv-top') && !e.target.closest('.pc-dugmeler, button');
  addEventListener('mousedown', (e) => { if (serit(e)) { e.preventDefault(); kabuk.postMessage('{"wv":0,"op":"surukle"}'); } }, true);
  addEventListener('dblclick', (e) => { if (serit(e) && e.target.closest('#pencereCubugu')) kabuk.postMessage('{"wv":0,"op":"buyut"}'); }, true);

  // Temalar Windows'un Consolas yazı tipini ister; burada sistemin kendi eş aralıklı yazısı kullanılır.
  addEventListener('DOMContentLoaded', () => {
    const stil = document.createElement('style');
    stil.textContent = '@font-face { font-family: Consolas; src: local("Menlo"), local("Menlo-Regular"), local("DejaVu Sans Mono"), local("Liberation Mono"); }';
    // Linux'ta açılır kutular masaüstünün açık rengini alıp okunmaz olur; temanın kendi rengi kalsın, ok işareti elle çizilsin.
    if (navigator.userAgent.includes('Linux')) {
      stil.textContent += 'select { appearance: none; padding-right: 20px !important; background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(-45deg, transparent 50%, currentColor 50%) !important; background-size: 5px 5px !important; background-position: right 11px center, right 6px center !important; background-repeat: no-repeat !important; }';
    }
    document.head.append(stil);
  });

  // Uygulama YouTube çerçevesiyle doğrudan konuştuğunu sanır; adres ve iletiler ara sayfaya (youtube-relay.js) çevrilir.
  const ARA = '/*YOUTUBE*/', YT = 'https://www.youtube.com', ONEK = YT + '/embed/';
  const asilSrc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
  const asilPencere = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  const kapilar = new WeakMap(); // iframe -> uygulamanın "contentWindow" olarak gördüğü nesne
  let sayi = 0;
  const kapi = (el) => {
    if (!kapilar.has(el)) {
      const k = new MessageChannel().port1; // MessageEvent.source yalnız pencere ya da port olabilir
      k.postMessage = (veri) => asilPencere.get.call(el).postMessage(veri, new URL(ARA).origin);
      kapilar.set(el, k);
    }
    return kapilar.get(el);
  };
  Object.defineProperty(HTMLIFrameElement.prototype, 'src', { ...asilSrc, set(v) {
    const yt = String(v).startsWith(ONEK);
    if (yt) kapi(this); else kapilar.delete(this);
    // Soru işaretinden sonrası her seferinde değişir: yalnız # değişseydi sayfa yeniden yüklenmezdi.
    asilSrc.set.call(this, yt ? ARA + '?' + (++sayi) + '#' + encodeURIComponent(String(v).slice(ONEK.length)) : v);
  } });
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { ...asilPencere, get() { return kapilar.get(this) || asilPencere.get.call(this); } });
  addEventListener('message', (e) => {
    if (e.origin !== new URL(ARA).origin || !e.data || !e.data.dcYt) return;
    e.stopImmediatePropagation();
    const el = [...document.querySelectorAll('iframe')].find((x) => asilPencere.get.call(x) === e.source);
    if (!el || !kapilar.has(el)) return;
    if (e.data.dcYt === 'load') el.dispatchEvent(new Event('load'));
    else window.dispatchEvent(new MessageEvent('message', { data: e.data.data, origin: YT, source: kapi(el) }));
  }, true);
})();
