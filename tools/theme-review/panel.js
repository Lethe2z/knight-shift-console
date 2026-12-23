'use strict';
// Tema inceleme kontrol paneli. Metinler textContent ile yazılır; durum ana süreçten gelir.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = {
    ilerleme: $('ilerleme'), temaAd: $('temaAd'), ekranAd: $('ekranAd'),
    geri: $('geri'), ileri: $('ileri'), muzik: $('muzik'), dene: $('dene'), not: $('not'),
    uyari: $('uyari'), temaSec: $('temaSec'), temaGeri: $('temaGeri'), temaIleri: $('temaIleri'), tamam: $('tamam'), uygula: $('uygula'),
  };
  let gosterilenTema = null; // alanlar yalnız tema değişince yeniden doldurulur (yazarken üzerine yazılmasın)
  let zamanlayici = null;
  let mesgul = false;

  const girdi = () => ({ muzikUrl: el.muzik.value, not: el.not.value });

  // Tema listesi: müziği ya da notu girilmiş temalar ✓ ile işaretlenir.
  function listeCiz(s) {
    if (el.temaSec.options.length !== s.temalar.length) {
      el.temaSec.replaceChildren(...s.temalar.map((t) => {
        const o = document.createElement('option');
        o.value = t.id;
        return o;
      }));
    }
    s.temalar.forEach((t, i) => {
      const metin = (t.dolu ? '✓ ' : '') + t.ad;
      if (el.temaSec.options[i].textContent !== metin) el.temaSec.options[i].textContent = metin;
    });
    el.temaSec.value = s.temaId; // geçiş reddedildiyse seçim eski temaya döner
    el.temaGeri.disabled = s.temaIdx === 0;
    el.temaIleri.disabled = s.temaIdx >= s.temaSayisi - 1;
  }

  function ciz(s) {
    el.ilerleme.textContent = 'Tema ' + (s.temaIdx + 1) + '/' + s.temaSayisi;
    el.temaAd.textContent = s.temaAd + ' (' + s.temaId + ')';
    el.ekranAd.textContent = 'Ekran ' + (s.ekranIdx + 1) + '/' + s.ekranSayisi + ': ' + s.ekranAd;
    if (s.temaId !== gosterilenTema) {
      gosterilenTema = s.temaId;
      el.muzik.value = s.cevap.muzikUrl;
      el.not.value = s.cevap.not;
    }
    el.uyari.textContent = s.uyari || '';
    el.geri.disabled = s.ekranIdx === 0;
    el.ileri.disabled = s.ekranIdx >= s.ekranSayisi - 1;
    listeCiz(s);
    el.uygula.textContent = s.uygulandi ? 'Uygulandı · Uygula (yeniden)' : 'Uygula';
  }

  function hata(err) {
    el.uyari.textContent = 'Hata: ' + (err && err.message ? err.message : err);
  }

  // Ana süreç çağrısı: meşgulken ikinci tıklama yok sayılır; sonuç çizilir.
  async function cagri(fn) {
    if (mesgul) return;
    mesgul = true;
    try {
      if (zamanlayici) { clearTimeout(zamanlayici); zamanlayici = null; }
      const s = await fn(girdi());
      ciz(s);
    } catch (err) {
      hata(err);
    } finally {
      mesgul = false;
    }
  }

  // Yazarken: 400 ms sonra taslak olarak kaydet (uygulandi:false). Alanlar üzerine yazılmaz.
  function taslakPlanla() {
    if (zamanlayici) clearTimeout(zamanlayici);
    zamanlayici = setTimeout(async () => {
      zamanlayici = null;
      try {
        const s = await window.temaInceleme.taslak(girdi());
        el.uyari.textContent = s.uyari || '';
      } catch (err) {
        hata(err);
      }
    }, 400);
  }

  el.muzik.addEventListener('input', taslakPlanla);
  el.not.addEventListener('input', taslakPlanla);
  el.geri.addEventListener('click', () => cagri(window.temaInceleme.ekranGeri));
  el.ileri.addEventListener('click', () => cagri(window.temaInceleme.ekranIleri));
  el.dene.addEventListener('click', () => cagri(window.temaInceleme.dene));
  const temayaGec = (hedef) => cagri((g) => window.temaInceleme.temaSec({ ...g, hedef }));
  const komsuTema = (fark) => {
    const o = el.temaSec.options[el.temaSec.selectedIndex + fark];
    if (o) temayaGec(o.value);
  };
  el.temaSec.addEventListener('change', () => {
    if (mesgul) { el.temaSec.value = gosterilenTema; return; }
    temayaGec(el.temaSec.value);
  });
  el.temaGeri.addEventListener('click', () => komsuTema(-1));
  el.temaIleri.addEventListener('click', () => komsuTema(1));
  el.tamam.addEventListener('click', () => cagri(window.temaInceleme.tamam));
  el.uygula.addEventListener('click', async () => {
    el.uygula.disabled = true;
    await cagri(window.temaInceleme.uygula);
    el.uygula.disabled = false;
  });

  // Kapanırken son yazı: bekleyen zamanlayıcıyı iptal et, mevcut alanları eşzamanlı kaydet.
  window.addEventListener('beforeunload', () => {
    if (zamanlayici) { clearTimeout(zamanlayici); zamanlayici = null; }
    try { window.temaInceleme.taslakSync(girdi()); } catch (err) { /* kapanıyor */ }
  });

  cagri(window.temaInceleme.hazir);
})();
