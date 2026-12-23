'use strict';
// Tema inceleme aracı (yalnız geliştirici; uygulamanın parçası DEĞİL).
// Uygulamayı GEÇİCİ bir profille açar (gerçek userData'ya dokunmaz), temaları sırayla gezdirir;
// her tema için müzik adresi ve not toplar. Sohbet/Lobi/ağ bağlantısı yok: istekler süzülür.
// Çıkış kodları: 0 Uygula · 2 yarım kaldı / pencere kapandı · 3 geçerli tema yok · 1 hata.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, ipcMain, session, screen } = require('electron');
const M = require('./mantik');

const ARAC = __dirname;
const UYGULAMA = path.resolve(ARAC, '..', '..');
const CEVAP_YOLU = process.env.TEMA_INCELE_CEVAP
  ? path.resolve(process.env.TEMA_INCELE_CEVAP)
  : path.join(ARAC, 'cevaplar.json');

// 1) Gerçek profili korumak için userData geçici klasöre alınır; uygulama modülü YÜKLENMEDEN önce.
const GECICI = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-tema-inceleme-'));
app.setPath('userData', GECICI);
// Sohbet: çevrimdışı + hatırla. Açılışta "çevrimiçi durum" penceresi çıkmaz, bağlantı kurulmaz.
fs.writeFileSync(
  path.join(GECICI, 'chat-prefs.json'),
  JSON.stringify({ v: 1, presence: 'offline', remember: true, shareSession: false, shareMusic: false }),
  'utf8'
);
// Çıkışta geçici profili silmek için ayrık bir süreç: app.exit süreci hemen kapattığı için
// Electron'un kendi kapanışından sonra (dosya kilitleri bırakıldıktan sonra) yeniden deneyerek siler.
function geciciSilIcinSurec(dizin) {
  const kod = "setTimeout(() => { try { require('fs').rmSync(process.argv[1], { recursive: true, force: true, maxRetries: 20, retryDelay: 300 }); } catch (e) {} }, 2000);";
  require('child_process').spawn(process.execPath, ['-e', kod, dizin], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
  }).unref();
}

// Önceki cevap dosyası (BOM'lu olsa da okunur).
let cevaplar = {};
try {
  cevaplar = M.cevapOku(fs.readFileSync(CEVAP_YOLU, 'utf8').replace(/^\uFEFF/, '')).temalar;
} catch (e) { /* dosya yok: boş başla */ }

const durum = {
  ids: [],
  adlar: {},
  temaIdx: 0,
  ekranIdx: 0,
  uyari: '',
  uygulandi: false,
  bitti: false,
  appWin: null,
  panel: null,
  panelHazir: false,
  dinamikHost: new Set(),
  engellenen: new Set(),
};

// ---- Ağ süzgeci: yalnız YouTube (müzik) ve "Dene" ile denenen https ses adresinin ana makinesi. ----
const IZINLI_HOST = ['youtube.com', 'youtube-nocookie.com', 'ytimg.com', 'googlevideo.com', 'ggpht.com'];
function hostIzinli(host) {
  const h = String(host).toLowerCase();
  return IZINLI_HOST.concat([...durum.dinamikHost]).some((d) => h === d || h.endsWith('.' + d));
}
function trafikSuzgeci(ses) {
  ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.webRequest.onBeforeRequest((ayrinti, cb) => {
    let u;
    try { u = new URL(ayrinti.url); } catch (e) { return cb({ cancel: true }); }
    if (['file:', 'data:', 'blob:', 'devtools:'].includes(u.protocol)) return cb({});
    if (u.protocol === 'https:' && hostIzinli(u.hostname)) return cb({});
    durum.engellenen.add(u.protocol + '//' + u.hostname);
    return cb({ cancel: true });
  });
}

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (kod) => {
  if (!durum.appWin || durum.appWin.isDestroyed()) throw new Error('Uygulama penceresi yok');
  return durum.appWin.webContents.executeJavaScript(kod);
};
const simdi = () => durum.ids[durum.temaIdx];

// ---- Cevap dosyası: atomik yazım, BOM'suz UTF-8. ----
function kaydet(uygulandi) {
  const metin = JSON.stringify(M.cevapDosyasi(cevaplar, uygulandi, new Date().toISOString()), null, 2) + '\n';
  fs.mkdirSync(path.dirname(CEVAP_YOLU), { recursive: true });
  const gecici = CEVAP_YOLU + '.' + process.pid + '.tmp';
  fs.writeFileSync(gecici, metin, 'utf8');
  fs.renameSync(gecici, CEVAP_YOLU);
}

// Son çıkış: cevapları yaz, pencereleri kapat, kodla çık. Bir kez çalışır.
function bitir(kod) {
  if (durum.bitti) return;
  durum.bitti = true;
  // Geçerli tema yoksa (kod 3) cevap dosyasına dokunulmaz.
  if (kod !== 3) {
    try {
      kaydet(durum.uygulandi);
    } catch (e) {
      console.error('[tema-incele] cevaplar yazılamadı: ' + e.message);
    }
  }
  const engel = [...durum.engellenen];
  if (engel.length) console.log('[tema-incele] engellenen istekler (' + engel.length + '): ' + engel.slice(0, 8).join(', '));
  console.log('[tema-incele] cevaplar: ' + (kod === 3 ? '(yazılmadı)' : CEVAP_YOLU) + ' · çıkış kodu ' + kod);
  geciciSilIcinSurec(GECICI);
  app.exit(kod);
}

// ---- Uygulama penceresi tespiti ----
// Kullanici yanda oyun oynayabilir: pencereler SOL ekrana acilir ve odak/fare asla alinmaz.
function solAlan() {
  return screen.getAllDisplays().slice().sort((a, b) => a.bounds.x - b.bounds.x)[0].workArea;
}
function solaAl(w, x, genislik) {
  const a = solAlan();
  w.setBounds({ x: a.x + x, y: a.y, width: Math.min(genislik, a.width - x), height: a.height });
}
function odakAlmaz(w) {
  w.show = () => { solaAl(w, 0, solAlan().width - 440); w.showInactive(); };
  w.focus = () => {};
  w.moveTop = () => {};
  w.maximize = () => {};
}

app.on('browser-window-created', (_e, w) => {
  odakAlmaz(w);
  w.webContents.on('did-finish-load', () => {
    if (durum.appWin || !/index\.html$/i.test(w.webContents.getURL())) return;
    durum.appWin = w;
    w.on('closed', () => { durum.appWin = null; bitir(2); });
    uygulamaHazirla(w).catch((err) => {
      console.error('[tema-incele] hata: ' + (err && err.message ? err.message : err));
      bitir(1);
    });
  });
});
app.on('will-quit', (e) => {
  // Uygulamanın kendi "pencere kapanınca çık" davranışı çıkış kodunu ezmesin.
  e.preventDefault();
  bitir(2);
});

// ---- Ekran (sekme/katman) komutları: uygulama DOM'u üzerinden. ----
const SEKME = { konsol: 'console', muzik: 'music', tarayici: 'browser', vitrin: 'vitrin', profil: 'profil' };
function ekranAcJs(id) {
  if (SEKME[id]) {
    return `(() => { const t = document.querySelector('.tab[data-tab="${SEKME[id]}"]'); if (!t) return false; t.click(); return true; })()`;
  }
  if (id === 'sohbet') {
    // Sohbet paneli Konsol sekmesinin içindedir: önce Konsol'a geç, sonra paneli aç.
    return `(() => { const t = document.querySelector('.tab[data-tab="console"]'); if (!t) return false; t.click(); const b = document.getElementById('chatBtn'); if (!b) return false; if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()`;
  }
  if (id === 'ayarlar') {
    return `(() => { const b = document.getElementById('settingsBtn'); const m = document.getElementById('settingsModal'); if (!b) return false; if (!m || m.hidden) b.click(); return true; })()`;
  }
  throw new Error('Bilinmeyen ekran: ' + id);
}
function katmanKapatJs(id) {
  if (id === 'sohbet') {
    return `(() => { const b = document.getElementById('chatBtn'); if (b && b.getAttribute('aria-expanded') === 'true') b.click(); return true; })()`;
  }
  if (id === 'ayarlar') {
    return `(() => { const m = document.getElementById('settingsModal'); if (m && !m.hidden) { const k = [...m.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Kapat'); if (k) k.click(); } return true; })()`;
  }
  return 'true';
}
async function katmanlariKapat(oncekiId, yeniId) {
  for (const k of M.kapatilacakEkranlar(oncekiId, yeniId)) {
    await js(katmanKapatJs(k));
    await bekle(250);
  }
}
const ekranId = () => M.EKRANLAR[durum.ekranIdx].id;

async function ekranGec(yeniIdx) {
  const hedef = M.sinirla(yeniIdx, M.EKRANLAR.length);
  const yeniId = M.EKRANLAR[hedef].id;
  await katmanlariKapat(ekranId(), yeniId);
  durum.ekranIdx = hedef;
  const ok = await js(ekranAcJs(yeniId));
  if (!ok) durum.uyari = 'Ekran açılamadı: ' + yeniId;
  await bekle(350);
}

// Tema seç: önceki ekranın katmanları kapanır, tema uygulanır, ilk ekrana (konsol) dönülür.
async function temaGec(idx) {
  const hedef = M.sinirla(idx, durum.ids.length);
  await katmanlariKapat(ekranId(), 'konsol');
  durum.temaIdx = hedef;
  durum.ekranIdx = 0;
  const id = simdi();
  const ok = await js(`(() => { return window.Themes.apply(${JSON.stringify(id)}); })()`);
  if (!ok) durum.uyari = 'Tema uygulanamadı: ' + id;
  await js(ekranAcJs('konsol'));
  await bekle(400);
}

// ---- Panel durumu ve giriş işleme ----
function durumGoster() {
  const id = simdi();
  const c = cevaplar[id] || { muzikUrl: '', not: '' };
  return {
    temaIdx: durum.temaIdx,
    temaSayisi: durum.ids.length,
    temalar: M.temaListesi(durum.ids, durum.adlar, cevaplar),
    temaId: id,
    temaAd: durum.adlar[id] || id,
    ekranIdx: durum.ekranIdx,
    ekranSayisi: M.EKRANLAR.length,
    ekranAd: M.EKRANLAR[durum.ekranIdx].ad,
    cevap: { muzikUrl: c.muzikUrl || '', not: c.not || '' },
    uyari: durum.uyari,
    uygulandi: durum.uygulandi,
    son: durum.temaIdx === durum.ids.length - 1,
  };
}

// Girdiyi kaydeder. Not her zaman; müzik adresi yalnız geçerliyse (geçersizse öncekisi korunur).
// Dönen: müzik adresi geçerli miydi.
function taslakIsle(girdi) {
  const id = simdi();
  const onceki = cevaplar[id] || { muzikUrl: '', not: '' };
  const m = M.muzikDogrula(girdi && girdi.muzikUrl);
  const not = M.notDogrula(girdi && girdi.not);
  cevaplar[id] = { muzikUrl: m.ok ? m.deger : onceki.muzikUrl, not };
  if (!m.ok) durum.uyari = 'Müzik adresi kaydedilmedi: ' + m.hata;
  else durum.uyari = '';
  return m.ok;
}

async function tamamIsle(girdi) {
  const m = M.muzikDogrula(girdi && girdi.muzikUrl);
  if (!m.ok) { durum.uyari = 'Müzik adresi kaydedilmedi: ' + m.hata; return; }
  cevaplar[simdi()] = { muzikUrl: m.deger, not: M.notDogrula(girdi && girdi.not) };
  kaydet(false);
  durum.uyari = '';
  if (durum.temaIdx + 1 < durum.ids.length) {
    await temaGec(durum.temaIdx + 1);
  } else {
    durum.uyari = 'Son tema da tamamlandı. Kaydetmek için "Uygula" düğmesine basın.';
  }
}

// Listeden ya da oklarla doğrudan geçiş: önce o anki temanın yazıları kaydedilir.
async function temaSecIsle(girdi) {
  const hedef = durum.ids.indexOf(girdi && girdi.hedef);
  if (hedef < 0 || hedef === durum.temaIdx) return;
  if (!taslakIsle(girdi)) return; // geçersiz adres: tema değişmez
  kaydet(false);
  await temaGec(hedef);
}

async function deneIsle(girdi) {
  const m = M.muzikDogrula(girdi && girdi.muzikUrl);
  if (!m.ok) { durum.uyari = m.hata; return; }
  if (!m.deger) { durum.uyari = 'Dene için bir https adresi yaz.'; return; }
  const host = M.muzikHost(m.deger);
  if (host) durum.dinamikHost.add(host);
  const ok = await js(`(() => { const i = document.getElementById('urlInput'); const b = document.getElementById('urlPlay'); if (!i || !b) return false; i.value = ${JSON.stringify(m.deger)}; b.click(); return true; })()`);
  durum.uyari = ok ? 'Dene: adres uygulamanın oynatıcısında çalındı (listeye eklenmedi).' : 'Oynatıcı bulunamadı.';
}

function uygulaIsle(girdi) {
  const m = M.muzikDogrula(girdi && girdi.muzikUrl);
  if (!m.ok) { durum.uyari = 'Müzik adresi kaydedilmedi: ' + m.hata; return false; }
  cevaplar[simdi()] = { muzikUrl: m.deger, not: M.notDogrula(girdi && girdi.not) };
  durum.uygulandi = true;
  kaydet(true);
  bitir(0);
  return true;
}

// Panel IPC: yalnız kendi panel penceresinden gelen istekler kabul edilir.
function panelHandle(kanal, islev) {
  ipcMain.handle(kanal, async (e, girdi) => {
    if (!durum.panel || e.sender !== durum.panel.webContents) throw new Error('Yetkisiz gönderici');
    await islev(girdi);
    return durumGoster();
  });
}
function panelKurulum() {
  panelHandle('tema:hazir', async () => {});
  panelHandle('tema:taslak', async (g) => { taslakIsle(g); kaydet(false); });
  // Pencere kapanırken (beforeunload) son taslak: eşzamanlı çağrı, yanıt beklenmeden kaydedilir.
  ipcMain.on('tema:taslakSync', (e, g) => {
    if (durum.panel && e.sender === durum.panel.webContents && !durum.bitti) {
      taslakIsle(g);
      kaydet(false);
    }
    e.returnValue = true;
  });
  panelHandle('tema:tamam', async (g) => { await tamamIsle(g); });
  panelHandle('tema:temaSec', async (g) => { await temaSecIsle(g); });
  panelHandle('tema:ekranGeri', async (g) => { taslakIsle(g); await ekranGec(durum.ekranIdx - 1); });
  panelHandle('tema:ekranIleri', async (g) => { taslakIsle(g); await ekranGec(durum.ekranIdx + 1); });
  panelHandle('tema:dene', async (g) => { await deneIsle(g); });
  ipcMain.handle('tema:uygula', async (e, girdi) => {
    if (!durum.panel || e.sender !== durum.panel.webContents) throw new Error('Yetkisiz gönderici');
    uygulaIsle(girdi);
    return durumGoster();
  });
}

function panelAc(w) {
  const b = w.getBounds();
  durum.panel = new BrowserWindow({
    width: 440,
    height: Math.max(640, b.height),
    x: b.x + b.width + 8,
    y: b.y,
    title: 'Tema inceleme · kontrol',
    autoHideMenuBar: true,
    backgroundColor: '#15131c',
    show: false,
    webPreferences: {
      preload: path.join(ARAC, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  });
  durum.panel.once('ready-to-show', () => {
    const a = solAlan();
    solaAl(durum.panel, a.width - 440, 440);
    durum.panel.showInactive();
  });
  durum.panel.on('closed', () => { durum.panel = null; bitir(2); });
  durum.panel.webContents.on('did-finish-load', () => { durum.panelHazir = true; });
  durum.panel.loadFile(path.join(ARAC, 'panel.html'));
}

// ---- Doğrulama kancaları (yalnız env ile) ----
async function ekranGoruntusu(klasor) {
  fs.mkdirSync(klasor, { recursive: true });
  durum.appWin.showInactive();
  durum.appWin.webContents.invalidate();
  await bekle(900);
  const a = await durum.appWin.webContents.capturePage();
  fs.writeFileSync(path.join(klasor, 'uygulama.png'), a.toPNG());
  const p = await durum.panel.webContents.capturePage();
  fs.writeFileSync(path.join(klasor, 'panel.png'), p.toPNG());
}
async function otoTest() {
  // Test adresi: gerçek şarkı değil, yalnız doğrulamayı sınamak için sahte https adresi.
  // TEMA_INCELE_OTOTEST=gecersiz: http adresi; Tamam uyarı verip kaydetmeden kalmalı.
  const gecersiz = process.env.TEMA_INCELE_OTOTEST === 'gecersiz';
  const girdi = gecersiz
    ? { muzikUrl: 'http://example.com/tema-test.mp3', not: 'Geçersiz adres denemesi' }
    : { muzikUrl: 'https://example.com/tema-test.mp3', not: 'Otomatik test notu' };
  await durum.panel.webContents.executeJavaScript(`(() => {
    document.getElementById('muzik').value = ${JSON.stringify(girdi.muzikUrl)};
    document.getElementById('muzik').dispatchEvent(new Event('input'));
    document.getElementById('not').value = ${JSON.stringify(girdi.not)};
    document.getElementById('not').dispatchEvent(new Event('input'));
    document.getElementById('tamam').click();
  })()`);
  await bekle(1200);
  if (gecersiz) {
    const uyari = await durum.panel.webContents.executeJavaScript(`document.getElementById('uyari').textContent`);
    console.log('[tema-incele] test uyarısı: ' + uyari);
    bitir(2);
    return;
  }
  await durum.panel.webContents.executeJavaScript(`document.getElementById('uygula').click()`);
}

// ---- Kurulum: uygulama penceresi hazır olunca ----
async function uygulamaHazirla(w) {
  let hazir = false;
  for (let i = 0; i < 60 && !hazir; i++) {
    hazir = await w.webContents.executeJavaScript(
      '!!(window.Themes && Array.isArray(window.Themes.list) && document.getElementById("tab-console"))'
    );
    if (!hazir) await bekle(500);
  }
  if (!hazir) throw new Error('Uygulama arayüzü 30 sn içinde hazır olmadı');

  const liste = await w.webContents.executeJavaScript('window.Themes.list.map((t) => ({ id: t.id, name: t.name }))');
  const bilinen = liste.map((t) => t.id);
  liste.forEach((t) => { durum.adlar[t.id] = t.name; });
  const secim = M.temaSecimi(process.argv.slice(2), bilinen);
  secim.atlanan.forEach((id) => console.warn('[tema-incele] bilinmeyen tema atlandı: ' + id));
  if (secim.ids.length === 0) {
    console.error('[tema-incele] geçerli tema yok. Kullanılabilir kimlikler: ' + bilinen.join(', '));
    bitir(3);
    return;
  }
  durum.ids = secim.ids;
  // Önceki cevaplar: panelde hazır gelir (verilmeyen temalar dosyada korunur).
  panelKurulum();
  panelAc(w);
  await temaGec(0);
  await waitPanel();

  if (process.env.TEMA_INCELE_OTOTEST === 'gez') {
    await gezTest();
    bitir(2);
    return;
  }
  const shot = process.env.TEMA_INCELE_SHOT;
  if (shot) {
    await ekranGoruntusu(path.resolve(shot));
    bitir(2);
    return;
  }
  if (process.env.TEMA_INCELE_OTOTEST === '1' || process.env.TEMA_INCELE_OTOTEST === 'gecersiz') {
    await otoTest();
  }
}

// TEMA_INCELE_OTOTEST=gez: iki tema (miami, ghetto) için 7 ekranı Ileri ile gezer, her adımda
// ekran görüntüsü ve durum (tema, sekme, sohbet/ayarlar açık mı) alır; bir Geri, Tamam, Önceki tema.
// Görüntüler TEMA_INCELE_SHOT klasörüne (yoksa araclar/tema-inceleme/gez-goruntu) yazılır.
async function gezTest() {
  const dir = path.resolve(process.env.TEMA_INCELE_SHOT || path.join(ARAC, 'gez-goruntu'));
  fs.mkdirSync(dir, { recursive: true });
  const rapor = [];
  const adim = async (ad) => {
    // Pencere gösterilmezse/örtülürse Chromium çizmez ve capturePage eski kareyi döner: yeniden çizdir.
    durum.appWin.showInactive();
    durum.appWin.webContents.invalidate();
    await bekle(900);
    const img = await durum.appWin.webContents.capturePage();
    fs.writeFileSync(path.join(dir, ad + '.png'), img.toPNG());
    const d = await durumOku();
    rapor.push(Object.assign({ adim: ad, ekranIdx: durum.ekranIdx, temaIdx: durum.temaIdx }, d));
    console.log('[tema-incele] gez: ' + ad + ' ' + JSON.stringify(d));
  };
  const t1 = durum.ids[0];
  const t2 = durum.ids[1];
  await adim(t1 + '-konsol');
  for (let i = 1; i < M.EKRANLAR.length; i++) {
    await ekranGec(i);
    await adim(t1 + '-' + M.EKRANLAR[i].id);
  }
  // Bir kez Geri: ayarlar -> sohbet (ayarlar kapanmalı, sohbet açılmalı).
  await ekranGec(durum.ekranIdx - 1);
  await adim(t1 + '-geri-' + M.EKRANLAR[durum.ekranIdx].id);
  // Dene (YouTube): müzik ekranına dönüp oynatıcı isteği; engellenen hostlar günlüğe düşer.
  await ekranGec(1);
  await deneIsle({ muzikUrl: 'https://www.youtube.com/watch?v=testvid_123' });
  await bekle(4000);
  await adim(t1 + '-dene');
  console.log('[tema-incele] gez: engellenen hostlar: ' + JSON.stringify([...durum.engellenen]));
  // Tamam: ikinci tema; Önceki tema: geri.
  await tamamIsle({ muzikUrl: '', not: 'gez' });
  await adim(t2 + '-konsol');
  await temaSecIsle({ muzikUrl: '', not: '', hedef: t1 });
  await adim(t1 + '-onceki');
  fs.writeFileSync(path.join(dir, 'gez-rapor.json'), JSON.stringify({ engellenen: [...durum.engellenen], adimlar: rapor }, null, 2));
}

// Açık katmanlar ve tema için kısa durum okuma (test/raporlama).
async function durumOku() {
  return js(`(() => {
    const aktif = document.querySelector('.tab.active');
    const m = document.getElementById('settingsModal');
    return {
      tema: document.documentElement.dataset.theme || null,
      sekme: aktif ? aktif.dataset.tab : null,
      sohbetAcik: document.getElementById('chatBtn').getAttribute('aria-expanded') === 'true',
      sohbetPaneliGorunur: !document.getElementById('chatPanel').hidden,
      ayarlarAcik: !!m && !m.hidden,
    };
  })()`);
}

async function waitPanel() {
  for (let i = 0; i < 40 && !durum.panelHazir; i++) await bekle(100);
  await bekle(400);
}

// Süzgeç, uygulama ana modülü (../../main.js) yüklenmeden önce kurulur: ilk pencere de süzülür.
app.whenReady().then(() => trafikSuzgeci(session.defaultSession));
app.on('session-created', (ses) => trafikSuzgeci(ses));

require(path.join(UYGULAMA, 'main.js'));
