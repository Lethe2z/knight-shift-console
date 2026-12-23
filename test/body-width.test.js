'use strict';
// Sayfa genişliği pencereyle sınırlı kalmalı (üst çubuk içeriği sütunu şişirmesin).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('body ızgara sütunu minmax(0,1fr) ve üst çubuk min-width:0', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src/ui/app/alignment.css'), 'utf8');
  assert.ok(/body\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);?\s*\}/.test(css));
  assert.ok(/#topwrap,\s*#topbar\s*\{[^}]*min-width:\s*0/.test(css));
});
