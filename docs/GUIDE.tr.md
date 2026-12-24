# Knight Shift Console kılavuzu

[← Ana sayfa](../README.tr.md)

## Özellikler

- **İki yuva, üç sağlayıcı:** Sol ve sağ yuvanın başındaki listeden Claude Code, Gemini (`agy`) ya da GPT (`codex`) seç. Aynı sağlayıcıyı iki yuvada da seçebilirsin. Her yuvanın kendi klasörü, modeli ve efor seçimi var.
- **Ortak mesaj:** Aynı metni iki yuvaya birden gönder. Yuvalar bağımsız çalışır.
- **Çapraz aktarım:** Bir yanıtı ya da kod bloğunu "incele / eleştir / devam ettir" ön ekiyle karşı yuvanın giriş kutusuna taşı. Otomatik gönderilmez, önce sen düzenlersin.
- **İstem şablonları:** Giriş kutusuna `/` yaz, süzülen şablon listesinden seç. Kendi şablonlarını ekleyip düzenleyebilirsin.
- **Profiller:** Klasörleri, sağlayıcıları, modelleri, eforları ve açık tarayıcı sekmelerini adlandırıp kaydet, tek tıkla geri yükle.
- **Geçmiş:** Biten her turn yerelde saklanır; anahtar kelimeyle ara, sağlayıcıya ve tarihe göre süz, istersen bir yuvaya aktar. Gizlilik için kapatılabilir.
- **Bildirimler:** Pencere arkadayken bir iş bitince, hata verince ya da uzun süre sessiz kalınca masaüstü bildirimi ve isteğe bağlı kısa bip.
- **Akan yanıtlar:** Biten bloklar yeniden çizilmez, uzun yanıtta akış takılmaz.
- **Müzik:** YouTube (video, liste, Mix) ve yerel ses dosyaları; piksel gramofon çalarken döner.
- **Tarayıcı:** Çok sekmeli, yalnızca http/https; kamera, mikrofon, konum ve bildirim izinleri reddedilir.
- **33 tema** ve iki maskot: piksel şövalye ve tavuk, temaya göre renk değiştirir.

## Tema inceleme aracı (geliştirici)

Temaları tek tek gözden geçirip her biri için müzik adresi ve not toplamak için `tools\theme-review.bat [temaId ...]` çalıştırın (argümansız: tüm temalar). Araç uygulamanın parçası değildir (`araclar/tema-inceleme/`): uygulamayı geçici bir profille açar, gerçek profile dokunmaz, sohbet/ağ bağlantısı kurmaz. Sol pencerede uygulama, sağda kontrol paneli açılır; "Uygula" cevapları `araclar/tema-inceleme/cevaplar.json` dosyasına yazar (git'e girmez). Çıkış kodu: 0 uygulandı, 2 yarım kaldı, 3 geçerli tema yok.

## İkinci Beyin (Ayarlar)

Ayarlar (⚙) içinde açılıp kapanan, her ajanın aynı notları kullanmasını sağlayan küçük bir hafıza sistemi. Kimse kimsenin deposundan bir şey indirmez: her şey uygulamanın içinde üretilir, model çağrısı yoktur.

**Mantık:** seçtiğin çalışma klasörüne `.dc-beyin/` altında beş Markdown notu (Core, Kurallar, Last-Session, Threads, Journal) ve kural dosyaları yazılır: Claude için `CLAUDE.md`, GPT/Codex için `AGENTS.md`, Gemini için `GEMINI.md` (var olan dosyaya yalnızca işaretli bir blok eklenir, üzerine yazılmaz; senin genel CLAUDE.md dosyana dokunulmaz). Ajan kurallara göre not yazar; uygulama da o klasörde bir konuşma başlarken notlardan kısa bir özet çıkarıp isteme ekler (yerel kelime eşleşmesi, ağ yok).

**Nasıl kullanılır:** Ayarlar → İkinci Beyin → klasörü seç → *Kur / Güncelle* → yazılacak dosyaların önizlemesini onayla → anahtarı aç → modu seç. Hiçbir dosya onayın olmadan yazılmaz. Notlarda şifre/anahtar/kimlik verisi tutulmaması kural metinlerinde yazılıdır.

| Mod | Ne ekler | Yaklaşık token |
| --- | --- | --- |
| Ekonomik | Konuşmanın ilk mesajına bir kez, en çok 2000 karakter | ~600-800, bir kez |
| Normal | Her mesaja, en çok 5000 karakter (not yoksa 0) | ~1500-2000, her mesajda |
| Manuel | Hiçbir şey; ajan kural dosyasına göre kendisi okur | 0 ek |

Kural dosyası oturum başına ~400-600 token ekler; ajanın not yazması ek çıktı/araç çağrısıdır. Notlar yalnızca senin diskinde durur ama özet, ajanına giden istemin parçası olur. Geçmiş kaydı özetsiz, orijinal mesajı tutar.

## Sohbet (mIRC tarzı)

Konsol sekmesindeki **💬 Sohbet** düğmesi bir panel açar (geniş ekranda sağdan, dikey monitörde alttan): grup sohbeti (#genel), özel mesaj sekmeleri ve titreşim (nudge; alıcı sessize alabilir, "azaltılmış hareket" ayarında sallanma yerine yalnızca vurgu + ses). Kanallar TCP üzerinden WebSocket kullanır; mesajlar eksiksiz ve sıralı gelir.

**Sunucu:** uygulamadan bir düğmeyle başlar ve ana süreçten ayrı bir Node sürecinde çalışır (dosya, komut, Claude/GPT/Gemini oturumlarına erişimi yoktur; yazı ile en fazla 10 MB'lık dosyaları taşır; dosyalar bellekte durur, alan kişi isteyince iner). Parola kriptografik rastgeledir; yanlış denemeler sınırlanır ve geçici engellenir; mesaj boyutu, hız ve bağlantı sayısı sınırlıdır. Geçmiş tutulmaz, diske yazılmaz; sunucu kapanınca her şey silinir. Başka bir pakete ihtiyaç yoktur: tek bağımlılık `ws`.

**Katılım:** *Yerel*: aynı bilgisayar için `ws://127.0.0.1:PORT`; aynı ağ için "LAN" seçeneği (varsayılan kapalı). *İnternet*: modemde port AÇMA; ücretsiz Cloudflare "quick tunnel" kullanılır (hesap/kart yok, adres her açılışta değişir). Uygulama cloudflared'i **kendisi indirmez**: [resmi sürümlerden](https://github.com/cloudflare/cloudflared/releases) indirip SHA-256'sını karşılaştır, uygulamada dosyayı seç; çalıştırmadan önce yol ve SHA-256 gösterilir ve onay istenir. Arkadaşlarına "katılım bağlantısı + parola" verirsin.

**Otomatik tünel:** *🌐 Sohbeti aç (internet)* düğmesi sunucuyu başlatır ve tüneli kendisi kurar. cloudflared yoksa önce bir onay penceresi açılır: ne indirileceği (sabitlenmiş sürüm 2026.12.2, Windows x64), tam adres (yalnızca github.com resmî sürümü), boyut, SHA-256 ve konacağı klasör (uygulama verisi\\araclar). Onay vermezsen hiçbir şey inmez ve sohbet yerel modda açılır. İndirme yalnızca HTTPS ile, yönlendirmeler yalnızca github.com/githubusercontent.com'a; indirilen dosyanın SHA-256'sı koda gömülü değerle karşılaştırılır, uyuşmazsa silinir. Özet değeri GitHub'ın resmî sürüm bilgisinden iki bağımsız yerden (API özeti ve sürüm notları) eşleştirilerek alındı. Tünel adresi yalnızca `https://<ad>.trycloudflare.com` biçiminde kabul edilir. Diğer platformlarda net bir "desteklenmiyor" mesajı çıkar.

**Arkadaşlar:** her kurulum kendi Ed25519 anahtar çiftini üretir (uygulama verisi klasöründe); kimlik = parmak izi + görünen ad. Odaya girerken sunucunun gönderdiği rastgele meydan okumayı imzalarsın, bu yüzden başkası adını taklit edip arkadaş olarak görünemez. Odadaki doğrulanmış birine *Arkadaş ekle* der, karşı taraf kabul/reddet/engelle seçer; istekler imzalıdır, sunucu sahibi sahte istek üretemez. Arkadaş listesi yalnızca senin bilgisayarında durur. **Sınır:** merkezî sunucu yok, bu yüzden "çevrimiçi" yalnızca aynı odaya bağlıyken görünür (tünel adresi her açılışta değişir). Şifre, adres ve "son odalar" kaydedilmez.

**Dürüst güvenlik notu:** "hacklenemez" değildir. Mesajlar uçtan uca şifreli DEĞİLDİR; sunucuyu çalıştıran kişi ve tünel sağlayıcısı (Cloudflare) görebilir. Parolayı yalnızca güvendiğin kişilerle paylaş; sunucu ayrı süreçtir ama işletim sistemi korumalı kum havuzu (sandbox) değildir. Mesajlar arayüzde `textContent` ile çizilir (HTML çalışmaz).

## Kurulum

> Yapay zekâ ajanıyla (Claude/Codex/Gemini) sohbeti birine kurdurmak istiyorsan: [rehber](AGENT-GUIDE.tr.md). Ajanın uyması gereken kurallar orada yazılı
> (izinsiz indirme yok, parola girmez, port yönlendirme yok).

Gerekenler: Node.js, Windows, ve kullanmak istediğin sağlayıcıların girişi yapılmış CLI'ları (en az ikisi):

- `claude` (Claude Code). PATH'te olmalı.
- `codex` (OpenAI Codex CLI): `npm install -g @openai/codex`, sonra terminalde `codex login`. PATH'te olmalı. Uygulama giriş yapmaz.
- `agy` (Antigravity CLI). `C:\Users\<sen>\AppData\Local\agy\bin\agy.exe` yolunda ya da PATH'te olmalı. İlk kullanımdan önce bir terminalde `agy` yazıp Google hesabınla giriş yap. Uygulama giriş kodu istemez ve girmez.

```
npm install
node node_modules/electron/install.js   # electron.exe inmediyse (npm kurulum betiklerini çalıştırmıyorsa)
npm start
```

Testler:

```
npm test
```

<details>
<summary><strong>Konsol sekmesi</strong></summary>

İki yuva yan yana: varsayılan olarak solda **Claude**, sağda **Gemini** (arka planda `agy`). Her yuvanın başlığındaki sağlayıcı listesinden **Claude**, **Gemini** ya da **GPT** seçebilirsin; ikisine aynı sağlayıcıyı da verebilirsin (iki Claude ya da iki GPT paralel çalışır). Sağlayıcıyı yalnızca yuva boştayken değiştirirsin; değişince o yuvanın modeli ve oturumu sıfırlanır, ekrandaki yanıtlar kalır ve araya ince bir ayraç satırı girer. Yuvaların ortasındaki ince ayırıcıyı fareyle sürükleyerek genişlikleri ayarlarsın. Ayırıcıya odaklanıp sol/sağ ok tuşlarını da kullanabilirsin. Oran hatırlanır.

### Mesaj göndermek

- Bir panelin altındaki kutuya yazıp **Gönder**'e bas ya da `Enter` kullan.
- En üstteki **"Her ikisine gönder"** kutusu aynı metni iki panele birden yollar. Paneller bağımsız çalışır; biri bitmeden öbürüne mesaj gönderebilirsin.
- Bir panel meşgulken o panele yeni mesaj gönderemezsin. Önce **Durdur**'a bas ya da bitmesini bekle.
- Panelin başlığındaki nokta durumu gösterir: boşta, çalışıyor ya da CLI bulunamadı (kırmızı). CLI yoksa uyarı çıkar ve **Yeniden tara** düğmesi görünür.
- Yanıtlar akarken parça parça çizilir. Biten paragraflar ve kod blokları bir daha yeniden çizilmez, bu yüzden uzun yanıtta da akış yavaşlamaz ve akarken metin seçebilirsin. Yukarı kaydırdıysan ekran seni aşağı çekmez; yalnızca en alta yakınsan akışı izler.
- Claude'un araç kullanımı ("🔧 araç" kartları) yanıtın arasında küçük kartlar olarak görünür.

### Model ve efor

Her panelin başlığının altında seçim butonları vardır. Seçimlerin hatırlanır.

**Claude paneli**

- Model: `Varsayılan`, `Sonnet`, `Opus`, `Haiku`.
- Efor: `Düşük`, `Orta`, `Yüksek`, `Çok yüksek`, `Maks`. Efor, Claude'a `--effort` olarak gider.

**Gemini paneli** (`agy`)

- Model ailesi: `Varsayılan`, `Neon`, `Carbon`, `Helium`, `Hydrogen`, `Özel…`.
- Efor: `Düşük`, `Orta`, `Yüksek`, `Çok yüksek`. `Maks` bu panelde yoktur.
- Aile ve efor birlikte model kimliğini üretir. Örneğin Neon + Yüksek = `gemini-4-neon-high`. Carbon ailesinde `xhigh` yoktur, Çok yüksek seçersen `high` kullanılır.
- `Özel…` ile elle model kimliği yazabilirsin (yalnızca harf, rakam, nokta, tire ve alt çizgi; ilk karakter harf ya da rakam olmalı). Geçersiz ad satır içinde uyarı verir ve gönderilmez.
- `Varsayılan` seçiliyken yalnızca efor `--effort` olarak gönderilir.

**GPT paneli** (`codex`)

- Model (açılır liste): `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6-astra`, `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-6-sol`, `gpt-5.6-sol`, `gpt-6.1-terra`, `gpt-5.6-terra`, `gpt-6-luna`, `gpt-5.6-luna`, `gpt-5.5`.
- Efor: `Düşük`, `Orta`, `Yüksek`, `Çok yüksek`; `Maks` yalnızca Luna modellerinde. Seçili model desteklemiyorsa efor temizlenir.
- **Yazma izni:** GPT, **seçtiğin çalışma klasörüne** dosya yazar ve orada komut çalıştırır (Codex `workspace-write` kipi, Windows'ta yönetici gerektirmeyen `unelevated` sandbox). Kullanıcı klasörünün geri kalanına yazamaz, internete çıkamaz; yalnızca `%TEMP%` geçici klasörü de yazılabilir. Bu yüzden GPT için çalışma klasörü seçmek **zorunludur**; seçmezsen ya da kullanıcı klasörünü verirsen uyarı çıkar. Onay sorusu sormaz: sandbox'ın izin vermediği her şey reddedilir.
- Yanıt parça parça akmaz; her mesaj tek parça gelir.
- Konuşma kimliği saklanır ve `codex exec resume` ile devam eder.

### Çalışma klasörü, Durdur, Temizle

- **Çalışma klasörü:** Her panelin kendi klasörü vardır; CLI o klasörde çalışır. Seçmezsen kullanıcı klasörün kullanılır. Panelin klasörünü değiştirince o panelin oturumu sıfırlanır (Claude `--resume` oturumu yeni klasörle uyuşmaz).
- **Durdur:** Çalışan CLI sürecini ve altındaki süreç ağacını sonlandırır (`taskkill /T /F`).
- **Temizle:** Panelin ekranını ve oturumunu sıfırlar. Çalışan süreç varsa önce Durdur'a bas.

### Oturum sürekliliği

- Claude: ilk yanıttaki oturum kimliği saklanır ve sonraki mesajlarda `--resume` ile kullanılır; yani aynı panelde sohbet devam eder.
- Gemini (`agy`): konuşma kimliği saklanır ve `--conversation` ile devam eder.
- GPT (`codex`): konuşma (thread) kimliği saklanır ve `codex exec resume` ile devam eder.
- Giriş gerekiyorsa panel uyarı gösterir ("agy girişi gerekli"; Claude için `/login`; GPT için `codex login`). Uygulama şifre ya da kod istemez; girişi terminalde sen yaparsın.
- 10 dakika boyunca CLI'dan çıktı gelmezse panelde uyarı çıkar. Süreç kendiliğinden öldürülmez; istersen Durdur'a bas.

</details>

<details>
<summary><strong>Müzik sekmesi</strong></summary>

Solda piksel gramofon ve oynatma denetimleri, sağda URL kutusu ve çalma listesi var. Müzik sekme değiştirince durmaz; altta mini oynatıcı her sekmede görünür.

### Yerel dosyalar

- **+ Dosya ekle** ile bir ya da birden çok ses dosyası seç. Dosyalar çalma listesine eklenir.
- Listeden bir öğeye tıklarsan çalar. ✕ ile tek öğe silinir, **Temizle** hepsini siler.
- Denetimler: oynat/duraklat, önceki, sonraki, karıştır, tekrarla (kapalı, tümü, tek), ses seviyesi, ilerleme çubuğu (sürükleyerek ileri sar).

### YouTube

URL kutusuna YouTube linki yapıştır:

- Tek video: `youtube.com/watch?v=…`, `music.youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/shorts/…`
- Oynatma listesi: `youtube.com/playlist?list=…`, ya da bir listenin içindeki video (`watch?v=…&list=…`). YouTube Mix (`RD…`) listeleri de denenir.
- **Çal**: linki hemen oynatır. **+ Listeye ekle**: oynatmadan çalma listesine koyar. Listede 🎵 yerel dosya, ▶ YouTube videosu, 📃 YouTube listesi olarak görünür; başlıklar YouTube'dan alınır ve eklediğin YouTube öğeleri uygulamayı kapatıp açınca da kalır.
- Aynı anda yalnızca biri çalar: yerel dosya başlarsa YouTube durur, ya da tersi.
- Yalnızca `https` adresleri kabul edilir (`http` reddedilir).
- Playlist öğelerinde ⏭ ve ⏮ YouTube'un kendi listesinde ilerler, olmuyorsa çalma listesindeki sonraki öğeye geçer.

Bilinen sınırlar: tek video bittiğinde listedeki sonrakine otomatik geçiş kodda var ama gerçek bir video bitişiyle doğrulanmadı. Playlist tamamen bitince listedeki sonraki öğeye geçilmez; yalnızca YouTube'un kendi ilerlemesi çalışır.

</details>

<details>
<summary><strong>Tarayıcı sekmesi</strong></summary>

- Adres çubuğu: bir adres yazarsan açar; adres değilse Google araması yapar. `localhost:3000` ve IP adresleri adres sayılır. Boş girişte Enter bir şey yapmaz.
- Geri, ileri, yenile düğmeleri ve birden çok sekme. **+** yeni sekme açar. Sayfa başlığı sekmede görünür.
- Sayfaların açtığı yeni pencereler (`target=_blank`) uygulamada yeni sekme olur.
- Güvenlik: yalnızca `http`/`https` açılır. Kamera, mikrofon, konum, bildirim ve pano izinlerinin hepsi reddedilir. Boş sekmede şövalye ve tavuk kovalamacası görünür.

</details>

<details>
<summary><strong>Temalar</strong></summary>

Sağ üstteki **Temalar** düğmesi bir liste açar. Kartta renk şeridi, ad ve kısa açıklama görünür; seçilince hemen uygulanır ve hatırlanır.

| Tema | Not |
|---|---|
| Gece Moru | Varsayılan, siyah ve mor |
| Yılbaşı | Yağan kar, ışık zinciri; şövalye Noel şapkası ve çizgili şal takar, tavuğun şapkası olur |
| Kızıl Gece | Siyah ve kırmızı |
| Buz Mavisi | Siyah ve mavi |
| Orman | Siyah ve yeşil |
| Gün Batımı | Siyah, turuncu ve pembe |
| Hellish | DOOM'dan ilham alan cehennem teması: kızıl gökyüzü, kor, lav şeridi, kesik köşeli butonlar |
| Cthulhu | Derin deniz, R'lyeh ve dokunaçlar: kabarcıklar, sis, yeşil-mor neon |
| Steampunk | Pirinç, bakır ve buhar: dişliler, kehribar neon |
| Cyberpunk | Neon, grid ve glitch: pembe-camgöbeği, scanline |
| Çöl Gezegeni | Kum fırtınası, iki ay: bakır ve kum tonları, savrulan kum, ısı titremesi. |
| Galaksi Savaşı | Derin uzay: neon mavi ve sarı-kırmızı vurgu, dışa akan ışık çizgileri. |
| Ultima Diyarı | Ortaçağ fantezi diyarı: koyu kahve-bordo zemin, parşömen metin, altın ve zümrüt vurgu, serif başlıklar, yükselen kor kıvılcımları. Müzik listesi bu temaya özeldir; kullanıcı Müzik sekmesinden ekleyince çalar, otomatik eklenmez |
| Ay Işığı | Sakin gümüş mavisi, yumuşak hatlar |
| Sakura | Pembe çiçekler, yaprak köşeler |
| Mercan Resifi | Dalgalar, kabarcıklar, mercan ışığı |
| Çöl Vahası | Kum, altın çizgi ve kemerler |
| Retro Terminal | Yeşil fosfor, tarama çizgisi |
| Wukong | Kızıl ve altın, bulut kıvrımları |
| Kutup Işığı | Buzlu cam ve kayan aurora |
| Mürekkep | Kâğıt, mürekkep ve kırmızı mühür |
| Semavi | Gece göğü, altın halo |
| Kozmik | Yıldız tozu ve yörünge halkaları |
| Miami | Neon, palmiye, gün batımı ve gece yarısı |
| Orta Dünya | Yeşil vadi, eski orman, altın ve parşömen |
| Ghetto | Alacakaranlıkta boyalı yamaç evleri ve varil ateşi |
| Despot Labirenti | Sırıtan ekranlar, etobur lahana, kaçışan insancıklar |
| Derin Okyanus | Lacivertten turkuaza sade geçiş |
| Şeftali | Şeftali, mercan ve gül kurusu |
| Lavanta Sisi | Mor, leylak ve pembe sis |
| Zümrüt | Zümrüt yeşilinden limona |
| Kehribar | Sıcak amber ve bakır |
| Grafit | Sakin gri ve buz mavisi vurgu |

Maskotlar (şövalye ve tavuk) temaya uyar: tabard rengi temayla değişir, tavuk her temada beyaz kalır.

- **Boş durum:** İlk mesajdan önce panellerde büyük sahne görünür. İlk mesajdan sonra mini sahneye geçer ve başlıkta küçük bir şövalye koşar.
- **Hellish savaşı:** Portaldan çıkan imp'lerle savaşılır. Şövalye şotgan ve testere, tavuk roketatar ve yumurta bombası kullanır. CLI çalışırken ya da müzik çalarken savaş hızlanır.
- **Müzik sekmesinde:** Şarkı çalarken tavuk dans eder, şövalye ritim tutar, gramofonun plağı döner ve notalar çıkar.
- **Erişilebilirlik:** İşletim sisteminde "hareketi azalt" açıksa arka plan efektleri ve maskotlar kapanır.

</details>

<details>
<summary><strong>Genel yerleşim ve kısayollar</strong></summary>

Üstte başlık çubuğu: sol tarafta marka ve küçük şövalye-tavuk sahnesi, ortada üç sekme (Konsol, Müzik, Tarayıcı), sağda **Temalar** ve **Tam ekran** düğmeleri. Altta her sekmede görünen mini müzik oynatıcı var.

| Kısayol | İş |
|---|---|
| `Ctrl+1` / `Ctrl+2` / `Ctrl+3` | Konsol / Müzik / Tarayıcı sekmesi |
| `F11` ya da **Tam ekran** düğmesi | Tam ekranı aç/kapat |
| `Enter` (mesaj kutusunda) | Gönder |
| `Shift+Enter` | Yeni satır |
| `Esc` | Açık tema menüsünü kapat |

Dar pencerelerde (1200 pikselin altı) sekme ve düğme yazıları gizlenir, yalnızca simgeler kalır. Pencere en az 900×700 olur.

</details>

<details>
<summary><strong>Dosya yapısı</strong></summary>

| Dosya | İş |
|---|---|
| `main.js` | Ana süreç: pencere, CLI süreçleri, webview güvenliği, YouTube Referer düzeltmesi |
| `preload.js` | Renderer ile ana süreç arasındaki güvenli köprü |
| `renderer.js` | Arayüz mantığı: paneller, müzik, tarayıcı |
| `render-utils.js` | Yanıt akışı çizimi (blok tarayıcısı, mini markdown) |
| `agy-parser.js`, `claude-parser.js`, `codex-parser.js` | `agy`, Claude ve Codex çıktılarını ayrıştırır, CLI argümanlarını üretir |
| `providers.js` | Sağlayıcı, model ve efor kataloğu (ana süreç ve arayüz ortak kullanır) |
| `profile-utils.js`, `history-utils.js`, `history-store.js`, `template-utils.js`, `notify-utils.js`, `json-store.js` | Profiller, geçmiş, şablonlar ve bildirimler |
| `yt-utils.js` | YouTube link ayrıştırma ve embed adresi üretimi |
| `mascots.js`, `gramophone.js`, `fx.js` | Maskot sahneleri, piksel gramofon, arka plan efektleri |
| `themes.js`, `styles.css`, `index.html` | Temalar ve arayüz |
| `docs/` | Kılavuz ve README görselleri |
| `test/` | `npm test` ile çalışan testler |

</details>

<details>
<summary><strong>Geliştirme notları</strong></summary>

Ekran görüntüsü almak için geliştirme modunda (`npm start` ya da `electron .`, paketlenmemiş) şu ortam değişkenleri çalışır: `DC_SHOT_DIR` (kayıt klasörü), `DC_SHOT_NAME`, `DC_SHOT_TAB` (`console`, `music`, `browser`), `DC_SHOT_SIZE` (`1500x900` gibi), `DC_THEME`, `DC_SHOT_JS`. Paketlenmiş uygulamada bu kancalar çalışmaz.

</details>

## Karakterler, XP ve yeni temalar

- Üst çubukta **Karakter** düğmesi: seviye, XP çubuğu, şövalye ve tavuğun tokluğu, yemek yedirme, her biri için 30 skin.
- XP kaynakları: aktif süre (dakikada 1), harcanan token (1000 token = 1 XP, tur başına en çok 200) ve yemek yedirmek (+4). Aç karakter az XP getirir.
- Doymuşken yedirirsen karakter kusar ve XP kaybedersin (seviye düşmez). Arayüz önce uyarır, onay ister.
- Bütün temalar baştan açıktır, seviye istemez. Seviye atladıkça skinler, pozlar ve vitrin eşyaları açılır. Açılan skinler kalıcıdır, XP düşse de geri kapanmaz.
- Çöl Gezegeni ve Galaksi Savaşı yalnızca çöl gezegeni ve uzay operası atmosferinden ilham alır; resmi logo, karakter veya replik kullanılmaz.
- Durum kullanıcı klasöründe `progress.json` içinde tutulur. Mantık `progress-utils.js` içinde saftır ve testlidir.

## Vitrin, çiçek bahçesi ve oda radyosu
- **Vitrin sekmesi (Ctrl+4):** seçili şövalye/tavuk skini, seviyeyle açılan proplar (elektro gitar, kar küresi, kılıç, lambalar, kupa…), TV ve kesilmiş çiçekler. Düzenleme modunda yuva seçip prop yerleştirirsin. Proplar ve TV kanalları kodla çizilir (piksel).
- **TV:** seviye 3'te açılır; 7 kanal seviyeyle açılır (gün batımına giden araba, yağmur, uzay, akvaryum, test deseni, gece şehri, şömine).
- **Çiçek:** tür seçimi yapay zekâ kullanım alışkanlığına göre (sık: 24 sa, düzenli: 48 sa, seyrek: 72 sa çürüme). Sulama 5 saatlik pencerede bir kez sayılır ve XP verir; tam açmış çiçeği zamanında sulamaya devam edersen kombo XP katlanır (tavan 8x). Çürüme uygulama kapalıyken de işler. Kesilen çiçek vitrine konur, kombo süresi etiketle yazılır.
- **Profil:** sohbet odasında kimliği doğrulanmış birinin "Vitrin" düğmesi vitrinini açar. Veri yalnızca kimlik numaraları ve sayılardan oluşur, imzalıdır, alıcıda beyaz listeyle doğrulanıp yerel çizimle gösterilir. Varsayılan: yalnızca arkadaşlar görür (Vitrin sekmesinden değişir).
- **Radyo:** oda sahibi Müzik sekmesinden "Radyoyu çal" derse çaldığı YouTube parçası odadakilerde aynı konumda çalar (ses aktarılmaz, yalnızca eş zamanlı komut). Yerel dosyalar paylaşılamaz; dinleyici istediği an kapatır (varsayılan ses %50).
- Tüm sayılar (seviye, XP, süreler): `showroom-data.js`.

## Panel sekmeleri, komutlar ve Düzen

- Her ajan panelinin üstünde **Konsol / Kurallar / Notlar / Hatırlatıcılar** sekmeleri var (sol ve sağ ayrı, veri `panel-data.json` içinde sürümlü). Şablondan başlayıp düzenlenir.
- **Kurallar:** panel bazında aç/kapa; "her mesaja / yalnız oturum başında / ikinci beyne yaz" seçeneği ve yaklaşık token maliyeti gösterilir.
- **Hatırlatıcılar:** bir kerelik, tekrarlı ya da her gün; vadesi gelince masaüstü bildirimi ve panelde kart. Uygulama kapalıyken kaçırılanlar açılışta gösterilir. İletim: yalnız göster (varsayılan), sonraki mesaja ekle veya ajana hemen gönder (token harcar).
- **🧠 Harici beyne kaydet:** işaretliyken yazdığın metin uygulama tarafından ikinci beyne yazılır (şifre/anahtar görünüyorsa yazılmaz ve uyarılır), mesaj ajana da gider.
- **Komutlar** (ajana gitmez, yerelde çalışır; sonuna ` +` koyarsan ajana da gider): `/not`, `/kural`, `/hatirla <zaman> <metin>`, `/ara <kelime>`, `/unut <numara>`, `/yardim`.
- **Sağ tık** (panel alanında): o panelin ajanı için ikinci beyni bağla/ayır (yalnız bizim işaretli bloğumuz eklenir/silinir, önizleme ve onay ile), özet modu, sekmelere git.
- **Düzen:** üst çubuktaki "Düzeni düzenle" ile her hareketli katmanın yanında göz simgesi çıkar; göz katmanı gizlemez, yalnız durdurur (CPU harcamaz). Ayarlar > Düzen: tüm temalar ya da yalnız bu tema için Olduğu gibi / Sabitle / Gizle.

## Özel kanallar

- Sohbette **+** ile kanal açılır: ad ve isteğe bağlı şifre. Kanal sahibi, genel odada birine sağ tıklayıp **Davet et: #kanal** der.
- Davet edilen kişide ✓ ve ✕ düğmeli bildirim çıkar; ✓ şifre sormadan, genel odadaki adıyla kanala sokar. Kanal içindeki ad, yazı alanının solundaki addan değiştirilir.
- Davetsiz katılmak için **+ → Kanala katıl** ya da `/join kanal şifre`.
- Kanallar oda sunucusunda yürür; sahibi programı kapatsa da kanal durur. 60 gün kimse girmezse silinir. Kişi başına 5 kanal açılabilir.

## Lobi (ortak rehber + genel oda)

- `lobi/` klasörü, kendi Cloudflare hesabına yükleyeceğin bir Worker + Durable Object projesidir (ücretsiz katman hedeflenir). Kurulum adımları: `lobby-server/KURULUM.md`. Uygulama deploy etmez, hesap ya da token istemez.
- Sohbet panelinde **Lobi** bölümü: çevrimiçi kişiler ve davetsiz **Genel oda**. **Varsayılan kapalı**; açmak için adres girilir ve açık rıza verilir. Lobi yalnız takma ad, parmak izi, durum ve (istersen) oda adresini bellekte tutar; IP ve mesajlar kaydedilmez.
- Kimlik Ed25519 (sohbet kimliğinle aynı), imzalı kalp atışı, replay koruması, hız sınırları. Yönetici anahtarı kodda yok; kurulumda secret olarak girilir (kick/ban).
- Gerçek Cloudflare ortamında denenmedi; mantık Node testlerindedir.

## Sohbet yerelde tutulur (kota, okunmamışlar, durum)
- Özel oda ve özel mesaj geçmişi yalnız bu bilgisayarda (`userData/chat-history.json`) durur, otomatik silinmez. Toplam 5 MB kota; dolunca temizle ya da +5 MB ekle kutusu çıkar. Lobi genel odası yalnız bellekte tutulur (son 200 mesaj).
- Çevrimiçi durum üçlüsü: Arkadaşlara çevrimiçi ol, Çevrimdışı görün, Çevrimdışı ol. Açılışta sorulur, Ayarlar > Sohbet'ten değişir. Oturum süresi ve dinlediğin müzik (varsayılan kapalı) yalnız arkadaşlarına gider.
