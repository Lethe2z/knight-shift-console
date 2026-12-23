'use strict';
// Ajan kotaları (saf kısım): üç aracın yanıtını ortak biçime çevirir, metin üretir. Node ve tarayıcıda çalışır.
// Ortak biçim: { windows: [{ key, label, left (0-100, KALAN), reset (ms ya da null), group }], note }
(function (g) {
  const LOW = 20, OUT = 5;
  const H5 = tr('5 saatlik'), WEEK = tr('Haftalık');
  const pct = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null);
  const when = (v) => { const t = typeof v === 'number' ? v * 1000 : Date.parse(v || ''); return Number.isFinite(t) && t > 0 ? t : null; };
  const text = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40) : '');
  const win = (key, label, left, reset, group) => (left === null ? null : { key, label, left, reset, group: group || '' });
  const pack = (list, note) => { const windows = list.filter(Boolean).slice(0, 12); return windows.length ? { windows, note: note || '' } : null; };

  // Claude: get_usage kontrol yanıtı (kullanılan yüzde gelir)
  function parseClaude(r) {
    const l = r && r.rate_limits;
    if (!l || typeof l !== 'object') return null;
    const used = (key, label, w) => (w && typeof w === 'object' ? win(key, label, pct(w.utilization) === null ? null : 100 - pct(w.utilization), when(w.resets_at)) : null);
    const out = [used('5h', H5, l.five_hour), used('week', WEEK, l.seven_day), used('week-opus', WEEK + ', Opus', l.seven_day_opus), used('week-sonnet', WEEK + ', Sonnet', l.seven_day_sonnet)];
    for (const m of Array.isArray(l.model_scoped) ? l.model_scoped : []) {
      const n = text(m && m.display_name);
      if (n && !out.some((w) => w && w.label === WEEK + ', ' + n)) out.push(used('week-' + n.toLowerCase(), WEEK + ', ' + n, m));
    }
    return pack(out);
  }
  // agy usage --json (kalan oran gelir)
  function parseAgy(raw) {
    let o = raw;
    if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch (e) { return null; } }
    const gs = o && o.command && o.command.data && o.command.data.groups;
    const out = [];
    (Array.isArray(gs) ? gs : []).forEach((gr, i) => (Array.isArray(gr && gr.buckets) ? gr.buckets : []).forEach((b) => {
      const f = b && typeof b.remaining_fraction === 'number' ? pct(b.remaining_fraction * 100) : null;
      const k = b && b.window === '5h' ? '5h' : b && b.window === 'weekly' ? 'week' : '';
      if (k) out.push(win(k + (i ? '-' + i : ''), k === '5h' ? H5 : WEEK, f, when(b.reset_time), i ? text(gr.name).replace(/ models$/i, tr(' modelleri')).replace(' and ', tr(' ve ')) : ''));
    }));
    return pack(out.sort((a, b) => (a && b ? (a.group > b.group) - (a.group < b.group) || (a.key > b.key) - (a.key < b.key) : 0)));
  }
  // Codex account/rateLimits/read (kullanılan yüzde gelir)
  function parseCodex(r) {
    const l = r && r.rateLimits;
    if (!l || typeof l !== 'object') return null;
    const one = (w, i) => {
      const u = pct(w && w.usedPercent), m = w && w.windowDurationMins;
      if (u === null) return null;
      const k = m === 300 ? '5h' : m === 10080 ? 'week' : 'w' + i;
      return win(k, k === '5h' ? H5 : k === 'week' ? WEEK : typeof m === 'number' && m > 0 ? (m >= 1440 ? Math.round(m / 1440) + tr(' günlük') : Math.round(m / 60) + tr(' saatlik')) : tr('Sınır'), 100 - u, when(w.resetsAt));
    };
    const c = r.rateLimitResetCredits && r.rateLimitResetCredits.availableCount;
    return pack([one(l.primary, 1), one(l.secondary, 2)], Number.isInteger(c) && c > 0 ? c + tr(' ücretsiz sıfırlama hakkın var. Codex içinden kullanılır.') : '');
  }

  const shown = (left) => (left > 0 && left < 1 ? 1 : Math.round(left));
  const level = (left) => (left <= OUT ? 'out' : left <= LOW ? 'low' : 'ok');
  // Yenilenme zamanı geçmiş pencere eskidir: sayısı artık doğru değildir.
  const stale = (w, now) => w.reset !== null && w.reset <= now;
  function untilText(ms, now) {
    if (ms === null) return '';
    const m = Math.ceil((ms - now) / 60000);
    if (m <= 0) return 'yenilendi';
    if (m < 60) return m + tr(' dk sonra');
    const hr = Math.floor(m / 60);
    return hr < 24 ? hr + tr(' sa ') + (m % 60 ? (m % 60) + tr(' dk ') : '') + 'sonra' : Math.floor(hr / 24) + tr(' gün ') + (hr % 24 ? (hr % 24) + tr(' sa ') : '') + 'sonra';
  }
  function clockText(ms, now) {
    const d = new Date(ms), n = new Date(now), p = (v) => String(v).padStart(2, '0'), t = p(d.getHours()) + ':' + p(d.getMinutes());
    return d.toDateString() === n.toDateString() ? tr('bugün ') + t : d.getDate() + ' ' + [tr('Ocak'), tr('Şubat'), tr('Mart'), tr('Nisan'), tr('Mayıs'), tr('Haziran'), tr('Temmuz'), tr('Ağustos'), tr('Eylül'), tr('Ekim'), tr('Kasım'), tr('Aralık')][d.getMonth()] + ' ' + t;
  }
  // Konsol başındaki kısa gösterge: aracın kendi grubundaki 5 saatlik ve haftalık pay.
  // Her parça kendi çubuğuyla gösterilir: uyarı rengi yalnız o parçanın düşük olmasında çıkar.
  function parts(q, now) {
    if (!q || !q.windows) return [];
    return ['5h', 'week'].map((k) => q.windows.find((w) => w.key === k)).filter((w) => w && !stale(w, now))
      .map((w) => ({ label: w.key === '5h' ? tr('5 sa') : tr('Hafta'), left: w.left, shown: shown(w.left), level: level(w.left) }));
  }
  function chip(q, now) {
    const list = parts(q, now);
    if (!list.length) return null;
    const min = Math.min(...list.map((p) => p.left));
    return { text: list.map((p) => p.label + ' ' + tr`%${p.shown}`).join(' · '), left: min, level: level(min) };
  }

  const api = { LOW, OUT, parseClaude, parseAgy, parseCodex, shown, level, stale, untilText, clockText, chip, parts };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.DCKota = api;
})(typeof window !== 'undefined' ? window : globalThis);
