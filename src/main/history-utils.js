'use strict';
const { tr } = require('../shared/i18n');
// Oturum geçmişi: saf kayıt işlemleri (oluşturma, ayrıştırma, özet, süzme, budama). main.js ve history-store.js (node) kullanır;
// testler node'da çalışır. Hiçbir fonksiyon girdiyi değiştirmez; geçersiz girdide null / [] / boş sonuç döner.
(function (g) {
  const MAX_REPLY = 200 * 1024; // karakter (kırpılmış yanıt dahil bu sınırın içinde kalır)
  const MAX_MESSAGE = 200000; // karakter
  const MAX_TOTAL_BYTES = 50 * 1024 * 1024; // tüm history-*.jsonl dosyaları toplamı
  const ID_RE = /^\d{6}-[a-f0-9]{8}$/;
  // Sağlayıcı kataloğu: node'da require, tarayıcıda window.DCProviders.
  const PV = typeof require === 'function' ? require('../shared/providers') : g.DCProviders;
  // Yeni kayıtlar panel = yuva ('left'|'right'); eski kayıtlarda panel = sağlayıcı ('claude'|'gemini') olabilir.
  const LEGACY_PANELS = ['claude', 'gemini'];
  const PANELS = [...PV.SLOTS, ...LEGACY_PANELS];
  const TRUNC_NOTE = tr('\n…(kırpıldı)');
  const MAX_TOOLS = 50;
  const MAX_TOOL_NAME = 60;
  const MAX_TOOL_INPUT = 160;
  const MAX_MODEL = 100;
  const MAX_EFFORT = 20;
  const MAX_CWD = 1000;
  const PREVIEW_PART = 120;

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  // Metni en çok max karaktere kırpar; yarım kalan yüzey çiftini (surrogate) atar.
  function clip(s, max) {
    if (s.length <= max) return s;
    let out = s.slice(0, max);
    if (/[\uD800-\uDBFF]$/.test(out)) out = out.slice(0, -1);
    return out;
  }

  // Metin ise ve en çok max karakterse olduğu gibi; değilse ya da uzunsa ''.
  const strOrEmpty = (v, max) => (typeof v === 'string' && v.length <= max ? v : '');

  // Yanıt: en çok MAX_REPLY; kırpıldıysa sonuna not eklenir (toplam yine MAX_REPLY'i aşmaz).
  function cleanReply(v) {
    if (typeof v !== 'string') return '';
    if (v.length <= MAX_REPLY) return v;
    return clip(v, MAX_REPLY - TRUNC_NOTE.length) + TRUNC_NOTE;
  }

  function cleanTools(v) {
    if (!Array.isArray(v)) return [];
    const out = [];
    for (const t of v) {
      if (out.length >= MAX_TOOLS) break;
      if (!isObj(t) || typeof t.name !== 'string' || !t.name) continue;
      out.push({
        name: clip(t.name, MAX_TOOL_NAME),
        input: typeof t.input === 'string' ? clip(t.input, MAX_TOOL_INPUT) : '',
      });
    }
    return out;
  }

  // Kaydın sağlayıcısı: provider geçerliyse o. provider yoksa ve panel eski bir sağlayıcı adıysa (claude/gemini) o.
  // Diğer durumlarda null (kayıt geçersiz).
  function providerOf(raw) {
    if (PV.isProvider(raw.provider)) return raw.provider;
    if (!raw.provider && LEGACY_PANELS.includes(raw.panel)) return raw.panel;
    return null;
  }

  // Kayıt alanları (kimlik ve zaman hariç). Hem makeRecord hem normalizeRecord bunu kullanır.
  function cleanFields(raw, provider) {
    return {
      panel: raw.panel,
      provider,
      model: strOrEmpty(raw.model, MAX_MODEL),
      effort: strOrEmpty(raw.effort, MAX_EFFORT),
      cwd: typeof raw.cwd === 'string' ? clip(raw.cwd, MAX_CWD) : '',
      message: typeof raw.message === 'string' ? clip(raw.message, MAX_MESSAGE) : '',
      reply: cleanReply(raw.reply),
      tools: cleanTools(raw.tools),
      code: typeof raw.code === 'number' && Number.isFinite(raw.code) ? raw.code : null,
      stopped: raw.stopped === true,
      error: raw.error === true,
    };
  }

  // Tur bilgisinden kayıt üretir. now: Date; rand8: 8 haneli küçük harf hex (kimlik eki).
  function makeRecord(raw, now, rand8) {
    if (!isObj(raw) || !PANELS.includes(raw.panel)) return null;
    const provider = providerOf(raw);
    if (!provider) return null;
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) return null;
    if (typeof rand8 !== 'string' || !/^[a-f0-9]{8}$/.test(rand8)) return null;
    const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    return { id: `${ym}-${rand8}`, ts: now.toISOString(), ...cleanFields(raw, provider) };
  }

  // Diskten gelen tek bir kaydı temizler; kimlik, zaman, panel ya da sağlayıcı geçersizse null.
  function normalizeRecord(raw) {
    if (!isObj(raw)) return null;
    if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) return null;
    if (typeof raw.ts !== 'string' || Number.isNaN(Date.parse(raw.ts))) return null;
    if (!PANELS.includes(raw.panel)) return null;
    const provider = providerOf(raw);
    if (!provider) return null;
    return { id: raw.id, ts: raw.ts, ...cleanFields(raw, provider) };
  }

  // JSONL metni: her satır bir kayıt; bozuk ya da geçersiz satırlar atlanır.
  function parseLines(text) {
    if (typeof text !== 'string') return [];
    const out = [];
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      let obj;
      try {
        obj = JSON.parse(t);
      } catch (e) {
        continue;
      }
      const rec = normalizeRecord(obj);
      if (rec) out.push(rec);
    }
    return out;
  }

  // Bir metnin ilk dolu satırı, en çok PREVIEW_PART karakter.
  function firstLine(s) {
    const line = String(s == null ? '' : s).split(/\r?\n/).map((x) => x.trim()).find((x) => x) || '';
    return clip(line, PREVIEW_PART);
  }

  // Liste satırı için özet: tek satır önizleme (mesajın ilk satırı → yanıtın ilk dolu satırı).
  function summary(rec) {
    if (!isObj(rec)) return null;
    const m = firstLine(rec.message);
    const r = firstLine(rec.reply);
    return {
      id: rec.id,
      ts: rec.ts,
      panel: rec.panel,
      provider: rec.provider || '',
      model: rec.model || '',
      cwd: rec.cwd || '',
      preview: r ? `${m} → ${r}` : m,
    };
  }

  const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  // 'YYYY-MM-DD' yerel gün başlangıcı (ms); geçersizse null.
  function dayStart(str) {
    const m = DATE_RE.exec(String(str || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  }

  // Arama: q (boşsa hepsi; büyük/küçük harf duyarsız, Türkçe ve düz küçük harf ikisinden biri eşleşsin),
  // provider ('' ya da eşit: claude/gemini/gpt; eski çağrılarda panel alanı da kabul edilir), from/to ('YYYY-MM-DD', yerel gün; to günün sonu dahil).
  function matches(rec, opts) {
    if (!isObj(rec)) return false;
    const o = isObj(opts) ? opts : {};
    const q = typeof o.q === 'string' ? o.q.trim() : '';
    if (q) {
      const qTr = q.toLocaleLowerCase('tr');
      const qPlain = q.toLowerCase();
      const hit = [rec.message, rec.reply, rec.cwd, rec.model].some((f) => {
        const s = String(f || '');
        return s.toLocaleLowerCase('tr').includes(qTr) || s.toLowerCase().includes(qPlain);
      });
      if (!hit) return false;
    }
    const want = typeof o.provider === 'string' ? o.provider : typeof o.panel === 'string' ? o.panel : '';
    if (want && want !== (rec.provider || providerOf(rec))) return false;
    const t = Date.parse(rec.ts);
    if (Number.isNaN(t)) return false;
    const from = dayStart(o.from);
    if (from !== null && t < from) return false;
    const toStart = dayStart(o.to);
    if (toStart !== null) {
      const d = DATE_RE.exec(o.to);
      const toEnd = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]) + 1).getTime();
      if (t >= toEnd) return false;
    }
    return true;
  }

  // files: [{name, size}] eski→yeni sıralı. Toplam maxBytes'ı aşıyorsa en eski dosyalardan başlayarak
  // silinecek adları döner. En yeni dosya asla silinmez (onu satır bazında budama history-store yapar).
  function pruneFiles(files, maxBytes) {
    if (!Array.isArray(files)) return [];
    const list = files.filter((f) => isObj(f) && typeof f.name === 'string' && Number.isFinite(f.size));
    const limit = Number.isFinite(maxBytes) ? maxBytes : MAX_TOTAL_BYTES;
    let total = list.reduce((sum, f) => sum + f.size, 0);
    const out = [];
    for (let i = 0; i < list.length - 1 && total > limit; i++) {
      out.push(list[i].name);
      total -= list[i].size;
    }
    return out;
  }

  const api = {
    MAX_REPLY,
    MAX_MESSAGE,
    MAX_TOTAL_BYTES,
    ID_RE,
    PANELS,
    LEGACY_PANELS,
    providerOf,
    makeRecord,
    normalizeRecord,
    parseLines,
    summary,
    matches,
    pruneFiles,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCHistory = api;
})(typeof window !== 'undefined' ? window : globalThis);
