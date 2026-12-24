# Lobi sunucusu kurulumu (kendi Cloudflare hesabınızda)

Bu adımlar Lobi'nin genel odasını çalıştıran küçük bir Cloudflare Worker'ı **sizin** hesabınızda yayınlar. Hiçbir adımda hesap bilgisi, token ya da gizli anahtar bu dosyaya ya da koda yazılmaz. Komutları kendi bilgisayarınızda siz çalıştırırsınız.

> **Önemli:** `npx wrangler` komutu ilk çalıştığında Wrangler aracını npm'den indirir. Bu indirmeyi siz bu komutu çalıştırdığınızda yaparsınız; uygulama ya da bu belge sizin yerinize indirme yapmaz. Yalnızca resmi `wrangler` paketini kullanın.

## 1. Gereksinimler

- Ücretsiz bir Cloudflare hesabı: https://dash.cloudflare.com/sign-up
- Node.js 20 ya da üstü (`node --version` ile kontrol edin)
- Bu klasör (`lobi/`) ve içindeki `worker.js`, `lobby-core.js`, `wrangler.toml`

## 2. Cloudflare'e giriş

Bir terminalde `lobi` klasörüne gidin ve:

```
npx wrangler login
```

Açılan tarayıcı penceresinde Cloudflare hesabınızla onaylayın.

## 3. Yönetici anahtarını belirleyin (isteğe bağlı)

Yönetici (kick/ban yetkisi) olmak istemiyorsanız bu adımı atlayın; yönetim kapalı kalır.

Yönetici olacak kişi, Lobi uygulamasında **Lobi > Kimliğim** kutusundaki **genel anahtarı** (43 karakterlik, `-` ve `_` içerebilen metin) kopyalar ve size verir. Bu değer bir *genel* anahtardır, gizli değildir; ama yanlış anahtar yönetimi başkasına verir, bu yüzden dikkatli kopyalayın.

Yönetici anahtarını secret olarak girin:

```
npx wrangler secret put ADMIN_PK
```

İstendiğinde anahtarı yapıştırın. Anahtar `wrangler.toml` dosyasına **yazılmaz**.

## 4. (Önerilen) Tuz (BAN_SALT) ekleyin

IP adreslerinin engel listesinde tutulması için bir tuz gerekir. Rastgele, uzun bir metin üretin ve girin:

```
npx wrangler secret put BAN_SALT
```

Tuz girilmezse sunucu her çalışma kopyası için geçici bir tuz kullanır: IP engelleri sunucu yeniden başlayınca geçerliliğini yitirir. Parmak izi (anahtar) engelleri ise kalıcıdır.

## 5. Yayınlama

```
npx wrangler deploy
```

Çıktıda `https://lobi.<hesabiniz>.workers.dev` benzeri bir adres görürsünüz.

Sağlık kontrolü (tarayıcıda açın):

```
https://lobi.<hesabiniz>.workers.dev/lobi/health
```

`{"ok":true}` görmelisiniz.

## 6. Adresi uygulamaya girin

Uygulamada Lobi bölümünde **Lobi adresi** alanına şunu yazın (yolu, sonu `/` olmadan):

```
wss://lobi.<hesabiniz>.workers.dev
```

Adres yalnızca `wss://` (ya da `https://` otomatik çevrilir) ile başlayabilir. Yol, sorgu ya da kullanıcı adı içeremez.

## 7. Ücretsiz katman sınırları (dürüst uyarı)

- Cloudflare'in ücretsiz planında Workers ve Durable Object kullanımı **günlük kotalara** tabidir (istek sayısı ve Durable Object süresi). Güncel rakamlar için Cloudflare'in fiyatlandırma sayfasına bakın; bu belgedeki rakamlar zamanla değişebilir.
- Lobi açık WebSocket bağlantılarını canlı tutar. Bağlantı açık kaldıkça süre sayılır. **Çok kişi ya da uzun süre açık kalan sekmeler kotayı doldurabilir.** Kota dolduğunda Lobi geçici olarak yanıt vermez; uygulama "Lobi erişilemiyor" gösterir.
- Kota sorunu yaşarsanız: Cloudflare'in ücretli planına geçebilir ya da yalnızca kendi çevrimiçi arkadaşlarınızla kullanabilirsiniz.
- Her bağlantı en fazla 5 saniye içinde kimlik gönderir; kimlik göndermeyen bağlantılar kapanır.

## 8. Gizlilik: ne tutulur, ne tutulmaz

| Veri | Nerede | Ne kadar |
|---|---|---|
| Takma ad, genel anahtar, parmak izi, durum | Bellek (RAM) | Bağlı olduğunuz sürece |
| Oda adresi (yalnızca paylaşmayı seçtiyseniz) | Bellek | Bağlı olduğunuz sürece |
| Genel odadaki son 50 mesaj | Bellek | Sunucu yeniden başlayana kadar |
| Özel kanal kaydı: ad, sahibin ve üyelerin parmak izi, kanal takma adları, şifrenin tuzlu özeti | Kalıcı depolama | Sahibi silene ya da kanala 60 gün kimse girmeyene kadar |
| Kanal başına son 50 mesaj | Bellek | Sunucu yeniden başlayana kadar |
| Kanalda gönderilen dosyalar | **Tutulmaz**, o an kanalda olanlara aktarılır | — |
| Engel listesi (parmak izi ve tuzlu IP karması) | Kalıcı depolama (Durable Object) | Siz kaldırana kadar |
| IP adresi (ham hali) | **Tutulmaz, loglanmaz.** Yalnızca hız sınırı için RAM'de geçici tuzlu karma | — |
| Sırlar ve yönetici anahtarı | Yalnızca Cloudflare secret'ı | — |

- Genel odadaki mesajlar **kalıcı olarak kaydedilmez**, ama oradaki herkes görür.
- Cloudflare, TLS bağlantısını sonlandırır ve kendi altyapısında trafiği işler. Sunucuyu kuran kişi (siz) koddaki mesajlara erişebilir; kodu değiştirerek kayıt ekleyebilir. Bu yüzden Lobi'yi yalnızca güvendiğiniz kişilerle kullanın.

## 9. Sorun giderme

- **"Lobi erişilemiyor"**: Adresi kontrol edin (`wss://` ile başlamalı, sonunda `/` ya da yol olmamalı). `…/lobi/health` adresi `{"ok":true}` dönüyor mu?
- **Yönetim komutları çalışmıyor**: `ADMIN_PK` secret'ını doğru anahtarla girdiniz mi? `npx wrangler secret list` ile adın listede olduğuna bakın. Anahtar 43 karakter olmalı.
- **"Bu ad kullanımda"**: Aynı adla başka biri bağlı. Farklı bir ad seçin.
- **"Erişim engellendi"**: Yönetici tarafından engellendiniz ya da aynı IP adresi engelli. Yönetici engeli kaldırabilir.
- **Deploy hatası "migration"**: `wrangler.toml` içindeki `[[migrations]]` bölümünü silmeyin; ilk yayında gereklidir.
- **Kod güncellendi, eski davranış sürüyor**: `npx wrangler deploy` komutunu yeniden çalıştırın.

## 10. Kaldırma

```
npx wrangler delete
```

Engel listesi ve Durable Object verisi bununla birlikte silinir.

## 11. Skor tablosu (isteğe bağlı, ek bir kurulum gerektirmez)

Atari oyununun herkese açık skor tablosu aynı Worker'da çalışır; yeni bir secret ya da migration gerekmez. Kendi kurulumunuzda `wrangler.toml` ve `npx wrangler deploy` adımları aynıdır.

- Tabloda yalnızca takma ad, parmak izinin ilk 8 karakteri, skor ve tarih tutulur. Her anahtar için yalnızca en yüksek skor kalır. Tablo en fazla 5000 kayıt tutar.
- Kalıcı depolama: Durable Object içinde `scores` anahtarı (JSON). Bu, engel listesiyle aynı depolamadır.
- IP adresi skor için de tutulmaz; yalnızca hız sınırı için RAM'de geçici tuzlu karma kullanılır.
- Herkese açık uç: `GET /lobi/scores`. Gönderim `POST /lobi/score` (imzalı), silme yalnızca yönetici imzasıyla `POST /lobi/score/delete`.
- Skor istemci tarafında hesaplandığı için hile tamamen önlenemez; sunucu imza, tekrar koruması, zaman penceresi, hız sınırı ve makul skor sınırıyla bariz sahte değerleri reddeder.
