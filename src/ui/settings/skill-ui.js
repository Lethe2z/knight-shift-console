'use strict';
// "Beceriler (Skill)" bölümü: depo ayarı, skill hazırlama formu, paketleyip katkı dalına gönderme ve (?) eğitim yardımı.
// session-tabs.js penceresinin içinde açılır: DCSkillUI.build(hostEl). Bağımlılık: window.DCSkill (skill-utils.js), window.dc.skill.
// Kullanıcı metinleri yalnızca textContent ile yazılır; innerHTML yoktur. Parola/anahtar istenmez.
(function (g) {
  const SK = g.DCSkill;
  if (!SK || typeof document === 'undefined') return;

  // (?) düğmesinin açtığı yardım: "Bana nasıl bir şey öğretebilirsiniz?"
  const HELP = Object.freeze([
    { title: tr('Skill (beceri) nedir?'), paras: [
      tr('Skill, ajana belirli bir işi nasıl yapacağını öğreten küçük bir klasördür. İçinde mutlaka bir SKILL.md dosyası bulunur; istersen yanına örnek dosyalar, şablonlar ya da kısa betikler koyarsın.'),
      tr('Bir yemek tarifi gibi düşün: ajan işe başlamadan önce tarife bakar ve adımları izler. Böylece her seferinde aynı şeyi baştan anlatmak zorunda kalmazsın.') ] },
    { title: tr('SKILL.md nasıl görünür?'), paras: [
      tr('Dosya iki parçadır: en üstte üç tireyle çevrili kısa bir künye (ad ve açıklama), altında düz yazıyla talimatlar.') ],
      code: tr('---\nname: kod-gozden-gecir\ndescription: Bir değişikliği birleştirmeden önce incelemek gerektiğinde kullan.\n---\n\n# Kod gözden geçirme\n\n1. Değişen dosyaları listele.\n2. Her dosyada hata, güvenlik ve okunabilirlik sorunlarını ara.\n3. Bulguları önem sırasıyla, dosya ve satır göstererek yaz.\n\nÖrnek çıktı:\n- [yüksek] src/giris.js:42 boş değer kontrolü yok') },
    { title: tr('İyi bir skill nasıl yazılır?'), list: [
      tr('Açıklama (description) en önemli satırdır: ajan beceriyi ne zaman kullanacağına buradan karar verir. "… gerektiğinde kullan" diye başla, tek cümle yeter.'),
      tr('Adım adım ve kısa yaz; numaralı liste en iyisidir. Ajan ne yapacağını net görsün.'),
      tr('Bir örnek girdi ve çıktı ekle; ajan biçimi örnekten çabuk öğrenir.'),
      tr('Tek skill tek işi öğretsin. Büyük konuyu birkaç küçük skill\'e böl.'),
      tr('Parola, anahtar, kişisel bilgi ya da şirket sırrı koyma.') ] },
    { title: tr('Hangi materyalleri koyabilirsin?'), list: [
      tr('Olur: SKILL.md\'nin yanına .md, .txt, .json, .yaml, .csv dosyaları; küçük .js, .py, .sh betikleri; şablonlar; örnek girdi/çıktı dosyaları.'),
      tr('Olmaz: ikili dosyalar (.exe, resim, arşiv), 200 KB\'tan büyük dosyalar, gizli veri içerenler. En çok 30 dosya ve toplam 1 MB.'),
      tr('Gizli veri gibi görünen içerik (parola, anahtar) bulunursa dosya paketlenmez; uygulama seni uyarır.') ] },
    { title: tr('Nasıl paketlenir ve gönderilir?'), list: [
      tr('Ad, açıklama ve içerik (SKILL.md metni) alanlarını doldur. İstersen "Dosya ekle" ya da "Klasör ekle" ile yardımcı materyalleri seç.'),
      tr('"SKILL.md önizle" ile üretilecek dosyayı gör, sonra "Gönder"e bas. Uygulama skill klasörünü (skills/<ad>/ içinde SKILL.md ve ekler) hazırlar ve yalnızca sana ait katkı koluna yollar.'),
      tr('Ana koleksiyona senin gönderdiğin skill\'i doğrudan ekleyemezsin: onu depo sahibi inceleyip kabul eder. Reddedilirse ya da düzeltme istenirse aynı adla yeniden gönderebilirsin.') ] },
    { title: tr('Giriş ve üyelik'), paras: [
      tr('Göndermek için depoya yazma iznin (GitHub üyeliği ya da davet) ve bilgisayarında GitHub girişin olmalı. Uygulama senden parola ya da anahtar istemez.'),
      tr('Giriş yoksa bir terminalde "gh auth login" komutunu çalıştırıp GitHub\'ın resmi giriş akışını izle; üyelik için depo sahibinden davet iste.') ] },
    { title: tr('Aklına gelen fikirler'), list: [
      tr('Projenin kod yazım tarzı rehberi.'), tr('Test yazma tarifi: hangi araç, hangi klasör, örnek test.'), tr('Hata ayıklama kontrol listesi.'),
      tr('Sürüm notu ya da commit mesajı şablonu.'), tr('Bir iç API\'nin nasıl çağrılacağı ve örnek istekler.'), tr('Klasör düzeni: hangi dosya nereye konur.') ] },
  ]);

  function h(tag, attrs, kids) {
    const el = document.createElement(tag);
    const a = attrs || {};
    for (const k of Object.keys(a)) {
      const v = a[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'on') { for (const ev of Object.keys(v)) el.addEventListener(ev, v[ev]); }
      else if (k === 'disabled' || k === 'hidden' || k === 'value') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids || []) if (c) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return el;
  }
  const api = () => (g.dc && g.dc.skill) || null;

  function helpPanel() {
    const box = h('div', { class: 'st-help', role: 'region', 'aria-label': tr('Bana nasıl bir şey öğretebilirsiniz?') }, [
      h('h3', { class: 'pt-h', text: tr('Bana nasıl bir şey öğretebilirsiniz?') }),
    ]);
    for (const sec of HELP) {
      box.appendChild(h('h4', { class: 'st-h4', text: sec.title }));
      for (const p of sec.paras || []) box.appendChild(h('p', { class: 'pt-cost st-p', text: p }));
      if (sec.list) box.appendChild(h('ul', { class: 'st-ul' }, sec.list.map((t) => h('li', { text: t }))));
      if (sec.code) box.appendChild(h('pre', { class: 'st-code', text: sec.code }));
    }
    return box;
  }

  function build(host) {
    const sk = api();
    const top = h('div', { class: 'st-row st-skhead' });
    const help = helpPanel();
    help.hidden = true;
    const q = h('button', {
      type: 'button', class: 'btn sm st-q', text: '?', title: tr('Bana nasıl bir şey öğretebilirsiniz?'), 'aria-label': tr('Yardım: bana nasıl bir şey öğretebilirsiniz?'), 'aria-expanded': 'false',
      on: { click: () => { help.hidden = !help.hidden; q.setAttribute('aria-expanded', String(!help.hidden)); } },
    });
    top.appendChild(h('h3', { class: 'pt-h', text: tr('Beceriler (Skill)') }));
    top.appendChild(q);
    host.appendChild(top);
    host.appendChild(help);
    if (!sk) { host.appendChild(h('p', { class: 'pt-empty', text: tr('Beceri deposu bu sürümde kullanılamıyor.') })); return; }

    const stat = h('p', { class: 'pt-cost', role: 'status', text: tr('Durum okunuyor…') });
    const repo = h('input', { type: 'text', class: 'pt-in', placeholder: tr('https://github.com/sahip/depo'), maxlength: 200, spellcheck: 'false', 'aria-label': tr('Ortak depo adresi') });
    const who = h('input', { type: 'text', class: 'pt-in', placeholder: tr('katkı adın (örn. ayse)'), maxlength: 39, spellcheck: 'false', 'aria-label': tr('Katkı adı (dalın adı bundan türer)') });
    const msg = h('p', { class: 'pt-dlg-res', role: 'status' });
    const publishBtn = h('button', { type: 'button', class: 'btn sm primary', text: tr('Gönder'), disabled: true });
    let connected = false;
    const showStatus = (s) => {
      connected = !!(s && s.connected && s.branch);
      repo.value = (s && s.repoUrl) || '';
      who.value = (s && s.contributor) || '';
      stat.textContent = connected
        ? tr('Depo bağlı: ') + s.repoName + tr(' · senin katkı kolun: ') + s.branch
        : ((s && s.reason) || tr('Depo bağlı değil. Depo adresini ve katkı adını gir.'));
      publishBtn.disabled = !connected;
    };
    sk.status().then(showStatus).catch(() => { stat.textContent = tr('Depo durumu okunamadı.'); });

    const saveCfg = h('button', { type: 'button', class: 'btn sm', text: tr('Depoyu kaydet'), on: { click: async () => {
      const r = await sk.setConfig({ repoUrl: repo.value, contributor: who.value });
      if (r && r.ok) { showStatus(r.status); msg.className = 'pt-dlg-res'; msg.textContent = tr('Kaydedildi.'); }
      else { msg.className = 'pt-dlg-res bad'; msg.textContent = (r && r.error) || tr('Kaydedilemedi.'); }
    } } });
    host.appendChild(h('section', { class: 'st-card' }, [
      h('h3', { class: 'pt-h', text: tr('Ortak depo') }), stat,
      h('label', { class: 'pt-field' }, [h('span', { text: tr('Depo adresi (GitHub)') }), repo]),
      h('label', { class: 'pt-field' }, [h('span', { text: tr('Katkı adı') }), who]),
      h('div', { class: 'st-row' }, [saveCfg]),
    ]));

    const name = h('input', { type: 'text', class: 'pt-in', maxlength: SK.LIMITS.name, placeholder: tr('kod-gozden-gecir'), 'aria-label': tr('Beceri adı') });
    const desc = h('input', { type: 'text', class: 'pt-in', maxlength: SK.LIMITS.desc, placeholder: tr('Bir değişikliği incelemek gerektiğinde kullan.'), 'aria-label': tr('Açıklama: ajan beceriyi ne zaman kullanır') });
    const body = h('textarea', { class: 'pt-text', rows: 8, maxlength: SK.LIMITS.body, 'aria-label': tr('SKILL.md içeriği'), placeholder: tr('# Başlık\n\n1. Birinci adım\n2. İkinci adım\n\nÖrnek:\n- girdi: …\n- çıktı: …') });
    let stageId = '';
    const filesBox = h('ul', { class: 'st-ul st-files' });
    const showFiles = (r) => {
      while (filesBox.firstChild) filesBox.removeChild(filesBox.firstChild);
      if (!r || !r.files) return;
      for (const f of r.files) filesBox.appendChild(h('li', { text: f.rel + ' (' + Math.ceil(f.size / 1024) + ' KB)' }));
      if (r.skipped) filesBox.appendChild(h('li', { class: 'pt-cost', text: r.skipped + tr(' dosya atlandı (büyük, desteklenmeyen tür ya da gizli ad).') }));
    };
    const pick = (kind) => async () => {
      const r = await sk.pick(kind);
      if (!r || !r.ok) { msg.className = 'pt-dlg-res bad'; msg.textContent = tr('Dosyalar okunamadı.'); return; }
      if (r.canceled) return;
      stageId = r.stageId;
      showFiles(r);
      msg.className = 'pt-dlg-res';
      msg.textContent = r.files.length + tr(' ek dosya seçildi.');
    };
    const preview = h('pre', { class: 'st-code', hidden: true });
    const previewBtn = h('button', { type: 'button', class: 'btn sm ghost', text: tr('SKILL.md önizle'), on: { click: () => {
      const r = SK.buildPackage({ name: name.value, description: desc.value, body: body.value, files: [] });
      preview.hidden = false;
      preview.textContent = r.ok ? r.files[0].text : tr('Henüz hazır değil: ') + r.error;
    } } });
    publishBtn.addEventListener('click', async () => {
      const pkg = SK.buildPackage({ name: name.value, description: desc.value, body: body.value, files: [] });
      if (!pkg.ok) { msg.className = 'pt-dlg-res bad'; msg.textContent = pkg.error; return; }
      publishBtn.disabled = true;
      msg.className = 'pt-dlg-res';
      msg.textContent = tr('Gönderiliyor…');
      let r;
      try { r = await sk.publish({ name: name.value, description: desc.value, body: body.value, stageId }); } catch (e) { r = { ok: false, error: tr('Gönderilemedi.') }; }
      publishBtn.disabled = !connected;
      msg.className = r && r.ok ? 'pt-dlg-res' : 'pt-dlg-res bad';
      msg.textContent = (r && (r.ok ? r.message : r.error)) || tr('Gönderilemedi.');
    });

    host.appendChild(h('section', { class: 'st-card' }, [
      h('h3', { class: 'pt-h', text: tr('Yeni beceri') }),
      h('label', { class: 'pt-field' }, [h('span', { text: tr('Ad') }), name]),
      h('label', { class: 'pt-field' }, [h('span', { text: tr('Açıklama (ajan bunu ne zaman kullanır?)') }), desc]),
      h('label', { class: 'pt-field' }, [h('span', { text: tr('SKILL.md içeriği') }), body]),
      h('div', { class: 'st-row' }, [
        h('button', { type: 'button', class: 'btn sm', text: tr('Dosya ekle…'), on: { click: pick('files') } }),
        h('button', { type: 'button', class: 'btn sm', text: tr('Klasör ekle…'), on: { click: pick('folder') } }),
      ]),
      filesBox,
      h('div', { class: 'st-row' }, [previewBtn, publishBtn]),
      preview,
      msg,
      h('p', { class: 'pt-cost', text: tr('Gönderilen beceriyi ana koleksiyona depo sahibi onaylar; doğrudan ana koleksiyona yazamazsın.') }),
    ]));
  }

  g.DCSkillUI = { build, HELP };
})(window);
