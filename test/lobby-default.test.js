'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLobiMain } = require('../src/main/chat/lobby-main');

test('ortak genel oda: yerleşik adres kullanılır, elle yazılan adres onu ezer, çevrimiçi kararı olmadan bağlanılmaz', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-lobi-'));
  const defaultUrl = 'wss://genel.example.com';
  try {
    const lobi = createLobiMain({ dir, defaultUrl, allowConnect: () => false });
    assert.equal(lobi.get().config.url, defaultUrl);
    assert.equal(lobi.get().config.visible, true);
    assert.equal(lobi.get().state, 'off');
    lobi.setConfig({ url: 'wss://ozel.example.com' });
    assert.equal(lobi.get().config.url, 'wss://ozel.example.com');
    lobi.setConfig({ url: defaultUrl });
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'lobi-config.json'), 'utf8'));
    assert.equal(saved.url, '', 'varsayılan adres kullanıcının ayarına yazılmaz');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
