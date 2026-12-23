'use strict';
// Atari penceresi preload'u (sandbox: yalnız electron modülü). Köprü: window.dc.atari.
// Girdiler burada da kırpılır; asıl doğrulama ana süreçte (main.js atari:* kapıları).
const { contextBridge, ipcRenderer } = require('electron');

const inv = (ch, ...args) => ipcRenderer.invoke(ch, ...args);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

contextBridge.exposeInMainWorld('dc', {
  atari: {
    close: () => inv('atari:close'),
    data: {
      get: () => inv('atari:data:get'),
      setConsent: (b) => inv('atari:data:setConsent', b === true),
      setName: (s) => inv('atari:data:setName', str(s, 40)),
      recordLocal: (n) => inv('atari:data:recordLocal', Number(n)),
      submit: (o) => {
        const x = o && typeof o === 'object' ? o : {};
        return inv('atari:data:submit', { score: Number(x.score), dur: Number(x.dur) });
      },
      list: () => inv('atari:data:list'),
    },
  },
});
