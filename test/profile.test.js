'use strict';
// Çalıştır: node --test test/   (dual-console klasöründen)
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/main/profile-utils');

const ID1 = 'abcd1234-0001';
const ID2 = 'abcd1234-0002';
const ID3 = 'abcd1234-0003';
const snap = (v) => JSON.parse(JSON.stringify(v));
const prof = (name, extra = {}) => ({ name, panels: {}, tabs: [], ...extra });

test('ad: kırpılır, boş ya da yalnız boşluksa null, 40 karakteri aşmaz', () => {
  assert.equal(P.sanitizeProfile(prof('  Proje  ')).name, 'Proje');
  assert.equal(P.sanitizeProfile(prof('   ')), null);
  assert.equal(P.sanitizeProfile(prof('')), null);
  assert.equal(P.sanitizeProfile(prof(42)), null);
  assert.equal(P.sanitizeProfile(null), null);
  const long = P.sanitizeProfile(prof('a'.repeat(50))).name;
  assert.equal(long.length, 40);
});

test('model: yalnızca [A-Za-z0-9._-] ve en çok 100; geçersizse boş', () => {
  const ok = P.sanitizeProfile(prof('x', { panels: { left: { model: 'sonnet' }, right: { model: 'gemini-4.1_neon' } } }));
  assert.equal(ok.panels.left.model, 'sonnet');
  assert.equal(ok.panels.right.model, 'gemini-4.1_neon');
  const bad = P.sanitizeProfile(prof('x', { panels: { left: { model: 'son net' }, right: { model: 'a;rm -rf' } } }));
  assert.equal(bad.panels.left.model, '');
  assert.equal(bad.panels.right.model, '');
  const tooLong = P.sanitizeProfile(prof('x', { panels: { left: { model: 'a'.repeat(101) } } }));
  assert.equal(tooLong.panels.left.model, '');
});

test('effort: yalnızca low/medium/high/xhigh/max; diğerleri boş', () => {
  for (const e of ['low', 'medium', 'high', 'xhigh', 'max']) {
    assert.equal(P.sanitizeProfile(prof('x', { panels: { left: { effort: e } } })).panels.left.effort, e);
  }
  assert.equal(P.sanitizeProfile(prof('x', { panels: { left: { effort: 'ultra' } } })).panels.left.effort, '');
  assert.equal(P.sanitizeProfile(prof('x', { panels: { right: { effort: 5 } } })).panels.right.effort, '');
});

test('panels: eksik yuvalar varsayılan sağlayıcıyla boş değerlerle dolar; cwd tip ve uzunluk kontrolü', () => {
  const p = P.sanitizeProfile(prof('x'));
  assert.deepEqual(p.panels, {
    left: { provider: 'claude', cwd: '', model: '', effort: '' },
    right: { provider: 'gemini', cwd: '', model: '', effort: '' },
  });
  const q = P.sanitizeProfile(prof('x', { panels: { left: { cwd: 'C:\\proje' }, right: { cwd: 'x'.repeat(1001) } } }));
  assert.equal(q.panels.left.cwd, 'C:\\proje');
  assert.equal(q.panels.right.cwd, '');
  const r = P.sanitizeProfile(prof('x', { panels: { left: { cwd: 12 } } }));
  assert.equal(r.panels.left.cwd, '');
});

test('provider: yuva sağlayıcısı kataloğa göre; geçersizse yuvanın varsayılanı', () => {
  const p = P.sanitizeProfile(prof('x', { panels: { left: { provider: 'gpt' }, right: { provider: 'gpt' } } }));
  assert.equal(p.panels.left.provider, 'gpt');
  assert.equal(p.panels.right.provider, 'gpt'); // iki yuvada aynı sağlayıcı serbest
  const q = P.sanitizeProfile(prof('x', { panels: { left: { provider: 'grok' }, right: { provider: 5 } } }));
  assert.equal(q.panels.left.provider, 'claude');
  assert.equal(q.panels.right.provider, 'gemini');
});

test('eski profil (claude/gemini anahtarları, sağlayıcı alanı yok): claude->left, gemini->right', () => {
  const legacy = P.sanitizeProfile(prof('eski', {
    panels: { claude: { cwd: 'C:\\a', model: 'opus', effort: 'high' }, gemini: { cwd: 'C:\\b', model: 'neon', effort: 'low' } },
  }));
  assert.deepEqual(legacy.panels, {
    left: { provider: 'claude', cwd: 'C:\\a', model: 'opus', effort: 'high' },
    right: { provider: 'gemini', cwd: 'C:\\b', model: 'neon', effort: 'low' },
  });
});

test('eski profil: yalnızca gemini varsa sağ yuvaya, sol yuva varsayılanına döner', () => {
  const only = P.sanitizeProfile(prof('eski', { panels: { gemini: { cwd: 'C:\\g' } } }));
  assert.deepEqual(only.panels.right, { provider: 'gemini', cwd: 'C:\\g', model: '', effort: '' });
  assert.deepEqual(only.panels.left, { provider: 'claude', cwd: '', model: '', effort: '' });
});

test('toSlotPanels: yeni biçimde yuva anahtarı önceliklidir; girdi değişmez', () => {
  const input = { left: { provider: 'gpt', model: 'gpt-5.5' }, claude: { cwd: 'C:\\eski' } };
  const snap = JSON.parse(JSON.stringify(input));
  const out = P.toSlotPanels(input);
  assert.equal(out.left.provider, 'gpt');
  assert.equal(out.left.cwd, '');
  assert.equal(out.right.provider, 'gemini');
  assert.deepEqual(input, snap);
  assert.deepEqual(P.toSlotPanels(null).left, { provider: 'claude', cwd: '', model: '', effort: '' });
});

test('eski profil dönüşümü sanitizeStore üzerinden de çalışır', () => {
  const store = P.sanitizeStore({ profiles: [{ id: ID1, name: 'Eski', panels: { claude: { model: 'haiku' } }, tabs: [] }] });
  assert.equal(store.profiles[0].panels.left.provider, 'claude');
  assert.equal(store.profiles[0].panels.left.model, 'haiku');
  assert.equal(store.profiles[0].panels.right.provider, 'gemini');
});

test('tab: ftp, javascript:, file: ve URL olmayan girdiler reddedilir', () => {
  const p = P.sanitizeProfile(prof('x', {
    tabs: ['https://ornek.com/a', 'ftp://ornek.com', 'javascript:alert(1)', 'file:///C:/x', 'merhaba dünya', 42, '   ', 'http://ornek.com'],
  }));
  assert.deepEqual(p.tabs, ['https://ornek.com/a', 'http://ornek.com']);
});

test('tab: tekrarlar atılır, uzunluğu 2000 aşanlar reddedilir, en çok 20', () => {
  const dup = P.sanitizeProfile(prof('x', { tabs: ['https://a.com', 'https://a.com', 'https://b.com'] }));
  assert.deepEqual(dup.tabs, ['https://a.com', 'https://b.com']);
  const longUrl = 'https://a.com/' + 'x'.repeat(2000);
  assert.deepEqual(P.sanitizeProfile(prof('x', { tabs: [longUrl] })).tabs, []);
  const many = Array.from({ length: 30 }, (_, i) => `https://s${i}.com`);
  const capped = P.sanitizeProfile(prof('x', { tabs: many }));
  assert.equal(capped.tabs.length, P.MAX_TABS);
  assert.equal(capped.tabs[0], 'https://s0.com');
  assert.equal(P.sanitizeProfile(prof('x', { tabs: 'https://a.com' })).tabs.length, 0);
});

test('sanitizeStore: bozuk girdi boş store döner', () => {
  assert.deepEqual(P.sanitizeStore(null), { profiles: [] });
  assert.deepEqual(P.sanitizeStore('bozuk'), { profiles: [] });
  assert.deepEqual(P.sanitizeStore({ profiles: 'x' }), { profiles: [] });
  assert.deepEqual(P.sanitizeStore({}), { profiles: [] });
});

test('sanitizeStore: bozuk öğeler atlanır, geçerli olanlar kalır', () => {
  const s = P.sanitizeStore({
    profiles: [null, 'x', { id: ID1, name: '' }, { id: ID2, name: 'İyi', panels: {}, tabs: [] }],
  });
  assert.equal(s.profiles.length, 1);
  assert.equal(s.profiles[0].id, ID2);
  assert.equal(s.profiles[0].name, 'İyi');
});

test('id doğrulama: kısa, geçersiz karakterli ya da yinelenen kimlikler atılır', () => {
  const s = P.sanitizeStore({
    profiles: [
      { id: 'kisa', name: 'a' },
      { id: 'abc def ghi', name: 'c' },
      { id: 123456789, name: 'd' },
      { id: ID1, name: 'e' },
      { id: ID1, name: 'f' },
    ],
  });
  assert.deepEqual(s.profiles.map((p) => p.name), ['e']);
  const bad = P.addProfile({ profiles: [] }, prof('x'), 'kisa');
  assert.equal(typeof bad.error, 'string');
});

test('30 sınırı: sanitizeStore en çok 30 alır; addProfile 31. profili reddeder', () => {
  const many = Array.from({ length: 35 }, (_, i) => ({ id: `abcd1234-${String(i).padStart(4, '0')}`, name: 'P' + i }));
  assert.equal(P.sanitizeStore({ profiles: many }).profiles.length, P.MAX_PROFILES);
  const full = P.sanitizeStore({ profiles: many });
  const r = P.addProfile(full, prof('Yeni'), ID3);
  assert.ok(r.error);
  assert.equal(r.profiles, undefined);
});

test('addProfile: aynı ad benzersizleştirilir: Ad, Ad (2), Ad (3)', () => {
  let s = P.addProfile({ profiles: [] }, prof('Ad'), ID1);
  s = P.addProfile(s, prof('Ad'), ID2);
  s = P.addProfile(s, prof('Ad'), ID3);
  assert.deepEqual(s.profiles.map((p) => p.name), ['Ad', 'Ad (2)', 'Ad (3)']);
});

test('addProfile: benzersizleme ad sınırını (40) aşmaz', () => {
  const name = 'b'.repeat(40);
  const s1 = P.addProfile({ profiles: [] }, prof(name), ID1);
  const s2 = P.addProfile(s1, prof(name), ID2);
  const second = s2.profiles[1].name;
  assert.equal(second.length <= 40, true);
  assert.equal(second.endsWith(' (2)'), true);
});

test('addProfile: geçersiz profil ve kimlik hata döner; girdi değişmez', () => {
  const store = { profiles: [{ id: ID1, name: 'Var', panels: {}, tabs: [] }] };
  const before = snap(store);
  assert.ok(P.addProfile(store, { name: '   ' }, ID2).error);
  assert.ok(P.addProfile(store, prof('X'), 'kisa').error);
  assert.ok(P.addProfile(store, prof('X'), ID1).error);
  const ok = P.addProfile(store, prof('Yeni', { tabs: ['https://a.com'] }), ID2);
  assert.notEqual(ok.profiles, store.profiles);
  assert.deepEqual(snap(store), before);
});

test('renameProfile: yeni ad yazılır, benzersizleşir, boş ad ve bilinmeyen id hata verir', () => {
  let s = P.addProfile({ profiles: [] }, prof('Bir'), ID1);
  s = P.addProfile(s, prof('İki'), ID2);
  const r = P.renameProfile(s, ID2, '  Bir  ');
  assert.equal(r.profiles[1].name, 'Bir (2)');
  assert.equal(P.renameProfile(s, ID2, 'Üç').profiles[1].name, 'Üç');
  assert.ok(P.renameProfile(s, ID2, '   ').error);
  assert.ok(P.renameProfile(s, 'bilinmeyen-id', 'Üç').error);
});

test('renameProfile: kendi adına dönmek ad çakışması sayılmaz; girdi değişmez', () => {
  const s = P.addProfile({ profiles: [] }, prof('Aynı'), ID1);
  const before = snap(s);
  const r = P.renameProfile(s, ID1, 'Aynı');
  assert.equal(r.profiles[0].name, 'Aynı');
  assert.deepEqual(snap(s), before);
});

test('deleteProfile: profili siler, bilinmeyen id hata verir, girdi değişmez', () => {
  let s = P.addProfile({ profiles: [] }, prof('A'), ID1);
  s = P.addProfile(s, prof('B'), ID2);
  const before = snap(s);
  const r = P.deleteProfile(s, ID1);
  assert.deepEqual(r.profiles.map((p) => p.id), [ID2]);
  assert.ok(P.deleteProfile(s, ID3).error);
  assert.deepEqual(snap(s), before);
});
