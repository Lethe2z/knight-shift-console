# Git sekmesi

**Amaç:** GitHub hesabını bağlayan kullanıcı, projelerinin durumunu, değişen dosyalarını ve farkları (diff) uygulamadan görür; commit ve push yapar; sıfırdan proje + depo açar.

## Güvenlik kuralları
- **Token yok.** Giriş `gh auth login --web` ile kullanıcının KENDİ terminalinde yapılır. Uygulama token okumaz, istemez, saklamaz. Durum yalnız `gh auth status` çıktısındaki kullanıcı adından alınır. (`gh auth token`, `--with-token` kodda engelli ve testte denetlenir.)
- **Kabuk yok.** Bütün komutlar argüman dizisidir (`execFile`); `git-utils.js` `guardArgs`/`guardGh` zorla itme (`--force`, `+refspec`), dal silme, `config`, `remote`, `--amend`, `--no-verify`, `--public` ve token seçeneklerini reddeder.
- **İzin penceresi.** Yazan her işlem (commit, push, depo yaratma) iki adımdır: `prepare` hiçbir şey yazmadan düz Türkçe madde listesi + `grantId` döner; kullanıcı "İzin veriyorum" derse `write` çalışır. İzin tek kullanımlık, içeriğe (SHA-256) bağlı ve 10 dakika geçerlidir. İzinsiz hiçbir yazan komut çalışmaz (testle kanıtlı).
- **Varsayılan görünürlük ÖZEL**; arayüzden herkese açık depo açılmaz.
- Diff ve tüm metin `textContent` ile yazılır (`innerHTML` yok).

## Arayüz
- Sekme yalnız giriş yapılınca görünür (`#tab-git`, `hidden` → `gh auth status` sonucuna göre açılır). Giriş düğmesi: Profil > Projelerim başlığının yanındaki hesap kutusu.
- Sol: depo listesi (Özel/Herkese açık, klasör bağlı mı) ve "＋ Yeni proje". Sağ: dal/ileri-geri, **Değişiklikler** (dosya listesi + renkli diff + commit kutusu) ve **Geçmiş**.
- "Git konsolunu kullan" kutusu işaretliyse "Konsolu aç", seçili deponun klasöründe gerçek terminal açar. `git` yoksa seçili ajana verilecek kurulum + bağlama talimatı hazırlanır; "Konsol kutusuna yaz" metni kutuya koyar, **göndermez**.
- Depo → yerel klasör eşlemesi `userData\git-config.json` içinde tutulur (yalnız yol, sahip, ad).

## Dosyalar
`git-utils.js` (saf), `git-main.js` (ana süreç, izinler), `git-ui.js`, `git.css`; testler: `test/git.test.js`.
