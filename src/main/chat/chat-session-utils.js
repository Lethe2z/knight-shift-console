'use strict';
const { tr } = require('../../shared/i18n');
// Oturum suresi: SAF cekirdek. Dosya, zamanlayici ve IPC yok; ana surec (chat-session-main.js) ve testler kullanir.
// Tarayicida yuklenmez.

const GAP_MAX_MS = 90 * 1000; // iki tick arasi bu sureden uzun bosluk uyku/askida sayilir; eklenmez

function safeMs(v) {
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

// Sure metni: "12 sa 40 dk" | "35 dk" | "2 sa" | "<1 dk". Saat 0 ise yalniz dk; dk 0 ve saat > 0 ise yalniz sa.
function fmtDuration(ms) {
  const totalMin = Math.floor(safeMs(ms) / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0 && m === 0) return tr('<1 dk');
  if (h === 0) return m + tr(' dk');
  if (m === 0) return h + tr(' sa');
  return h + tr(' sa ') + m + tr(' dk');
}

// Oturum cekirdegi. tick(online): iki tick arasi gecen sure (online ise) toplama eklenir.
// Offline tick lastTick'i siler: cevrimdisi gecen sure hic sayilmaz. Uzun bosluk (uyku) sayilmaz ve oturum sifirlanir.
function createSessionCore(opts) {
  const o = opts || {};
  const now = typeof o.now === 'function' ? o.now : Date.now;
  let totalMs = safeMs(o.totalMs);
  let currentMs = 0;
  let online = false;
  let lastTick = null;

  function tick(isOnline) {
    const t = now();
    online = isOnline === true;
    if (!online) {
      currentMs = 0;
      lastTick = null;
      return;
    }
    if (lastTick === null) {
      lastTick = t;
      return;
    }
    const d = t - lastTick;
    lastTick = t;
    if (!(d >= 0) || d > GAP_MAX_MS) {
      currentMs = 0; // gecersiz saat ya da uzun bosluk: oturum yeniden baslar, sure eklenmez
      return;
    }
    totalMs += d;
    currentMs += d;
  }

  function get() {
    return { totalMs, currentMs, online };
  }

  return { tick, get };
}

module.exports = { fmtDuration, createSessionCore, GAP_MAX_MS };
