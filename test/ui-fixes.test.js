'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('hesaplar: giriş yapılmışsa yalnız çıkış/başka hesap; değilse yalnız giriş', () => {
  const src = read('src/ui/settings/accounts-ui.js');
  const m = /if \(v\.state === 'in'\) \{([\s\S]*?)\} else \{([\s\S]*?)\}/.exec(src);
  assert.ok(m, 'durum dallanması yok');
  assert.match(m[1], /Çıkış yap/);
  assert.match(m[1], /Başka hesapla gir/);
  assert.ok(!/Giriş yap/.test(m[1]));
  assert.match(m[2], /Giriş yap/);
  assert.ok(!/Çıkış yap/.test(m[2]));
});

test('sağ tık menüsü Token tasarrufu anahtarlarını içerir (panel ve sekme)', () => {
  const st = read('src/ui/app/session-tabs.js');
  assert.match(st, /function saverItems/);
  assert.match(st, /\.\.\.saverItems\(S\.slot, t\.id\)/);
  assert.match(st, /Otomatik context temizleme/);
  assert.match(st, /Uzayınca yeni sohbet/);
  assert.match(st, /Paralel alt ajan yönergesi/);
  const pt = read('src/ui/app/panel-tabs.js');
  assert.match(pt, /DCSessionTabs\.saverItems\(view\.slot/);
});

test('sekme çubuğunda + ve Beceriler düğmesi her zaman var', () => {
  const st = read('src/ui/app/session-tabs.js');
  assert.match(st, /class: 'st-add'/);
  assert.match(st, /st-skills/);
});
