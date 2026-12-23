# Ortak beceri (skill) deposu: kurulum rehberi

Knight Shift, kullanıcıların hazırladığı **skill** paketlerini ortak bir GitHub deposuna gönderebilir.
Uygulama yalnızca **kullanıcıya özgü bir dala** (`skills/<katkı-adı>`) gönderir; `main` dalına doğrudan gönderme yolu
uygulamada **yoktur** (kodda engellenmiştir, bkz. `skill-main.js` `guardArgs`).
`main`'e kimin birleştirebileceğini ise **GitHub tarafı** belirler. Aşağıdaki adımları depo sahibi (sen) bir kez yapar.

> Dürüst not: Bu adımları ben (kodu yazan ajan) GitHub hesabında uygulayıp doğrulayamadım; menü adları GitHub'da
> zamanla değişebilir. Kurulumdan sonra en altaki "Doğrulama" bölümündeki denemeyi mutlaka yap.

## 1. Depoyu aç
1. GitHub'da yeni bir depo oluştur (örn. `knight-shift-skills`). Özel ya da herkese açık olabilir.
2. Depoya bir `README.md` ve boş bir `skills/` klasörü (içine `.gitkeep`) ekleyip `main`'e koy.

## 2. CODEOWNERS ile sahibi belirle
Depoda `.github/CODEOWNERS` dosyası oluştur:

```
# skills/ altındaki her değişiklik depo sahibinin onayını ister
/skills/   @kullanici-adin
*          @kullanici-adin
```

## 3. `main` dalını koru (yalnızca sahibi birleştirsin)
GitHub: **Settings → Rules → Rulesets → New ruleset → New branch ruleset**
(ya da eski yöntem: **Settings → Branches → Add branch protection rule**, dal adı `main`).

- Hedef: **Default branch** (`main`).
- Enforcement: **Active**.
- Açılacak kurallar:
  - **Restrict updates** / **Require a pull request before merging**
  - **Require review from Code Owners** (1 onay)
  - **Block force pushes**
  - **Restrict deletions**
- **Bypass list**: yalnızca kendi hesabın (sen) ya da hiç kimse. Başkasını ekleme.

Böylece Write yetkisi olan bir katkıcı bile `main`'e doğrudan yazamaz; yalnızca Pull Request açabilir.

## 4. Katkıcıları ekle
**Settings → Collaborators → Add people**: kişiyi **Write** rolüyle davet et (kendi dalına gönderebilmesi için).
Davet kabul edilmeden uygulamadan gönderim "giriş / üyelik gerekiyor" yönlendirmesi verir.

Önemli sınır: GitHub, bir katkıcıyı "yalnızca `skills/ayse` dalına yazabilir" diye adıyla kısıtlayamaz.
`skills/<ad>` kuralı uygulamanın düzenidir; kötü niyetli bir Write sahibi başkasının dalına yazabilir.
Sıkı yalıtım istiyorsan katkıcılara depoyu **fork** ettirip Pull Request açtır (uygulamadaki depo adresi kendi fork'larının adresi olur).

## 5. Uygulamada ayar
Konsolda bir oturum sekmesine sağ tık → **Token tasarrufu ayarları…** ya da ⚡ düğmesi → **Beceriler (Skill)** sekmesi:
- **Depo adresi**: `https://github.com/kullanici-adin/beceri-deposu` (kendi depo adını yaz; kodda sabit değildir).
- **Katkı adı**: kısa bir ad (örn. `ayse`). Dal adı `skills/ayse` olur.
- Depo adresi boşsa arayüz "Depo bağlı değil" der ve göndermeyi kapatır.

## 6. GitHub girişi (parola/anahtar uygulamaya yazılmaz)
Uygulama kendi parolanı ya da anahtarını **istemez ve saklamaz**; bilgisayarında zaten açık olan git/GitHub oturumunu kullanır.
Giriş yoksa terminalde bir kez:

```powershell
gh auth login
git config --global user.name "Adın"
git config --global user.email "mail@adresin"
```

## 7. Gelen becerileri incele
Katkıcı gönderince depoda `skills/<ad>` dalı belirir. Sahip olarak:
1. Dalı incele (`skills/<beceri-adı>/SKILL.md` ve ekleri). Gizli veri, kötü amaçlı betik olmadığından emin ol.
2. `skills/<ad>` → `main` için Pull Request aç, uygunsa birleştir.

## Doğrulama (kurulumdan sonra mutlaka)
- Katkıcı hesabıyla `main`'e doğrudan göndermeyi dene → **reddedilmeli** (ör. "protected branch" / GH006).
- Aynı hesapla uygulamadan bir beceri gönder → `skills/<ad>` dalı oluşmalı, `main` değişmemeli.
- Katkıcı kendi PR'ını birleştirmeyi dene → code owner onayı yoksa **birleşmemeli**.
