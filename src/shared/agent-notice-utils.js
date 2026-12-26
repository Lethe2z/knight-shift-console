'use strict';
// Ajan bildirimleri: saf mantık (DOM, dosya sistemi ve ağ yok). Hem ana süreç hem arayüz kullanır.
// Seçenekli sorular yanıt metninden YEREL olarak bulunur: bunun için modele istek gitmez, token harcanmaz.
(function (g) {
  const LIMITS = Object.freeze({ notes: 120, files: 200, text: 4000, question: 300, options: 5, label: 70, answer: 2000, what: 160 });
  const KINDS = ['content', 'done', 'question', 'error', 'perm'];

  // ---------- Dosya türleri ----------
  const EXT = {
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif', 'ico'],
    audio: ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'flac', 'aac', 'opus', 'mid', 'midi'],
    video: ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi'],
    doc: ['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'epub'],
    text: ['txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'srt', 'vtt'],
    code: ['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'json', 'jsonl', 'css', 'scss', 'html', 'htm', 'xml', 'yml', 'yaml', 'toml', 'ini', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'gd', 'tscn', 'lua', 'php', 'sql', 'sh', 'ps1', 'bat', 'cmd', 'glsl', 'gdshader', 'vue', 'svelte'],
  };
  const KIND_NAME = { image: tr('Görsel'), audio: tr('Ses'), video: 'Video', doc: tr('Belge'), text: tr('Metin'), code: tr('Kod'), other: tr('Dosya') };
  // Uygulama içinde oynatılamayan türler: ön izleme yerine "Programla aç" gösterilir.
  const NO_PLAY = ['mid', 'midi', 'mkv', 'avi', 'mov'];
  // Çalıştırılabilenler: yalnız kullanıcı "Çalıştır"a basınca ve ayar açıkken (varsayılan açık) çalışır.
  const RUN_OPEN = ['exe', 'msi', 'jar'];
  const RUN_POSIX = { sh: 'sh', command: 'sh', py: 'python3', js: 'node', mjs: 'node', cjs: 'node' }; // Mac ve Linux
  const RUN_CONSOLE = { bat: '', cmd: '', ps1: '', py: 'python', js: 'node', mjs: 'node', cjs: 'node' };
  // Dış programla açılabilecek türler.
  const OPENABLE = [].concat(EXT.image, EXT.audio, EXT.video, EXT.doc, EXT.text, ['html', 'htm']);
  const extOf = (p) => {
    const m = /\.([A-Za-z0-9]{1,10})$/.exec(String(p || ''));
    return m ? m[1].toLowerCase() : '';
  };
  function fileKind(p) {
    const e = extOf(p);
    for (const k of Object.keys(EXT)) if (EXT[k].includes(e)) return k;
    return 'other';
  }
  const isContent = (kind) => kind === 'image' || kind === 'audio' || kind === 'video' || kind === 'doc';
  const canOpen = (p) => OPENABLE.includes(extOf(p));
  // posix: Mac ya da Linux. null: çalıştırılamaz; {how:'open'}: sistem açar; {how:'console', via}: görünür konsolda çalışır.
  function runPlan(p, posix) {
    const e = extOf(p);
    if (posix ? e === 'jar' : RUN_OPEN.includes(e)) return { how: 'open', via: '' };
    const table = posix ? RUN_POSIX : RUN_CONSOLE;
    return Object.prototype.hasOwnProperty.call(table, e) ? { how: 'console', via: table[e] } : null;
  }
  function previewMode(p) {
    const k = fileKind(p);
    if (NO_PLAY.includes(extOf(p))) return 'none';
    if (k === 'image' || k === 'audio' || k === 'video') return k;
    return k === 'text' || k === 'code' ? 'text' : 'none';
  }
  function sizeText(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v < 0) return '';
    if (v < 1024) return Math.round(v) + ' B';
    const kb = v / 1024;
    if (kb < 1024) return (kb < 10 ? kb.toFixed(1).replace('.', ',') : Math.round(kb)) + ' KB';
    const mb = kb / 1024;
    return (mb < 10 ? mb.toFixed(1).replace('.', ',') : Math.round(mb)) + ' MB';
  }

  // ---------- Metindeki dosya yolları ----------
  function extractPaths(text) {
    const s = String(text || '').slice(0, 200000);
    const out = new Set();
    const add = (v) => {
      let p = String(v || '').trim().replace(/^file:\/\/\//i, '').replace(/^["'<(]+|["'>),.;]+$/g, '').replace(/:\d+(?::\d+)?$/, '');
      if (!p || p.length > 400 || /^[a-z]{2,}:\/\//i.test(p) || !extOf(p) || /[*?"<>|\r\n]/.test(p)) return;
      if (/%[0-9a-f]{2}/i.test(p)) { try { p = decodeURIComponent(p); } catch (e) { /* ham hali kalsın */ } }
      out.add(p);
    };
    let m;
    const link = /\]\(<?([^)\n>]{1,400})>?\)/g;
    while ((m = link.exec(s))) add(m[1]);
    const tick = /`([^`\n]{1,400})`/g;
    while ((m = tick.exec(s))) add(m[1]);
    const abs = /(?:^|[\s"'(])([A-Za-z]:[\\/][^\n"'`<>|*?]{1,380}?\.[A-Za-z0-9]{1,10})(?=$|[\s"'),.;:])/gm;
    while ((m = abs.exec(s))) add(m[1]);
    return Array.from(out).slice(0, 100);
  }

  // ---------- Soru ve seçenek bulma ----------
  const plain = (t) => String(t || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]{1,3}/g, '').replace(/\s+/g, ' ').trim();
  const OPT_RE = /^\s{0,6}(?:[-*•]\s+)?(?:\*\*)?\(?([1-9]|[A-Fa-f])[.):]\s*(?:\*\*)?\s*(\S.*)$/;
  const BUL_RE = /^\s{0,6}[-*•]\s+(\S.*)$/;
  const CHOICE_RE = /hangi|seç|tercih|seçenek|which|choose|prefer|pick\b|option/i;
  // Nezaket kapanışları soru sayılmaz (ör. "Başka bir isteğin var mı?").
  const CLOSER_RE = /başka (bir )?(şey|istek|isteğ|soru|konu)|yardımcı olabil|anything else|any (other )?questions|how can i help|what (else )?(can|would) i/i;
  const YES_RE = /(ister mi(sin|siniz)|istiyor mu(sun|sunuz)|onaylıyor mu(sun|sunuz)|(ayım|eyim|yım|yim|alım|elim) m[ıi]|uygun mu|olur mu|tamam mı|doğru mu)\s*\?$/i;
  const YES_EN_RE = /^(?:.*[,.:;]\s*)?(should i|shall (i|we)|do you want|would you like|can i|may i|is (that|this|it) (ok|okay|fine|right)|ready to|want me to)\b.*\?$/i;
  const cap = (t) => (t ? t.charAt(0).toLocaleUpperCase('tr') + t.slice(1) : t);

  function optLabel(raw) {
    const bold = /^\s*\*\*([^*]{1,80})\*\*/.exec(raw);
    let t = plain(bold ? bold[1] : raw);
    if (!bold) t = t.split(/\s+[—–-]\s+|:\s+/)[0];
    t = t.replace(/[:.;,]+$/, '').trim();
    return t.length > LIMITS.label ? '' : t;
  }
  const lastQuestion = (line) => {
    const m = /([^.!?…]*\?)\s*$/.exec(plain(line));
    return m ? m[1].trim() : '';
  };

  function detectQuestion(text) {
    const src = String(text || '').replace(/```[\s\S]*?(```|$)/g, '\n').slice(-3500);
    const lines = src.split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
    if (!lines.length) return null;
    // Sondan geriye: en çok 2 kapanış satırı atlanır, sonra soru ya da seçenek listesi aranır.
    const isOpt = (l) => OPT_RE.test(l) || BUL_RE.test(l);
    let end = lines.length - 1;
    let q = '';
    let qi = -1;
    for (let i = end, seen = 0; i >= 0 && seen < 2; i--) {
      if (isOpt(lines[i]) && !/\?\s*$/.test(plain(lines[i]))) break;
      seen++;
      const t = lastQuestion(lines[i]);
      if (t) { q = t; qi = i; break; }
    }
    // Soru sondaysa: üstünde seçim listesi olabilir. Soru sonda değilse: liste sonda, soru listenin üstünde olabilir.
    let list = null;
    const collect = (from, dir) => {
      const got = [];
      for (let i = from; i >= 0 && i < lines.length; i += dir) {
        const m = OPT_RE.exec(lines[i]);
        const b = m ? null : BUL_RE.exec(lines[i]);
        if (m) got.push({ mark: m[1], raw: m[2] });
        else if (b) got.push({ mark: '', raw: b[1] });
        else if (/^\s{2,}\S/.test(lines[i]) && dir === -1) continue; // seçeneğin girintili açıklaması
        else return { got: dir === -1 ? got.reverse() : got, stop: i };
      }
      return { got: dir === -1 ? got.reverse() : got, stop: dir === -1 ? -1 : lines.length };
    };
    if (qi >= 0) {
      const above = collect(qi - 1, -1);
      if (above.got.length >= 2 && CHOICE_RE.test(q)) list = above.got;
    } else {
      let i = end;
      while (i >= 0 && i > end - 2 && !isOpt(lines[i])) i--;
      const tail = collect(i, -1);
      const t = tail.stop >= 0 ? lastQuestion(lines[tail.stop]) : '';
      if (tail.got.length >= 2 && t) { q = t; list = tail.got; }
    }
    if (!q || CLOSER_RE.test(q)) return null;
    const marks = list ? list.filter((o) => o.mark).length : 0;
    if (list && marks && marks !== list.length) list = list.filter((o) => o.mark);
    let options = [];
    if (list && list.length <= LIMITS.options) {
      const labels = list.map((o) => optLabel(o.raw));
      if (labels.every(Boolean) && new Set(labels).size === labels.length) {
        options = list.map((o, i) => ({ label: labels[i], send: (o.mark ? o.mark + '. ' : '') + labels[i] }));
      }
    }
    if (!options.length && !list) {
      const two = /(?:^|[,;:]\s*)([^,;:?]{1,40}?)\s+m[ıiuü](?![a-zçğıöşü])[^?]*?\byoksa\s+([^,;:?]{1,40}?)\s+m[ıiuü](?![a-zçğıöşü])[^?]*\?$/i.exec(q);
      if (two) options = [two[1], two[2]].map((t) => ({ label: cap(t.trim()), send: cap(t.trim()) }));
      else if (!/\byoksa\b|\bor\b/i.test(q) && YES_RE.test(q)) options = [{ label: tr('Evet'), send: tr('Evet') }, { label: tr('Hayır'), send: tr('Hayır') }];
      else if (!/\bor\b/i.test(q) && YES_EN_RE.test(q)) options = [{ label: tr('Evet'), send: 'Yes' }, { label: tr('Hayır'), send: 'No' }];
    }
    return { q: q.slice(0, LIMITS.question), options };
  }

  // "Diğer", "Kendi cevabın" gibi seçenek hazır metin göndermez; bildirimde yazı kutusu açar.
  const OWN_RE = /^(diğer|başka|başka bir şey|other|something else)\s*(\(.*\))?$|kendi (cevab|yanıt)|kendin (yaz|belirt)|\((sen |kendin )?yaz|(your|my) own (answer|text|response)|type (your|my) own/i;
  const isOwn = (label) => OWN_RE.test(String(label || '').trim());
  // Kullanıcının yazdığı cevap; seçeneğin harfi/numarası varsa başına eklenir ("D. balık tutmak").
  function ownSend(opt, text) {
    const t = String(text || '').trim().slice(0, LIMITS.answer);
    const m = opt && /^([1-9a-f])\. /i.exec(opt.send);
    return t && m ? m[1] + '. ' + t : t;
  }

  // Claude'un soru aracı (AskUserQuestion): girdi JSON metni olarak gelir. Tek, tek seçimli soru düğmeye çevrilir.
  function fromAskTool(input) {
    let o;
    try { o = typeof input === 'string' ? JSON.parse(input) : input; } catch (e) { return null; }
    const qs = o && Array.isArray(o.questions) ? o.questions.filter((x) => x && typeof x.question === 'string' && x.question.trim()) : [];
    if (!qs.length) return null;
    const q = plain(qs[0].question).slice(0, LIMITS.question);
    const opts = qs.length === 1 && qs[0].multiSelect !== true && Array.isArray(qs[0].options) ? qs[0].options : [];
    const options = opts.map((x) => plain(x && x.label)).filter((t) => t && t.length <= LIMITS.label).map((t) => ({ label: t, send: t }));
    return { q, options: options.length === opts.length && options.length >= 2 && options.length <= LIMITS.options ? options : [] };
  }

  // ---------- Yetki eksikliği ----------
  // Sabit kurallarla bulunur, modele istek gitmez. Claude reddedilen araçları yapısal olarak bildirir (denials);
  // diğerlerinde yanıtın sonundaki cümlelere bakılır. Yanlış tanıma zararsızdır: kullanıcı basmadan yetki verilmez.
  const PERM_LEVEL_TEXT = {
    default: tr('İzin verirsen: çalışma klasöründeki dosyaları değiştirebilir.'),
    edits: tr('İzin verirsen: çalışma klasöründeki dosyaları sormadan değiştirebilir.'),
    full: tr('İzin verirsen: sormadan komut çalıştırabilir, her klasörde dosya değiştirip silebilir.'),
  };
  const PERM_CONTINUE = tr('Gereken izni verdim. Az önce izin yüzünden yapamadığın işi şimdi yap ve kaldığın yerden devam et.');
  const EDIT_TOOLS = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit'];
  const ASK_TOOLS = ['AskUserQuestion', 'ExitPlanMode'];
  const PERM_SURE = [
    /(yetki|izin|izn)(m|im|lerim|lerimiz|imiz)?\s+(yok|yetmiyor|yetersiz|yetmedi|bulunmuyor)/i,
    /(yetki|izin|izn)(m|im|lerim)?\s+olmadığı(ndan| için)/i,
    /(yetki|izin)\s+(verilmedi|verilmediği|reddedildi|alamadım)/i,
    /(yetki|izin)\s+ver(ir mi|meni|meniz|men gerek|men lazım)/i,
    /(do not|don['’]t|did not|didn['’]t) have (the |sufficient |necessary |required |write |enough )*permissions?/i,
    /(haven['’]t|hasn['’]t|not)( been)? granted/i,
    /permission (was |has been |is )?(denied|refused|required|needed)/i,
    /(requires?|needs?) your (approval|permission)/i,
    /read-only (sandbox|mode|environment)|sandbox[^.\n]{0,30}read-only|blocked by (the )?(sandbox|policy)/i,
  ];
  const PERM_HINT = /(yetki|izin|izn|salt okunur|sandbox)/i;
  const BLOCKED = /(yapam|yazam|çalıştıram|değiştirem|silem|oluşturam|düzenleyem|kaydedem|erişem|engellen|reddedil)/i;
  const PERM_SOLVED = /(düzelt|gider|çözül|çözdü|artık|fixed|resolved)/i;
  const CMD_HINT = /(komut|çalıştır|terminal|kurulum|internet|command|\brun\b|execute|install|network|shell)/i;
  const permText = (text) => {
    const src = String(text || '').replace(/```[\s\S]*?(```|$)/g, '\n').replace(/`[^`\n]*`/g, ' x ').slice(-1500);
    return src.split(/(?<=[.!?])\s+|\n+/).find((x) => { const s = x.replace(/İ/g, 'i'); return !PERM_SOLVED.test(s) && (PERM_SURE.some((r) => r.test(s)) || (PERM_HINT.test(s) && BLOCKED.test(s))); }) || '';
  };
  const inside = (p, cwd) => {
    const n = (v) => String(v || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const a = n(p);
    if (!a || a.split('/').includes('..')) return false;
    return /^([a-z]:|\/)/.test(a) ? a.startsWith(n(cwd) + '/') : true;
  };
  // t: {provider, perm: turun izin düzeyi, plan, cwd, reply, denials} -> {level, what} | null
  function permNeed(t) {
    if (!t || t.plan || t.perm === 'full') return null; // tam yetkide engel uygulamadan değil, Windows'tan gelir
    const no = (Array.isArray(t.denials) ? t.denials : []).filter((d) => d && d.name && !ASK_TOOLS.includes(d.name));
    const said = no.length ? '' : permText(t.reply);
    if (!no.length && !said) return null;
    const files = no.length ? no.every((d) => EDIT_TOOLS.includes(d.name) && inside(d.input, t.cwd)) : !CMD_HINT.test(said);
    let level = 'full';
    if (t.provider === 'gpt') { if (t.perm === 'readonly' && files) level = 'default'; } else if (files && t.perm !== 'edits') level = 'edits';
    const what = no.map((d) => {
      const v = String(d.input || '').replace(/\s+/g, ' ').trim();
      if (EDIT_TOOLS.includes(d.name)) return tr('Dosya yazma: ') + v.split(/[\\/]/).pop();
      if (d.name === 'Bash' || d.name === 'PowerShell') return tr('Komut: ') + v;
      if (d.name === 'WebFetch' || d.name === 'WebSearch') return tr('İnternet: ') + v;
      return d.name + (v ? ': ' + v : '');
    });
    if (said) what.push(plain(said));
    return { level, what: Array.from(new Set(what)).map((s) => s.slice(0, LIMITS.what)).slice(0, 4) };
  }

  // ---------- Kayıt doğrulama ve sıralama ----------
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  function sanitizeNote(r) {
    if (!r || typeof r !== 'object' || !/^[a-z0-9-]{4,60}$/i.test(r.id || '') || !KINDS.includes(r.kind)) return null;
    const files = (Array.isArray(r.files) ? r.files : []).filter((f) => f && typeof f.p === 'string' && f.p && f.p.length <= 600)
      .slice(0, LIMITS.files).map((f) => ({ p: f.p, isNew: f.isNew === true, gone: f.gone === true, size: Number.isFinite(f.size) ? f.size : 0, mtime: Number.isFinite(f.mtime) ? f.mtime : 0 }));
    let question = null;
    if (r.question && typeof r.question.q === 'string') {
      const options = (Array.isArray(r.question.options) ? r.question.options : []).slice(0, LIMITS.options)
        .map((o) => ({ label: str(o && o.label, LIMITS.label), send: str(o && o.send, LIMITS.label + 4) })).filter((o) => o.label && o.send);
      question = { q: str(r.question.q, LIMITS.question), options, answered: str(r.question.answered, LIMITS.answer) };
    }
    let perm = null;
    if (r.kind === 'perm') {
      if (!r.perm || !Object.prototype.hasOwnProperty.call(PERM_LEVEL_TEXT, r.perm.level)) return null;
      perm = { level: r.perm.level, what: (Array.isArray(r.perm.what) ? r.perm.what : []).slice(0, 4).map((w) => str(w, LIMITS.what)).filter(Boolean), answered: str(r.perm.answered, 80) };
    }
    return {
      id: r.id, kind: r.kind, ts: Number.isFinite(r.ts) ? r.ts : 0, slot: r.slot === 'right' ? 'right' : 'left', sid: str(r.sid, 60),
      provider: str(r.provider, 20), title: str(r.title, 120), text: str(r.text, LIMITS.text), cwd: str(r.cwd, 600), files, question, perm,
      read: r.read === true, pinned: r.pinned === true,
    };
  }
  // Sınır aşılınca önce sabitlenmemiş, okunmuş ve en eski bildirimler düşer.
  function trim(list) {
    const out = list.slice();
    while (out.length > LIMITS.notes) {
      let k = -1;
      const pick = (f) => { for (let i = out.length - 1; i >= 0 && k < 0; i--) if (f(out[i])) k = i; };
      pick((n) => n.read && !n.pinned); pick((n) => !n.pinned); pick(() => true);
      out.splice(k, 1);
    }
    return out;
  }
  function sanitizeAll(raw) {
    const seen = new Set();
    const list = (Array.isArray(raw && raw.notes) ? raw.notes : []).map(sanitizeNote).filter((n) => n && !seen.has(n.id) && seen.add(n.id));
    return trim(list.sort((a, b) => b.ts - a.ts));
  }
  // Okunmamışlar üstte (yeni → eski); sonra okunanlar, sabitlenenler okunanların en üstünde.
  function groups(list) {
    const by = (a, b) => b.ts - a.ts;
    return {
      unread: list.filter((n) => !n.read).sort(by),
      pinned: list.filter((n) => n.read && n.pinned).sort(by),
      read: list.filter((n) => n.read && !n.pinned).sort(by),
    };
  }
  const unreadCount = (list) => list.filter((n) => !n.read).length;

  // ---------- Klasör görünümü ----------
  // files: [{rel}] ; dir: '' ya da 'a/b'. Bir klasörün doğrudan alt klasörleri ve dosyaları.
  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  function listFolder(files, dir) {
    const base = norm(dir);
    const pre = base ? base + '/' : '';
    const folders = new Map();
    const here = [];
    files.forEach((f, i) => {
      const rel = norm(f.rel);
      if (!rel.startsWith(pre)) return;
      const rest = rel.slice(pre.length);
      const cut = rest.indexOf('/');
      if (cut < 0) here.push(Object.assign({}, f, { index: f.index === undefined ? i : f.index, name: rest }));
      else folders.set(rest.slice(0, cut), (folders.get(rest.slice(0, cut)) || 0) + 1);
    });
    const col = (a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true });
    return { folders: Array.from(folders, ([name, count]) => ({ name, count, dir: pre + name })).sort(col), files: here.sort(col) };
  }
  // Tek klasörde toplanmış dosyalarda boş ara klasörlerle uğraştırma: ilk dolu klasörü bul.
  function startFolder(files) {
    let dir = '';
    for (let i = 0; i < 20; i++) {
      const v = listFolder(files, dir);
      if (v.files.length || v.folders.length !== 1) return dir;
      dir = v.folders[0].dir;
    }
    return dir;
  }

  function headline(kind, files) {
    const n = files.length;
    if (kind === 'question') return tr('Cevap bekliyor');
    if (kind === 'error') return tr('Hata verdi');
    if (kind === 'perm') return tr('Yetki istiyor');
    // Başlık ile "Dosyaları aç (N)" düğmesi aynı toplamı göstersin diye yalnız içerik değil, bütün dosyalar sayılır.
    if (kind === 'content') return !n ? tr('Hazırlanan dosyalar silindi') : tr('İçerik hazır: ') + n + tr(' dosya');
    return n ? tr('Bitti: ') + n + tr(' dosya değişti') : tr('Bitti');
  }

  const api = { LIMITS, KIND_NAME, extOf, fileKind, isContent, canOpen, runPlan, previewMode, sizeText, extractPaths, detectQuestion, fromAskTool, permNeed, PERM_LEVEL_TEXT, PERM_CONTINUE, isOwn, ownSend, sanitizeNote, sanitizeAll, trim, groups, unreadCount, listFolder, startFolder, headline, plain };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCNotes = api;
})(typeof window !== 'undefined' ? window : globalThis);
