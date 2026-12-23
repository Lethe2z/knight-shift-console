'use strict';
// Ortak beceri (skill) deposu için saf mantık: doğrulama, SKILL.md üretimi, katkı dalı adı, depo adresi kontrolü.
// Dosya/ağ/DOM yok. Ana süreç (skill-main.js) ve renderer (window.DCSkill) kullanır.
(function (g) {
  const LIMITS = { files: 30, fileBytes: 200 * 1024, totalBytes: 1024 * 1024, name: 40, desc: 300, body: 20000, contributor: 39 };
  const TEXT_EXT = ['md', 'txt', 'json', 'yaml', 'yml', 'csv', 'js', 'py', 'ts', 'sh', 'html', 'css'];
  const RESERVED_BRANCH = ['main', 'master', 'head', 'develop', 'trunk'];
  // Gizli veri gibi görünen kalıplar: bulunursa dosya pakete alınmaz.
  const SECRET_RES = [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /\bgh[pousr]_[A-Za-z0-9]{20,}/,
    /\bgithub_pat_[A-Za-z0-9_]{20,}/,
    /\bsk-[A-Za-z0-9_-]{20,}/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
    /(?:password|passwd|parola|şifre|secret|api[_-]?key|token)\s*[:=]\s*['"]?[^\s'"]{8,}/i,
  ];

  const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

  function slugify(v, max) {
    const ascii = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', İ: 'i', Ö: 'o', Ş: 's', Ü: 'u' };
    return String(v || '').replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => ascii[c]).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max || LIMITS.name).replace(/-+$/g, '');
  }
  const validSlug = (s) => typeof s === 'string' && /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(s);

  // Depo adresi: yalnızca GitHub (https ya da ssh); kimlik bilgisi içeren adresler reddedilir.
  function parseRepoUrl(raw) {
    const u = typeof raw === 'string' ? raw.trim() : '';
    if (!u) return { ok: false, empty: true, error: tr('Depo bağlı değil.') };
    if (u.length > 200 || /[\s'"`;&|<>$\\]/.test(u)) return { ok: false, error: tr('Depo adresi geçersiz.') };
    let m = /^https:\/\/github\.com\/([A-Za-z0-9_.-]{1,39})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/.exec(u);
    if (!m) m = /^git@github\.com:([A-Za-z0-9_.-]{1,39})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?$/.exec(u);
    if (!m || m[1].startsWith('-') || m[2].startsWith('-')) return { ok: false, error: tr('Yalnızca GitHub depo adresi (https://github.com/sahip/depo) kabul edilir.') };
    return { ok: true, url: u, owner: m[1], repo: m[2] };
  }

  // Katkıcı adı -> kullanıcıya özgü dal. main/master vb. asla.
  function branchFor(contributor) {
    const slug = slugify(contributor, LIMITS.contributor);
    if (!slug || RESERVED_BRANCH.includes(slug)) return { ok: false, error: tr('Katkı adı gerekli (harf/rakam; "main" olamaz).') };
    return { ok: true, branch: 'skills/' + slug };
  }
  const isSafeBranch = (b) => typeof b === 'string' && /^skills\/[a-z0-9]([a-z0-9-]{0,37}[a-z0-9])?$/.test(b) && !RESERVED_BRANCH.includes(b.slice(7));

  // Pakete girecek dosya yolu: göreli, ileri eğik çizgili, güvenli karakterler, bilinen metin uzantısı.
  function safeRel(rel) {
    if (typeof rel !== 'string' || !rel || rel.length > 120) return '';
    if (rel.includes('\\') || rel.startsWith('/') || /(^|\/)\.\.?(\/|$)/.test(rel) || /[^A-Za-z0-9._\/ -]/.test(rel)) return '';
    const parts = rel.split('/');
    if (parts.some((p) => !p || p.startsWith('.'))) return '';
    const ext = (/\.([A-Za-z0-9]+)$/.exec(rel) || [])[1];
    if (!ext || !TEXT_EXT.includes(ext.toLowerCase())) return '';
    if (rel.toLowerCase() === 'skill.md') return '';
    return rel;
  }
  const looksSecret = (text) => SECRET_RES.some((re) => re.test(String(text)));

  function buildSkillMd(name, description, body) {
    const d = str(description, LIMITS.desc).replace(/:/g, ' -');
    return '---\nname: ' + name + '\ndescription: ' + d + '\n---\n\n' + String(body || '').replace(/\r\n/g, '\n').trim() + '\n';
  }

  // input: { name, description, body, files: [{rel, text}] } -> { ok, slug, files: [{rel, text}] } (SKILL.md dahil)
  function buildPackage(input) {
    const i = input && typeof input === 'object' ? input : {};
    const slug = slugify(i.name, LIMITS.name);
    if (!validSlug(slug)) return { ok: false, error: tr('Beceri adı gerekli (harf, rakam, tire).') };
    const description = str(i.description, LIMITS.desc);
    if (description.length < 10) return { ok: false, error: tr('Açıklama en az 10 karakter olmalı: ajan beceriyi ne zaman kullanacağını buradan anlar.') };
    const body = typeof i.body === 'string' ? i.body : '';
    if (body.trim().length < 20) return { ok: false, error: tr('SKILL.md içeriği çok kısa; ajana ne yapacağını anlat.') };
    if (body.length > LIMITS.body) return { ok: false, error: tr('SKILL.md içeriği çok uzun (en fazla ') + LIMITS.body + tr(' karakter).') };
    const skillMd = buildSkillMd(slug, description, body);
    const out = [{ rel: 'SKILL.md', text: skillMd }];
    let total = skillMd.length;
    const seen = new Set(['skill.md']);
    const list = Array.isArray(i.files) ? i.files : [];
    if (list.length > LIMITS.files) return { ok: false, error: tr('En fazla ') + LIMITS.files + tr(' ek dosya.') };
    for (const f of list) {
      const rel = safeRel(f && f.rel);
      if (!rel) return { ok: false, error: tr('Dosya adı kabul edilmedi: ') + str(f && f.rel, 60) };
      if (seen.has(rel.toLowerCase())) return { ok: false, error: tr('Aynı dosya iki kez: ') + rel };
      const text = typeof (f && f.text) === 'string' ? f.text : '';
      if (text.length > LIMITS.fileBytes) return { ok: false, error: rel + tr(' çok büyük (en fazla ') + (LIMITS.fileBytes / 1024) + ' KB).' };
      if (looksSecret(text)) return { ok: false, error: rel + tr(' gizli veri (parola/anahtar) gibi görünen içerik taşıyor; pakete alınmadı.') };
      total += text.length;
      if (total > LIMITS.totalBytes) return { ok: false, error: tr('Toplam boyut çok büyük (en fazla 1 MB).') };
      seen.add(rel.toLowerCase());
      out.push({ rel, text });
    }
    if (looksSecret(skillMd)) return { ok: false, error: tr('SKILL.md gizli veri (parola/anahtar) gibi görünen içerik taşıyor.') };
    return { ok: true, slug, files: out };
  }

  // Hatadan kullanıcıya yönlendirme: yalnızca giriş/üyelik gerektiğinde anlatılır.
  const AUTH_RE = /authentication failed|could not read (username|password)|permission denied|403|terminal prompts disabled|invalid credentials|requested url returned error: 40[13]|repository not found/i;
  function classifyGitError(stderr) {
    const t = String(stderr || '');
    if (/user\.(name|email)|please tell me who you are|empty ident/i.test(t)) return 'identity';
    if (/protected branch|GH006|GH013|rule violations/i.test(t)) return 'protected';
    if (AUTH_RE.test(t)) return 'login';
    return 'other';
  }
  const LOGIN_GUIDE = tr('Depoya yazmak için GitHub girişi ya da depo üyeliği gerekiyor. Bir terminalde `gh auth login` çalıştırıp resmi giriş akışını tamamla; üyelik için depo sahibinden davet iste. Uygulama parola ya da anahtar istemez.');
  const IDENTITY_GUIDE = tr('Git kimliğin tanımlı değil: terminalde `git config --global user.name "Adın"` ve `git config --global user.email "mail@adresin"` komutlarını bir kez çalıştır.');

  const api = { LIMITS, TEXT_EXT, slugify, validSlug, parseRepoUrl, branchFor, isSafeBranch, safeRel, looksSecret, buildSkillMd, buildPackage, classifyGitError, LOGIN_GUIDE, IDENTITY_GUIDE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCSkill = api;
})(typeof window !== 'undefined' ? window : globalThis);
