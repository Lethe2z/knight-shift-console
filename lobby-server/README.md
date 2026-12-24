# Lobi sunucusu (Worker + Durable Object)

Lobi, Knight Shift'un isteğe bağlı genel odasıdır. Bu klasör, odayı çalıştıran sunucu kodunu içerir. Kurulum adımları için **KURULUM.md**'ye bakın.

## Dosyalar

- `lobby-core.js`: Saf protokol ve oda mantığı (WebCrypto Ed25519, ağ/IO yok). Node 20+ ve Cloudflare Workers'ta aynı kod çalışır.
- `channel-core.js`: Özel kanallar (kurma, şifre, davet, üyelik, mesaj, dosya aktarımı); `lobby-core.js` çağırır.
- `worker.js`: HTTP/WebSocket girişi ve tek Durable Object (`LobiRoom`, ad: `lobi`).
- `wrangler.toml`: Cloudflare yapılandırması (secret'lar burada değil).
- `package.json`: ESM işaretçisi (`"type": "module"`); bağımlılık yok.

## API özeti

- `wss://<adres>/lobi/ws`: WebSocket (JSON kareler, en fazla 2048 bayt). Kimlik `hello` ile kurulur; ardından `beat`, `chat`, `cmd` (yalnız yönetici), `ch` (özel kanal işlemi), `chf` (kanal dosya parçası, en fazla 360 KB), `bye`.
- `GET /lobi/list`: Çevrimiçi kişiler (`{users:[…]}`). Sır içermez.
- `GET /lobi/health`: `{ok:true}`.
- Tarayıcı kaynaklı istekler (`Origin` başlığı olan) 403 alır.

Protokol ve sınırlar `lobby-core.js` içindedir.

## Güvenlik modeli (özet)

- **Kimlik:** Her istemci Ed25519 anahtar çifti tutar. Her kare, kanonik bir dizgeyi (`dc-lobi-v1|tip|parmakİzi|ts|nonce|yük`) imzalar. Sunucu imzayı doğrular; sahte kare kabul edilmez.
- **Tekrar koruması:** Nonce, anahtar başına 120 saniye saklanır; ±30 saniyelik zaman penceresi dışındaki kareler reddedilir.
- **Tek bağlantı:** Aynı anahtar ikinci kez girerse eski bağlantı `replaced` ile kapatılır. Ad (büyük-küçük harf duyarsız) aynı anda tek kişiye aittir.
- **Hız sınırları:** Sohbet 5 mesaj salvo, sonra 2 saniyede 1; hello/beat 10 saniyede 1; yönetici komutu 10 saniyede 2. Bağlantı sınırları: IP başına 5 eşzamanlı, dakikada 20 deneme; toplam 200.
- **Yönetim:** Yalnızca `ADMIN_PK` secret'ı ile imzalanmış komutlar kabul edilir (kick, ban, unban). `ADMIN_PK` yoksa yönetim kapalıdır. Kodda sabit anahtar yoktur.
- **Özel kanallar:** Kanal işlemleri imzalıdır; davet ve silme yalnız sahibindir. Kanal şifresi istemciden çıkmaz: `scrypt` ile türetilen özet gönderilir, sunucu bunun tuzlu SHA-256'sını saklar. IP başına 8 şifre denemesinden sonra 10 saniyede 1 deneme hakkı vardır.
- **Engeller:** Parmak izi ve tuzlu IP karması olarak kalıcı depolamada tutulur. IP engeli NAT arkasındaki başka kullanıcıları da etkileyebilir.
- **Gizlilik:** IP adresi kaydedilmez ya da loglanmaz; `console.log` yoktur. Sohbet yalnızca RAM'de 50 mesajla sınırlıdır.

## Bilinen sınırlar

- Ücretsiz Cloudflare kotaları açık bağlantılarla hızlı tükenebilir (KURULUM.md bölüm 7).
- Sunucu yöneticisi trafiğe erişebilir; güvendiğiniz kişiler tarafından kurulmalıdır.
- Worker kodu gerçek Cloudflare ortamında henüz çalıştırılmadı; birim testleri `lobby-core.js` içindedir (`test/lobby-core.test.js`).
