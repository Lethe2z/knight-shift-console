'use strict';
// İstem şablonları: saf doğrulama ve liste işlemleri. main.js (node) kullanır; renderer da tarayıcıda yükler; testler node'da çalışır.
// Hiçbir işlem girdi nesnesini değiştirmez; her biri yeni bir store ({templates:[...]}) ya da {error} döndürür.
(function (g) {
  const MAX_TEMPLATES = 100;
  const MAX_NAME = 60;
  const MAX_TEXT = 20000;
  const ID_RE = /^[A-Za-z0-9-]{4,64}$/;
  const TARGETS = ['panel', 'both'];

  // Varsayılan şablonlar. Metinler kullanıcının altına kendi kodunu/metnini yapıştırması için tasarlandı.
  const DEFAULTS = [
    {
      id: 'varsayilan-1',
      name: tr('Kodu incele'),
      text: tr('Aşağıdaki kodu incele. Hataları, güvenlik açıklarını ve okunabilirlik sorunlarını madde madde belirt; her biri için düzeltme öner.\n\n'),
      target: 'panel',
    },
    {
      id: 'varsayilan-2',
      name: tr('Hata ayıkla'),
      text: tr('Aşağıdaki hatayı ayıkla. Olası nedenleri en olası olandan başlayarak sırala ve düzeltmeyi kodla birlikte göster: '),
      target: 'panel',
    },
    {
      id: 'varsayilan-3',
      name: tr('Özetle'),
      text: tr('Aşağıdaki metni Türkçe olarak, en önemli noktaları koruyarak üç cümleyle özetle: '),
      target: 'panel',
    },
    {
      id: 'varsayilan-4',
      name: tr('Test yaz'),
      text: tr('Aşağıdaki kod için birim testleri yaz. Mutlu yolu, sınır durumlarını ve hata senaryolarını kapsasın: '),
      target: 'panel',
    },
    {
      id: 'varsayilan-5',
      name: tr('Sadeleştir'),
      text: tr('Aşağıdaki kodu davranışını değiştirmeden sadeleştir. Gereksiz karmaşıklığı kaldır ve yaptığın değişiklikleri kısaca açıkla: '),
      target: 'panel',
    },
    {
      id: 'varsayilan-6',
      name: tr('Açıkla'),
      text: tr('Aşağıdakini yeni başlayan biri anlayacak şekilde açıkla. Önce kısa bir özet ver, sonra ayrıntıya gir: '),
      target: 'panel',
    },
  ];

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const isId = (v) => typeof v === 'string' && ID_RE.test(v);

  // Ad: metin, kırpılmış; boşsa null. Uzunluk karakter (kod noktası) olarak sınırlanır.
  function cleanName(raw) {
    if (typeof raw !== 'string') return null;
    const t = raw.trim();
    if (!t) return null;
    return Array.from(t).slice(0, MAX_NAME).join('');
  }

  // Metin: kırpılmış; boşsa null; en çok 20000 karakter.
  function cleanText(raw) {
    if (typeof raw !== 'string') return null;
    const t = raw.trim();
    if (!t) return null;
    return Array.from(t).slice(0, MAX_TEXT).join('');
  }

  // Temiz şablon ({id?, name, text, target}) ya da null. id yalnızca geçerliyse korunur; yoksa main üretir.
  function sanitizeTemplate(raw) {
    if (!isObj(raw)) return null;
    const name = cleanName(raw.name);
    const text = cleanText(raw.text);
    if (!name || !text) return null;
    const target = TARGETS.includes(raw.target) ? raw.target : 'panel';
    const out = { name, text, target };
    return isId(raw.id) ? { id: raw.id, ...out } : out;
  }

  // Diskten gelen store'u temizler: geçersiz/yinelenen kimlikli ya da bozuk öğeler atılır; en çok 100.
  function sanitizeStore(raw) {
    const list = isObj(raw) && Array.isArray(raw.templates) ? raw.templates : [];
    const templates = [];
    const ids = new Set();
    for (const item of list) {
      if (templates.length >= MAX_TEMPLATES) break;
      if (!isObj(item) || !isId(item.id) || ids.has(item.id)) continue;
      const t = sanitizeTemplate(item);
      if (!t) continue;
      ids.add(item.id);
      templates.push({ id: item.id, name: t.name, text: t.text, target: t.target });
    }
    return { templates };
  }

  function defaultStore() {
    return { templates: DEFAULTS.map((t) => ({ ...t })) };
  }

  // tpl.id varsa ve mevcutsa güncellenir (konumu korunur); yoksa newId ile sona eklenir (en çok 100).
  function upsertTemplate(store, tpl, newId) {
    const list = sanitizeStore(store).templates;
    const clean = sanitizeTemplate(tpl);
    if (!clean) return { error: tr('Şablon geçersiz: ad ve metin boş olamaz.') };
    const existing = isObj(tpl) && isId(tpl.id) ? list.findIndex((t) => t.id === tpl.id) : -1;
    if (existing >= 0) {
      return {
        templates: list.map((t, i) => (i === existing ? { id: t.id, name: clean.name, text: clean.text, target: clean.target } : t)),
      };
    }
    if (list.length >= MAX_TEMPLATES) return { error: tr`Şablon sınırına ulaşıldı (en fazla ${MAX_TEMPLATES}).` };
    if (!isId(newId)) return { error: tr('Geçersiz şablon kimliği.') };
    if (list.some((t) => t.id === newId)) return { error: tr('Bu şablon kimliği zaten var.') };
    return { templates: [...list, { id: newId, name: clean.name, text: clean.text, target: clean.target }] };
  }

  function deleteTemplate(store, id) {
    const list = sanitizeStore(store).templates;
    if (!list.some((t) => t.id === id)) return { error: tr('Şablon bulunamadı.') };
    return { templates: list.filter((t) => t.id !== id) };
  }

  // Süzme: sorgu kırpılır, Türkçe küçük harfe çevrilir. Boşsa hepsi. Ad eşleşmeleri önce; her grup kendi sırasını korur.
  function filterTemplates(list, query) {
    const arr = Array.isArray(list) ? list : [];
    const q = (typeof query === 'string' ? query : '').trim().toLocaleLowerCase('tr');
    if (!q) return arr.slice();
    const byName = [];
    const byText = [];
    for (const t of arr) {
      if (!isObj(t)) continue;
      const name = String(t.name || '').toLocaleLowerCase('tr');
      const text = String(t.text || '').toLocaleLowerCase('tr');
      if (name.includes(q)) byName.push(t);
      else if (text.includes(q)) byText.push(t);
    }
    return [...byName, ...byText];
  }

  const api = {
    MAX_TEMPLATES,
    MAX_NAME,
    MAX_TEXT,
    DEFAULTS,
    sanitizeTemplate,
    sanitizeStore,
    defaultStore,
    upsertTemplate,
    deleteTemplate,
    filterTemplates,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCTemplate = api;
})(typeof window !== 'undefined' ? window : globalThis);
