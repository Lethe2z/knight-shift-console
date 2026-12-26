'use strict';
// YouTube, dosyadan açılan sayfadaki oynatıcıyı reddeder (Hata 153: Referer yok) ve WebKit çerçeve isteğine başlık eklemeye izin vermez.
// Bu yüzden oynatıcı, yalnız bu bilgisayardan erişilen küçük bir ara sayfanın içinde açılır; ara sayfa iletileri iki yöne aktarır.
const http = require('node:http');
const crypto = require('node:crypto');

const SAYFA = `<!doctype html><meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body,iframe{margin:0;width:100%;height:100%;border:0;background:#000;display:block}</style>
<iframe id="f" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe><script>
const YT = 'https://www.youtube.com', f = document.getElementById('f'), adres = YT + '/embed/' + decodeURIComponent(location.hash.slice(1));
f.onload = () => parent.postMessage({ dcYt: 'load' }, '*');
f.src = adres;
addEventListener('message', (e) => {
  if (e.source === f.contentWindow && e.origin === YT) parent.postMessage({ dcYt: 'message', data: e.data }, '*');
  else if (e.source === parent) f.contentWindow.postMessage(e.data, YT);
});
</script>`;

// Dönen: ara sayfanın adresi. Yol rastgeledir, başka program tahmin edip kullanamaz.
function baslat() {
  const yol = '/' + crypto.randomBytes(16).toString('hex');
  const sunucu = http.createServer((istek, yanit) => {
    if (istek.url.split('?')[0] !== yol) { yanit.writeHead(404); yanit.end(); return; }
    yanit.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src https://www.youtube.com" });
    yanit.end(SAYFA);
  });
  return new Promise((ok, ret) => {
    sunucu.once('error', ret);
    sunucu.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${sunucu.address().port}${yol}`));
  });
}

module.exports = { baslat };
