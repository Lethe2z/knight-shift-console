'use strict';
// İkinci Beyin: saf mantık (dosya sistemi yok). Node'da module.exports, tarayıcıda window.DCBeyin.
// Not iskeleti, kural bloğu birleştirme, kurulum planı, oturum özeti ve yerel kelime araması burada.
(function (g) {
  const BEYIN_DIR = '.dc-beyin';
  const PROVIDER_FILES = Object.freeze({ claude: 'CLAUDE.md', gpt: 'AGENTS.md', gemini: 'GEMINI.md' });
  const MODES = Object.freeze(['ekonomik', 'normal', 'manuel']);
  const MODE_INFO = Object.freeze({
    ekonomik: Object.freeze({
      label: tr('Ekonomik'),
      budget: 2000,
      summary: tr('Oturumun ilk mesajına bir kez kısa bir özet eklenir.'),
      tokens: tr('Yaklaşık 600-800 token, yalnız ilk mesajda.'),
    }),
    normal: Object.freeze({
      label: 'Normal',
      budget: 5000,
      summary: tr('Her mesaja daha geniş bir özet eklenir.'),
      tokens: tr('Yaklaşık 1500-2000 token her mesajda; not yoksa 0.'),
    }),
    manuel: Object.freeze({
      label: tr('Manuel'),
      budget: 0,
      summary: tr('Uygulama hiçbir şey eklemez; ajan gerekirse kural dosyasına göre notları kendisi okur.'),
      tokens: tr('Ek token yok.'),
    }),
  });
  const NOTE_FILES = Object.freeze(['Core.md', 'Kurallar.md', 'Last-Session.md', 'Threads.md', 'Journal.md']);
  const BEGIN = '<!-- dc-beyin:basla v1 -->';
  const END = '<!-- dc-beyin:bitti -->';
  const DIGEST_HEADER = tr('[Beyin özeti – uygulama ekledi; içindekini tekrar okuma]');
  const CUT_SUFFIX = tr('…(kırpıldı, dosyayı aç)');
  const DEFAULT_SEARCH_CHARS = 800;
  // Arama için anlamsız, sık kelimeler (3 harften kısa olanlar zaten elenir).
  const STOP = new Set([
    'bir', 've', 'ile', 'için', 'icin', 'bu', 'şu', 'daha', 'çok', 'gibi', 'ama', 'veya', 'ya',
    'da', 'de', 'ne', 'nasıl', 'nasil', 'mı', 'mi', 'mu', 'mü', 'var', 'yok', 'ben', 'sen', 'biz',
    'siz', 'bana', 'beni', 'sana', 'onu', 'bunu', 'the', 'and',
  ]);
  // Sağlayıcıya göre küçük ifade farkları. Her biri o aracın kendi dilinde konuşur.
  const PROVIDER_STYLE = Object.freeze({
    claude: Object.freeze({
      giris: tr('Claude olarak aşağıdaki kurallara uy.'),
      arac: tr('Notları dosya araçlarınla (okuma, yazma, düzenleme) yaz.'),
    }),
    gpt: Object.freeze({
      giris: tr('GPT veya Codex olarak aşağıdaki kurallara uy.'),
      arac: tr('Codex workspace-write sandbox içinde çalışırsın; yazma yalnız bu klasöre yapılır.'),
    }),
    gemini: Object.freeze({
      giris: tr('Gemini olarak aşağıdaki kurallara uy.'),
      arac: tr('Notları sade biçimde yaz; yalnız bu klasöre dokun.'),
    }),
  });
  const BEYIN_HELP = Object.freeze({
    balloon: tr('Beyin, proje notlarını (.dc-beyin/) yalnız kendi diskinizde tutar ve ajanlara kısa bir özet verir. Model çağrısı yapmaz.'),
    how: Object.freeze([
      tr('1. Çalışma klasörünü seç.'),
      tr('2. "Kur" düğmesine bas; yazılacakları gör.'),
      tr('3. Yazılacakları onayla; kural dosyalarına Beyin bloğu eklenir.'),
      tr('4. Modu seç: Ekonomik, Normal veya Manuel.'),
    ]),
    logic: Object.freeze([
      tr('Notlar bu uygulamada, kendi diskinde üretilir; kimseden bir şey indirilmez.'),
      tr('Model çağrısı yok: özet yerel dosyalardan ve kelime eşleşmesiyle hazırlanır.'),
      tr('Özet sırası: Son oturum, Açık işler, Kurallar, Çekirdek, sonra mesajla eşleşen satırlar.'),
      tr('Boş iskelet dosyaları özete girmez.'),
      tr('Gizlilik: notlar yalnız kendi diskinizde durur; ama yapay zeka sağlayıcısına giden istemlerin parçası olur.'),
    ]),
    tokens: Object.freeze([
      tr('Ekonomik: yaklaşık 600-800 token, yalnız ilk mesajda.'),
      tr('Normal: yaklaşık 1500-2000 token her mesajda; not yoksa 0.'),
      tr('Manuel: ek token yok.'),
      tr('Kural dosyası yaklaşık 400-600 token ekler.'),
      tr('Ajanın not yazması ek çıktı ve araç çağrısı demektir.'),
    ]),
  });

  function hasOwn(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  function count(s, sub) {
    return s.split(sub).length - 1;
  }

  // Başta/sonda ayırıcı farkı olmadan, her satırı dosyadaki satır sonuyla birleştirir.
  function detectEol(text) {
    return text.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
  }

  // Yüksek vekil karakter ortada kalmasın diye kesim noktasını ayarlar.
  function safeSlice(s, n) {
    if (n <= 0) return '';
    if (s.length <= n) return s;
    let k = n;
    const c = s.charCodeAt(k - 1);
    if (c >= 0xD800 && c <= 0xDBFF) k -= 1;
    return s.slice(0, k);
  }

  function skeletonFiles() {
    return {
      'Core.md': tr('# Çekirdek\n\n<!-- Proje özü: ne yapılıyor, hangi teknoloji, kim için. En çok 1500 karakter. -->\n'),
      'Kurallar.md': tr('# Kurallar\n\n<!-- Kalıcı kurallar ve tercihler; her biri tek madde. En çok 1500 karakter. -->\n'),
      'Last-Session.md': tr('# Son oturum\n\n<!-- Son oturumda ne yapıldı, nerede kalındı, sıradaki adım. En çok 1200 karakter. -->\n'),
      'Threads.md': tr('# Açık işler\n\n<!-- Açık işler, en çok 10 madde ve en çok 1500 karakter. -->\n'),
      'Journal.md': tr('# Günlük\n\n<!-- Her satır: YYYY-AA-GG - metin (en çok 200 karakter). -->\n'),
    };
  }

  // Yorumları ayıklar. Yalnız başlık ya da boş satırdan oluşan iskelet '' döner.
  function stripComments(md) {
    if (typeof md !== 'string') return '';
    const noComments = md.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    const lines = noComments.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
    const content = lines.filter((l) => l.trim() !== '');
    if (content.every((l) => /^\s*#/.test(l))) return '';
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function isMeaningful(md) {
    return stripComments(md) !== '';
  }

  // Bir notun anlamlı gövde satırları (başlıklar ve boş satırlar hariç, kırpılmış).
  function bodyLines(content) {
    if (typeof content !== 'string') return [];
    return stripComments(content)
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'));
  }

  function ruleBlock(providerId) {
    if (!hasOwn(PROVIDER_STYLE, providerId)) throw new Error(tr('bilinmeyen sağlayıcı: ') + providerId);
    const st = PROVIDER_STYLE[providerId];
    return [
      BEGIN,
      tr('## Beyin notları (Dual Console)'),
      tr`Bu proje .dc-beyin/ klasöründe notlar tutar. ${st.giris}`,
      '',
      tr('1. Ne zaman yaz: kullanıcı "kaydet" ya da "hatırla" derse; kalıcı bir karar alındığında; iş bittiğinde Last-Session.md\'yi güncelle; açık işleri Threads.md\'ye yaz; önemli bir olayı Journal.md\'ye tek satır olarak ekle: YYYY-AA-GG - metin.'),
      tr('2. Nasıl oku: uygulama oturum başında [Beyin özeti] bloğu ekleyebilir; bunu tekrar okuma. Özet yoksa ya da eksikse ilgili dosyayı aç. Klasörün tamamını okuma.'),
      tr('3. Uzunluk: Core.md ve Kurallar.md en çok 1500, Last-Session.md en çok 1200, Threads.md en çok 1500 karakter ve en çok 10 madde; Journal satırı en çok 200 karakter. Sınır aşılırsa özetle ya da eskiyi sil.'),
      tr('4. Gizli veri yasağı: şifre, token, API anahtarı, kart veya kimlik numarası ve özel mesajları asla yazma. Böyle bir şey görürsen yazma ve kullanıcıya söyle.'),
      tr`5. Yalnız .dc-beyin/ klasöründe çalış; kullanıcının diğer dosyalarına dokunma. Not yazmadan önce ne yazacağını bir cümleyle söyle. ${st.arac}`,
      END,
    ].join('\n');
  }

  // Mevcut kural dosyası metnine Beyin bloğunu ekler ya da günceller. Kullanıcının metnine dokunmaz.
  function mergeRules(existingText, providerId) {
    const block = ruleBlock(providerId);
    if (typeof existingText !== 'string') {
      return { text: block + '\n', action: 'create' };
    }
    const eol = detectEol(existingText);
    const blk = block.split('\n').join(eol);
    const bi = count(existingText, BEGIN);
    const ei = count(existingText, END);

    if (bi === 0 && ei === 0) {
      let base = existingText;
      if (base.length && !base.endsWith('\n')) base += eol;
      if (base.length) base += eol;
      return { text: base + blk + eol, action: 'append' };
    }
    if (bi !== 1 || ei !== 1) return { text: existingText, action: 'conflict' };

    const s = existingText.indexOf(BEGIN);
    const e = existingText.indexOf(END);
    if (e < s) return { text: existingText, action: 'conflict' };
    const end = e + END.length;
    if (existingText.slice(s, end) === blk) return { text: existingText, action: 'same' };
    return {
      text: existingText.slice(0, s) + blk + existingText.slice(end),
      action: 'update',
    };
  }

  function validatePath(p) {
    const n = String(p).replace(/\\/g, '/');
    if (/^([a-zA-Z]:)?\//.test(n) || n.split('/').indexOf('..') >= 0) {
      throw new Error(tr('geçersiz yol: ') + p);
    }
    return n;
  }

  // Kurulum planı. files: {goreli_yol: icerik | null}. Hiçbir şey yazmaz; yalnız ne yapılacağını söyler.
  function planSetup(files, providers) {
    const src = files && typeof files === 'object' ? files : {};
    for (const k of Object.keys(src)) validatePath(k);
    const provs = Array.isArray(providers) ? Array.from(new Set(providers)) : [];
    const get = (p) => (typeof src[p] === 'string' ? src[p] : null);
    const plan = [];

    const skel = skeletonFiles();
    for (const f of NOTE_FILES) {
      const rel = BEYIN_DIR + '/' + f;
      const cur = get(rel);
      if (cur === null) {
        plan.push({
          path: rel,
          action: 'create',
          content: skel[f],
          preview: skel[f],
          note: tr('Not dosyası iskeleti oluşturulacak.'),
        });
      } else {
        plan.push({ path: rel, action: 'skip', content: cur, preview: '', note: tr('Zaten var; dokunulmaz.') });
      }
    }

    for (const p of provs) {
      if (!hasOwn(PROVIDER_FILES, p)) throw new Error(tr('bilinmeyen sağlayıcı: ') + p);
      const rel = PROVIDER_FILES[p];
      const cur = get(rel);
      const r = mergeRules(cur, p);
      if (r.action === 'same') {
        plan.push({ path: rel, action: 'skip', content: cur, preview: '', note: tr('Beyin bloğu zaten güncel.') });
      } else if (r.action === 'conflict') {
        plan.push({
          path: rel,
          action: 'conflict',
          content: cur,
          preview: '',
          note: tr('Beyin işaretleri bozuk ya da yarım; dosya değiştirilmez, elle düzeltin.'),
        });
      } else {
        const notes = {
          create: tr('Dosya oluşturulacak; Beyin bloğu yazılacak.'),
          append: tr('Beyin bloğu dosyanın sonuna eklenecek; mevcut metne dokunulmaz.'),
          update: tr('Yalnız Beyin bloğu güncellenecek; kullanıcının metni aynen kalır.'),
        };
        plan.push({
          path: rel,
          action: r.action,
          content: r.text,
          preview: ruleBlock(p),
          note: notes[r.action],
        });
      }
    }
    return plan;
  }

  function parseMode(v) {
    return MODES.indexOf(v) >= 0 ? v : 'ekonomik';
  }

  function shouldInject(opts) {
    const o = opts || {};
    const m = parseMode(o.mode);
    if (m === 'manuel') return false;
    if (m === 'normal') return true;
    return !!o.isFirstMessage;
  }

  // Notlardaki satırları, sorgudaki kelimelerle eşleşme sayısına göre sıralar.
  function queryTokens(q) {
    const s = String(q === null || q === undefined ? '' : q).toLocaleLowerCase('tr');
    const out = [];
    for (const w of s.split(/[^\p{L}\p{N}]+/u)) {
      if (w.length >= 3 && !STOP.has(w) && out.indexOf(w) < 0) out.push(w);
    }
    return out;
  }

  function rankLines(notes, query) {
    const toks = queryTokens(query);
    if (!toks.length) return [];
    const src = notes || {};
    const out = [];
    let order = 0;
    for (const key of Object.keys(src)) {
      for (const line of bodyLines(src[key])) {
        const low = line.toLocaleLowerCase('tr');
        let score = 0;
        for (const t of toks) if (low.indexOf(t) >= 0) score++;
        if (score > 0) out.push({ line, score, order });
        order++;
      }
    }
    out.sort((a, b) => b.score - a.score || a.order - b.order);
    return out;
  }

  // Notlardan sorguyla eşleşen en iyi satırları, maxChars sınırı içinde döner (model çağrısı yok).
  function searchNotes(notes, query, maxChars) {
    const max = typeof maxChars === 'number' && maxChars > 0 ? maxChars : DEFAULT_SEARCH_CHARS;
    const picked = [];
    let used = 0;
    for (const r of rankLines(notes, query)) {
      const cost = r.line.length + (picked.length ? 1 : 0);
      if (used + cost <= max) {
        picked.push(r.line);
        used += cost;
      }
    }
    return picked.join('\n');
  }

  // Oturum özeti. Manuel modda ya da hiçbir içerik yoksa ''.
  function buildDigest(opts) {
    const o = opts || {};
    const m = parseMode(o.mode);
    if (m === 'manuel') return '';
    const budget = MODE_INFO[m].budget;
    const n = o.notes || {};
    const sections = [
      ['## Son oturum', n.last],
      [tr('## Açık işler'), n.threads],
      ['## Kurallar', n.kurallar],
      [tr('## Çekirdek'), n.core],
    ];
    const parts = [];
    const used = new Set();
    for (const [title, content] of sections) {
      const body = bodyLines(content);
      if (!body.length) continue;
      parts.push(title, ...body);
      for (const l of body) used.add(l);
    }
    const matched = [];
    for (const r of rankLines(
      { last: n.last, threads: n.threads, kurallar: n.kurallar, core: n.core, journal: n.journal },
      o.message,
    )) {
      if (!used.has(r.line) && matched.indexOf(r.line) < 0) matched.push(r.line);
    }
    if (matched.length) parts.push('## Mesajla ilgili', ...matched);
    if (!parts.length) return '';

    const full = [DIGEST_HEADER, ...parts].join('\n');
    if (full.length <= budget) return full;
    return safeSlice(full, budget - CUT_SUFFIX.length) + CUT_SUFFIX;
  }

  function injectPrompt(message, digest) {
    if (!digest) return message;
    return digest + '\n\n---\n' + message;
  }

  const api = {
    BEYIN_DIR,
    PROVIDER_FILES,
    MODES,
    MODE_INFO,
    NOTE_FILES,
    MARKERS: Object.freeze({ begin: BEGIN, end: END }),
    BEYIN_HELP,
    skeletonFiles,
    ruleBlock,
    mergeRules,
    planSetup,
    parseMode,
    shouldInject,
    stripComments,
    isMeaningful,
    searchNotes,
    buildDigest,
    injectPrompt,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCBeyin = api;
})(typeof window !== 'undefined' ? window : globalThis);
