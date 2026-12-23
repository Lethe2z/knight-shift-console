'use strict';
// Kayıtlı kurallar (hazır kural şablonları): SAF mantık. Node'da module.exports, tarayıcıda window.DCRulePresets.
// Dosya: userData\kural-sablonlari.json (uygulama geneli, yuvalar arasında paylaşılır). panel-data.json'a dokunmaz.
// Şema: { v:1, groups:[ad...], rules:[{id, name, group, text}] }. group '' = grupsuz. Girdi değişmez; yeni nesne döner.
(function (g) {
  const VERSION = 1;
  const LIMITS = Object.freeze({ name: 60, group: 40, text: 4000, rules: 200, groups: 30 });
  const ID_RE = /^r[0-9]{1,6}$/;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  function clean(s, max) {
    if (typeof s !== 'string') return '';
    return Array.from(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, max).join('');
  }
  // Kural metni satır sonlarını korur; yalnız kontrol karakterleri ve uzunluk temizlenir.
  function cleanText(s) {
    if (typeof s !== 'string') return '';
    return Array.from(s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')).slice(0, LIMITS.text).join('').trim();
  }
  const cleanGroup = (s) => clean(s, LIMITS.group);

  function empty() { return { v: VERSION, groups: [], rules: [] }; }

  function sanitize(raw) {
    const out = empty();
    if (!isObj(raw) || raw.v !== VERSION) return out;
    const seenG = new Set();
    const addG = (name) => {
      const n = cleanGroup(name);
      if (n && !seenG.has(n) && out.groups.length < LIMITS.groups) { seenG.add(n); out.groups.push(n); }
      return seenG.has(n) ? n : '';
    };
    for (const gname of Array.isArray(raw.groups) ? raw.groups : []) addG(gname);
    const seen = new Set();
    for (const r of Array.isArray(raw.rules) ? raw.rules : []) {
      if (out.rules.length >= LIMITS.rules) break;
      if (!isObj(r)) continue;
      const name = clean(r.name, LIMITS.name);
      const text = cleanText(r.text);
      if (!name || !text) continue;
      let id = typeof r.id === 'string' && ID_RE.test(r.id) && !seen.has(r.id) ? r.id : '';
      if (!id) { let n = out.rules.length + 1; while (seen.has('r' + n)) n++; id = 'r' + n; }
      seen.add(id);
      out.rules.push({ id, name, group: addG(r.group), text, auto: r.auto !== false, ask: r.ask === true });
    }
    return out;
  }

  const nextId = (s) => { const used = new Set(s.rules.map((r) => r.id)); let n = s.rules.length + 1; while (used.has('r' + n)) n++; return 'r' + n; };

  function addRule(state, o) {
    const s = sanitize(state);
    const name = clean(o && o.name, LIMITS.name);
    const text = cleanText(o && o.text);
    if (!name) return { state: s, error: tr('Kural adı boş olamaz.') };
    if (!text) return { state: s, error: tr('Kural metni boş olamaz.') };
    if (s.rules.length >= LIMITS.rules) return { state: s, error: tr('En çok ') + LIMITS.rules + tr(' kayıtlı kural olabilir.') };
    const group = cleanGroup(o && o.group);
    let groups = s.groups;
    if (group && !groups.includes(group)) {
      if (groups.length >= LIMITS.groups) return { state: s, error: tr('En çok ') + LIMITS.groups + tr(' grup olabilir.') };
      groups = groups.concat([group]);
    }
    const id = nextId(s);
    return { state: { v: VERSION, groups, rules: s.rules.concat([{ id, name, group, text, auto: !(o && o.auto === false), ask: !!(o && o.ask === true) }]) }, id };
  }
  // patch: { name?, group?, text? } — yalnız verilen alanlar değişir.
  function updateRule(state, id, patch) {
    const s = sanitize(state);
    const cur = s.rules.find((r) => r.id === id);
    if (!cur) return { state: s, error: tr('Kural bulunamadı.') };
    const p = patch || {};
    const name = 'name' in p ? clean(p.name, LIMITS.name) : cur.name;
    const text = 'text' in p ? cleanText(p.text) : cur.text;
    if (!name) return { state: s, error: tr('Kural adı boş olamaz.') };
    if (!text) return { state: s, error: tr('Kural metni boş olamaz.') };
    const group = 'group' in p ? cleanGroup(p.group) : cur.group;
    let groups = s.groups;
    if (group && !groups.includes(group)) {
      if (groups.length >= LIMITS.groups) return { state: s, error: tr('En çok ') + LIMITS.groups + tr(' grup olabilir.') };
      groups = groups.concat([group]);
    }
    const auto = 'auto' in p ? p.auto !== false : cur.auto;
    const ask = 'ask' in p ? p.ask === true : cur.ask;
    return { state: { v: VERSION, groups, rules: s.rules.map((r) => (r.id === id ? { id, name, group, text, auto, ask } : r)) } };
  }
  const removeRule = (state, id) => { const s = sanitize(state); return { v: VERSION, groups: s.groups, rules: s.rules.filter((r) => r.id !== id) }; };
  const moveRule = (state, id, group) => updateRule(state, id, { group });

  function addGroup(state, name) {
    const s = sanitize(state);
    const n = cleanGroup(name);
    if (!n) return { state: s, error: tr('Grup adı boş olamaz.') };
    if (s.groups.includes(n)) return { state: s, error: tr('Bu grup zaten var.') };
    if (s.groups.length >= LIMITS.groups) return { state: s, error: tr('En çok ') + LIMITS.groups + tr(' grup olabilir.') };
    return { state: { v: VERSION, groups: s.groups.concat([n]), rules: s.rules } };
  }
  function renameGroup(state, oldName, newName) {
    const s = sanitize(state);
    const n = cleanGroup(newName);
    if (!s.groups.includes(oldName)) return { state: s, error: tr('Grup bulunamadı.') };
    if (!n) return { state: s, error: tr('Grup adı boş olamaz.') };
    if (n !== oldName && s.groups.includes(n)) return { state: s, error: tr('Bu ada sahip bir grup var.') };
    return { state: { v: VERSION, groups: s.groups.map((x) => (x === oldName ? n : x)), rules: s.rules.map((r) => (r.group === oldName ? Object.assign({}, r, { group: n }) : r)) } };
  }
  // Grup silinince kurallar silinmez, grupsuz kalır.
  function removeGroup(state, name) {
    const s = sanitize(state);
    return { v: VERSION, groups: s.groups.filter((x) => x !== name), rules: s.rules.map((r) => (r.group === name ? Object.assign({}, r, { group: '' }) : r)) };
  }

  // Arama: ad, grup ve metinde (büyük/küçük harf ayırmaz). Çıktı: [{ group, rules }]; grupsuz ('') sonda.
  function grouped(state, query) {
    const s = sanitize(state);
    const q = typeof query === 'string' ? query.trim().toLocaleLowerCase('tr') : '';
    const hit = (r) => !q || (r.name + '\n' + r.group + '\n' + r.text).toLocaleLowerCase('tr').includes(q);
    const out = [];
    for (const name of s.groups) {
      const rules = s.rules.filter((r) => r.group === name && hit(r));
      if (rules.length || !q) out.push({ group: name, rules });
    }
    const loose = s.rules.filter((r) => !r.group && hit(r));
    if (loose.length) out.push({ group: '', rules: loose });
    return out;
  }

  // Uygula: mod 'replace' (metnin yerine) | 'append' (sonuna). Birden çok kural sırayla "\n\n" ile birleşir.
  // limit aşılırsa kırpılır ve truncated=true döner (sessizce değil: arayüz uyarır).
  function combine(rules) { return (rules || []).map((r) => (r && typeof r.text === 'string' ? r.text.trim() : '')).filter(Boolean).join('\n\n'); }
  function applyText(current, rules, mode, limit) {
    const lim = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : LIMITS.text;
    const add = combine(rules);
    const cur = typeof current === 'string' ? current : '';
    let text = mode === 'append' && cur.trim() ? cur.replace(/\s+$/, '') + (add ? '\n\n' + add : '') : add;
    const truncated = Array.from(text).length > lim;
    if (truncated) text = Array.from(text).slice(0, lim).join('');
    // Gönderim kipi: hepsi otomatikse otomatik; biri bile soruyorsa sor (soru önceliklidir).
    const list = rules || [];
    return { text, truncated, send: { auto: list.length ? list.every((r) => r && r.auto !== false) : true, ask: list.some((r) => r && r.ask === true) }, label: (rules || []).map((r) => r.name).join(' + ') };
  }

  const api = { VERSION, LIMITS, empty, sanitize, addRule, updateRule, removeRule, moveRule, addGroup, renameGroup, removeGroup, grouped, combine, applyText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCRulePresets = api;
})(typeof window !== 'undefined' ? window : globalThis);
