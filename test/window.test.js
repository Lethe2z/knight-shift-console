'use strict';
// Temalı pencere şeridi: Windows başlık çubuğunun yerine geçen küçült / büyüt / kapat düğmeleri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const oku = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const html = oku('src/ui/index.html'), css = oku('src/ui/app/window.css'), main = oku('src/main/main.js'), pre = oku('src/main/preload.js');

test('şerit sayfada: üç düğme temanın .btn çizimini kullanır, adları var', () => {
  for (const [id, ad] of [['pcKucult', 'Küçült'], ['pcBuyut', 'Büyüt'], ['pcKapat', 'Kapat']]) {
    assert.ok(html.includes(`<button type="button" id="${id}" class="btn sm" title="${ad}" aria-label="${ad}">`), id);
  }
  assert.ok(html.indexOf('app/window-ui.js') > html.indexOf('"themes/themes.js"'));
  const son = [...html.matchAll(/rel="stylesheet" href="([^"]+)"/g)].pop()[1];
  assert.equal(son, 'app/window.css', 'üst kenar kuralları öncekileri ezebilmeli');
});

test('ana süreç: Windows çubuğu gizli; işlemler yalnız kendi penceremizden (handleSecure)', () => {
  assert.match(main, /titleBarStyle: 'hidden'/);
  for (const k of ['win:minimize', 'win:toggleMaximize', 'win:close', 'win:isMaximized']) {
    assert.ok(main.includes(`handleSecure('${k}'`), k);
    assert.ok(pre.includes(`ipcRenderer.invoke('${k}')`), k);
  }
  assert.ok(main.includes("sendToWin('win:maximized', true)") && pre.includes("subscribe('win:maximized')"));
});

test('şerit açık pencerelerin üstünde kalır, tam ekranda gizlenir, düğmeler sürükleme alanı değildir', () => {
  assert.match(css, /z-index: 20000/);
  assert.match(css, /:root\.pc-tam #pencereCubugu \{ display: none; \}/);
  assert.match(css, /\.pc-dugmeler \{[^}]*-webkit-app-region: no-drag/);
});

test('piksel arayüzlü her tema piksel simge listesinde', () => {
  const kok = path.join(__dirname, '..', 'src/ui/themes');
  for (const f of fs.readdirSync(kok)) {
    const m = /^theme-(\w+)-art\.css$/.exec(f);
    if (m && oku(`src/ui/themes/theme-${m[1]}.css`).includes('--ck2:')) assert.ok(css.includes(`[data-theme="${m[1]}"]`), m[1]);
  }
});
