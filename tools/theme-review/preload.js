'use strict';
// Kontrol paneli köprüsü: yalnız tema inceleme kanallarını açar (ipcRenderer dışarı sızmaz).
const { contextBridge, ipcRenderer } = require('electron');

const cagri = (kanal) => (girdi) => ipcRenderer.invoke(kanal, girdi === undefined ? {} : girdi);

contextBridge.exposeInMainWorld('temaInceleme', {
  hazir: cagri('tema:hazir'),
  taslak: cagri('tema:taslak'),
  // Kapanış anında (beforeunload) eşzamanlı; yalnız son yazıyı korumak için.
  taslakSync: (girdi) => ipcRenderer.sendSync('tema:taslakSync', girdi === undefined ? {} : girdi),
  tamam: cagri('tema:tamam'),
  temaSec: cagri('tema:temaSec'),
  ekranGeri: cagri('tema:ekranGeri'),
  ekranIleri: cagri('tema:ekranIleri'),
  dene: cagri('tema:dene'),
  uygula: cagri('tema:uygula'),
});
