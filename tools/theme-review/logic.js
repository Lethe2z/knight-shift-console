'use strict';
// Tema inceleme aracı: saf mantık (pencere, ağ ve dosya işi yok). Testler: test/theme-review.test.js.
// Çalıştır: node --test test/theme-review.test.js  (worktree kökünden)
const YT = require('../../src/shared/yt-utils');

// Her temada sırayla gezilen ekranlar. 'sohbet' panel, 'ayarlar' pencere olarak açılır (ve kapatılır).
const EKRANLAR = Object.freeze([
  Object.freeze({ id: 'konsol', ad: 'Konsol' }),
  Object.freeze({ id: 'muzik', ad: 'Müzik' }),
  Object.freeze({ id: 'tarayici', ad: 'Tarayıcı' }),
  Object.freeze({ id: 'vitrin', ad: 'Vitrin' }),
  Object.freeze({ id: 'profil', ad: 'Profil' }),
  Object.freeze({ id: 'sohbet', ad: 'Sohbet' }),
  Object.freeze({ id: 'ayarlar', ad: 'Ayarlar' }),
]);

const NOT_MAX = 5000;
const URL_MAX = 2000;

// Komut satırı argümanlarını tema kimliklerine çevirir.
// Argüman yoksa tüm bilinen temalar seçilir. Bilinmeyen kimlikler `atlanan` listesine girer.
// Dönen `ids` boş olabilir (hiçbiri geçerli değilse çağıran çıkış kodu 3 kullanır).
function temaSecimi(args, bilinenIdler) {
  const bilinen = Array.isArray(bilinenIdler) ? bilinenIdler.slice() : [];
  const girdi = Array.isArray(args) ? args.map((a) => String(a).trim()).filter((a) => a.length > 0) : [];
  if (girdi.length === 0) return { ids: bilinen, atlanan: [] };
  const ids = [];
  const atlanan = [];
  for (const id of girdi) {
    if (!bilinen.includes(id)) { atlanan.push(id); continue; }
    if (!ids.includes(id)) ids.push(id);
  }
  return { ids, atlanan };
}

// Müzik adresi doğrulaması. Boş kabul edilir (tema müziği yok). Yalnız https; YouTube adresi
// yt-utils.parseYouTube'dan geçmelidir. Geçersizse ok=false ve hata metni döner; kaydedilmez.
function muzikDogrula(raw) {
  const s = raw == null ? '' : String(raw).trim();
  if (s === '') return { ok: true, deger: '' };
  if (s.length > URL_MAX) return { ok: false, hata: 'Adres çok uzun.' };
  let u;
  try { u = new URL(s); } catch (e) { return { ok: false, hata: 'Geçerli bir https adresi değil.' }; }
  if (u.protocol !== 'https:') return { ok: false, hata: 'Yalnızca https adresleri kabul edilir.' };
  if (u.username || u.password) return { ok: false, hata: 'Adreste kullanıcı bilgisi olamaz.' };
  if (YT.isYouTubeUrl(s) && !YT.parseYouTube(s)) {
    return { ok: false, hata: 'YouTube bağlantısı tanınmadı (video ya da liste gerekli).' };
  }
  return { ok: true, deger: s };
}

// Not: metin olarak alınır, kenar boşlukları atılır, en çok NOT_MAX karakter tutulur.
function notDogrula(raw) {
  const s = raw == null ? '' : String(raw).trim();
  return s.length > NOT_MAX ? s.slice(0, NOT_MAX) : s;
}

// Müzik adresinin ana makinesi (Dene için izin listesine eklenir); https dışı ya da geçersizse null.
function muzikHost(raw) {
  try {
    const u = new URL(String(raw).trim());
    return u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch (e) {
    return null;
  }
}

// Önceki cevap dosyasını okur. Bozuk ya da farklı sürümlü dosya boş sayılır (üzerine yazılır).
function cevapOku(metin) {
  const bos = () => ({ v: 1, zaman: '', uygulandi: false, temalar: {} });
  let o;
  try { o = JSON.parse(String(metin)); } catch (e) { return bos(); }
  if (!o || typeof o !== 'object' || o.v !== 1 || !o.temalar || typeof o.temalar !== 'object') return bos();
  const temalar = {};
  for (const id of Object.keys(o.temalar)) {
    const c = o.temalar[id];
    if (!c || typeof c !== 'object') continue;
    temalar[id] = {
      muzikUrl: typeof c.muzikUrl === 'string' ? c.muzikUrl : '',
      not: typeof c.not === 'string' ? c.not : '',
    };
  }
  return { v: 1, zaman: typeof o.zaman === 'string' ? o.zaman : '', uygulandi: o.uygulandi === true, temalar };
}

// Dosya gövdesi. `cevaplar` oturumda bilinen tüm temaları taşır (önceki dosya ile birleşmiş),
// dolayısıyla verilmeyen temalar korunur.
function cevapDosyasi(cevaplar, uygulandi, zaman) {
  const temalar = {};
  for (const id of Object.keys(cevaplar || {})) {
    const c = cevaplar[id] || {};
    temalar[id] = { muzikUrl: String(c.muzikUrl || ''), not: String(c.not || '') };
  }
  return { v: 1, zaman: String(zaman), uygulandi: uygulandi === true, temalar };
}

// Ekran değişince kapatılacak katmanlar: sohbet paneli ve ayarlar penceresi yalnız kendi ekranlarında açık kalır.
function kapatilacakEkranlar(oncekiId, yeniId) {
  const katmanlar = ['sohbet', 'ayarlar'];
  return katmanlar.filter((k) => k === oncekiId && k !== yeniId);
}

// Panelin tema listesi: müzik adresi ya da notu olan temalar `dolu` sayılır.
function temaListesi(ids, adlar, cevaplar) {
  return ids.map((id) => {
    const c = (cevaplar && cevaplar[id]) || {};
    return { id, ad: (adlar && adlar[id]) || id, dolu: !!(c.muzikUrl || c.not) };
  });
}

// İndeksi [0, n-1] aralığına kıstırır.
function sinirla(i, n) {
  if (n <= 0) return 0;
  return Math.min(Math.max(0, i), n - 1);
}

module.exports = {
  EKRANLAR, NOT_MAX, URL_MAX,
  temaSecimi, muzikDogrula, notDogrula, muzikHost,
  cevapOku, cevapDosyasi, kapatilacakEkranlar, temaListesi, sinirla,
};
