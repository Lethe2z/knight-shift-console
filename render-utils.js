'use strict';
// Mini markdown ve blok ayrıştırma. Saf fonksiyonlar: tarayıcıda (renderer.js) ve node testlerinde çalışır.
//
// Blok modeli: metin satırlarla okunur. Boş satır bir paragrafı kapatır; kapanan ``` çiti bir kod bloğunu
// kapatır. Kapanmış bloklar bir daha değişmez; akış sırasında yalnızca açık "kuyruk" (son blok) yeniden çizilir.
// Böylece akış çıktısı ile tek seferde yapılan md() çıktısı aynı HTML'i verir.
(function (g) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const PH_OPEN = '\uE000';
  const PH_CLOSE = '\uE001';
  const FENCE_OPEN = /^\s*```/;
  const FENCE_CLOSE = /^\s*```\s*$/;

  // Satır içi biçimlendirme. Önce kaçışlanır (XSS), kod aralıkları yer tutucuya alınır ki
  // içindeki ** ya da # ayrıca biçimlenmesin; böylece etiketler hep dengeli kalır.
  function inlineHtml(s) {
    let t = esc(String(s).replace(/[\uE000\uE001]/g, ''));
    const codes = [];
    t = t.replace(/`([^`\n]+)`/g, (_m, c) => {
      codes.push(`<code>${c}</code>`);
      return PH_OPEN + (codes.length - 1) + PH_CLOSE;
    });
    t = t.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    // Başlık satırları kendi bloğu olur; yanındaki satır sonu <br> üretmez (fazladan boş satır olmaz).
    let out = '';
    let prev = 'start';
    for (const line of t.split('\n')) {
      const h = /^#{1,3}[ \t]+(.+)$/.exec(line);
      if (h) {
        out += `<div class="h">${h[1]}</div>`;
        prev = 'h';
      } else {
        if (prev === 'text') out += '<br>';
        out += line;
        prev = 'text';
      }
    }
    return out.replace(/\uE000(\d+)\uE001/g, (_m, i) => codes[Number(i)]);
  }

  function createScanner() {
    return { pos: 0, inFence: false, cur: [], closed: [] };
  }

  function flushPara(sc) {
    if (sc.cur.length) {
      sc.closed.push({ code: false, text: sc.cur.join('\n') });
      sc.cur = [];
    }
  }

  // Tek satırı işler. Yalnızca bir bloğu kapatan olaylar sc.closed'a ekler.
  function processLine(sc, rawLine) {
    const line = rawLine.replace(/\r$/, '');
    if (sc.inFence) {
      if (FENCE_CLOSE.test(line)) {
        sc.closed.push({ code: true, text: sc.cur.join('\n') });
        sc.cur = [];
        sc.inFence = false;
      } else {
        sc.cur.push(line);
      }
    } else if (FENCE_OPEN.test(line)) {
      flushPara(sc);
      sc.inFence = true;
    } else if (line.trim() === '') {
      flushPara(sc);
    } else {
      sc.cur.push(line);
    }
  }

  // Yalnızca yeni tamamlanmış satırları işler (artımlı; metin sadece sonuna eklenir varsayılır).
  function feed(sc, text) {
    let i = sc.pos;
    for (;;) {
      const nl = text.indexOf('\n', i);
      if (nl < 0) break;
      processLine(sc, text.slice(i, nl));
      i = nl + 1;
    }
    sc.pos = i;
    return sc;
  }

  // Açık kuyruk: henüz kapanmamış son blok(lar). Tamamlanmamış son satır da dahil edilir.
  // finalize() bu bloklarla aynı metni ürettiği için akış ile tek seferlik render eşleşir.
  function tailBlocks(sc, text) {
    const partial = text.slice(sc.pos).replace(/\r$/, '');
    if (sc.inFence) {
      const body = sc.cur.slice();
      if (partial && !FENCE_CLOSE.test(partial)) body.push(partial);
      return [{ code: true, text: body.join('\n') }];
    }
    if (FENCE_OPEN.test(partial)) {
      const out = [];
      if (sc.cur.length) out.push({ code: false, text: sc.cur.join('\n') });
      out.push({ code: true, text: '' });
      return out;
    }
    const lines = sc.cur.slice();
    if (partial.trim() !== '') lines.push(partial);
    return lines.length ? [{ code: false, text: lines.join('\n') }] : [];
  }

  // Akış bitince: kalan satırı işle, açık çiti de kod kutusu olarak kapat (yarım ``` kutu olarak kalır).
  function finalize(sc, text) {
    const partial = text.slice(sc.pos);
    if (partial !== '') processLine(sc, partial);
    sc.pos = text.length;
    if (sc.inFence) {
      sc.closed.push({ code: true, text: sc.cur.join('\n') });
      sc.cur = [];
      sc.inFence = false;
    } else {
      flushPara(sc);
    }
    return sc.closed;
  }

  function blockHtml(b) {
    return b.code
      ? `<pre class="code"><code>${esc(b.text)}</code></pre>`
      : `<div class="blk">${inlineHtml(b.text)}</div>`;
  }

  function tailKey(blocks) {
    return blocks.map((b) => (b.code ? 'c' : 'p') + b.text).join('\u0001');
  }

  // Tüm metni tek seferde HTML'e çevirir.
  function md(src) {
    const s = src === null || src === undefined ? '' : String(src);
    const sc = feed(createScanner(), s);
    return finalize(sc, s).map(blockHtml).join('');
  }

  const api = { esc, inlineHtml, blockHtml, createScanner, feed, tailBlocks, tailKey, finalize, md };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCRender = api;
})(typeof window !== 'undefined' ? window : globalThis);
