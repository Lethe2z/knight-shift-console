'use strict';
// Oturum çubuğundaki üç .st-more düğmesi (Oturum ayarları, Beceriler, Plan modu) piksel temalarda
// AYNI ikonu göstermemeli; Plan modu açıkken düğme açık görünmeli.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

for (const t of ['ortadunya', 'miami', 'ghetto', 'despot']) {
  test(t + ': ayarlar, beceriler ve plan düğmeleri üç ayrı ikon alır; plan açıkken belirgin', () => {
    const css = read('src/ui/themes/theme-' + t + '.css');
    const sel = ':root[data-theme="' + t + '"]';
    const lines = css.split('\n');
    const img = (cls) => { const l = lines.find((x) => x.startsWith(sel + ' .st-more' + cls + ' {') && /var\(--pi-[a-z]+\)/.test(x)); return l ? /var\((--pi-[a-z]+)\)/.exec(l)[1] : null; };
    const base = img(''), skills = img('.st-skills'), plan = img('.st-planbtn');
    assert.equal(base, '--pi-yildirim');
    assert.equal(skills, '--pi-parsomen');
    assert.equal(plan, '--pi-plan');
    assert.equal(new Set([base, skills, plan]).size, 3, 'üç düğme aynı ikonu yakalıyor');
    assert.ok(css.includes(sel + ' .st-more.st-planbtn.st-on'), 'plan açık durumu yok');
    assert.ok(read('src/ui/themes/theme-' + t + '-art.css').includes('--pi-plan:'), 'sanat dosyasında --pi-plan yok (build.js çalıştırılmadı)');
  });
}
test('icons.js: plan ikonu var, parşömenden ve şimşekten farklı', () => {
  const { IKON } = require('../tools/pixel-themes/icons');
  assert.ok(IKON.plan);
  assert.notDeepEqual(IKON.plan, IKON.parsomen);
  assert.notDeepEqual(IKON.plan, IKON.yildirim);
  assert.ok(IKON.plan.every((r) => r.length === IKON.plan[0].length));
});

// Piksel temalar emojiyi gizler (font-size: 0): çizimi olmayan sekme çubukta boş görünür.
test('piksel temalarda üst çubuktaki her sekmenin çizimi var ve ikisi aynı değil', () => {
  const ids = [...read('src/ui/index.html').matchAll(/class="tab[^"]*"[^>]*id="(tab-[a-z]+)"/g)].map((m) => m[1]);
  assert.ok(ids.includes('tab-git') && ids.length >= 6);
  for (const t of ['ortadunya', 'miami', 'ghetto', 'despot']) {
    const css = read('src/ui/themes/theme-' + t + '.css'), sanat = read('src/ui/themes/theme-' + t + '-art.css');
    const used = ids.map((id) => {
      const m = new RegExp('#' + id + ' \\.ico \\{ background-image: var\\((--pi-[a-z]+)\\)').exec(css);
      assert.ok(m, t + ': ' + id + ' simgesiz');
      assert.ok(sanat.includes(m[1] + ':'), t + ': ' + m[1] + ' çizilmemiş');
      return m[1];
    });
    assert.equal(new Set(used).size, ids.length, t + ': iki sekme aynı simgede');
  }
});
