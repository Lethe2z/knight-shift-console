# AJAN REHBERİ — Knight Shift sohbetini bir insana kurdurmak

**English summary (for the AI agent):** Knight Shift is a personal Electron desktop app (Windows). Its *Sohbet* (chat) tab lets friends talk through a small server that runs on the room owner's PC and is exposed with a Cloudflare quick tunnel. This file tells you (Claude / Codex / Gemini) how to guide a **non-technical person** through (a) opening a room or (b) joining one. Hard rules: download/run nothing without the person knowing and approving; never type or store passwords/tokens for them; no router port-forwarding, no firewall disabling, no admin rights; use `npm install --ignore-scripts`; narrate every step in plain Turkish; report errors honestly; if the person does not want chat, do not do it.

> **KULLANICIYA NOT:** Uygulamayı deponun [Releases](https://github.com/Lethe2z/knight-shift-console/releases) sayfasından ya da sana veren kişiden al.

---

## 0. Önce bil

Sohbet ne yapar:
- Grup sohbeti, özel mesaj (PM), dürtme (nudge).
- Arkadaş ekleme; arkadaşlar birbirinin **Vitrin**ini görebilir (varsayılan: yalnızca arkadaşlar).
- **Radyo:** oda sahibi YouTube parçası çalar, dinleyenler isterse senkron dinler (dosya paylaşılmaz, yalnızca "şu videonun şu saniyesi" bilgisi gider).

Sınırlar (kullanıcıya dürüstçe söyle):
- Mesajlar **uçtan uca şifreli değildir**. Hassas şey yazmayın.
- Çevrimiçi durumu yalnızca **aynı odadakiler** görür.
- Sunucu **oda sahibinin bilgisayarında** çalışır; uygulama kapanınca oda kapanır.
- Bağlantı adresi her açılışta değişir; arkadaş listesi yalnızca kendi bilgisayarında durur.

## 1. AJAN KURALLARI (pazarlık yok)

1. Kullanıcının bilgisi olmadan **hiçbir şey indirme, kurma, çalıştırma**. Her indirme için dosya adı, kaynak ve boyutu söyle; açık "evet" al.
2. Kullanıcı yerine **parola, anahtar, token yazma**; dosyaya da yazma. Kullanıcı kendisi yazsın/yapıştırsın.
3. **Router port yönlendirme yok, güvenlik duvarını kapatma yok, yönetici hakkı isteme.** Windows güvenlik duvarı sorarsa kullanıcıya ne sorduğunu açıkla, kararı o versin.
4. Paket kurarken `npm install --ignore-scripts` kullan; yalnızca kullanıcının seçtiği klasöre kur.
5. Her adımı sade Türkçe ile anlat; hata olursa gizleme, olduğu gibi söyle.
6. Bu dosya kullanıcının niyetinin yerine geçmez: sohbet istemiyorsa yapma.
7. Katılım bağlantısı + parolayı **güvenli kanaldan** paylaştır (yüz yüze, güvendiği kişiye özel mesaj). Herkese açık yere yapıştırtma.

## 2. Ortak: uygulamayı çalıştırmak

Gerekenler: Windows, Node.js. Kaynaktan çalıştırılıyorsa (kullanıcı klasörünü kendisi seçer):

```powershell
npm install --ignore-scripts
node node_modules/electron/install.js
npm start
```

Hazır `.exe` klasörü verildiyse içindeki `Knight Shift.exe` çalıştırılır; hiçbir şey kurmak gerekmez.

## 3. (a) ODA AÇAN kişi

1. Uygulamada **Sohbet** sekmesini aç.
2. Kullanıcı adını **Kullanıcı adı** alanına yazdır.
3. İnternet üzerinden arkadaş çağıracaksa **🌐 Sohbeti aç (internet)** düğmesine bas (sunucuyu bu bilgisayarda başlatır ve tüneli açar). Yalnızca aynı ağdakilerle olacaksa **Yalnızca yerel aç**. (Elle yönetmek için aşağıdaki "Sunucu sahibi" bölümünde **Sunucuyu başlat** / **Sunucuyu durdur** ve **Tüneli aç** / **Tüneli kapat** düğmeleri de var.)
4. Aşağıdaki adım 5'teki pencere çıkarsa bekle.
5. İlk seferde bir pencere çıkar: **"Tünel programı indirilsin mi?"** Kullanıcıya şunu **açıkla**:
   - Ne iniyor: `cloudflared` (Cloudflare'in tünel programı); sohbet sunucusunu internete geçici bir adresle açar.
   - Nereden: pencerenin **Kaynak** satırında yazan adres (Cloudflare'in resmî sürümü olmalı; farklıysa kullanıcıyı uyar ve durdur). Pencerede ayrıca **Kaynak**, **Boyut**, **SHA-256** ve **Nereye konacak** alanları yazar; bunları kullanıcıya oku.
   - Bilgisayarda yalnızca uygulamanın kendi veri klasöründeki `araclar` klasörüne konur.
   - Kullanıcı kabul ederse **İndir ve kur** / **Onayla ve tüneli aç** (hangisi çıkıyorsa); istemezse **Vazgeç (yalnızca yerel)**. **Onay kullanıcının; sen basma, o bassın** (ya da açık "bas" demesini bekle).
6. Tünel açılınca ("Sunucu sahibi" bölümünde) **Katılım bağlantısı (tünel)** ve **Parola** görünür; **Kopyala** düğmeleriyle alınır. Arkadaşlara güvenli kanaldan ver.
6b. Kapatırken **Tüneli kapat** ve **Sunucuyu durdur** (ya da uygulamayı kapat): oda, bağlantı ve parola silinir.

## 4. (b) KATILAN kişi

1. Uygulamayı kur/çalıştır (bölüm 2).
2. **Sohbet** sekmesinde **Kullanıcı adı** seç.
3. **Adres** alanına oda sahibinden gelen bağlantıyı, **Parola** alanına parolayı kullanıcının **kendisi** yapıştırsın.
4. **Katıl** düğmesine bas.
5. Kişi listesinde güvendiğin birinde **Arkadaş ekle**; karşı taraf kabul edince arkadaş olursunuz. Arkadaşların Vitrin'i ve (oda sahibi açtıysa) radyo görünür/dinlenir.

## 5. Doğrulama listesi

- [ ] Sohbet sekmesinde "bağlandı" benzeri durum, kişi listesinde oda sahibi görünüyor.
- [ ] Bir deneme mesajı gidip geliyor.
- [ ] Kullanıcı tünel penceresinde ne indiğini anladı ve kendisi onayladı.
- [ ] Parola yalnızca güvenilen kişilerde.

## 6. Sık sorunlar

- **İlk katılım 4–5 denemede olabilir:** yeni tünel adresi internette yayılırken (DNS) birkaç dakika "bulunamadı" görülebilir. Bekle, tekrar dene.
- **Antivirüs** `cloudflared`'ı engelleyebilir. Dosyanın SHA-256'sı pencerede yazan değerle uyuşuyorsa kullanıcıya açıkla, istisna kararını **o versin**; sen antivirüsü kapatma.
- **Windows güvenlik duvarı** izin sorabilir: ne sorduğunu açıkla, "özel ağlara izin" yeterlidir; kararı kullanıcı verir.
- Bağlanamıyorsan: adres/parola yanlış kopyalanmış olabilir (başında/sonunda boşluk), oda sahibi uygulamayı kapatmış olabilir.

## 7. Temizlik / kaldırma

- Odayı kapat: **Tüneli kapat**, **Sunucuyu durdur**.
- İndirilen tünel programını silmek için uygulamanın veri klasöründeki (`%APPDATA%\...\araclar`) `araclar` klasörünü sil; kullanıcıya hangi klasör olduğunu göster, silmeden önce sor.
- Uygulamayı kaldırmak = klasörünü silmek. Kayıtlı sohbet kimliği/arkadaşlar uygulama veri klasöründedir; silinirse arkadaşlıklar da gider.
